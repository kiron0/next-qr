import { defineConfig } from "tsup";

export default defineConfig([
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
    noExternal: ["uqr"],
    esbuildOptions(options) {
      options.drop = ["debugger"];
    },
  },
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
    noExternal: ["uqr"],
    esbuildOptions(options) {
      options.drop = ["debugger"];
    },
  },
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
