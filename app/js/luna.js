// Calls a webOS service. done(reply) gets the parsed reply; outside of webOS nothing happens.
(function () {
  'use strict';

  var bridges = {}; // keep the references, otherwise a reply may be lost

  window.luna = function (uri, params, done) {
    if (!window.PalmServiceBridge) return;
    var bridge = bridges[uri] = new PalmServiceBridge();
    bridge.onservicecallback = function (reply) { done(JSON.parse(reply)); };
    bridge.call('luna://' + uri, JSON.stringify(params));
  };
})();
