import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ORIGINAL_ARGV = [...process.argv];

const {
  createConnection,
  existsSync,
  getLocalNetworkUrls,
  printQRCodes,
  readFileSync,
  resolveSelfImportPath,
  spawn,
  unlinkSync,
  writeFileSync,
} = vi.hoisted(() => ({
  createConnection: vi.fn(),
  existsSync: vi.fn(),
  getLocalNetworkUrls: vi.fn(),
  printQRCodes: vi.fn(),
  readFileSync: vi.fn(),
  resolveSelfImportPath: vi.fn(),
  spawn: vi.fn(),
  unlinkSync: vi.fn(),
  writeFileSync: vi.fn(),
}));

vi.mock('../src/utils', () => ({
  getLocalNetworkUrls,
  printQRCodes,
}));

vi.mock('node:child_process', () => ({
  spawn,
}));

vi.mock('node:net', () => ({
  default: { createConnection },
  createConnection,
}));

vi.mock('node:fs', () => ({
  default: {
    existsSync,
    readFileSync,
    unlinkSync,
    writeFileSync,
  },
}));

vi.mock('node:module', () => ({
  createRequire: () => ({
    resolve: resolveSelfImportPath,
  }),
}));

async function loadPluginModule() {
  return import('../src/plugin');
}

function createCompiler(mode = 'development') {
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

function createReachableSocket() {
  return {
    destroy: vi.fn(),
    removeAllListeners: vi.fn(),
    setTimeout: vi.fn(),
    unref: vi.fn(),
    once: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
      if (event === 'connect') {
        handler();
      }

      return undefined;
    }),
  };
}

function createManagedSpawnedChild() {
  const handlers = new Map<string, (...args: unknown[]) => void>();

  return {
    child: {
      pid: 43210,
      once: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
        handlers.set(event, handler);
      }),
      unref: vi.fn(),
    },
    emit(event: string, ...args: unknown[]) {
      handlers.get(event)?.(...args);
    },
  };
}

async function runDetachedWatcherProcess(
  script: string,
  env: NodeJS.ProcessEnv
): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
  const { spawn: actualSpawn } =
    await vi.importActual<typeof import('node:child_process')>('node:child_process');

  return new Promise((resolve, reject) => {
    const child = actualSpawn(process.execPath, ['--input-type=module', '-e', script], {
      env,
      stdio: 'pipe',
    });

    child.once('error', reject);
    child.once('exit', (code, signal) => {
      resolve({ code, signal });
    });
  });
}

