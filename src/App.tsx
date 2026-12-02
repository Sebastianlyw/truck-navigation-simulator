import { useEffect, useState } from 'react';
import { MapView } from './map/MapView';
import { engine, useLab } from './store';
import { maneuver, restriction, remainingSeconds, type Scenario } from './domain/route';
const fmt = (m: number) => (m >= 1000 ? (m / 1000).toFixed(2) + ' km' : Math.round(m) + ' m');
export function App() {
  useEffect(() => {
    let frame = 0,
      last = performance.now(),
      published = 0;
    const tick = (now: number) => {
      engine.advance((now - last) / 1000);
      last = now;
      if (now - published >= 100) {
        useLab.getState().publish();
        published = now;
      }
      frame = requestAnimationFrame(tick);
    };
    const hidden = () => {
      if (document.hidden) {
        engine.pause();
        useLab.getState().publish();
      }
      last = performance.now();
    };
    document.addEventListener('visibilitychange', hidden);
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, []);
  const state = useLab(),
    s = state.snapshot;
  const [panel, setPanel] = useState(false),
    [mapKey, setMapKey] = useState(0);
  const next = maneuver(engine.route, s.matched.progress),
    remaining = Math.max(0, engine.route.length - s.matched.progress);
  const risk =
    s.gps === 'lost' ? 'unknown' : restriction(state.height, state.weight, s.matched.progress, state.alternate);
  const command = (fn: () => void) => {
    fn();
    state.publish();
  };
  const navText = { onRoute: 'On route', offRoute: 'Off route', arrived: 'Arrived', unavailable: 'Position stale' }[
    s.nav
  ];
  const eta =
    s.gps === 'lost' || s.speed < 1 ? '—' : Math.ceil(remainingSeconds(engine.route, s.matched.progress) / 60) + ' min';
  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="https://sebastianlyw.github.io/" aria-label="Back to SebLab">
          <span className="brand-icon">▰</span>
          <strong>
            SEB<span>LAB</span>
          </strong>
        </a>
        <div className="title">
          <h1>Truck Navigation Lab</h1>
          <span>GIS / 3D / TELEMETRY</span>
        </div>
        <span className="simulation-badge">SIMULATED</span>
        <button
          className="mobile-toggle"
          onClick={() => setPanel(!panel)}
          aria-expanded={panel}
          aria-controls="settings"
        >
          Settings
        </button>
        <button className="theme" onClick={() => useLab.setState({ light: !state.light })}>
          {state.light ? 'Dark map' : 'Light map'}
        </button>
      </header>
      <main>
        <aside id="settings" className={panel ? 'sidebar open' : 'sidebar'}>
          <div className="panel-heading">
            <span className="eyebrow">MISSION CONTROL</span>
            <button className="mobile-toggle" onClick={() => setPanel(false)}>
              Close
            </button>
          </div>
          <h2>
            Every route.
            <br />
            <span>Every signal.</span>
          </h2>
          <p className="intro">
            A heavy-vehicle navigation sandbox. Explore what happens between position and precision.
          </p>
          <section>
            <label className="eyebrow" htmlFor="scenario">
              SCENARIO
            </label>
            <select
              id="scenario"
              value={state.scenario}
              onChange={(e) => state.choose(e.target.value as Scenario, state.alternate)}
            >
              <option value="baseline">Baseline delivery</option>
              <option value="noise">Urban GPS noise</option>
              <option value="loss">GPS signal loss</option>
              <option value="detour">Off-route excursion</option>
            </select>
            <p className="hint">
              {state.scenario === 'baseline'
                ? 'Stable 2 Hz GPS · seeded 3 m noise'
                : state.scenario === 'noise'
                  ? '20 m GPS noise · route matching active'
                  : state.scenario === 'loss'
                    ? 'Signal unavailable at 18–31 s simulation time'
                    : 'Vehicle leaves route at 16–44 s simulation time'}
            </p>
          </section>
          <section className="route-card">
            <div className="waypoint">
              <span className="point start" />
              <div>
                <small>ORIGIN</small>
                <strong>City depot</strong>
              </div>
            </div>
            <div className="waypoint">
              <span className="point finish" />
              <div>
                <small>DESTINATION</small>
                <strong>Distribution hub</strong>
              </div>
            </div>
            <div className="route-meta">
              <span>{fmt(engine.route.length)}</span>
              <span>{state.alternate ? 'Western bypass' : 'Main corridor'}</span>
            </div>
            <button className="secondary full" onClick={() => state.choose(state.scenario, !state.alternate)}>
              {state.alternate ? 'Use main route' : 'Use preset bypass'}
            </button>
            <p className="hint">Route change restarts the simulation.</p>
          </section>
          <section>
            <div className="section-title">
              <h3>Vehicle profile</h3>
              <span>RIGID TRUCK</span>
            </div>
            <div className="field-row">
              <label>
                Height
                <select
                  aria-label="Height"
                  value={state.height}
                  onChange={(e) => useLab.setState({ height: Number(e.target.value) })}
                >
                  <option value="4.2">4.2 m</option>
                  <option value="3.5">3.5 m</option>
                </select>
              </label>
              <label>
                Gross weight
                <select
                  aria-label="Gross weight"
                  value={state.weight}
                  onChange={(e) => useLab.setState({ weight: Number(e.target.value) })}
                >
                  <option value="16000">16 t</option>
                  <option value="24000">24 t</option>
                </select>
              </label>
            </div>
            <div className={'risk ' + risk} role="status">
              <strong>
                {risk === 'warning'
                  ? 'Clearance conflict'
                  : risk === 'unknown'
                    ? 'Coverage unknown'
                    : 'No simulated conflict ahead'}
              </strong>
              <span>
                {risk === 'warning'
                  ? 'Ahead: 3.8 m height / 18 t weight limit'
                  : risk === 'unknown'
                    ? 'No usable restriction assessment'
                    : 'Checked against this fixture only'}
              </span>
            </div>
          </section>
          <section className="diagnostics">
            <div className="section-title">
              <h3>GPS diagnostics</h3>
              <span className={'quality ' + s.gps}>{s.gps.toUpperCase()}</span>
            </div>
            <dl>
              <div>
                <dt>Cross-track error</dt>
                <dd>{s.matched.error.toFixed(1)} m</dd>
              </div>
              <div>
                <dt>Match confidence</dt>
                <dd>
                  {Math.round(s.matched.confidence * 100)}% <small>heuristic</small>
                </dd>
              </div>
              <div>
                <dt>Observation</dt>
                <dd>#{s.sequence} · 2 Hz</dd>
              </div>
            </dl>
            <label className="check">
              <input
                type="checkbox"
                checked={state.showGps}
                onChange={(e) => useLab.setState({ showGps: e.target.checked })}
              />{' '}
              Show raw & matched GPS
            </label>
            <label className="pose-label">
              Vehicle position
              <select
                aria-label="Vehicle position"
                value={state.poseMode}
                onChange={(e) => useLab.setState({ poseMode: e.target.value as 'truth' | 'matched' })}
              >
                <option value="truth">Simulation truth</option>
                <option value="matched">GPS / matched (stale on loss)</option>
              </select>
            </label>
          </section>
          <p className="disclaimer">
            Synthetic roads, buildings and restrictions near Brisbane coordinates. Not real road data or driving
            guidance.
          </p>
        </aside>
        <div className="workspace">
          <div className="map-area">
            <MapView key={mapKey} />
            <div className="guidance">
              <span className="turn-icon">{s.nav === 'unavailable' ? '⌁' : next.icon}</span>
              <div>
                <span className="eyebrow">{s.nav === 'unavailable' ? 'GPS UNAVAILABLE' : 'NEXT MANEUVER'}</span>
                <strong>{s.nav === 'unavailable' ? 'Waiting for signal' : next.instruction}</strong>
                <span>
                  {s.nav === 'unavailable'
                    ? 'Last known location retained'
                    : fmt(next.distance) + ' · synthetic corridor'}
                </span>
              </div>
            </div>
            <div className="map-tag">
              <span>BRISBANE COORDINATES</span>
              <strong>Local simulation map</strong>
            </div>
            {!state.ready && !state.error && <div className="map-notice">Preparing 3D map…</div>}
            {state.error && (
              <div className="map-notice" role="alert">
                {state.error}
                <button onClick={() => setMapKey((k) => k + 1)}>Reload map</button>
              </div>
            )}
            <div className="camera-controls" aria-label="Camera modes">
              {(
                [
                  ['north', '2D north'],
                  ['heading', '3D heading'],
                  ['follow', 'Follow'],
                  ['free', 'Free orbit'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  aria-pressed={state.camera === mode}
                  onClick={() => useLab.setState({ camera: mode })}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="map-legend">
              <span>
                <i className="route-key" />
                Planned route
              </span>
              {state.showGps && (
                <>
                  <span>
                    <i className="raw-key" />
                    Raw GPS
                  </span>
                  <span>
                    <i className="match-key" />
                    Matched
                  </span>
                </>
              )}
            </div>
          </div>
          <section className="telemetry" aria-label="Telemetry">
            <div className="speed">
              <strong data-testid="speed">{Math.round(s.speed * 3.6)}</strong>
              <span>km/h</span>
            </div>
            <div className="metric">
              <span>REMAINING</span>
              <strong>{fmt(remaining)}</strong>
            </div>
            <div className="metric eta">
              <span>EST. TRAVEL TIME</span>
              <strong>{eta}</strong>
            </div>
            <div className="metric">
              <span>NAVIGATION</span>
              <strong className={s.nav === 'offRoute' || s.nav === 'unavailable' ? 'amber' : 'lime'}>{navText}</strong>
            </div>
            <div className="metric clock">
              <span>SIMULATION TIME</span>
              <strong data-testid="sim-time">{s.time.toFixed(1)} s</strong>
            </div>
          </section>
          <section className="playback" aria-label="Playback controls">
            <button
              className="play"
              onClick={() => command(() => (s.status === 'running' ? engine.pause() : engine.play()))}
            >
              {s.status === 'running' ? 'Pause' : 'Play'}
            </button>
            <button className="reset" onClick={() => command(() => engine.reset())}>
              Reset
            </button>
            <div className="progress">
              <label htmlFor="progress">
                Route progress <span>{Math.round((s.progress / engine.route.length) * 100)}%</span>
              </label>
              <input
                id="progress"
                type="range"
                min="0"
                max="1000"
                value={Math.round((s.progress / engine.route.length) * 1000)}
                onChange={(e) => command(() => engine.seek(Number(e.target.value) / 1000))}
              />
            </div>
            <label className="rate-label">
              Speed
              <select
                aria-label="Playback speed"
                value={state.rate}
                onChange={(e) => {
                  engine.rate = Number(e.target.value);
                  useLab.setState({ rate: engine.rate });
                }}
              >
                {[0.5, 1, 2, 4].map((v) => (
                  <option key={v} value={v}>
                    {v}×
                  </option>
                ))}
              </select>
            </label>
            <span className="status" data-testid="status">
              {s.status}
            </span>
          </section>
          <footer>
            <span>SIMULATION ONLY · NOT FOR DRIVING</span>
            <span>MapLibre + Three.js · shared WebGL</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
