#!/usr/bin/env node
// Return Key — an original 15-bar cue for First LLM Studio. No samples or plug-ins.
// Render with Node 22: node soundtrack.mjs /path/to/day-song.wav
import { writeFile } from "node:fs/promises";

if (!process.argv[2]) throw Error("Supply a destination .wav file");
const rate = 48000, beat = 60 / 100, length = Math.round(15 * 4 * beat * rate);
const lane = () => new Float32Array(length);
const left = lane(), right = lane(), room = lane(), pulse = lane(), drum = lane();
const tau = 2 * Math.PI, sin = Math.sin, exp = Math.exp;
const hz = key => 440 * 2 ** ((key - 69) / 12);
let seed = 21142026;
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
const signature = [[.10,70,.84,-.18,.76],[.57,75,.85,.14,1.1],[1.31,77,.7,-.11,.71],
                   [1.82,79,.87,.15,.98],[3.03,75,.86,-.05,1.2]];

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
    const a = tau * (49 * t + 1.93 * (1 - exp(-48 * t)) + .16 * (1 - exp(-280 * t)));
    drum[from+j] += .31 * gain * ramp(t / .002) * ramp((.42 - t) / .018) * exp(-10.3 * t)
      * Math.tanh(1.52 * sin(a) + .23 * sin(2 * a));
  }
}

// Band-shaped noise for tactile transients and brushed backbeats.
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
function snap(at, strength = 1) {
  for (const [i, offset] of [0, .012, .029].entries()) {
    texture(at + offset, .102 + i * .028, .115 * strength, (i - 1) * .52, 3400, brush, .34);
  }
  event(at, .13, .057 * strength, 0, .21, t =>
    ramp(t / .002) * exp(-38 * t) * sin(tau * (208 * t + .42 * (1 - exp(-110 * t)))));
}

// Switch top-out and bottom-out are separate impacts. The larger Return
// key has lower case resonances and two independently rattling stabilisers.
function press(at, pan, velocity = 1, hold = .126, enter = false) {
  const body = (enter ? 184 : 268) + noise() * 18;
  const cap = (enter ? 706 : 1140) + noise() * 93;
  const strike = (time, pitch, gain, life, resonance) => {
    event(time, life * 7, gain * velocity, pan, .12, t => {
      const a = tau * pitch * (t + .00016 * (1 - exp(-240 * t)));
      return ramp(t / .00065) * exp(-t / life) *
        (sin(a) + .41 * sin(1.86 * a) + resonance * sin(3.26 * a));
    });
  };
  texture(at, .023, .122 * velocity, pan, 5620, brush);
  strike(at + .008, cap, .061, .005, .36);
  strike(at + .012, body, enter ? .146 : .109, enter ? .033 : .018, .29);
  if (enter) {
    strike(at + .017, cap * 1.22, .041, .009, .27);
    strike(at + .023, cap * 1.19, .03, .009, .23);
  }
  strike(at + hold, cap * 1.31, .032, .009, .15);
  texture(at + hold, .042, .092 * velocity, pan, 3180, brush);
}
function type(at, pattern, power = 1) {
  for (const [index, offset] of pattern.entries()) {
    const pan = [-.42,.13,-.29,.28,.18,-.11,.49,-.20][index % 8];
    press(at + offset, pan, power * (.94 + .18 * noise()), .12 + .035 * noise());
  }
}

// The chime is pitched to the underlying chord, with a smooth upward attack.
function message(at, low, high, pan, power = 1) {
  for (const [offset, note, strength] of [[0,low,.81],[.195,high,1]]) {
    event(at + offset, .96, .092 * strength * power, pan, .42, t => {
      const a = tau * hz(note) * (t - .0041 * (1 - exp(-24 * t)));
      return ramp(t / .015) * exp(-6.7 * t) * (sin(a) + .32 * sin(2.002 * a) + .078 * sin(3.04 * a));
    });
  }
}

