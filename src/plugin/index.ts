import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { NextConfig } from 'next';
import type { NextConfigFunction, NextQRCodePluginOptions } from '../types';
import { getLocalNetworkUrls, printQRCodes } from '../utils';

type BundlerMode = 'webpack' | 'turbopack';

type NamedPlugin = {
  constructor?: { name?: string };
};

type WebpackLikeConfig = {
  plugins?: unknown[];
};

type WebpackContext = {
  dev: boolean;
};

type WebpackTransformContext = WebpackContext & Record<string, unknown>;

type WebpackTransform = (
  config: WebpackLikeConfig,
  context: WebpackTransformContext
) => WebpackLikeConfig | void;

type CompilerLike = {
  hooks: {
    done: {
      tap: (name: string, callback: () => void) => void;
    };
  };
  options?: { mode?: string };
};

type TimersLike = {
  clearTimeout: typeof clearTimeout;
  setTimeout: typeof setTimeout;
};

const printedRuns = new Set<string>();
const failedRuns = new Set<string>();
const DEFAULT_TURBOPACK_DELAY = 300;
const DEFAULT_TURBOPACK_TIMEOUT = 60_000;
const requireFromSelf = createRequire(import.meta.url);
const NEXT_CONFIG_CANDIDATES = new Set([
  'next.config.ts',
  'next.config.mts',
  'next.config.js',
  'next.config.mjs',
  'next.config.cjs',
]);

type StackCallSite = {
  getFileName?: () => string | null;
  getScriptNameOrSourceURL?: () => string | null;
};

function findNearestPackageJson(startDir: string): string | null {
  let current = path.resolve(startDir);

  while (true) {
    const candidate = path.join(current, 'package.json');
    if (fs.existsSync(candidate)) {
      return candidate;
    }

    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }

    current = parent;
  }
}

function normalizeStackFileName(fileName: string): string {
  if (!fileName.startsWith('file://')) return fileName;

  try {
    return fileURLToPath(fileName);
  } catch {
    return '';
  }
}

export function findInvokingConfigDir(stack?: StackCallSite[]): string | null {
  const originalPrepareStackTrace = Error.prepareStackTrace;

  try {
    const frames =
      stack ??
      (() => {
        Error.prepareStackTrace = (_error, structuredStackTrace) => structuredStackTrace;
        return (new Error().stack as StackCallSite[] | undefined) ?? [];
      })();

    for (const frame of frames) {
      const fileName = frame.getFileName?.() ?? frame.getScriptNameOrSourceURL?.();
      if (!fileName) continue;

      const normalizedFileName = normalizeStackFileName(fileName);
      if (NEXT_CONFIG_CANDIDATES.has(path.basename(normalizedFileName))) {
        return path.dirname(normalizedFileName);
      }
    }
  } catch {
    return null;
  } finally {
    Error.prepareStackTrace = originalPrepareStackTrace;
  }

  return null;
}

type NextProject = {
  hasNext: boolean;
  major: number | null;
};

function readJson(filePath: string) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    version?: string;
  };
}

function getInstalledNextVersion(packageJsonPath: string): string | null {
  try {
    const nextPackagePath = createRequire(packageJsonPath).resolve('next/package.json');
    return readJson(nextPackagePath).version ?? null;
  } catch {
    return null;
  }
}

function readNextProject(): NextProject {
  try {
    const configDir = findInvokingConfigDir();
    const packageJsonPath =
      (configDir ? findNearestPackageJson(configDir) : null) ??
      path.join(process.cwd(), 'package.json');
    const pkg = readJson(packageJsonPath);
    const declaredVersion = pkg.dependencies?.next ?? pkg.devDependencies?.next;
    if (!declaredVersion) return { hasNext: false, major: null };

    const version = getInstalledNextVersion(packageJsonPath) ?? declaredVersion;
    const major = version.match(/\d+/)?.[0];
    return { hasNext: true, major: major ? Number(major) : null };
  } catch {
    return { hasNext: false, major: null };
  }
}

