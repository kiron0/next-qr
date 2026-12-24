import os from 'os';
import { encode } from 'uqr';
import { printThanksMessage } from '../cli/messages';
import type { NetworkOptions, PluginOptions, QRCodeLogger } from '../types';

const DEFAULT_LOGGER: QRCodeLogger = console;
const LINK_LOCAL_PREFIX = '169.254.';
const IPV6_LINK_LOCAL_PREFIX = 'fe80:';
const BLACK_ON_WHITE = '\u001B[38;5;16;48;5;231m';
const RESET_COLOR = '\u001B[0m';

type NetworkInterfaceFamily = 'IPv4' | 'IPv6';

type NetworkUrlEntry = {
  address: string;
  family: NetworkInterfaceFamily;
  interfaceName: string;
  url: string;
};

function normalizePath(pathname?: string): string {
  if (!pathname || pathname === '/') return '';
  return pathname.startsWith('/') ? pathname : `/${pathname}`;
}

function normalizeHostFamily(
  hostFamily?: NetworkOptions['hostFamily']
): NetworkOptions['hostFamily'] {
  return hostFamily ?? 'ipv4';
}

function getLogger(logger?: QRCodeLogger): QRCodeLogger {
  return logger ?? DEFAULT_LOGGER;
}

function formatAddressForUrl(address: string, family: NetworkInterfaceFamily): string {
  return family === 'IPv6' ? `[${address}]` : address;
}

function isReachableAddress(address: string, family: NetworkInterfaceFamily): boolean {
  if (family === 'IPv4') {
    return !address.startsWith(LINK_LOCAL_PREFIX);
  }

  return !address.toLowerCase().startsWith(IPV6_LINK_LOCAL_PREFIX);
}

function shouldIncludeFamily(
  family: NetworkInterfaceFamily,
  hostFamily: NetworkOptions['hostFamily']
): boolean {
  if (hostFamily === 'all') return true;
  if (hostFamily === 'ipv6') return family === 'IPv6';
  return family === 'IPv4';
}

function isIncludedHost(address: string, options: NetworkOptions): boolean {
  if (options.includeHosts?.length) {
    return options.includeHosts.includes(address);
  }

  return true;
}

function isExcludedHost(address: string, options: NetworkOptions): boolean {
  return options.excludeHosts?.includes(address) ?? false;
}

function getPreferredInterfaceScore(interfaceName: string, preferInterface?: string): number {
  if (!preferInterface) return 0;

  const normalizedInterface = interfaceName.toLowerCase();
  const normalizedPreference = preferInterface.toLowerCase();

  if (normalizedInterface === normalizedPreference) return 3;
  if (normalizedInterface.startsWith(normalizedPreference)) return 2;
  if (normalizedInterface.includes(normalizedPreference)) return 1;

  return 0;
}

function compareEntries(
  left: NetworkUrlEntry,
  right: NetworkUrlEntry,
  options: NetworkOptions
): number {
  const preferredDelta =
    getPreferredInterfaceScore(right.interfaceName, options.preferInterface) -
    getPreferredInterfaceScore(left.interfaceName, options.preferInterface);

  if (preferredDelta !== 0) {
    return preferredDelta;
  }

  const interfaceDelta = left.interfaceName.localeCompare(right.interfaceName);
  if (interfaceDelta !== 0) {
    return interfaceDelta;
  }

  const familyDelta = left.family.localeCompare(right.family);
  if (familyDelta !== 0) {
    return familyDelta;
  }

  return left.url.localeCompare(right.url);
}

function getLocalNetworkEntries(port: number, options: NetworkOptions = {}): NetworkUrlEntry[] {
  const interfaces = os.networkInterfaces();
  const urls = new Map<string, NetworkUrlEntry>();
  const protocol = options.protocol ?? 'http';
  const pathname = normalizePath(options.path);
  const hostFamily = normalizeHostFamily(options.hostFamily);

  for (const interfaceName of Object.keys(interfaces)) {
    for (const iface of interfaces[interfaceName] || []) {
      if (iface.internal) continue;
      if (iface.family !== 'IPv4' && iface.family !== 'IPv6') continue;
      if (!shouldIncludeFamily(iface.family, hostFamily)) continue;
      if (!isReachableAddress(iface.address, iface.family)) continue;
      if (!isIncludedHost(iface.address, options) || isExcludedHost(iface.address, options))
        continue;

      const url = `${protocol}://${formatAddressForUrl(iface.address, iface.family)}:${port}${pathname}`;

      if (!urls.has(url)) {
        urls.set(url, {
          address: iface.address,
          family: iface.family,
          interfaceName,
          url,
        });
      }
    }
  }

  return Array.from(urls.values()).sort((left, right) => compareEntries(left, right, options));
}

function supportsColor(logger?: QRCodeLogger): boolean {
  const usesConsole = logger === undefined || logger === console;
  return usesConsole && process.stdout.isTTY === true && process.stdout.hasColors?.(256) === true;
}

export function renderQR(url: string, isColored = false): string {
  const { data, size } = isColored ? encode(url, { border: 2 }) : encode(url);
  const isDark = (row: number, col: number): boolean => data[row]?.[col] === true;

  const lines: string[] = [];
  for (let row = 0; row < size; row += 2) {
    let line = '';
    for (let col = 0; col < size; col++) {
      const top = isDark(row, col);
      const bottom = isDark(row + 1, col);
      if (top && bottom) line += '\u2588';
      else if (top) line += '\u2580';
      else if (bottom) line += '\u2584';
      else line += ' ';
    }
    lines.push(isColored ? `${BLACK_ON_WHITE}${line}${RESET_COLOR}` : line);
  }

  const blank = isColored ? '' : ' '.repeat(size);
  return [blank, ...lines, blank].join('\n');
}

export function getLocalNetworkUrls(port: number, options: NetworkOptions = {}): string[] {
  return getLocalNetworkEntries(port, options).map((entry) => entry.url);
}

export function getPreferredNetworkUrl(port: number, options: NetworkOptions = {}): string | null {
  return getLocalNetworkEntries(port, options)[0]?.url ?? null;
}

export function printQRCodes(port: number, options: PluginOptions = {}): string[] {
  if (options.enabled === false) {
    return [];
  }

  const logger = getLogger(options.logger);
  let entries = getLocalNetworkEntries(port, options);

  if (options.filter) {
    entries = entries.filter((entry) => options.filter?.(entry.url) ?? true);
  }

  if (entries.length === 0) {
    logger.warn?.('[next-qr] No usable local network addresses found.');
    return [];
  }

  const isColored = supportsColor(options.logger);
  logger.log('');
  logger.log('Visit your Next.js app on mobile:');
  const preferredUrl = entries[0]?.url ?? null;
  for (const entry of entries) {
    const preferredLabel =
      options.preferInterface &&
      preferredUrl !== null &&
      entries.length > 1 &&
      entry.url === preferredUrl
        ? ' (recommended)'
        : '';
    logger.log(`${entry.url}${preferredLabel}`);
    logger.log(renderQR(entry.url, isColored));
  }
  printThanksMessage((...args: unknown[]) => logger.log(...args));
  logger.log('');

  return entries.map((entry) => entry.url);
}
