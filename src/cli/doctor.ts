import fs from 'node:fs';
import path from 'node:path';
import { detectPackageManager, findNextConfigFile, hasWithQRCode } from './setup';

const PASS_ICON = String.fromCodePoint(0x2705);
const FAIL_ICON = String.fromCodePoint(0x274c);

interface Check {
  label: string;
  pass: boolean;
  detail?: string;
}

function readPkg(cwd: string): Record<string, unknown> | null {
  const pkgPath = path.join(cwd, 'package.json');
  if (!fs.existsSync(pkgPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function checkIsNextProject(pkg: Record<string, unknown> | null): Check {
  const deps = (pkg?.dependencies ?? {}) as Record<string, string>;
  const devDeps = (pkg?.devDependencies ?? {}) as Record<string, string>;
  const pass = !!((deps['next'] as string) ?? (devDeps['next'] as string));
  return {
    label: 'Next.js project',
    pass,
    detail: pass ? undefined : "No 'next' dependency found in package.json",
  };
}

function checkNextVersion(pkg: Record<string, unknown> | null): Check {
  const deps = (pkg?.dependencies ?? {}) as Record<string, string>;
  const devDeps = (pkg?.devDependencies ?? {}) as Record<string, string>;
  const version = (deps['next'] ?? devDeps['next'] ?? '') as string;
  const match = version.match(/\d+/);
  const major = match ? parseInt(match[0], 10) : null;
  const pass = major !== null && major >= 12;
  return {
    label: 'Next.js version >= 12',
    pass,
    detail: version
      ? `Found: ${version}${!pass ? ' (minimum supported is 12)' : ''}`
      : 'Could not determine Next.js version',
  };
}

function checkNextqrInstalled(pkg: Record<string, unknown> | null): Check {
  const pm = detectPackageManager(process.cwd());
  const deps = (pkg?.dependencies ?? {}) as Record<string, string>;
  const devDeps = (pkg?.devDependencies ?? {}) as Record<string, string>;
  const pass = !!((deps['nextqr'] as string) ?? (devDeps['nextqr'] as string));
  const installCommand =
    pm === 'bun'
      ? 'bun add -D nextqr'
      : pm === 'pnpm'
        ? 'pnpm add -D nextqr'
        : pm === 'yarn'
          ? 'yarn add -D nextqr'
          : 'npm install -D nextqr';
  return {
    label: 'nextqr installed',
    pass,
    detail: pass ? undefined : `Run: ${installCommand}`,
  };
}

function checkConfigExists(cwd: string): Check {
  const configPath = findNextConfigFile(cwd);
  return {
    label: 'next.config.* file found',
    pass: configPath !== null,
    detail: configPath ?? 'Could not find next.config.ts / .js / .mjs / .cjs',
  };
}

function checkWithQRCodePresent(cwd: string): Check {
  const configPath = findNextConfigFile(cwd);
  if (!configPath) {
    return {
      label: 'withQRCode present in config',
      pass: false,
      detail: 'No config file found',
    };
  }
  const pass = hasWithQRCode(configPath);
  return {
    label: 'withQRCode present in config',
    pass,
    detail: pass ? undefined : 'Run: nextqr init',
  };
}

export function runDoctor(): void {
  const cwd = process.cwd();
  const pkg = readPkg(cwd);

  const checks: Check[] = [
    checkIsNextProject(pkg),
    checkNextVersion(pkg),
    checkNextqrInstalled(pkg),
    checkConfigExists(cwd),
    checkWithQRCodePresent(cwd),
  ];

  console.log('\nnextqr doctor\n');

  let allPassed = true;
  for (const check of checks) {
    const icon = check.pass ? PASS_ICON : FAIL_ICON;
    console.log(`  ${icon}  ${check.label}`);
    if (check.detail) {
      console.log(`        ${check.detail}`);
    }
    if (!check.pass) allPassed = false;
  }

  console.log();
  if (allPassed) {
    console.log('  All checks passed. nextqr is ready to use.\n');
  } else {
    console.log('  Some checks failed. Follow the suggestions above to fix them.\n');
    process.exitCode = 1;
  }
}
