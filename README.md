# Copilot Response Stats

Shows live performance metrics for your GitHub Copilot chat responses: tokens per second, total time, time to first token, and input/output token counts.

Metrics appear in two places:

- **Status bar** — always visible, e.g. `🚀 43.1 tok/s · 81871 in / 1799 out` (aggregated over the last 25 model calls).
- **Details panel** — click the status bar item (or run `Show Copilot Response Stats` from the Command Palette) for a full breakdown of the latest call.

## Features

- **Generation speed** — output tokens per second.
- **Prompt ingest speed** — input tokens processed per second.
- **Total time** — elapsed duration of the model call(s).
- **Time to first token (TTFT)**.
- **Token counts** — input tokens (including cache reads) and output tokens.
- **Automatic updates** — the status bar refreshes after each finished Copilot response; no manual command needed.

## Requirements

- VS Code `^1.150.0` (for the built-in `node:sqlite` module).
- Node.js 20+ for building the extension from source.
- A machine where the Copilot CLI/agent writes its session database to `%USERPROFILE%\.copilot\session-store.db` (default location on Windows).

## How it works

VS Code does not expose per-response Copilot usage statistics through its public extension API. Instead, this extension reads the local session store database (`~/.copilot/session-store.db`), which contains an `assistant_usage_events` table with per-call metrics written by the Copilot agent.

To avoid interfering with the Copilot process:

1. The database (and its WAL sidecar files) is copied to a temporary snapshot file.
2. The snapshot is opened read-only with `node:sqlite`, queried, and then deleted.
3. Changes are detected with `fs.watch` plus a polling fallback, and a short quiet-period debounce is used to infer that a response turn has finished.

> **Note:** The session store schema is an internal implementation detail of the Copilot tooling and may change between versions. If the metrics stop appearing after an update, the table or column names may have moved.

## Extension Settings

This extension does not currently contribute any settings.

## Commands

| Command | Description |
| --- | --- |
| `Show Copilot Response Stats` (`myext.showResponseStats`) | Opens the details panel for the latest Copilot model call. |
| `Hello World` (`myext.hello`) | Original example command (information message). |

## Known Issues

- Stats update a few seconds after a response completes, since a finished turn is inferred from database write activity going quiet.
- A single chat turn may involve multiple model calls (e.g. when tools are used); the status bar aggregates the last 25 calls, while the details panel shows only the most recent call.
- In an Extension Development Host you cannot send Copilot chat messages; test live updates in your normal VS Code window.

## Release Notes

### 0.0.1

Initial release: reads Copilot session usage data and displays tokens-per-second, timing, and token-count metrics in the status bar and a details panel.

---

## Building from source

```bash
npm install
npm run check-types   # type-check
npm run lint          # eslint
npm run watch         # watch build (esbuild + tsc)
npm run package       # bundle production build (esbuild → ./dist)
```

Press `F5` (or run `code --extensionDevelopmentPath=<this folder>`) to launch an Extension Development Host.

## For more information

- [Extension Guidelines](https://code.visualstudio.com/api/references/extension-guidelines)
- [Visual Studio Code's Markdown Support](http://code.visualstudio.com/docs/languages/markdown)
