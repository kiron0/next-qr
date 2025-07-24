export interface PluginOptions {
  filter?: (url: string) => boolean;
}

export interface NextQRCodePluginOptions extends PluginOptions {
  port?: number;
}
