// Signage companion server. No dependencies: `node server/server.js`
// Env: PORT (8080), UPSTREAM (SSE events API), ADMIN_TOKEN (required for POST/PUT/DELETE)
// events.json entries: a new event {title, date, ...}; an override {id, ...fields}; or a title rule {match, ...fields},
// e.g. {"match": "powerpoint karaoke", "infoImage": "/media/ppk-form.png", "infoCaption": "Submit your slides!"}
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const PORT = +process.env.PORT || 8080;
const UPSTREAM = process.env.UPSTREAM ?? "https://sse.rit.edu/api/event";
const TOKEN = process.env.ADMIN_TOKEN || "";
const SITE = path.join(__dirname, ".."); // the signage page lives one folder up
const PUBLIC = ["screens", "config.js", "assets", "widgets"]; // only these are served
const EVENTS_FILE = path.join(__dirname, "events.json");
const TELEMETRY_FILE = path.join(__dirname, "telemetry.jsonl");
// Enrolled players: {"<piSignage cpuSerialNumber>": "<sha256 of its authKey>"}; get a line with `pi-telemetry.py --enroll`.
const PLAYERS_FILE = path.join(__dirname, "players.json");
const MEDIA_DIR = path.join(__dirname, "media"); // PNG/SVG for infoImage, uploaded with PUT /media/<name>
const MEDIA_NAME = /^[\w.-]+\.(png|svg)$/i;
const MAX_BODY = 64 * 1024,
  MAX_MEDIA = 2 * 1024 * 1024;

// ---- events: upstream merged with local; a local event with the same id wins ----
let upstreamCache = [],
  upstreamAt = 0;
async function upstreamEvents() {
  if (!UPSTREAM || Date.now() - upstreamAt < 60e3) return upstreamCache;
  try {
    const r = await fetch(UPSTREAM, { signal: AbortSignal.timeout(10e3) });
    if (!r.ok) throw new Error(r.status);
    upstreamCache = await r.json();
    upstreamAt = Date.now();
  } catch (e) {
    console.warn("upstream failed, serving last good copy:", e.message);
  }
  return upstreamCache;
}
// Re-read on each request so hand edits to events.json show up without a restart.
const localEvents = () =>
  fs.existsSync(EVENTS_FILE)
    ? JSON.parse(fs.readFileSync(EVENTS_FILE, "utf8"))
    : [];
const saveLocal = (list) =>
  fs.writeFileSync(EVENTS_FILE, JSON.stringify(list, null, 2));

// Local entries with "match" (title regex) add their fields to every matching upstream event, which survives the
// weekly id changes; entries without it are events, or overrides of the upstream event with that id (these win).
function merge(upstream, local) {
  const rules = local.filter((e) => e.match),
    byId = new Map();
  for (const e of upstream)
    byId.set(
      e.id,
      rules.reduce(
        (e, { match, id, ...r }) =>
          new RegExp(match, "i").test(e.title) ? { ...e, ...r } : e,
        e,
      ),
    );
  for (const e of local)
    if (!e.match) byId.set(e.id, { ...byId.get(e.id), ...e });
  return [...byId.values()].filter((e) => !e.hide); // {id, hide:true} or {match, hide:true} removes upstream events
}

function validEvent(e) {
  if (!e || typeof e !== "object" || Array.isArray(e))
    return "body must be a JSON object";
  if (e.match !== undefined) {
    try {
      new RegExp(e.match);
    } catch {
      return "match must be a valid regex";
    }
    return typeof e.match === "string" && e.match
      ? null
      : "match must be a non-empty string";
  }
  if (e.hide) return typeof e.id === "string" ? null : "hide needs an id";
  if (typeof e.title !== "string" || !e.title) return "title required";
  if (isNaN(Date.parse(e.date)))
    return "date must be a parseable date, e.g. 2026-12-10T18:30:00-05:00";
  return null;
}

