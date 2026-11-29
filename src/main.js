// Entry point: initializes Strudel; each button press plays one plant call now.
import { initStrudel, initAudioOnFirstClick, getAudioContext, webaudioOutput } from '@strudel/web';
import { sensors, onUpdate, setManual, releaseManual, SENSOR_KEYS } from './sensors.js';
import { callHaps, cps, need, NEEDS } from './patch.js';

const btn = document.getElementById('call');
const statusEl = document.getElementById('status');

// Registers synths and makes all Strudel functions available.
const ready = initStrudel();
let presses = 0;

/** Play one call right now. forced = key of MOTIFS to skip the sensors (listening test). */
async function play(forced = null) {
  await ready;
  await initAudioOnFirstClick(); // resolves once audio + worklets (crush/coarse) are loaded
  const ac = getAudioContext();
  await ac.resume();

  // Trigger the haps of one call directly, starting right now (no scheduler,
  // so nothing waits for the next cycle). Sensor values are read at this moment.
  const c = cps();
  const t0 = ac.currentTime + 0.03;
  const haps = callHaps(presses, forced).sort((a, b) => a.begin - b.begin);
  for (const { hap, begin } of haps) {
    webaudioOutput(hap, 0, hap.duration.valueOf() / c, c, t0 + begin / c);
  }
  presses++;
}

btn.addEventListener('click', () => play());

// Listening test: each button plays one need's motif, independent of the sensors.
for (const el of document.querySelectorAll('[data-test]')) {
  el.addEventListener('click', () => play(el.dataset.test));
}

// Fallback sliders: moving one pins that sensor; the "auto" checkbox releases it.
for (const key of SENSOR_KEYS) {
  const slider = document.getElementById(key);
  const auto = document.getElementById(`${key}-auto`);
  slider.addEventListener('input', () => {
    auto.checked = false;
    setManual(key, Number(slider.value));
  });
  auto.addEventListener('change', () => {
    if (auto.checked) releaseManual(key);
    else setManual(key, Number(slider.value));
  });
}

// Mirror the smoothed values in the UI (sliders follow the bridge while on auto).
onUpdate((s, status) => {
  statusEl.textContent = `Bridge: ${status}`;
  statusEl.dataset.status = status;

  const cur = need();
  document.getElementById('need').textContent = cur.name
    ? `Bedürfnis: ${NEEDS[cur.name].label} (${Math.round(cur.severity * 100)} %)`
    : 'Bedürfnis: keins, alles gut';
  document.getElementById('need-bar').style.width = `${Math.round(cur.severity * 100)}%`;
  // Outline the listening-test button of the current need.
  for (const el of document.querySelectorAll('[data-test]')) {
    el.toggleAttribute('data-active', el.dataset.test === (cur.name ?? 'ok'));
  }

  document.getElementById('unruhe').textContent = Math.round(s.unruhe * 100);
  for (const key of SENSOR_KEYS) {
    const pct = Math.round(s[key] * 100);
    document.getElementById(`${key}-val`).textContent = pct;
    if (document.getElementById(`${key}-auto`).checked) {
      document.getElementById(key).value = pct;
    }
  }
});

// Expose for quick experiments in the browser console.
window.sensors = sensors;
