// The plant's voice. Sensor values enter the pattern via ref(() => ...), which
// Strudel evaluates at query time, i.e. the moment a call is triggered.
//
// Goal: you should be able to HEAR WHAT THE PLANT IS MISSING. So instead of
// every sensor nudging every sound a little, the plant says one thing per call:
//
//  1. NAME CALL: always the same melody (0-4-3), so you recognise the plant.
//     Its delivery answers "is something wrong?":
//       all good = bright, major, scooping up    need = dark, minor, sagging
//  2. NEED MOTIF: the most urgent need gets its own unmistakable sound. Each
//     need uses a different sound dimension, so they can't be confused:
//       durst  (too dry)    texture  dry crackle + husky, falling "khh" coughs
//       nass   (too wet)    filter   muffled, wobbling "under water" voice + bubbles
//       dunkel (too dark)   pitch    one long, slow, breathy yawn sliding down
//       kalt   (too cold)   tremble  shivering "brrrr" + chattering teeth
//       heiss  (too warm)   breath   rhythmic panting
//       ok                  -        happy chirp
//     Very urgent needs (severity > URGENT) repeat their motif.
//  3. SPANNUNG (the plant's own randomness) only varies the name call, so the
//     need motif always stays clearly recognisable.
// ===== Edit NEEDS / MOTIFS to change how the plant expresses itself. =====
import { stack, n, s, ref, reify, perlin, rand, irand } from '@strudel/web';
import { sensors } from './sensors.js';

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** Fixed tempo (1 cycle = 2 s): tempo no longer encodes a sensor, so it can't blur the motifs. */
export const BASE_CPS = 0.5;
export const cps = () => BASE_CPS;

// ----- NEEDS ---------------------------------------------------------------
// Severity is 0 inside the comfort zone and rises to 1 at the sensor's extreme.
const below = (v, border) => clamp01((border - v) / border);
const above = (v, border) => clamp01((v - border) / (1 - border));

export const NEEDS = {
  durst: { label: 'Durst (zu trocken)', severity: () => below(sensors.wasser, 0.35) },
  nass: { label: 'zu nass', severity: () => above(sensors.wasser, 0.85) },
  dunkel: { label: 'zu dunkel', severity: () => below(sensors.licht, 0.3) },
  kalt: { label: 'zu kalt', severity: () => below(sensors.temp, 0.3) },
  heiss: { label: 'zu warm', severity: () => above(sensors.temp, 0.75) },
};

const ACTIVE_AT = 0.1; // a need must exceed this severity to be voiced
const SWITCH_MARGIN = 0.15; // another need must be this much worse to take over
const URGENT = 0.6; // above this the motif is repeated
let current = null;

/**
 * The most urgent need, with hysteresis so it doesn't flicker between two needs.
 * Returns { name: key of NEEDS or null, severity: 0..1, all: { key: severity } }.
 */
export function need() {
  const all = Object.fromEntries(Object.entries(NEEDS).map(([k, d]) => [k, d.severity()]));
  let top = null;
  for (const k in all) if (all[k] > ACTIVE_AT && (!top || all[k] > all[top])) top = k;

  if (current && all[current] > ACTIVE_AT / 2) {
    if (top && top !== current && all[top] > all[current] + SWITCH_MARGIN) current = top;
  } else {
    current = top;
  }
  return { name: current, severity: current ? all[current] : 0, all };
}

// ----- SPANNUNG: the plant's own randomness (name call only) ----------------
const U = () => sensors.unruhe; // derived from spannung fluctuations in sensors.js
const map = {
  variant: () => Math.round(sensors.spannung * 50), // voltage level -> random seed offset
  jitter: () => lerp(0, 1.5, U()), // max random pitch deviation in scale steps
  stutter: () => lerp(0, 0.5, U()), // chance a syllable stutters (plays twice as fast)
};

// ----- SOUND BUILDING BLOCKS -----------------------------------------------
// Natural instead of "pixelated": soft sources (sine/triangle) or filtered
// noise instead of raw sawtooth/square, gentle attacks (no clicks), a little
// breath noise, a slight living vibrato and enough room around everything.

// "Mouth" filter envelope that opens and closes on every syllable, with low
// resonance (high resonance sounds like a synth whistle).
const mouth = (p, time) =>
  p.lpattack(time).lpdecay(time * 4).lpsustain(0.4).resonance(1.5).hpf(150);

// A voice is never perfectly steady: slight vibrato plus a touch of breath.
const alive = (p, breath = 0.08) => p.vib(perlin.range(4.5, 5.5)).vibmod(0.12).noise(breath);

// Room size stays fixed everywhere: changing it rebuilds the reverb and clicks.
const ROOMSIZE = 2.5;

const NAME_CALL = '0 4 3@2 ~';

/** The plant's name call. worried = something is missing. */
function nameCall(worried) {
  const degrees = reify(NAME_CALL)
    .add(perlin.fast(7).range(-1, 1).mul(ref(map.jitter)).round()) // spannung: wandering pitch
    .sometimesBy(ref(map.stutter), (x) => x.ply(2)); // spannung: stutter

  const voice = alive(mouth(n(degrees), worried ? 0.08 : 0.05))
    .s('triangle')
    .velocity(rand.range(0.8, 1))
    .pan(0.45)
    .room(0.35)
    .roomsize(ROOMSIZE);

  return worried
    ? voice // soft, plaintive: minor, gently sagging into each note
        .scale('C5:minor:pentatonic')
        .penv(-1.5).pattack(0.2)
        .attack(0.05).decay(0.3).sustain(0.6).release(0.4)
        .lpf(2500).lpenv(1.5)
        .gain(0.3)
    : voice // bright, major, scooping up into each note
        .scale('C5:major:pentatonic')
        .penv(2).pattack(0.1)
        .attack(0.03).decay(0.2).sustain(0.6).release(0.3)
        .lpf(3500).lpenv(2)
        .gain(0.28);
}