// ---- version: hash of every served file; the page reloads when it changes ----
function walk(p) {
  const s = fs.statSync(p);
  return s.isDirectory()
    ? fs
        .readdirSync(p)
        .filter((f) => !f.startsWith("."))
        .sort()
        .flatMap((f) => walk(path.join(p, f)))
    : [p];
}
function siteVersion() {
  const h = crypto.createHash("sha1");
  for (const f of PUBLIC.flatMap((p) =>
    fs.existsSync(path.join(SITE, p)) ? walk(path.join(SITE, p)) : [],
  ))
    h.update(f).update(fs.readFileSync(f));
  return h.digest("hex").slice(0, 12);
}

// ---- telemetry: append to a JSONL log, keep the latest report per device in memory ----
const devices = {};
const players = () =>
  fs.existsSync(PLAYERS_FILE)
    ? JSON.parse(fs.readFileSync(PLAYERS_FILE, "utf8"))
    : {};
const sha256 = (s) => crypto.createHash("sha256").update(String(s)).digest();

// Same headers the player sends to piSignage. Returns the verified player id, null without headers, or throws.
function verifyPlayer(req) {
  const id = req.headers["x-player-id"],
    key = req.headers["x-player-auth-key"];
  if (!id && !key) return null;
  const want = players()[id];
  if (
    !key ||
    !/^[0-9a-f]{64}$/i.test(want || "") ||
    !crypto.timingSafeEqual(sha256(key), Buffer.from(want, "hex"))
  )
    throw Object.assign(new Error("unknown player or wrong key"), {
      code: 401,
    });
  return id;
}

function recordTelemetry(t, req, player) {
  const now = Date.now();
  const rec = {
    ...t,
    ip: req.socket.remoteAddress,
    receivedAt: new Date(now).toISOString(),
    verified: !!player,
    clockSkewMs:
      typeof t.clientTime === "number" ? t.clientTime - now : undefined,
  };
  const id = player || String(t.device || rec.ip).slice(0, 64);
  devices[id] = { ...devices[id], ...rec }; // the Pi shell script and the page report different fields; keep both
  fs.appendFile(TELEMETRY_FILE, JSON.stringify(rec) + "\n", () => {});
}

// ---- http ----
const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".json": "application/json",
};

