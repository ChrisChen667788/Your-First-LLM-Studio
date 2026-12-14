#!/usr/bin/env node
// One Yuan — an original 15-bar cue for First LLM Studio. No samples or plug-ins.
// Render with Node 22: node soundtrack.mjs /path/to/score.wav
import { writeFile } from "node:fs/promises";

if (!process.argv[2]) throw Error("Supply a destination .wav file");
const rate = 48000, beat = 60 / 100, length = Math.round(15 * 4 * beat * rate);
const lane = () => new Float32Array(length);
const left = lane(), right = lane(), room = lane(), pulse = lane(), drum = lane();
const tau = 2 * Math.PI, sin = Math.sin, exp = Math.exp;
const hz = key => 440 * 2 ** ((key - 69) / 12);
let seed = 12142026;
const noise = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2147483648 - 1;
const ramp = x => x < 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);

// Events are placed in quarter notes. Instrument envelopes use seconds.
function event(at, seconds, gain, pan, send, voice) {
  const start = Math.round(at * beat * rate);
  const stop = Math.min(length, start + Math.ceil(seconds * rate));
  const l = Math.sqrt(1 - pan), r = Math.sqrt(1 + pan);
  for (let i = Math.max(0, start); i < stop; i++) {
    const t = (i - start) / rate;
    const x = gain * voice(t) * ramp((seconds - t) / .012);
    left[i] += x * l;
    right[i] += x * r;
    room[i] += x * send;
  }
}

// Felt mallet on two slightly detuned tines. The bright partials die first.
function key(at, midi, level = 1, pan = 0, sustain = 1, soft = false) {
  const f = tau * hz(midi);
  const tail = Math.min(2.6, sustain * (soft ? 1.32 : .94) * (68 / midi));
  const hardness = soft ? .24 : .63;
  let felt = 0;
  event(at, 3.7 * tail, .115 * level, pan, soft ? .43 : .31, t => {
    const a = f * (t + .000027 * (1 - exp(-t * 190)));
    const z = t / tail, attack = 1 - exp(-t * (soft ? 150 : 740));
    felt = .73 * felt + .27 * noise();
    const core = sin(a) * .69 + sin(a * 1.0016 + .17) * .31;
    const strike = .38 * sin(2.002 * a) + .38 * sin(3.011 * a) + .16 * sin(5.028 * a);
    return attack * (core * exp(-1.92 * z) + hardness * strike * exp(-7.7 * z)
      + hardness * (.9 * felt + .23 * sin(4.18 * a)) * exp(-96 * t));
  });
}

function theme(at, notes, strength = 1) {
  for (const [offset, note, accent, pan, hold] of notes) {
    key(at + offset, note, strength * accent, pan, hold);
    key(at + offset + .753, note, strength * accent * .19, -.55, hold * .84, true);
    key(at + offset + 1.506, note, strength * accent * .10, .62, hold * .92, true);
  }
}
const signature = [[.08,77,.92,-.07,1.2],[.82,72,.64,.18,.84],[1.55,75,.78,-.17,1],[2.54,73,1,.04,1.42]];

// Bowed glass chords. Independent breath, vibrato and release for each voice.
function glass(at, notes, strength, duration = 4) {
  for (const [k, midi] of notes.entries()) {
    const f = tau * hz(midi), a = noise() * Math.PI, drift = 1.5 + noise() * .4;
    for (const side of [-1, 1]) {
      const tune = f * (1 + (side + noise() * .33) * .0022);
      const d = duration * beat + .72;
      event(at + noise() * .025, d, strength * .016, side * .77, .21, t => {
        const x = t * tune + a + .31 * sin(drift * t + side);
        const bow = ramp(t / .49) * ramp((d - t) / .85);
        const glow = .68 + .32 * sin(t * 1.8 + a);
        return bow * (sin(x) + glow * (.34 * sin(2 * x) + .15 * sin(3 * x) + .068 * sin(5 * x)));
      });
    }
    key(at + .025 * k, midi, .32 * strength, noise() * .52, 1.25, true);
  }
}
function bass(at, midi, gain, span) {
  const f = tau * hz(midi), d = span * beat;
  event(at, d, gain * .144, 0, .012, t => {
    const x = f * (t + .00024 * (1 - exp(-55 * t)));
    const edge = .53 * exp(-9 * t);
    return ramp(t / .043) * ramp((d - t) / .19) * (.66 + .34 * exp(-2.6 * t))
      * Math.tanh(1.22 * sin(x) + (.24 + edge) * sin(2 * x) + (.12 + .44 * edge) * sin(3 * x));
  });
}
function kick(at, gain = 1) {
  const from = Math.round(at * beat * rate);
  for (let j = 0; j < .42 * rate && from + j < length; j++) {
    const t = j / rate;
    pulse[from+j] = Math.max(pulse[from+j], gain * ramp(t / .002) * exp(-13 * t));
    const a = tau * (51.91 * t + 1.93 * (1 - exp(-48 * t)) + .16 * (1 - exp(-280 * t)));
    drum[from+j] += .31 * gain * ramp(t / .002) * ramp((.42 - t) / .018) * exp(-10.3 * t)
      * Math.tanh(1.52 * sin(a) + .23 * sin(2 * a));
  }
}

