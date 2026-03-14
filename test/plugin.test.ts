import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  existsSync,
  printQRCodes,
  readFileSync,
  spawn,
  unlinkSync,
  writeFileSync,
} = vi.hoisted(() => ({
  existsSync: vi.fn(),
  printQRCodes: vi.fn(),
  readFileSync: vi.fn(),
  spawn: vi.fn(),
  unlinkSync: vi.fn(),
  writeFileSync: vi.fn(),
}));

vi.mock("../src/utils", () => ({
  printQRCodes,
}));

vi.mock("node:child_process", () => ({
  spawn,
}));

vi.mock("node:fs", () => ({
  default: {
    existsSync,
    readFileSync,
    unlinkSync,
    writeFileSync,
  },
}));

async function loadPluginModule() {
  return import("../src/plugin");
}

function createCompiler(mode = "development") {
  let doneCallback = () => {};

  return {
    compiler: {
      options: {
        mode,
      },
      hooks: {
        done: {
          tap: vi.fn((_name: string, callback: () => void) => {
            doneCallback = callback;
          }),
        },
      },
    },
    runDone() {
      doneCallback();
    },
  };
}

function createSpawnedChild() {
  return {
    pid: 43210,
    once: vi.fn(),
    unref: vi.fn(),
  };
}

describe("NextQRCodePlugin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    delete process.env.PORT;
    delete process.env.NEXTQR_NODE_EXECUTABLE;
    delete process.env.npm_node_execpath;
    existsSync.mockReturnValue(false);
    readFileSync.mockImplementation((filePath: string | Buffer | URL) => {
      if (String(filePath).endsWith("package.json")) {
        return JSON.stringify({
          dependencies: {
            next: "16.1.6",
          },
        });
      }

      return "";
    });
  });

  it("prints only once per config by default", async () => {
    const { NextQRCodePlugin } = await loadPluginModule();
    const { compiler, runDone } = createCompiler();

    printQRCodes.mockReturnValue(["http://192.168.0.5:3000"]);

    new NextQRCodePlugin({ port: 3000 }).apply(compiler);

    runDone();
    runDone();

    expect(printQRCodes).toHaveBeenCalledTimes(1);
    expect(printQRCodes).toHaveBeenCalledWith(3000, { port: 3000 });
  });

  it("falls back to PORT when no explicit port is provided", async () => {
    const { NextQRCodePlugin } = await loadPluginModule();
    const { compiler, runDone } = createCompiler();

    process.env.PORT = "4100";
    printQRCodes.mockReturnValue(["http://192.168.0.5:4100"]);

    new NextQRCodePlugin().apply(compiler);
    runDone();

    expect(printQRCodes).toHaveBeenCalledWith(4100, {});
  });

  it("skips registration outside development mode", async () => {
    const { NextQRCodePlugin } = await loadPluginModule();
    const { compiler, runDone } = createCompiler("production");

    new NextQRCodePlugin({ port: 3000 }).apply(compiler);
    runDone();

    expect(compiler.hooks.done.tap).not.toHaveBeenCalled();
    expect(printQRCodes).not.toHaveBeenCalled();
  });
});

