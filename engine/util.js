/** Piecewise-linear lookup: curve = [[x, y], ...] sorted by x. */
export function curve(points, x) {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i], [x0, y0] = points[i - 1];
    if (x <= x1) return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
  }
  return points.at(-1)[1];
}
export const SLOTS = ['morning', 'afternoon', 'evening', 'night'];
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

/** Seeded random numbers, with the seed kept in the save. */
export function makeRandom(state) {
  const r = () => {
    let t = state.seed = (state.seed + 0x6D2B79F5) | 0;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  r.range = (a, b) => a + (b - a) * r();
  r.int = (a, b) => Math.floor(r.range(a, b + 1));
  r.pick = a => a[Math.floor(r() * a.length)];
  r.normal = () => (r() + r() + r() + r() + r() + r() - 3) / 0.7071;
  return r;
}