function normalizeTurbopackConfig(turbopackConfig: NextConfig['turbopack']) {
  if (!turbopackConfig) {
    return null;
  }

  if (typeof turbopackConfig === 'function') {
    const turbopackConfigFn = turbopackConfig as (config: unknown, options: unknown) => unknown;

    return (config: unknown, options: unknown) => {
      const maybeConfig = turbopackConfigFn(config, options);
      return maybeConfig ?? config;
    };
  }

  return { ...turbopackConfig };
}

function detectBundler(
  nextConfig: NextConfig,
  major: number | null,
  override?: NextQRCodePluginOptions['bundler']
): BundlerMode {
  if (override === 'webpack') return 'webpack';
  if (override === 'turbopack') return 'turbopack';

  const args = process.argv.map((arg) => arg.toLowerCase());
  if (args.includes('--webpack')) return 'webpack';
  if (args.includes('--turbopack') || args.includes('--turbo')) {
    return 'turbopack';
  }

  if (process.env.TURBOPACK) return 'turbopack';

  if (nextConfig.turbopack !== undefined) return 'turbopack';

  if (typeof nextConfig.webpack === 'function') return 'webpack';

  if (major !== null && major >= 16) return 'turbopack';

  return 'webpack';
}

function isNextDevRuntime(): boolean {
  const args = process.argv.map((arg) => arg.toLowerCase());

  if (process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'test') {
    return false;
  }

  if (args.includes('build') || args.includes('start') || args.includes('export')) {
    return false;
  }

  return true;
}

function getArgPort(): number | null {
  for (let index = 0; index < process.argv.length; index += 1) {
    const arg = process.argv[index];
    if (!arg) continue;

    if (arg === '-p' || arg === '--port') {
      const value = Number(process.argv[index + 1]);
      if (Number.isInteger(value) && value > 0) {
        return value;
      }
      continue;
    }

    const match = arg.match(/^(?:-p|--port)=(\d+)$/);
    if (!match) continue;

    const value = Number(match[1]);
    if (Number.isInteger(value) && value > 0) {
      return value;
    }
  }

  return null;
}

function resolvePort(port?: number): number {
  const argPort = getArgPort();
  const envPort = Number(process.env.PORT);
  const candidate = port ?? argPort ?? envPort;
  if (Number.isInteger(candidate) && candidate > 0) return candidate;
  return 3000;
}

function getRunKey(port: number, options: NextQRCodePluginOptions): string {
  return JSON.stringify({
    excludeHosts: options.excludeHosts ?? [],
    hostFamily: options.hostFamily ?? 'ipv4',
    includeHosts: options.includeHosts ?? [],
    path: options.path ?? '',
    port,
    preferInterface: options.preferInterface ?? '',
    protocol: options.protocol ?? 'http',
  });
}

function hasPluginName(plugin: unknown, name: string): plugin is NamedPlugin {
  return (
    typeof plugin === 'object' &&
    plugin !== null &&
    'constructor' in plugin &&
    (plugin as NamedPlugin).constructor?.name === name
  );
}

function getTurbopackLockPath(port: number, options: NextQRCodePluginOptions): string {
  const runKey = getRunKey(port, options);
  const hash = createHash('sha1').update(`${process.cwd()}:${runKey}`).digest('hex');

  return path.join(os.tmpdir(), `next-qr-${hash}.lock`);
}

function resolveSelfImportUrl(): string | null {
  try {
    return pathToFileURL(requireFromSelf.resolve('next-qr')).href;
  } catch {}

  try {
    const packageJsonPath = findNearestPackageJson(path.dirname(fileURLToPath(import.meta.url)));
    if (!packageJsonPath) {
      return null;
    }

    const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) as {
      main?: string;
      module?: string;
    };
    const entryPath = pkg.module ?? pkg.main;
    if (!entryPath) {
      return null;
    }

    return pathToFileURL(path.resolve(path.dirname(packageJsonPath), entryPath)).href;
  } catch {
    return null;
  }
}

