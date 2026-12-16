#!/bin/sh
# Run as root by the app (js/setup.js) after installing: adds the brightness service to the autostart and starts it.
set -e
DIR=$(dirname "$(readlink -f "$0")")
mkdir -p /var/lib/webosbrew/init.d
chmod +x "$DIR/start.sh"
ln -sfn "$DIR/start.sh" /var/lib/webosbrew/init.d/ledremote
"$DIR/start.sh"
