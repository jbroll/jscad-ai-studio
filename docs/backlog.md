# Backlog

Outstanding work, roughly in the order it should land. Delete an item in the
commit that completes it.

## 1. Plumbing fixes

- `package.json` depends on `file:../jscad-fluent` and `file:../jscadui/*`, and
  `lib/catalog.js` resolves catalog paths against `../jscadui`. The repo
  only works on this machine's directory layout. Publish the deps or vendor the
  catalog sources. This is also why the Claude Code plugin installs in link
  mode: a copied plugin cannot reach `../jscadui` or the `file:` deps.

## 2. Model tools

The `jscad-work` subcommands, in leverage order.

- `jscad-work render` and the browser tab time out on every model, measured
  2026-12-12 with `test/fixtures/cube.js`, both with the sibling viewer build
  and proxying jscad.rkroll.com. Since jscadui `f1c7cc3a` the viewer runs
  models in a compute frame on `https://jscad-run.rkroll.com`, which sends
  `Content-Security-Policy: frame-ancestors https://jscad.rkroll.com`, so a
  page served from `127.0.0.1` cannot embed it. A sibling build made without
  `FRAME_RUN_ORIGIN` points at that host too. The viewer server has to serve
  a frame it is allowed to embed before anything below can be checked.
  jscadui no longer defines `window.jscadStudio` either, so `render -p` and
  live parameters have no hook to call. jscadui now has its own local server
  (`apps/jscad-web/scripts/local/`: app and frame on a port pair, a build per
  origin, a `/models/` mount, `/api/fs`). Rebuilding `lib/viewer-server.js`
  on that is the likely fix; `JSCAD_LOCAL_PACKAGES` then has no use, since
  the frame ships its own fluent and anchors bundles.
- Render anchored models in the viewer. The code is on the `local-packages`
  branch here. `@jbroll/jscad-anchors` 0.2.1 and `@jbroll/jscad-fluent` 0.7.1
  are published. jscadui `f1c7cc3a` removed `window.jscadModuleOverrides`,
  which `JSCAD_LOCAL_PACKAGES` depends on, so that half needs a new hook in
  the frame or has to go. jscad-anchors `main` still lacks the commits 0.2.1
  was released from; they sit on its `local-packages`.
  Remaining, once render works again:
  1. Rerun the checks with neither `JSCAD_VIEWER_ROOT` nor
     `JSCAD_LOCAL_PACKAGES` set.
  2. Clean up: decide whether the sibling-build defaults for
     `JSCAD_VIEWER_ROOT`/`JSCAD_LOCAL_PACKAGES` in `lib/viewer-server.js`
     should stay after publish and deploy. They keep overriding jsdelivr
     and the deployed viewer for anyone with the sibling repos checked out.
     Also update the jscad-assembly skill line back to the published/deployed
     case only, delete the spec and plan under `docs/superpowers/`, and merge
     each `local-packages` branch into `main`.
- Dimensioned drawings, second priority. pzfreo/draftwright makes them from
  STEP input and is AGPL.

## 3. Hosted studio

- jscadui folded the separate jscad-studio app into `apps/jscad-web`; its
  design is in jscadui `apps/jscad-web/docs/architecture.md`. What this repo
  owes it is the model tools its agent loop calls, shared as a package so the
  browser and the CLI report the same numbers.

## 4. Feedback loop

- The unread-render and target-miss signals are unvalidated. The 2026-09-13
  report covers four pre-CLI sessions with no render or measure calls, and no
  user turn in 1079 local sessions stated a target. Rerun once CLI-era modeling
  sessions exist and check both for false hits.
