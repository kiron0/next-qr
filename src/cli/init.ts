import * as clack from '@clack/prompts';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { NextQRCodePluginOptions } from '../types';
import { printThanksMessage } from './messages';
import {
  type PackageManager,
  detectPackageManager,
  findNextConfigFile,
  hasWithQRCode,
  injectWithQRCode,
  resolveNextProject,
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
      return 'bun add next-qr';
    case 'pnpm':
      return 'pnpm add next-qr';
    case 'yarn':
      return 'yarn add next-qr';
    default:
      return 'npm install next-qr';
  }
}

async function ensurePackageInstalled(
  pm: PackageManager,
  cwd: string,
  quiet: boolean
): Promise<boolean> {
  if (isPackageInstalled(cwd)) {
    if (!quiet) clack.log.info('next-qr is already installed.');
    return true;
  }

  const installCmd = buildInstallCmd(pm);
  const spinner = clack.spinner();
  spinner.start(`Installing next-qr (${installCmd})…`);

  try {
    execSync(installCmd, { cwd, stdio: 'pipe' });
    spinner.stop('next-qr installed successfully.');
    return true;
  } catch {
    spinner.stop('Installation failed. Run manually:');
    clack.log.warn(`  ${installCmd}`);
    return false;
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

export async function runInit(opts: InitOptions = {}): Promise<void> {
  const cwd = process.cwd();
  const resolution = resolveNextProject(cwd);
  const projectRoot = resolution.projectRoot;

  clack.intro('next-qr init');

  if (!projectRoot) {
    if (resolution.candidates.length > 1) {
      clack.outro(
        [
          'Multiple Next.js projects detected. Run this command from the app you want to modify.',
          '',
          ...resolution.candidates.map(
            (candidate) => `  - ${path.relative(cwd, candidate) || '.'}`
          ),
        ].join('\n')
      );
    } else {
      clack.outro('No Next.js project detected. Run this command inside a Next.js app directory.');
    }
    process.exitCode = 1;
    return;
  }

  const configPath = findNextConfigFile(projectRoot);
  if (!configPath) {
    clack.outro(
      `Could not find a Next.js config file in ${path.relative(cwd, projectRoot) || '.'} (next.config.ts / .js / .mjs / .cjs).`
    );
    process.exitCode = 1;
    return;
  }

  const pm = detectPackageManager(projectRoot);
  const relConfig = path.relative(cwd, configPath);
  const relProjectRoot = path.relative(cwd, projectRoot);

  if (!opts.quiet) {
    if (relProjectRoot && relProjectRoot !== '.') {
      clack.log.info(`Using project: ${relProjectRoot}`);
    }
    clack.log.info(`Found config: ${relConfig}`);
  }

  if (hasWithQRCode(configPath) && !opts.force) {
    clack.outro(`withQRCode is already present in ${relConfig}. Use --force to re-inject.`);
    return;
  }

  const scriptPort = detectDevPort(projectRoot);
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

  const originalSource = fs.readFileSync(configPath, 'utf-8');
  const newSource = injectWithQRCode(originalSource, configPath, pluginOpts, opts.force ?? false);

  if (newSource === null) {
    clack.outro(
      `Could not update ${relConfig}. Unsupported config export format; use export default, export =, or a module.exports assignment.`
    );
    process.exitCode = 1;
    return;
  }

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

  if (!(await ensurePackageInstalled(pm, projectRoot, opts.quiet ?? false))) {
    clack.outro('Your Next.js config is ready, but next-qr still has to be installed.');
    process.exitCode = 1;
    return;
  }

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
