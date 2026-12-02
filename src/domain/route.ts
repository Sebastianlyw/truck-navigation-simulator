import distance from '@turf/distance';
export type LngLat = [number, number];
export type Scenario = 'baseline' | 'noise' | 'loss' | 'detour';
export type Pose = { position: LngLat; heading: number; speed: number; time: number };
export type Route = { points: LngLat[]; cumulative: number[]; length: number };
export const origin: LngLat = [153.0251, -27.4698];
const rad = Math.PI / 180;
export function offset(p: LngLat, east: number, north: number): LngLat {
  return [p[0] + east / (111195 * Math.cos(p[1] * rad)), p[1] + north / 111195];
}
export function local(p: LngLat, anchor: LngLat): [number, number] {
  return [(p[0] - anchor[0]) * 111195 * Math.cos(anchor[1] * rad), (p[1] - anchor[1]) * 111195];
}
export function meters(a: LngLat, b: LngLat) {
  return distance(a, b, { units: 'meters' });
}
export function angleDelta(a: number, b: number) {
  return ((b - a + 540) % 360) - 180;
}
export function bearing(a: LngLat, b: LngLat) {
  const [x, y] = local(b, a);
  return (Math.atan2(x, y) / rad + 360) % 360;
}
export function routeOf(input: LngLat[]): Route {
  if (input.some((p) => p.length !== 2 || !p.every(Number.isFinite) || Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90))
    throw Error('Invalid WGS84 route');
  const points = input.filter((p, i) => !i || meters(p, input[i - 1]) > 0.01);
  if (points.length < 2) throw Error('Route requires two distinct coordinates');
  const cumulative = [0];
  for (let i = 1; i < points.length; i++) cumulative.push(cumulative[i - 1] + meters(points[i - 1], points[i]));
  return { points, cumulative, length: cumulative.at(-1)! };
}
export function sample(route: Route, value: number): { position: LngLat; heading: number; segment: number } {
  const s = Math.max(0, Math.min(value, route.length));
  let lo = 0,
    hi = route.points.length - 2;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (route.cumulative[mid] <= s) lo = mid;
    else hi = mid - 1;
  }
  const a = route.points[lo],
    b = route.points[lo + 1];
  const t = (s - route.cumulative[lo]) / (route.cumulative[lo + 1] - route.cumulative[lo]);
  return { position: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], heading: bearing(a, b), segment: lo };
}
export const mainRoute = routeOf(
  [
    [0, 0],
    [0, 260],
    [260, 260],
    [260, 580],
    [650, 580],
    [650, 920],
    [920, 920],
  ].map(([x, y]) => offset(origin, x, y)),
);
export const alternateRoute = routeOf(
  [
    [0, 0],
    [0, 260],
    [-260, 260],
    [-260, 580],
    [650, 580],
    [650, 920],
    [920, 920],
  ].map(([x, y]) => offset(origin, x, y)),
);
export function maneuver(route: Route, progress: number) {
  const next = route.cumulative.findIndex((s, i) => i > 0 && s > progress + 5);
  if (next < 0 || progress >= route.length - 3) return { instruction: 'Destination reached', distance: 0, icon: '✓' };
  if (next === route.points.length - 1)
    return { instruction: 'Arrive at distribution hub', distance: route.length - progress, icon: '◎' };
  const before = sample(route, route.cumulative[next] - 1).heading,
    after = sample(route, route.cumulative[next] + 1).heading;
  const turn = angleDelta(before, after);
  return {
    instruction: turn > 25 ? 'Turn right' : turn < -25 ? 'Turn left' : 'Continue straight',
    distance: route.cumulative[next] - progress,
    icon: turn > 25 ? '↱' : turn < -25 ? '↰' : '↑',
  };
}
export type Match = { position: LngLat; progress: number; error: number; confidence: number };
export function match(route: Route, position: LngLat, heading: number, previous: number, speed: number): Match {
  let best = { position: route.points[0], progress: 0, error: Infinity, confidence: 0 },
    score = Infinity;
  for (let i = 0; i < route.points.length - 1; i++) {
    const a = route.points[i],
      b = route.points[i + 1],
      [x, y] = local(position, a),
      [dx, dy] = local(b, a);
    const t = Math.max(0, Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy)));
    const error = Math.hypot(x - t * dx, y - t * dy),
      progress = route.cumulative[i] + t * (route.cumulative[i + 1] - route.cumulative[i]);
    const candidate =
      error +
      (speed > 2 ? Math.abs(angleDelta(heading, bearing(a, b))) * 0.07 : 0) +
      Math.max(0, Math.abs(progress - previous) - 80) * 0.4;
    if (candidate < score) {
      score = candidate;
      best = {
        position: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
        progress,
        error,
        confidence: Math.max(0, 1 - error / 60),
      };
    }
  }
  return best;
}
export function restriction(
  height: number,
  weight: number,
  progress: number,
  alternate = false,
): 'clear' | 'warning' | 'unknown' {
  if (!Number.isFinite(height) || !Number.isFinite(weight) || height <= 0 || weight <= 0) return 'unknown';
  if (alternate) return 'unknown';
  const ahead = mainRoute.cumulative[2] - progress;
  return ahead >= -10 && ahead <= 500 && (height > 3.8 || weight > 18000) ? 'warning' : 'clear';
}

// Estimate from the same route speed profile, not instantaneous vehicle speed.
export function remainingSeconds(route: Route, progress: number): number {
  let total = 0;
  for (let s = Math.max(0, progress); s < route.length; s += 5) {
    const speed = route.cumulative.some((v) => Math.abs(v - s) < 25) ? 5 : 13.9;
    total += Math.min(5, route.length - s) / speed;
  }
  return total;
}
