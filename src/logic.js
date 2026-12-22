// The page's decisions, with no DOM: tested in test/logic.test.mjs.

/** A random poem not viewed yet and not the present one; when all are viewed, any other. */
export function unviewed(all, viewed, now, rnd = Math.random) {
  const others = all.filter((s) => s !== now), fresh = others.filter((s) => !viewed.includes(s));
  const from = fresh.length ? fresh : others;
  return from[Math.floor(rnd() * from.length)];
}

/** The poem n places on, round the ends. */
export const step = (all, now, n) => all[(all.indexOf(now) + n + all.length) % all.length];

/** The strokes of a "Mx yl dx dy …" path, as absolute points with their running length. */
export function polylines(d) {
  return d.split("M").slice(1).map((part) => {
    const n = part.match(/-?\d+/g).map(Number);
    let [x, y] = n, length = 0;
    const pts = [[x, y, 0]];
    for (let i = 2; i < n.length; i += 2) {
      x += n[i]; y += n[i + 1];
      length += Math.hypot(n[i], n[i + 1]);
      pts.push([x, y, length]);
    }
    return { pts, length };
  });
}

/** The path with only its first `at` units of line drawn. */
export function reveal(strokes, at) {
  let out = "";
  for (const { pts, length } of strokes) {
    if (at <= 0) break;
    out += `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) {
      const [x, y, l] = pts[i], [px, py, pl] = pts[i - 1];
      if (l <= at) { out += `L${x} ${y}`; continue; }
      const t = (at - pl) / (l - pl);
      out += `L${px + (x - px) * t} ${py + (y - py) * t}`;
      break;
    }
    at -= length;
  }
  return out;
}
