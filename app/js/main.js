(function () {
  'use strict';

  var IDLE_MS = 4000;
  var KEY = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, OK: 13, BACK: 461, ESC: 27 };
  var $ = function (id) { return document.getElementById(id); };

  var hdr = new HyperHDR('ws://127.0.0.1:8090/');
  var items = createItems(hdr, fail);
  var status = createStatus(function (text, kind) {
    $('status').textContent = text;
    $('status').className = kind;
  });
  var details = createDetails($('details'), hdr);
  var preview = createPreview($('preview'), hdr);
  var latency = createLatency($('flash'), function (state, total, capture) {
    details.latency(state, total, capture);
    // The other requests to WLED pause meanwhile, they could disturb the measurement.
    if (state === 'measuring') details.stop();
    else if (debug && !closing) {
      details.start();
      preview.start();
    }
  });
  var current = indexOfItem(startItem());
  var debug = false; // details instead of the bar, stays open until closed
  var pinned = false; // details stay, but the remote controls the TV
  var ready = false;
  var closing = false;
  var idleTimer = null;

  function indexOfItem(id) { return items.map(function (item) { return item.id; }).indexOf(id); }

  function render() {
    var view = items[current].view();
    $('title').textContent = items[current].title;
    $('fill').style.background = view.fill || '';
    $('fill').style.clipPath = 'inset(' + (100 - view.level * 100) + '% 0 0 0 round 7px)';
    $('value').textContent = view.text;
    $('hint').textContent = view.hint || '';
    $('panel').classList.toggle('dimmed', !!view.dimmed);
  }

  function fail(error) {
    ready = false;
    console.error('HyperHDR: ' + error.message);
    $('value').textContent = '–';
    $('hint').textContent = t(error.unsupported ? 'unsupported' : 'unreachable');
    $('status').textContent = '';
    $('status').className = '';
    $('panel').classList.add('dimmed');
  }

  // While the details are pinned, remote keys go to the app below, and only the panel itself reacts to the pointer.
  var system = window.PalmSystem || window.webOSSystem || {};
  var passing = false;
  var region = '';

  function updateRegion() {
    if (!system.setInputRegion) return;
    var panel = $('panel');
    var area = passing
      ? { x: panel.offsetLeft, y: panel.offsetTop, width: panel.offsetWidth, height: panel.offsetHeight }
      : { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
    if (JSON.stringify(area) === region) return;
    region = JSON.stringify(area);
    system.setInputRegion([area]);
  }

  function passInput(on) {
    if (on === passing || !system.setWindowProperty) return;
    passing = on;
    system.setWindowProperty('needFocus', on ? 'false' : 'true');
    updateRegion();
  }

  // The panel changes its height when rows without a value are hidden.
  if (window.ResizeObserver) new ResizeObserver(function () { if (passing) updateRegion(); }).observe($('panel'));

  function setDebug(on, pin) {
    if (closing) return;
    debug = on;
    pinned = on && !!pin;
    if (ready) render();
    $('panel').classList.toggle('debug', on);
    $('left').textContent = on && !pinned ? t('toBar') : '';
    $('right').textContent = t(pinned ? 'pinned' : on ? 'pin' : 'toDetails');
    passInput(pinned);
    if (on) {
      details.start();
      preview.start();
    } else {
      latency.stop();
      details.stop();
      preview.stop();
    }
    restartIdle();
  }

  function restartIdle() {
    clearTimeout(idleTimer);
    if (debug) return;
    idleTimer = setTimeout(close, IDLE_MS);
  }

  function close() {
    if (closing) return;
    closing = true;
    latency.stop();
    details.stop();
    clearTimeout(idleTimer);
    $('panel').classList.remove('visible');
    setTimeout(function () { window.close(); }, 200);
  }

  document.addEventListener('keydown', function (event) {
    if (event.keyCode === KEY.BACK || event.keyCode === KEY.ESC) { event.preventDefault(); close(); return; }
    if (closing) return;
    restartIdle();
    // Left/right walk through the menu items, after the last one come the details and pinning them.
    if (event.keyCode === KEY.RIGHT && debug) { setDebug(true, true); return; }
    if (event.keyCode === KEY.RIGHT && current === items.length - 1) { setDebug(true); return; }
    if (event.keyCode === KEY.LEFT && debug) { setDebug(false); return; }
    if (!ready) return;
    var item = items[current];
    if (event.keyCode === KEY.UP && item.up) item.up();
    else if (event.keyCode === KEY.DOWN && item.down) item.down();
    else if (event.keyCode === KEY.OK && item.ok && !event.repeat) item.ok();
    else if (event.keyCode === KEY.LEFT && current > 0) current--;
    else if (event.keyCode === KEY.RIGHT) current++;
    else return;
    event.preventDefault();
    if (ready) render();
  });

  // Magic Remote pointer. While it is visible, OK arrives as a mouse click instead of a key.
  var dragging = false;

  // Scrolling also wakes a hidden pointer. That scroll must not change anything, so a scroll counts only
  // if it starts over the panel while the pointer has already been visible for a moment.
  var WHEEL_PAUSE = 400;
  var pointerVisible = false;
  var pointerShownAt = 0;
  var overPanel = false;
  var lastWheel = 0;
  var wheelCounts = false;

  function pointerShown() {
    if (!pointerVisible) pointerShownAt = Date.now();
    pointerVisible = true;
  }

  // webOS event, fired when the pointer appears or disappears.
  document.addEventListener('cursorStateChange', function (event) {
    if (event.detail && event.detail.visibility) { pointerShown(); return; }
    pointerVisible = false;
    overPanel = false;
  });

  function usePointer(handler, argument) {
    if (closing) return;
    restartIdle();
    if (!ready || !items[current][handler]) return;
    items[current][handler](argument);
    if (ready) render();
  }

  function setFromPointer(event) {
    var box = $('track').getBoundingClientRect();
    usePointer('set', Math.max(0, Math.min(1, (box.bottom - event.clientY) / box.height)));
  }

  $('track').addEventListener('mousedown', function (event) {
    event.preventDefault();
    dragging = true;
    setFromPointer(event);
  });
  document.addEventListener('mousemove', function (event) {
    if (dragging && event.buttons === 0) dragging = false; // released outside the window
    pointerShown();
    overPanel = $('panel').contains(event.target);
    if (dragging) setFromPointer(event);
    else if (!closing && overPanel) restartIdle();
  });
  document.addEventListener('mouseup', function () { dragging = false; });
  document.addEventListener('wheel', function (event) {
    var now = Date.now();
    if (now - lastWheel > WHEEL_PAUSE) {
      wheelCounts = pointerVisible && overPanel && now - pointerShownAt > WHEEL_PAUSE;
    }
    lastWheel = now;
    if (wheelCounts && event.deltaY) usePointer(event.deltaY < 0 ? 'up' : 'down');
    else if (!closing) restartIdle();
  });
  $('power').addEventListener('click', function () { usePointer('ok'); });

  function measureLatency() {
    if (!ready || !debug || latency.running() || !details.wledHost()) return;
    preview.start(true);
    latency.start(details.wledHost(), preview.leds());
  }
  details.latencyRow.addEventListener('click', measureLatency);

  $('footer').addEventListener('click', function (event) {
    if (debug && !pinned && event.target === $('right')) setDebug(true, true);
    else setDebug(!debug);
  });

  hdr.onEvent = function (command, data) {
    if (command === 'priorities-update') status.priorities(data.priorities);
    else if (command === 'ledcolors-ledstream-update') {
      latency.colors(data.leds);
      preview.colors(data.leds);
    }
    else if (command === 'adjustment-update') preview.adjustment(data[0]);
    else if (command === 'videomodehdr-update') details.hdr(!!data.videomodehdr);
    else if (command === 'performance-update') {
      status.performance(data);
      details.performance(data);
    }
  };

  // Open the details directly: launch with {"params": {"view": "details"}}, "pinned" or "latency" (measures it).
  var view = '';
  try { view = JSON.parse(system.launchParams).view; } catch (e) { view = ''; }
  setDebug(view === 'details' || view === 'pinned' || view === 'latency', view === 'pinned');

  // Launched again while open, e.g. with its key on the remote: back to the bar, which takes the keys again.
  document.addEventListener('webOSRelaunch', function () { setDebug(false); });

  hdr.connect().then(function () { return hdr.readState(); }).then(function (state) {
    items.forEach(function (item) { if (item.load) item.load(state); });
    current = indexOfItem(startItem(state));
    ready = true;
    render();
    status.priorities(state.priorities);
    details.load(state);
    preview.load(state);
    if (debug) {
      details.start();
      preview.start();
    }
    if (view === 'latency') measureLatency();
    return hdr.subscribePerformance();
  }).catch(fail);
  runSetup();
  requestAnimationFrame(function () { $('panel').classList.add('visible'); });
})();
