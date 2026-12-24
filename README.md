<div align="center">

<img src="https://raw.githubusercontent.com/kiron0/next-qr/main/images/icon.png" alt="" width="96" height="96">

# next-qr

Open your Next.js app on your phone without typing an address.<br>
Start your dev server and scan the QR code in your terminal.

[Website](https://nextqr.js.org) · [npm](https://www.npmjs.com/package/next-qr) · [Changelog](https://github.com/kiron0/next-qr/blob/main/CHANGELOG.md) · [Report a bug](https://github.com/kiron0/next-qr/issues)

[![npm version](https://img.shields.io/npm/v/next-qr.svg)](https://www.npmjs.com/package/next-qr)
[![MIT license](https://img.shields.io/npm/l/next-qr.svg)](https://github.com/kiron0/next-qr/blob/main/LICENSE)

</div>

## Scan it and test

<img src="https://raw.githubusercontent.com/kiron0/next-qr/main/images/dev.png" alt="npm run dev starts Next.js and prints http://192.168.1.20:3000 with its QR code" width="560">

The code appears each time you start the server. Your phone has to be on the same network as your computer.

## Quick start

You need Next.js 12 or newer and Node.js 20 or newer. Run this in your project:

```bash
npx next-qr@latest init
npm run dev
```

`init` installs next-qr and adds it to your Next.js config.

### Set it up by hand

```bash
npm install next-qr
```

```ts
import type { NextConfig } from 'next';
import withQRCode from 'next-qr';

const nextConfig: NextConfig = {
  reactStrictMode: true,
};

export default withQRCode(nextConfig);
```

In a CommonJS config, use `const withQRCode = require('next-qr')`.

Keep next-qr in `dependencies`, not `devDependencies`. `next start` loads your config too, and it fails if the package is missing.

## Get live reload on your phone

Next.js 16 blocks live reload for other devices until you allow them. Add your network to the config, then restart the server:

```ts
const nextConfig: NextConfig = {
  allowedDevOrigins: ['192.168.*.*'],
};
```

Use the numbers your own address starts with, as shown above the QR code.

## And the rest

| Feature                   | Details                                                         |
| ------------------------- | --------------------------------------------------------------- |
| **Right address**         | Follows your port and your `basePath`                           |
| **Turbopack and Webpack** | Finds out which one you use                                     |
| **App and Pages Router**  | Works with both, since it only touches your config              |
| **Config functions**      | Wraps a function or an async function the same way              |
| **Several networks**      | Prints a code for each address, or only the ones you choose     |
| **Monorepos**             | Run `init` from the root when the workspace has one Next.js app |
| **Only in development**   | Does nothing in `next build` and `next start`                   |

## Commands

| Command          | What it does                                     |
| ---------------- | ------------------------------------------------ |
| `next-qr init`   | Set up next-qr in your project                   |
| `next-qr doctor` | Check the setup and say how to fix what is wrong |

| Option for `init` | Purpose                                    |
| ----------------- | ------------------------------------------ |
| `--check`         | Show the changes without writing any files |
| `--skip`          | Do not ask for confirmation                |
| `--force`         | Add it again, even if it is there          |
| `--quiet`         | Print less                                 |

## Settings

Pass them after your config, such as `withQRCode(nextConfig, { path: '/login' })`.

| Setting           | Default                | Purpose                                                           |
| ----------------- | ---------------------- | ----------------------------------------------------------------- |
| `enabled`         | `true`                 | Set to `false` to turn it off                                     |
| `port`            | `-p`, `PORT` or `3000` | The port in the address                                           |
| `path`            | Your `basePath`        | Open another page, such as `/login`                               |
| `protocol`        | `http`                 | Use `https` if your dev server does                               |
| `bundler`         | `auto`                 | `turbopack` or `webpack`, if it guesses wrong                     |
| `once`            | `true`                 | Set to `false` to print after every build. Webpack only           |
| `hostFamily`      | `ipv4`                 | `ipv4`, `ipv6` or `all`                                           |
| `includeHosts`    | All addresses          | Use only these addresses                                          |
| `excludeHosts`    | None                   | Leave these addresses out                                         |
| `preferInterface` | None                   | Put one network first, such as `en0` or `wlan`                    |
| `filter`          | None                   | A function that gets each address and returns `true` to keep it   |
| `logger`          | `console`              | Your own `log` and `warn` functions                               |
| `startupDelay`    | `300`                  | Milliseconds before it first looks for the server. Turbopack only |
| `startupTimeout`  | `60000`                | Milliseconds before it gives up. Turbopack only                   |

## Use it in your own code

| Function                                | What it does                                            |
| --------------------------------------- | ------------------------------------------------------- |
| `printQRCodes(port, options)`           | Print the addresses and codes, and return the addresses |
| `getLocalNetworkUrls(port, options)`    | Return the addresses without printing                   |
| `getPreferredNetworkUrl(port, options)` | Return the first address, or `null`                     |
| `new NextQRCodePlugin(options)`         | The Webpack plugin on its own                           |

## Good to know

- The code is black on white. When the output goes through another tool, or your terminal has few colors, it uses your theme's colors instead, which some cameras cannot read on a dark theme.
- If your phone cannot connect, check that your firewall allows the port and that the network lets devices reach each other.

Using Vite? Try [vite-qr](https://github.com/kiron0/vite-qr).

## Links

[Website](https://nextqr.js.org) · [Changelog](https://github.com/kiron0/next-qr/blob/main/CHANGELOG.md) · [Report a bug](https://github.com/kiron0/next-qr/issues) · [MIT license](https://github.com/kiron0/next-qr/blob/main/LICENSE)
