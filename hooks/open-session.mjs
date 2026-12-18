// Finds where a Claude Code session lives, and opens exactly that session.
//
//   findTarget(session, sid, cwd)   called by the hook, while the session is still running
//   node open-session.mjs <json>    called by the card when it is clicked
//
//   kind       opens
//   claude     the session in Claude Desktop, through the app's own link
//   terminal   the Apple Terminal tab with this tty
//   editor     the terminal inside VS Code / Cursor (needs the extension in vscode/)
//   app        just the app: the best we can do for a terminal we do not know
//   resume     a run with no window (a script, cron): `claude --resume` in a new Terminal window
//
// A script that a desktop session started counts as that session, even when it runs on its own.

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { CLAUDE_DIR, HOME, HOOKS_DIR, claudeBin, liveSession, readText } from './lib.mjs';

// Walk up from this process to the app that owns it. The process tree is the truth;
// __CFBundleIdentifier is not: an app started from another app can inherit the wrong one.
function ancestry(start) {
  const pids = [];
  let tty = '', app = '';
  for (let pid = start; pid > 1 && pids.length < 30;) {
    let row;
    try { row = /^\s*(\d+)\s+(\S+)\s+(.*)$/.exec(execFileSync('/bin/ps', ['-o', 'ppid=,tty=,comm=', '-p', String(pid)], { encoding: 'utf8' }).trimEnd()); } catch {}
    if (!row) break;
    pids.push(pid);
    if (!tty && row[2] !== '??') tty = `/dev/${row[2]}`;
    app = /^(.*?\.app)\/Contents\//.exec(row[3])?.[1] ?? app;   // the topmost app wins
    pid = Number(row[1]);
  }
  return { pids, tty, app: basename(app) === 'claude.app' ? '' : app };   // claude.app is the CLI itself
}

// A script cut loose from the session that started it (nohup, env -i) carries no trace of it.
// The transcripts do: its launcher is the session whose shell command names the script and was
// running at the moment the script's first process started.
const WRAPPERS = new Set(['env', 'nohup', 'caffeinate', 'bash', 'sh', 'zsh', 'node', 'python3']);

function launcher(pid) {
  const ps = spawnSync('/bin/ps', ['-o', 'lstart=,args=', '-p', String(pid)], { encoding: 'utf8', env: { LC_ALL: 'C' } }).stdout.trim();
  const born = Date.parse(ps.slice(0, 24));   // whole seconds, rounded down
  const words = ps.slice(24).trim().split(/\s+/);
  const script = basename(words.find(w => !/^-|=/.test(w) && !WRAPPERS.has(basename(w))) ?? '');
  if (!born || !script) return '';

  const minutes = Math.ceil((Date.now() - born) / 60000) + 1;
  const files = spawnSync('/usr/bin/find', [join(CLAUDE_DIR, 'projects'), '-name', '*.jsonl', '-mmin', `-${minutes}`,
    '-exec', '/usr/bin/grep', '-lF', '--', script, '{}', '+'], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean);

  let best = { at: 0, sid: '' };
  for (const file of files) {
    const lines = readText(file).split('\n');
    for (const line of lines) {
      if (!line.includes(script) || !line.includes('"tool_use"')) continue;
      let e;
      try { e = JSON.parse(line); } catch { continue; }
      const at = Date.parse(e.timestamp);
      if (!(at > best.at && at < born + 1000) || !Array.isArray(e.message?.content)) continue;
      for (const call of e.message.content) {
        if (call.type !== 'tool_use' || !String(call.input?.command ?? '').includes(script)) continue;
        // No result yet, or a background command: still running as far as we know.
        const result = !call.input.run_in_background && lines.find(l => l.includes(`"tool_use_id":"${call.id}"`));
        const end = result ? Date.parse(JSON.parse(result).timestamp) : Infinity;
        if (end >= born) best = { at, sid: e.sessionId };
      }
    }
  }
  return best.sid;
}

