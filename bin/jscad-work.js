#!/usr/bin/env node

import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { basename, extname, resolve as pathResolve } from "node:path";
import { commandSummary, runCli, SUBCOMMANDS } from "../lib/cli.js";
import {
  openBrowserWindow,
  runAgentSession,
  runInit,
  spawnServerProcess,
  waitForServerStart,
} from "../lib/init.js";
import { startViewerServer, viewerUrl, WORK_PORT } from "../lib/viewer-server.js";
import {
  ensureNotes,
  isServerRunning,
  jscadMd,
  modelTemplate,
  readConfig,
  STUDIO_ROOT,
  stopServer,
} from "../lib/workspace.js";

const cwd = process.cwd();
const args = process.argv.slice(2);
const command = args[0];

// Find .js files in current directory
const findModels = () => {
  if (!existsSync(cwd)) return [];
  return readdirSync(cwd)
    .filter((f) => f.endsWith(".js") && !f.startsWith(".") && !f.startsWith("jscad-render-"))
    .sort();
};

// JSCAD.md is always overwritten; NOTES.md is created once and never touched again.
const createJscadMd = (currentModel, serverPort) => {
  writeFileSync(pathResolve(cwd, "JSCAD.md"), jscadMd(currentModel, serverPort));
  console.log("✓ Created JSCAD.md");
  if (ensureNotes(cwd)) console.log("✓ Created NOTES.md");
};

// Create .jscad-studio config
const createConfig = (modelName, serverPort) => {
  const config = {
    workspace: basename(cwd),
    currentModel: modelName,
    serverPort: serverPort,
    pid: process.pid,
    viewerUrl: viewerUrl(serverPort, modelName),
  };

  writeFileSync(pathResolve(cwd, ".jscad-studio"), JSON.stringify(config, null, 2));
  console.log(`✓ Created .jscad-studio config`);
  return config;
};

// Main command logic (async IIFE to support await)
(async () => {
  // process.exitCode rather than process.exit(), so large JSON on a pipe is not cut off.
  if (SUBCOMMANDS.has(command)) {
    process.exitCode = await runCli(args);
    return;
  }

  if (command === "init") {
    process.exitCode = await runInit(args.slice(1), {
      cwd,
      spawnServer: spawnServerProcess,
      waitForServer: waitForServerStart,
      openBrowser: openBrowserWindow,
      runAgent: runAgentSession,
    });
    return;
  }

  if (command === "stop") {
    const res = stopServer(cwd);
    if (res.status === "stopped")
      console.log(`✓ stopped server (pid ${res.pid}, port ${res.port})`);
    else if (res.status === "stale")
      console.log("• removed stale .jscad-studio (server was not running)");
    else console.log("no running server");
    process.exit(0);
  }

  // The Claude Code marketplace entry runs this to find the plugin directory.
  if (command === "plugin-root") {
    console.log(STUDIO_ROOT);
    process.exit(0);
  }

  if (command === "live-params") {
    console.error(
      "live-params was removed: render with `jscad-work render -p JSON`, or change values in the tab's parameter panel",
    );
    process.exit(1);
  }

  if (!command) {
    console.log("Usage:");
    console.log(
      "  jscad-work init [model.js|directory] [--opencode]   Scaffold, start the server and browser, run claude (or opencode with --opencode)",
    );
    console.log("  jscad-work <model.js>        Start the work server for a model");
    console.log("  jscad-work stop              Stop the running server");
    console.log("  jscad-work plugin-root       Print the Claude Code plugin directory");
    console.log("");
    console.log("Model tools (JSON on stdout; add --help to any of them):");
    for (const line of commandSummary()) console.log(line);
    console.log("");
    console.log(
      "Single-command flow:  jscad-work init <model|directory>   (starts the server, browser, and claude)",
    );
    console.log("");
    const models = findModels();
    if (models.length > 0) {
      console.log("Models in current directory:");
      models.forEach((m) => {
        console.log(`  - ${m}`);
      });
    } else {
      console.log("No .js models found in current directory.");
    }
    process.exit(0);
  }

  console.log("");
  console.log("═══════════════════════════════════════════════════════════");
  console.log("  JSCAD AI Studio - Work Mode");
  console.log("═══════════════════════════════════════════════════════════");
  console.log("");

  let modelName = command;
  if (!extname(modelName)) modelName = `${modelName}.js`;

  const modelPath = pathResolve(cwd, modelName);
  if (!existsSync(modelPath)) {
    if (!modelName.endsWith(".js")) throw new Error(`no such model: ${modelName}`);
    console.log(`Creating new model: ${modelName}`);
    writeFileSync(modelPath, modelTemplate(modelName));
    console.log(`✓ Created ${modelName} from template`);
  }

  if (isServerRunning(cwd)) {
    const cfg = readConfig(cwd);
    console.log(`✓ server already running on port ${cfg.serverPort} (${cfg.viewerUrl})`);
    console.log("  Reusing it. Run 'jscad-work stop' to stop it.");
    process.exit(0);
  }

  // Start HTTP server to serve model files
  console.log("Starting HTTP server...");
  const { port, close } = await startViewerServer(cwd).catch((err) => {
    if (err.code !== "EADDRINUSE") throw err;
    console.error(
      `port ${WORK_PORT} or ${WORK_PORT + 1} is in use: stop the other server or set JSCAD_PORT`,
    );
    process.exit(1);
  });
  console.log(`✓ HTTP server running on port ${port}`);

  createJscadMd(modelName, port);
  const config = createConfig(modelName, port);

  console.log("");
  console.log("═══════════════════════════════════════════════════════════");
  console.log(`  Working on: ${modelName}`);
  console.log("═══════════════════════════════════════════════════════════");
  console.log("");
  console.log(`  ✓ Model: ${modelName}`);
  console.log(`  ✓ Server: http://localhost:${port}`);
  console.log(`  ✓ Viewer: ${config.viewerUrl}`);
  console.log("");
  console.log("  This server is running in the foreground (Ctrl+C to stop).");
  console.log("  For single-command startup instead: jscad-work init <model|directory>.");
  console.log("");
  console.log("═══════════════════════════════════════════════════════════");

  // Keep process running
  process.on("SIGINT", async () => {
    console.log("\nShutting down...");
    await close();
    process.exit(0);
  });
})().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
