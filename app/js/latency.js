// Measures how long a change on the screen takes to reach the LEDs.
// A strip at the edge of the screen switches between dark and bright. WLED's live view and HyperHDR's color stream
// show when the change arrives there; the time until half of the change has happened counts.
// Not included: the output from WLED to the LEDs and the delay of the TV picture itself. Menus and video are captured
// in different ways, so for video the result can differ a little.
(function () {
  'use strict';

  var SWITCHES = 13;
  var HOLD_MS = 600;
  var SETTLED_MS = 150; // the end of each phase shows the final level
  var MIN_CHANGE = 20;  // of 255

  function mean(list) { return list.reduce(function (a, b) { return a + b; }, 0) / list.length; }

  // samples: [{t, values}], switches: [{t, on}], end: time of the last phase. Returns {median, low, high, mean} or null.
  window.analyseLatency = function (samples, switches, end) {
    function settled(k) {
      var until = k + 1 < switches.length ? switches[k + 1].t : end;
      return samples.filter(function (s) { return s.t > until - SETTLED_MS && s.t <= until; });
    }
    if (!samples.length) return null;
    var count = samples[0].values.length;
    var sums = { true: new Array(count).fill(0), false: new Array(count).fill(0) };
    var numbers = { true: 0, false: 0 };
    switches.forEach(function (change, k) {
      settled(k).forEach(function (s) {
        numbers[change.on]++;
        for (var i = 0; i < count; i++) sums[change.on][i] += s.values[i];
      });
    });
    if (!numbers.true || !numbers.false) return null;
    // Use the LEDs that follow the strip, so the order of the LEDs does not matter.
    var change = sums.true.map(function (sum, i) { return sum / numbers.true - sums.false[i] / numbers.false; });
    var highest = Math.max.apply(null, change);
    if (highest < MIN_CHANGE) return null;
    var used = [];
    change.forEach(function (c, i) { if (c > highest / 2) used.push(i); });
    var levels = samples.map(function (s) { return { t: s.t, v: mean(used.map(function (i) { return s.values[i]; })) }; });
    function level(k) {
      var part = settled(k).map(function (s) { return levels[samples.indexOf(s)].v; });
      return part.length ? mean(part) : null;
    }
    var times = [];
    for (var k = 1; k < switches.length; k++) {
      var from = level(k - 1);
      var to = level(k);
      if (from === null || to === null || Math.abs(to - from) < MIN_CHANGE) continue;
      var half = (from + to) / 2;
      var until = k + 1 < switches.length ? switches[k + 1].t : end;
      for (var i = 1; i < levels.length; i++) {
        var a = levels[i - 1];
        var b = levels[i];
        if (b.t <= switches[k].t) continue;
        if (b.t > until) break;
        if ((a.v - half) * (to - from) < 0 && (b.v - half) * (to - from) >= 0) {
          times.push(a.t + (b.t - a.t) * (half - a.v) / (b.v - a.v) - switches[k].t);
          break;
        }
      }
    }
    if (times.length < (switches.length - 1) / 2) return null;
    times.sort(function (x, y) { return x - y; });
    var at = function (share) { return times[Math.round(share * (times.length - 1))]; };
    return { median: at(0.5), low: at(0.25), high: at(0.75), mean: mean(times) };
  };

  // show(state, total, capture): state is 'measuring', 'done' or 'idle'
  window.createLatency = function (strip, show) {
    var run = null;

    function place(leds) {
      var side = leds.filter(function (l) { return l.hmax > 0.99 && l.vmin > 0.25 && l.vmax < 0.75; });
      if (!side.length) return false;
      var left = Math.min.apply(null, side.map(function (l) { return l.hmin; }));
      var top = Math.min.apply(null, side.map(function (l) { return l.vmin; }));
      var bottom = Math.max.apply(null, side.map(function (l) { return l.vmax; }));
      strip.style.left = (left - 0.01) * 100 + '%';
      strip.style.top = (top - 0.02) * 100 + '%';
      strip.style.height = (bottom - top + 0.04) * 100 + '%';
      return true;
    }

    function stop() {
      if (!run) return;
      clearTimeout(run.timer);
      if (run.ws.readyState === 1) run.ws.send('{"lv":false}');
      run.ws.close();
      run = null;
      strip.style.display = 'none';
    }

    function next(current) {
      if (run !== current) return;
      var now = performance.now();
      if (current.switches.length === SWITCHES) {
        var total = analyseLatency(current.wled, current.switches, now);
        var capture = analyseLatency(current.hyperhdr, current.switches, now);
        stop();
        show('done', total, capture);
        return;
      }
      var on = current.switches.length % 2 === 1;
      requestAnimationFrame(function () {
        if (run !== current) return;
        // Not black, so that HyperHDR does not take the strip for a black bar.
        strip.style.background = on ? '#fff' : '#282828';
        strip.style.display = 'block';
        // The next frame starts when this one has been handed over for display.
        requestAnimationFrame(function (time) {
          current.switches.push({ t: time, on: on });
          current.timer = setTimeout(function () { next(current); }, HOLD_MS + Math.random() * 50);
        });
      });
    }

    return {
      start: function (host, leds) {
        if (run) return;
        if (!place(leds)) { show('done', null, null); return; }
        var current = run = { ws: new WebSocket('ws://' + host + '/ws'), switches: [], wled: [], hyperhdr: [], timer: null };
        show('measuring');
        current.timer = setTimeout(function () { stop(); show('done', null, null); }, 4000); // WLED does not answer
        current.ws.binaryType = 'arraybuffer';
        current.ws.onopen = function () { current.ws.send('{"lv":true}'); };
        current.ws.onmessage = function (event) {
          if (typeof event.data === 'string') return;
          var bytes = new Uint8Array(event.data);
          if (bytes[0] !== 76) return; // 'L', then a version byte and the colors
          current.wled.push({ t: performance.now(), values: Array.prototype.slice.call(bytes, 2) });
          if (current.wled.length === 1) { clearTimeout(current.timer); next(current); }
        };
      },
      colors: function (list) { if (run) run.hyperhdr.push({ t: performance.now(), values: list }); },
      stop: function () { if (run) { stop(); show('idle'); } },
      running: function () { return !!run; }
    };
  };
})();
