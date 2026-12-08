// Click-through maths for main.js pollCursor: pt and b (window bounds) in screen DIP, rects [x, y, w, h] window-relative.
exports.inside = (rects, pt, b) => rects.some(([x, y, w, h]) => pt.x >= b.x + x && pt.x < b.x + x + w && pt.y >= b.y + y && pt.y < b.y + y + h);
// within m of a clickable rect: main polls fast only there, not over the whole (mostly empty) window
exports.near = (rects, pt, b, m) => exports.inside(rects.map(([x, y, w, h]) => [x - m, y - m, w + 2 * m, h + 2 * m]), pt, b);
