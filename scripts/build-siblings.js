import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildName,
  importLauncher,
  launcherDir,
  RENDER_PORT,
  WORK_PORT,
} from "../lib/viewer-server.js";

const REPO_ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
const SIBLING_ROOT = resolve(REPO_ROOT, "..");

const fail = (name, status) => {
  console.error(`\nbuild:siblings failed at ${name} (exit ${status})`);
  process.exit(status || 1);
};

const STEPS = [
  { name: "jscad-anchors", cwd: resolve(SIBLING_ROOT, "jscad-anchors"), args: ["run", "build"] },
  { name: "jscad-fluent", cwd: resolve(SIBLING_ROOT, "jscad-fluent"), args: ["run", "build"] },
];

for (const step of STEPS) {
  console.log(`\n> ${step.name}: npm ${step.args.join(" ")}`);
  const result = spawnSync("npm", step.args, { cwd: step.cwd, stdio: "inherit" });
  if (result.status !== 0) fail(step.name, result.status);
}

const { ensureLocalBuild } = await importLauncher("build.js");
for (const port of [WORK_PORT, RENDER_PORT]) {
  console.log(`\n> jscadui viewer: port ${port}`);
  try {
    await ensureLocalBuild({
      webDir: launcherDir(),
      port,
      outName: buildName(port),
      force: true,
      sourceStamp: () => "jscad-work",
    });
  } catch (error) {
    console.error(error.message);
    fail(`jscadui viewer (port ${port})`, 1);
  }
}

console.log("\nbuild:siblings done");
