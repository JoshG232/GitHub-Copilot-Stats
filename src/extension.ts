import * as vscode from 'vscode';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { readLatestSnapshot, sessionDbPath, showStatsPanel, statusText } from './responseStats';

const COMMAND_ID = 'myext.showResponseStats';
const QUIET_MS = 3000;

export function activate(context: vscode.ExtensionContext) {
  const cmd = vscode.commands.registerCommand('myext.hello', () => {
    vscode.window.showInformationMessage('Hello from my extension!');
  });
  context.subscriptions.push(cmd);

  const statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusItem.command = COMMAND_ID;
  statusItem.tooltip = 'Copilot response stats (click for details)';
  context.subscriptions.push(statusItem, { dispose: () => statusItem.dispose() });

  const showStats = vscode.commands.registerCommand(COMMAND_ID, () => {
    const stats = readLatestSnapshot(1);
    if (stats) {
      showStatsPanel(stats);
    } else {
      vscode.window.showWarningMessage(
        `No Copilot usage data found yet at ${sessionDbPath()}. Send a message in the Copilot window first.`
      );
    }
  });
  context.subscriptions.push(showStats);

  // Refresh when the Copilot session DB changes, but only after activity has
  // been quiet for QUIET_MS — that pause is our signal a turn has finished.
  let lastMtime = 0;
  let quietTimer: NodeJS.Timeout | undefined;

  const refresh = () => {
    const stats = readLatestSnapshot(25);
    if (!stats) {
      statusItem.text = '$(rocket) no copilot data';
      return;
    }
    statusItem.text = statusText(stats);
    statusItem.show();
  };

  const considerChange = () => {
    const mtime = mtimeOf(sessionDbPath());
    if (mtime === lastMtime) {
      return;
    }
    lastMtime = mtime;
    if (quietTimer) {
      clearTimeout(quietTimer);
    }
    quietTimer = setTimeout(() => {
      quietTimer = undefined;
      refresh();
    }, QUIET_MS);
  };

  // fs.watch gives instant updates when the DB is written by this window's
  // process; polling covers writes from the separate agent-host process.
  let watcher: fs.FSWatcher | undefined;
  try {
    watcher = fs.watch(path.dirname(sessionDbPath()), { persistent: false }, (_event, filename) => {
      if (filename !== undefined && !String(filename).startsWith('session-store.db')) {
        return;
      }
      considerChange();
    });
    context.subscriptions.push({ dispose: () => watcher?.close() });
  } catch {
    watcher = undefined;
  }

  const poll = setInterval(considerChange, 5000);
  context.subscriptions.push({ dispose: () => clearInterval(poll) });

  refresh();
}

export function deactivate() {}

function mtimeOf(file: string): number {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return 0;
  }
}