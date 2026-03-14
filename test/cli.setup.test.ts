import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  detectPackageManager,
  hasWithQRCodeSource,
  injectWithQRCode,
  resolveNextProject,
} from '../src/cli/setup';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'next-qr-test-'));
  tempDirs.push(tempDir);
  return tempDir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const tempDir = tempDirs.pop();
    if (!tempDir) continue;
    fs.rmSync(tempDir, { force: true, recursive: true });
  }
});

describe('injectWithQRCode', () => {
  it('wraps an export default config without removing surrounding TypeScript syntax', () => {
    const source = [
      "import type { NextConfig } from 'next';",
      "import { defineConfig } from 'next/config';",
      '',
      'const nextConfig: NextConfig = {',
      '  reactStrictMode: true,',
      '};',
      '',
      'export default defineConfig(nextConfig);',
      '',
    ].join('\n');

    const transformed = injectWithQRCode(source, '/tmp/next.config.ts', { port: 4000 });

    expect(transformed).toContain("import withQRCode from 'next-qr';");
    expect(transformed).toContain('const nextConfig: NextConfig = {');
    expect(transformed).toContain(
      'export default withQRCode(defineConfig(nextConfig), { port: 4000 });'
    );
  });

  it('re-injects an existing wrapper when force is enabled', () => {
    const source = [
      "import withQRCode from 'next-qr';",
      '',
      'const nextConfig = { reactStrictMode: true };',
      '',
      'export default withQRCode(nextConfig, { port: 3000 });',
      '',
    ].join('\n');

    const transformed = injectWithQRCode(
      source,
      '/tmp/next.config.ts',
      { port: 4100, protocol: 'https' },
      true
    );

    expect(transformed).toContain(
      'export default withQRCode(nextConfig, { port: 4100, protocol: "https" });'
    );
    expect(transformed?.match(/import withQRCode from 'next-qr';/g)).toHaveLength(1);
  });

  it('does not duplicate an existing import that uses different quotes', () => {
    const source = [
      'import withQRCode from "next-qr";',
      '',
      'const nextConfig = { reactStrictMode: true };',
      '',
      'export default withQRCode(nextConfig, { port: 3000 });',
      '',
    ].join('\n');

    const transformed = injectWithQRCode(source, '/tmp/next.config.ts', { port: 4100 }, true);

    expect(transformed?.match(/import withQRCode from ['"]next-qr['"];/g)).toHaveLength(1);
    expect(transformed).toContain('export default withQRCode(nextConfig, { port: 4100 });');
  });

  it('does not duplicate an existing named import for withQRCode', () => {
    const source = [
      "import { withQRCode } from 'next-qr';",
      '',
      'const nextConfig = { reactStrictMode: true };',
      '',
      'export default withQRCode(nextConfig);',
      '',
    ].join('\n');

    const transformed = injectWithQRCode(source, '/tmp/next.config.ts', { port: 4100 }, true);

    expect(transformed?.match(/withQRCode } from 'next-qr';/g)).toHaveLength(1);
    expect(transformed).not.toContain("import withQRCode from 'next-qr';");
    expect(transformed).toContain('export default withQRCode(nextConfig, { port: 4100 });');
  });

  it('detects aliased named imports from next-qr', () => {
    const source = [
      "import { withQRCode as qr } from 'next-qr';",
      '',
      'const nextConfig = { reactStrictMode: true };',
      '',
      'export default qr(nextConfig);',
      '',
    ].join('\n');

    expect(hasWithQRCodeSource(source, '/tmp/next.config.ts')).toBe(true);

    const transformed = injectWithQRCode(source, '/tmp/next.config.ts', { port: 4100 }, true);

    expect(transformed).not.toContain("import withQRCode from 'next-qr';");
    expect(transformed).toContain('export default qr(nextConfig, { port: 4100 });');
  });

  it('supports CommonJS module exports', () => {
    const source = [
      "'use strict';",
      '',
      'const nextConfig = { reactStrictMode: true };',
      '',
      'module.exports = nextConfig;',
      '',
    ].join('\n');

    const transformed = injectWithQRCode(source, '/tmp/next.config.cjs', { port: 3200 });

    expect(transformed).toContain("const withQRCode = require('next-qr');");
    expect(transformed).toContain('module.exports = withQRCode(nextConfig, { port: 3200 });');
  });

  it('supports CommonJS exports.default assignments', () => {
    const source = [
      'const nextConfig = { reactStrictMode: true };',
      '',
      'exports.default = nextConfig;',
      '',
    ].join('\n');

    const transformed = injectWithQRCode(source, '/tmp/next.config.js', { port: 3300 });

    expect(transformed).toContain("const withQRCode = require('next-qr');");
    expect(transformed).toContain('exports.default = withQRCode(nextConfig, { port: 3300 });');
  });

  it('detects aliased CommonJS destructuring from next-qr', () => {
    const source = [
      "const { withQRCode: qr } = require('next-qr');",
      '',
      'const nextConfig = { reactStrictMode: true };',
      '',
      'module.exports = qr(nextConfig);',
      '',
    ].join('\n');

    expect(hasWithQRCodeSource(source, '/tmp/next.config.cjs')).toBe(true);

    const transformed = injectWithQRCode(source, '/tmp/next.config.cjs', { port: 3500 }, true);

    expect(transformed).not.toContain("const withQRCode = require('next-qr');");
    expect(transformed).toContain('module.exports = qr(nextConfig, { port: 3500 });');
  });

  it('reuses an existing aliased next-qr binding when injecting a fresh wrapper', () => {
    const source = [
      "import { withQRCode as qr } from 'next-qr';",
      '',
      'const nextConfig = { reactStrictMode: true };',
      '',
      'export default nextConfig;',
      '',
    ].join('\n');

    const transformed = injectWithQRCode(source, '/tmp/next.config.ts', { port: 3600 });

    expect(transformed).not.toContain("import withQRCode from 'next-qr';");
    expect(transformed).toContain('export default qr(nextConfig, { port: 3600 });');
  });

  it('detects namespace imports from next-qr', () => {
    const source = [
      "import * as nextQr from 'next-qr';",
      '',
      'const nextConfig = { reactStrictMode: true };',
      '',
      'export default nextQr.withQRCode(nextConfig);',
      '',
    ].join('\n');

    expect(hasWithQRCodeSource(source, '/tmp/next.config.ts')).toBe(true);

    const transformed = injectWithQRCode(source, '/tmp/next.config.ts', { port: 3700 }, true);

    expect(transformed).not.toContain("import withQRCode from 'next-qr';");
    expect(transformed).toContain('export default nextQr.withQRCode(nextConfig, { port: 3700 });');
  });

  it('reuses an existing namespace import when injecting a fresh wrapper', () => {
    const source = [
      "import * as nextQr from 'next-qr';",
      '',
      'const nextConfig = { reactStrictMode: true };',
      '',
      'export default nextConfig;',
      '',
    ].join('\n');

    const transformed = injectWithQRCode(source, '/tmp/next.config.ts', { port: 3800 });

    expect(transformed).not.toContain("import withQRCode from 'next-qr';");
    expect(transformed).toContain('export default nextQr.withQRCode(nextConfig, { port: 3800 });');
  });

  it('detects CommonJS member access from next-qr', () => {
    const source = [
      "const nextQr = require('next-qr');",
      '',
      'const nextConfig = { reactStrictMode: true };',
      '',
      'module.exports = nextQr.withQRCode(nextConfig);',
      '',
    ].join('\n');

    expect(hasWithQRCodeSource(source, '/tmp/next.config.cjs')).toBe(true);

    const transformed = injectWithQRCode(source, '/tmp/next.config.cjs', { port: 3900 }, true);

    expect(transformed).not.toContain("const withQRCode = require('next-qr');");
    expect(transformed).toContain('module.exports = nextQr.withQRCode(nextConfig, { port: 3900 });');
  });

  it('supports local export-specifier default exports', () => {
    const source = [
      'const nextConfig = { reactStrictMode: true };',
      '',
      'export { nextConfig as default };',
      '',
    ].join('\n');

    const transformed = injectWithQRCode(source, '/tmp/next.config.ts', { port: 3400 });

    expect(transformed).toContain("import withQRCode from 'next-qr';");
    expect(transformed).toContain('export default withQRCode(nextConfig, { port: 3400 });');
  });

  it('supports TypeScript export-equals configs', () => {
    const source = [
      'const nextConfig = { reactStrictMode: true };',
      '',
      'export = nextConfig;',
      '',
    ].join('\n');

    const transformed = injectWithQRCode(source, '/tmp/next.config.ts', { port: 3450 });

    expect(transformed).toContain("import withQRCode from 'next-qr';");
    expect(transformed).toContain('export = withQRCode(nextConfig, { port: 3450 });');
  });

  it('removes a redundant standalone NextConfig type import and annotation', () => {
    const source = [
      'import type { NextConfig } from "next";',
      '',
      'const nextConfig: NextConfig = {};',
      '',
      'export default nextConfig;',
      '',
    ].join('\n');

    const transformed = injectWithQRCode(source, '/tmp/next.config.ts');

    expect(transformed).toContain("import withQRCode from 'next-qr';");
    expect(transformed).toContain('const nextConfig = {};');
    expect(transformed).toContain('export default withQRCode(nextConfig);');
    expect(transformed).not.toContain('import type { NextConfig } from "next";');
    expect(transformed).not.toContain('const nextConfig: NextConfig = {};');
  });

  it('preserves NextConfig typing when the file still uses it elsewhere', () => {
    const source = [
      'import type { NextConfig } from "next";',
      '',
      'const nextConfig: NextConfig = {};',
      'const fallbackConfig: NextConfig = {};',
      '',
      'export default nextConfig;',
      '',
    ].join('\n');

    const transformed = injectWithQRCode(source, '/tmp/next.config.ts');

    expect(transformed).toContain('const nextConfig: NextConfig = {};');
    expect(transformed).toContain('const fallbackConfig: NextConfig = {};');
    expect(transformed).toContain('export default withQRCode(nextConfig);');
    expect(transformed).toContain('import type { NextConfig } from "next";');
  });

  it('removes a redundant standalone NextConfig type import and annotation in force mode', () => {
    const source = [
      'import type { NextConfig } from "next";',
      "import withQRCode from 'next-qr';",
      '',
      'const nextConfig: NextConfig = {};',
      '',
      'export default withQRCode(nextConfig, { port: 3000 });',
      '',
    ].join('\n');

    const transformed = injectWithQRCode(source, '/tmp/next.config.ts', { port: 4100 }, true);

    expect(transformed).toContain("import withQRCode from 'next-qr';");
    expect(transformed).toContain('const nextConfig = {};');
    expect(transformed).toContain('export default withQRCode(nextConfig, { port: 4100 });');
    expect(transformed).not.toContain('import type { NextConfig } from "next";');
    expect(transformed).not.toContain('const nextConfig: NextConfig = {};');
  });

  it('detects when the config is already wrapped', () => {
    const source = [
      "import withQRCode from 'next-qr';",
      '',
      'const nextConfig = { reactStrictMode: true };',
      '',
      'export default withQRCode(nextConfig);',
      '',
    ].join('\n');

    expect(hasWithQRCodeSource(source, '/tmp/next.config.ts')).toBe(true);
  });

  it('detects an exported wrapper variable and updates it in force mode', () => {
    const source = [
      'const nextConfig = { reactStrictMode: true };',
      'const wrappedConfig = withQRCode(nextConfig, { port: 3000 });',
      '',
      'export default wrappedConfig;',
      '',
    ].join('\n');

    expect(hasWithQRCodeSource(source, '/tmp/next.config.ts')).toBe(true);

    const transformed = injectWithQRCode(source, '/tmp/next.config.ts', { port: 4200 }, true);

    expect(transformed).toContain('const wrappedConfig = withQRCode(nextConfig, { port: 4200 });');
    expect(transformed).toContain('export default wrappedConfig;');
  });

  it('detects a wrapped config nested inside another exported helper call', () => {
    const source = [
      "import { defineConfig } from 'next/config';",
      '',
      'const nextConfig = { reactStrictMode: true };',
      'const wrappedConfig = withQRCode(nextConfig, { port: 3000 });',
      '',
      'export default defineConfig(wrappedConfig);',
      '',
    ].join('\n');

    expect(hasWithQRCodeSource(source, '/tmp/next.config.ts')).toBe(true);

    const transformed = injectWithQRCode(source, '/tmp/next.config.ts', { port: 4300 }, true);

    expect(transformed).toContain('const wrappedConfig = withQRCode(nextConfig, { port: 4300 });');
    expect(transformed).toContain('export default defineConfig(wrappedConfig);');
  });

  it('detects a wrapped config exported through a local default specifier', () => {
    const source = [
      'const nextConfig = { reactStrictMode: true };',
      'const wrappedConfig = withQRCode(nextConfig, { port: 3000 });',
      '',
      'export { wrappedConfig as default };',
      '',
    ].join('\n');

    expect(hasWithQRCodeSource(source, '/tmp/next.config.ts')).toBe(true);
  });

  it('detects and re-injects TypeScript export-equals wrappers', () => {
    const source = [
      "import withQRCode from 'next-qr';",
      '',
      'const nextConfig = { reactStrictMode: true };',
      '',
      'export = withQRCode(nextConfig, { port: 3000 });',
      '',
    ].join('\n');

    expect(hasWithQRCodeSource(source, '/tmp/next.config.ts')).toBe(true);

    const transformed = injectWithQRCode(source, '/tmp/next.config.ts', { port: 3460 }, true);

    expect(transformed?.match(/import withQRCode from 'next-qr';/g)).toHaveLength(1);
    expect(transformed).toContain('export = withQRCode(nextConfig, { port: 3460 });');
  });
});

describe('resolveNextProject', () => {
  it('finds a single descendant Next.js app in a workspace root', () => {
    const rootDir = makeTempDir();
    const appDir = path.join(rootDir, 'apps', 'web');

    fs.mkdirSync(appDir, { recursive: true });
    fs.writeFileSync(path.join(rootDir, 'pnpm-lock.yaml'), '');
    fs.writeFileSync(
      path.join(appDir, 'package.json'),
      JSON.stringify({ dependencies: { next: '16.1.6' } })
    );
    fs.writeFileSync(path.join(appDir, 'next.config.ts'), 'export default {};');

    expect(resolveNextProject(rootDir)).toEqual({
      candidates: [appDir],
      projectRoot: appDir,
    });
    expect(detectPackageManager(appDir)).toBe('pnpm');
  });

  it('returns no selected project when multiple workspace apps exist', () => {
    const rootDir = makeTempDir();
    const webDir = path.join(rootDir, 'apps', 'web');
    const docsDir = path.join(rootDir, 'apps', 'docs');

    fs.mkdirSync(webDir, { recursive: true });
    fs.mkdirSync(docsDir, { recursive: true });
    fs.writeFileSync(
      path.join(webDir, 'package.json'),
      JSON.stringify({ dependencies: { next: '16.1.6' } })
    );
    fs.writeFileSync(
      path.join(docsDir, 'package.json'),
      JSON.stringify({ dependencies: { next: '16.1.6' } })
    );

    expect(resolveNextProject(rootDir)).toEqual({
      candidates: [docsDir, webDir],
      projectRoot: null,
    });
  });
});