function send(res, code, body, type = "application/json", headers = {}) {
  res.writeHead(code, {
    ...headers,
    "Content-Type": type,
    "Cache-Control": "no-cache",
    // The page on the Pi may run from piSignage's local copy (file:// or localhost), so allow any origin.
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, X-Player-Id, X-Player-Auth-Key",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  });
  res.end(
    typeof body === "string" || Buffer.isBuffer(body)
      ? body
      : JSON.stringify(body, null, 2),
  );
}

function readBody(req, max) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > max) {
        reject(new Error("body too large"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}
async function readJson(req) {
  const b = await readBody(req, MAX_BODY);
  try {
    return JSON.parse(b.toString() || "null");
  } catch {
    throw new Error("invalid JSON");
  }
}
const isPng = (b) =>
  b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
const isSvg = (b) => /<svg[\s>]/i.test(b.subarray(0, 4096).toString());

const authorized = (req) =>
  TOKEN && req.headers.authorization === `Bearer ${TOKEN}`;

function serveStatic(res, urlPath) {
  const rel = decodeURIComponent(
    urlPath === "/" ? "/screens/events.html" : urlPath,
  ).replace(/^\/+/, "");
  const file = path.join(SITE, rel);
  const allowed =
    PUBLIC.some((p) => rel === p || rel.startsWith(p + "/")) &&
    file.startsWith(SITE + path.sep);
  if (!allowed || !fs.existsSync(file) || fs.statSync(file).isDirectory())
    return send(res, 404, { error: "not found" });
  send(
    res,
    200,
    fs.readFileSync(file),
    TYPES[path.extname(file).toLowerCase()] || "application/octet-stream",
  );
}

async function handle(req, res) {
  const url = new URL(req.url, "http://x");
  const p = url.pathname,
    m = req.method;
  if (m === "OPTIONS") return send(res, 204, "");

  if (p === "/api/event" && m === "GET")
    return send(res, 200, merge(await upstreamEvents(), localEvents()));
  if (p === "/api/event/local" && m === "GET")
    return send(res, 200, localEvents());
  if (p === "/api/event" && m === "POST") {
    if (!authorized(req))
      return send(res, 401, {
        error: "set ADMIN_TOKEN and send Authorization: Bearer <token>",
      });
    const e = await readJson(req),
      err = validEvent(e);
    if (err) return send(res, 400, { error: err });
    e.id ||= "local-" + crypto.randomUUID().slice(0, 8);
    saveLocal([...localEvents().filter((x) => x.id !== e.id), e]);
    return send(res, 201, e);
  }
  if (p.startsWith("/api/event/") && m === "DELETE") {
    if (!authorized(req)) return send(res, 401, { error: "unauthorized" });
    const id = decodeURIComponent(p.slice("/api/event/".length)),
      list = localEvents();
    if (!list.some((x) => x.id === id))
      return send(res, 404, { error: "no local event with that id" });
    saveLocal(list.filter((x) => x.id !== id));
    return send(res, 200, { deleted: id });
  }

  if (p.startsWith("/media/")) {
    const name = decodeURIComponent(p.slice("/media/".length)),
      file = path.join(MEDIA_DIR, name);
    if (!MEDIA_NAME.test(name))
      return send(res, 400, {
        error: "name must be like ppk-form.png or ppk-form.svg",
      });
    if (m === "GET") {
      if (!fs.existsSync(file)) return send(res, 404, { error: "not found" });
      // An SVG can carry script; this stops it running if someone opens the file directly.
      return send(
        res,
        200,
        fs.readFileSync(file),
        TYPES[path.extname(name).toLowerCase()],
        { "Content-Security-Policy": "script-src 'none'" },
      );
    }
    if (!authorized(req)) return send(res, 401, { error: "unauthorized" });
    if (m === "PUT") {
      const b = await readBody(req, MAX_MEDIA);
      if (!(name.toLowerCase().endsWith(".png") ? isPng(b) : isSvg(b)))
        return send(res, 400, {
          error: "file is not a PNG/SVG matching its name",
        });
      fs.mkdirSync(MEDIA_DIR, { recursive: true });
      fs.writeFileSync(file, b);
      return send(res, 201, { url: "/media/" + name });
    }
    if (m === "DELETE") {
      fs.rmSync(file, { force: true });
      return send(res, 200, { deleted: name });
    }
  }

  if (p === "/version" && m === "GET")
    return send(res, 200, { version: siteVersion() });

  if (p === "/telemetry" && m === "POST") {
    const t = await readJson(req);
    if (!t || typeof t !== "object" || Array.isArray(t))
      return send(res, 400, { error: "body must be a JSON object" });
    let player;
    try {
      player = verifyPlayer(req);
    } catch (e) {
      return send(res, e.code, { error: e.message });
    }
    // Unkeyed reports (the page in Chrome has no key) may not write into an enrolled player's entry.
    if (!player && players()[t.device])
      return send(res, 403, {
        error: "this device id is enrolled; send its key",
      });
    recordTelemetry(t, req, player);
    return send(res, 204, "");
  }
  if (p === "/status" && m === "GET") {
    const now = Date.now();
    return send(
      res,
      200,
      Object.fromEntries(
        Object.entries(devices).map(([id, d]) => [
          id,
          {
            lastSeenSecAgo: Math.round((now - Date.parse(d.receivedAt)) / 1000),
            ...d,
          },
        ]),
      ),
    );
  }

  if (m === "GET") return serveStatic(res, p);
  send(res, 405, { error: "method not allowed" });
}

if (require.main === module) {
  http
    .createServer((req, res) =>
      handle(req, res).catch((e) => send(res, 400, { error: e.message })),
    )
    .listen(PORT, () =>
      console.log(
        `signage server on :${PORT}  upstream=${UPSTREAM || "(none)"}  admin=${TOKEN ? "on" : "OFF (no ADMIN_TOKEN)"}`,
      ),
    );
}
module.exports = { merge, validEvent, siteVersion };
