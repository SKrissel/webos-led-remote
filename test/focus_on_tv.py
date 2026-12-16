"""Runs on the TV: sends real remote keys and checks who receives them (panel or the app below)."""
import base64, json, os, re, struct, subprocess, time, urllib.request
APP = "de.skrworks.ledremote"
def luna(u, p={}): return json.loads(subprocess.run(["timeout", "10", "luna-send", "-n", "1", "luna://" + u, json.dumps(p)], capture_output=True, text=True).stdout)
def api(m):
    r = urllib.request.Request("http://127.0.0.1:8090/json-rpc", json.dumps(m).encode(), {"Content-Type": "application/json"})
    return json.loads(urllib.request.urlopen(r, timeout=5).read().decode()).get("info")
def gain(): return api({"command": "serverinfo", "tan": 1})["adjustment"][0]["luminanceGain"]
def is_open(): return APP in json.dumps(luna("com.webos.applicationManager/getForegroundAppInfo", {"extraInfo": True}))
def until(fn, limit):
    end = time.time() + limit
    while time.time() < end:
        if fn(): return True
        time.sleep(0.1)
    return False
def keyboards():
    """Input devices that can send the Up key (code 103), as (name, /dev/input/eventN)."""
    for block in open("/proc/bus/input/devices").read().strip().split("\n\n"):
        name = re.search(r'N: Name="(.*)"', block).group(1); event = re.search(r"\bevent\d+", block); keys = re.search(r"B: KEY=(.*)", block)
        if not event or not keys: continue
        words = keys.group(1).split()[::-1]; bits = 64 if any(len(w) > 8 for w in words) else 32
        if len(words) > 103 // bits and int(words[103 // bits], 16) >> (103 % bits) & 1: yield name, "/dev/input/" + event.group()
UP, DOWN, LEFT = 103, 108, 105
def press(device, key):
    with open(device, "wb", buffering=0) as f:
        for state in (1, 0):
            f.write(struct.pack("llHHi", 0, 0, 1, key, state)); f.write(struct.pack("llHHi", 0, 0, 0, 0, 0))
def reaches_panel(device, tries):
    start = gain()
    for _ in range(tries):
        press(device, UP)
        if until(lambda: gain() != start, 1.2): return True
    return False
def open_bar():
    if not is_open(): luna("com.webos.applicationManager/launch", {"id": APP})
    return until(is_open, 15)
failed = 0
def check(name, ok):
    global failed
    failed += not ok; print("ok  " if ok else "FAIL", name, flush=True)
before = gain()
api({"command": "adjustment", "adjustment": {"luminanceGain": 0.5}, "tan": 1})  # below 100 %, so that Up has an effect
try:
    device = None
    for name, path in keyboards():
        open_bar()
        try: works = reaches_panel(path, 2)
        except OSError as e: works = False; print("    ", name, e)
        print("     %s (%s): %s" % (name, path, "reaches the panel" if works else "no reaction"), flush=True)
        if works: device = path; break
    check("bar view receives the keys", device is not None)
    if device is None: raise SystemExit("no usable input device, the remaining checks would prove nothing")
    luna("com.webos.applicationManager/closeByAppId", {"id": APP}); until(lambda: not is_open(), 5)
    api({"command": "adjustment", "adjustment": {"luminanceGain": 1.0}, "tan": 3})
    open_bar(); check("normal bar stops at 100 %", not reaches_panel(device, 2))
    press(device, LEFT); press(device, UP)
    check("bar up to 200 % goes above 100 %", until(lambda: abs(gain() - 1.05) < 1e-6, 3))
    for _ in range(3): press(device, DOWN)
    check("and below 100 %", until(lambda: abs(gain() - 0.9) < 1e-6, 3))
    luna("com.webos.applicationManager/closeByAppId", {"id": APP}); until(lambda: not is_open(), 5)
    luna("com.webos.applicationManager/launch", {"id": APP, "params": {"view": "details"}})
    check("details open", until(is_open, 15))
    check("details receive the keys", reaches_panel(device, 3))
    luna("com.webos.applicationManager/closeByAppId", {"id": APP}); until(lambda: not is_open(), 5)
    luna("com.webos.applicationManager/launch", {"id": APP, "params": {"view": "pinned"}})
    check("pinned details open", until(is_open, 15))
    check("pinned details leave the keys to the TV", not reaches_panel(device, 3))
    check("pinned details are still open", is_open())
    luna("com.webos.service.capture/executeOneShot", {"path": "/tmp/ledremote-f.jpg", "method": "DISPLAY", "format": "JPEG", "width": 1920, "height": 1080})
    luna("com.webos.applicationManager/launch", {"id": APP})
    check("launching again (its key on the remote) returns keys to the panel", reaches_panel(device, 3))
    check("panel then closes by itself", until(lambda: not is_open(), 8))
finally:
    api({"command": "adjustment", "adjustment": {"luminanceGain": before}, "tan": 2})
    if is_open(): luna("com.webos.applicationManager/closeByAppId", {"id": APP})
    print("brightness restored", gain() == before)
    if os.path.exists("/tmp/ledremote-f.jpg"):
        print("B64START\n" + base64.encodebytes(open("/tmp/ledremote-f.jpg", "rb").read()).decode() + "B64END"); os.remove("/tmp/ledremote-f.jpg")
print("%d FAILED" % failed if failed else "ALL PASSED"); raise SystemExit(1 if failed else 0)
