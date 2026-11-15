// Global sensor store. All values are normalized to 0..1.
// Strudel has no `slew`, so smoothing happens here: incoming values set a
// *target*, and a fixed-rate loop eases the *current* value toward it.

// spannung = the plant's bioelectric base voltage (electrodes on a leaf). Its
// absolute level drifts slowly; the interesting part is how much it fluctuates.
// That fluctuation is derived here as `unruhe` (0..1, restlessness).
export const SENSOR_KEYS = ['wasser', 'licht', 'temp', 'spannung'];

const config = {
  url: 'ws://localhost:8080',
  smoothing: 0.08, // exponential factor per tick (0..1): smaller = smoother/slower
  tickMs: 50,
  reconnectMs: 2000,
  unruheGain: 3, // how strongly voltage changes raise the restlessness
  unruheDecay: 0.97, // per tick: how fast the plant calms down again (~1 s half-life)
};

/** Current (smoothed) values, read by the Strudel pattern via ref(). */
export const sensors = { wasser: 0.5, licht: 0.5, temp: 0.5, spannung: 0.5, unruhe: 0 };

const target = { wasser: 0.5, licht: 0.5, temp: 0.5, spannung: 0.5 };
let lastSpannung = target.spannung;
// Keys pinned by a manual slider; bridge values are ignored for those.
const manual = new Set();
const listeners = new Set();

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** Change the smoothing factor at runtime (0..1). */
export function setSmoothing(f) {
  config.smoothing = clamp01(f);
}

/** Manually override a sensor (value 0..100), e.g. from a fallback slider. */
export function setManual(key, value100) {
  manual.add(key);
  target[key] = clamp01(value100 / 100);
}

/** Hand control of a sensor back to the bridge. */
export function releaseManual(key) {
  manual.delete(key);
}

/** Subscribe to changes: fn(sensors, status). Returns an unsubscribe fn. */
export function onUpdate(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

let status = 'offline';
const notify = () => listeners.forEach((fn) => fn(sensors, status));

// Smoothing loop: one-pole low-pass toward the target values.
setInterval(() => {
  for (const k of SENSOR_KEYS) {
    sensors[k] += (target[k] - sensors[k]) * config.smoothing;
  }
  // Restlessness from the *raw* voltage changes (not smoothed away): every jump
  // pushes it up, then it decays. Wiggling the slider = touching the plant.
  const jump = Math.abs(target.spannung - lastSpannung);
  lastSpannung = target.spannung;
  sensors.unruhe = clamp01(sensors.unruhe * config.unruheDecay + jump * config.unruheGain);
  notify();
}, config.tickMs);

// WebSocket client with automatic reconnect.
function connect() {
  const ws = new WebSocket(config.url);
  ws.onopen = () => (status = 'online');
  ws.onmessage = (ev) => {
    try {
      const data = JSON.parse(ev.data); // {"wasser","licht","temp","spannung"}: 0-100 each
      for (const k of SENSOR_KEYS) {
        if (typeof data[k] === 'number' && !manual.has(k)) target[k] = clamp01(data[k] / 100);
      }
    } catch {
      /* ignore malformed messages */
    }
  };
  ws.onclose = () => {
    status = 'offline';
    setTimeout(connect, config.reconnectMs);
  };
  ws.onerror = () => ws.close();
}
connect();
