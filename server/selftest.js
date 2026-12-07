// node server/selftest.js — checks the merge rules, then the running endpoints against a throwaway server.
const assert = require("node:assert");
const { spawn } = require("node:child_process");
const { merge, validEvent } = require("./server.js");

const up = [
  { id: "a", title: "Up A", date: "2026-12-10T18:00:00Z" },
  { id: "b", title: "Up B", date: "2026-12-11T18:00:00Z" },
];
const m = merge(up, [
  { id: "a", title: "Mine" },
  { id: "b", hide: true },
  { id: "c", title: "New", date: "2026-12-12T18:00:00Z" },
]);
assert.deepStrictEqual(
  m.map((e) => [e.id, e.title]),
  [
    ["a", "Mine"],
    ["c", "New"],
  ],
);
assert.strictEqual(m[0].date, up[0].date); // local fields win, missing ones come from upstream
const r = merge(
  [
    { id: "p1", title: "PowerPoint Karaoke" },
    { id: "g", title: "Game Night" },
  ],
  [
    { id: "r", match: "powerpoint karaoke", infoImage: "/media/q.png" },
    { id: "p1", infoImage: "/media/other.svg" },
  ],
);
assert.deepStrictEqual(
  r.map((e) => [e.id, e.infoImage]),
  [
    ["p1", "/media/other.svg"],
    ["g", undefined],
  ],
); // id override beats rule
assert.strictEqual(
  merge(
    [{ id: "p1", title: "PowerPoint Karaoke" }],
    [{ id: "r", match: "karaoke", infoImage: "x" }],
  )[0].infoImage,
  "x",
);
assert.ok(validEvent({ match: "(" }));
assert.strictEqual(
  validEvent({ match: "karaoke", infoImage: "/media/q.png" }),
  null,
);
assert.ok(validEvent({ title: "x", date: "nope" }));
assert.ok(validEvent([]));
assert.strictEqual(
  validEvent({ title: "x", date: "2026-12-10T18:00:00-05:00" }),
  null,
);

const { placeText } = require("../assets/locations.js");
for (const [raw, want] of [
  ["Gol - 1670", "The Lab (GOL-1670)"],
  ["Society of Saucy Engineers", "The Lab (GOL-1670)"],
  ["Location: gol1400", "GOL-1400"],
  ["GOL-1400 (Auditorium)", "GOL-1400"],
  ["In the lab! (GOL-1650)", "GOL-1650"],
  ["CYB-1710,1720", "CYB-1710 / CYB-1720"],
  ["1520/SSE Lab", "GOL-1520 / The Lab (GOL-1670)"],
  ["Zoom", "Online"],
  ["TBD", null],
  ["", null],
  [
    "Altitude Trampoline Park (Meet in SSE Lab)",
    "Altitude Trampoline Park, meet at The Lab (GOL-1670)",
  ],
])
  assert.strictEqual(placeText(raw), want, raw);
assert.strictEqual(
  placeText("GOL-1610", new Date("2026-03-01")),
  "The Temporary Lab (GOL-1610)",
);
assert.strictEqual(placeText("GOL-1610", new Date("2026-12-01")), "GOL-1610");