function isActivePid(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function hasSerializableWatcherOptions(options: NextQRCodePluginOptions): boolean {
  return options.filter === undefined && options.logger === undefined;
}

function sleep(ms: number, timers: TimersLike = globalThis): Promise<void> {
  return new Promise((resolve) => {
    const timeout = timers.setTimeout(resolve, ms);
    timeout.unref?.();
  });
}

function isPortReachable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });

    const finish = (reachable: boolean) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(reachable);
    };

    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.setTimeout(750, () => finish(false));
    socket.unref?.();
  });
}

async function waitForPort(
  port: number,
  startupDelay: number,
  startupTimeout: number,
  timers: TimersLike = globalThis
): Promise<boolean> {
  const startedAt = Date.now();

  if (startupDelay > 0) {
    await sleep(startupDelay, timers);
  }

  while (Date.now() - startedAt <= startupTimeout) {
    if (await isPortReachable(port)) {
      return true;
    }

    await sleep(250, timers);
  }

  return false;
}

function shouldSkipExistingWatcher(lockPath: string): boolean {
  if (!fs.existsSync(lockPath)) {
    return false;
  }

  try {
    const pid = Number(fs.readFileSync(lockPath, 'utf8').trim());

    if (Number.isInteger(pid) && pid > 0 && isActivePid(pid)) {
      return true;
    }

    fs.unlinkSync(lockPath);
  } catch {
    try {
      fs.unlinkSync(lockPath);
    } catch {}
  }

  return false;
}

function resetScheduledWatcher(scheduleKey: string, lockPath: string): void {
  printedRuns.delete(scheduleKey);

  try {
    fs.unlinkSync(lockPath);
  } catch {}
}

function warnUnsupportedTurbopackOptions(options: NextQRCodePluginOptions): void {
  if (options.once === false) {
    process.stderr.write(
      '[next-qr] Turbopack mode does not support `once: false`; QR codes will print once when the dev server becomes reachable.\n'
    );
  }
}

function buildWatcherScript(): string {
  return `
import net from "node:net";
import fs from "node:fs";

const port = Number(process.env.NEXTQR_PORT ?? "3000");
const lockPath = process.env.NEXTQR_LOCK_PATH;
const parentPid = Number(process.env.NEXTQR_PARENT_PID ?? "0");
const importTarget = process.env.NEXTQR_IMPORT_URL;
const rawOptions = process.env.NEXTQR_OPTIONS ?? "{}";
const startupDelay = Number(process.env.NEXTQR_STARTUP_DELAY ?? "${DEFAULT_TURBOPACK_DELAY}");
const startupTimeout = Number(process.env.NEXTQR_STARTUP_TIMEOUT ?? "${DEFAULT_TURBOPACK_TIMEOUT}");
const options = JSON.parse(rawOptions);

const cleanup = () => {
  if (!lockPath) return;
  try {
    fs.unlinkSync(lockPath);
  } catch {}
};

process.on("exit", cleanup);
process.on("SIGINT", () => {
  cleanup();
  process.exit(130);
});
process.on("SIGTERM", () => {
  cleanup();
  process.exit(143);
});

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isParentAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) {
    return true;
  }

  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function isPortReachable(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: "127.0.0.1", port });

    const finish = (reachable) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(reachable);
    };

    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
    socket.setTimeout(750, () => finish(false));
  });
}

async function waitForPort() {
  const startedAt = Date.now();

  if (startupDelay > 0) {
    await sleep(startupDelay);
  }

  while (Date.now() - startedAt <= startupTimeout) {
    if (!isParentAlive(parentPid)) {
      return null;
    }

    if (await isPortReachable(port)) {
      return true;
    }

    await sleep(250);
  }

  return false;
}

const ready = await waitForPort();

if (ready === null) {
  cleanup();
  process.exit(0);
}

if (!ready) {
  process.stderr.write(\`[next-qr] Timed out waiting for the Next.js dev server on port \${port}.\\n\`);
  cleanup();
  process.exit(1);
}

if (!importTarget) {
  throw new Error("[next-qr] Missing runtime entry for the Turbopack watcher.");
}

const mod = await import(importTarget);
const api =
  typeof mod.printQRCodes === "function"
    ? mod
    : mod.default && typeof mod.default.printQRCodes === "function"
      ? mod.default
      : null;

if (!api) {
  throw new Error("[next-qr] Failed to resolve the runtime entry for the Turbopack watcher.");
}

api.printQRCodes(port, options);
cleanup();
`;
}

