// Drives the app with key events in headless Chromium against the real HyperHDR on the TV.
// Briefly changes brightness and LED output; the previous values are restored at the end.
// With SHOTS=<folder> it only saves the pictures for the README and changes nothing. Best after the LEDs have been on
// for two minutes, because the averages are missing before.
import { spawn } from 'node:child_process';
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const HOST_FILE = path.resolve(import.meta.dirname, '../.tv-host');
const HOST = process.env.TV_HOST || (existsSync(HOST_FILE) && readFileSync(HOST_FILE, 'utf8').trim());
if (!HOST) throw new Error('Set TV_HOST=<address> or write the address of the TV to the file .tv-host');
const APP = 'file://' + path.resolve(import.meta.dirname, '../app/index.html');
const CHROME = process.env.CHROME ||
  globSync(os.homedir() + '/.cache/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell')[0];
if (!CHROME) throw new Error('No headless Chromium found, set CHROME=/path/to/chrome');

// HyperHDR matches header names case-sensitively, so fetch() (lowercase headers) does not work here.
const api = (msg) => new Promise((resolve, reject) => {
  const body = JSON.stringify(msg);
  const req = http.request({ host: HOST, port: 8090, path: '/json-rpc', method: 'POST', agent: false, timeout: 5000,
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, res => {
    let text = '';
    res.on('data', d => { text += d; });
    res.on('end', () => { try { const j = JSON.parse(text); j.success ? resolve(j.info) : reject(new Error(j.error)); } catch (e) { reject(e); } });
  });
  req.on('timeout', () => req.destroy(new Error('HyperHDR timeout')));
  req.on('error', reject);
  req.end(body);
});
const state = async () => {
  const i = await api({ command: 'serverinfo', tan: 1 });
  const { luminanceGain, ...rest } = i.adjustment[0];
  const comps = Object.fromEntries(i.components.map(c => [c.name, c.enabled]));
  return { luminanceGain, rest: JSON.stringify(rest), led: comps.ALL && comps.LEDDEVICE, all: comps.ALL, comps: JSON.stringify(comps) };
};
const until = async (what, fn, ms = 6000) => {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) { last = await fn(); if (last) return last; await new Promise(r => setTimeout(r, 40)); }
  throw new Error('timeout: ' + what);
};
let failed = 0;
const check = (name, ok, info = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${info}`); };

const before = await state();
console.log('before', before.luminanceGain, 'led', before.led);
const profile = mkdtempSync(path.join(os.tmpdir(), 'ledremote-keys-'));
const chrome = spawn(CHROME, ['--remote-debugging-port=0', '--user-data-dir=' + profile, '--window-size=1920,1080', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const exited = new Promise(r => chrome.once('exit', r));
const wsUrl = await new Promise((resolve, reject) => {
  let buf = '';
  chrome.stderr.on('data', d => { buf += d; const m = buf.match(/listening on (ws:\S+)/); if (m) resolve(m[1]); });
  chrome.once('error', reject);
  chrome.once('exit', c => reject(new Error('chromium exited ' + c + '\n' + buf)));
});
const cdp = new WebSocket(wsUrl);
await new Promise((r, j) => { cdp.onopen = r; cdp.onerror = j; });
let id = 0; const wait = new Map();
cdp.onmessage = m => { const j = JSON.parse(m.data); if (wait.has(j.id)) { const w = wait.get(j.id); wait.delete(j.id); j.error ? w[1](new Error(j.error.message)) : w[0](j.result); } };
const send = (method, params = {}, sessionId) => new Promise((r, j) => { wait.set(++id, [r, j]); cdp.send(JSON.stringify({ id, method, params, sessionId })); });
const openApp = async (language = 'de-DE') => {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Page.enable', {}, sessionId);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: 'Object.defineProperty(navigator,"language",{value:"' + language + '"});window.__luna=[];window.close=function(){window.__closed=window.__closed||performance.now()};window.__key=0;window.__draws=0;(function(p){var f=p.clearRect;p.clearRect=function(){window.__draws++;return f.apply(this,arguments)}})(CanvasRenderingContext2D.prototype);window.PalmSystem={calls:[],launchParams:"",setWindowProperty:function(k,v){this.calls.push(k+"="+v)},setInputRegion:function(r){this.calls.push([r[0].x,r[0].y,r[0].width,r[0].height].join())}};window.PalmServiceBridge=function(){this.call=function(uri,params){window.__luna.push(uri+" "+params);var s=this,r=/videooutput/.test(uri)?{returnValue:true,video:[{sink:"MAIN",connected:true,videoInfo:{hdrType:"DolbyVision"}}]}:{returnValue:true,isRunning:true,connected:true,framerate:59.9};setTimeout(function(){s.onservicecallback(JSON.stringify(r))},0)}};addEventListener("keydown",function(){window.__key=performance.now()},true);' }, sessionId);
  await send('Page.navigate', { url: APP }, sessionId);
  const js = async e => (await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }, sessionId)).result.value;
  const key = async (code, n = 1) => { for (let i = 0; i < n; i++) for (const type of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, windowsVirtualKeyCode: code }, sessionId); };
  const mouse = (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, ...extra }, sessionId);
  const box = s => js(`(({left,top,width,height})=>({left,top,width,height}))(document.getElementById('${s}').getBoundingClientRect())`);
  const text = s => js(`document.getElementById('${s}')?.textContent`);
  const shot = async (file) => {
    const b = await box('panel');
    const r = await send('Page.captureScreenshot', { format: 'png', clip: { x: b.left - 24, y: b.top - 24, width: b.width + 48, height: b.height + 48, scale: 1 } }, sessionId);
    writeFileSync(file, Buffer.from(r.data, 'base64'));
  };
  return { js, key, text, mouse, box, shot };
};

let forward;
const PICTURES_DONE = Symbol('pictures done');
try {
  const dead = await openApp(); // nothing listens on 127.0.0.1:8090 yet
  await until('error text', async () => (await dead.text('hint')) === 'HyperHDR nicht erreichbar');
  check('shows error when HyperHDR is unreachable', true);
  const setups = p => p.js("window.__luna.filter(c => /hbchannel/.test(c)).join()");
  const setup = await setups(dead);
  check('first start sets up the brightness service', /^luna:\/\/org\.webosbrew\.hbchannel\.service\/exec \{"command":"sh \/[^"]*\/boot\/setup\.sh"\}$/.test(setup), setup);
  const english = await openApp('en-US');
  await until('english error text', async () => (await english.text('hint')) === 'HyperHDR not reachable');
  check('other languages get English texts', (await english.text('more')) === 'Details ›');

  const open = new Set();
  forward = net.createServer(c => { const u = net.connect(8090, HOST); for (const s of [c, u]) { open.add(s); s.on('error', () => { c.destroy(); u.destroy(); }); s.on('close', () => open.delete(s)); } c.pipe(u).pipe(c); });
  await new Promise((r, j) => { forward.once('error', j); forward.listen(8090, '127.0.0.1', r); });
  forward.drop = () => { for (const s of open) s.destroy(); forward.close(); };

  const app = await openApp();
  const shown = Math.round(before.luminanceGain * 100) + ' %';
  await until('initial value', async () => (await app.text('value')) === (before.led ? shown : 'Aus'));
  check('reads current value on open', true, shown);
  if (!before.led) throw new Error('LED output is off, switch it on before running this test');

  if (process.env.SHOTS) {
    const en = await openApp('en-US');
    await until('picture open', async () => (await en.text('value')) === shown && (await en.js("getComputedStyle(document.getElementById('panel')).opacity")) === '1');
    await en.js("document.documentElement.style.background = 'linear-gradient(135deg, #27415c, #0d1520)'");
    await en.shot(path.join(process.env.SHOTS, 'bar.png'));
    await en.key(39);
    await until('picture values', async () => /RAM \(TV\)\d/.test(await en.text('details')) && /mA/.test(await en.text('details')) && (await en.js('window.__draws >= 3')));
    await en.shot(path.join(process.env.SHOTS, 'details.png'));
    console.log(await en.js("Array.from(document.querySelectorAll('#details div')).filter(d => d.style.display !== 'none').map(d => d.firstChild.textContent + ': ' + d.lastChild.textContent).join(' | ')"));
    throw PICTURES_DONE;
  }

  const live = (await api({ command: 'serverinfo', tan: 1 })).priorities.some(p => p.componentId === 'FLATBUFSERVER' && p.active && p.visible);
  check('later starts do not set up again', (await setups(app)) === '');
  const line = await until('status line', () => app.text('status'));
  check('status line matches HyperHDR', live ? /^(Ø \d+ fps|Bild kommt an)$/.test(line) : line === 'Kein Bild', line);
  const simulated = await app.js(`(function () {
    var out = [], s = createStatus(function (t) { out.push(t); });
    var on = [{ componentId: 'FLATBUFSERVER', active: true, visible: true }];
    s.priorities(on);
    s.performance({ broadcast: [{ type: 3, id: 0, token: 5, param1: 99 }, { type: 2, id: 0, token: 5, param1: 23.97, remove: 0 }] });
    s.priorities([{ componentId: 'VIDEOGRABBER', active: false, visible: false }]);
    s.performance({ type: 2, id: 0, remove: 1 });
    s.priorities(on);
    return out.join('|');
  })()`);
  check('status follows signal loss and return', simulated === 'Bild kommt an|Ø 24 fps|Kein Bild|Kein Bild|Bild kommt an', simulated);
  const gainIs = v => until('luminanceGain ' + v, async () => { const s = await state(); return Math.abs(s.luminanceGain - v) < 1e-6 && s; });
  await app.key(40, 45);
  let s = await gainIs(0); check('down stops at 0 %', (await app.text('value')) === '0 %');
  await app.key(38, 45);
  s = await gainIs(1); check('up stops at 100 % by default', (await app.text('value')) === '100 %');
  await app.key(37);
  check('left opens the bar up to 200 %', (await app.text('title')) === 'Bis 200 %' && (await app.text('value')) === '100 %', await app.text('hint'));
  check('opening it leaves the brightness alone', (await state()).luminanceGain === 1);
  await app.key(40, 12);
  await gainIs(0.4); check('it also goes below 100 %', (await app.text('value')) === '40 %');
  await app.key(39);
  check('right returns to the normal bar with the same value', (await app.text('title')) === 'LED Remote' && (await app.text('value')) === '40 %');
  await app.key(37);
  await app.key(38, 45);
  s = await gainIs(2); check('up stops at 200 %', (await app.text('value')) === '200 %');
  const high = await openApp();
  await until('open above 100 %', async () => (await high.text('value')) === '200 %');
  check('opens with the bar up to 200 % when more than 100 % is set', (await high.text('title')) === 'Bis 200 %');
  await high.key(39); await high.key(38);
  check('normal bar shows the higher value, up does nothing', (await high.text('title')) === 'LED Remote' && (await high.text('value')) === '200 %' && (await state()).luminanceGain === 2);
  await high.key(40);
  await gainIs(1); check('down in the normal bar goes to 100 %', (await high.text('value')) === '100 %');
  await app.key(40, 2);
  s = await gainIs(1.9); check('down twice gives 190 %', (await app.text('value')) === '190 %');
  check('other adjustment values (incl. powerLimit) untouched', s.rest === before.rest);
  await app.key(40, 28);
  await gainIs(0.5); check('down to 50 %', (await app.text('value')) === '50 %');

  const held = { button: 'left', buttons: 1, clickCount: 1 }, released = { button: 'left', buttons: 0, clickCount: 1 };
  const t0 = await app.box('track'), x = t0.left + t0.width / 2, y = level => t0.top + t0.height * (1 - level);
  const wheelUp = (wx, wy) => app.mouse('mouseWheel', wx, wy, { deltaX: 0, deltaY: -100 });
  const pause = () => { const end = Date.now() + 450; return until('pause', () => Date.now() > end); };
  await wheelUp(x, y(0.5));
  check('scroll that wakes the pointer changes nothing', (await app.text('value')) === '50 %');
  await app.mouse('mousePressed', x + 50, y(0.5), held);
  await gainIs(1); check('click beside the bar at half height gives 100 %', (await app.text('value')) === '100 %');
  await app.mouse('mouseMoved', x, y(0.75), held);
  await gainIs(1.5); check('dragging up gives 150 %', (await app.text('value')) === '150 %');
  await app.mouse('mouseMoved', x, t0.top - 200, held);
  await gainIs(2); check('dragging past the end stops at 200 %', (await app.text('value')) === '200 %');
  await app.mouse('mouseMoved', x, y(0.225), held);
  await app.mouse('mouseReleased', x, y(0.225), released);
  await app.mouse('mouseMoved', x, y(0.9));
  await gainIs(0.45); check('moving after release changes nothing', (await app.text('value')) === '45 %');
  await pause();
  await wheelUp(x, y(0.5));
  await gainIs(0.5); check('wheel up over the panel adds 5 %', (await app.text('value')) === '50 %');
  await app.mouse('mouseMoved', 900, 500); await pause();
  await wheelUp(900, 500);
  check('wheel beside the panel changes nothing', (await app.text('value')) === '50 %');
  const cursor = v => app.js(`document.dispatchEvent(new CustomEvent('cursorStateChange', { detail: { visibility: ${v} } }))`);
  await cursor(false); await pause(); await cursor(true);
  await app.mouse('mouseMoved', x, y(0.5)); await wheelUp(x, y(0.5));
  check('scroll that wakes the pointer again changes nothing', (await app.text('value')) === '50 %');
  const p = await app.box('power'), px = p.left + p.width / 2, py = p.top + p.height / 2;
  for (const want of [false, true]) {
    await app.mouse('mousePressed', px, py, held); await app.mouse('mouseReleased', px, py, released);
    await until('led ' + want, async () => (await state()).led === want);
    check('click on the value switches LEDs ' + (want ? 'on' : 'off'), (await app.text('value')) === (want ? '50 %' : 'Aus'));
  }

  await app.key(13);
  s = await until('led off', async () => { const x = await state(); return !x.led && x; });
  check('OK switches the LEDs off with the main switch', (await app.text('value')) === 'Aus' && s.all === false);
  await app.key(13);
  s = await until('led on', async () => { const x = await state(); return x.led && x; });
  check('OK switches the LEDs on, brightness kept', Math.abs(s.luminanceGain - 0.5) < 1e-6 && (await app.text('value')) === '50 %');
  s = await until('all components back', async () => { const x = await state(); return x.comps === before.comps && x; });
  check('switching on restores every component', true);
  await api({ command: 'componentstate', componentstate: { component: 'LEDDEVICE', state: false }, tan: 4 });
  await until('only the LED device off', async () => { const x = await state(); return !x.led && x.all; });
  const lone = await openApp();
  await until('shows off', async () => (await lone.text('value')) === 'Aus');
  await lone.key(13);
  s = await until('led on again', async () => { const x = await state(); return x.led && x; });
  check('OK also switches on an LED device that HyperHDR switched off', s.comps === before.comps);

  const idle = await until('idle close', () => app.js('window.__closed && window.__closed - window.__key'), 8000);
  check('closes by itself about 4 s after the last key', idle > 3900 && idle < 5000, Math.round(idle) + ' ms');
  const dbg = await openApp();
  await until('third open', async () => (await dbg.text('value')) === '50 %');
  const shownBar = () => dbg.js("getComputedStyle(document.getElementById('track')).display !== 'none'");
  const clickStatus = async () => { const f = await dbg.box('status'), a = [f.left + f.width / 2, f.top + f.height / 2]; await dbg.mouse('mousePressed', ...a, held); await dbg.mouse('mouseReleased', ...a, released); };
  await clickStatus();
  check('click on the status line opens the details', !(await shownBar()));
  await clickStatus();
  check('second click returns to the bar', await shownBar());
  await dbg.key(39);
  const opened = Date.now();
  const rows = await until('debug values', async () => {
    const v = await dbg.js("Array.from(document.querySelectorAll('#details div')).map(d => d.textContent).join(' | ')");
    return /PicCap60 fps/.test(v) && /BildformatDolby Vision/.test(v) && /mA/.test(v) && /RAM \(TV\)\d/.test(v) && v;
  });
  check('right opens the details with live values', true, rows);
  check('details keep the keys until they are pinned', (await dbg.js('PalmSystem.calls.length')) === 0, await dbg.text('more'));
  await dbg.key(38); await gainIs(0.55); await dbg.key(40); await gainIs(0.5);
  check('brightness keys work in the details', (await dbg.text('value')) === '50 %');
  await dbg.key(39);
  const input = () => dbg.js("PalmSystem.calls.filter(c => /needFocus/.test(c)).pop() + ' ' + PalmSystem.calls.filter(c => !/needFocus/.test(c)).pop()");
  const panelRect = await dbg.js("(function (p) { return [p.offsetLeft, p.offsetTop, p.offsetWidth, p.offsetHeight].join(); })(document.getElementById('panel'))");
  check('right again pins the details and passes input on except on the panel', (await input()) === 'needFocus=false ' + panelRect, await input());
  const bare = await dbg.js(`(function () {
    var bridge = PalmServiceBridge, host = localStorage.getItem('wledHost'), e = document.createElement('div');
    PalmServiceBridge = function () { this.call = function () { this.onservicecallback('{"returnValue":false,"errorCode":-1}'); }; };
    localStorage.removeItem('wledHost');
    var d = createDetails(e, { requestResources: function () { return Promise.resolve(); } }); d.start(); d.stop();
    PalmServiceBridge = bridge; if (host) localStorage.setItem('wledHost', host);
    return Array.from(e.children).filter(function (r) { return r.style.display !== 'none'; }).map(function (r) { return r.firstChild.textContent; }).join();
  })()`);
  check('rows of missing software are hidden', bare === 'HyperHDR,Ausgabe,Bildformat,HDR-Umrechnung,RAM (TV)', bare);
  const old = await dbg.js(`(function () {
    var h = Object.create(HyperHDR.prototype); h.call = function () { return Promise.resolve({ adjustment: [{ brightness: 100 }], components: [] }); };
    return h.readState().then(function () { return 'accepted'; }, function (e) { return 'unsupported ' + e.unsupported; });
  })()`);
  check('HyperHDR without luminanceGain is reported as unsupported', old === 'unsupported true', old);
  await until('preview frames', () => dbg.js('window.__draws >= 5'));
  const drawn = await dbg.js(`(function () {
    var c = document.getElementById('preview'), g = c.getContext('2d');
    var a = function (x, y) { return g.getImageData(Math.round(x * (c.width - 1)), Math.round(y * (c.height - 1)), 1, 1).data[3]; };
    return [a(0, .5), a(1, .5), a(.5, 0), a(.5, 1), a(.5, .5)].join(',');
  })()`);
  check('preview draws all four edges and leaves the middle empty', drawn === '255,255,255,255,0', drawn);
  const math = await dbg.js(`(function () {
    var c = document.createElement('canvas'); c.width = c.height = 10;
    var p = createPreview(c, {}), led = { hmin: 0, hmax: 1, vmin: 0, vmax: 1 }, out = [];
    [[[200, 100, 0], .5, 1], [[200, 150, 150], 1, 2], [[200, 100, 50], 2, 1], [[0, 0, 0], 2, 2]].forEach(function (t) {
      p.load({ leds: [led], adjustment: { luminanceGain: t[1], saturationGain: t[2] } }); p.colors(t[0]);
      out.push(Array.from(c.getContext('2d').getImageData(5, 5, 1, 1).data).slice(0, 3).join('/'));
    });
    return out.join(' ');
  })()`);
  check('preview applies brightness and saturation', math === '100/50/0 200/100/100 255/128/64 0/0/0', math);
  await until('5.5 s in debug view', () => Date.now() - opened > 5500, 7000);
  check('pinned details stay open', !(await dbg.js('window.__closed')));
  await dbg.key(37);
  check('left returns to the bar', await shownBar());
  const full = await dbg.js("'needFocus=true 0,0,' + innerWidth + ',' + innerHeight");
  check('bar view takes all input again', (await input()) === full, full);
  await dbg.key(39, 2);
  await dbg.js("document.dispatchEvent(new CustomEvent('webOSRelaunch'))");
  check('relaunch releases pinned details and returns to the bar', (await shownBar()) && (await input()) === full);
  const clickOn = async id => { const f = await dbg.box(id), a = [f.left + f.width / 2, f.top + f.height / 2]; await dbg.mouse('mousePressed', ...a, held); await dbg.mouse('mouseReleased', ...a, released); };
  await clickOn('right'); await clickOn('left');
  check('click on the left label leads from the details to the bar', (await shownBar()) && (await input()) === full);
  await clickOn('right'); await clickOn('right');
  check('clicks on the right label open and pin the details', !(await shownBar()) && /^needFocus=false /.test(await input()), await dbg.text('more'));
  await clickOn('status');
  check('click on pinned details returns to the bar', (await shownBar()) && (await input()) === full);
  await pause();
  const draws = await dbg.js('window.__draws');
  await pause();
  check('preview stream stops with the debug view', (await dbg.js('window.__draws')) === draws);
  await until('idle close after debug view', () => dbg.js('window.__closed'), 6000);
  check('bar view closes by itself again', true);

  const lat = await openApp();
  await until('latency page open', async () => (await lat.text('value')) === '50 %');
  await lat.key(39);
  await until('latency row', async () => (await lat.text('d-latency')) === 'messen ›' && (await lat.js("document.getElementById('d-latency').parentNode.style.display")) === '');
  await lat.js("document.getElementById('d-latency').parentNode.click()");
  await until('strip visible', async () => (await lat.js("getComputedStyle(document.getElementById('flash')).display")) === 'block');
  const strip = await lat.box('flash');
  check('latency strip sits at the right edge', strip.left > 1700 && strip.left + strip.width === 1920, JSON.stringify(strip));
  await until('measurement ends', async () => !/misst/.test(await lat.text('d-latency')), 15000);
  check('measurement ends and hides the strip', (await lat.js("getComputedStyle(document.getElementById('flash')).display")) === 'none', await lat.text('d-latency'));
  await lat.js("document.getElementById('d-latency').parentNode.click()");
  await until('second strip', async () => (await lat.js("getComputedStyle(document.getElementById('flash')).display")) === 'block');
  await lat.key(37);
  check('leaving the details stops a measurement', (await lat.js("getComputedStyle(document.getElementById('flash')).display")) === 'none' && (await lat.text('d-latency')) === 'messen ›');

  const back = await openApp();
  await until('second open', async () => (await back.text('value')) === '50 %');
  await back.key(461);
  const t = await until('back close', () => back.js('window.__closed && window.__closed - window.__key'));
  check('Back closes the panel', t < 1000, Math.round(t) + ' ms');
  check('unreachable panel also closed by itself', !!(await dead.js('window.__closed')));
} catch (e) { if (e !== PICTURES_DONE) { failed++; console.log('FAIL', e.message); } } finally {
  if (!process.env.SHOTS) {
    await api({ command: 'adjustment', adjustment: { luminanceGain: before.luminanceGain }, tan: 2 });
    const was = JSON.parse(before.comps);
    await api({ command: 'componentstate', componentstate: { component: 'ALL', state: was.ALL }, tan: 3 });
    await api({ command: 'componentstate', componentstate: { component: 'LEDDEVICE', state: was.LEDDEVICE }, tan: 5 });
    const after = await until('restore', async () => { const s = await state(); return JSON.stringify(s) === JSON.stringify(before) && s; }).catch(e => { failed++; console.log('FAIL', e.message); });
    if (after) console.log('restored', after.luminanceGain, 'led', after.led);
  }
  forward?.drop?.(); cdp.close(); chrome.kill(); await exited; rmSync(profile, { recursive: true, force: true });
}
console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
