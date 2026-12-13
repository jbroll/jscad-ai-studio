import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, expect, test } from "vitest";
import { decodePng, diffImages } from "../lib/png.js";
import { closeRender, renderModel, renderViews } from "../lib/render.js";
import { RENDER_PORT } from "../lib/viewer-server.js";

const fx = (n) => new URL(`./fixtures/${n}`, import.meta.url).pathname;
const pngSize = (path) => {
  const png = readFileSync(path);
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
};

afterAll(closeRender);

test("renders a PNG of the model at the requested size", async () => {
  const r = await renderModel(fx("cube.js"), { size: [640, 480] });
  expect(existsSync(r.path)).toBe(true);
  expect(statSync(r.path).size).toBeGreaterThan(1000);
  expect(r.width).toBe(640);
  expect(pngSize(r.path)).toEqual([640, 480]);
}, 60000);

test("renders a non-empty PNG of a .scad model", async () => {
  const r = await renderModel(fx("cube.scad"), { size: [640, 480] });
  expect(existsSync(r.path)).toBe(true);
  expect(statSync(r.path).size).toBeGreaterThan(1000);
}, 60000);

test("renders a view preset to a non-empty PNG", async () => {
  const r = await renderModel(fx("cube.js"), { size: [400, 300], view: "front" });
  expect(existsSync(r.path)).toBe(true);
  expect(statSync(r.path).size).toBeGreaterThan(1000);
}, 60000);

test("renders several views from one page load", async () => {
  const renders = await renderViews(fx("cube.js"), { size: [400, 300], views: ["top", "iso"] });
  expect(renders.map((r) => r.view)).toEqual(["top", "iso"]);
  const [top, iso] = renders.map((r) => readFileSync(r.path));
  expect(pngSize(renders[1].path)).toEqual([400, 300]);
  expect(top.equals(iso)).toBe(false);
}, 60000);

test("decodes real viewer PNGs and pixel-diffs two views", async () => {
  const renders = await renderViews(fx("cube.js"), { size: [320, 240], views: ["top", "iso"] });
  const [top, iso] = renders.map((r) => decodePng(readFileSync(r.path)));
  expect([top.width, top.height]).toEqual([320, 240]);
  expect(diffImages(top, top).differingPixels).toBe(0);
  expect(diffImages(top, iso).differingPixels).toBeGreaterThan(100);
}, 60000);

test("renders a section that differs from the whole model and removes its wrapper", async () => {
  const opts = { size: [400, 300], views: ["front"] };
  const [whole] = await renderViews(fx("tube.js"), opts);
  const wholePng = readFileSync(whole.path);
  const [cut] = await renderViews(fx("tube.js"), {
    ...opts,
    section: { axis: "y", offset: null, keep: "+" },
  });
  expect(readFileSync(cut.path).equals(wholePng)).toBe(false);
  const leftovers = readdirSync(dirname(fx("tube.js"))).filter((f) =>
    f.startsWith("jscad-render-"),
  );
  expect(leftovers).toEqual([]);
}, 60000);

test("reports a section offset outside the model as a viewer error", async () => {
  await expect(
    renderViews(fx("tube.js"), {
      size: [400, 300],
      section: { axis: "z", offset: 99, keep: "-" },
    }),
  ).rejects.toThrow(/section offset 99 is outside/);
}, 60000);

test("reports a model that throws in the viewer instead of capturing an empty scene", async () => {
  const err = await renderModel(fx("broken.js"), { size: [400, 300] }).catch((e) => e);
  expect(err.message).toMatch(/model error in viewer: .*nonExistentMethod/);
  expect(err.message).not.toContain(" at ");
}, 60000);

test("names the timeout when the viewer does not finish", async () => {
  await expect(renderModel(fx("cube.js"), { size: [400, 300], timeoutMs: 1 })).rejects.toThrow(
    /render timeout: cube\.js .* 1 ms/,
  );
}, 60000);

test("renders with injected params to a non-empty PNG", async () => {
  const r = await renderModel(fx("cube.js"), { size: [400, 300], params: { size: 18 } });
  expect(existsSync(r.path)).toBe(true);
  expect(statSync(r.path).size).toBeGreaterThan(1000);
  expect(r.params).toEqual({ size: 18 });
}, 60000);

test("renders different pixels with injected params", async () => {
  const opts = { size: [400, 300], view: "front" };
  const out = (name) => join(tmpdir(), `jscad-work-params-${process.pid}-${name}.png`);
  const plain = await renderModel(fx("wide.js"), { ...opts, outPath: out("plain") });
  const bigger = await renderModel(fx("wide.js"), {
    ...opts,
    outPath: out("wide"),
    params: { width: 30 },
  });
  expect(readFileSync(bigger.path).equals(readFileSync(plain.path))).toBe(false);
}, 60000);

test("applies dotted params to a nested parameter group", async () => {
  const opts = { size: [400, 300], view: "front" };
  const out = (name) => join(tmpdir(), `jscad-work-nested-${process.pid}-${name}.png`);
  const plain = await renderModel(fx("nested.js"), { ...opts, outPath: out("plain") });
  const wider = await renderModel(fx("nested.js"), {
    ...opts,
    outPath: out("wider"),
    params: { "motor.width": 30 },
  });
  expect(readFileSync(wider.path).equals(readFileSync(plain.path))).toBe(false);
}, 60000);

test("combines params with a section", async () => {
  const opts = {
    size: [400, 300],
    views: ["front"],
    section: { axis: "y", offset: null, keep: "+" },
  };
  const out = (name) => join(tmpdir(), `jscad-work-combined-${process.pid}-${name}.png`);
  const [sectionOnly] = await renderViews(fx("nested.js"), { ...opts, paths: [out("section")] });
  const [combined] = await renderViews(fx("nested.js"), {
    ...opts,
    paths: [out("combined")],
    params: { "motor.width": 30 },
  });
  expect(readFileSync(combined.path).equals(readFileSync(sectionOnly.path))).toBe(false);
}, 60000);

test("refuses params on a .scad model", async () => {
  await expect(
    renderModel(fx("cube.scad"), { size: [400, 300], params: { size: 18 } }),
  ).rejects.toThrow(/render -p needs a \.js model/);
});

test("waits for a busy render port, then names it", async () => {
  await closeRender();
  const holder = createServer();
  await new Promise((done) => holder.listen(RENDER_PORT, done));
  try {
    await expect(renderModel(fx("cube.js"), { size: [400, 300], timeoutMs: 1500 })).rejects.toThrow(
      /port 7397 is in use.*JSCAD_RENDER_PORT/,
    );
  } finally {
    await new Promise((done) => holder.close(done));
  }
}, 20000);

test("renders a model that uses jscad-anchors", async () => {
  const r = await renderModel(fx("anchored-plate.js"), { size: [400, 300] });
  expect(existsSync(r.path)).toBe(true);
  expect(statSync(r.path).size).toBeGreaterThan(1000);
}, 60000);
