// Details view: follows the picture from capture to LEDs. Values marked with Ø are averages of the last minute.
// Sources: HyperHDR events, PicCap's Luna service, WLED's JSON API (read only).
(function () {
  'use strict';

  var POLL_MS = 2000;
  // PerformanceReportType. CPU (4) is left out: the TV switches cores on and off, which breaks HyperHDR's numbers.
  var TYPE = { INSTANCE: 2, LED: 3, RAM: 5 };
  var ROWS = [
    ['piccap', 'PicCap'], ['hyperhdr', 'HyperHDR'], ['output', t('output')], ['wled', 'WLED'],
    ['current', t('current')], ['range', t('range')], ['hdr', t('hdr')], ['ram', t('ram')],
    ['latency', t('latency')], ['capture', t('capture')]
  ];

  window.createDetails = function (element, hdr) {
    var cells = {};
    var timer = null;
    var wledHost = localStorage.getItem('wledHost');
    var range = null;
    var hdrOn = false;

    ROWS.forEach(function (row) {
      var line = document.createElement('div');
      var label = document.createElement('span');
      label.textContent = row[1];
      cells[row[0]] = document.createElement('b');
      cells[row[0]].id = 'd-' + row[0];
      line.appendChild(label);
      line.appendChild(cells[row[0]]);
      element.appendChild(line);
      set(row[0], '–');
    });
    set('latency', t('measure'));
    show('capture', false);

    function set(name, text, kind) {
      cells[name].textContent = text;
      cells[name].className = kind || '';
    }

    function show(name, visible) { cells[name].parentNode.style.display = visible ? '' : 'none'; }

    function pollPicCap() {
      luna('org.webosbrew.piccap.service/status', {}, function (s) {
        show('piccap', s.returnValue); // not installed: another source may be in use
        if (!s.isRunning) set('piccap', t('stopped'), 'bad');
        else if (!s.connected) set('piccap', t('notConnected'), 'bad');
        else set('piccap', Math.round(s.framerate) + ' fps');
      });
    }

    // The settings service knows this too, but denies access to apps.
    function pollRange() {
      luna('com.webos.service.videooutput/getStatus', {}, function (s) {
        var main = (s.video || []).filter(function (v) { return v.sink === 'MAIN' && v.connected; })[0];
        var type = main && main.videoInfo && main.videoInfo.hdrType;
        if (!main) range = null;
        else if (!type || /^(none|sdr|unknown)$/i.test(type)) range = 'SDR';
        else range = type === 'DolbyVision' ? 'Dolby Vision' : type;
        showHdr();
      });
    }

    // Yellow when the TV shows HDR but HyperHDR does not convert it.
    function showHdr() {
      set('range', range || '–');
      set('hdr', t(hdrOn ? 'switchedOn' : 'switchedOff'), range && range !== 'SDR' && !hdrOn ? 'warn' : '');
    }

    function pollWled() {
      show('wled', wledHost);
      show('current', wledHost);
      show('latency', wledHost);
      if (!wledHost) return; // other LED controllers have no values to show
      var abort = new AbortController();
      var timeout = setTimeout(function () { abort.abort(); }, POLL_MS - 200);
      fetch('http://' + wledHost + '/json/info', { signal: abort.signal }).then(function (r) { return r.json(); }).then(function (info) {
        var limit = info.leds.maxpwr;
        // WLED leaves live mode when nothing changes for a while, so this is not an error.
        set('wled', info.live ? info.leds.fps + ' fps' : t('waiting'));
        set('current', info.leds.pwr + (limit ? ' / ' + limit : '') + ' mA', limit && info.leds.pwr >= limit * 0.95 ? 'warn' : '');
      }).catch(function () {
        set('wled', t('notReachable'), 'bad');
        set('current', '–');
      }).then(function () { clearTimeout(timeout); });
    }

    function poll() {
      pollPicCap();
      pollRange();
      pollWled();
      hdr.requestResources().catch(function () {}); // a lost connection is already shown by the panel
    }

    function milliseconds(result) { return result ? Math.round(result.median) + ' ms (' + Math.round(result.low) + '–' + Math.round(result.high) + ')' : t('notDetected'); }

    return {
      wledHost: function () { return wledHost; },
      latencyRow: cells.latency.parentNode,
      latency: function (state, total, capture) {
        set('latency', state === 'measuring' ? t('measuring') : state === 'idle' ? t('measure') : milliseconds(total), state === 'done' && !total ? 'warn' : '');
        show('capture', state === 'done' && capture);
        // HyperHDR reports every 50 ms, exactly three pictures at 60 Hz. Only three results are possible then, and
        // the median is always one of them; the average comes closer.
        if (capture) set('capture', '≈ ' + Math.round(capture.mean) + ' ms');
      },
      load: function (state) {
        var wled = state.sessions.filter(function (s) { return /^wled/i.test(s.host); })[0];
        if (wled) {
          wledHost = wled.address;
          localStorage.setItem('wledHost', wledHost);
        }
        this.hdr(state.hdr);
      },
      hdr: function (on) { hdrOn = on; showHdr(); },
      performance: function (data) {
        (data.broadcast || [data]).forEach(function (r) {
          if (r.type === TYPE.RAM) {
            set('ram', Math.round(JSON.parse(r.name).aspect) + ' %');
          } else if (r.id === 0 && (r.type === TYPE.INSTANCE || r.type === TYPE.LED)) {
            set(r.type === TYPE.INSTANCE ? 'hyperhdr' : 'output', !r.remove && r.token > 0 ? 'Ø ' + Math.round(r.param1) + ' fps' : '–');
          }
        });
      },
      start: function () { clearInterval(timer); poll(); timer = setInterval(poll, POLL_MS); },
      stop: function () { clearInterval(timer); }
    };
  };
})();
