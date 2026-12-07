// Seasons: config.js `seasons` picks backgrounds by date, in C.timeZone.
// - signageSeason(now): the season entry for a date. A season starts on its "start" (MM-DD) and lasts until the
//   next one starts; the last one runs past New Year.
// - signageSeasonGradient(): the season's gradient, for every screen except the events page (the specials are events-only).
// - signageSeasonBackground(el): sets el to that gradient, re-checked every minute.
(() => {
  const C = window.SIGNAGE_CONFIG;
  const PLAIN = "linear-gradient(132deg, #fff, #c6dcff)"; // the gradient screens used before seasons, for when seasons is empty

  const signageSeason = (window.signageSeason = (
    now = new Date(),
    seasons = C.seasons || [],
    tz = C.timeZone,
  ) => {
    const md = now
      .toLocaleDateString("en-US", {
        timeZone: tz,
        month: "2-digit",
        day: "2-digit",
      })
      .replace("/", "-");
    const list = [...seasons].sort((a, b) => (a.start < b.start ? -1 : 1));
    let cur = list[list.length - 1];
    for (const s of list) if (s.start <= md) cur = s;
    return cur || {};
  });

  // Paths in config.js are relative to the site root; pages without a <base> tag would resolve them from screens/.
  const ROOT = new URL("..", document.currentScript.src);
  const absolute = (css) =>
    css.replace(
      /url\(\s*["']?([^"')]+)["']?\s*\)/,
      (_, u) => `url("${new URL(u, ROOT)}")`,
    );

  window.signageSeasonGradient = (now = new Date()) =>
    absolute(signageSeason(now).gradient || PLAIN);

  window.signageSeasonBackground = (el) => {
    const apply = () => (el.style.background = signageSeasonGradient());
    apply();
    setInterval(apply, 60e3);
  };

  const SEASONS = [
    { name: "spring", start: "03-20", gradient: "g-spring" },
    { name: "winter", start: "12-21", gradient: "g-winter" },
  ];
  const NY = "America/New_York";
  console.assert(
    signageSeason(new Date("2026-07-04T17:00:00Z"), SEASONS, NY).name ===
      "spring" &&
      signageSeason(new Date("2026-12-20T23:00:00Z"), SEASONS, NY).name ===
        "spring" && // Dec 20, 6 PM
      signageSeason(new Date("2026-12-21T12:00:00Z"), SEASONS, NY).name ===
        "winter" && // Dec 21, 7 AM
      signageSeason(new Date("2027-01-05T17:00:00Z"), SEASONS, NY).name ===
        "winter" &&
      signageSeason(new Date("2026-03-19T17:00:00Z"), SEASONS, NY).name ===
        "winter" &&
      signageSeason(new Date("2026-03-20T17:00:00Z"), SEASONS, NY).name ===
        "spring",
  );
})();
