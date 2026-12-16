#!/bin/sh
# Linked as /var/lib/webosbrew/init.d/ledremote; (re)starts remember.js in the background.
DIR=$(dirname "$(readlink -f "$0")")
PIDFILE=/tmp/ledremote.pid
OLD=$(cat $PIDFILE 2>/dev/null)
if [ -n "$OLD" ] && grep -q remember.js "/proc/$OLD/cmdline" 2>/dev/null; then
  kill "$OLD"
  n=0
  while kill -0 "$OLD" 2>/dev/null && [ $n -lt 50 ]; do n=$((n+1)); sleep 0.1; done
fi
trap '' HUP
node "$DIR/remember.js" </dev/null >/dev/null 2>&1 &
echo $! > $PIDFILE
