#!/usr/bin/env python3
"""Run a local Python script on the TV, e.g. test/focus_on_tv.py."""
import pathlib, subprocess, sys
code = pathlib.Path(sys.argv[1]).read_text()
command = "cat > /tmp/ledremote-run.py <<'PYEOF'\n" + code + "\nPYEOF\npython3 -I /tmp/ledremote-run.py; R=$?; rm -f /tmp/ledremote-run.py; [ $R = 0 ]"
sys.exit(subprocess.run([sys.executable, str(pathlib.Path(__file__).with_name("tv.py")), command, sys.argv[2] if len(sys.argv) > 2 else "180"]).returncode)
