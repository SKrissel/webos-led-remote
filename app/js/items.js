// Menu items, left/right switches between them. startItem() names the one shown first, the details come after
// the last one.
// To add one, append an object to the returned array. Every handler except view() is optional:
//   load(state)            take values from the state read when the panel opens
//   view()                 {level: 0..1, text, hint, dimmed, fill}; fill is the CSS background of the whole bar,
//                          revealed up to the current level (default white)
//   up() / down() / ok()   key handlers, also used for the scroll wheel and a click on the value
//   set(level)             pointer on the bar, level 0..1
(function () {
  'use strict';

  var STEP = 5;

  // More than 100 % draws more current, so it has its own bar that has to be opened on purpose.
  window.startItem = function (state) { return state && state.gain > 1 ? 'extended' : 'brightness'; };

  // White up to 100 %, yellow up to 130 %, red above.
  function zones(top) {
    var yellow = Math.min(100, 10000 / top) + '%';
    var red = Math.min(100, 13000 / top) + '%';
    return 'linear-gradient(to top, #fff ' + yellow + ', #ffd02e ' + yellow + ' ' + red + ', #ff4a3d ' + red + ')';
  }

  window.createItems = function (hdr, onError) {
    var percent = 100;
    var power = true;

    function bar(id, title, top, hint) {
      function setPercent(next) {
        next = Math.max(0, Math.min(top, next));
        if (next === percent) return;
        percent = next;
        hdr.setGain(percent / 100).catch(onError);
      }

      return {
        id: id,
        title: title,
        load: function (state) {
          percent = Math.round(state.gain * 100); // the web UI allows more than any bar here
          power = state.power;
        },
        view: function () {
          return {
            level: Math.min(1, percent / top),
            text: power ? percent + ' %' : t('off'),
            hint: power ? hint : t('okOn'),
            dimmed: !power,
            fill: zones(top)
          };
        },
        up: function () { if (percent < top) setPercent(Math.floor(percent / STEP) * STEP + STEP); },
        down: function () { setPercent(Math.ceil(percent / STEP) * STEP - STEP); },
        set: function (level) { setPercent(Math.round(level * top / STEP) * STEP); },
        ok: function () {
          power = !power;
          hdr.setPower(power).catch(onError);
        }
      };
    }

    return [
      bar('extended', t('extended'), 200, t('extendedHint')),
      bar('brightness', 'LED Remote', 100, t('okOff'))
    ];
  };
})();
