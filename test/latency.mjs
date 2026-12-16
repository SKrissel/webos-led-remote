// Checks the analysis of js/latency.js with simulated measurements of known delays (no TV needed).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const context = vm.createContext({ window: {} });
vm.runInContext(readFileSync(path.resolve(import.meta.dirname, '../app/js/latency.js'), 'utf8'), context);
const { analyseLatency } = context.window;
let seed = 1; // the same numbers on every run
const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
let failed = 0;
const check = (name, ok, info = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${info}`); };
const errors = (runs, one) => Array.from({ length: runs }, one).map(Math.abs).sort((a, b) => a - b);
const below = (list, share) => list[Math.floor(list.length * share)];

// WLED: smoothed colors every 42 ms while the picture keeps moving on the other LEDs.
function smoothed(delay, follows) {
  const switches = [], samples = []; let t = 1000;
  for (let k = 0; k < 13; k++) { switches.push({ t, on: k % 2 === 1 }); t += 600 + random() * 50; }
  let level = 40, sent = 900 - random() * 42;
  for (let now = 900; now <= t; now++) {
    let target = 40; for (const s of switches) if (now >= s.t + delay) target = s.on ? 250 : 40;
    level += (target - level) * (1 - Math.exp(-1 / 60));
    if (now - sent < 42) continue;
    sent = now; const noise = () => random() * 6 - 3, strip = () => (follows ? level : 70) + noise();
    samples.push({ t: now, values: [90 + Math.sin(now / 300) * 60, 80 + noise(), strip(), strip(), 20, 128 + Math.sin(now / 900) * 100] });
  }
  return analyseLatency(samples, switches, t);
}
for (const delay of [10, 60, 120, 200]) {
  const expected = delay + 60 * Math.LN2; // half of the change is reached after ln 2 time constants
  const e = errors(200, () => { const r = smoothed(delay, true); return r ? r.median - expected : Infinity; });
  check(`total latency of ${expected.toFixed(0)} ms is found`, below(e, 0.95) < 5, `95 % within ${below(e, 0.95).toFixed(1)} ms`);
}
check('no reaction is reported as such', Array.from({ length: 200 }, () => smoothed(100, false)).every(r => r === null));

// HyperHDR: unsmoothed colors every 50 ms, in step with the 60 Hz of the screen.
const FRAME = 1000 / 60;
function inStep(delay) {
  const switches = [], samples = [], phase = random() * 50; let t = 1000;
  for (let k = 0; k < 13; k++) { switches.push({ t, on: k % 2 === 1 }); t += Math.ceil((600 + random() * 50) / FRAME) * FRAME + FRAME; }
  for (let now = 900 + phase; now <= t; now += 50) {
    let v = 40; for (const s of switches) if (now >= s.t + delay) v = s.on ? 250 : 40;
    samples.push({ t: now, values: [v, v, 90] });
  }
  return analyseLatency(samples, switches, t);
}
for (const delay of [15, 30, 60]) {
  const e = errors(1000, () => { const r = inStep(delay); return r ? r.mean - delay : Infinity; });
  check(`latency to HyperHDR of ${delay} ms is found roughly`, below(e, 0.5) < 7 && below(e, 0.95) < 15, `typically within ${below(e, 0.5).toFixed(0)} ms, 95 % within ${below(e, 0.95).toFixed(0)} ms`);
}
console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
