// The plant's voice. Sensor values enter the pattern via ref(() => ...), which
// Strudel evaluates at query time, i.e. the moment a call is triggered.
//
// Two levels:
//  1. MOOD (personality): well-being picks which calls the plant makes, in
//     which mode, and whether its glides rise (singing) or fall (whining).
//  2. SENSORS (directly audible, continuous): each sensor owns its own
//     sound qualities, so you can hear how wet / bright / warm it is:
//       wasser: dry = short, raspy, crackling soil   wet = long, wobbly, dripping, reverb
//       licht:  dark = low, closed, muffled mouth    bright = high, wide open, clear
//       temp:   cold = slow and sluggish             warm = fast with a quick trill
//  3. SPANNUNG (the plant's own randomness): the bioelectric base voltage.
//       its level picks which random variant you hear (a different "take"),
//       its fluctuation (unruhe) mutates the calls: calm = the call exactly
//       as it is, restless = wandering pitches, stutters, unexpected calls.
// Each button press plays exactly ONE call (see callHaps()).
// ===== Edit MAPPING / MOODS to change how sensors shape the plant. =====
import { stack, n, s, note, ref, reify, perlin, rand, irand } from '@strudel/web';
import { sensors } from './sensors.js';

// ----- MAPPING -------------------------------------------------------------
const lerp = (a, b, t) => a + (b - a) * t;
const W = () => sensors.wasser;
const L = () => sensors.licht;
const T = () => sensors.temp;
const U = () => sensors.unruhe; // derived from spannung fluctuations in sensors.js

export const BASE_CPS = 0.4; // cycles per second at temp = 0.5 (1 call = 1 cycle)

const map = {
  // --- wasser: dry <-> wet ---
  length: () => lerp(0.35, 1.3, W()), // syllable length: dry = clipped, wet = legato
  rasp: () => lerp(0.35, 0, W()), // breath noise in the voice: dry = raspy/cracked
  wobble: () => lerp(0.03, 0.45, W()), // vibrato depth: wet = liquid, gurgly warble
  drops: () => lerp(1, 0.25, W()), // droplet layer thinning: 1 = none, 0.25 = many
  crackle: () => Math.max(0, (0.5 - W()) / 0.5) * 0.15, // dry soil crackle below 50 %
  room: () => lerp(0.02, 0.45, W()), // reverb send (room size fixed: no rebuild clicks)
  sparsity: () => lerp(0.95, 0.15, W()), // echo "chatter" density (degradeBy)
  droneGain: () => Math.max(0, (W() - 0.6) / 0.4) * 0.2, // drone only above ~60 %
  // --- licht: dark <-> bright ---
  pitch: () => Math.round(lerp(-3, 4, L())), // transposition in scale steps (5 = octave)
  mouth: () => lerp(0.3, 3, L()), // how far the "mouth" filter opens (octaves)
  lpf: () => lerp(900, 6000, L()), // base cutoff in Hz
  // --- temp: cold <-> warm ---
  tempo: () => lerp(0.6, 1.5, T()), // call speed factor
  vibRate: () => lerp(2, 10, T()), // vibrato speed in Hz: cold = slow, warm = trill
  // --- spannung: the plant's own randomness ---
  variant: () => Math.round(sensors.spannung * 50), // voltage level -> random seed offset
  jitter: () => lerp(0, 2.5, U()), // max random pitch deviation in scale steps
  stutter: () => lerp(0, 0.5, U()), // chance a syllable stutters (plays twice as fast)
  surprise: () => lerp(0, 0.6, U()), // chance of a different call than the expected one
  // --- mood ---
  // well-being 0..1: mostly water, then light, plus comfort (temp near the middle)
  wellbeing: () => 0.55 * W() + 0.3 * L() + 0.15 * (1 - Math.abs(T() - 0.5) * 2),
};

/** Cycles per second for the current temperature. */
export const cps = () => BASE_CPS * map.tempo();

// ----- MOOD (with hysteresis, so it doesn't flicker at the borders) ---------
export const MOODS = ['unwohl', 'ruhig', 'fröhlich'];
const BORDERS = [0.38, 0.62]; // well-being thresholds between moods
const HYST = 0.04;
let moodIdx = 1;

/** Current mood index (0 = unwohl, 1 = ruhig, 2 = fröhlich). */
export function mood() {
  const wb = map.wellbeing();
  if (moodIdx > 0 && wb < BORDERS[moodIdx - 1] - HYST) moodIdx--;
  else if (moodIdx < 2 && wb > BORDERS[moodIdx] + HYST) moodIdx++;
  return moodIdx;
}

// ----- MOODS ---------------------------------------------------------------
// The plant speaks in creature calls: 1-3 syllables per call (scale degrees,
// ~ = pause, [a b] = quick double syllable, @ = drawn-out syllable).
// The FIRST one is the plant's "name" call 0-4-3: same contour in every mood,
// so you always recognise it, and its delivery tells you how it feels.
const PHRASES = {
  unwohl: [
    '0@2 4@2 3@3 ~', // name call, slow and droopy
    '4@3 ~', // long whine, sliding down
    '2@2 ~ 1@2 ~', // weak whimper, whimper
    '3@2 ~ 0@3', // moan
  ],
  ruhig: [
    '0 4 3@2 ~', // name call
    '2 ~ 4 ~', // "coo-ii?"
    '[4 2] ~ 0 ~', // "pi-ru, ra"
    '2 [4 5] ~ ~',
  ],
  fröhlich: [
    '[0 4] 3 ~ [7 9]', // name call + happy chirp
    '[4 7] ~ 9 ~', // "pi-pi-YAA!"
    '7 [9 7] ~ 4',
    '[4 4] 7 ~ [9 11]', // excited chatter
  ],
};

