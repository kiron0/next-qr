import * as clack from '@clack/prompts';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { NextQRCodePluginOptions } from '../types';
import { printThanksMessage } from './messages';
import {
  type ConfigFormat,
  type PackageManager,
  detectConfigFormat,
  detectPackageManager,
  findNextConfigFile,
  hasWithQRCode,
  isNextProject,
} from './setup';

export interface InitOptions {
  check?: boolean;
  skip?: boolean;
  force?: boolean;
  quiet?: boolean;
}

function isPackageInstalled(cwd: string): boolean {
  const pkgPath = path.join(cwd, 'package.json');
  if (!fs.existsSync(pkgPath)) return false;
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    return !!(pkg.dependencies?.['next-qr'] ?? pkg.devDependencies?.['next-qr']);
  } catch {
    return false;
  }
}

function buildInstallCmd(pm: PackageManager): string {
  switch (pm) {
    case 'bun':
      return 'bun add -D next-qr';
    case 'pnpm':
      return 'pnpm add -D next-qr';
    case 'yarn':
      return 'yarn add -D next-qr';
    default:
      return 'npm install -D next-qr';
  }
}

async function ensurePackageInstalled(
  pm: PackageManager,
  cwd: string,
  quiet: boolean
): Promise<void> {
  if (isPackageInstalled(cwd)) {
    if (!quiet) clack.log.info('next-qr is already installed.');
    return;
  }

  const installCmd = buildInstallCmd(pm);
  const spinner = clack.spinner();
  spinner.start(`Installing next-qr (${installCmd})…`);

  try {
    execSync(installCmd, { cwd, stdio: 'pipe' });
    spinner.stop('next-qr installed successfully.');
  } catch {
    spinner.stop('Installation failed. Run manually:');
    clack.log.warn(`  ${installCmd}`);
  }
}

function detectDevPort(cwd: string): number | null {
  const pkgPath = path.join(cwd, 'package.json');
  if (!fs.existsSync(pkgPath)) return null;
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as {
      scripts?: Record<string, string>;
    };
    const devScript = pkg.scripts?.dev ?? '';
    const match = devScript.match(/(?:--port|-p)[=\s]+(\d+)/);
    return match ? parseInt(match[1]!, 10) : null;
  } catch {
    return null;
  }
}

function sanitizeNextConfigContent(source: string): string {
  const removedTypeImport = source.replace(
    /^\s*import\s+type\s*{\s*NextConfig\s*}\s*from\s*['"]next['"];?\s*$/gm,
    ''
  );
  const removedTypeAnnotations = removedTypeImport.replace(/:\s*NextConfig(?=\s*[=\n])/g, '');
  return removedTypeAnnotations.replace(/\n{3,}/g, '\n\n');
}

function stripWithQRCode(source: string): string {
  let result = source
    .replace(/^[ \t]*import withQRCode from ['"]next-qr['"];?\r?\n/m, '')
    .replace(/^[ \t]*const withQRCode = require\(['"]next-qr['"]\);?\r?\n/m, '');

  result = result.replace(
    /export\s+default\s+withQRCode\(([^)]+?)(?:,\s*\{[^}]*\})?\)/,
    'export default $1'
  );

  result = result.replace(
    /module\.exports\s*=\s*withQRCode\(([^)]+?)(?:,\s*\{[^}]*\})?\)/,
    'module.exports = $1'
  );

  return result;
}

function buildImportLine(format: ConfigFormat): string {
  if (format === 'cjs') return `const withQRCode = require('next-qr');`;
  return `import withQRCode from 'next-qr';`;
}

function buildOptionsSnippet(opts: NextQRCodePluginOptions): string {
  const entries: string[] = [];
  if (opts.port !== undefined) entries.push(`port: ${opts.port}`);
  if (opts.path && opts.path !== '/') entries.push(`path: '${opts.path}'`);
  if (opts.protocol && opts.protocol !== 'http') entries.push(`protocol: '${opts.protocol}'`);
  return entries.length === 0 ? '' : `, { ${entries.join(', ')} }`;
}

function injectPluginIntoConfig(
  source: string,
  format: ConfigFormat,
  opts: NextQRCodePluginOptions
): string {
  const optSnippet = buildOptionsSnippet(opts);

  if (format === 'cjs') {
    return source.replace(
      /module\.exports\s*=\s*([\s\S]+?)(?=;?\s*$)/m,
      (_m, value) => `module.exports = withQRCode(${value.trim()}${optSnippet})`
    );
  }

  return source.replace(
    /export\s+default\s+([\s\S]+?)(?=;?\s*$)/m,
    (_m, value) => `export default withQRCode(${value.trim()}${optSnippet})`
  );
}

function prependImport(source: string, importLine: string): string {
  if (source.includes(importLine)) return source;
  const lines = source.split('\n');
  let lastImportIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i] ?? '';
    if (l.match(/^\s*(import |const .+ = require)/)) {
      lastImportIdx = i;
    } else if (lastImportIdx >= 0) {
      break;
    }
  }
  lines.splice(lastImportIdx + 1, 0, importLine);
  return lines.join('\n');
}

