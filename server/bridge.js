// WebSocket bridge on :8080. Broadcasts {"wasser","licht","temp","spannung"} (0-100) to all
// browser clients. By default it simulates sensors with a slow random walk.
import { WebSocketServer } from 'ws';

const PORT = 8080;
const INTERVAL_MS = 200;
const SIMULATE = process.env.SIMULATE !== '0';

const wss = new WebSocketServer({ port: PORT });
wss.on('connection', () => console.log(`[bridge] client connected (${wss.clients.size})`));
console.log(`[bridge] ws://localhost:${PORT} (${SIMULATE ? 'simulation' : 'ESP32'} mode)`);

/** Send one reading (values 0-100) to every connected client. */
function broadcast(reading) {
  const msg = JSON.stringify(reading);
  for (const client of wss.clients) if (client.readyState === 1) client.send(msg);
}

if (SIMULATE) {
  // Slow random walk with a little momentum, so values drift smoothly.
  const state = { wasser: 50, licht: 50, temp: 50, spannung: 50 };
  const vel = { wasser: 0, licht: 0, temp: 0, spannung: 0 };
  const clamp = (v) => Math.min(100, Math.max(0, v));
  const roundAll = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v)]));
  let spike = 0;
  setInterval(() => {
    for (const k in state) {
      // the voltage baseline drifts slower: its character comes from the spikes below
      vel[k] = vel[k] * 0.95 + (Math.random() - 0.5) * (k === 'spannung' ? 0.2 : 0.6);
      state[k] += vel[k];
      if (state[k] < 0 || state[k] > 100) {
        state[k] = Math.min(100, Math.max(0, state[k]));
        vel[k] *= -1; // bounce off the edges
      }
    }
    // Plant voltage: the slow walk above plus jitter and occasional spikes that
    // fade out again, like a plant reacting to touch, light changes or watering.
    if (Math.random() < 0.03) spike += (Math.random() < 0.5 ? -1 : 1) * (10 + Math.random() * 15);
    spike *= 0.85;
    const spannung = clamp(state.spannung + spike + (Math.random() - 0.5) * 1.5);
    broadcast({ ...roundAll(state), spannung: Math.round(spannung) });
  }, INTERVAL_MS);
} else {
  // TODO ESP32: receive readings and call broadcast({ wasser, licht, temp, spannung }).
  // spannung: plant voltage from leaf electrodes, e.g. via an instrumentation amp
  // (AD620/INA128) or a 555-based galvanic circuit into the ESP32 ADC, scaled to 0-100.
  // Send it raw (no averaging on the ESP32): the fluctuations are what matters.
  //
  // Option A – UDP (ESP32 sends JSON over WiFi), no extra dependency:
  //   import dgram from 'node:dgram';
  //   const udp = dgram.createSocket('udp4');
  //   udp.on('message', (buf) => broadcast(JSON.parse(buf.toString())));
  //   udp.bind(4210);
  //
  // Option B – USB serial (needs `npm i serialport`), ESP32 prints one JSON line per reading:
  //   import { SerialPort, ReadlineParser } from 'serialport';
  //   const port = new SerialPort({ path: 'COM3', baudRate: 115200 });
  //   port.pipe(new ReadlineParser()).on('data', (line) => broadcast(JSON.parse(line)));
  console.log('[bridge] ESP32 input not implemented yet – see comments in server/bridge.js');
}
