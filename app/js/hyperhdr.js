// Minimal HyperHDR JSON-RPC client over WebSocket (HyperHDR sends no CORS headers, so fetch() is not usable).
(function () {
  'use strict';

  function HyperHDR(url) {
    this.url = url;
    this.tan = 0;
    this.pending = {};
    this.ws = null;
    this.onEvent = null; // function (command, data), called for subscribed updates
  }

  HyperHDR.prototype.connect = function () {
    var self = this;
    return new Promise(function (resolve, reject) {
      var ws = new WebSocket(self.url);
      var timer = setTimeout(function () { ws.close(); reject(new Error('timeout')); }, 3000);
      self.ws = ws;
      ws.onopen = function () { clearTimeout(timer); resolve(); };
      ws.onerror = function () { clearTimeout(timer); reject(new Error('connection failed')); };
      ws.onclose = function () {
        Object.keys(self.pending).forEach(function (tan) { self.pending[tan].reject(new Error('closed')); });
        self.pending = {};
      };
      ws.onmessage = function (event) {
        if (typeof event.data !== 'string') return;
        var reply = JSON.parse(event.data);
        var waiting = self.pending[reply.tan];
        if (!waiting) {
          if (self.onEvent && (reply.data || reply.result)) self.onEvent(reply.command, reply.data || reply.result);
          return;
        }
        delete self.pending[reply.tan];
        clearTimeout(waiting.timer);
        if (reply.success === false) waiting.reject(new Error(reply.error || 'request failed'));
        else waiting.resolve(reply.info);
      };
    });
  };

  HyperHDR.prototype.call = function (message) {
    var self = this;
    return new Promise(function (resolve, reject) {
      if (!self.ws || self.ws.readyState !== 1) { reject(new Error('not connected')); return; }
      var tan = ++self.tan;
      message.tan = tan;
      self.pending[tan] = {
        resolve: resolve,
        reject: reject,
        timer: setTimeout(function () { delete self.pending[tan]; reject(new Error('timeout')); }, 3000)
      };
      self.ws.send(JSON.stringify(message));
    });
  };

  HyperHDR.prototype.readState = function () {
    return this.call({ command: 'serverinfo', subscribe: ['priorities-update', 'videomodehdr-update', 'adjustment-update'] }).then(function (info) {
      var adjustment = info.adjustment && info.adjustment[0];
      if (!adjustment || typeof adjustment.luminanceGain !== 'number') {
        var error = new Error('no luminanceGain, this HyperHDR version is not supported');
        error.unsupported = true;
        throw error;
      }
      var on = {};
      info.components.forEach(function (c) { on[c.name] = c.enabled; });
      return { gain: adjustment.luminanceGain, adjustment: adjustment, leds: info.leds || [], power: !!(on.ALL && on.LEDDEVICE), priorities: info.priorities, sessions: info.sessions || [], hdr: !!info.videomodehdr };
    });
  };

  // HyperHDR answers this one without any info, so it cannot be combined with readState().
  HyperHDR.prototype.subscribePerformance = function () {
    return this.call({ command: 'serverinfo', subscribe: ['performance-update'] });
  };

  // HyperHDR measures memory use only when asked; the result arrives as a performance-update.
  HyperHDR.prototype.requestResources = function () {
    return this.call({ command: 'performance-counters', subcommand: 'resources' });
  };

  // "Brightness/luminance" in the web UI. Takes effect immediately but HyperHDR does not store it.
  HyperHDR.prototype.setGain = function (gain) {
    return this.call({ command: 'adjustment', adjustment: { luminanceGain: gain } });
  };

  // Off uses the main switch (ALL). HyperHDR switches the LED device on by itself as soon as a picture arrives again,
  // for example when PicCap restarts the capture at the start of a film, but leaves it alone while ALL is off.
  // ALL restores the previous state of every component, so the LED device may still be off afterwards.
  HyperHDR.prototype.setPower = function (on) {
    var self = this;
    function set(component, state) { return self.call({ command: 'componentstate', componentstate: { component: component, state: state } }); }
    return on ? set('ALL', true).then(function () { return set('LEDDEVICE', true); }) : set('ALL', false);
  };

  window.HyperHDR = HyperHDR;
})();
