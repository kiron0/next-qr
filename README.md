# next-qr

Print QR codes for your local Next.js dev server so phones and tablets on the same Wi-Fi can open it instantly.

## Features

- Prints reachable LAN URLs and terminal QR codes during `next dev`
- Supports both Webpack and Turbopack development flows
- Preserves an existing `webpack(...)` function instead of replacing it
- Avoids duplicate plugin registration in Webpack mode
- Prints once by default and can reprint on every rebuild in Webpack mode
- Supports custom `port`, `path`, `protocol`, network selection, `filter`, and `logger`
- Exposes `withQRCode`, `NextQRCodePlugin`, `printQRCodes`, `getLocalNetworkUrls`, and `getPreferredNetworkUrl`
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
import withQRCode from 'next-qr';

const nextConfig = {
  reactStrictMode: true,
};

export default withQRCode(nextConfig);
```

Use it in `next.config.mjs`:

```js
import withQRCode from 'next-qr';

export default withQRCode({
  reactStrictMode: true,
});
```

Use it in `next.config.js` or `next.config.cjs`:

```js
const withQRCode = require('next-qr');

module.exports = withQRCode({
  reactStrictMode: true,
});
```

Then run your dev server:

```bash
npm run dev
```

When the dev server is reachable, `next-qr` prints local network URLs and QR codes to the terminal.

In monorepos, runtime detection follows the calling `next.config.*` file instead of relying only on the current working directory, and the detached Turbopack watcher reuses the current package entry instead of re-resolving `next-qr` from its own `cwd`. If that runtime entry cannot be resolved, `next-qr` falls back to the in-process watcher path.

## CLI

The package ships with a `next-qr` binary.

Initialize the current Next.js project:

```bash
next-qr init
```

`init` and `doctor` work from the app directory, any nested folder inside the app, or a workspace root when exactly one Next.js app is found automatically.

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

An existing `webpack(...)` hook wins over the Next.js 16+ default unless Turbopack is explicitly configured or requested.

In Webpack mode, `next-qr` injects `NextQRCodePlugin` into dev builds.

In Turbopack mode, `next-qr` waits for the dev server port and then prints QR codes. It uses a detached watcher for serializable options and an in-process watcher when function options like `filter` or `logger` are provided.

## Options

```ts
type NextQRCodePluginOptions = {
  bundler?: 'webpack' | 'turbopack' | 'auto';
  excludeHosts?: string[];
  enabled?: boolean;
  filter?: (url: string) => boolean;
  hostFamily?: 'ipv4' | 'ipv6' | 'all';
  includeHosts?: string[];
  logger?: {
    log: (...args: unknown[]) => void;
    warn?: (...args: unknown[]) => void;
  };
  once?: boolean;
  path?: string;
  port?: number;
  preferInterface?: string;
  protocol?: 'http' | 'https';
  startupDelay?: number;
  startupTimeout?: number;
};
```

Notes:

- `enabled` disables the integration entirely
- `once` defaults to `true`
- `once: false` is supported in Webpack mode; Turbopack still prints once when the dev server becomes reachable
- `port` falls back to `process.env.PORT`, then `3000`
- `path` is appended to every generated LAN URL
- `protocol` defaults to `"http"`
- `hostFamily` defaults to `"ipv4"`; use `"all"` to include IPv6 URLs
- `includeHosts` and `excludeHosts` match raw interface addresses before URLs are built
- `preferInterface` reorders output so the matching interface is listed first and marked as recommended
- `startupDelay` and `startupTimeout` are only used in Turbopack mode
- `filter` and `logger` are supported in Turbopack mode through an in-process readiness watcher
- `hostFamily`, `includeHosts`, `excludeHosts`, and `preferInterface` work in both Webpack and Turbopack modes

## Examples

Custom route and protocol:

```ts
import withQRCode from 'next-qr';

export default withQRCode(
  {
    reactStrictMode: true,
  },
  {
    path: '/login',
    port: 3000,
    protocol: 'https',
  }
);
```

Force Webpack mode:

```ts
import withQRCode from 'next-qr';

export default withQRCode(
  {},
  {
    bundler: 'webpack',
  }
);
```

Tune Turbopack readiness timing:

```ts
import withQRCode from 'next-qr';

export default withQRCode(
  {},
  {
    bundler: 'turbopack',
    startupDelay: 500,
    startupTimeout: 20000,
  }
);
```

Filter which LAN URL is printed:

```ts
import withQRCode from 'next-qr';

export default withQRCode(
  {},
  {
    filter: (url) => url.includes('192.168.'),
  }
);
```

Prefer Wi-Fi and include IPv6 addresses:

```ts
import withQRCode from 'next-qr';

export default withQRCode(
  {},
  {
    hostFamily: 'all',
    preferInterface: 'wlan',
  }
);
```

## API

### `withQRCode(nextConfig, options?)`

Wraps a Next.js config and enables QR code printing in development.

### `new NextQRCodePlugin(options?)`

Use the plugin directly if you manage Webpack plugins yourself.

```ts
import { NextQRCodePlugin } from 'next-qr';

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

Prints URLs and QR codes immediately and returns the generated URLs.

```ts
import { printQRCodes } from 'next-qr';

printQRCodes(3000, {
  path: '/dashboard',
});
```

### `getLocalNetworkUrls(port, options?)`

Returns LAN URLs without printing anything.

### `getPreferredNetworkUrl(port, options?)`

Returns the first URL after network preference ordering, or `null` when nothing is reachable.

```ts
import { getLocalNetworkUrls } from 'next-qr';

const urls = getLocalNetworkUrls(3000, {
  protocol: 'http',
  path: '/',
});
```

## Notes

- Only non-internal IPv4 addresses are used
- Link-local addresses such as `169.254.x.x` are skipped
- The package is intended for development workflows, not production runtime use
