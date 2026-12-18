// Shared helpers for the ping hook.

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

export const HOME = homedir();
export const CLAUDE_DIR = join(HOME, '.claude');
export const HOOKS_DIR = join(CLAUDE_DIR, 'hooks');

export function readText(path) {
  try { return readFileSync(path, 'utf8'); } catch { return ''; }
}

export function readStdin() {
  try { return JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { return {}; }
}

// The claude binary: the native install first, then whatever is on PATH.
export function claudeBin() {
  const local = join(HOME, '.local', 'bin', 'claude');
  if (existsSync(local)) return local;
  try { return execFileSync('/usr/bin/which', ['claude'], { encoding: 'utf8' }).trim() || 'claude'; } catch { return 'claude'; }
}

// Claude Code keeps one JSON file per running session in ~/.claude/sessions:
// its name, its entry point (cli, claude-desktop, sdk-…) and the desktop app's id for it.
export function liveSession(sid) {
  const dir = join(CLAUDE_DIR, 'sessions');
  let files = [];
  try { files = readdirSync(dir).filter(f => f.endsWith('.json')); } catch {}
  for (const f of files) {
    try {
      const s = JSON.parse(readFileSync(join(dir, f), 'utf8'));
      if (sid && s.sessionId === sid) return s;
    } catch {}
  }
  return {};
}

// The last thing the user typed, and when: { text, at }. Skips tool results, subagents,
// harness echoes and the summary written when a long conversation is compacted.
// A slash command counts as "/name args".
export function lastPrompt(transcriptPath) {
  const last = { text: '', at: 0 };
  for (const line of readText(transcriptPath).split('\n')) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.type !== 'user' || e.isMeta || e.isSidechain || e.isCompactSummary) continue;
    const c = e.message?.content;
    if (Array.isArray(c) && c.some(p => p?.type === 'tool_result')) continue;
    let text = typeof c === 'string' ? c
      : Array.isArray(c) ? c.filter(p => p?.type === 'text').map(p => p.text).join('\n') : '';
    const command = /^<command-(?:name|message)>/.test(text) && /<command-name>([^<]*)<\/command-name>/.exec(text)?.[1];
    if (command) text = `${command} ${/<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1] ?? ''}`.trim();
    else if (/^<(local-command|bash-|task-notification|system-reminder|user-prompt-submit-hook)/.test(text)) continue;
    if (text.trim()) Object.assign(last, { text, at: Date.parse(e.timestamp) || 0 });
  }
  return last;
}
