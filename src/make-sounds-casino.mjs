// Makes the casino / slot-machine sounds for the "done" card in ~/.claude/hooks/sounds/<group>/,
// and a page to listen to all of them: ~/.claude/hooks/sounds/listen.html.
//
// Original synthesis, no clips: struck-metal bells and coins from decaying inharmonic partials,
// reel ticks and stops from filtered clicks and pitch-dropping thumps, chip-tune jingles from
// band-limited square waves, the sad trombone and the tilt buzzer from band-limited saws.
// Seeded random, so every run makes the same files.
//
// Run again after tweaking:  node src/make-sounds-casino.mjs
// It replaces only its own files (casino-*.wav); your own files in the group folders stay.

import { mkdirSync, writeFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const SR = 44100;
const OUT = join(homedir(), '.claude', 'hooks', 'sounds');
const TAU = 2 * Math.PI;

let seed = 11;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const rr = (a, b) => a + (b - a) * rnd();
const noise = () => rnd() * 2 - 1;
const buf = sec => new Float32Array(Math.ceil(sec * SR));

// Add fn(t) to the buffer from `at` for `len` seconds.
function add(b, at, len, fn) {
  const s = Math.floor(at * SR);
  for (let i = 0; i < len * SR && s + i < b.length; i++) if (s + i >= 0) b[s + i] += fn(i / SR, i);
}

// ---- instruments ----------------------------------------------------------------------

// A struck bell: partials [ratio, level, decay per second].
const BELL = [[1, 1, 2.2], [2.0, 0.55, 3.5], [2.76, 0.4, 5], [4.07, 0.25, 7], [5.4, 0.18, 9], [8.93, 0.08, 14]];
function bell(b, at, f, { amp = 1, len = 1.2, decay = 1, parts = BELL } = {}) {
  const ps = parts.filter(([r]) => f * r < 18000);
  add(b, at, len, t => {
    let v = 0;
    for (const [r, a, d] of ps) v += a * Math.sin(TAU * f * r * t) * Math.exp(-d * decay * t);
    return amp * Math.min(1, t / 0.0015) * v;
  });
  add(b, at, 0.003, t => amp * 0.25 * noise() * (1 - t / 0.003));   // the strike
}

// A coin hitting metal: high inharmonic partials that die in a few tens of ms.
const COIN = [[1, 1, 26], [1.47, 0.75, 30], [2.09, 0.55, 38], [2.56, 0.4, 44], [3.32, 0.25, 55]];
function coin(b, at, { f = rr(2900, 4300), amp = 1 } = {}) {
  const ph = COIN.map(() => rr(0, TAU));
  add(b, at, 0.3, t => {
    let v = 0;
    COIN.forEach(([r, a, d], k) => { if (f * r < 18000) v += a * Math.sin(TAU * f * r * t + ph[k]) * Math.exp(-d * t); });
    return amp * Math.min(1, t / 0.0004) * v;
  });
  add(b, at, 0.004, t => amp * 0.5 * noise() * (1 - t / 0.004));
}

// A coin dropping into the tray: a hit and a softer bounce.
function coinDrop(b, at, amp = 1) {
  const f = rr(2900, 4300);
  coin(b, at, { f, amp });
  coin(b, at + rr(0.025, 0.05), { f: f * rr(0.98, 1.02), amp: amp * 0.35 });
}

// One click of the spinning reel's ratchet.
function tick(b, at, amp = 0.5) {
  let lp = 0;
  add(b, at, 0.012, t => { lp += 0.35 * (noise() - lp); return amp * lp * Math.exp(-t * 500); });
  add(b, at, 0.03, t => amp * 0.7 * Math.sin(TAU * 1500 * t) * Math.exp(-t * 260));
}

// A reel locking into place: a thump that drops in pitch plus a wooden knock.
function clunk(b, at, amp = 1) {
  let ph = 0;
  add(b, at, 0.2, t => {
    ph += TAU * (85 + 220 * Math.exp(-t * 45)) / SR;
    return amp * (Math.sin(ph) * Math.exp(-t * 26) + 0.45 * Math.sin(TAU * 540 * t) * Math.exp(-t * 70));
  });
  add(b, at, 0.008, t => amp * 0.6 * noise() * (1 - t / 0.008));
}

// Band-limited square (odd harmonics), with an optional pitch function and vibrato.
function chip(b, at, len, f, { amp = 0.5, attack = 0.004, release = 0.03, vib = 0, glideTo = 0 } = {}) {
  let ph = 0;
  add(b, at, len, t => {
    let fr = glideTo ? f * Math.pow(glideTo / f, t / len) : f;
    if (vib) fr *= Math.pow(2, vib * Math.sin(TAU * 6 * t) / 12);
    ph += TAU * fr / SR;
    let v = 0;
    for (let k = 1; k * fr < 9000; k += 2) v += Math.sin(k * ph) / k;
    return amp * Math.max(0, Math.min(1, t / attack, (len - t) / release)) * v;
  });
}

// Band-limited saw; bright(t) 0..1 opens the "mute" (more upper harmonics).
function saw(b, at, len, freq, { amp = 0.5, bright = () => 0.8, attack = 0.02, release = 0.08 } = {}) {
  let ph = 0;
  add(b, at, len, t => {
    const fr = freq(t);
    ph += TAU * fr / SR;
    const br = bright(t);
    let v = 0;
    for (let k = 1; k * fr < 7000; k++) v += Math.sin(k * ph) / k * Math.exp(-(k - 1) * (1 - br) * 0.9);
    return amp * Math.max(0, Math.min(1, t / attack, (len - t) / release)) * v;
  });
}

// Note names → Hz.
const N = n => {
  const m = /^([A-G])(#?)(\d)$/.exec(n);
  const semi = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 }[m[1]] + (m[2] ? 1 : 0) + (m[3] - 4) * 12;
  return 440 * Math.pow(2, semi / 12);
};

// ---- the sounds ----------------------------------------------------------------------------
const SOUNDS = {
  // done: the payout bell rings fast while coins pour into the tray.
  'casino-jackpot': () => {
    const b = buf(1.7);
    for (let k = 0; k < 16; k++) bell(b, k / 16, 2350, { amp: 0.45 * (1 - k / 22), len: 0.6, decay: 2.2, parts: BELL.slice(0, 4) });
    let t = 0.05;
    while (t < 1.15) { coinDrop(b, t, rr(0.25, 0.45)); t += rr(0.03, 0.07); }
    return b;
  },
  // done: coins drop one by one, faster and faster, then a bright ding.
  'casino-payout': () => {
    const b = buf(1.6);
    let t = 0, gap = 0.13;
    for (let k = 0; k < 13; k++) { coinDrop(b, t, 0.55); t += gap; gap = Math.max(0.045, gap * 0.85); }
    bell(b, t + 0.05, N('C7'), { amp: 0.7, len: 0.8 });
    bell(b, t + 0.05, N('G6'), { amp: 0.35, len: 0.8 });
    return b;
  },
  // done: a quick chip-and-bell arpeggio up two octaves.
  'casino-win': () => {
    const b = buf(1.4);
    const notes = ['C6', 'E6', 'G6', 'C7', 'E7', 'G7'];
    notes.forEach((n, k) => { chip(b, k * 0.07, 0.09, N(n) / 2, { amp: 0.18 }); bell(b, k * 0.07, N(n), { amp: 0.4, len: 0.6, decay: 1.6 }); });
    for (const n of ['C7', 'E7', 'G7']) bell(b, 0.46, N(n), { amp: 0.35, len: 0.9 });
    return b;
  },
  // done: three reels lock — clunk, clunk, clunk — and the win chime.
  'casino-three-reels': () => {
    const b = buf(1.5);
    for (let k = 0; k < 3; k++) clunk(b, k * 0.17, 0.8);
    ['G5', 'C6', 'E6', 'G6'].forEach((n, k) => bell(b, 0.55 + k * 0.08, N(n), { amp: 0.5, len: 0.8 }));
    chip(b, 0.55, 0.32, N('C5'), { amp: 0.12, release: 0.1 });
    return b;
  },

  // partial: the reel spins, slows down, stops, and a lonely small ding.
  'casino-reel-stop': () => {
    const b = buf(1.5);
    let t = 0, rate = 32;
    while (t < 0.85) { tick(b, t, 0.4); t += 1 / rate; rate = Math.max(7, rate * 0.93); }
    clunk(b, t + 0.03, 0.8);
    bell(b, t + 0.2, N('A5'), { amp: 0.4, len: 0.6, decay: 1.5 });
    return b;
  },
  // partial: a couple of coins and a two-note ding that goes down — "a little bit".
  'casino-small-win': () => {
    const b = buf(1.2);
    coinDrop(b, 0, 0.5); coinDrop(b, 0.14, 0.4);
    bell(b, 0.32, N('G6'), { amp: 0.5, len: 0.7 });
    bell(b, 0.5, N('D6'), { amp: 0.45, len: 0.7 });
    return b;
  },

  // input: the arcade "insert coin" call — two-tone blips, twice.
  'casino-insert-coin': () => {
    const b = buf(1.1);
    for (const start of [0, 0.5]) for (let k = 0; k < 4; k++) chip(b, start + k * 0.075, 0.06, k % 2 ? N('A6') : N('E6'), { amp: 0.35 });
    return b;
  },
  // input: the attendant's desk bell — ding ... ding.
  'casino-attendant-bell': () => {
    const b = buf(1.6);
    const desk = [[1, 1, 1.4], [2.63, 0.5, 2.5], [4.6, 0.3, 4], [6.9, 0.15, 6]];
    bell(b, 0, 1900, { amp: 0.8, len: 1.0, parts: desk });
    bell(b, 0.42, 1900, { amp: 0.8, len: 1.15, parts: desk });
    return b;
  },

  // failed: the reels stop on nothing, and the jingle sinks.
  'casino-no-win': () => {
    const b = buf(1.5);
    for (let k = 0; k < 3; k++) clunk(b, k * 0.17, 0.8);
    ['E5', 'C5', 'A4'].forEach((n, k) => chip(b, 0.55 + k * 0.13, 0.11, N(n), { amp: 0.3 }));
    chip(b, 0.95, 0.45, N('G4'), { amp: 0.3, glideTo: N('D4'), release: 0.15 });
    return b;
  },
  // failed: the sad trombone, wah wah wah waaah.
  'casino-sad-trombone': () => {
    const b = buf(2.0);
    const notes = ['D4', 'C#4', 'C4'];
    notes.forEach((n, k) => saw(b, k * 0.3, 0.28, () => N(n), { amp: 0.35, bright: t => 0.25 + 0.6 * Math.sin(Math.PI * Math.min(1, t / 0.28)) }));
    saw(b, 0.9, 1.05, t => N('B3') * Math.pow(2, 0.35 * Math.sin(TAU * 5.5 * Math.max(0, t - 0.2)) / 12),
      { amp: 0.35, bright: t => 0.35 + 0.35 * Math.sin(TAU * 2.2 * t), release: 0.3 });
    return b;
  },
  // failed: the tilt buzzer — bzzzt, bzzzt.
  'casino-tilt': () => {
    const b = buf(0.95);
    for (const at of [0, 0.45]) {
      saw(b, at, 0.36, () => 110, { amp: 0.3, bright: () => 0.95, attack: 0.005, release: 0.02 });
      saw(b, at, 0.36, () => 116.5, { amp: 0.3, bright: () => 0.95, attack: 0.005, release: 0.02 });
    }
    return b;
  },

  // break (the hourly stretch reminder): a bonus-round fanfare.
  'casino-bonus-round': () => {
    const b = buf(1.5);
    [['G5', 0], ['G5', 0.11], ['G5', 0.22], ['C6', 0.36]].forEach(([n, at], k) => {
      chip(b, at, k === 3 ? 0.5 : 0.09, N(n), { amp: 0.25, vib: k === 3 ? 0.15 : 0, release: k === 3 ? 0.2 : 0.03 });
      bell(b, at, N(n) * 2, { amp: 0.3, len: 0.6 });
    });
    for (const n of ['C7', 'E7', 'G7']) bell(b, 0.4, N(n), { amp: 0.22, len: 1.0 });
    return b;
  },
  // break: free spins — a rising whirr of ticks and two bright dings.
  'casino-free-spins': () => {
    const b = buf(1.5);
    let t = 0, rate = 8;
    while (t < 0.6) { tick(b, t, 0.35); t += 1 / rate; rate = Math.min(40, rate * 1.12); }
    chip(b, 0, 0.6, 300, { amp: 0.12, glideTo: 1200, release: 0.05 });
    bell(b, 0.65, N('E7'), { amp: 0.5, len: 0.7 });
    bell(b, 0.85, N('A7'), { amp: 0.5, len: 0.7 });
    return b;
  },
};

const GROUPS = {
  done: ['casino-jackpot', 'casino-payout', 'casino-win', 'casino-three-reels'],
  partial: ['casino-reel-stop', 'casino-small-win'],
  input: ['casino-insert-coin', 'casino-attendant-bell'],
  failed: ['casino-no-win', 'casino-sad-trombone', 'casino-tilt'],
  break: ['casino-bonus-round', 'casino-free-spins'],
};

// ---- WAV (16-bit mono): same average loudness for all, peaks capped, soft-clipped ---------
const TARGET_RMS = 0.075;  // about -19 dB after the soft clip
function wav(samples) {
  let peak = 0, sum = 0;
  for (const s of samples) { peak = Math.max(peak, Math.abs(s)); sum += s * s; }
  const rms = Math.sqrt(sum / samples.length);
  const gain = peak ? Math.min(TARGET_RMS / rms, 0.95 / peak) : 0, fade = Math.floor(0.01 * SR);
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((s, i) => {
    const tail = samples.length - i < fade ? (samples.length - i) / fade : 1;
    data.writeInt16LE(Math.round(Math.tanh(s * gain * 1.2) / Math.tanh(1.2) * tail * 32767 * 0.95), i * 2);
  });
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

// ---- write -----------------------------------------------------------------------------
const LABEL = { done: 'Done — green', partial: 'Partly done — orange', input: 'Needs you — blue', failed: 'Failed — red', break: 'Break — purple (stretch reminder)' };
mkdirSync(OUT, { recursive: true });
const rows = [];
for (const [group, names] of Object.entries(GROUPS)) {
  const dir = join(OUT, group);
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) if (/^casino-.*\.wav$/i.test(f)) unlinkSync(join(dir, f));
  for (const name of names) {
    const s = SOUNDS[name]();
    writeFileSync(join(dir, `${name}.wav`), wav(s));
    console.log(`${group.padEnd(8)} ${name.padEnd(24)} ${(s.length / SR).toFixed(2)} s`);
  }
  // Every sound file in the folder, the user's own ones too.
  const files = readdirSync(dir).filter(f => /\.(wav|mp3|aiff?|m4a)$/i.test(f)).sort();
  rows.push(`<h2>${LABEL[group]}</h2>\n` + files.map(f =>
    `<div class="row"><button onclick="play('${group}/${f}')">▶</button><span>${f.replace(/\.[^.]+$/, '')}</span></div>`).join('\n'));
}

writeFileSync(join(OUT, 'listen.html'), `<!doctype html>
<meta charset="utf-8">
<title>Card sounds</title>
<style>
  body { font: 15px -apple-system, system-ui, sans-serif; max-width: 560px; margin: 40px auto; padding: 0 20px; color: #222; }
  h1 { font-size: 20px; } h2 { font-size: 15px; margin: 26px 0 8px; color: #555; }
  .row { display: flex; align-items: center; gap: 12px; padding: 4px 0; }
  button { width: 34px; height: 34px; border-radius: 50%; border: 1px solid #ccc; background: #fff; cursor: pointer; font-size: 13px; }
  button:hover { background: #f2f2f2; }
  p { color: #666; }
  @media (prefers-color-scheme: dark) { body { background: #1e1e1e; color: #ddd; } h2, p { color: #aaa; } button { background: #2a2a2a; border-color: #555; color: #ddd; } }
</style>
<h1>Sounds of the "done" card</h1>
<p>Folder: ~/.claude/hooks/sounds/&lt;group&gt;/. The card plays the group's files in turn.
Delete a file you don't like; drop in your own .wav / .mp3 / .aiff / .m4a.</p>
${rows.join('\n')}
<script>
  let a;
  function play(src) { if (a) a.pause(); a = new Audio(src); a.play(); }
</script>
`);
console.log(`\nlisten: open ${join(OUT, 'listen.html')}`);
