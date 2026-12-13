import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const WORK_PORT = Number(process.env.JSCAD_PORT) || 7387;
export const RENDER_PORT = Number(process.env.JSCAD_RENDER_PORT) || 7397;

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LAUNCHER = "jscadui/apps/jscad-web";

export const buildName = (port) => `build_local_${port}`;

export const viewerUrl = (port, model) => `http://localhost:${port}/#/models/${model}`;

export const launcherDir = (siblingRoot = resolve(REPO_ROOT, "..")) =>
  resolve(siblingRoot, LAUNCHER);

export const importLauncher = (file, siblingRoot) =>
  import(pathToFileURL(join(launcherDir(siblingRoot), "scripts/local", file)).href);

const closeServer = (server) =>
  new Promise((done) => {
    server.close(done);
    server.closeAllConnections();
  });

// startLocal retries forever when only the frame port is taken.
const assertFree = (port) =>
  new Promise((done, fail) => {
    const probe = createServer().once("error", fail);
    probe.listen(port, () => probe.close(done));
  });

export const startViewerServer = async (directory, { port = WORK_PORT, siblingRoot } = {}) => {
  const webDir = launcherDir(siblingRoot);
  const { ensureLocalBuild } = await importLauncher("build.js", siblingRoot);
  const appDir = await ensureLocalBuild({
    webDir,
    port,
    outName: buildName(port),
    noBuild: true,
    sourceStamp: () => "jscad-work",
  }).catch(() => {
    throw new Error(`no viewer build for port ${port}: run npm run build:siblings in ${REPO_ROOT}`);
  });
  const { startLocal } = await importLauncher("server.js", siblingRoot);
  await assertFree(port + 1);
  const log = console.log;
  console.log = console.error;
  let started;
  try {
    started = await startLocal({
      appDir,
      frameDir: join(appDir, "frame"),
      modelDir: directory,
      relayHandler: async () => false,
      port,
    });
  } finally {
    console.log = log;
  }
  const { appServer, frameServer } = started;
  return {
    port,
    viewerUrl: (model) => viewerUrl(port, model),
    close: () => Promise.all([closeServer(appServer), closeServer(frameServer)]).then(() => {}),
  };
};