function resolveWatcherExecutable(): string {
  if (process.env.NEXTQR_NODE_EXECUTABLE) {
    return process.env.NEXTQR_NODE_EXECUTABLE;
  }

  if (process.env.npm_node_execpath) {
    return process.env.npm_node_execpath;
  }

  if (process.versions.bun) {
    return 'node';
  }

  return process.execPath;
}

function scheduleInProcessTurbopackPrint(
  port: number,
  options: NextQRCodePluginOptions,
  scheduleKey: string
): void {
  void (async () => {
    try {
      const startupDelay = Math.max(0, options.startupDelay ?? DEFAULT_TURBOPACK_DELAY);
      const startupTimeout = Math.max(
        startupDelay,
        options.startupTimeout ?? DEFAULT_TURBOPACK_TIMEOUT
      );
      const ready = await waitForPort(port, startupDelay, startupTimeout);

      if (!ready) {
        printedRuns.delete(scheduleKey);
        process.stderr.write(
          `[next-qr] Timed out waiting for the Next.js dev server on port ${port}.\n`
        );
        return;
      }

      const urls = printQRCodes(port, options);
      if (urls.length === 0) {
        printedRuns.delete(scheduleKey);
      }
    } catch (error) {
      printedRuns.delete(scheduleKey);
      const message = error instanceof Error ? error.message : String(error);
      process.stderr.write(`[next-qr] Failed to print Turbopack QR codes: ${message}\n`);
    }
  })();
}

function scheduleTurbopackPrint(port: number, options: NextQRCodePluginOptions): void {
  const runKey = getRunKey(port, options);
  const scheduleKey = `${runKey}:scheduled`;
  const lockPath = getTurbopackLockPath(port, options);
  const selfImportUrl = resolveSelfImportUrl();

  if (printedRuns.has(scheduleKey)) {
    return;
  }

  warnUnsupportedTurbopackOptions(options);

  if (!hasSerializableWatcherOptions(options) || selfImportUrl === null) {
    printedRuns.add(scheduleKey);
    scheduleInProcessTurbopackPrint(port, options, scheduleKey);
    return;
  }

  if (shouldSkipExistingWatcher(lockPath)) {
    return;
  }

  printedRuns.add(scheduleKey);

  const child = spawn(
    resolveWatcherExecutable(),
    ['--input-type=module', '-e', buildWatcherScript()],
    {
      cwd: process.cwd(),
      detached: true,
      stdio: 'inherit',
      env: {
        ...process.env,
        NEXTQR_LOCK_PATH: lockPath,
        NEXTQR_IMPORT_URL: selfImportUrl ?? '',
        NEXTQR_OPTIONS: JSON.stringify({
          excludeHosts: options.excludeHosts,
          enabled: options.enabled,
          hostFamily: options.hostFamily,
          includeHosts: options.includeHosts,
          once: options.once,
          path: options.path,
          port: options.port,
          preferInterface: options.preferInterface,
          protocol: options.protocol,
        }),
        NEXTQR_PARENT_PID: String(process.pid),
        NEXTQR_PORT: String(port),
        NEXTQR_STARTUP_DELAY: String(Math.max(0, options.startupDelay ?? DEFAULT_TURBOPACK_DELAY)),
        NEXTQR_STARTUP_TIMEOUT: String(
          Math.max(
            options.startupDelay ?? DEFAULT_TURBOPACK_DELAY,
            options.startupTimeout ?? DEFAULT_TURBOPACK_TIMEOUT
          )
        ),
      },
    }
  );

  if (child.pid) {
    try {
      fs.writeFileSync(lockPath, String(child.pid), { flag: 'wx', mode: 0o600 });
    } catch {}
  }

  child.once('error', (err) => {
    resetScheduledWatcher(scheduleKey, lockPath);
    process.stderr.write(`[next-qr] Failed to start the Turbopack QR watcher: ${err.message}\n`);
  });

  child.once('exit', (code, signal) => {
    if (code === 0 && signal === null) {
      return;
    }

    resetScheduledWatcher(scheduleKey, lockPath);
  });

  child.unref();
}

