# Viewer server on jscadui's local launcher: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `jscad-work render` and the `jscad-work <model>` browser tab work again against current jscadui.

**Architecture:** `lib/viewer-server.js` stops proxying jscad.rkroll.com and stops serving a bare viewer build. It imports jscadui's local launcher (`startLocal`, `ensureLocalBuild`) from the sibling checkout and starts it on a fixed port pair: app on the port, compute frame on the port above. The launcher already serves the model directory, reloads the tab on file changes, and ships fluent and anchors in the frame, so the bridge script, the package overrides and the proxy are deleted.

**Tech stack:** Node ESM, Playwright, vitest, jscadui `apps/jscad-web/scripts/local/`.

**Spec:** the first two "Model tools" items in `docs/backlog.md`, plus the findings below.

## Findings this plan rests on

Measured 2026-12-13 by running `node ../jscadui/apps/jscad-web/scripts/jscad.mjs test/fixtures/cube.js --port 7397` with `JSCAD_TRACKED=1 JSCAD_NO_OPEN=1 JSCAD_LOCAL_OUT=build_local_7397` and loading pages in headless Chromium:

- `http://localhost:7397/#/models/cube.js`, `cube.scad` and `anchored-plate.js` fill `#stats-content`. `broken.js` sets `#error-bar.visible` with `#error-name` `TypeError: ` and a message containing `nonExistentMethod`. `#editor`, `#overlay`, `#menu` and `jscadui-gizmo` (with `onRotationRequested`) still exist. `lib/render.js`'s wait and view logic needs no change.
- The page must be opened at `localhost`, not `127.0.0.1`: the app and frame origins are baked into the build as `http://localhost:<port>` and `http://localhost:<port+1>`.
- `ensureLocalBuild({ webDir, port, outName, force, noBuild, sourceStamp })` (`scripts/local/build.js`) builds into `<webDir>/<outName>` and writes a marker with both origins and a source stamp. It reuses the directory when the marker matches. With `noBuild: true` it throws instead of building. jscadui ignores `build_local*`.
- `startLocal({ appDir, frameDir, modelDir, relayHandler, fetchHandler, searchHandler, port })` (`scripts/local/server.js`) returns `{ appServer, frameServer, url }`. `relayHandler` is called for `/api/relay/*` and must return a boolean. With a fixed port it rejects with `EADDRINUSE` when the app port is taken.
- The launcher hides any path segment starting with `.` from `/models/` and `/api/fs`. The section wrapper `.jscad-section-<pid>-<model>.js` is therefore invisible to the page.
- The page reads the model directory through `/api/fs` and watches `/api/fs/events`, so the tab reloads on file changes without our bridge.
- jscadui removed `window.jscadStudio` in `9f0716da`. Nothing in the page accepts parameter values from outside.

## Global constraints

- Repo `/home/john/src/jscad-ai-studio`, branch `local-packages`, in the main checkout. Commit there. Do not push, do not open a PR, do not land.
- Change nothing in `/home/john/src/jscadui`.
- Ports: work server `JSCAD_PORT`, default `7387`. Render server `JSCAD_RENDER_PORT`, default `7397`. Build directory for port N is `../jscadui/apps/jscad-web/build_local_<N>`. 7377 is left to jscadui's own `jscad` command.
- Builds are made only by `npm run build:siblings`. The servers pass `noBuild: true` and a constant source stamp `"jscad-work"`, so a jscadui commit or a dirty jscadui tree does not trigger a rebuild in the middle of a `render` whose stdout is JSON.
- The pre-commit hook enforces Biome, type-check, knip, a 500-line source cap and an 800-line test cap, and refuses TSDoc tags (`@param`, `@returns`). `git commit` runs it. Never pass `--no-verify`.
- Comments: none unless they give a reason the code cannot. Docs in plain words, no em dashes.
- End every commit message with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.
- Never start a server or a `jscad-work render` without a bound: wrap manual runs in `timeout 120`.

## Review focus

1. Port already in use (a second `jscad-work <model>`, or two renders at once). The work server exits with a message naming `JSCAD_PORT`. A render waits for the port until its timeout, then fails with a message naming `JSCAD_RENDER_PORT`. Tests in Tasks 1 and 2.
2. No build for the port. Both servers fail with `no viewer build for port <N>: run npm run build:siblings in <repo root>`. Test in Task 1.
3. Model in a directory with a `.gitignore` that ignores the wrapper name. Not covered. `/api/fs` lists by `git ls-files --others --exclude-standard`. Left as is: the wrapper name is unlikely to be ignored, and `/models/<file>` is served by path regardless.
4. A wrapper left behind when the process is killed mid-render. Existing behavior, now a visible file instead of a hidden one. The name keeps the pid so a leftover is recognizable. Not covered by a test.
5. `render -p` on a `.scad` model. The wrapper requires the model as a module. Task 2 tests that it fails with a message naming the limitation instead of timing out.

