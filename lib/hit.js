// Click-through maths for main.js pollCursor: pt and b (window bounds) in screen DIP, rects [x, y, w, h] window-relative.
exports.inside = (rects, pt, b) => rects.some(([x, y, w, h]) => pt.x >= b.x + x && pt.x < b.x + x + w && pt.y >= b.y + y && pt.y < b.y + y + h);
exports.near = (pt, b, m) => pt.x >= b.x - m && pt.x < b.x + b.width + m && pt.y >= b.y - m && pt.y < b.y + b.height + m;
