import { describe, it, expect } from 'vitest';
import { Engine } from '../src/simulation/engine';
import {
  mainRoute,
  alternateRoute,
  routeOf,
  sample,
  drive,
  offset,
  origin,
  angleDelta,
  match,
  meters,
  restriction,
  maneuver,
  local,
  remainingSeconds,
  targetSpeed,
  checkpointsOn,
  CORNER_SPEED,
  CRUISE_SPEED,
} from '../src/domain/route';
import { modelMatrix } from '../src/map/truck';
import { Vector3 } from 'three';
import { MercatorCoordinate } from 'maplibre-gl';
function run(engine: Engine, seconds: number, hz = 60) {
  engine.play();
  for (let i = 0; i < seconds * hz; i++) engine.advance(1 / hz);
}
describe('geometry and projections', () => {
  it('rejects empty, repeated-only and malformed coordinates', () => {
    expect(() => routeOf([])).toThrow();
    expect(() => routeOf([origin, origin])).toThrow();
    expect(() =>
      routeOf([
        [NaN, 0],
        [0, 1],
      ]),
    ).toThrow();
    expect(() =>
      routeOf([
        [181, 0],
        [0, 1],
      ]),
    ).toThrow();
  });
  it('filters duplicates and samples endpoints', () => {
    const r = routeOf([origin, origin, offset(origin, 0, 100)]);
    expect(r.points).toHaveLength(2);
    expect(r.length).toBeCloseTo(100, 0);
    expect(sample(r, -1).position).toEqual(origin);
    expect(sample(r, 1000).position).toEqual(r.points[1]);
  });
  it('uses shortest heading arc', () => {
    expect(angleDelta(350, 10)).toBe(20);
    expect(angleDelta(10, 350)).toBe(-20);
  });
  it.each([0, 90, 180, 270])('truck heading %s faces correct world direction', (heading) => {
    const m = modelMatrix({ position: origin, heading, time: 0, speed: 0 });
    const center = new Vector3(0, 0, 0).applyMatrix4(m),
      front = new Vector3(0, 1, 0).applyMatrix4(m).sub(center).normalize();
    expect(front.x).toBeCloseTo(Math.sin((heading * Math.PI) / 180), 6);
    expect(front.y).toBeCloseTo(-Math.cos((heading * Math.PI) / 180), 6);
  });
  it.each([-27.4698, 51.5])('preserves meter scale at latitude %s', (lat) => {
    const m = modelMatrix({ position: [153, lat], heading: 0, time: 0, speed: 0 }),
      a = new Vector3().applyMatrix4(m),
      b = new Vector3(0, 13, 0).applyMatrix4(m);
    expect(b.distanceTo(a) / MercatorCoordinate.fromLngLat([153, lat]).meterInMercatorCoordinateUnits()).toBeCloseTo(
      13,
      5,
    );
  });
  it('turns heading continuously through corners and matches the polyline elsewhere', () => {
    let prev = drive(mainRoute, 0).heading,
      maxStep = 0;
    for (let s = 0; s <= mainRoute.length; s += 0.5) {
      const h = drive(mainRoute, s).heading;
      maxStep = Math.max(maxStep, Math.abs(angleDelta(prev, h)));
      prev = h;
    }
    expect(maxStep).toBeLessThan(5);
    expect(drive(mainRoute, mainRoute.cumulative[1]).heading).toBeCloseTo(45, 0);
    expect(drive(mainRoute, 100)).toEqual({
      position: sample(mainRoute, 100).position,
      heading: sample(mainRoute, 100).heading,
    });
    expect(meters(drive(mainRoute, mainRoute.cumulative[1]).position, mainRoute.points[1])).toBeLessThan(5);
    expect(drive(mainRoute, mainRoute.length).position).toEqual(mainRoute.points.at(-1));
  });
  it('engine heading never steps more than a few degrees per tick', () => {
    const e = new Engine();
    e.play();
    let prev = e.state.pose.heading,
      maxStep = 0;
    while (e.state.status === 'running') {
      e.advance(1 / 60);
      maxStep = Math.max(maxStep, Math.abs(angleDelta(prev, e.state.pose.heading)));
      prev = e.state.pose.heading;
    }
    expect(maxStep).toBeLessThan(2);
  });
  it('projects lateral GPS noise in meters', () => {
    const p = sample(mainRoute, 120),
      m = match(mainRoute, offset(p.position, 10, 0), 0, 115, 10);
    expect(m.error).toBeCloseTo(10, 0);
    expect(m.progress).toBeCloseTo(120, 0);
  });
  it('chooses continuity at nearby parallel routes', () => {
    const r = routeOf(
      [
        [0, 0],
        [0, 300],
        [8, 300],
        [8, 0],
      ].map(([x, y]) => offset(origin, x, y)),
    );
    const m = match(r, offset(origin, 6, 100), 0, 95, 10);
    expect(m.progress).toBeLessThan(150);
  });
  it('provides correct first turn and arrival guidance', () => {
    expect(maneuver(mainRoute, 0).instruction).toBe('Turn right');
    expect(maneuver(alternateRoute, 0).instruction).toBe('Turn left');
    expect(maneuver(mainRoute, mainRoute.length).instruction).toBe('Destination reached');
  });
});
describe('deterministic simulation', () => {
  it('gives identical truth and seeded GPS at 30/60/120 FPS', () => {
    const states = [30, 60, 120].map((hz) => {
      const e = new Engine();
      run(e, 20, hz);
      return e.state;
    });
    expect(states[0]).toEqual(states[1]);
    expect(states[1]).toEqual(states[2]);
  });
  it('freezes pause and resets all time/history', () => {
    const e = new Engine();
    run(e, 6);
    e.pause();
    const before = structuredClone(e.state);
    e.advance(100);
    expect(e.state).toEqual(before);
    e.reset();
    expect(e.state.time).toBe(0);
    expect(e.state.sequence).toBe(0);
    expect(e.state.progress).toBe(0);
  });
  it('seek deterministically replays GPS and returns to idle at zero', () => {
    const a = new Engine(mainRoute, 'noise'),
      b = new Engine(mainRoute, 'noise');
    run(a, 12);
    a.seek(0.3);
    b.seek(0.3);
    expect(a.state.raw).toEqual(b.state.raw);
    expect(a.state.progress).toBe(b.state.progress);
    a.pause();
    a.seek(0);
    expect(a.state.status).toBe('idle');
  });
  it('loses signal, retains last observation and recovers', () => {
    const e = new Engine(mainRoute, 'loss');
    run(e, 18);
    const raw = structuredClone(e.state.raw);
    run(e, 8);
    expect(e.state.gps).toBe('lost');
    expect(e.state.nav).toBe('unavailable');
    expect(e.state.raw).toEqual(raw);
    run(e, 8);
    expect(e.state.gps).toBe('good');
    expect(e.state.raw.time).toBeGreaterThan(31);
  });
  it('physically leaves route before off-route detection and recovers', () => {
    const e = new Engine(mainRoute, 'detour');
    run(e, 29);
    expect(meters(e.state.pose.position, sample(mainRoute, e.state.progress).position)).toBeGreaterThan(50);
    expect(e.state.nav).toBe('offRoute');
    run(e, 20);
    expect(e.state.nav).toBe('onRoute');
  });
  it('stops at destination with zero speed', () => {
    const e = new Engine();
    e.seek(1);
    expect(e.state.status).toBe('completed');
    expect(e.state.speed).toBe(0);
    expect(e.state.progress).toBe(mainRoute.length);
  });
  it('limits background delta and supports 4x', () => {
    const e = new Engine();
    e.rate = 4;
    e.play();
    e.advance(100);
    expect(e.state.time).toBeCloseTo(1);
  });
  it('different seeds produce different observations', () => {
    const a = new Engine(),
      b = new Engine();
    b.seed = 42;
    run(a, 3);
    run(b, 3);
    expect(a.state.raw.position).not.toEqual(b.state.raw.position);
    expect(a.state.pose).toEqual(b.state.pose);
  });
});
describe('scenario physics and shared profile', () => {
  it('ETA integrates the same speed profile the engine drives', () => {
    const e = new Engine();
    run(e, 400);
    expect(e.state.status).toBe('completed');
    // Engine time includes acceleration, which remainingSeconds deliberately excludes; they must agree within a few seconds.
    expect(Math.abs(e.state.time - remainingSeconds(mainRoute, 0))).toBeLessThan(10);
    expect(targetSpeed(mainRoute, mainRoute.cumulative[1] + 10)).toBe(CORNER_SPEED);
    expect(targetSpeed(mainRoute, 130)).toBe(CRUISE_SPEED);
  });
  it('GPS course over ground is noisy and degrades with accuracy', () => {
    const diff = (scenario: 'baseline' | 'noise') => {
      const e = new Engine(mainRoute, scenario);
      let max = 0;
      e.play();
      for (let i = 0; i < 60 * 20; i++) {
        e.advance(1 / 60);
        if (e.state.raw.time === e.state.time)
          max = Math.max(max, Math.abs(angleDelta(e.state.pose.heading, e.state.raw.heading)));
      }
      return max;
    };
    const base = diff('baseline'),
      noisy = diff('noise');
    expect(base).toBeGreaterThan(0.5);
    expect(base).toBeLessThanOrEqual(4);
    expect(noisy).toBeGreaterThan(base);
    expect(noisy).toBeLessThanOrEqual(12);
  });
  it('detour leaves perpendicular to the direction of travel, not always west', () => {
    const east = routeOf([origin, offset(origin, 3000, 0)]);
    const e = new Engine(east, 'detour');
    run(e, 30);
    const [x, y] = local(e.state.pose.position, sample(east, e.state.progress).position);
    expect(Math.abs(y)).toBeGreaterThan(50);
    expect(Math.abs(x)).toBeLessThan(1);
    expect(y).toBeGreaterThan(0); // left of eastbound travel is north
  });
});
describe('synthetic restrictions', () => {
  it('checks height and weight within lookahead', () => {
    expect(restriction(mainRoute, 4.2, 16000, 100)).toMatchObject({
      status: 'warning',
      checkpoint: { maxHeight: 3.8 },
    });
    expect(restriction(mainRoute, 3.5, 16000, 100).status).toBe('clear');
    expect(restriction(mainRoute, 3.5, 24000, 100).status).toBe('warning');
  });
  it('does not alert after passing and keeps unknown coverage unknown', () => {
    expect(restriction(mainRoute, 4.2, 16000, 700).status).toBe('clear');
    expect(restriction(mainRoute, NaN, 16000, 100).status).toBe('unknown');
    expect(restriction(alternateRoute, 3.5, 16000, 100).status).toBe('unknown');
  });
  it('derives checkpoints from fixture data, not route vertices', () => {
    expect(checkpointsOn(mainRoute).map((c) => Math.round(c.progress))).toEqual([520]);
    expect(checkpointsOn(alternateRoute)).toEqual([]);
    const extra = { id: 'low', position: offset(origin, 0, 100), maxHeight: 3, maxWeight: 40000 };
    const r = restriction(mainRoute, 3.5, 16000, 0, [extra]);
    expect(r.status).toBe('warning');
    if (r.status === 'warning') expect(r.distance).toBeCloseTo(100, 0);
  });
});
