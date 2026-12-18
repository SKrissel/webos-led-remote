// Runs boot/remember.js against a fake HyperHDR (no TV needed).
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const folder = mkdtempSync(path.join(os.tmpdir(), 'ledremote-test-'));
const STATE = path.join(folder, 'a/b/brightness');
const POWER = path.join(folder, 'a/b/power');
const power = () => { try { return readFileSync(POWER, 'utf8').trim(); } catch { return null; } };
const stored = () => { try { return parseFloat(readFileSync(STATE, 'utf8')); } catch { return null; } };
const until = async (what, fn) => {
  const end = Date.now() + 5000;
  while (Date.now() < end) { if (fn()) { console.log('ok  ', what); return; } await new Promise(r => setTimeout(r, 20)); }
  throw new Error(what);
};
class Fake {
  constructor(gain) {
    this.gain = gain; this.all = true; this.sockets = new Set();
    this.server = net.createServer(s => {
      let buffer = ''; this.sockets.add(s); s.on('close', () => this.sockets.delete(s)); s.on('error', () => {});
      s.on('data', d => {
        buffer += d; const lines = buffer.split('\n'); buffer = lines.pop();
        for (const m of lines.map(l => JSON.parse(l))) {
          if (m.command === 'serverinfo') s.write(JSON.stringify({ command: 'serverinfo', success: true, info: { adjustment: [{ luminanceGain: this.gain }], components: [{ name: 'ALL', enabled: this.all }, { name: 'LEDDEVICE', enabled: true }] } }) + '\n');
          else if (m.command === 'componentstate') this.switchAll(m.componentstate.state);
          else this.change(m.adjustment.luminanceGain);
        }
      });
    });
  }
  listen(port) { return new Promise((r, j) => { this.server.once('error', j); this.server.listen(port, '127.0.0.1', () => r(this.server.address().port)); }); }
  change(gain) { this.gain = gain; for (const s of this.sockets) s.write(JSON.stringify({ command: 'adjustment-update', data: [{ luminanceGain: gain }] }) + '\n'); }
  switchAll(on) { this.all = on; for (const s of this.sockets) s.write(JSON.stringify({ command: 'components-update', data: { name: 'ALL', enabled: on } }) + '\n'); }
  stop() { for (const s of this.sockets) s.end(); return new Promise(r => this.server.close(r)); }
}
let child, fake, failed = false;
const run = port => spawn(process.execPath, [path.resolve(import.meta.dirname, '../app/boot/remember.js')], { stdio: 'inherit',
  env: { ...process.env, LEDREMOTE_PORT: port, LEDREMOTE_STATE: STATE, LEDREMOTE_SETTLE: 200, LEDREMOTE_POLL: 500, LEDREMOTE_RETRY: 50 } });
const end = () => new Promise(r => { child.once('exit', r); child.kill('SIGTERM'); });
try {
  fake = new Fake(1.3); const port = await fake.listen(0); child = run(port);
  await until('first start stores the current value', () => stored() === 1.3 && power() === 'on');
  fake.switchAll(false); await until('switching off is stored', () => power() === 'off');
  fake.change(0.7); await until('change is stored', () => stored() === 0.7);
  fake.gain = 1.1; await until('silent change is found by polling', () => stored() === 1.1);
  fake.change(0.4); await fake.stop(); await until('pending change survives a disconnect', () => stored() === 0.4);
  fake = new Fake(1.3); await fake.listen(port); await until('value is restored after HyperHDR restarts', () => fake.gain === 0.4);
  await until('LEDs are switched off again after HyperHDR restarts', () => fake.all === false && power() === 'off');
  fake.switchAll(true); await until('switching on is stored', () => power() === 'on');
  fake.change(0.9); await until('SIGTERM follows a change', () => fake.sockets.size === 1); await new Promise(r => setTimeout(r, 50)); await end();
  await until('pending change survives SIGTERM', () => stored() === 0.9);
  writeFileSync(STATE, 'garbage'); fake.gain = 1.2; child = run(port);
  await until('invalid stored value is replaced, not sent', () => stored() === 1.2 && fake.gain === 1.2);
} catch (e) { failed = true; console.log('FAIL', e.message); } finally {
  if (child && child.exitCode === null) await end();
  await fake.stop(); rmSync(folder, { recursive: true, force: true });
}
console.log(failed ? 'FAILED' : 'ALL PASSED'); process.exit(failed ? 1 : 0);
