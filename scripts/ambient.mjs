// Makes the Mars Awakening campaign's mood music: ambient loops, synthesised from scratch (drones, filtered
// noise, drips, beeps), so there's nobody else's music in the repository. Each loops seamlessly: tones and
// swells go round a whole number of times a loop, drips and beeps near the end ring on into the start, echoes
// wrap round, and only the noise, which can't repeat exactly, is made a little long and faded into its start.
// Run `npm run ambient` to make them again.
//   node scripts/ambient.mjs [output dir]   (content/mars-awakening/music by default)
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const RATE = 22050;
/** A loop's length: 24 seconds, unless a track needs another (a rhythm that must fit a whole number of times). */
const LOOP_SECONDS = 24;
let SECONDS = LOOP_SECONDS;
let N = RATE * SECONDS;
/** The overlap faded from the tail into the start, so the loop has no seam. */
const FADE = RATE * 2;
const TAU = Math.PI * 2;
/** How loud every track's noise (hiss, air, wind) is against its tones: kept low, so it's a texture, not static. */
const NOISE = 0.15;

/** A seeded random number generator (mulberry32), so the same tracks are made every time. */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A track being made: `loop`, exactly one loop of what repeats by itself (tones, drips, beeps); `dry`, what's
 * heard inside the helmet, which the place's echoes don't touch (breathing); `buf`, the noise,
 * N + FADE samples long, its tail faded into its start; and the echoes to wrap round the finished loop.
 */
function track(seed) {
  return { loop: new Float32Array(N), dry: new Float32Array(N), buf: new Float32Array(N + FADE), echoes: [], rand: random(seed) };
}

/** Whole cycles a loop, so a tone or a wobble at about `hz` ends exactly as it starts. */
const looping = (hz) => Math.max(1, Math.round(hz * SECONDS)) / SECONDS;

/** Slow swell between `low` and 1, `cycles` times over the loop (whole cycles, so it loops). */
const swell = (i, cycles, low = 0.5, phase = 0) => low + (1 - low) * (0.5 + 0.5 * Math.sin((TAU * cycles * i) / N + phase));

/** Sustained tones, each slowly swelling: a pad or a hum. Frequencies are rounded to whole cycles a loop. */
function drone(t, freqs, amp, { cycles = 2, low = 0.4, tremolo = 0 } = {}) {
  freqs.forEach((f, k) => {
    const hz = looping(f);
    const wobble = tremolo ? looping(tremolo) : 0;
    const phase = t.rand() * TAU;
    for (let i = 0; i < N; i++) {
      const trem = wobble ? 1 - 0.5 * (0.5 + 0.5 * Math.sin((TAU * wobble * i) / RATE)) : 1;
      t.loop[i] += amp * trem * swell(i, cycles, low, k * 1.7) * Math.sin((TAU * hz * i) / RATE + phase);
    }
  });
}

/** Noise through a band-pass (two one-pole filters), swelling like wind or air through a vent. */
function noise(t, { low, high, amp, cycles = 3, floor = 0.3, gusts = 0 }) {
  const a = Math.exp((-TAU * high) / RATE);
  const b = Math.exp((-TAU * low) / RATE);
  let lp = 0;
  let hp = 0;
  for (let i = 0; i < t.buf.length; i++) {
    const white = t.rand() * 2 - 1;
    lp = (1 - a) * white + a * lp;
    hp = (1 - b) * lp + b * hp;
    const gust = gusts ? 1 + gusts * Math.sin((TAU * 7 * i) / N) * Math.sin((TAU * 3 * i) / N + 1) : 1;
    t.buf[i] += NOISE * amp * 4 * (lp - hp) * swell(i, cycles, floor) * gust;
  }
}

/** A short tone at `at` seconds: a beep, a ping or a drip, with a falling pitch if `drop`. */
function blip(t, at, { hz, amp, decay = 0.08, drop = 0, attack = 0.004 }) {
  const start = Math.floor(at * RATE);
  const length = Math.floor(decay * 8 * RATE);
  let phase = 0;
  for (let j = 0; j < length; j++) {
    // Round the loop: one that starts near the end rings on into the start.
    const i = (start + j) % N;
    const s = j / RATE;
    const env = Math.min(1, s / attack) * Math.exp(-s / decay);
    phase += (TAU * hz * (1 - drop * Math.min(1, s / (decay * 3)))) / RATE;
    t.loop[i] += amp * env * Math.sin(phase);
  }
}

/**
 * Breathing inside a helmet, `perMinute` breaths a minute: each a soft, airy inhale, rising, then a longer and
 * lower exhale, falling away, then a pause. Shaped noise, so it sounds like breath rather than static. The loop
 * must hold a whole number of breaths (set the track's `seconds` to fit).
 */
