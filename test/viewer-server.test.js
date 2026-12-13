import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { startViewerServer } from "../lib/viewer-server.js";

const WORK_PORT = 7387;

let srv;
afterEach(async () => {
  await srv?.close();
  srv = undefined;
});

const modelDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "viewer-"));
  writeFileSync(join(dir, "cube.js"), "export const main = () => []");
  return dir;
};

test("serves the viewer app and the model directory", async () => {
  srv = await startViewerServer(modelDir(), { port: WORK_PORT });
  const app = await fetch(`http://localhost:${WORK_PORT}/`);
  expect(app.status).toBe(200);
  expect(await app.text()).toContain("<html");
  const fs = await fetch(`http://localhost:${WORK_PORT}/api/fs`, {
    headers: { origin: `http://localhost:${WORK_PORT}` },
  });
  expect(fs.status).toBe(200);
  expect((await fs.json()).files.map((f) => f.path)).toContain("cube.js");
  const frame = await fetch(`http://localhost:${WORK_PORT + 1}/`);
  expect(frame.status).toBe(200);
  expect(frame.headers.get("content-security-policy")).toBe(
    `frame-ancestors http://localhost:${WORK_PORT}`,
  );
});

test("viewerUrl names the model under /models/", async () => {
  srv = await startViewerServer(modelDir(), { port: WORK_PORT });
  expect(srv.viewerUrl("cube.js")).toBe(`http://localhost:${WORK_PORT}/#/models/cube.js`);
});

test("rejects with the build command when the port has no build", async () => {
  await expect(startViewerServer(modelDir(), { port: 7399 })).rejects.toThrow(
    /no viewer build for port 7399: run npm run build:siblings in \//,
  );
});

test("rejects with EADDRINUSE when the port is taken", async () => {
  srv = await startViewerServer(modelDir(), { port: WORK_PORT });
  await expect(startViewerServer(modelDir(), { port: WORK_PORT })).rejects.toMatchObject({
    code: "EADDRINUSE",
  });
});

test("launcher output stays off stdout", async () => {
  const write = vi.spyOn(process.stdout, "write");
  try {
    srv = await startViewerServer(modelDir(), { port: WORK_PORT });
    expect(write.mock.calls.some(([text]) => String(text).includes("compute frame"))).toBe(false);
  } finally {
    write.mockRestore();
  }
});

test("rejects with EADDRINUSE when only the frame port is taken", async () => {
  const holder = createServer();
  await new Promise((done) => holder.listen(WORK_PORT + 1, done));
  try {
    await expect(startViewerServer(modelDir(), { port: WORK_PORT })).rejects.toMatchObject({
      code: "EADDRINUSE",
    });
  } finally {
    await new Promise((done) => holder.close(done));
  }
});

test("close frees both ports", async () => {
  const first = await startViewerServer(modelDir(), { port: WORK_PORT });
  await first.close();
  srv = await startViewerServer(modelDir(), { port: WORK_PORT });
});