// Build up a chord as the key travels, resolve on release.
function confirm(at, hold, top, direction) {
  press(at, direction * .29, 1.06, hold, true);
  const duration = hold * beat;
  for (const side of [-1,1]) {
    event(at, duration, .035, side * .56, .28, t => {
      const x = t / duration;
      const a = tau * hz(top - 12) * (t - .013 * (1 - exp(-6 * t)));
      return ramp(x) * ramp((1 - x) * 8) * sin(a * (1 + side * .003));
    });
  }
  message(at + hold, top - 5, top, -.1 * direction, .87);
}
const harmony = [
  [39,[55,58,63,65],.95], [43,[53,58,62,67],.92],
  [36,[51,55,58,62],1.0], [32,[51,55,60,70],.97],
  [34,[53,58,62,67],.76], [34,[53,56,62,65],.8],
  [43,[53,58,62,67],.96], [36,[51,55,58,62],1],
  [32,[51,55,60,67],1], [43,[51,58,63,65],.95],
  [34,[53,58,62,67],.96], [41,[51,56,60,65],.96],
  [34,[53,56,62,65],1], [39,[51,55,58,63,65],1.04],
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
    for (const [i,k] of [1,2,0,3,0,2,1,3].entries()) {
      if ((b === 12 && i >= 5) || i === 1 || (i === 5 && b % 2)) continue;
      key(start + i / 2 + (i % 2 ? .019 : 0), notes[k] + 12, .37 - i * .015, (k - 1.5) * .34, .39);
    }
  }
}

// 00.0 · Set a default.
theme(0, signature);
press(.02, -.08, 1.14, .31, true);
type(2.51, [0,.24,.62]);
theme(4, [[.04,74,.81,.11,1],[.79,70,.71,-.18,.83],[1.56,65,.7,.12,1.4]]);
type(5.96, [0,.17,.51,.71,1.11], .78);
press(7.52, .29, .96, .22, true);

// 04.8 · Messages, notes and code.
message(8.04, 75, 79, -.24, .94);
theme(8, [[.81,70,.82,-.29,.91],[1.57,72,.86,.11,.88],[2.54,75,.68,-.29,.76],
          [4.02,79,.77,.15,1.1],[5.31,75,.73,-.07,.67],[6.04,72,.78,.26,1.02]]);
type(9.57, [0,.23,.49,.83,1.45,1.63,1.94], .84);
type(13.15, [0,.15,.43,.65,.87,1.47,1.73,1.89], .81);
press(15.26, .27, 1.1, .27, true);

// 09.6 · A notification, an edit, then a second time.
message(16.01, 74, 77, -.26, 1.27);
theme(16, [[1.04,70,.67,.12,1.04],[1.82,67,.69,-.17,.92],[3.04,74,.68,.24,.92]]);
type(18.45, [0,.25,.61,.83], .88);
message(20.01, 77, 74, .24, 1.17);
theme(20, [[1.04,68,.73,-.1,.72],[1.82,70,.72,.19,.96],[3.03,77,.75,-.23,.85]]);
press(23.5, .15, 1.07, .2, true);

// 14.4 · Compare the replies left to right.
for (const [at, notes, pan] of [[24,[70,74,77],-.35],[28,[70,75,79],.35]]) {
  press(at, pan, 1.05);
  theme(at, [[.06,notes[0],.8,pan,.84],[.82,notes[1],.86,pan,.77],[1.55,notes[2],.86,pan,1.27]]);
  press(at + 2.55, pan, .84);
  key(at + 3.03, notes[1], .64, pan, .69);
}

// 19.2 · The tradeoff. A quiet pulse hangs under the melody.
theme(32, [[.04,72,.77,.15,.81],[.78,75,.69,-.18,.78],[1.56,79,.82,-.07,1.04],[2.79,82,.7,.18,1.14],
           [4.05,79,.84,-.09,.96],[5.30,77,.73,.24,.67],[6.04,75,.78,.07,.98],
           [8.08,74,.86,.13,1.07],[9.28,70,.69,-.16,.87],[10.03,67,.69,.17,.91]]);
for (let i = 0; i < 10; i++) key(34 + i * .75, 77, .22, i % 2 ? .4 : -.39, .17, true);
type(41.55, [0,.26,.51,.94], .65);
press(43.53, .18, .95, .24, true);

// 26.4 · Keep the test. Hold, release and run again.
theme(44, [[.07,68,.81,-.16,.97],[.56,72,.76,.13,.75],[1.30,75,.77,.09,.87],
           [3.05,72,.7,-.19,.96],[4.04,70,.77,.16,.75],[5.57,74,.82,-.10,.81]]);
type(44.44, [0,.21,.37,.93,1.07,1.4], .87);
confirm(46.51, 1.49, 70, 1);
type(49.58, [0,.2,.56,.8], .72);

// 31.2 · Return and resolve.
press(51.986, .22, 1.14, .31, true);
theme(52, signature, 1.07);
key(55.05, 63, .76, -.15, 1.46, true);
key(55.12, 70, .47, .18, 1.33, true);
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
