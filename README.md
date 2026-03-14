# nextqr

Print QR codes for your local Next.js dev server so phones and tablets on the same Wi-Fi can open it instantly.

## What it fixes

- Prints local network URLs as QR codes during `next dev`
- Avoids duplicate QR output across repeated Webpack rebuilds
- Preserves your existing `webpack(...)` config instead of replacing it
- Works without requiring `webpack` types in the package itself

## Install

```bash
bun add -D nextqr
```

or

```bash
npm install -D nextqr
```

## How to use it

This package injects a Webpack plugin into your Next.js development config and prints QR codes after the dev server compiles.

Use it in `next.config.ts`:

```ts
import withQRCode from "nextqr";

const nextConfig = {
  reactStrictMode: true,
};

export default withQRCode(nextConfig);
```

Use it in `next.config.mjs`:

```js
import withQRCode from "nextqr";

const nextConfig = {
  reactStrictMode: true,
};

export default withQRCode(nextConfig);
```

Use it in `next.config.js`:

```js
const withQRCode = require("nextqr");

module.exports = withQRCode({
  reactStrictMode: true,
});
```

Then run your dev server:

```bash
npm run dev
```

Once Next.js finishes compiling, scan the QR code from your terminal on a phone connected to the same Wi-Fi.

## Pass options

```ts
import withQRCode from "nextqr";

export default withQRCode(
  {
    reactStrictMode: true,
  },
  {
    path: "/",
    port: 3000,
    protocol: "http",
    small: true,
    filter: (url) => url.includes("192.168."),
  },
);
```

Example with a specific route:

```ts
import withQRCode from "nextqr";

export default withQRCode(
  {},
  {
    path: "/login",
    port: 3000,
  },
);
```

Example with a custom filter:

```ts
import withQRCode from "nextqr";

export default withQRCode(
  {},
  {
    filter: (url) => url.includes("192.168."),
  },
);
```

## Important

- This package is for development only.
- It hooks into Webpack, so it needs the Webpack-based Next.js dev server.
- If you are running Turbopack, this package will not execute.

## API

### `withQRCode(nextConfig, options?)`

Wraps your Next.js config and injects the QR code plugin only in development.

### `new NextQRCodePlugin(options?)`

Use the plugin directly if you already manage Webpack plugins yourself.

```ts
import { NextQRCodePlugin } from "nextqr";

export default {
  webpack(config, { dev }) {
    if (dev) {
      config.plugins.push(new NextQRCodePlugin({ port: 3000 }));
    }

    return config;
  },
};
```

### `printQRCodes(port, options?)`

Prints QR codes manually and returns the generated LAN URLs.

```ts
import { printQRCodes } from "nextqr";

printQRCodes(3000, {
  path: "/dashboard",
});
```

### `getLocalNetworkUrls(port, options?)`

Returns the generated LAN URLs without printing them.

```ts
import { getLocalNetworkUrls } from "nextqr";

const urls = getLocalNetworkUrls(3000, {
  protocol: "http",
  path: "/",
});
```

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
  small?: boolean;
};
```

## Notes

- The package prints reachable non-internal IPv4 addresses.
- Link-local addresses such as `169.254.x.x` are skipped.
- If `port` is omitted, the plugin falls back to `process.env.PORT` and then `3000`.
