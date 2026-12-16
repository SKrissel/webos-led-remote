// Status line: does HyperHDR receive pictures, and how many per second?
// HyperHDR is asked instead of PicCap, because PicCap keeps reporting a frame rate even when nothing arrives.
(function () {
  'use strict';

  // Everything that captures a picture; PicCap arrives as FLATBUFSERVER.
  var SOURCES = ['FLATBUFSERVER', 'PROTOSERVER', 'VIDEOGRABBER', 'SYSTEMGRABBER'];
  var INSTANCE_REPORT = 2; // PerformanceReportType::INSTANCE

  window.createStatus = function (show) {
    var active = false;
    var fps = null;

    function update() {
      if (!active) show(t('noPicture'), 'bad');
      else show(fps === null ? t('picture') : 'Ø ' + Math.round(fps) + ' fps', 'good');
    }

    return {
      priorities: function (list) {
        active = (list || []).some(function (p) { return SOURCES.indexOf(p.componentId) >= 0 && p.active && p.visible; });
        update();
      },
      // Average of the last full minute; missing during the first one to two minutes after the capture starts.
      performance: function (data) {
        (data.broadcast || [data]).forEach(function (report) {
          if (report.type !== INSTANCE_REPORT || report.id !== 0) return;
          fps = !report.remove && report.token > 0 ? report.param1 : null;
        });
        update();
      }
    };
  };
})();
