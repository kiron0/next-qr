# Changelog

## 1.1.0

### Easier to scan

- The QR code is dark on white with a border, so cameras can read it on dark terminals too.

### Next.js config

- Config functions work, including async ones.
- Adds your `basePath` to the address.
- Finds the bundler from the Next.js version you have installed, and respects `TURBOPACK`.
- Leaves your config alone with Turbopack before Next.js 16.
- Does nothing in tests.
- Warns once while you are offline with Webpack, then prints the code when you are connected.

### `next-qr init`

- Installs into `dependencies`, because `next start` loads your config too.
- Keeps the `NextConfig` type, and uses `import` in `.js` configs written as ES modules.
- Exits with an error when the package could not be installed.

### Package

- Works with TypeScript 5 and 6.
- Needs Node.js 20 or newer.

## 1.0.2

- Fixes 1.0.1, which was published without its code.
- Adds `hostFamily`, `includeHosts`, `excludeHosts` and `preferInterface`.
- Adds `getPreferredNetworkUrl()`.
- `next-qr init` and `next-qr doctor` work in monorepos.

## 1.0.1

- Published without its code. Use 1.0.2 or newer.

## 1.0.0

- First release, with support for Webpack and Turbopack, `next-qr init` and `next-qr doctor`.
