import { describe, it, expect } from 'vitest';
import { Engine } from '../src/simulation/engine';
import {
  mainRoute,
  alternateRoute,
  routeOf,
  sample,
  offset,
  origin,
  angleDelta,
  match,
  meters,
  restriction,
  maneuver,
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
describe('synthetic restrictions', () => {
  it('checks height and weight within lookahead', () => {
    expect(restriction(4.2, 16000, 100)).toBe('warning');
    expect(restriction(3.5, 16000, 100)).toBe('clear');
    expect(restriction(3.5, 24000, 100)).toBe('warning');
  });
  it('does not alert after passing and keeps unknown coverage unknown', () => {
    expect(restriction(4.2, 16000, 700)).toBe('clear');
    expect(restriction(NaN, 16000, 100)).toBe('unknown');
    expect(restriction(3.5, 16000, 100, true)).toBe('unknown');
  });
});