---

### Task 1: viewer server on the jscadui launcher

**Files:**
- Rewrite: `lib/viewer-server.js`
- Rewrite: `test/viewer-server.test.js`
- Modify: `scripts/build-siblings.js`, `vitest.config.js`, `bin/jscad-work.js`, `lib/workspace.js:121-125`, `knip.json` if knip objects
- Test: `test/viewer-server.test.js`, plus whichever of `test/workspace.test.js`, `test/init.test.js`, `test/cli.test.js` assert on `http://127.0.0.1:<port>/#<model>`

**Model:** `sonnet`. Multi-file change implemented from prose.

**Interfaces:**
- Produces, from `lib/viewer-server.js`:
  - `WORK_PORT` = `Number(process.env.JSCAD_PORT) || 7387`, `RENDER_PORT` = `Number(process.env.JSCAD_RENDER_PORT) || 7397`
  - `buildName(port)` returns `` `build_local_${port}` ``
  - `viewerUrl(port, model)` returns `` `http://localhost:${port}/#/models/${model}` ``
  - `startViewerServer(directory, { port = WORK_PORT, siblingRoot } = {})` resolves `{ port, viewerUrl: (model) => string, close: () => Promise<void> }`. `close` calls `closeAllConnections()` and `close()` on both the app and the frame server. A taken port rejects with the original error (`code === "EADDRINUSE"`).

- [ ] **Step 1: Write the failing tests** in `test/viewer-server.test.js`, replacing the file. Use port 7397 (`RENDER_PORT`) against the real sibling build; close the server in `afterEach`.

  - `serves the viewer app and the model directory`: start on a temp dir holding `cube.js`. `GET http://localhost:7397/` is 200 and contains `<html`. `GET http://localhost:7397/api/fs` with header `origin: http://localhost:7397` is 200 and its JSON `files` has a `path` of `cube.js`. `GET http://localhost:7398/` is 200 with a `content-security-policy` header equal to `frame-ancestors http://localhost:7397`.
  - `viewerUrl names the model under /models/`: `srv.viewerUrl("cube.js")` equals `http://localhost:7397/#/models/cube.js`.
  - `rejects with the build command when the port has no build`: `startViewerServer(dir, { port: 7399 })` rejects matching `/no viewer build for port 7399: run npm run build:siblings in /`.
  - `rejects with EADDRINUSE when the port is taken`: start once, then a second `startViewerServer` on the same port rejects with `code` `EADDRINUSE`.
  - `close frees both ports`: after `close()`, a new `startViewerServer` on the same port resolves.

- [ ] **Step 2: Run** `npx vitest run test/viewer-server.test.js`. Expected: FAIL (old exports, no `build_local_7397` marker match is fine, the directory exists from the probe).

- [ ] **Step 3: Rewrite `lib/viewer-server.js`.** Import the launcher at run time with `import(pathToFileURL(resolve(siblingRoot, "jscadui/apps/jscad-web/scripts/local/<file>.js")).href)` for `build.js` and `server.js`; `siblingRoot` defaults to the directory above the repo root. Call `ensureLocalBuild({ webDir, port, outName: buildName(port), noBuild: true, sourceStamp: () => "jscad-work" })` and turn its rejection into the `no viewer build for port ...` error. Call `startLocal` with `appDir` the returned directory, `frameDir` its `frame` child, `modelDir: directory`, `relayHandler: async () => false`, `port`. Delete everything else in the file: the bridge, SSE, package serving, proxying, MIME table, `shouldReload`, `injectBridge`, `readLocalPackages`.

- [ ] **Step 4: `scripts/build-siblings.js`.** Replace the `jscadui viewer` step with one step per port in `[WORK_PORT, RENDER_PORT]` that calls `ensureLocalBuild({ webDir, port, outName: buildName(port), force: true, sourceStamp: () => "jscad-work" })` (it inherits stdio and returns a rejected promise on failure; exit non-zero with the same `build:siblings failed at ...` message). Keep the anchors and fluent steps: the Node-side tools still use those builds.

- [ ] **Step 5: Callers.**
  - `vitest.config.js`: delete the `env` block.
  - `bin/jscad-work.js`: build `.jscad-studio`'s `viewerUrl` and the printed URLs from `viewerUrl(port, modelName)`; print `Server: http://localhost:<port>`; drop the `localPackages` loop; on SIGINT await `close()`. Catch `EADDRINUSE` from `startViewerServer` and exit 1 with `port <N> is in use: stop the other server or set JSCAD_PORT`.
  - `lib/workspace.js` `jscadMd`: use `viewerUrl(serverPort, modelName)`.
  - Update the assertions in the other test files that expect the old URL form.