// The desktop app's id for a session. Its own records also know sessions that are not running now.
function desktopId(sid) {
  if (!sid) return '';
  const live = liveSession(sid).hostSessionId;
  if (live) return live;
  const dir = join(HOME, 'Library', 'Application Support', 'Claude', 'claude-code-sessions');
  let files = [];
  try { files = readdirSync(dir, { recursive: true }).filter(f => /(^|\/)local_[^/]*\.json$/.test(f)); } catch {}
  for (const f of files) {
    try {
      const s = JSON.parse(readText(join(dir, f)));
      if (s.cliSessionId === sid && !s.isArchived) return s.sessionId;
    } catch {}
  }
  return '';
}

export function findTarget(session, sid, cwd, env = process.env, pid = process.pid) {
  const { pids, tty, app } = ancestry(pid);
  // A `claude -p` started by a desktop session belongs to that session. A plain CLI session does
  // not, even if its terminal inherited the variable.
  const host = session.hostSessionId || (session.entrypoint !== 'cli' && env.CLAUDE_CODE_HOST_SESSION_ID);
  if (host) return { kind: 'claude', id: host, label: 'Open in Claude' };
  const name = basename(app, '.app').replace('Visual Studio Code', 'VS Code');
  if (name === 'Terminal' && tty) return { kind: 'terminal', tty, label: 'Open in Terminal' };
  if (app && env.TERM_PROGRAM === 'vscode') return { kind: 'editor', app, pids, label: `Open in ${name}` };
  if (app) return { kind: 'app', app, label: `Open ${name}` };
  if (tty && env.__CFBundleIdentifier) return { kind: 'app', bundle: env.__CFBundleIdentifier, label: 'Open terminal' };
  const started = desktopId(launcher(pids.at(-1)));
  if (started) return { kind: 'claude', id: started, label: 'Open in Claude' };
  return { kind: 'resume', sid, cwd, label: 'Resume in Terminal' };
}

// Windows are addressed by id: their indexes shift as soon as one comes forward.
// The try skips windows without tabs (Settings).
const TERMINAL_TAB = `
on run argv
  tell application "Terminal"
    activate
    repeat with i in (get id of windows)
      try
        repeat with t in tabs of window id i
          if tty of t is item 1 of argv then
            set selected of t to true
            set miniaturized of window id i to false
            set index of window id i to 1
            return
          end if
        end repeat
      end try
    end repeat
  end tell
end run`;

const open = (...args) => execFileSync('/usr/bin/open', args);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const quote = s => `'${s.replaceAll("'", `'\\''`)}'`;

const OPEN = {
  claude: t => open(`claude://code/continue?session=${encodeURIComponent(t.id)}`),
  terminal: t => execFileSync('/usr/bin/osascript', ['-e', TERMINAL_TAB, t.tty]),
  app: t => t.app ? open('-a', t.app) : open('-b', t.bundle),

  // Every editor window watches this folder. The one that owns the terminal deletes the
  // request, shows the terminal and raises itself. Nobody answered: just raise the editor.
  async editor(t) {
    const dir = join(HOOKS_DIR, 'focus'), request = join(dir, `${process.pid}.json`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(request, JSON.stringify({ pids: t.pids }));
    for (let i = 0; i < 20 && existsSync(request); i++) await sleep(50);
    if (!existsSync(request)) return;
    rmSync(request, { force: true });
    OPEN.app(t);
  },

  resume(t) {
    // Still running somewhere: two writers would clash, so open a copy.
    const copy = liveSession(t.sid).sessionId ? ' --fork-session' : '';
    const file = join(mkdtempSync(join(tmpdir(), 'ping-')), 'resume.command');
    writeFileSync(file, `cd ${quote(t.cwd)} && exec ${quote(claudeBin())} --resume ${quote(t.sid)}${copy}\n`);
    chmodSync(file, 0o755);
    open('-a', 'Terminal', file);
  },
};

if (process.argv[2] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const target = JSON.parse(process.argv[2]);
  await OPEN[target.kind](target);
}
