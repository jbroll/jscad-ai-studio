# Backlog

Outstanding work, roughly in the order it should land. Delete an item in the
commit that completes it.

## 1. Plumbing fixes

- `package.json` depends on `file:../jscad-fluent` and `file:../jscadui/*`, and
  `lib/catalog.js` resolves catalog paths against `../jscadui`. The repo
  only works on this machine's directory layout. Publish the deps or vendor the
  catalog sources. This is also why the Claude Code plugin installs in link
  mode: a copied plugin cannot reach `../jscadui` or the `file:` deps.
- The viewer builds (`build_local_7387`, `build_local_7397`) are not rebuilt
  when jscadui changes. `npm run build:siblings` is manual.

## 2. Model tools

The `jscad-work` subcommands, in leverage order.

- Pushing parameter values into the open tab needs a page hook in jscadui,
  which removed `window.jscadStudio` in `9f0716da`. `render -p` works around
  it with a wrapper model; the tab has no equivalent. A hook would also remove
  the wrapper file, which an open work tab sees and reruns on.
- jscad-anchors `main` still lacks the commits 0.2.1 was released from; they
  sit on its `local-packages`. Merge that branch into `main`.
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
