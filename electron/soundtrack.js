// The mood music, played in the page with Web Audio: each place's track is decoded whole and looped
// sample-exactly (an <audio> element can leave a gap or click where a loop starts over), and going somewhere
// with other music fades the old track out as the new one fades in. The game says what should be playing
// (src/electron/music.ts); the window's main process hands over the track's bytes (it alone reads files).

const FADE_SECONDS = 2.5;
/** Tries before giving up on a track that keeps failing. */
const RETRIES = 3;

let context;
/** The tracks playing, or fading out: the newest last. Each { url, source?, gain? } once it's started. */
const playing = [];
let wanted = { on: false, volume: 0.4 };

function audio() {
  context ??= new AudioContext();
  if (context.state === "suspended") void context.resume();
  return context;
}

/** Eases a track's volume to `to` over the fade, from wherever it is now. */
function fade(entry, to, then) {
  if (!entry.gain) return then?.();
  const { gain } = entry;
  const now = audio().currentTime;
  gain.gain.cancelScheduledValues(now);
  gain.gain.setValueAtTime(gain.gain.value, now);
  gain.gain.linearRampToValueAtTime(to, now + FADE_SECONDS);
  if (then) setTimeout(then, FADE_SECONDS * 1000 + 50);
}

function stop(entry) {
  playing.splice(playing.indexOf(entry), 1);
  fade(entry, 0, () => {
    try {
      entry.source?.stop();
    } catch {
      // never started
    }
    entry.gain?.disconnect();
  });
}

/** Plays what the game says should be playing: a track (or silence), on or off, at a volume. */
export function playMusic(state) {
  wanted = state;
  const url = state.on ? state.url : undefined;
  const current = playing.at(-1);
  if (current && current.url === url) return fade(current, state.volume);
  for (const entry of [...playing]) stop(entry);
  if (url) void start(url);
}

/** Loads, decodes and starts a track, fading it in; if that fails, it's tried again a few times. */
async function start(url, tries = 0) {
  const entry = { url };
  playing.push(entry);
  const superseded = () => playing.at(-1) !== entry;
  try {
    const bytes = await window.rpg.musicData(url);
    if (superseded()) return;
    const ctx = audio();
    const buffer = await ctx.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    if (superseded()) return;
    entry.gain = ctx.createGain();
    entry.gain.gain.value = 0;
    entry.gain.connect(ctx.destination);
    entry.source = ctx.createBufferSource();
    entry.source.buffer = buffer;
    entry.source.loop = true;
    entry.source.connect(entry.gain);
    entry.source.start();
    fade(entry, wanted.volume);
  } catch (err) {
    if (superseded()) return;
    playing.splice(playing.indexOf(entry), 1);
    if (tries + 1 >= RETRIES) return console.warn(`Music: gave up on ${url}: ${err?.message ?? err}`);
    setTimeout(() => {
      if (!playing.length && wanted.on && wanted.url === url) void start(url, tries + 1);
    }, 500);
  }
}
