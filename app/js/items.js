// Menu items, left/right switches between them. START_ITEM is shown first, the details come after the last one.
// To add one, append an object to the returned array. Every handler except view() is optional:
//   load(state)            take values from the state read when the panel opens
//   view()                 {level: 0..1, text, hint, dimmed, fill}; fill is the CSS background of the whole bar,
//                          revealed up to the current level (default white)
//   up() / down() / ok()   key handlers, also used for the scroll wheel and a click on the value
//   set(level)             pointer on the bar, level 0..1
(function () {
  'use strict';

  var STEP = 5;
  var MAXIMUM_STEP = 10;
  var HIGHEST = 200;

  window.START_ITEM = 'brightness';

  // White up to 100 %, yellow up to 130 %, red above.
  function zones(top) {
    var yellow = Math.min(100, 10000 / top) + '%';
    var red = Math.min(100, 13000 / top) + '%';
    return 'linear-gradient(to top, #fff ' + yellow + ', #ffd02e ' + yellow + ' ' + red + ', #ff4a3d ' + red + ')';
  }

  window.createItems = function (hdr, onError) {
    var percent = 100;
    var power = true;
    // More than 100 % draws more current, so it has to be allowed on purpose.
    var maximum = Math.max(100, Math.min(HIGHEST, Number(localStorage.getItem('maximum')) || 100));

    function setPercent(next) {
      next = Math.max(0, Math.min(maximum, next));
      if (next === percent) return;
      percent = next;
      hdr.setGain(percent / 100).catch(onError);
    }

    function setMaximum(next) {
      maximum = Math.max(100, Math.min(HIGHEST, next));
      localStorage.setItem('maximum', maximum);
      if (percent > maximum) setPercent(maximum);
    }

    return [{
      id: 'maximum',
      title: t('maximum'),
      view: function () {
        return { level: maximum / HIGHEST, text: maximum + ' %', hint: t('maximumHint'), fill: zones(HIGHEST) };
      },
      up: function () { setMaximum(maximum + MAXIMUM_STEP); },
      down: function () { setMaximum(maximum - MAXIMUM_STEP); },
      set: function (level) { setMaximum(Math.round(level * HIGHEST / MAXIMUM_STEP) * MAXIMUM_STEP); }
    }, {
      id: 'brightness',
      title: 'LED Remote',
      load: function (state) {
        percent = Math.round(state.gain * 100); // may be above the maximum when set in the web UI
        power = state.power;
      },
      view: function () {
        return {
          level: Math.min(1, percent / maximum),
          text: power ? percent + ' %' : t('off'),
          hint: power ? t('okOff') : t('okOn'),
          dimmed: !power,
          fill: zones(maximum)
        };
      },
      up: function () { if (percent < maximum) setPercent(Math.floor(percent / STEP) * STEP + STEP); },
      down: function () { setPercent(Math.ceil(percent / STEP) * STEP - STEP); },
      set: function (level) { setPercent(Math.round(level * maximum / STEP) * STEP); },
      ok: function () {
        power = !power;
        hdr.setPower(power).catch(onError);
      }
    }];
  };
})();
