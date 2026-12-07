// QR code as an SVG string with the SSE mark centered on it. Needs qrcode.js loaded first.
// Error level H so the covered center (about 22% of the width) still scans.
window.qrSvgWithMark = (url) => {
  const qr = qrcode(0, "H");
  qr.addData(url);
  qr.make();
  const n = qr.getModuleCount(), s = n * 0.22, at = (n - s) / 2;
  return qr.createSvgTag({ cellSize: 1, margin: 0, scalable: true }).replace("</svg>",
    `<rect x="${at - 0.5}" y="${at - 0.5}" width="${s + 1}" height="${s + 1}" fill="#fff"/>` +
    `<image href="assets/sse-mark.svg" x="${at}" y="${at}" width="${s}" height="${s}"/></svg>`);
};
