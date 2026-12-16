"""Runs on the TV: checks that the brightness survives a real HyperHDR restart, then restores it."""
import json, subprocess, time, urllib.request
STATE = "/home/root/.config/ledremote/brightness"
def api(m):
    r = urllib.request.Request("http://127.0.0.1:8090/json-rpc", json.dumps(m).encode(), {"Content-Type": "application/json"})
    return json.loads(urllib.request.urlopen(r, timeout=5).read().decode()).get("info")
def info():
    try: return api({"command": "serverinfo", "tan": 1})
    except Exception: return None
def gain():
    i = info(); return i and i["adjustment"][0]["luminanceGain"]
def put(g):
    r = urllib.request.Request("http://127.0.0.1:8090/json-rpc", json.dumps({"command": "adjustment", "adjustment": {"luminanceGain": g}, "tan": 2}).encode(), {"Content-Type": "application/json"})
    urllib.request.urlopen(r, timeout=5).read()
def stored():
    try: return float(open(STATE).read())
    except Exception: return None
def pid(): return subprocess.run(["pidof", "hyperhdr"], capture_output=True, text=True).stdout.strip()
def loader(m): return subprocess.run(["luna-send", "-n", "1", "luna://org.webosbrew.hyperhdr.loader.service/" + m, "{}"], capture_output=True, text=True).stdout.strip()
def until(what, fn, limit=40):
    t = time.time()
    while time.time() - t < limit:
        if fn(): print("ok   %s (%.1f s)" % (what, time.time() - t), flush=True); return
        time.sleep(0.2)
    raise RuntimeError("timeout: " + what)
def capture(): 
    i = info(); return i and any(p["componentId"] == "FLATBUFSERVER" and p["active"] for p in i["priorities"])
def restart_capture():
    # PicCap does not reconnect by itself when HyperHDR restarts underneath it.
    for m in ("stop", "start"):
        subprocess.run(["luna-send", "-n", "1", "luna://org.webosbrew.piccap.service/" + m, "{}"], capture_output=True)
LUT = {"DolbyVision": "lut_lin_tables_dv.3d", "HDR10": "lut_lin_tables_hdr.3d"}
def restore_table():
    # After a restart HyperHDR uses the SDR table until PicCap reports the next change of the picture format.
    v = json.loads(subprocess.run(["luna-send", "-n", "1", "luna://com.webos.service.videooutput/getStatus", "{}"], capture_output=True, text=True).stdout)["video"][0]
    api({"command": "videomodehdr", "HDR": 1, "flatbuffers_user_lut_filename": LUT.get((v.get("videoInfo") or {}).get("hdrType"), "lut_lin_tables.3d"), "tan": 4})
converts = info()["videomodehdr"]
orig, old, had_capture, bad = gain(), pid(), capture(), None
print("before: gain", orig, "pid", old, "capture", had_capture)
try:
    put(0.7); until("0.7 stored", lambda: stored() == 0.7)
    print(loader("stop")); until("HyperHDR stopped", lambda: not pid())
    print(loader("start")); until("HyperHDR running again", lambda: pid() not in ("", old) and gain() is not None)
    until("0.7 restored", lambda: gain() == 0.7)
    if had_capture:
        restart_capture(); until("capture active again", capture)
    if gain() != 0.7 or stored() != 0.7: raise RuntimeError("value changed afterwards: %s / %s" % (gain(), stored()))
    print("ok   still 0.7 afterwards")
except Exception as e:
    bad = e; print("FAIL", e)
finally:
    if not pid(): loader("start")
    until("API reachable", lambda: gain() is not None)
    if had_capture and not capture():
        restart_capture(); until("capture active again", capture)
    if converts: restore_table(); until("HDR conversion active again", lambda: info()["videomodehdr"] == converts)
    put(orig); until("original value back and stored", lambda: gain() == orig and stored() == orig)
print("FAILED" if bad else "ALL PASSED"); raise SystemExit(1 if bad else 0)