// Filtered fibres for page turns, short machine ticks, brushed backbeats.
function texture(at, seconds, level, pan, tone, shape, send = .11) {
  let low = 0, high = 0;
  const k = 1 - exp(-tau * tone / rate), slow = k * .26;
  event(at, seconds, level, pan, send, t => {
    low += k * (noise() - low);
    high += slow * (low - high);
    return (low - high) * shape(t / seconds);
  });
}
const brush = x => ramp(x * 26) * exp(-5.5 * x);
function click(at, strength = 1, pan = 0, pitch = 890) {
  event(at, .104, .052 * strength, pan, .24, t => {
    const a = pitch * tau * t;
    return ramp(t / .0008) * exp(-87 * t) * (sin(a) + .48 * sin(2.38 * a));
  });
  texture(at, .064, .084 * strength, pan, 4000, brush);
}
function snap(at, strength = 1) {
  for (const [i, offset] of [0, .012, .029].entries()) {
    texture(at + offset, .102 + i * .028, .115 * strength, (i - 1) * .52, 3400, brush, .34);
  }
  event(at, .13, .057 * strength, 0, .21, t =>
    ramp(t / .002) * exp(-38 * t) * sin(tau * (208 * t + .42 * (1 - exp(-110 * t)))));
}
function turn(at, strength = 1, direction = 1) {
  for (const s of [-1,1]) {
    texture(at - .68 + s * .106, .65, .072 * strength, direction * s * .65, 2050,
      x => ramp(x / .74) * ramp((1 - x) / .32) * (.79 + .21 * sin(x * 91)), .28);
  }
  click(at, .81 * strength, .18 * direction, 637);
}
function feed(at, duration) {
  const seconds = duration * beat;
  click(at, 1.05, -.3, 521);
  texture(at, seconds, .081, -.17, 2650, x =>
    ramp(x * 20) * ramp((1 - x) * 12) * (.62 + .38 * sin(x * seconds * tau * 49)));
  event(at, seconds, .016, .28, .11, t => {
    const a = tau * (230 * t + 12 * (t - .009 * Math.log(1 + 115 * t)));
    return ramp(t / .032) * ramp((seconds - t) / .081) * (sin(a) + .34 * sin(3 * a));
  });
  for (let n = .05; n < duration; n += .076) click(at + n, .31 + noise() * .1, n / duration - .5, 1180 + noise() * 30);
  click(at + duration, .76, .2, 787);
}

// 0:00 identity · 0:04.8 print · 0:09.6 answers · 0:14.4 inspect
// 0:19.2 tradeoff · 0:26.4 save & retest · 0:31.2 resolve
const harmony = [
  [37, [53,56,63,68], .92], [41,[56,60,63,68], .89],
  [34, [53,56,61,65], .94], [32,[51,58,60,63], .86],
  [30, [49,57,61,66], .74], [30,[49,56,58,66], .88],
  [37, [53,56,63,68], 1.0], [41,[51,56,60,65], .94],
  [34, [53,56,61,65], .98], [30,[49,53,58,68], .98],
  [32, [51,56,61,70], .93], [39,[54,58,61,65], .9],
  [32, [51,58,60,63], 1.07], [37,[49,53,56,63,68], 1],
];
for (const [b,[root, notes, volume]] of harmony.entries()) {
  const start = b * 4;
  glass(start, notes, volume, b === 13 ? 5.5 : 4);
  const push = [2,3,6,7,8,9,10,11,12].includes(b);
  bass(start, root, volume, push ? 2.26 : b === 13 ? 5.2 : 4.12);
  if (push) {
    bass(start + 2.47, root + (b === 12 ? 7 : 0), volume * .86, 1.53);
    for (const [j,v] of [.7,.37,.52,.4].entries()) {
      texture(start + .505 + j, .143, .053 * v, noise() * .45, 9350, brush);
    }
    snap(start + (b >= 6 ? 1.016 : 2.016), .86);
    if (b >= 6 && b !== 12) snap(start + 3.01, .74);
    kick(start, .93);
    if (b !== 12) kick(start + (b % 2 ? 2 : 2.49), .78);
    if ([6,8,9,11].includes(b)) kick(start + 1.76, .54);
  } else if (b !== 4) kick(start, b === 13 ? 1.02 : .74);
  if (b >= 6 && b <= 12) {
    for (const [i,k] of [0,1,3,2,0,1,2,3].entries()) {
      if ((b === 12 && i >= 5) || i === 3 || (i === 6 && b % 2)) continue;
      key(start + i / 2 + (i % 2 ? .019 : 0), notes[k] + 12, .37 - i * .015, (k - 1.5) * .34, .39);
    }
  }
}
theme(0, signature);
theme(4, [[.5,68,.64,.15,1],[1.25,72,.48,-.18,1],[2,65,.76,-.10,1.1]]);
turn(8); feed(8.47, 1.13); feed(11.49, .76); feed(13.5, .9);
theme(8, [[.1,65,.73,.26,.75],[1.77,68,.81,-.28,.98],[2.51,73,.74,.06,1.1],
  [4.06,72,.78,-.22,.76],[5.55,68,.5,.28,.9],[6.03,63,.6,.14,.62]]);