function breathe(t, perMinute, amp) {
  const period = 60 / perMinute;
  const count = Math.round(SECONDS / period);
  const parts = [
    // [start, length] as fractions of a breath; the band of noise it's heard in; how loud.
    // Shallow and unhurried: a short, soft breath in and a slightly longer one out, then a long pause.
    { start: 0, length: 0.22, low: 600, high: 1800, level: 0.55, rising: true },
    { start: 0.26, length: 0.28, low: 300, high: 1100, level: 1, rising: false },
  ];
  for (let b = 0; b < count; b++) {
    for (const part of parts) {
      const begin = Math.floor((b + part.start) * period * RATE);
      const length = Math.floor(part.length * period * RATE);
      const a = Math.exp((-TAU * part.high) / RATE);
      const c = Math.exp((-TAU * part.low) / RATE);
      let lp = 0;
      let hp = 0;
      for (let j = 0; j < length; j++) {
        const x = j / length;
        // A breath swells and fades: in, it builds and stops short; out, it comes at once and trails away.
        // Shallow breaths ease in and out (no hard edges): in builds gently and tapers; out swells and trails away.
        const shape = part.rising ? Math.sin(Math.PI * x) ** 1.5 * (0.6 + 0.4 * x) : Math.sin(Math.PI * Math.min(1, x / 0.3) / 2) * (1 - x) ** 1.8;
        const white = t.rand() * 2 - 1;
        lp = (1 - a) * white + a * lp;
        hp = (1 - c) * lp + c * hp;
        // Inside the helmet: no echo of the place reaches it.
        t.dry[(begin + j) % N] += amp * part.level * 4 * (lp - hp) * shape;
      }
    }
  }
}

/** A low thump: a heartbeat, a pump. */
function thump(t, at, { hz = 50, amp = 0.5, decay = 0.12 }) {
  blip(t, at, { hz, amp, decay, drop: 0.5, attack: 0.01 });
}

/** Echoes, as in a cave: a feedback delay over the whole track, added once it's finished (see finish). */
function echo(t, seconds, feedback, mix) {
  t.echoes.push({ seconds, feedback, mix });
}

/** A feedback delay round the loop: what echoes past the end comes back in at the start, as it would playing on. */
function wrapEcho(out, { seconds, feedback, mix }) {
  const d = Math.floor(seconds * RATE);
  const wet = new Float32Array(N);
  // Round enough times that the echoes from before the start have died away.
  const rounds = Math.ceil(Math.log(0.001) / Math.log(feedback)) + 1;
  for (let round = 0; round < rounds; round++) {
    for (let i = 0; i < N; i++) {
      const j = (i - d + N) % N;
      wet[i] = out[j] + feedback * wet[j];
    }
  }
  for (let i = 0; i < N; i++) out[i] += mix * wet[i];
}

/**
 * Times through the loop, about every `every` seconds give or take `jitter`. The loop goes round, so the last
 * is kept far enough from the first that they don't bunch up at the seam.
 */
function times(t, every, jitter = 0) {
  const out = [];
  for (let at = t.rand() * every; at < SECONDS; at += every + (t.rand() * 2 - 1) * jitter) out.push(at);
  while (out.length > 1 && SECONDS - out.at(-1) + out[0] < every - jitter) out.pop();
  return out;
}

/**
 * The finished loop: what repeats by itself, as it is; the noise with its tail faded into its start (at equal
 * power, as suits noise, so there's no dip or swell at the seam); the echoes wrapped round; levelled, as 16-bit.
 */
function finish(t, peak = 0.6) {
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) out[i] = t.loop[i] + t.buf[i];
  for (let i = 0; i < FADE; i++) {
    const k = i / FADE;
    out[i] = t.loop[i] + t.buf[i] * Math.sqrt(k) + t.buf[N + i] * Math.sqrt(1 - k);
  }
  for (const e of t.echoes) wrapEcho(out, e);
  for (let i = 0; i < N; i++) out[i] += t.dry[i];
  let max = 0;
  for (const s of out) max = Math.max(max, Math.abs(s));
  const gain = max ? peak / max : 1;
  const pcm = Buffer.alloc(N * 2);
  for (let i = 0; i < N; i++) pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, out[i] * gain)) * 32767), i * 2);
  return pcm;
}

function wav(pcm) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

