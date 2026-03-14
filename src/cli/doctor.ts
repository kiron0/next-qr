import fs from 'node:fs';
import path from 'node:path';
import {
  detectPackageManager,
  findNextConfigFile,
  hasWithQRCode,
  resolveNextProject,
} from './setup';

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

function checkIsNextProject(
  pkg: Record<string, unknown> | null,
  resolution: ReturnType<typeof resolveNextProject>,
  cwd: string
): Check {
  if (resolution.projectRoot === null && resolution.candidates.length > 1) {
    return {
      label: 'Next.js project',
      pass: false,
      detail: `Multiple projects found: ${resolution.candidates
        .map((candidate) => path.relative(cwd, candidate) || '.')
        .join(', ')}`,
    };
  }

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

function checkNextQrInstalled(pkg: Record<string, unknown> | null, cwd: string): Check {
  const pm = detectPackageManager(cwd);
  const deps = (pkg?.dependencies ?? {}) as Record<string, string>;
  const devDeps = (pkg?.devDependencies ?? {}) as Record<string, string>;
  const pass = !!((deps['next-qr'] as string) ?? (devDeps['next-qr'] as string));
  const installCommand =
    pm === 'bun'
      ? 'bun add -D next-qr'
      : pm === 'pnpm'
        ? 'pnpm add -D next-qr'
        : pm === 'yarn'
          ? 'yarn add -D next-qr'
          : 'npm install -D next-qr';
  return {
    label: 'next-qr installed',
    pass,
    detail: pass ? undefined : `Run: ${installCommand}`,
  };
}

function checkConfigExists(projectRoot: string | null, cwd: string): Check {
  const configPath = projectRoot ? findNextConfigFile(projectRoot) : null;
  return {
    label: 'next.config.* file found',
    pass: configPath !== null,
    detail: configPath
      ? path.relative(cwd, configPath) || '.'
      : 'Could not find next.config.ts / .js / .mjs / .cjs',
  };
}

function checkWithQRCodePresent(projectRoot: string | null): Check {
  const configPath = projectRoot ? findNextConfigFile(projectRoot) : null;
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
    detail: pass ? undefined : 'Run: next-qr init',
  };
}

export function runDoctor(): void {
  const cwd = process.cwd();
  const resolution = resolveNextProject(cwd);
  const projectRoot = resolution.projectRoot ?? cwd;
  const pkg = readPkg(projectRoot);

  const checks: Check[] = [
    checkIsNextProject(pkg, resolution, cwd),
    checkNextVersion(pkg),
    checkNextQrInstalled(pkg, projectRoot),
    checkConfigExists(resolution.projectRoot, cwd),
    checkWithQRCodePresent(resolution.projectRoot),
  ];

  console.log('\nnext-qr doctor\n');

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
    console.log('  All checks passed. next-qr is ready to use.\n');
  } else {
    console.log('  Some checks failed. Follow the suggestions above to fix them.\n');
    process.exitCode = 1;
  }
}
