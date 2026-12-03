// Read-only: logs in to piSignage and saves one group, with its playlists, to server/pisignage-dump.json.
// Use it to see the real field names for schedules (time window, dates, days). Makes GET requests only.
//   PISIGNAGE_EMAIL=... PISIGNAGE_PASSWORD=... GROUP_ID=... node server/pisignage-dump.js
//   If piSignage emails a code (new location or 2FA), add PISIGNAGE_OTP=123456 and run again.
// Review the saved file before sharing it.
const fs = require("node:fs");
const path = require("node:path");

const HOST = process.env.PISIGNAGE_HOST || "https://ssetech.pisignage.com";
const { PISIGNAGE_EMAIL: email, PISIGNAGE_PASSWORD: password, PISIGNAGE_OTP: code, GROUP_ID } = process.env;
if (!email || !password) throw new Error("set PISIGNAGE_EMAIL and PISIGNAGE_PASSWORD");

async function main() {
  const login = { email, password, getToken: true, ...(code ? { code } : {}) };
  const r = await fetch(`${HOST}/api/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(login),
  });
  if (r.status === 401) throw new Error("piSignage wants a one-time code: check your email, set PISIGNAGE_OTP and run again");
  if (!r.ok) throw new Error(`login failed: ${r.status}`);
  const { token } = await r.json();
  const cookie = (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  const headers = { Authorization: `Bearer ${token}`, Cookie: cookie };

  const get = async (p) => {
    const res = await fetch(`${HOST}/api/${p}`, { headers });
    if (!res.ok) throw new Error(`GET ${p} -> ${res.status}`);
    return res.json();
  };
  if (!GROUP_ID) {  // no GROUP_ID yet: list the groups so you can pick the room's one
    const list = await get("groups");
    console.log(JSON.stringify(list.data ?? list, null, 2));
    return;
  }
  const group = await get(`groups/${GROUP_ID}`);
  const playlists = {};
  for (const pl of group.data?.playlists ?? []) playlists[pl.name] = await get(`playlists/${encodeURIComponent(pl.name)}`);

  const out = path.join(__dirname, "pisignage-dump.json");
  fs.writeFileSync(out, JSON.stringify({ group, playlists }, null, 2));
  console.log(`saved ${out}`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
