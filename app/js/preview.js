// LED preview for the debug view: every LED is drawn where HyperHDR samples it in the picture.
// HyperHDR streams the colors before brightness and saturation, so both are applied here the same way (HSV).
// Not included: smoothing, color temperature and WLED's current limit.
(function () {
  'use strict';

  var INTERVAL_MS = 100;
  var FAST_MS = 50; // the fastest HyperHDR offers

  function adjust(r, g, b, gain, saturation) {
    var max = Math.max(r, g, b);
    if (max === 0) return [0, 0, 0];
    var s = 1 - Math.min(r, g, b) / max;
    var value = Math.min(255, max * gain);
    var factor = s === 0 ? 0 : Math.min(1, s * saturation) / s;
    return [r, g, b].map(function (c) { return Math.round(value * (1 - (1 - c / max) * factor)); });
  }

  window.createPreview = function (canvas, hdr) {
    var context = canvas.getContext('2d');
    var leds = [];
    var gain = 1;
    var saturation = 1;
    var ignore = function () {}; // a lost connection is already shown by the panel

    return {
      load: function (state) {
        leds = state.leds;
        this.adjustment(state.adjustment);
      },
      adjustment: function (values) {
        gain = values.luminanceGain;
        saturation = values.saturationGain;
      },
      colors: function (list) {
        var w = canvas.width;
        var h = canvas.height;
        context.clearRect(0, 0, w, h);
        leds.forEach(function (led, i) {
          if (list.length < i * 3 + 3) return;
          var x = Math.floor(led.hmin * w);
          var y = Math.floor(led.vmin * h);
          context.fillStyle = 'rgb(' + adjust(list[i * 3], list[i * 3 + 1], list[i * 3 + 2], gain, saturation).join(',') + ')';
          context.fillRect(x, y, Math.ceil(led.hmax * w) - x, Math.ceil(led.vmax * h) - y);
        });
      },
      leds: function () { return leds; },
      start: function (fast) { hdr.call({ command: 'ledcolors', subcommand: 'ledstream-start', interval: fast ? FAST_MS : INTERVAL_MS }).catch(ignore); },
      stop: function () { hdr.call({ command: 'ledcolors', subcommand: 'ledstream-stop' }).catch(ignore); }
    };
  };
})();