// ----- NEED MOTIFS ---------------------------------------------------------
// One cycle each. sev = severity 0..1 (louder / denser when more urgent).
export const MOTIFS = {
  // All good: bird-like chirps (nearly pure sine with a fast upward sweep).
  ok: () =>
    n('[4 7] ~ 9 ~')
      .scale('C6:major:pentatonic')
      .s('sine')
      .penv(perlin.range(4, 7)).pattack(0.05)
      .attack(0.01).decay(0.15).sustain(0.3).release(0.2)
      .vib(6).vibmod(0.15)
      .gain(0.22)
      .room(0.4).roomsize(ROOMSIZE),

  // Too dry: dry, husky "khh khh khh" coughs (filtered noise, falling),
  // over crackling dry soil. Almost no reverb: dry sounds dry.
  durst: (sev) =>
    stack(
      s('pink pink pink ~')
        .bpf('2200 1800 1400').bpq(3)
        .attack(0.008).decay(0.14).sustain(0).release(0.08)
        .gain(lerp(0.35, 0.5, sev)),
      s('crackle')
        .density(lerp(0.05, 0.2, sev))
        .attack(0.1).sustain(1).release(0.3)
        .hpf(1500)
        .gain(lerp(0.08, 0.18, sev)),
    ).room(0.08).roomsize(ROOMSIZE),

  // Too wet: a soft, muffled, wobbling voice "under water", with bubbles.
  nass: (sev) =>
    stack(
      n('0@2 ~ 1@2 ~')
        .scale('C4:minor:pentatonic')
        .s('triangle')
        .attack(0.08).decay(0.3).sustain(0.8).release(0.5)
        .lpf(800)
        .vib(5).vibmod(lerp(0.3, 0.7, sev))
        .gain(0.3),
      n(irand(5).segment(8))
        .scale('C4:major:pentatonic')
        .s('sine')
        .penv(rand.range(8, 16)).pattack(0.05)
        .attack(0.005).decay(0.08).sustain(0).release(0.06)
        .lpf(1500)
        .gain(0.12)
        .pan(rand)
        .degradeBy(lerp(0.5, 0.1, sev)),
    ).room(0.5).roomsize(ROOMSIZE),

  // Too dark: one long, slow, breathy yawn that slides down a fifth.
  dunkel: (sev) =>
    alive(n('7@3 ~'), 0.2)
      .scale('C4:minor:pentatonic')
      .s('triangle')
      .penv(-7).pattack(0.9)
      .attack(0.2).decay(0.5).sustain(0.7).release(0.7)
      .lpf(lerp(2000, 1200, sev))
      .gain(0.3)
      .room(0.35).roomsize(ROOMSIZE),

  // Too cold: a shivering "brrrr" (a held tone with fast, deep vibrato)
  // plus soft clicking like chattering teeth.
  kalt: (sev) =>
    stack(
      n('4@3 ~')
        .scale('C5:minor:pentatonic')
        .s('triangle')
        .attack(0.05).decay(0.2).sustain(0.8).release(0.3)
        .vib(13).vibmod(lerp(0.3, 0.6, sev))
        .lpf(2500)
        .gain(0.22),
      s('[brown*12]@3 ~')
        .attack(0.001).decay(0.025).sustain(0).release(0.01)
        .hpf(2500)
        .gain(lerp(0.15, 0.3, sev)),
    ).room(0.15).roomsize(ROOMSIZE),

  // Too warm: rhythmic panting (breath bursts) over a sluggish, sagging tone.
  heiss: (sev) =>
    stack(
      s('pink pink ~ pink pink ~')
        .attack(0.04).decay(0.15).sustain(0).release(0.12)
        .bpf(1400).bpq(2)
        .gain(lerp(0.25, 0.4, sev)),
      alive(n('2@4'), 0.1)
        .scale('C4:minor:pentatonic')
        .s('triangle')
        .penv(-2).pattack(1)
        .attack(0.3).sustain(0.8).release(0.5)
        .lpf(1400)
        .gain(0.14),
    ).room(0.25).roomsize(ROOMSIZE),
};

// ----- ONE CALL ------------------------------------------------------------
/**
 * Returns the haps of one call: [{ hap, begin }] with begin in cycles from now.
 * Name call in cycle 0, need motif in cycle 1 (and again in cycle 2 if urgent).
 * `count` (the press counter) varies the random parts between presses.
 * `forced` (a key of MOTIFS) plays that motif regardless of the sensors (listening test).
 * Must be called after initStrudel() (string -> mini-notation parsing is set up there).
 */
export function callHaps(count = 0, forced = null) {
  const cur = need();
  const name = forced ?? cur.name ?? 'ok';
  const sev = forced ? 0.7 : cur.severity;
  const worried = name !== 'ok';

  // Strudel's randomness is seeded by time, so the queried cycle picks the
  // random "take": the press counter gives a fresh one per press, the voltage
  // level (spannung) shifts it. Times are shifted so the call starts at `delay`.
  const cycle = count * 3 + map.variant();
  const query = (pat, delay, cyc = cycle) =>
    pat
      .queryArc(cyc, cyc + 1)
      .filter((h) => h.hasOnset())
      .map((hap) => ({ hap, begin: hap.whole.begin.valueOf() - cyc + delay }));

  const motif = MOTIFS[name](sev);
  const haps = [...query(nameCall(worried), 0), ...query(motif, 1)];
  if (worried && sev > URGENT) haps.push(...query(motif, 2, cycle + 1));
  return haps;
}