export async function runInit(opts: InitOptions = {}): Promise<void> {
  const cwd = process.cwd();

  clack.intro('next-qr init');

  if (!isNextProject(cwd)) {
    clack.outro('No Next.js project detected. Run this command inside a Next.js app directory.');
    process.exitCode = 1;
    return;
  }

  const configPath = findNextConfigFile(cwd);
  if (!configPath) {
    clack.outro('Could not find a Next.js config file (next.config.ts / .js / .mjs / .cjs).');
    process.exitCode = 1;
    return;
  }

  const format = detectConfigFormat(configPath);
  const pm = detectPackageManager(cwd);
  const relConfig = path.relative(cwd, configPath);

  if (!opts.quiet) {
    clack.log.info(`Found config: ${relConfig}`);
  }

  if (hasWithQRCode(configPath) && !opts.force) {
    clack.outro(`withQRCode is already present in ${relConfig}. Use --force to re-inject.`);
    return;
  }

  const scriptPort = detectDevPort(cwd);
  const pluginOpts: NextQRCodePluginOptions = {};

  if (scriptPort !== null) {
    pluginOpts.port = scriptPort;
    if (!opts.quiet) {
      clack.log.info(`Detected port ${scriptPort} from package.json dev script.`);
    }
  }

  if (!opts.skip && !opts.check) {
    const onCancel = () => {
      printThanksMessage();
      process.exit(0);
    };

    const confirmed = await clack.confirm({
      message: `Inject withQRCode into ${relConfig}?`,
      initialValue: true,
    });
    if (clack.isCancel(confirmed) || !confirmed) {
      onCancel();
      return;
    }
  }

  let originalSource = fs.readFileSync(configPath, 'utf-8');

  if (opts.force && hasWithQRCode(configPath)) {
    originalSource = stripWithQRCode(originalSource);
  }

  const importLine = buildImportLine(format);
  let newSource = sanitizeNextConfigContent(originalSource);
  newSource = prependImport(newSource, importLine);
  newSource = injectPluginIntoConfig(newSource, format, pluginOpts);

  if (opts.check) {
    clack.log.step('--- original ---');
    console.log(originalSource);
    clack.log.step('--- new ---');
    console.log(newSource);
    clack.outro('Dry-run complete. No files were changed.');
    return;
  }

  fs.writeFileSync(configPath, newSource, 'utf-8');

  if (!opts.quiet) {
    clack.log.success(`Updated ${relConfig}`);
  }

  await ensurePackageInstalled(pm, cwd, opts.quiet ?? false);

  clack.outro(
    [
      'next-qr is configured.',
      '',
      'Run your dev server as usual:',
      `  ${pm} run dev`,
      '',
      'QR codes will be printed automatically when the server is ready.',
    ].join('\n')
  );
}
