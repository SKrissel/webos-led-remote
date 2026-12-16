// Starts the service that remembers the brightness (boot/) and adds it to the autostart of Homebrew Channel.
// Needs root, so Homebrew Channel runs the script. Runs once, and again when SETUP_VERSION changes.
(function () {
  'use strict';

  var SETUP_VERSION = '1'; // increase after changing anything in boot/

  window.runSetup = function () {
    if (localStorage.getItem('setupVersion') === SETUP_VERSION) return;
    var folder = decodeURIComponent(location.pathname).replace(/\/[^/]*$/, '');
    if (!/^[\w./-]+$/.test(folder)) return;
    luna('org.webosbrew.hbchannel.service/exec', { command: 'sh ' + folder + '/boot/setup.sh' }, function (reply) {
      if (reply.returnValue) localStorage.setItem('setupVersion', SETUP_VERSION);
      else console.error('Setup failed: ' + (reply.errorText || JSON.stringify(reply)));
    });
  };
})();
