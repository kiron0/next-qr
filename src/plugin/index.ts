import type { Compiler } from "webpack";
import { type PluginOptions } from "../types/index.js";
import { printQRCodes } from "../utils/index.js";

export interface NextQRCodePluginOptions extends PluginOptions {
  port?: number;
}

export class NextQRCodePlugin {
  private options: NextQRCodePluginOptions;

  constructor(options: NextQRCodePluginOptions = {}) {
    this.options = options;
  }

  apply(compiler: Compiler): void {
    if (compiler.options.mode !== "development") return;

    compiler.hooks.done.tap("NextQRCodePlugin", () => {
      const port = this.options.port || Number(process.env.PORT) || 3000;
      console.log(`[NextQRCodePlugin] Generating QR codes for port ${port}`);
      printQRCodes(port, this.options);
    });
  }
}

export function withQRCode(nextConfig: any = {}): any {
  return {
    ...nextConfig,
    webpack(config: any, { dev }: { dev: boolean }) {
      if (dev) {
        config.plugins.push(new NextQRCodePlugin());
      }
      return config;
    },
  };
}