describe('NextQRCodePlugin', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    vi.useRealTimers();
    process.argv = [...ORIGINAL_ARGV];
    delete process.env.PORT;
    delete process.env.TURBOPACK;
    delete process.env.NEXTQR_NODE_EXECUTABLE;
    delete process.env.npm_node_execpath;
    resolveSelfImportPath.mockReturnValue('/tmp/next-qr-runtime.mjs');
    existsSync.mockReturnValue(false);
    readFileSync.mockImplementation((filePath: string | Buffer | URL) => {
      if (String(filePath).endsWith('package.json')) {
        return JSON.stringify({
          dependencies: {
            next: '16.1.6',
          },
        });
      }

      return '';
    });
  });

  it('prints only once per config by default', async () => {
    const { NextQRCodePlugin } = await loadPluginModule();
    const { compiler, runDone } = createCompiler();

    printQRCodes.mockReturnValue(['http://192.168.0.5:3000']);

    new NextQRCodePlugin({ port: 3000 }).apply(compiler);

    runDone();
    runDone();

    expect(printQRCodes).toHaveBeenCalledTimes(1);
    expect(printQRCodes).toHaveBeenCalledWith(3000, { port: 3000 });
  });

  it('warns once while offline and prints when the network returns', async () => {
    const { NextQRCodePlugin } = await loadPluginModule();
    const { compiler, runDone } = createCompiler();
    printQRCodes.mockReturnValue([]);
    getLocalNetworkUrls.mockReturnValue([]);
    new NextQRCodePlugin({ port: 3000 }).apply(compiler);

    runDone();
    runDone();
    expect(printQRCodes).toHaveBeenCalledTimes(1);

    getLocalNetworkUrls.mockReturnValue(['http://192.168.0.5:3000']);
    runDone();
    expect(printQRCodes).toHaveBeenCalledTimes(2);
  });

  it.each([
    [{}, '/shop'],
    [{ path: '/login' }, '/login'],
  ])('uses the base path unless a path is set', async (options, expected) => {
    process.env.NODE_ENV = 'development';
    spawn.mockReturnValue(createSpawnedChild());
    const { withQRCode } = await loadPluginModule();
    withQRCode({ basePath: '/shop' }, options);

    const { env } = spawn.mock.calls[0]![2];
    expect(JSON.parse(env.NEXTQR_OPTIONS).path).toBe(expected);
  });

  it('supports function configs', async () => {
    process.env.NODE_ENV = 'development';
    spawn.mockReturnValue(createSpawnedChild());
    const { withQRCode } = await loadPluginModule();
    const getConfig = withQRCode(async (phase) => ({ basePath: `/${phase}` }));
    const config = await getConfig('docs', {});

    expect(config.basePath).toBe('/docs');
    expect(config).toHaveProperty('turbopack');
    expect(spawn).toHaveBeenCalledTimes(1);
  });

  it('leaves the config alone with Turbopack before Next.js 16', async () => {
    process.env.NODE_ENV = 'development';
    spawn.mockReturnValue(createSpawnedChild());
    process.env.TURBOPACK = '1';
    readFileSync.mockReturnValue(JSON.stringify({ dependencies: { next: '^15.0.0' } }));
    const { withQRCode } = await loadPluginModule();

    expect(withQRCode({ reactStrictMode: true })).toEqual({ reactStrictMode: true });
    expect(spawn).toHaveBeenCalledTimes(1);
  });

  it('does not start a watcher in tests', async () => {
    process.env.NODE_ENV = 'test';
    const { withQRCode } = await loadPluginModule();
    withQRCode({});

    expect(spawn).not.toHaveBeenCalled();
  });

  it('never overwrites an existing lock file', async () => {
    process.env.NODE_ENV = 'development';
    spawn.mockReturnValue(createSpawnedChild());
    writeFileSync.mockImplementationOnce(() => {
      throw new Error('EEXIST');
    });
    const { withQRCode } = await loadPluginModule();

    expect(() => withQRCode({})).not.toThrow();
    expect(writeFileSync).toHaveBeenCalledWith(expect.any(String), '43210', {
      flag: 'wx',
      mode: 0o600,
    });
  });

  it('recovers when Webpack printing throws', async () => {
    const stderrWriteSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const { NextQRCodePlugin } = await loadPluginModule();
    const { compiler, runDone } = createCompiler();

    printQRCodes
      .mockImplementationOnce(() => {
        throw new Error('boom');
      })
      .mockReturnValueOnce(['http://192.168.0.5:3000']);

    new NextQRCodePlugin({ port: 3000 }).apply(compiler);

    runDone();
    runDone();

    expect(printQRCodes).toHaveBeenCalledTimes(2);
    expect(stderrWriteSpy).toHaveBeenCalledWith(
      '[next-qr] Failed to print Webpack QR codes: boom\n'
    );
    stderrWriteSpy.mockRestore();
  });

  it('falls back to PORT when no explicit port is provided', async () => {
    const { NextQRCodePlugin } = await loadPluginModule();
    const { compiler, runDone } = createCompiler();

    process.env.PORT = '4100';
    printQRCodes.mockReturnValue(['http://192.168.0.5:4100']);

    new NextQRCodePlugin().apply(compiler);
    runDone();

    expect(printQRCodes).toHaveBeenCalledWith(4100, {});
  });

  it('uses the command-line port when no explicit option is provided', async () => {
    const { NextQRCodePlugin } = await loadPluginModule();
    const { compiler, runDone } = createCompiler();

    process.argv = [...ORIGINAL_ARGV, '-p', '4300'];
    printQRCodes.mockReturnValue(['http://192.168.0.5:4300']);

    new NextQRCodePlugin().apply(compiler);
    runDone();

    expect(printQRCodes).toHaveBeenCalledWith(4300, {});
  });

  it('skips registration outside development mode', async () => {
    const { NextQRCodePlugin } = await loadPluginModule();
    const { compiler, runDone } = createCompiler('production');

    new NextQRCodePlugin({ port: 3000 }).apply(compiler);
    runDone();

    expect(compiler.hooks.done.tap).not.toHaveBeenCalled();
    expect(printQRCodes).not.toHaveBeenCalled();
  });
});

