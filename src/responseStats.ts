import * as vscode from 'vscode';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

interface UsageEvent {
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  duration_ms: number;
  time_to_first_token_ms: number;
  model: string;
}

interface TurnStats {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  durationMs: number;
  outputPerSec: number;
  inputPerSec: number;
  ttftMs: number;
  model: string;
}

export function sessionDbPath(): string {
  const home = process.env['USERPROFILE'] ?? process.env['HOME'] ?? '';
  return path.join(home, '.copilot', 'session-store.db');
}

/**
 * Copies the WAL database (plus -wal/-shm sidecars) to a temp location and
 * reads it read-only, avoiding locks on the live file.
 */
function readUsageEvents(limit: number): UsageEvent[] {
  const src = sessionDbPath();
  if (!src || !fs.existsSync(src)) {
    return [];
  }
  const tmp = path.join(os.tmpdir(), `myext-copilot-snapshot-${process.pid}.db`);
  try {
    for (const suffix of ['', '-wal', '-shm'] as const) {
      if (fs.existsSync(src + suffix)) {
        fs.copyFileSync(src + suffix, tmp + suffix);
      }
    }
    const db = new DatabaseSync(tmp, { readOnly: true });
    try {
      return db.prepare(
        `SELECT input_tokens, output_tokens, cache_read_tokens, duration_ms,
                time_to_first_token_ms, model
         FROM assistant_usage_events
         ORDER BY created_at DESC LIMIT ?`
      ).all(limit) as unknown as UsageEvent[];
    } finally {
      db.close();
    }
  } catch (err) {
    console.error('[myext] failed to read copilot session db:', err);
    return [];
  } finally {
    for (const suffix of ['', '-wal', '-shm'] as const) {
      try {
        fs.rmSync(tmp + suffix, { force: true });
      } catch {
        // best effort
      }
    }
  }
}

export function computeStats(events: UsageEvent[]): TurnStats {
  const sum = (fn: (e: UsageEvent) => number) => events.reduce((s, e) => s + fn(e), 0);
  const durationMs = sum(e => e.duration_ms);
  const seconds = durationMs / 1000;
  return {
    calls: events.length,
    inputTokens: sum(e => e.input_tokens),
    outputTokens: sum(e => e.output_tokens),
    cacheReadTokens: sum(e => e.cache_read_tokens),
    durationMs,
    outputPerSec: seconds > 0 ? sum(e => e.output_tokens) / seconds : 0,
    inputPerSec: seconds > 0 ? sum(e => e.input_tokens) / seconds : 0,
    ttftMs: events.length > 0 ? events[0].time_to_first_token_ms : 0,
    model: events[0]?.model ?? 'unknown',
  };
}

/**
 * Reads the last `limit` usage events and aggregates them:
 * - limit 1: stats for the single most recent API call (a finished turn)
 * - larger limit: cumulative stats for the last N events (status-bar summary)
 */
export function readLatestSnapshot(limit: number): TurnStats | undefined {
  const events = readUsageEvents(limit);
  return events.length > 0 ? computeStats(events) : undefined;
}

export function showStatsPanel(stats: TurnStats): void {
  const panel = vscode.window.createWebviewPanel(
    'myext.responseStats',
    `Copilot Stats — ${stats.model}`,
    vscode.ViewColumn.Beside,
    { enableScripts: false }
  );

  const fmt = (n: number) => n.toLocaleString('en-US');
  const fmt1 = (n: number) => n.toFixed(1);

  panel.webview.html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><title>Copilot Response Stats</title>
<style>
  body { font-family: var(--vscode-font-family); padding: 16px; }
  h2 { margin-top: 0; }
  table { border-collapse: collapse; width: 100%; }
  td, th { text-align: left; padding: 6px 10px; border-bottom: 1px solid rgba(128,128,128,.3); }
  th { color: var(--vscode-descriptionForeground); font-weight: normal; }
  .big { font-size: 1.4em; font-weight: bold; }
  .row { display: grid; grid-template-columns: 1fr 1fr; }
</style></head>
<body>
  <h2>Copilot Response Stats <small>(${stats.model})</small></h2>
  <div class="row">
    <p><span class="big">${fmt1(stats.outputPerSec)}</span> tok/s generation</p>
    <p><span class="big">${fmt1(stats.inputPerSec)}</span> tok/s prompt ingest</p>
  </div>
  <table>
    <tr><th>API calls (this chat)</th><td>${stats.calls}</td></tr>
    <tr><th>Total response time</th><td>${fmt1(stats.durationMs / 1000)} s</td></tr>
    <tr><th>Time to first token</th><td>${fmt1(stats.ttftMs / 1000)} s</td></tr>
    <tr><th>Input tokens</th><td>${fmt(stats.inputTokens)} &nbsp;<small>(cache reads: ${fmt(stats.cacheReadTokens)})</small></td></tr>
    <tr><th>Output tokens</th><td>${fmt(stats.outputTokens)}</td></tr>
  </table>
</body></html>`;
}

export function statusText(stats: TurnStats): string {
  const short = (n: number) => n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n);
  return `$(rocket) ${stats.outputPerSec.toFixed(1)} tok/s · ${short(stats.inputTokens)} in / ${short(stats.outputTokens)} out`;
}