// Remembers the last used brightness and restores it whenever HyperHDR starts.
//
// HyperHDR keeps values set through "adjustment" only until it restarts. This stays connected to its local
// JSON port, stores every change of luminanceGain and sends the stored value after reconnecting.
// Plain ES5 without dependencies, because older TVs come with an old Node.js.
'use strict';

var fs = require('fs');
var net = require('net');
var path = require('path');

var env = process.env; // only the test changes these
var PORT = Number(env.LEDREMOTE_PORT) || 19444;
var STATE = env.LEDREMOTE_STATE || '/home/root/.config/ledremote/brightness';
var SETTLE_MS = Number(env.LEDREMOTE_SETTLE) || 2000; // store only after this much quiet time
var POLL_MS = Number(env.LEDREMOTE_POLL) || 60000;    // saving in the web UI sends no event without admin rights
var RETRY_MS = Number(env.LEDREMOTE_RETRY) || 2000;
var HIGHEST = 10; // limit of HyperHDR itself

var flush = function () {};

function load() {
  try {
    var gain = parseFloat(fs.readFileSync(STATE, 'utf8'));
    return gain >= 0 && gain <= HIGHEST ? gain : null;
  } catch (e) {
    return null;
  }
}

function makeFolder(folder) {
  if (fs.existsSync(folder)) return;
  makeFolder(path.dirname(folder));
  fs.mkdirSync(folder);
}

function store(gain) {
  try {
    makeFolder(path.dirname(STATE));
    fs.writeFileSync(STATE + '.tmp', gain + '\n');
    fs.renameSync(STATE + '.tmp', STATE);
  } catch (e) {
    console.error(e.message);
  }
}

function same(a, b) { return a !== null && b !== null && Math.abs(a - b) < 1e-4; }

function connect() {
  var saved = load();
  var pending = null;
  var restored = false;
  var buffer = '';
  var settle = null;
  var poll = null;
  var socket = net.connect(PORT, '127.0.0.1');

  function send(message) { socket.write(JSON.stringify(message) + '\n'); }

  flush = function () {
    clearTimeout(settle);
    if (pending === null) return;
    store(pending);
    saved = pending;
    pending = null;
  };

  function seen(gain) {
    if (!restored) {
      restored = true;
      if (saved !== null) {
        if (!same(gain, saved)) send({ command: 'adjustment', adjustment: { luminanceGain: saved }, tan: 3 });
        return;
      }
    }
    if (same(gain, saved)) {
      clearTimeout(settle);
      pending = null;
    } else if (!same(gain, pending)) {
      clearTimeout(settle);
      pending = gain;
      settle = setTimeout(flush, SETTLE_MS);
    }
  }

  function receive(line) {
    var message;
    try { message = JSON.parse(line); } catch (e) { return; }
    var values = null;
    if (message.command === 'serverinfo') values = message.info && message.info.adjustment;
    else if (message.command === 'adjustment-update') values = message.data;
    if (values && values[0] && typeof values[0].luminanceGain === 'number') seen(values[0].luminanceGain);
  }

  socket.setEncoding('utf8');
  socket.on('connect', function () {
    send({ command: 'serverinfo', subscribe: ['adjustment-update'], tan: 1 });
    poll = setInterval(function () { send({ command: 'serverinfo', tan: 2 }); }, POLL_MS);
  });
  socket.on('data', function (data) {
    buffer += data;
    var lines = buffer.split('\n');
    buffer = lines.pop();
    lines.forEach(receive);
  });
  socket.on('error', function () {}); // HyperHDR is not running; 'close' follows
  socket.on('close', function () {
    clearInterval(poll);
    flush();
    setTimeout(connect, RETRY_MS);
  });
}

process.on('SIGTERM', function () { flush(); process.exit(0); });
connect();
