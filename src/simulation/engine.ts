import {
  mainRoute,
  sample,
  drive,
  offset,
  match,
  targetSpeed,
  type Route,
  type Pose,
  type Scenario,
  type Match,
} from '../domain/route';
export type Snapshot = {
  time: number;
  progress: number;
  speed: number;
  pose: Pose;
  raw: Pose;
  matched: Match;
  status: 'idle' | 'running' | 'paused' | 'completed';
  gps: 'good' | 'degraded' | 'lost';
  nav: 'onRoute' | 'offRoute' | 'arrived' | 'unavailable';
  sequence: number;
  accuracy: number;
};
const step = 1 / 60;
/** Detour scenario: lateral excursion window (s) and peak offset (m). Loss scenario: GPS outage window (s). */
export const DETOUR = { start: 16, end: 44, amplitude: 65 },
  LOSS = { start: 18, end: 31 };
// Stateless seeded noise: replay and seek cannot change the random sequence.
function random(seed: number, index: number) {
  let t = (seed + Math.imul(index, 0x6d2b79f5)) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export class Engine {
  route: Route;
  scenario: Scenario;
  seed = 41;
  rate = 1;
  state: Snapshot;
  private accumulator = 0;
  private ticks = 0;
  private lastGps = 0;
  private offFor = 0;
  private goodFor = 0;
  /** Route heading when the detour began; the excursion stays perpendicular to it. */
  private detourHeading: number | undefined;
  constructor(route = mainRoute, scenario: Scenario = 'baseline') {
    this.route = route;
    this.scenario = scenario;
    this.state = this.initial();
  }
  private initial(): Snapshot {
    const p = sample(this.route, 0);
    const pose = { position: p.position, heading: p.heading, speed: 0, time: 0 };
    return {
      time: 0,
      progress: 0,
      speed: 0,
      pose,
      raw: pose,
      matched: { position: p.position, progress: 0, error: 0, confidence: 1 },
      status: 'idle',
      gps: 'good',
      nav: 'onRoute',
      sequence: 0,
      accuracy: 3,
    };
  }
  reset() {
    this.state = this.initial();
    this.accumulator = 0;
    this.ticks = 0;
    this.lastGps = 0;
    this.offFor = 0;
    this.goodFor = 0;
    this.detourHeading = undefined;
  }
  play() {
    if (this.state.status === 'completed') this.reset();
    this.state.status = 'running';
  }
  pause() {
    if (this.state.status === 'running') this.state.status = 'paused';
    this.accumulator = 0;
  }
  advance(delta: number) {
    if (this.state.status !== 'running') return;
    this.accumulator += Math.min(Math.max(delta, 0), 0.25) * this.rate;
    let count = 0;
    while (this.accumulator + 1e-10 >= step && count++ < 120 && this.state.status === 'running') {
      this.tick();
      this.accumulator -= step;
    }
  }
  seek(fraction: number) {
    const running = this.state.status === 'running';
    this.reset();
    this.state.status = 'running';
    const target = Math.max(0, Math.min(1, fraction)) * this.route.length;
    while (this.state.progress < target && this.state.status === 'running') this.tick();
    if (this.state.status === 'running') this.state.status = running ? 'running' : target === 0 ? 'idle' : 'paused';
    this.accumulator = 0;
  }
  private tick() {
    const s = this.state;
    this.ticks++;
    s.time = this.ticks * step;
    const target = targetSpeed(this.route, s.progress);
    s.speed = Math.max(0, s.speed + Math.max(-3 * step, Math.min(1.8 * step, target - s.speed)));
    s.progress = Math.min(this.route.length, s.progress + s.speed * step);
    const p = drive(this.route, s.progress);
    // A physical lateral excursion to the left of the direction of travel at departure,
    // not a fabricated navigation warning.
    let lateral = 0,
      lateralVelocity = 0,
      side = 0;
    if (this.scenario === 'detour' && s.time >= DETOUR.start && s.time <= DETOUR.end) {
      this.detourHeading ??= p.heading;
      const span = DETOUR.end - DETOUR.start,
        phase = (Math.PI * (s.time - DETOUR.start)) / span;
      lateral = DETOUR.amplitude * Math.sin(phase);
      lateralVelocity = ((DETOUR.amplitude * Math.PI) / span) * Math.cos(phase);
      side = (this.detourHeading * Math.PI) / 180;
    }
    // Left of compass heading h is (-cos h, sin h) in (east, north).
    const h = (p.heading * Math.PI) / 180,
      ve = Math.sin(h) * s.speed - Math.cos(side) * lateralVelocity,
      vn = Math.cos(h) * s.speed + Math.sin(side) * lateralVelocity;
    s.pose = {
      position: offset(p.position, -Math.cos(side) * lateral, Math.sin(side) * lateral),
      heading: ((Math.atan2(ve, vn) * 180) / Math.PI + 360) % 360,
      speed: s.speed,
      time: s.time,
    };
    if (this.ticks % 30 === 0 && !(this.scenario === 'loss' && s.time >= LOSS.start && s.time < LOSS.end)) {
      const accuracy = this.scenario === 'noise' ? 20 : 3;
      const index = Math.floor(this.ticks / 30);
      // Course over ground is noisy too; it degrades with position accuracy.
      const headingNoise = (random(this.seed ^ 0x5bd1e995, index) - 0.5) * 2 * (accuracy > 10 ? 12 : 4);
      const raw = {
        ...s.pose,
        heading: (s.pose.heading + headingNoise + 360) % 360,
        position: offset(
          s.pose.position,
          (random(this.seed, index * 2) - 0.5) * accuracy * 2,
          (random(this.seed, index * 2 + 1) - 0.5) * accuracy * 2,
        ),
      };
      s.raw = raw;
      s.sequence = index;
      s.accuracy = accuracy;
      this.lastGps = s.time;
      s.matched = match(this.route, raw.position, raw.heading, s.matched.progress, s.speed);
      if (s.matched.error > 25) {
        this.offFor += 0.5;
        this.goodFor = 0;
      } else if (s.matched.error < 12) {
        this.goodFor += 0.5;
        this.offFor = 0;
      } else {
        this.offFor = 0;
        this.goodFor = 0;
      }
      if (this.offFor >= 3) s.nav = 'offRoute';
      if (this.goodFor >= 2) s.nav = 'onRoute';
      s.gps = accuracy > 10 ? 'degraded' : 'good';
      if (s.nav === 'unavailable') s.nav = 'onRoute';
    }
    if (s.time - this.lastGps > 3) {
      s.gps = 'lost';
      s.nav = 'unavailable';
    }
    if (s.progress >= this.route.length) {
      s.speed = 0;
      s.pose = { ...s.pose, speed: 0 };
      s.status = 'completed';
      s.nav = 'arrived';
      s.matched = { position: this.route.points.at(-1)!, progress: this.route.length, error: 0, confidence: 1 };
    }
  }
}
