import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { chromium } from "playwright";
import { writeRenderWrapper } from "./section.js";
import { RENDER_PORT, startViewerServer, viewerUrl } from "./viewer-server.js";

let browser;
let server; // { dir, handle } for the one render server

const getBrowser = async () => {
  if (!browser) {
    browser = await chromium.launch({ executablePath: process.env.JSCAD_CHROMIUM || undefined });
  }
  return browser;
};

const closeServer = async () => {
  const old = server;
  server = undefined;
  await old?.handle.close();
};

const getServer = async (dir, timeoutMs) => {
  if (server?.dir === dir) return server.handle;
  await closeServer();
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const handle = await startViewerServer(dir, { port: RENDER_PORT });
      server = { dir, handle };
      return handle;
    } catch (err) {
      if (err.code !== "EADDRINUSE") throw err;
      if (Date.now() >= deadline) {
        throw new Error(
          `port ${RENDER_PORT} is in use: another render may be running, or set JSCAD_RENDER_PORT`,
        );
      }
      await new Promise((done) => setTimeout(done, 250));
    }
  }
};

// Map render `view` names to jscadui gizmo camera codes.
// The gizmo fires onRotationRequested(code) → ctrl.animateToCommonCamera(code).
// Single-letter codes: S=front, N=back, T=top, B=bottom, W=left, E=right.
// Compound codes ("TS") resolve to isometric-ish angles via getCommonRotCombined.
const VIEW_TO_GIZMO_CODE = {
  front: "S",
  back: "N",
  top: "T",
  bottom: "B",
  left: "W",
  right: "E",
  iso: "TS",
};

// The editor drawer takes half the layout, and the stats box, params panel, and
// menu sit on the canvas. Hiding them before the viewer lays out gives a canvas
// the size of the viewport.
const HIDE_UI = "#editor, #overlay, #menu, jscadui-gizmo { display: none !important; }";

const hideUi = (css) => {
  document.addEventListener("DOMContentLoaded", () => {
    const style = document.createElement("style");
    style.textContent = css;
    document.head.append(style);
  });
};

// The canvas and a grid-only scene appear before the model runs, so wait for
// handleEntities to fill #stats-content, or for the viewer's error bar.
const viewerSettled = () => {
  const bar = document.getElementById("error-bar");
  if (bar?.classList.contains("visible")) {
    const name = document.getElementById("error-name")?.textContent ?? "";
    const message = document.getElementById("error-message")?.textContent ?? "";
    return { error: `${name}${message}`.split("    at ")[0].trim() };
  }
  return document.getElementById("stats-content")?.childElementCount ? { ok: true } : false;
};

const waitForModel = async (page, timeoutMs, model) => {
  let settled;
  try {
    const handle = await page.waitForFunction(viewerSettled, null, {
      timeout: timeoutMs,
      polling: 100,
    });
    settled = await handle.jsonValue();
  } catch (err) {
    if (err.name !== "TimeoutError") throw err;
    throw new Error(`render timeout: ${model} did not finish in the viewer within ${timeoutMs} ms`);
  }
  if (settled.error) throw new Error(`model error in viewer: ${settled.error}`);
};

const applyView = async (page, view) => {
  const code = VIEW_TO_GIZMO_CODE[view];
  if (!code) throw new Error(`unknown view "${view}"`);
  const applied = await page.evaluate((c) => {
    const gizmo = document.querySelector("jscadui-gizmo");
    if (!gizmo?.onRotationRequested) return false;
    gizmo.onRotationRequested(c);
    return true;
  }, code);
  if (!applied) {
    throw new Error(
      `view preset "${view}" requested but the viewer gizmo camera API was unavailable`,
    );
  }
  // The viewer exposes no end-of-animation signal; its camera animation runs 200 ms.
  await page.waitForTimeout(400);
};

// Loads the model once and writes one PNG per view. `views` entries may be
// undefined for the viewer's default camera; `paths[i]` defaults to the temp dir.
// `section` ({ axis, offset, keep }) renders a generated wrapper that cuts the
// model with a boolean, so cut faces are closed solids in the item's color.
export const renderViews = async (modelPath, opts = {}) => {
  const {
    size = [800, 600],
    views = [undefined],
    paths = [],
    params,
    section,
    timeoutMs = 60000,
  } = opts;
  const dir = dirname(modelPath);
  const model = basename(modelPath);
  if (params && !model.endsWith(".js")) throw new Error("render -p needs a .js model");
  const { port } = await getServer(dir, timeoutMs);
  const b = await getBrowser();
  const page = await b.newPage({ viewport: { width: size[0], height: size[1] } });
  let wrapper;
  try {
    await page.addInitScript(hideUi, HIDE_UI);
    // Without the viewer's zoom-to-fit setting, small parts fill a few dozen pixels.
    await page.addInitScript(() => localStorage.setItem("engine.zoomToFit", "true"));
    if (section || params) wrapper = writeRenderWrapper(modelPath, { section, params });
    const target = wrapper ? basename(wrapper) : model;
    await page.goto(viewerUrl(port, target), { waitUntil: "load" });
    await waitForModel(page, timeoutMs, model);

    const renders = [];
    for (const [i, view] of views.entries()) {
      if (view) await applyView(page, view);
      const path =
        paths[i] ?? join(tmpdir(), `jscad-${model}-${view ?? "default"}-${size[0]}x${size[1]}.png`);
      await page.locator("canvas").first().screenshot({ path });
      renders.push({ view: view ?? null, path });
    }
    return renders;
  } finally {
    await page.close();
    if (wrapper) rmSync(wrapper, { force: true });
  }
};

export const renderModel = async (modelPath, opts = {}) => {
  const { size = [800, 600], outPath, view, params, timeoutMs } = opts;
  const [{ path }] = await renderViews(modelPath, {
    size,
    views: [view],
    paths: [outPath],
    params,
    timeoutMs,
  });
  return {
    path,
    width: size[0],
    height: size[1],
    ...(view != null ? { view } : {}),
    ...(params ? { params } : {}),
  };
};

export const closeRender = async () => {
  await closeServer();
  if (browser) {
    await browser.close();
    browser = undefined;
  }
};