describe("withQRCode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    delete process.env.PORT;
    delete process.env.NODE_ENV;
    delete process.env.NEXTQR_NODE_EXECUTABLE;
    delete process.env.npm_node_execpath;
    existsSync.mockReturnValue(false);
    readFileSync.mockImplementation((filePath: string | Buffer | URL) => {
      if (String(filePath).endsWith("package.json")) {
        return JSON.stringify({
          dependencies: {
            next: "16.1.6",
          },
        });
      }

      return "";
    });
    spawn.mockReturnValue(createSpawnedChild());
  });

  it("preserves an existing webpack hook and appends the plugin in dev", async () => {
    const { NextQRCodePlugin, withQRCode } = await loadPluginModule();
    const existingWebpack = vi.fn((config: { plugins?: unknown[] }) => ({
      ...config,
      plugins: [
        ...(config.plugins ?? []),
        { constructor: { name: "ExistingPlugin" } },
      ],
    }));

    const wrapped = withQRCode(
      {
        reactStrictMode: true,
        webpack: existingWebpack,
      },
      // Explicit webpack override needed because Next.js 16 auto-selects turbopack.
      { port: 3333, bundler: "webpack" },
    );

    const result = wrapped.webpack?.({ plugins: [] }, { dev: true });

    expect(existingWebpack).toHaveBeenCalledTimes(1);
    expect(result?.plugins).toHaveLength(2);
    expect(result?.plugins?.[0]).toEqual({
      constructor: { name: "ExistingPlugin" },
    });
    expect(result?.plugins?.[1]).toBeInstanceOf(NextQRCodePlugin);
  });

  it("does not add a duplicate plugin if one is already present", async () => {
    const { NextQRCodePlugin, withQRCode } = await loadPluginModule();
    const wrapped = withQRCode(
      { webpack: (config) => config },
      { bundler: "webpack" },
    );
    const existingPlugin = new NextQRCodePlugin();

    const result = wrapped.webpack?.(
      { plugins: [existingPlugin] },
      { dev: true },
    );

    expect(result?.plugins).toEqual([existingPlugin]);
  });

  it("does not inject the plugin in non-dev builds", async () => {
    const { withQRCode } = await loadPluginModule();
    const result = withQRCode(
      { webpack: (config) => config },
      { bundler: "webpack" },
    ).webpack?.({ plugins: [] }, { dev: false });

    expect(result?.plugins).toEqual([]);
  });

  it("detects turbopack mode and returns turbopack config without webpack", async () => {
    const { withQRCode } = await loadPluginModule();
    const result = withQRCode({}, { bundler: "turbopack" });

    expect(result).not.toHaveProperty("webpack");
    expect(result).toHaveProperty("turbopack");
  });

  it("auto-detects turbopack for Next.js >= 16 via getNextMajor (regression test for match[0] fix)", async () => {
    // readFileSync is mocked to return next: "16.1.6" — after the match[0] fix
    // getNextMajor() correctly returns 16, triggering turbopack auto-detection.
    process.env.NODE_ENV = "development";

    const { withQRCode } = await loadPluginModule();
    const result = withQRCode({});

    expect(result).not.toHaveProperty("webpack");
    expect(result).toHaveProperty("turbopack");
    expect(spawn).toHaveBeenCalledTimes(1);
  });

  it("respects the bundler override option", async () => {
    const { NextQRCodePlugin, withQRCode } = await loadPluginModule();
    const wrapped = withQRCode({}, { bundler: "webpack" });

    expect(wrapped).toHaveProperty("webpack");
    const result = wrapped.webpack?.({ plugins: [] }, { dev: true });
    expect(result?.plugins?.[0]).toBeInstanceOf(NextQRCodePlugin);
  });

  it("does not inject plugin when enabled is false", async () => {
    const { withQRCode } = await loadPluginModule();
    const original = { webpack: (config: unknown) => config };
    const result = withQRCode(original, { enabled: false });

    expect(result).toBe(original);
  });

  it("can force Turbopack mode even if the app already has a webpack hook", async () => {
    process.env.NODE_ENV = "development";

    const { withQRCode } = await loadPluginModule();
    const result = withQRCode(
      {
        webpack: (config) => config,
      },
      { bundler: "turbopack" },
    );

    expect(result).not.toHaveProperty("webpack");
    expect(result).toHaveProperty("turbopack");
    expect(spawn).toHaveBeenCalledTimes(1);
  });

  it("spawns a detached Turbopack watcher in dev mode", async () => {
    process.env.NODE_ENV = "development";
    process.env.NEXTQR_NODE_EXECUTABLE = "/usr/local/bin/node";

    const { withQRCode } = await loadPluginModule();
    withQRCode({}, { bundler: "turbopack" });

    expect(spawn).toHaveBeenCalledTimes(1);
    expect(spawn).toHaveBeenCalledWith(
      "/usr/local/bin/node",
      expect.arrayContaining(["--input-type=module", "-e", expect.any(String)]),
      expect.objectContaining({
        cwd: process.cwd(),
        detached: true,
        stdio: "inherit",
        env: expect.objectContaining({
          NEXTQR_PORT: "3000",
        }),
      }),
    );
    expect(writeFileSync).toHaveBeenCalledTimes(1);
  });

  it("does not spawn another watcher when the lock file belongs to a live pid", async () => {
    existsSync.mockReturnValue(true);
    readFileSync.mockReturnValue(String(process.pid));

    const { withQRCode } = await loadPluginModule();
    withQRCode({}, { bundler: "turbopack" });

    expect(spawn).not.toHaveBeenCalled();
    expect(writeFileSync).not.toHaveBeenCalled();
  });
});
