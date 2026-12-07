// QR code as an SVG string with the SSE mark cut into the middle. Needs qrcode.js loaded first.
// The modules are removed in the mark's own outline plus a small gap, so the logo sits in the code instead of on a plate.
// Error level H so the covered center still scans.
// shortcut: mark copied from assets/sse-mark.svg, update both if the mark changes.
const SSE_MARK_VB = "39.76 133.315 102.489 101.759";
const SSE_MARK = [
  [
    "#426E8C",
    "M39.76 215.876L39.76 203.767 79.789 218.863 79.789 206.474 39.76 191.299 39.76 154.288 89.664 173.18 89.664 185.476 49.685 170.395 49.69 182.789 89.664 197.905 89.664 235.074 39.76 215.876z",
  ],
  [
    "#5289AF",
    "M142.249 166.662L101.94 181.547 101.94 193.986 122.095 186.689 122.095 198.797 101.905 206.602 101.905 218.74 142.249 203.915 142.249 215.871 91.7 235.074 91.7 173.131 142.249 154.278 142.249 166.662z",
  ],
  [
    "#86ACC7",
    "M40.756 152.232L90.704 133.315 101.003 137.16 61.098 152.232 70.88 155.939 111.007 140.823 141.273 152.217 90.66 171.154 80.844 167.372 120.842 152.237 111.209 148.465 70.747 163.571 40.756 152.232z",
  ],
];
window.qrSvgWithMark = (url) => {
  const qr = qrcode(0, "H");
  qr.addData(url);
  qr.make();
  const n = qr.getModuleCount(),
    s = n * 0.24,
    at = (n - s) / 2; // logo is s modules wide, centered
  const gap = 0.8 * (102.489 / s); // knockout reaches 0.8 module past the mark, in the mark's units
  const cut = SSE_MARK.map(([, d]) => `<path d="${d}"/>`).join("");
  const art = SSE_MARK.map(([c, d]) => `<path fill="${c}" d="${d}"/>`).join("");
  const logo =
    `<svg x="${at}" y="${at}" width="${s}" height="${s}" viewBox="${SSE_MARK_VB}">` +
    `<g fill="#fff" stroke="#fff" stroke-width="${2 * gap}" stroke-linejoin="round">${cut}</g>${art}</svg>`;
  return qr
    .createSvgTag({ cellSize: 1, margin: 0, scalable: true })
    .replace("</svg>", logo + "</svg>");
};