const TRACKS = {
  /** The modules: the air handlers' hum, a soft minor pad, the odd status chime. */
  hab(t) {
    drone(t, [55, 110], 0.08, { cycles: 1, low: 0.8 });
    noise(t, { low: 120, high: 900, amp: 0.05, floor: 0.7 });
    drone(t, [220, 261.63, 329.63], 0.035, { cycles: 2, low: 0.2 });
    for (const at of times(t, 8, 1.5)) {
      blip(t, at, { hz: 880, amp: 0.05, decay: 0.12 });
      blip(t, at + 0.18, { hz: 660, amp: 0.04, decay: 0.16 });
    }
  },
  /**
   * Hydroponics: a steady misting hiss (steady, so it doesn't wash in and out like waves), a pump's soft thrum,
   * a warmer pad, and water dripping from the racks: low plinks that rise in pitch, as a drop into water does.
   */
  hydroponics(t) {
    noise(t, { low: 500, high: 1800, amp: 0.03, cycles: 1, floor: 0.85 });
    drone(t, [174.61, 220, 261.63, 349.23], 0.03, { cycles: 2, low: 0.3 });
    for (const at of times(t, 2.4, 0.4)) thump(t, at, { hz: 38, amp: 0.06, decay: 0.25 });
    for (const at of times(t, 3.5, 1.5)) blip(t, at, { hz: 450 + t.rand() * 350, amp: 0.09, decay: 0.018, drop: -0.9, attack: 0.002 });
    echo(t, 0.21, 0.3, 0.35);
  },
  /** The lab: electrical hum, data chirps, an uneasy close interval underneath. */
  lab(t) {
    drone(t, [120, 240, 360], 0.03, { cycles: 1, low: 0.9 });
    drone(t, [196, 207.65], 0.04, { cycles: 1, low: 0.3 });
    noise(t, { low: 200, high: 1200, amp: 0.025, floor: 0.8 });
    for (const at of times(t, 0.7, 0.5)) if (t.rand() < 0.45) blip(t, at, { hz: 1200 + Math.floor(t.rand() * 6) * 200, amp: 0.025, decay: 0.02 });
  },
  /** The surface: your own breathing in the suit, twelve breaths a minute, over a deep drone and the odd creak. */
  surface: Object.assign(
    (t) => {
      breathe(t, 12, 0.1);
      drone(t, [41.2, 61.7], 0.06, { cycles: 1, low: 0.5 });
      for (const at of times(t, 9, 2)) blip(t, at, { hz: 180, amp: 0.04, decay: 0.5, drop: 0.3, attack: 0.3 });
    },
    // Five breaths of five seconds: twelve a minute, a whole number of them a loop.
    { seconds: 25 },
  ),
  /** The lava tube: your breathing in the helmet, over rumble, drips that echo, two low tones beating together. */
  tube: Object.assign(
    (t) => {
      breathe(t, 12, 0.1);
      noise(t, { low: 25, high: 160, amp: 0.2, cycles: 1, floor: 0.5 });
      drone(t, [98, 103.83], 0.06, { cycles: 1, low: 0.4 });
      for (const at of times(t, 2.2, 1.2)) blip(t, at, { hz: 900 + t.rand() * 700, amp: 0.12, decay: 0.035, drop: 0.5 });
      for (const at of times(t, 11, 2)) blip(t, at, { hz: 70, amp: 0.1, decay: 0.8, drop: 0.2, attack: 0.5 });
      echo(t, 0.37, 0.5, 0.6);
    },
    // The helmet's breathing, twelve a minute: five breaths a loop.
    { seconds: 25 },
  ),
  /** Void 7-B: a slow heartbeat, a trembling dissonant cluster, breathing noise, drips. */
  void(t) {
    // About 48 beats a minute, but a whole number of them a loop, so the beat doesn't stumble at the seam.
    const beat = SECONDS / Math.round(SECONDS / (60 / 48));
    for (let at = 0; at < SECONDS - beat / 2; at += beat) {
      thump(t, at, { hz: 55, amp: 0.4, decay: 0.09 });
      thump(t, at + 0.28, { hz: 48, amp: 0.25, decay: 0.12 });
    }
    drone(t, [130.81, 138.59, 155.56, 185], 0.04, { cycles: 3, low: 0.1, tremolo: 0.25 });
    noise(t, { low: 300, high: 2200, amp: 0.05, cycles: 6, floor: 0 });
    for (const at of times(t, 3, 1.5)) blip(t, at, { hz: 700 + t.rand() * 500, amp: 0.07, decay: 0.04, drop: 0.6 });
    echo(t, 0.53, 0.55, 0.5);
  },
  /** The Kestrel: engine rumble, a cockpit hum, checklist chimes. */
  ship(t) {
    noise(t, { low: 30, high: 220, amp: 0.15, cycles: 1, floor: 0.7 });
    drone(t, [30, 90, 400], 0.04, { cycles: 1, low: 0.8 });
    for (const at of times(t, 4, 0.5)) blip(t, at, { hz: 1046.5, amp: 0.04, decay: 0.06 });
  },
  /** Ares Gate: a soft hum, a slow sonar-like ping with a long tail, an open pad. */
  station(t) {
    drone(t, [100, 200], 0.04, { cycles: 1, low: 0.9 });
    drone(t, [146.83, 220, 293.66], 0.035, { cycles: 2, low: 0.2 });
    noise(t, { low: 150, high: 700, amp: 0.03, floor: 0.8 });
    for (let at = 1; at < SECONDS; at += 6) blip(t, at, { hz: 1318.5, amp: 0.06, decay: 0.9 });
    echo(t, 0.6, 0.45, 0.4);
  },
};

const dir = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, "../content/mars-awakening/music"));
await mkdir(dir, { recursive: true });
let seed = 1;
for (const [name, make] of Object.entries(TRACKS)) {
  SECONDS = make.seconds ?? LOOP_SECONDS;
  N = RATE * SECONDS;
  const t = track(seed++ * 7919);
  make(t);
  const file = path.join(dir, `${name}.wav`);
  await writeFile(file, wav(finish(t)));
  console.log(`${path.relative(process.cwd(), file)} (${SECONDS}s)`);
}