- [ ] **Step 6: Run** `npm run build:siblings` (several minutes, two viewer builds), then `npx vitest run test/viewer-server.test.js test/workspace.test.js test/init.test.js test/cli.test.js`. Expected: PASS, except tests in `test/cli.test.js` and elsewhere that exercise `render` or `live-params`; list any such failures in the report instead of fixing them here.

- [ ] **Step 7: Commit** `feat: serve the viewer from jscadui's local launcher`.

### Task 2: render on the new server

**Files:**
- Modify: `lib/render.js`, `lib/section.js:43-57`, `test/render.test.js`
- Test: `test/render.test.js`

**Model:** `sonnet`. Integration against a live page.

**Interfaces:**
- Consumes: `startViewerServer`, `RENDER_PORT`, `viewerUrl` from Task 1.
- Produces: `renderViews` and `renderModel` keep their signatures and return shapes. `lib/section.js` exports `writeRenderWrapper(modelPath, { section, params })` returning the wrapper path, replacing `writeSectionWrapper`.

- [ ] **Step 1: Update `test/render.test.js`.** Keep every existing test. Change the leftover check to files starting with `jscad-render-`. Add:
  - `renders different pixels with injected params`: `renderModel(fx("cube.js"), { size: [400, 300], view: "front" })` and the same with `params: { size: 18 }` give PNG buffers that are not equal (check `cube.js`'s parameter name first and use it; the existing params test uses `size`).
  - `combines params with a section`: `renderViews(fx("tube.js"), { size: [400, 300], views: ["front"], section: { axis: "y", offset: null, keep: "+" }, params: {} })` resolves with one render.
  - `refuses params on a .scad model`: `renderModel(fx("cube.scad"), { size: [400, 300], params: { size: 18 } })` rejects matching `/render -p needs a \.js model/`.
  - `waits for a busy render port, then names it`: hold port 7397 with a plain `net` server, call `renderModel(fx("cube.js"), { size: [400, 300], timeoutMs: 1500 })`, expect rejection matching `/port 7397 is in use.*JSCAD_RENDER_PORT/`; close the `net` server.

- [ ] **Step 2: Run** `npx vitest run test/render.test.js`. Expected: FAIL.

- [ ] **Step 3: `lib/section.js`.** `writeRenderWrapper(modelPath, { section, params })` writes `jscad-render-<pid>-<basename>.js` beside the model (no leading dot: the launcher hides dot files). The wrapper's `main(p)` calls the model's `main ?? default` with `{ ...p, ...params }` and, when `section` is set, passes the result through `cutGeometry` as today. It re-exports the model's other exports (`module.exports = { ...model, main }`) so parameter definitions still reach the viewer. Require `@jbroll/jscad-fluent` only when `section` is set.

- [ ] **Step 4: `lib/render.js`.**
  - One server at a time on `RENDER_PORT`: if the cached server is for another directory, `close()` it first. Start with `startViewerServer(dir, { port: RENDER_PORT })`; on `EADDRINUSE` retry every 250 ms until `timeoutMs` has passed, then throw `port <N> is in use: another render may be running, or set JSCAD_RENDER_PORT`.
  - Write a wrapper when `section` or `params` is set; reject `params` on a model not ending in `.js` with `render -p needs a .js model`.
  - `page.goto(viewerUrl(port, target))`.
  - Delete `applyParams` and the `window.jscadStudio` check.
  - `closeRender` awaits `close()` on the cached server.
  - Keep `hideUi`, `viewerSettled`, `waitForModel`, `applyView` unchanged.

- [ ] **Step 5: Run** `npx vitest run test/render.test.js`. Expected: PASS, 15 tests.

- [ ] **Step 6: Run the CLI once:** `timeout 120 node bin/jscad-work.js render test/fixtures/anchored-plate.js -o /tmp/claude-render-check.png --view iso,top`. Expected: JSON on stdout naming two PNG files, exit 0. Open one PNG with the Read tool and confirm it shows a plate, not an empty grid.

- [ ] **Step 7: Commit** `fix(render): load models through the launcher page`.

### Task 3: remove what the launcher replaced, and the docs

**Files:**
- Delete: `lib/live-params.js`, `test/live-params.test.js`, `docs/superpowers/specs/2026-09-15-local-packages-viewer-design.md`, `docs/superpowers/plans/2026-09-15-local-packages-viewer.md`
- Modify: `lib/cli.js` (the `live-params` entry, `liveParamsCmd`, the import), `lib/workspace.js:148`, `test/cli.test.js`, `README.md`, `docs/architecture.md`, `docs/install.md`, `docs/development.md`, `docs/user-manual.md`, `docs/interactive-workflow.md`, `docs/opencode-setup.md`, `docs/backlog.md`, `skills/jscad-assembly/SKILL.md:115-118`, any other skill or command file that names `live-params`
- Keep: `scripts/lib/transcript.js` and `test/friction.test.js` mentions of `live-params`. They parse old session transcripts.

**Model:** `sonnet`. Doc edits across many files that must stay accurate.

**Interfaces:**
- Consumes: the behavior of Tasks 1 and 2 as committed. Read `lib/viewer-server.js` and `lib/render.js` before writing.

- [ ] **Step 1: Remove `live-params`.** Delete the command, its library file and its tests. `jscad-work live-params ...` then falls through to the unknown-command path; add a test in `test/cli.test.js` only if the existing "unknown subcommand" test does not already cover an arbitrary name.

- [ ] **Step 2: Run** `npm test`. Expected: PASS with no skipped render tests. Then `npm run knip` and `npm run type-check`: clean.

- [ ] **Step 3: Docs.** Edit, do not replace: these files hold content unrelated to this change. State the following facts where each document covers the topic, and remove every statement they contradict (`JSCAD_VIEWER_ROOT`, `JSCAD_LOCAL_PACKAGES`, `/__studio/`, proxying jscad.rkroll.com, the injected bridge, `window.jscadModuleOverrides`, `window.jscadStudio`, random port, `127.0.0.1` viewer URLs, `live-params`).
  - `docs/architecture.md`, viewer server section: the server is jscadui's local launcher imported from `../jscadui/apps/jscad-web/scripts/local/`; app on the port, compute frame on the port above; origins are baked into the build, which is why ports are fixed and each port has its own build directory; the page reads the model directory through `/api/fs` and reloads on changes; fluent and anchors come from the frame's own bundles; `render` passes params and sections by writing a wrapper model beside the model, because the page has no hook for outside values.
  - `docs/install.md` Configuration table: remove the two old rows; add `JSCAD_PORT` (default 7387) and `JSCAD_RENDER_PORT` (default 7397), each with its build directory and that `npm run build:siblings` makes it. Requirements: `render` no longer needs network access.
  - `docs/development.md`: `build:siblings` builds anchors, fluent, and one viewer build per port; rerun it after pulling jscadui; the render tests need the 7397 build.
  - `docs/user-manual.md`: server section (fixed port, URL form `http://localhost:7387/#/models/<model>`, port-in-use message), `render` section (`-p` needs a `.js` model; a wrapper file `jscad-render-<pid>-<model>.js` exists beside the model for the length of the render; two renders at once queue on the port), remove the `live-params` section and its mention in the opening list.
  - `docs/interactive-workflow.md`, `docs/opencode-setup.md`, `README.md`, `lib/workspace.js` JSCAD.md template, skills: remove `live-params`; where a workflow step used it, say the agent renders with `render -p` and the user changes values in the tab's parameter panel.
  - `skills/jscad-assembly/SKILL.md:115-118`: replace with one line saying `render` and the browser tab load anchored models.
  - `docs/backlog.md`: delete the two items this work completes (render times out; render anchored models). Add one item under Model tools: pushing parameter values into the open tab needs a page hook in jscadui, which removed `window.jscadStudio` in `9f0716da`. Add one under Plumbing: the viewer builds are not rebuilt when jscadui changes; `build:siblings` is manual. Rewrite item 1's sentence about `lib/catalog.js` only if it is now wrong.

- [ ] **Step 4: Check the docs against the code.** `git grep -n "JSCAD_VIEWER_ROOT\|JSCAD_LOCAL_PACKAGES\|__studio\|jscadStudio\|jscadModuleOverrides\|127\.0\.0\.1" -- . ":!docs/superpowers" ":!docs/session-analysis"` returns nothing outside `scripts/lib/transcript.js`, `test/friction.test.js` and any `127.0.0.1` that is not a viewer URL. `git grep -n "live-params"` returns only those two files and `docs/superpowers/`.

- [ ] **Step 5: Run** `npm test` again. Expected: PASS.

- [ ] **Step 6: Commit** `docs: viewer server runs jscadui's launcher; drop live-params and the local-packages spec`.

## After the tasks

The controller, not a task agent: whole-branch review, delete this plan in the final commit, push `local-packages`, `land local-packages`.
