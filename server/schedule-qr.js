// Sets the "In Room" group's schedule so the "Event QR" playlist plays during each attendance-event window.
// You make the "Event QR" playlist in piSignage (with the QR page); this only changes when it plays.
// Dry run by default; --write changes piSignage and deploys the group to the inside TV.
//   node server/schedule-qr.js [events.json]          dry run: prints the planned schedule entries
//   node server/schedule-qr.js [events.json] --write  updates the group schedule and deploys it
//   node server/schedule-qr.js --test                 self-check only
// Login (for --write): PISIGNAGE_EMAIL, PISIGNAGE_PASSWORD, optional PISIGNAGE_OTP. Host: PISIGNAGE_HOST.
const assert = require("node:assert");
const fs = require("node:fs");

const TZ = "America/New_York"; // the group's times are local to this zone (assumed)
const HOUR = 3600e3,
  LEAD = 15 * 60e3,
  LIVE_HOURS = 5;
const GROUP = "In Room",
  GROUP_ID = process.env.GROUP_ID || "67d85b07e82ca048355b8af3"; // only this group
const PLAYLIST = process.env.EVENT_QR_PLAYLIST || "Event QR"; // the playlist you make in piSignage
const EVENTS_URL = process.env.EVENTS_URL || "https://sse.rit.edu/api/event";
const HOST = process.env.PISIGNAGE_HOST || "https://ssetech.pisignage.com";

// Local date and time in TZ for an epoch ms: { date: "2026-12-03", time: "18:45" }.
function local(ms) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(ms)
      .map((x) => [x.type, x.value]),
  );
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    time: `${p.hour}:${p.minute}`,
  };
}

// Same rule as screens/qr.html: attendance events only; window from LEAD before start until
// LIVE_HOURS after, cut LEAD before the next attendance event.
function windows(events) {
  const att = events
    .filter((e) => e.attendanceEnabled && e.id)
    .map((e) => ({
      id: String(e.id),
      title: e.title,
      startMs: Date.parse(e.date),
    }))
    .sort((a, b) => a.startMs - b.startMs);
  return att
    .map((e, i) => ({
      ...e,
      from: e.startMs - LEAD,
      to: Math.min(
        e.startMs + LIVE_HOURS * HOUR,
        att[i + 1] ? att[i + 1].startMs - LEAD : Infinity,
      ),
    }))
    .filter((w) => w.to > w.from);
}

// Back-to-back (or overlapping) windows become one block, so the playlist stays on through them.
function blocks(wins) {
  const out = [];
  for (const w of [...wins].sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1];
    if (last && w.from <= last.to) last.to = Math.max(last.to, w.to);
    else out.push({ from: w.from, to: w.to });
  }
  return out;
}

// One group schedule entry, shaped like the entries piSignage returns for "In Room".
function entry(date, starttime, endtime) {
  return {
    name: PLAYLIST,
    settings: {
      durationEnable: false,
      startdate: `${date}T00:00:00.000Z`,
      enddate: `${date}T00:00:00.000Z`,
      timeEnable: true,
      ads: { adPlaylist: false, adCount: 1, adInterval: 60 },
      audio: { enable: false, random: false, volume: 50 },
      starttime,
      endtime,
      weeknumbers: { enable: false, modulo: "four" },
      weekdays: [1, 2, 3, 4, 5, 6, 7],
      monthdays: Array.from({ length: 31 }, (_, i) => i + 1),
    },
    skipForSchedule: false,
    plType: "regular",
  };
}

// A block that crosses midnight becomes two entries: start to 00:00, then 00:00 to end.
function planFor(b) {
  const a = local(b.from),
    e = local(b.to);
  if (a.date === e.date) return [entry(a.date, a.time, e.time)];
  const out = [entry(a.date, a.time, "00:00")];
  if (e.time !== "00:00") out.push(entry(e.date, "00:00", e.time));
  return out;
}

