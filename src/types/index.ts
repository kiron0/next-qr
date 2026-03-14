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
}

export interface NextQRCodePluginOptions extends PluginOptions {
  once?: boolean;
  port?: number;
  bundler?: "webpack" | "turbopack" | "auto";
  startupDelay?: number;
  startupTimeout?: number;
}
