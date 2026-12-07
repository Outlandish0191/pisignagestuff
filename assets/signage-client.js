// Talks to the companion server (server/server.js) when config.js sets `server`. Without it, only signageFetchEvents works.
// - signageFetchEvents(): events from the server (merged with your own), else straight from apiUrl.
// - Updates: a page running from piSignage's local copy moves to the server's copy once the server answers;
//   the server's copy reloads whenever the server's files change. The local copy stays the offline fallback.
// - Telemetry: a report to the server every telemetryMinutes.
// - signageWhen(ms, now): the date line every screen shows, e.g. "Thursday, Dec 3 @ 7:00 PM".
(() => {
  const C = window.SIGNAGE_CONFIG,
    S = (C.server || "").replace(/\/+$/, "");
  const ROOT = new URL("..", document.currentScript.src).href; // site root: this script lives in assets/
  const page = location.href.split(/[?#]/)[0]; // e.g. screens/events.html, relative to the site root
  const pagePath = page.startsWith(ROOT)
    ? page.slice(ROOT.length)
    : location.pathname.split("/").pop();
  const params = new URLSearchParams(location.search);
  const onServer = S && location.origin === new URL(S).origin;
  const api = {
    source: null,
    ok: null,
    lastOkAt: null,
    lastError: null,
    count: 0,
  };
  const errors = [];

  window.signageFetchEvents = async () => {
    for (const [source, url] of [
      ["server", S && S + "/api/event"],
      ["upstream", C.apiUrl],
    ]) {
      if (!url) continue;
      try {
        const r = await fetch(url, { cache: "no-store" });
        if (!r.ok) throw new Error(`${url} -> ${r.status}`);
        const list = await r.json();
        // "/media/x.png" from the server must still load when this page runs from the Pi's local copy.
        if (source === "server")
          for (const e of list)
            if (e.infoImage) e.infoImage = new URL(e.infoImage, S + "/").href;
        Object.assign(api, {
          source,
          ok: true,
          lastOkAt: new Date().toISOString(),
          count: list.length,
        });
        return list;
      } catch (e) {
        api.lastError = String(e);
      }
    }
    api.ok = false;
    throw new Error(api.lastError);
  };

  // "Thursday, Dec 3 @ 7:00 PM"; year added when not the current year.
  window.signageWhen = function (ms, now) {
    const tz = C.timeZone;
    const parts = (t) =>
      Object.fromEntries(
        new Intl.DateTimeFormat("en-US", {
          timeZone: tz,
          weekday: "long",
          month: "short",
          day: "numeric",
          year: "numeric",
          hour: "numeric",
          minute: "2-digit",
        })
          .formatToParts(t)
          .map((p) => [p.type, p.value]),
      );
    const p = parts(ms);
    const year = p.year === parts(now).year ? "" : `, ${p.year}`;
    return `${p.weekday}, ${p.month} ${p.day}${year} @ ${p.hour}:${p.minute} ${p.dayPeriod}`;
  };
  console.assert(
    signageWhen(
      Date.parse("2027-01-08T14:05:00Z"),
      Date.parse("2026-12-03T17:00:00Z"),
    ) === "Friday, Jan 8, 2027 @ 9:05 AM" || C.timeZone !== "America/New_York",
  );

  if (!S) return;
  let device = params.get("device") || localStorage.getItem("signage-device");
  if (!device)
    localStorage.setItem(
      "signage-device",
      (device = "pi-" + Math.random().toString(36).slice(2, 8)),
    );
  const loadedAt = Date.now();
  let version = null;

  addEventListener("error", (e) =>
    errors.push({
      at: new Date().toISOString(),
      msg: e.message,
      src: `${e.filename}:${e.lineno}`,
    }),
  );
  addEventListener("unhandledrejection", (e) =>
    errors.push({ at: new Date().toISOString(), msg: String(e.reason) }),
  );

  async function checkVersion() {
    try {
      const v = (
        await (await fetch(S + "/version", { cache: "no-store" })).json()
      ).version;
      if (!onServer)
        return location.replace(
          S + "/" + (pagePath || "screens/events.html") + location.search,
        );
      if (version && v !== version) return location.reload();
      version = v;
    } catch {
      /* server down: keep showing what we have */
    }
  }

  // Frames per second over one second: shows whether the Pi keeps up with the animations.
  const fps = () =>
    new Promise((done) => {
      let n = 0;
      const t0 = performance.now();
      const tick = (t) =>
        t - t0 < 1000 ? (n++, requestAnimationFrame(tick)) : done(n);
      requestAnimationFrame(tick);
    });

  async function report() {
    const body = {
      device,
      page: location.pathname.split("/").pop(),
      mode: onServer ? "server" : "local",
      version,
      clientTime: Date.now(),
      tzOffsetMin: new Date().getTimezoneOffset(),
      uptimeMin: Math.round((Date.now() - loadedAt) / 60e3),
      screen: `${screen.width}x${screen.height}`,
      viewport: `${innerWidth}x${innerHeight}`,
      dpr: devicePixelRatio,
      userAgent: navigator.userAgent,
      online: navigator.onLine,
      connection: navigator.connection?.effectiveType,
      jsHeapMB:
        performance.memory &&
        Math.round(performance.memory.usedJSHeapSize / 1e6), // Chromium only
      fps: document.hidden ? null : await fps(),
      cardsShown: document.querySelectorAll(".card:not([hidden])").length,
      emptyShown: !!document.getElementById("empty"),
      api,
      errors: errors.splice(0),
    };
    fetch(S + "/telemetry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => {}); // shortcut: reports made while the server is down are lost; queue them if that matters
  }

  checkVersion().then(() => setTimeout(report, 5e3)); // after the first render
  setInterval(checkVersion, (C.updateMinutes || 2) * 60e3);
  setInterval(report, (C.telemetryMinutes || 5) * 60e3);
})();