// ---- piSignage calls (request shapes copied from the community package tec6/node-red-pisignage-services) ----
async function login() {
  const r = await fetch(`${HOST}/api/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: process.env.PISIGNAGE_EMAIL,
      password: process.env.PISIGNAGE_PASSWORD,
      getToken: true,
      ...(process.env.PISIGNAGE_OTP ? { code: process.env.PISIGNAGE_OTP } : {}),
    }),
  });
  if (r.status === 401)
    throw new Error(
      "piSignage wants a one-time code: set PISIGNAGE_OTP and run again",
    );
  if (!r.ok) throw new Error(`login failed: ${r.status}`);
  const { token } = await r.json();
  const cookie = (r.headers.getSetCookie?.() ?? [])
    .map((c) => c.split(";")[0])
    .join("; ");
  return { Authorization: `Bearer ${token}`, Cookie: cookie };
}

async function api(h, method, p, body) {
  const r = await fetch(`${HOST}/api/${p}`, {
    method,
    headers: {
      ...h,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`${method} ${p} -> ${r.status}`);
  return r.json();
}

// The fields that decide when an entry plays; compared to see whether the group needs an update.
const timing = (p) => ({
  name: p.name,
  ...Object.fromEntries(
    ["startdate", "enddate", "starttime", "endtime"].map((k) => [
      k,
      p.settings?.[k],
    ]),
  ),
});

async function writePlan(planned) {
  const h = await login();
  const group = (await api(h, "GET", `groups/${GROUP_ID}`)).data;
  const current = group.playlists.filter((p) => p.name !== PLAYLIST);
  const existing = group.playlists.filter((p) => p.name === PLAYLIST);
  if (
    JSON.stringify(existing.map(timing)) === JSON.stringify(planned.map(timing))
  ) {
    console.log(`${GROUP}: "${PLAYLIST}" schedule already up to date`);
    return;
  }
  // Same as the community package's "ADD PLAYLIST & DEPLOY": the group must list the playlist's files.
  const pl = await api(h, "GET", `playlists/${encodeURIComponent(PLAYLIST)}`); // throws if the playlist is missing
  const files = [
    ...(pl.data.assets || []).map((a) => a.filename),
    `__${PLAYLIST}.json`,
    pl.data.templateName,
  ].filter(Boolean);
  await api(h, "POST", `groups/${GROUP_ID}`, {
    playlists: [...planned, ...current], // the Event QR entries first: higher in the list wins
    assets: [...new Set([...group.assets, ...files])],
    deploy: true,
    shuffleContent: group.shuffleContent,
    combineDefaultPlaylist: group.combineDefaultPlaylist,
  });
  console.log(
    `${GROUP}: "${PLAYLIST}" scheduled in ${planned.length} entr${planned.length === 1 ? "y" : "ies"}, deployed`,
  );
}

function selfCheck() {
  const H = HOUR,
    t0 = Date.parse("2026-12-03T19:00:00-05:00");
  const att = (id, iso) => ({ id, attendanceEnabled: true, date: iso });
  const one = windows([att("a", new Date(t0).toISOString())]);
  assert.equal(one.length, 1);
  assert.equal(one[0].from, t0 - 15 * 60e3);
  assert.equal(one[0].to, t0 + LIVE_HOURS * H);
  // 19:00 start: 18:45 to 00:00, a single entry (an end at 00:00 needs no second piece)
  assert.deepEqual(
    planFor(blocks(one)[0]).map((e) => [
      e.settings.startdate.slice(0, 10),
      e.settings.starttime,
      e.settings.endtime,
    ]),
    [["2026-12-03", "18:45", "00:00"]],
  );
  // a non-attendance event never cuts a window
  const withSocial = windows([
    att("a", new Date(t0).toISOString()),
    { id: "b", attendanceEnabled: false, date: new Date(t0 - H).toISOString() },
  ]);
  assert.equal(withSocial[0].to, t0 + LIVE_HOURS * H);
  // back-to-back: 19:00 and 21:00 attendance events give one block 18:45 to 00:00
  const b2b = blocks(
    windows([
      att("a", new Date(t0).toISOString()),
      att("c", new Date(t0 + 2 * H).toISOString()),
    ]),
  );
  assert.equal(b2b.length, 1);
  assert.equal(b2b[0].to, t0 + 2 * H + LIVE_HOURS * H); // ends with the second event's window
  // far-apart events keep separate blocks: 19:00 and 03:00 next day
  const gap = blocks(
    windows([
      att("a", new Date(t0).toISOString()),
      att("d", new Date(t0 + 8 * H).toISOString()),
    ]),
  );
  assert.equal(gap.length, 2);
  // 23:50 start runs past midnight: two entries
  const late = planFor(
    blocks(windows([att("z", "2026-12-03T23:50:00-05:00")]))[0],
  );
  assert.deepEqual(
    late.map((e) => [
      e.settings.startdate.slice(0, 10),
      e.settings.starttime,
      e.settings.endtime,
    ]),
    [
      ["2026-12-03", "23:35", "00:00"],
      ["2026-12-04", "00:00", "04:50"],
    ],
  );
  console.log("self-check ok");
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--test")) return selfCheck();
  const file = args.find((a) => !a.startsWith("--"));
  const events = file
    ? JSON.parse(fs.readFileSync(file, "utf8"))
    : await (await fetch(EVENTS_URL)).json();
  const now = Date.now();
  const bl = blocks(
    windows(events).filter((w) => w.to > now && w.from < now + 7 * 24 * HOUR),
  );
  const planned = bl.flatMap(planFor);
  if (!args.includes("--write")) {
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          group: GROUP,
          playlist: PLAYLIST,
          blocks: bl.map((b) => ({
            from: new Date(b.from).toISOString(),
            to: new Date(b.to).toISOString(),
          })),
          entries: planned,
        },
        null,
        2,
      ),
    );
    return;
  }
  await writePlan(planned);
}

if (require.main === module)
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
module.exports = { windows, blocks, planFor };
