import chalk from "chalk";
import os from "os";
import { encode } from "uqr";
import type { PluginOptions, QRCodeLogger } from "../types";

const DEFAULT_LOGGER: QRCodeLogger = console;
const LINK_LOCAL_PREFIX = "169.254.";
/** No margin for a more compact QR (small is the only mode). */
const MARGIN = 0;

function normalizePath(pathname?: string): string {
  if (!pathname || pathname === "/") return "";
  return pathname.startsWith("/") ? pathname : `/${pathname}`;
}

function getLogger(logger?: QRCodeLogger): QRCodeLogger {
  return logger ?? DEFAULT_LOGGER;
}

function isReachableIPv4(address: string): boolean {
  return !address.startsWith(LINK_LOCAL_PREFIX);
}

/**
 * Render a URL as a compact terminal QR using half-blocks (▀ ▄ █).
 * Two module rows per terminal line for a small, square output.
 */
export function renderQR(url: string): string {
  const { data, size } = encode(url);

  const isDark = (row: number, col: number): boolean => {
    if (row < 0 || row >= size || col < 0 || col >= size) return false;
    return data[row]?.[col] === true;
  };

  const lines: string[] = [];
  const w = size + MARGIN * 2;
  const blank = " ".repeat(w);
  lines.push(blank);
  for (let row = -MARGIN; row < size + MARGIN; row += 2) {
    let line = "";
    for (let col = -MARGIN; col < size + MARGIN; col++) {
      const top = isDark(row, col);
      const bot = isDark(row + 1, col);
      if (top && bot) line += "\u2588"; // █
      else if (top) line += "\u2580";   // ▀
      else if (bot) line += "\u2584";   // ▄
      else line += " ";
    }
    lines.push(line);
  }
  lines.push(blank);
  return lines.join("\n");
}

export function getLocalNetworkUrls(
  port: number,
  options: Pick<PluginOptions, "path" | "protocol"> = {},
): string[] {
  const interfaces = os.networkInterfaces();
  const urls = new Set<string>();
  const protocol = options.protocol ?? "http";
  const pathname = normalizePath(options.path);

  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (
        iface.family === "IPv4" &&
        !iface.internal &&
        isReachableIPv4(iface.address)
      ) {
        urls.add(`${protocol}://${iface.address}:${port}${pathname}`);
      }
    }
  }

  return Array.from(urls).sort((left, right) => left.localeCompare(right));
}

export function printQRCodes(
  port: number,
  options: PluginOptions = {},
): string[] {
  if (options.enabled === false) {
    return [];
  }

  const logger = getLogger(options.logger);
  let urls = getLocalNetworkUrls(port, options);

  if (options.filter) {
    urls = urls.filter(options.filter);
  }

  if (urls.length === 0) {
    logger.warn?.(
      chalk.yellow("[nextqr] No local network IPv4 addresses found."),
    );
    return [];
  }

  logger.log(chalk.green("Visit your Next.js app on mobile:"));
  for (const url of urls) {
    logger.log(chalk.cyan(`\n${url}`));
    logger.log(renderQR(url));
  }

  return urls;
}
