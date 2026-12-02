import { useShallow } from 'zustand/react/shallow';
import { engine, useLab } from '../store';
import { remainingSeconds } from '../domain/route';
import { formatDistance } from './format';

const navText = { onRoute: 'On route', offRoute: 'Off route', arrived: 'Arrived', unavailable: 'Position stale' };

export function Telemetry() {
  const [speed, progress, nav, gps, time] = useLab(
    useShallow(
      (s) => [s.snapshot.speed, s.snapshot.matched.progress, s.snapshot.nav, s.snapshot.gps, s.snapshot.time] as const,
    ),
  );
  const remaining = Math.max(0, engine.route.length - progress);
  const eta = gps === 'lost' || speed < 1 ? '—' : Math.ceil(remainingSeconds(engine.route, progress) / 60) + ' min';
  return (
    <section className="telemetry" aria-label="Telemetry">
      <div className="speed">
        <strong data-testid="speed">{Math.round(speed * 3.6)}</strong>
        <span>km/h</span>
      </div>
      <div className="metric">
        <span>REMAINING</span>
        <strong>{formatDistance(remaining)}</strong>
      </div>
      <div className="metric eta">
        <span>EST. TRAVEL TIME</span>
        <strong>{eta}</strong>
      </div>
      <div className="metric">
        <span>NAVIGATION</span>
        <strong className={nav === 'offRoute' || nav === 'unavailable' ? 'amber' : 'lime'}>{navText[nav]}</strong>
      </div>
      <div className="metric clock">
        <span>SIMULATION TIME</span>
        <strong data-testid="sim-time">{time.toFixed(1)} s</strong>
      </div>
    </section>
  );
}

export function Playback() {
  const [status, progress, rate, publish, seek, setRate] = useLab(
    useShallow((s) => [s.snapshot.status, s.snapshot.progress, s.rate, s.publish, s.seek, s.setRate] as const),
  );
  const command = (fn: () => void) => {
    fn();
    publish();
  };
  const fraction = progress / engine.route.length,
    percent = Math.round(fraction * 100);
  return (
    <section className="playback" aria-label="Playback controls">
      <button className="play" onClick={() => command(() => (status === 'running' ? engine.pause() : engine.play()))}>
        {status === 'running' ? 'Pause' : 'Play'}
      </button>
      <button className="reset" onClick={() => command(() => engine.reset())}>
        Reset
      </button>
      <div className="progress">
        <label htmlFor="progress">
          Route progress <span>{percent}%</span>
        </label>
        <input
          id="progress"
          type="range"
          min="0"
          max="1000"
          value={Math.round(fraction * 1000)}
          aria-valuetext={`${percent}% · ${formatDistance(Math.max(0, engine.route.length - progress))} remaining`}
          onChange={(e) => seek(Number(e.target.value) / 1000)}
        />
      </div>
      <label className="rate-label">
        Speed
        <select aria-label="Playback speed" value={rate} onChange={(e) => setRate(Number(e.target.value))}>
          {[0.5, 1, 2, 4].map((v) => (
            <option key={v} value={v}>
              {v}×
            </option>
          ))}
        </select>
      </label>
      <span className="status" data-testid="status">
        {status}
      </span>
    </section>
  );
}
