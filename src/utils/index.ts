import chalk from "chalk";
import os from "os";
import qr from "qrcode-terminal";

export interface PluginOptions {
  filter?: (url: string) => boolean;
}

export function getLocalNetworkUrls(port: number): string[] {
  const interfaces = os.networkInterfaces();
  const urls: string[] = [];

  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === "IPv4" && !iface.internal) {
        urls.push(`http://${iface.address}:${port}`);
      }
    }
  }
  return urls;
}

export function printQRCodes(port: number, options: PluginOptions = {}) {
  let urls = getLocalNetworkUrls(port);
  console.log(`[NextQRCodePlugin] Found URLs: ${urls.join(", ")}`);

  if (options.filter) {
    urls = urls.filter(options.filter);
    console.log(`[NextQRCodePlugin] Filtered URLs: ${urls.join(", ")}`);
  }

  if (urls.length === 0) {
    console.log(chalk.red("[NextQRCodePlugin] No local network IPs found."));
    return;
  }

  console.log(chalk.green("📱 Visit page on mobile:"));
  for (const url of urls) {
    qr.generate(url, { small: true }, (qrcode) => {
      console.log(chalk.cyan(`\n  ${url}`));
      console.log(
        qrcode
          .split("\n")
          .map((line) => `  ${line}`)
          .join("\n"),
      );
    });
  }
}