describe('withQRCode', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    process.argv = [...ORIGINAL_ARGV];
    delete process.env.PORT;
    delete process.env.NODE_ENV;
    delete process.env.NEXTQR_NODE_EXECUTABLE;
    delete process.env.npm_node_execpath;
    resolveSelfImportPath.mockReturnValue('/tmp/next-qr-runtime.mjs');
    existsSync.mockReturnValue(false);
    readFileSync.mockImplementation((filePath: string | Buffer | URL) => {
      if (String(filePath).endsWith('package.json')) {
        return JSON.stringify({
          dependencies: {
            next: '16.1.6',
          },
        });
      }

      return '';
    });
    spawn.mockReturnValue(createSpawnedChild());
    createConnection.mockImplementation(() => createReachableSocket());
  });

  it('preserves an existing webpack hook and appends the plugin in dev', async () => {
    const { NextQRCodePlugin, withQRCode } = await loadPluginModule();
    const existingWebpack = vi.fn((config: { plugins?: unknown[] }) => ({
      ...config,
      plugins: [...(config.plugins ?? []), { constructor: { name: 'ExistingPlugin' } }],
    }));

    const wrapped = withQRCode(
      {
        reactStrictMode: true,
        webpack: existingWebpack,
      },
      { port: 3333, bundler: 'webpack' }
    );

    const result = wrapped.webpack?.({ plugins: [] }, { dev: true });

    expect(existingWebpack).toHaveBeenCalledTimes(1);
    expect(result?.plugins).toHaveLength(2);
    expect(result?.plugins?.[0]).toEqual({
      constructor: { name: 'ExistingPlugin' },
    });
    expect(result?.plugins?.[1]).toBeInstanceOf(NextQRCodePlugin);
  });

  it('does not add a duplicate plugin if one is already present', async () => {
    const { NextQRCodePlugin, withQRCode } = await loadPluginModule();
    const wrapped = withQRCode({ webpack: (config) => config }, { bundler: 'webpack' });
    const existingPlugin = new NextQRCodePlugin();

    const result = wrapped.webpack?.({ plugins: [existingPlugin] }, { dev: true });

    expect(result?.plugins).toEqual([existingPlugin]);
  });

  it('does not inject the plugin in non-dev builds', async () => {
    const { withQRCode } = await loadPluginModule();
    const result = withQRCode({ webpack: (config) => config }, { bundler: 'webpack' }).webpack?.(
      { plugins: [] },
      { dev: false }
    );

    expect(result?.plugins).toEqual([]);
  });

  it('detects turbopack mode and returns turbopack config without webpack', async () => {
    const { withQRCode } = await loadPluginModule();
    const result = withQRCode({}, { bundler: 'turbopack' });

    expect(result).not.toHaveProperty('webpack');
    expect(result).toHaveProperty('turbopack');
  });

  it('auto-detects turbopack for Next.js >= 16', async () => {
    process.env.NODE_ENV = 'development';

    const { withQRCode } = await loadPluginModule();
    const result = withQRCode({});

    expect(result).not.toHaveProperty('webpack');
    expect(result).toHaveProperty('turbopack');
    expect(spawn).toHaveBeenCalledTimes(1);
  });

  it('prefers webpack when an existing webpack hook is present', async () => {
    process.env.NODE_ENV = 'development';

    const { NextQRCodePlugin, withQRCode } = await loadPluginModule();
    const existingWebpack = vi.fn((config: { plugins?: unknown[] }) => config);
    const result = withQRCode({
      webpack: existingWebpack,
    });

    expect(result).toHaveProperty('webpack');
    expect(result).not.toHaveProperty('turbopack');
    expect(spawn).not.toHaveBeenCalled();

    const nextWebpackResult = result.webpack?.({ plugins: [] }, { dev: true });
    expect(existingWebpack).toHaveBeenCalledTimes(1);
    expect(nextWebpackResult?.plugins?.[0]).toBeInstanceOf(NextQRCodePlugin);
  });

  it('respects the bundler override option', async () => {
    const { NextQRCodePlugin, withQRCode } = await loadPluginModule();
    const wrapped = withQRCode({}, { bundler: 'webpack' });

    expect(wrapped).toHaveProperty('webpack');
    const result = wrapped.webpack?.({ plugins: [] }, { dev: true });
    expect(result?.plugins?.[0]).toBeInstanceOf(NextQRCodePlugin);
  });

  it('supports Next.js 12 Pages Router projects through the default webpack path', async () => {
    process.env.NODE_ENV = 'development';
    readFileSync.mockImplementation((filePath: string | Buffer | URL) => {
      if (String(filePath).endsWith('package.json')) {
        return JSON.stringify({
          dependencies: {
            next: '12.3.4',
          },
        });
      }

      return '';
    });

    const { NextQRCodePlugin, withQRCode } = await loadPluginModule();
    const wrapped = withQRCode({
      reactStrictMode: true,
    });

    expect(wrapped).toHaveProperty('webpack');
    expect(wrapped).not.toHaveProperty('turbopack');
    expect(spawn).not.toHaveBeenCalled();

    const result = wrapped.webpack?.({ plugins: [] }, { dev: true });
    expect(result?.plugins?.[0]).toBeInstanceOf(NextQRCodePlugin);
  });

  it('does not inject plugin when enabled is false', async () => {
    const { withQRCode } = await loadPluginModule();
    const original = { webpack: (config: unknown) => config };
    const result = withQRCode(original, { enabled: false });

    expect(result).toBe(original);
  });

  it('can force Turbopack mode even if the app already has a webpack hook', async () => {
    process.env.NODE_ENV = 'development';

    const { withQRCode } = await loadPluginModule();
    const existingWebpack = vi.fn((config: unknown) => config);
    const result = withQRCode(
      {
        webpack: existingWebpack,
      },
      { bundler: 'turbopack' }
    );

    expect(result).toHaveProperty('webpack');
    expect(result).toHaveProperty('turbopack');
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(result.webpack).toBe(existingWebpack);
  });

  it('spawns a detached Turbopack watcher in dev mode', async () => {
    process.env.NODE_ENV = 'development';
    process.env.NEXTQR_NODE_EXECUTABLE = '/usr/local/bin/node';

    const { withQRCode } = await loadPluginModule();
    withQRCode({}, { bundler: 'turbopack' });

    expect(spawn).toHaveBeenCalledTimes(1);
    expect(spawn).toHaveBeenCalledWith(
      '/usr/local/bin/node',
      expect.arrayContaining(['--input-type=module', '-e', expect.any(String)]),
      expect.objectContaining({
        cwd: process.cwd(),
        detached: true,
        stdio: 'inherit',
        env: expect.objectContaining({
          NEXTQR_IMPORT_URL: expect.stringMatching(/^file:/),
          NEXTQR_PARENT_PID: String(process.pid),
          NEXTQR_PORT: '3000',
        }),
      })
    );
    expect(writeFileSync).toHaveBeenCalledTimes(1);
  });

  it('executes the detached watcher script end-to-end with an explicit import target', async () => {
    process.env.NODE_ENV = 'development';
    const { withQRCode } = await loadPluginModule();
    const actualFs = await vi.importActual<typeof import('node:fs')>('node:fs');
    const tempDir = actualFs.mkdtempSync(path.join(os.tmpdir(), 'next-qr-watcher-'));
    const markerPath = path.join(tempDir, 'marker.json');
    const modulePath = path.join(tempDir, 'watcher-target.mjs');

    actualFs.writeFileSync(
      modulePath,
      [
        "import fs from 'node:fs';",
        `const markerPath = ${JSON.stringify(markerPath)};`,
        'export function printQRCodes(port, options) {',
        "  fs.writeFileSync(markerPath, JSON.stringify({ port, options }), 'utf8');",
        "  return ['ok'];",
        '}',
        '',
      ].join('\n'),
      'utf8'
    );

    try {
      withQRCode({}, { bundler: 'turbopack', startupDelay: 0, startupTimeout: 2_000 });

      const spawnCall = spawn.mock.calls[0];
      expect(spawnCall).toBeDefined();

      const [_, args, options] = spawnCall!;
      const script = (args as string[])[2]?.replace(
        'const ready = await waitForPort();',
        'const ready = true;'
      );
      const port = 4310;

      expect(typeof script).toBe('string');
      expect(port).toBeGreaterThan(0);

      const env = {
        ...(options as { env: NodeJS.ProcessEnv }).env,
        NEXTQR_IMPORT_URL: pathToFileURL(modulePath).href,
        NEXTQR_PORT: String(port),
      };

      const result = await runDetachedWatcherProcess(script!, env);

      expect(result).toEqual({ code: 0, signal: null });
      expect(actualFs.existsSync(markerPath)).toBe(true);
      expect(JSON.parse(actualFs.readFileSync(markerPath, 'utf8'))).toEqual({
        options: {
          enabled: undefined,
          excludeHosts: undefined,
          hostFamily: undefined,
          includeHosts: undefined,
          once: undefined,
          path: undefined,
          port: undefined,
          preferInterface: undefined,
          protocol: undefined,
        },
        port,
      });
    } finally {
      actualFs.rmSync(tempDir, { force: true, recursive: true });
    }
  }, 15_000);

  it('passes the command-line port to the Turbopack watcher', async () => {
    process.env.NODE_ENV = 'development';
    process.argv = [...ORIGINAL_ARGV, '--port', '4300'];

    const { withQRCode } = await loadPluginModule();
    withQRCode({}, { bundler: 'turbopack' });

    expect(spawn).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Array),
      expect.objectContaining({
        env: expect.objectContaining({
          NEXTQR_PARENT_PID: String(process.pid),
          NEXTQR_PORT: '4300',
        }),
      })
    );
  });

  it('does not spawn another watcher when the lock file belongs to a live pid', async () => {
    existsSync.mockReturnValue(true);
    readFileSync.mockReturnValue(String(process.pid));

    const { withQRCode } = await loadPluginModule();
    withQRCode({}, { bundler: 'turbopack' });

    expect(spawn).not.toHaveBeenCalled();
    expect(writeFileSync).not.toHaveBeenCalled();
  });

  it('allows a new watcher after the previous one exits with a failure', async () => {
    process.env.NODE_ENV = 'development';
    const first = createManagedSpawnedChild();
    const second = createManagedSpawnedChild();
    spawn.mockReturnValueOnce(first.child).mockReturnValueOnce(second.child);

    const { withQRCode } = await loadPluginModule();

    withQRCode({}, { bundler: 'turbopack' });
    expect(spawn).toHaveBeenCalledTimes(1);

    first.emit('exit', 1, null);

    withQRCode({}, { bundler: 'turbopack' });
    expect(spawn).toHaveBeenCalledTimes(2);
  });

  it('uses an in-process readiness watcher for filter/logger in Turbopack mode', async () => {
    process.env.NODE_ENV = 'development';

    const { withQRCode } = await loadPluginModule();
    const filter = vi.fn((url: string) => url.includes('192.168.'));
    const logger = { log: vi.fn(), warn: vi.fn() };

    withQRCode(
      {},
      {
        bundler: 'turbopack',
        filter,
        logger,
        startupDelay: 0,
        startupTimeout: 10,
      }
    );

    await Promise.resolve();
    await Promise.resolve();

    expect(spawn).not.toHaveBeenCalled();
    expect(printQRCodes).toHaveBeenCalledTimes(1);
    expect(printQRCodes).toHaveBeenCalledWith(
      3000,
      expect.objectContaining({
        bundler: 'turbopack',
        filter,
        logger,
        startupDelay: 0,
        startupTimeout: 10,
      })
    );
  });

  it('falls back to the in-process watcher when self import resolution is unavailable', async () => {
    process.env.NODE_ENV = 'development';
    resolveSelfImportPath.mockImplementation(() => {
      throw new Error('unresolvable');
    });

    const { withQRCode } = await loadPluginModule();

    withQRCode({}, { bundler: 'turbopack', startupDelay: 0, startupTimeout: 10 });

    await Promise.resolve();
    await Promise.resolve();

    expect(spawn).not.toHaveBeenCalled();
    expect(printQRCodes).toHaveBeenCalledTimes(1);
    expect(printQRCodes).toHaveBeenCalledWith(
      3000,
      expect.objectContaining({
        bundler: 'turbopack',
        startupDelay: 0,
        startupTimeout: 10,
      })
    );
  });

  it('recovers when in-process Turbopack printing throws', async () => {
    process.env.NODE_ENV = 'development';
    const stderrWriteSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const filter = vi.fn((url: string) => url.includes('192.168.'));

    printQRCodes
      .mockImplementationOnce(() => {
        throw new Error('boom');
      })
      .mockReturnValueOnce(['http://192.168.0.5:3000']);

    const { withQRCode } = await loadPluginModule();

    withQRCode(
      {},
      {
        bundler: 'turbopack',
        filter,
        startupDelay: 0,
        startupTimeout: 10,
      }
    );

    await Promise.resolve();
    await Promise.resolve();

    withQRCode(
      {},
      {
        bundler: 'turbopack',
        filter,
        startupDelay: 0,
        startupTimeout: 10,
      }
    );

    await Promise.resolve();
    await Promise.resolve();

    expect(spawn).not.toHaveBeenCalled();
    expect(printQRCodes).toHaveBeenCalledTimes(2);
    expect(stderrWriteSpy).toHaveBeenCalledWith(
      '[next-qr] Failed to print Turbopack QR codes: boom\n'
    );
    stderrWriteSpy.mockRestore();
  });

  it('warns when once:false is used in Turbopack mode', async () => {
    process.env.NODE_ENV = 'development';
    const stderrWriteSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

    const { withQRCode } = await loadPluginModule();
    withQRCode({}, { bundler: 'turbopack', once: false });

    expect(stderrWriteSpy).toHaveBeenCalledWith(
      '[next-qr] Turbopack mode does not support `once: false`; QR codes will print once when the dev server becomes reachable.\n'
    );
    expect(spawn).toHaveBeenCalledTimes(1);
    stderrWriteSpy.mockRestore();
  });
});

describe('findInvokingConfigDir', () => {
  it('detects a next.config path from structured stack frames', async () => {
    const { findInvokingConfigDir } = await loadPluginModule();

    const configDir = findInvokingConfigDir([
      {
        getFileName: () => '/repo/node_modules/next-qr/dist/index.mjs',
        getScriptNameOrSourceURL: () => null,
      },
      {
        getFileName: () => '/repo/apps/web/next.config.ts',
        getScriptNameOrSourceURL: () => null,
      },
    ]);

    expect(configDir).toBe('/repo/apps/web');
  });

  it('handles file URL stack frames for ESM configs', async () => {
    const { findInvokingConfigDir } = await loadPluginModule();

    const configPath = path.resolve('/repo/apps/web/next.config.mjs');

    const configDir = findInvokingConfigDir([
      {
        getFileName: () => 'file:///%2Finvalid',
        getScriptNameOrSourceURL: () => null,
      },
      {
        getFileName: () => pathToFileURL(configPath).href,
        getScriptNameOrSourceURL: () => null,
      },
    ]);

    expect(configDir).toBe(path.dirname(configPath));
  });
});
