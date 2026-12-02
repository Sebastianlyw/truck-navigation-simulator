import { mainRoute, sample, offset, match, type Route, type Pose, type Scenario, type Match } from '../domain/route';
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
    const corner = this.route.cumulative.some((v) => Math.abs(v - s.progress) < 25);
    const target = corner ? 5 : 13.9;
    s.speed = Math.max(0, s.speed + Math.max(-3 * step, Math.min(1.8 * step, target - s.speed)));
    s.progress = Math.min(this.route.length, s.progress + s.speed * step);
    const p = sample(this.route, s.progress);
    // A physical lateral excursion, not a fabricated navigation warning.
    let lateral = 0,
      lateralVelocity = 0;
    if (this.scenario === 'detour' && s.time >= 16 && s.time <= 44) {
      const phase = (Math.PI * (s.time - 16)) / 28;
      lateral = 65 * Math.sin(phase);
      lateralVelocity = ((65 * Math.PI) / 28) * Math.cos(phase);
    }
    const headingRad = (p.heading * Math.PI) / 180;
    s.pose = {
      position: offset(p.position, -lateral, 0),
      heading:
        ((Math.atan2(Math.sin(headingRad) * s.speed - lateralVelocity, Math.cos(headingRad) * s.speed) * 180) /
          Math.PI +
          360) %
        360,
      speed: s.speed,
      time: s.time,
    };
    if (this.ticks % 30 === 0 && !(this.scenario === 'loss' && s.time >= 18 && s.time < 31)) {
      const accuracy = this.scenario === 'noise' ? 20 : 3;
      const index = Math.floor(this.ticks / 30);
      const raw = {
        ...s.pose,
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
      s.pose.speed = 0;
      s.status = 'completed';
      s.nav = 'arrived';
      s.matched = { position: p.position, progress: this.route.length, error: 0, confidence: 1 };
    }
  }
}
