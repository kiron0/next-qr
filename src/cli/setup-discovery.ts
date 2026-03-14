import fs from "node:fs";
import path from "node:path";

export type ConfigFormat = "ts" | "esm" | "cjs";
export type PackageManager = "bun" | "pnpm" | "yarn" | "npm";

const NEXT_CONFIG_CANDIDATES = [
  "next.config.ts",
  "next.config.mts",
  "next.config.js",
  "next.config.mjs",
  "next.config.cjs",
] as const;

/**
 * Returns the path to the first Next.js config file found in `cwd`, or `null`.
 */
export function findNextConfigFile(cwd: string): string | null {
  for (const name of NEXT_CONFIG_CANDIDATES) {
    const full = path.join(cwd, name);
    if (fs.existsSync(full)) return full;
  }
  return null;
}

/**
 * Infer the module format of the config file so the code-injection can emit
 * the right import/require syntax.
 */
export function detectConfigFormat(filePath: string): ConfigFormat {
  const ext = path.extname(filePath);
  if (ext === ".ts" || ext === ".mts") return "ts";
  if (ext === ".mjs") return "esm";
  if (ext === ".cjs") return "cjs";

  // .js — check the nearest package.json for "type": "module"
  const dir = path.dirname(filePath);
  const pkgPath = findNearestPackageJson(dir);
  if (pkgPath) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8")) as {
        type?: string;
      };
      if (pkg.type === "module") return "esm";
    } catch {
      // ignore parse errors
    }
  }
  return "cjs";
}

function findNearestPackageJson(dir: string): string | null {
  let current = dir;
  for (let i = 0; i < 10; i++) {
    const candidate = path.join(current, "package.json");
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

/**
 * Detect the package manager in use by inspecting lockfiles and the
 * `packageManager` field in package.json.
 */
export function detectPackageManager(cwd: string): PackageManager {
  const pkgPath = path.join(cwd, "package.json");
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8")) as {
        packageManager?: string;
      };
      if (typeof pkg.packageManager === "string") {
        const name = pkg.packageManager.split("@")[0]?.trim();
        if (name === "bun") return "bun";
        if (name === "pnpm") return "pnpm";
        if (name === "yarn") return "yarn";
        if (name === "npm") return "npm";
      }
    } catch {
      // fall through to lockfile detection
    }
  }

  if (fs.existsSync(path.join(cwd, "bun.lock"))) return "bun";
  if (fs.existsSync(path.join(cwd, "bun.lockb"))) return "bun";
  if (fs.existsSync(path.join(cwd, "pnpm-lock.yaml"))) return "pnpm";
  if (fs.existsSync(path.join(cwd, "yarn.lock"))) return "yarn";
  return "npm";
}

/** Returns true if the file already contains a `withQRCode` reference. */
export function hasWithQRCode(filePath: string): boolean {
  try {
    const content = fs.readFileSync(filePath, "utf-8");
    return content.includes("withQRCode");
  } catch {
    return false;
  }
}

/** Returns true when the given directory looks like a Next.js project. */
export function isNextProject(cwd: string): boolean {
  const pkgPath = path.join(cwd, "package.json");
  if (!fs.existsSync(pkgPath)) return false;
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    return !!(pkg.dependencies?.["next"] ?? pkg.devDependencies?.["next"]);
  } catch {
    return false;
  }
}
