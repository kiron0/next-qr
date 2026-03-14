import { defineConfig } from "tsup";

export default defineConfig([
  // ESM build — main library + type declarations.
  // chalk (ESM-only) and uqr (pure ESM, zero-dep) are safe to bundle.
  // uqr has no dynamic require('fs') or CJS internals, so no ESM-bundle hazards.
  {
    entry: ["./src/index.ts"],
    format: ["esm"],
    dts: true,
    clean: true,
    minify: "terser",
    platform: "node",
    sourcemap: true,
    target: "node18",
    treeshake: true,
    noExternal: ["chalk", "uqr"],
    esbuildOptions(options) {
      options.drop = ["debugger"];
    },
  },
  // CJS build — require() compat shim for projects using CommonJS.
  {
    entry: {
      require: "./src/require.cts",
    },
    format: ["cjs"],
    clean: false,
    dts: false,
    minify: "terser",
    platform: "node",
    sourcemap: true,
    target: "node18",
    treeshake: true,
    noExternal: ["chalk", "uqr"],
    esbuildOptions(options) {
      options.drop = ["debugger"];
    },
  },
  // CLI binary — CJS. commander and @clack/prompts are real runtime deps,
  // kept external so the user's installed version is used.
  {
    entry: {
      "cli/index": "./src/cli/index.ts",
    },
    format: ["cjs"],
    clean: false,
    dts: false,
    minify: "terser",
    platform: "node",
    sourcemap: false,
    target: "node18",
    treeshake: true,
    external: ["commander", "@clack/prompts"],
    esbuildOptions(options) {
      options.drop = ["debugger"];
    },
  },
]);
