#!/usr/bin/env python3
# Runs on the Pi from cron; reports the player's settings plus what the browser can't see, signed in with the
# player's piSignage enrollment key (same x-player-id / x-player-auth-key headers the player sends to piSignage).
#   once:  python3 pi-telemetry.py --enroll   -> add the printed line to server/players.json
#   cron:  */5 * * * * SERVER=https://your-server python3 /home/pi/pi-telemetry.py
import hashlib
import json
import os
import re
import subprocess
import sys
import urllib.parse
import urllib.request

SETTINGS = os.environ.get("SETTINGS", "/home/pi/player2/config/_device-settings.json")
# Never sent as data: sshPassword, authKey, authCredentials, secret, sdConfigPin, and anything named like them.
SECRET = re.compile(r"pass|key|secret|cred|pin|token", re.IGNORECASE)


def read(path, default=None):
    try:
        with open(path) as f:
            return f.read()
    except OSError:
        return default


settings = json.loads(read(SETTINGS, "{}"))
player_id, auth_key = (
    str(settings.get("cpuSerialNumber") or ""),
    settings.get("authKey") or "",
)
if not player_id or not auth_key:
    sys.exit(
        f"no cpuSerialNumber/authKey in {SETTINGS}: is the player enrolled with piSignage?"
    )

if "--enroll" in sys.argv:  # a hash only; the key itself never leaves the Pi this way
    print(f'"{player_id}": "{hashlib.sha256(auth_key.encode()).hexdigest()}"')
    sys.exit()

SERVER = os.environ["SERVER"].rstrip("/")
host = urllib.parse.urlsplit(SERVER).hostname or ""
# The key also lets anyone act as this player on piSignage, so don't send it in clear text across the network.
if SERVER.startswith("http://") and not (
    host in ("localhost", "127.0.0.1")
    or host.endswith(".ts.net")
    or re.match(r"100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.", host)  # Tailscale
    or os.environ.get("ALLOW_HTTP")
):
    sys.exit(
        "refusing to send the player key over plain http: use https, a Tailscale address, or set ALLOW_HTTP=1"
    )

report = {k: v for k, v in settings.items() if not SECRET.search(k)}
report["playerVersion"] = report.pop(
    "version", None
)  # "version" is the page's version in the page's own reports
report["source"] = "os"
try:  # 0x0 = fine; bit 0 undervoltage now, bit 16 undervoltage since boot
    report["throttled"] = (
        subprocess.run(["vcgencmd", "get_throttled"], capture_output=True, text=True)
        .stdout.strip()
        .split("=")[-1]
    )
except FileNotFoundError:
    pass
report["load1"] = float(read("/proc/loadavg", "0").split()[0])
mem = dict(l.split(":", 1) for l in read("/proc/meminfo", "").splitlines() if ":" in l)
report["memAvailMB"] = int(mem.get("MemAvailable", "0 kB").split()[0]) // 1024
wifi = read("/proc/net/wireless", "").splitlines()[2:]
report["wifiDbm"] = float(wifi[0].split()[3]) if wifi else None  # None on ethernet

req = urllib.request.Request(
    SERVER + "/telemetry",
    json.dumps(report).encode(),
    {
        "Content-Type": "application/json",
        "x-player-id": player_id,
        "x-player-auth-key": auth_key,
    },
)
urllib.request.urlopen(req, timeout=10)
