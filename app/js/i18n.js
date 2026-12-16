// Texts in the language of the TV: German, otherwise English.
(function () {
  'use strict';

  var TEXTS = {
    en: {
      off: 'Off', okOff: 'OK: Off', okOn: 'OK: On',
      extended: 'Up to 200 %', extendedHint: 'Above 100 %: check your power supply',
      unreachable: 'HyperHDR not reachable', unsupported: 'HyperHDR version not supported',
      noPicture: 'No picture', picture: 'Receiving picture',
      toDetails: 'Details ›', toBar: '‹ Bar', pin: 'Pin ›', pinned: 'Pinned (reopen app to release)',
      output: 'Output', current: 'Current', range: 'Picture format', hdr: 'HDR conversion', ram: 'RAM (TV)',
      latency: 'Latency', capture: '… to HyperHDR', measure: 'measure ›', measuring: 'measuring …', notDetected: 'not detected',
      stopped: 'stopped', notConnected: 'not connected', notReachable: 'not reachable', waiting: 'waiting',
      switchedOn: 'on', switchedOff: 'off'
    },
    de: {
      off: 'Aus', okOff: 'OK: Aus', okOn: 'OK: An',
      extended: 'Bis 200 %', extendedHint: 'Über 100 %: Netzteil prüfen',
      unreachable: 'HyperHDR nicht erreichbar', unsupported: 'HyperHDR-Version nicht unterstützt',
      noPicture: 'Kein Bild', picture: 'Bild kommt an',
      toDetails: 'Details ›', toBar: '‹ Regler', pin: 'Anheften ›', pinned: 'Angeheftet (App neu öffnen: lösen)',
      output: 'Ausgabe', current: 'Strom', range: 'Bildformat', hdr: 'HDR-Umrechnung', ram: 'RAM (TV)',
      latency: 'Latenz', capture: '… bis HyperHDR', measure: 'messen ›', measuring: 'misst …', notDetected: 'nicht erkannt',
      stopped: 'gestoppt', notConnected: 'nicht verbunden', notReachable: 'nicht erreichbar', waiting: 'wartet',
      switchedOn: 'an', switchedOff: 'aus'
    }
  };
  var texts = /^de/i.test(navigator.language) ? TEXTS.de : TEXTS.en;

  window.t = function (key) { return texts[key]; };
})();
