# Architecture

## Viewer server

`lib/viewer-server.js` wraps the local launcher in `../jscadui/apps/jscad-web/scripts/local/`, imported at run time, for `jscad-work <model.js>` and `render`. `startViewerServer(directory, { port })` starts the app on the port and the compute frame on the port above it, and serves the model directory. The page reads that directory through `/api/fs` and reloads when files in it change. Fluent and anchors come from the frame's own bundles, so nothing here serves or overrides packages.

jscadui bakes the app and frame origins into each build. That is why the ports are fixed and each port has its own build directory, `../jscadui/apps/jscad-web/build_local_<port>`, made by `npm run build:siblings`. The work server uses `JSCAD_PORT` (default 7387) and `render` uses `JSCAD_RENDER_PORT` (default 7397), so a render can run while the work server is up. A missing build stops startup with the build command. A taken port or frame port fails with `EADDRINUSE`. The launcher's own log lines go to stderr, so `render`'s stdout stays one JSON document.

`render` keeps one server per process, started on first use and restarted when the model directory changes. A busy render port is retried every 250 ms until the render timeout.

The page has no hook for values from outside, so `render -p` and `--section` write a wrapper model beside the model (`lib/section.js`, `jscad-render-<pid>-<model>.js`), load it in place of the model, and delete it afterward. The wrapper requires the model and calls its `main` with a Proxy over the viewer's parameter object. Values from `-p` override the viewer's, and the model's parameter definitions still reach the viewer. With `--section` the wrapper also cuts the result with a boolean.

## `init` orchestration

`lib/init.js` gives `jscad-work init` its one-command behavior: `resolveWorkspace` turns the argument into a workspace directory and model name, `scaffoldWorkspace` writes the prompt files, and `runInit` then starts the work server in the background (reusing one already running, and racing the spawned server process's exit against a startup timeout), waits for `.jscad-studio`, opens the viewer URL in a browser, and runs the agent in the workspace, ignoring the terminal signals that would otherwise kill `init` while the agent handles them itself. `agentCommand` builds that command line: `claude` takes the opening prompt positionally, and `opencode`, selected with `--opencode`, takes it as `--prompt`. When the agent exits, `runInit` stops the server only if it started that server and `.jscad-studio` still names its pid. Each step is an injected function, so `bin/jscad-work.js` wires the real server spawn, browser open, and agent invocation, and tests pass fakes to check the order without starting a real browser or agent.