turn(16, 1.24, -1);
// The disputed amounts are also the two MIDI pitches. One semitone changes the chord.
for (const [at, midi, pan] of [[16,69,-.36],[20,70,.36]]) {
  click(at, 1.24, pan);
  key(at + .049, midi, 1.12, pan, 1.48);
  key(at + .086, midi + 12, .5, pan / 2, 1.06);
  key(at + .80, 61, .52, -pan, .7);
  key(at + 1.54, 66, .69, -pan, .85);
  click(at + 2.5, .68, -pan, 1130);
}
turn(24);
theme(24, signature, .81);
theme(28, [[.04,68,.75,.12,.8],[1.55,72,.8,.18,.72],[2.31,75,.76,-.12,.9]]);
for (let i = 0; i < 4; i++) click(25.5 + i * .5, .6, (i-1.5)*.33, 820 + 42*i);
turn(32, 1.15, -1);
theme(32, [[.04,77,.78,.12,1.4],[1.31,73,.72,.16,.91],[2.53,80,.77,-.19,1.3],
  [4.02,77,.86,.04,.96],[5.56,75,.52,-.24,.81],[6.33,73,.69,.20,.81],
  [8.04,70,.78,-.08,1],[9.53,68,.64,.14,.97],[10.32,75,.67,.05,1.1]]);
for (let i = 0; i < 12; i++) click(36 + i * .49, .44, i/12 - .5, 575 + 45*i);
turn(44);
theme(44, [[.1,66,.77,-.1,1.04],[1.56,70,.76,.17,1.1],[2.3,73,.64,-.17,1],
  [4.02,72,.72,.22,1.22],[5.54,68,.81,-.11,1.04]]);
feed(46.42, .77);
turn(52, 1.08, -1);
theme(52, signature, 1.06);
key(54.54, 61, .63, -.1, 1.7, true);

// A diffused eight-line feedback room. Orthogonal reflection mixes the returns.
const delays = [1613,1933,2239,2579,2719,3037,3469,3719].map(n => new Float32Array(n));
const highs = new Float64Array(8), lows = new Float64Array(8);
for (let i = 0; i < length; i++) {
  let sum = 0;
  for (let k = 0; k < 8; k++) {
    const d = delays[k];
    highs[k] += .48 * (d[i % d.length] - highs[k]);
    lows[k] += .026 * (highs[k] - lows[k]);
    sum += highs[k] - lows[k];
  }
  let l = 0, r = 0;
  for (let k = 0; k < 8; k++) {
    const d = delays[k], v = highs[k] - lows[k];
    d[i % d.length] = room[i] + .79 * (sum / 4 - v);
    if (k % 2) r += (k & 2 ? v : -v); else l += (k & 4 ? v : -v);
  }
  left[i] += .26 * l; right[i] += .26 * r;
}

const file = Buffer.alloc(44 + length * 4);
file.write("RIFF"); file.writeUInt32LE(file.length - 8, 4); file.write("WAVEfmt ", 8);
file.writeUInt32LE(16, 16); file.writeUInt16LE(1, 20); file.writeUInt16LE(2, 22);
file.writeUInt32LE(rate, 24); file.writeUInt32LE(rate * 4, 28);
file.writeUInt16LE(4, 32); file.writeUInt16LE(16, 34); file.write("data", 36);
file.writeUInt32LE(length * 4, 40);
for (let i = 0; i < length; i++) {
  const fade = ramp(i / 500) * ramp((length - i) / (1.2 * rate));
  const master = x => Math.round(32767 * fade * .83 * Math.tanh((x * (1 - .27 * pulse[i]) + drum[i]) * 2.17));
  file.writeInt16LE(master(left[i]), 44 + i * 4);
  file.writeInt16LE(master(right[i]), 46 + i * 4);
}
await writeFile(process.argv[2], file);
