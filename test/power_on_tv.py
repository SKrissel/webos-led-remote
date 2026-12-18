"""Runs on the TV: LEDs switched off stay off when PicCap restarts the capture and when HyperHDR restarts."""
import json, os, select, socket, subprocess, time
POWER = "/home/root/.config/ledremote/power"
LUT = {"DolbyVision": "lut_lin_tables_dv.3d", "HDR10": "lut_lin_tables_hdr.3d"}
class Conn:
    def __init__(self):
        for _ in range(150):
            try: self.s = socket.create_connection(("127.0.0.1", 19444), 2); break
            except OSError: time.sleep(0.2)
        else: raise RuntimeError("HyperHDR not reachable")
        self.buf, self.tan = b"", 100
    def ask(self, m):
        self.tan += 1; self.s.sendall(json.dumps(dict(m, tan=self.tan)).encode() + b"\n"); end = time.time() + 5
        while time.time() < end:
            while b"\n" in self.buf:
                l, self.buf = self.buf.split(b"\n", 1)
                if l and json.loads(l).get("tan") == self.tan: return json.loads(l)
            if select.select([self.s], [], [], 1)[0]:
                d = self.s.recv(65536)
                if not d: raise RuntimeError("HyperHDR closed the connection")
                self.buf += d
        raise RuntimeError("no reply")
    def info(self): return self.ask({"command": "serverinfo"})["info"]
    def comps(self): return {c["name"]: c["enabled"] for c in self.info()["components"]}
    def source(self): return any(p["componentId"] == "FLATBUFSERVER" and p["active"] for p in self.info()["priorities"])
    def switch(self, name, on): self.ask({"command": "componentstate", "componentstate": {"component": name, "state": on}})
def luna(u, p={}): return subprocess.run(["timeout", "10", "luna-send", "-n", "1", "luna://" + u, json.dumps(p)], capture_output=True, text=True).stdout
def pid(): return subprocess.run(["pidof", "hyperhdr"], capture_output=True, text=True).stdout.strip()
def stored():
    try: return open(POWER).read().strip()
    except OSError: return None
def until(what, fn, limit=15):
    t = time.time()
    while time.time() - t < limit:
        try:
            if fn(): print("ok   %s (%.1f s)" % (what, time.time() - t), flush=True); return True
        except (OSError, RuntimeError): pass
        time.sleep(0.2)
    raise RuntimeError("timeout: " + what)
def restart_capture(c):
    luna("org.webosbrew.piccap.service/stop"); until("capture stopped", lambda: not c.source(), 10)
    luna("org.webosbrew.piccap.service/start"); until("capture running again", c.source, 15)
def table(c):
    v = json.loads(luna("com.webos.service.videooutput/getStatus"))["video"][0]
    c.ask({"command": "videomodehdr", "HDR": 1, "flatbuffers_user_lut_filename": LUT.get((v.get("videoInfo") or {}).get("hdrType"), "lut_lin_tables.3d")})
def off(c): d = c.comps(); return not d["ALL"] and not d["LEDDEVICE"]
c = Conn(); start, conv, bad = c.comps(), c.info()["videomodehdr"], None
print("before:", start, "| conversion", conv, "| stored", stored())
try:
    c.switch("ALL", False)  # what the app does on OK
    until("off is stored by the service", lambda: stored() == "off")
    restart_capture(c); time.sleep(4)
    if not off(c): raise RuntimeError("LEDs came back on after the capture restarted: %s" % c.comps())
    print("ok   still off 4 s after the capture restarted")
    old = pid(); luna("org.webosbrew.hyperhdr.loader.service/stop"); until("HyperHDR stopped", lambda: not pid(), 10)
    luna("org.webosbrew.hyperhdr.loader.service/start"); until("HyperHDR running again", lambda: pid() not in ("", old), 15)
    c = Conn(); until("service switches the LEDs off again", lambda: off(c), 10)
    restart_capture(c); table(c); time.sleep(4)
    if not off(c): raise RuntimeError("LEDs came back on after the restart: %s" % c.comps())
    print("ok   still off after HyperHDR and the capture restarted")
    if stored() != "off": raise RuntimeError("stored state changed to %s" % stored())
except Exception as e:
    bad = e; print("FAIL", e)
finally:
    try:
        if not pid(): luna("org.webosbrew.hyperhdr.loader.service/start")
        c = Conn(); c.switch("ALL", True); c.switch("LEDDEVICE", True)  # what the app does on OK
        until("on is stored by the service", lambda: stored() == "on")
        if not c.source(): restart_capture(c)
        if conv: table(c); until("HDR conversion active again", lambda: c.info()["videomodehdr"] == conv, 5)
        for k, v in start.items():
            if c.comps()[k] != v: c.switch(k, v)
        until("every component as before", lambda: c.comps() == start, 5)
    except Exception as e:
        bad = bad or e; print("RESTORE FAILED", e)
print("FAILED" if bad else "ALL PASSED"); raise SystemExit(1 if bad else 0)