(async () => {
  const fs = require("node:fs"),
    file = __dirname + "/events.json",
    saved = fs.readFileSync(file);
  const log = __dirname + "/telemetry.jsonl",
    savedLog = fs.existsSync(log) && fs.readFileSync(log);
  const pf = __dirname + "/players.json",
    savedPlayers = fs.existsSync(pf) && fs.readFileSync(pf),
    KEY = "ab".repeat(32);
  fs.writeFileSync(
    pf,
    JSON.stringify({
      p1: require("node:crypto").createHash("sha256").update(KEY).digest("hex"),
    }),
  );
  const srv = spawn(process.execPath, [__dirname + "/server.js"], {
    env: { ...process.env, PORT: "18089", UPSTREAM: "", ADMIN_TOKEN: "t" },
  });
  await new Promise((r) => srv.stdout.once("data", r));
  const U = "http://localhost:18089",
    j = { "Content-Type": "application/json" };
  try {
    assert.strictEqual(
      (await fetch(U + "/api/event", { method: "POST", body: "{}" })).status,
      401,
    );
    const made = await (
      await fetch(U + "/api/event", {
        method: "POST",
        headers: { ...j, Authorization: "Bearer t" },
        body: JSON.stringify({
          title: "Test",
          date: "2026-12-10T18:00:00-05:00",
        }),
      })
    ).json();
    assert.ok(
      (await (await fetch(U + "/api/event")).json()).some(
        (e) => e.id === made.id,
      ),
    );
    assert.strictEqual(
      (
        await fetch(U + "/api/event/" + made.id, {
          method: "DELETE",
          headers: { Authorization: "Bearer t" },
        })
      ).status,
      200,
    );
    assert.strictEqual(
      (
        await fetch(U + "/telemetry", {
          method: "POST",
          headers: j,
          body: JSON.stringify({ device: "d1", clientTime: Date.now() }),
        })
      ).status,
      204,
    );
    assert.ok((await (await fetch(U + "/status")).json()).d1);
    const tel = (h, body = {}) =>
      fetch(U + "/telemetry", {
        method: "POST",
        headers: { ...j, ...h },
        body: JSON.stringify(body),
      }).then((r) => r.status);
    assert.strictEqual(
      await tel(
        { "x-player-id": "p1", "x-player-auth-key": KEY },
        { tvStatus: true },
      ),
      204,
    );
    assert.strictEqual(
      await tel({ "x-player-id": "p1", "x-player-auth-key": "cd".repeat(32) }),
      401,
    );
    assert.strictEqual(
      await tel({ "x-player-id": "nobody", "x-player-auth-key": KEY }),
      401,
    );
    assert.strictEqual(await tel({}, { device: "p1" }), 403); // can't pose as an enrolled player without its key
    const p1 = (await (await fetch(U + "/status")).json()).p1;
    assert.ok(p1.verified && p1.tvStatus);
    assert.match(
      (await (await fetch(U + "/version")).json()).version,
      /^[0-9a-f]{12}$/,
    );
    assert.strictEqual((await fetch(U + "/")).status, 200);
    assert.strictEqual((await fetch(U + "/server/events.json")).status, 404);
    assert.strictEqual(
      (await fetch(U + "/assets/..%2f..%2fserver/server.js")).status,
      404,
    );
    const auth = { Authorization: "Bearer t" };
    assert.strictEqual(
      (await fetch(U + "/media/selftest.png", { method: "PUT", body: "<svg>" }))
        .status,
      401,
    );
    assert.strictEqual(
      (
        await fetch(U + "/media/selftest.png", {
          method: "PUT",
          headers: auth,
          body: "<svg></svg>",
        })
      ).status,
      400,
    );
    assert.strictEqual(
      (
        await fetch(U + "/media/selftest.svg", {
          method: "PUT",
          headers: auth,
          body: "<svg xmlns='http://www.w3.org/2000/svg'></svg>",
        })
      ).status,
      201,
    );
    const got = await fetch(U + "/media/selftest.svg");
    assert.strictEqual(got.headers.get("content-type"), "image/svg+xml");
    assert.strictEqual(
      (
        await fetch(U + "/media/selftest.svg", {
          method: "DELETE",
          headers: auth,
        })
      ).status,
      200,
    );
    assert.strictEqual((await fetch(U + "/media/..%2fserver.js")).status, 400);
    console.log("selftest ok");
  } finally {
    srv.kill();
    fs.writeFileSync(file, saved);
    savedLog
      ? fs.writeFileSync(log, savedLog)
      : fs.rmSync(log, { force: true });
    savedPlayers
      ? fs.writeFileSync(pf, savedPlayers)
      : fs.rmSync(pf, { force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
