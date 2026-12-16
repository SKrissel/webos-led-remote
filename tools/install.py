#!/usr/bin/env python3
"""Copy an ipk to the TV over telnet (base64) and install it, waiting for the real result.

Also sets up the brightness service and restarts it, unless --no-setup is given."""
import base64, hashlib, pathlib, subprocess, sys
ipk = pathlib.Path(sys.argv[1]).read_bytes()
md5 = hashlib.md5(ipk).hexdigest()
b64 = base64.encodebytes(ipk).decode()
script = f"""F=/tmp/ledremote-install.ipk; L=/tmp/ledremote-install.log
base64 -d > $F <<'B64EOF'
{b64}B64EOF
[ "$(md5sum < $F | cut -d' ' -f1)" = {md5} ] || {{ echo 'md5 mismatch'; false; }} && {{
: > $L
luna-send -i luna://com.webos.appInstallService/dev/install '{{"id":"com.ares.defaultName","ipkUrl":"/tmp/ledremote-install.ipk","subscribe":true}}' > $L 2>&1 &
P=$!; n=0; r=1
while [ $n -lt 300 ]; do
  if grep -qiE '"state": *"installed"' $L; then r=0; break; fi
  if grep -qiE 'failed|"returnValue": *false|errorText' $L; then break; fi
  kill -0 $P 2>/dev/null || break
  n=$((n+1)); sleep 0.2
done
kill $P 2>/dev/null; tail -n 2 $L; rm -f $F $L; [ $r = 0 ]; }}"""
# The app does this itself on its first start. Doing it here restarts the service after every change.
setup = """sh /media/developer/apps/usr/palm/applications/de.skrworks.ledremote/boot/setup.sh && echo 'brightness service started'"""
tv = str(pathlib.Path(__file__).with_name("tv.py"))
for step in (script,) if "--no-setup" in sys.argv else (script, setup):
    code = subprocess.run([sys.executable, tv, step, "90"]).returncode
    if code:
        sys.exit(code)
