// Edit this file to customize the screen. Reload the page to apply.
// Any "background" value is plain CSS, so all of these work:
//   "#ff8800"
//   "linear-gradient(180deg, #ffb070, #ff6a00)"
//   "url(assets/photo.jpg) center / cover"
window.SIGNAGE_CONFIG = {
  apiUrl: "https://sse.rit.edu/api/event", // set to "" to use only manual events
  server: "", // companion server, e.g. "http://192.168.1.50:8080": events, updates, telemetry. "" = off
  updateMinutes: 2, // how often to ask the server for a new version of the page
  telemetryMinutes: 5, // how often to report to the server
  refreshMinutes: 10, // how often to re-fetch the API
  timeZone: "America/New_York", // times are shown in this zone, whatever the Pi's clock zone is
  maxEvents: 3, // cards on screen
  cardHeight: "full", // "fit": each card ends below its text; "full": every card runs to the bottom like the original design
  liveMaxHours: 5, // how long an event stays "Happening Now!" (API has no end time);
  // ends earlier if another event starts first. Per-event durationHours overrides both.
  hideAfterDays: 14, // don't show events further out than this

  title: "Events",
  // tagline: "Here's our event schedule for the week!", // top-right text; uncomment to show it
  logo: "assets/sse-mark.svg", // top-left logo (png/svg), "" to hide
  // Dated specials on the events page (inside TV shows it too). "MM-DD" in timeZone, applies for the whole day.
  specialDays: {
    "11-10": { image: "assets/WreckEdmundFitzgerald.jpg" },
    "04-01": { logo: "assets/sse-logo-april-fools.svg" }, // April Fools: the hand-drawn cube for the whole day
  },
  textColor: "", // title + tagline color on events.html; "" = white
  // Seasons: the switch happens on these dates, in timeZone. "start" is MM-DD. A season lasts until the next one
  // starts; the last one runs past New Year. Default: four equal seasons of 91 days (summer 92), starting fall on Aug 25.
  // background: the events page (the "special" art, where there is one). gradient: every other screen, always.
  // textColor / maxEvents / extraCardDays (events page only): optional. extraCardDays: with 2 cards up, a 3rd (or later)
  // card only shows if it starts within that many days.
  // Empty the list to use the single `background` below on the events page; other screens then use a plain gradient.
  seasons: [
    {
      name: "spring",
      start: "02-23",
      background: "url(assets/backgrounds/spring-gradient.png) center / cover",
      gradient: "url(assets/backgrounds/spring-gradient.png) center / cover",
      textColor: "#111",
    },
    {
      name: "summer",
      start: "05-25",
      background: "url(assets/backgrounds/summer-gradient.png) center / cover",
      gradient: "url(assets/backgrounds/summer-gradient.png) center / cover",
      textColor: "#111",
    },
    {
      name: "fall",
      start: "08-25",
      background: "url(assets/backgrounds/fall-special.png) center / cover",
      gradient: "url(assets/backgrounds/fall-gradient.png) center / cover",
      textColor: "#111",
      extraCardDays: 7,
    }, // tree on the right: a 3rd card only if it starts within a week
    {
      name: "winter",
      start: "11-24",
      background: "url(assets/backgrounds/winter-gradient.png) center / cover",
      gradient: "url(assets/backgrounds/winter-gradient.png) center / cover",
      textColor: "#111",
    },
  ],
  // Used only when seasons is empty. Backgrounds live in assets/backgrounds/. Uncomment one (and its textColor/maxEvents if given):
  background: "url(assets/backgrounds/spring-special.png) center top / cover", // the original Events design
  // background: "url(assets/backgrounds/spring-gradient.png) center / cover", textColor: "#111",
  // background: "url(assets/backgrounds/summer-gradient.png) center / cover", textColor: "#111",
  // background: "url(assets/backgrounds/fall-special.png) center / cover", textColor: "#111", maxEvents: 2, // tree on the right: keep 2 cards
  // background: "url(assets/backgrounds/fall-gradient.png) center / cover", textColor: "#111",
  // background: "url(assets/backgrounds/winter-gradient.png) center / cover", textColor: "#111",

  // Defaults for every card; rules and overrides below win over these.
  defaults: {
    presenter: "SSE",
    headerBackground: "linear-gradient(180deg, #8ab4ff, #3b6fe0)",
    logo: "assets/calendar.svg",
  },

  // Applied to API events whose title matches (case-insensitive regex). Later rules win.
  // Use these for recurring events, since API ids change every week.
  rules: [
    { match: "officer", hide: true },
    {
      match: "general meeting",
      headerBackground: "linear-gradient(180deg, #8ab4ff, #3b6fe0)",
      logo: "assets/server.svg", // the computer icon from the original design
      description: "Keep up to date on general SSE info.",
    },
    {
      match: "powerpoint karaoke",
      headerBackground: "linear-gradient(180deg, #ffc08a, #ff6a00)",
      logo: "assets/presentation.svg",
      infoImage: "assets/ppk-form-qr.svg", // QR for https://forms.gle/4p3kuSGLALsGf8wq6
      infoCaption: "Submit your PPK Presentations here:", // above the QR
      infoLink: "https://forms.gle/4p3kuSGLALsGf8wq6", // below the QR, small
    },
  ],

  // Per-event overrides keyed by API event id (find ids at the apiUrl). Same fields as rules.
  // Fields: title, presenter, description, location, start, durationHours, headerBackground, logo, hide,
  //         qrUrl (link for the QR on qr.html; default is the event's check-in page if attendance is on)
  //         infoImage (PNG/SVG under the description, e.g. a form's QR; any URL, a file in assets/, or the server's /media/...),
  //         infoCaption (bold text above that image), infoLink (small text below it, e.g. the form's URL)
  overrides: {
    // "lol93bcj8ngjv3tet84aefroks": { presenter: "Jakob Lockwood", durationHours: 2 },
  },

  // Events not in the API. "start" is any date string JS can parse (include the offset).
  manualEvents: [
    {
      title: "APL Talk",
      presenter: "Jakob Lockwood",
      start: "2026-12-03T18:30:00-05:00",
      location: "GOL-1670",
      description: "APL is a strange programming language, find out more!",
      headerBackground: "linear-gradient(180deg, #8cff86, #33ff00)",
      logo: "assets/apl.png",
    },
    // { title: "APL Talk", presenter: "Jakob Lockwood", start: "2026-12-10T18:30:00-05:00",
    //   location: "GOL-1670", description: "APL is a strange programming language, find out more!",
    //   headerBackground: "linear-gradient(180deg, #8cff8c, #2ee62e)", logo: "assets/apl.png" },
  ],
};
