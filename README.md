# next-qr

Print QR codes for your local Next.js dev server so phones and tablets on the same Wi-Fi can open it instantly.

## Features

- Prints reachable LAN URLs as terminal QR codes during `next dev`
- Supports both Webpack and Turbopack development flows
- Preserves an existing `webpack(...)` function instead of replacing it
- Avoids duplicate plugin registration in Webpack mode
- Prints once by default and can be configured to print on every rebuild
- Supports custom `port`, `path`, `protocol`, `filter`, and `logger`
- Exposes `withQRCode`, `NextQRCodePlugin`, `printQRCodes`, and `getLocalNetworkUrls`
- Includes a CLI with `init` and `doctor` commands

## Install

```bash
bun add -D next-qr
```

```bash
npm install -D next-qr
```

```bash
pnpm add -D next-qr
```

```bash
yarn add -D next-qr
```

`next` `>=12` is required.

## Quick Start

Use it in `next.config.ts`:

```ts
import withQRCode from "next-qr";

const nextConfig = {
  reactStrictMode: true,
};

export default withQRCode(nextConfig);
```

Use it in `next.config.mjs`:

```js
import withQRCode from "next-qr";

export default withQRCode({
  reactStrictMode: true,
});
```

Use it in `next.config.js` or `next.config.cjs`:

```js
const withQRCode = require("next-qr");

module.exports = withQRCode({
  reactStrictMode: true,
});
```

Then run your dev server:

```bash
npm run dev
```

When the dev server is reachable, `next-qr` prints local network URLs and QR codes to the terminal.

## CLI

The package ships with a `next-qr` binary.

Initialize the current Next.js project:

```bash
next-qr init
```

Available flags:

- `--skip` skips the confirmation prompt
- `--force` re-injects `withQRCode` if it is already present
- `--check` shows the planned config change without writing files
- `--quiet` reduces non-essential output

Validate project setup:

```bash
next-qr doctor
```

`doctor` checks:

- whether the current directory is a Next.js project
- whether the installed Next.js version is supported
- whether `next-qr` is installed
- whether a `next.config.*` file exists
- whether `withQRCode` is present in the config

## Bundler Behavior

`withQRCode()` detects the dev bundler automatically.

It prefers Turbopack when:

- `bundler: "turbopack"` is passed
- `--turbopack` or `--turbo` is present in `process.argv`
- `nextConfig.turbopack` is defined
- the installed Next.js major version is `16` or newer

It prefers Webpack when:

- `bundler: "webpack"` is passed
- `--webpack` is present in `process.argv`
- the config already has a `webpack(...)` function

In Webpack mode, `next-qr` injects `NextQRCodePlugin` into dev builds.

In Turbopack mode, `next-qr` starts a small detached watcher that waits for the dev server port and then prints QR codes.

## Options

```ts
type NextQRCodePluginOptions = {
  enabled?: boolean;
  filter?: (url: string) => boolean;
  logger?: {
    log: (...args: unknown[]) => void;
    warn?: (...args: unknown[]) => void;
  };
  once?: boolean;
  path?: string;
  port?: number;
  protocol?: "http" | "https";
  bundler?: "webpack" | "turbopack" | "auto";
  startupDelay?: number;
  startupTimeout?: number;
};
```

Notes:

- `enabled` disables the integration entirely
- `once` defaults to `true`
- `port` falls back to `process.env.PORT`, then `3000`
- `path` is appended to every generated LAN URL
- `protocol` defaults to `"http"`
- `startupDelay` and `startupTimeout` are only used in Turbopack mode
- `filter` and `logger` are only fully supported in Webpack/manual mode; Turbopack ignores them because the watcher only accepts serializable options

## Examples

Custom route and protocol:

```ts
import withQRCode from "next-qr";

export default withQRCode(
  {
    reactStrictMode: true,
  },
  {
    path: "/login",
    port: 3000,
    protocol: "https",
  },
);
```

Force Webpack mode:

```ts
import withQRCode from "next-qr";

export default withQRCode(
  {},
  {
    bundler: "webpack",
  },
);
```

Tune Turbopack readiness timing:

```ts
import withQRCode from "next-qr";

export default withQRCode(
  {},
  {
    bundler: "turbopack",
    startupDelay: 500,
    startupTimeout: 20000,
  },
);
```

Filter which LAN URL is printed:

```ts
import withQRCode from "next-qr";

export default withQRCode(
  {},
  {
    filter: (url) => url.includes("192.168."),
  },
);
```

## API

### `withQRCode(nextConfig, options?)`

Wraps a Next.js config and enables QR code printing in development.

### `new NextQRCodePlugin(options?)`

Use the plugin directly if you manage Webpack plugins yourself.

```ts
import { NextQRCodePlugin } from "next-qr";

export default {
  webpack(config, { dev }) {
    if (dev) {
      config.plugins ??= [];
      config.plugins.push(new NextQRCodePlugin({ port: 3000 }));
    }

    return config;
  },
};
```

### `printQRCodes(port, options?)`

Prints QR codes immediately and returns the generated URLs.

```ts
import { printQRCodes } from "next-qr";

printQRCodes(3000, {
  path: "/dashboard",
});
```

### `getLocalNetworkUrls(port, options?)`

Returns LAN URLs without printing anything.

```ts
import { getLocalNetworkUrls } from "next-qr";

const urls = getLocalNetworkUrls(3000, {
  protocol: "http",
  path: "/",
});
```

## Notes

- Only non-internal IPv4 addresses are used
- Link-local addresses such as `169.254.x.x` are skipped
- The package is intended for development workflows, not production runtime use
