// A clicked ping drops { pids } into ~/.claude/hooks/focus. The window whose terminal
// runs one of those processes takes the request, shows the terminal and comes forward.

const vscode = require('vscode');
const fs = require('node:fs');
const path = require('node:path');
const { homedir } = require('node:os');
const { execFile } = require('node:child_process');

const dir = path.join(homedir(), '.claude', 'hooks', 'focus');

async function onRequest(file) {
  let pids;
  try { pids = JSON.parse(fs.readFileSync(file, 'utf8')).pids; } catch { return; }   // gone, or half written
  for (const terminal of vscode.window.terminals) {
    if (!pids.includes(await terminal.processId)) continue;
    fs.rmSync(file, { force: true });
    terminal.show();
    // An extension cannot raise its own window, but opening the folder it already shows does.
    const app = vscode.env.appRoot.replace(/\/Contents\/.*$/, '');
    const place = vscode.workspace.workspaceFile?.fsPath ?? vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    execFile('/usr/bin/open', ['-a', app, ...(place ? [place] : [])]);
    return;
  }
}

exports.activate = context => {
  fs.mkdirSync(dir, { recursive: true });
  const watcher = fs.watch(dir, (_, name) => name?.endsWith('.json') && onRequest(path.join(dir, name)));
  context.subscriptions.push({ dispose: () => watcher.close() });
};
