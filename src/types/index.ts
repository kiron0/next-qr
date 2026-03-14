export interface QRCodeLogger {
  log: (...args: unknown[]) => void;
  warn?: (...args: unknown[]) => void;
}

export interface PluginOptions {
  enabled?: boolean;
  filter?: (url: string) => boolean;
  logger?: QRCodeLogger;
  path?: string;
  protocol?: "http" | "https";
  small?: boolean;
}

export interface NextQRCodePluginOptions extends PluginOptions {
  once?: boolean;
  port?: number;
  /**
   * Override bundler detection. Defaults to `'auto'` which reads process.argv,
   * nextConfig shape, and the installed Next.js major version.
   */
  bundler?: "webpack" | "turbopack" | "auto";
  /**
   * Milliseconds to wait before the first readiness check in Turbopack mode.
   * @default 300
   */
  startupDelay?: number;
  /**
   * Maximum time to wait for the dev server port to become reachable in
   * Turbopack mode before giving up.
   * @default 15000
   */
  startupTimeout?: number;
}
