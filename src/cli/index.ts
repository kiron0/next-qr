#!/usr/bin/env node
import { Command } from "commander";
import { runDoctor } from "./doctor";
import { runInit } from "./init";

const program = new Command();

program
  .name("nextqr")
  .description("CLI helper for the nextqr package")
  .version(
    (() => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        return (require("../../package.json") as { version: string }).version;
      } catch {
        return "0.0.0";
      }
    })(),
  );

program
  .command("init")
  .description(
    "Inject withQRCode into your Next.js config and install the package",
  )
  .option("--skip", "Skip interactive prompts and use defaults")
  .option("--force", "Re-inject even if withQRCode is already present")
  .option(
    "--check",
    "Dry-run: report planned changes without writing any files",
  )
  .option("--quiet", "Suppress non-essential output")
  .action(
    async (opts: {
      skip?: boolean;
      force?: boolean;
      check?: boolean;
      quiet?: boolean;
    }) => {
      try {
        await runInit(opts);
      } catch (err) {
        console.error(
          "[nextqr]",
          err instanceof Error ? err.message : String(err),
        );
        process.exitCode = 1;
      }
    },
  );

program
  .command("doctor")
  .description("Check nextqr setup in the current Next.js project")
  .action(() => {
    try {
      runDoctor();
    } catch (err) {
      console.error(
        "[nextqr]",
        err instanceof Error ? err.message : String(err),
      );
      process.exitCode = 1;
    }
  });

// Graceful exit on Ctrl-C / SIGTERM
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    console.log("\nAborted.");
    process.exit(0);
  });
}

program.parseAsync(process.argv).catch((err: unknown) => {
  console.error("[nextqr]", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