export class NextQRCodePlugin {
  constructor(private readonly options: NextQRCodePluginOptions = {}) {}

  apply(compiler: CompilerLike): void {
    if (this.options.enabled === false) return;
    if (compiler.options?.mode && compiler.options.mode !== 'development') {
      return;
    }

    compiler.hooks.done.tap('NextQRCodePlugin', () => {
      const port = resolvePort(this.options.port);
      const shouldPrintOnce = this.options.once ?? true;
      const runKey = getRunKey(port, this.options);

      if (shouldPrintOnce && printedRuns.has(runKey)) return;
      if (failedRuns.has(runKey) && getLocalNetworkUrls(port, this.options).length === 0) return;

      try {
        const urls = printQRCodes(port, this.options);

        if (urls.length === 0) {
          failedRuns.add(runKey);
        } else if (shouldPrintOnce) {
          printedRuns.add(runKey);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        process.stderr.write(`[next-qr] Failed to print Webpack QR codes: ${message}\n`);
      }
    });
  }
}

export function withQRCode<T extends NextConfigFunction>(
  nextConfig: T,
  pluginOptions?: NextQRCodePluginOptions
): NextConfigFunction;
export function withQRCode<T extends NextConfig>(
  nextConfig?: T,
  pluginOptions?: NextQRCodePluginOptions
): T;
export function withQRCode(
  nextConfig: NextConfig | NextConfigFunction = {},
  pluginOptions: NextQRCodePluginOptions = {}
): NextConfig | NextConfigFunction {
  if (pluginOptions.enabled === false) return nextConfig;

  const { hasNext, major } = readNextProject();
  if (!hasNext) return nextConfig;

  if (typeof nextConfig === 'function') {
    return async (phase, context) =>
      applyQRCode((await nextConfig(phase, context)) ?? {}, pluginOptions, major);
  }

  return applyQRCode(nextConfig, pluginOptions, major);
}

function applyQRCode<T extends NextConfig>(
  nextConfig: T,
  options: NextQRCodePluginOptions,
  major: number | null
): T {
  const bundler = detectBundler(nextConfig, major, options.bundler);
  const pluginOptions = { ...options, path: options.path ?? nextConfig.basePath };
  const normalizedTurbopackConfig = normalizeTurbopackConfig(nextConfig.turbopack);

  if (bundler === 'turbopack') {
    if (isNextDevRuntime()) {
      scheduleTurbopackPrint(resolvePort(pluginOptions.port), pluginOptions);
    }

    if (!normalizedTurbopackConfig && major !== null && major < 16) return nextConfig;

    const turbopackConfig = normalizedTurbopackConfig ?? {};
    return { ...nextConfig, turbopack: turbopackConfig } as T;
  }

  const existingWebpack = (nextConfig as T & { webpack?: WebpackTransform }).webpack;

  return {
    ...nextConfig,
    ...(normalizedTurbopackConfig ? { turbopack: normalizedTurbopackConfig } : {}),
    webpack(config: WebpackLikeConfig, context: WebpackTransformContext) {
      const nextWebpackConfig: WebpackLikeConfig = existingWebpack
        ? (existingWebpack(config, context) ?? config)
        : config;

      if (context.dev) {
        nextWebpackConfig.plugins ??= [];

        const alreadyRegistered = nextWebpackConfig.plugins.some((plugin: unknown) =>
          hasPluginName(plugin, 'NextQRCodePlugin')
        );

        if (!alreadyRegistered) {
          nextWebpackConfig.plugins.push(new NextQRCodePlugin(pluginOptions));
        }
      }

      return nextWebpackConfig;
    },
  } as T;
}