// The mood's character. A natural, animal-like voice: a buzzy source
// (sawtooth = vocal cords) plus a "mouth" filter envelope that opens and closes
// on every syllable (how far it opens is set by licht, see callHaps). Unlike
// Strudel's vowel() (narrow fixed bandpasses), this stays clear on high notes.
//   penv > 0: scoops up into the note (singing), penv < 0: falls into it (whine)
//   perlin/rand: small variation per syllable, so no two calls are identical
const mouth = (p, time) =>
  p.lpattack(time).lpdecay(time * 4).lpsustain(0.35).resonance(5).hpf(180);

const STYLES = {
  unwohl: (p) => mouth(p, 0.08) // whine that sags down
    .scale('C4:minor:pentatonic')
    .s('sawtooth')
    .penv(perlin.range(-5, -3)).pattack(0.45)
    .attack(0.06).decay(0.3).sustain(0.7).release(0.35)
    .velocity(rand.range(0.8, 1))
    .gain(0.28),
  ruhig: (p) => mouth(p, 0.04) // soft coo with a small upward scoop
    .scale('C5:major:pentatonic')
    .s('sawtooth')
    .penv(perlin.range(1.5, 3)).pattack(0.1)
    .attack(0.02).decay(0.2).sustain(0.6).release(0.2)
    .velocity(rand.range(0.8, 1))
    .gain(0.18),
  fröhlich: (p) => mouth(p, 0.02) // bright chirp that scoops up
    .scale('C5:major:pentatonic')
    .s('sawtooth')
    .penv(perlin.range(3, 6)).pattack(0.06)
    .attack(0.01).decay(0.12).sustain(0.6).release(0.15)
    .velocity(rand.range(0.75, 1))
    .gain(0.16),
};

// Quiet bed under each call, in the mood's mode: a soft chord + water drone.
const PAD = { unwohl: '[-2,0,2]', ruhig: '[0,2,4]', fröhlich: '[0,2,4]' };
const DRONE = '[c2,g2]';

const ECHO_DELAY = 3 / 8; // cycles until the echo answers

// ----- ONE CALL ------------------------------------------------------------
/**
 * Returns the haps of one call: [{ hap, begin }] with begin in cycles from now.
 * `count` (the press counter) varies the random parts between presses.
 * Must be called after initStrudel() (string -> mini-notation parsing is set up there).
 */
export function callHaps(callIdx, count = 0) {
  const name = MOODS[mood()];
  const calls = PHRASES[name];
  // spannung: a restless plant sometimes says something unexpected.
  const idx = Math.random() < map.surprise() ? Math.floor(Math.random() * calls.length) : callIdx;

  // Scale degrees of the call: licht transposes it, spannung mutates it.
  // (perlin.fast(7) instead of rand so pitch and stutter don't use the same randomness)
  const degrees = reify(calls[idx % calls.length])
    .add(ref(map.pitch)) // licht: pitch
    .add(perlin.fast(7).range(-1, 1).mul(ref(map.jitter)).round()) // spannung: wandering pitch
    .sometimesBy(ref(map.stutter), (x) => x.ply(2)); // spannung: stutter

  // Voice: mood character first, then the sensor-driven qualities on top.
  const voice = STYLES[name](n(degrees))
    .lpf(ref(map.lpf)).lpenv(ref(map.mouth)) // licht: brightness / mouth
    .clip(ref(map.length)) // wasser: staccato <-> legato
    .noise(ref(map.rasp)) // wasser: raspy when dry
    .vib(ref(map.vibRate)) // temp: vibrato speed
    .vibmod(ref(map.wobble)) // wasser: vibrato depth
    .pan(0.45);

  // Chatter: quiet echo answering from the side; more water = more chatter.
  const chatter = voice
    .velocity(0.25)
    .lpf(ref(() => map.lpf() * 0.7))
    .pan(0.8)
    .degradeBy(ref(map.sparsity));

  // Water you can hear: droplets ("plip" = sine sweeping up fast) when wet,
  // dry soil crackling when dry.
  const water = stack(
    n(irand(8).segment(8)).scale('C6:major:pentatonic')
      .s('sine').penv(14).pattack(0.035)
      .attack(0.002).decay(0.07).sustain(0).release(0.05)
      .gain(0.1).pan(rand)
      .degradeBy(ref(map.drops)),
    s('crackle').density(0.05)
      .attack(0.2).sustain(1).release(0.3)
      .hpf(1200).gain(ref(map.crackle)),
  );

  const bed = stack(
    n(PAD[name]).scale(`C3:${name === 'unwohl' ? 'minor' : 'major'}:pentatonic`)
      .s('triangle').attack(0.3).release(1.5).gain(0.05).lpf(ref(() => map.lpf() * 0.5)),
    note(DRONE).s('triangle').attack(0.3).release(1.5).lpf(400).gain(ref(map.droneGain)),
  );

  // Query one cycle. Strudel's randomness is seeded by time, so the queried
  // cycle picks the random "take": the press counter gives a fresh one per
  // press, the voltage level (spannung) shifts it. Times are shifted to start at 0.
  const cycle = count + map.variant();
  const query = (pat, delay = 0) =>
    pat
      .room(ref(map.room)).roomsize(2.5)
      .queryArc(cycle, cycle + 1)
      .filter((h) => h.hasOnset())
      .map((hap) => ({ hap, begin: hap.whole.begin.valueOf() - cycle + delay }));

  return [...query(voice), ...query(chatter, ECHO_DELAY), ...query(water), ...query(bed)];
}
