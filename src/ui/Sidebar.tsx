import { useShallow } from 'zustand/react/shallow';
import { engine, useLab } from '../store';
import { restriction, type Scenario } from '../domain/route';
import { formatDistance } from './format';

const scenarioHints: Record<Scenario, string> = {
  baseline: 'Stable 2 Hz GPS · seeded 3 m noise',
  noise: '20 m GPS noise · route matching active',
  loss: 'Signal unavailable at 18–31 s simulation time',
  detour: 'Vehicle leaves route at 16–44 s simulation time',
};

export function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <aside id="settings" className={open ? 'sidebar open' : 'sidebar'}>
      <div className="panel-heading">
        <span className="eyebrow">MISSION CONTROL</span>
        <button className="mobile-toggle" onClick={onClose}>
          Close
        </button>
      </div>
      <h2>
        Every route.
        <br />
        <span>Every signal.</span>
      </h2>
      <p className="intro">A heavy-vehicle navigation sandbox. Explore what happens between position and precision.</p>
      <ScenarioPicker />
      <RouteCard />
      <section>
        <VehicleProfile />
        <RiskCard />
      </section>
      <Diagnostics />
      <p className="disclaimer">
        Synthetic roads, buildings and restrictions near Brisbane coordinates. Not real road data or driving guidance.
      </p>
    </aside>
  );
}

function ScenarioPicker() {
  const [scenario, alternate, choose] = useLab(useShallow((s) => [s.scenario, s.alternate, s.choose] as const));
  return (
    <section>
      <label className="eyebrow" htmlFor="scenario">
        SCENARIO
      </label>
      <select id="scenario" value={scenario} onChange={(e) => choose(e.target.value as Scenario, alternate)}>
        <option value="baseline">Baseline delivery</option>
        <option value="noise">Urban GPS noise</option>
        <option value="loss">GPS signal loss</option>
        <option value="detour">Off-route excursion</option>
      </select>
      <p className="hint">{scenarioHints[scenario]}</p>
    </section>
  );
}

function RouteCard() {
  const [scenario, alternate, choose] = useLab(useShallow((s) => [s.scenario, s.alternate, s.choose] as const));
  return (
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
        <span>{formatDistance(engine.route.length)}</span>
        <span>{alternate ? 'Western bypass' : 'Main corridor'}</span>
      </div>
      <button className="secondary full" onClick={() => choose(scenario, !alternate)}>
        {alternate ? 'Use main route' : 'Use preset bypass'}
      </button>
      <p className="hint">Route change restarts the simulation.</p>
    </section>
  );
}

function VehicleProfile() {
  const [height, weight] = useLab(useShallow((s) => [s.height, s.weight] as const));
  return (
    <>
      <div className="section-title">
        <h3>Vehicle profile</h3>
        <span>RIGID TRUCK</span>
      </div>
      <div className="field-row">
        <label>
          Height
          <select
            aria-label="Height"
            value={height}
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
            value={weight}
            onChange={(e) => useLab.setState({ weight: Number(e.target.value) })}
          >
            <option value="16000">16 t</option>
            <option value="24000">24 t</option>
          </select>
        </label>
      </div>
    </>
  );
}

function RiskCard() {
  const [height, weight, gps, progress] = useLab(
    useShallow((s) => [s.height, s.weight, s.snapshot.gps, s.snapshot.matched.progress] as const),
  );
  const result = gps === 'lost' ? { status: 'unknown' as const } : restriction(engine.route, height, weight, progress);
  return (
    <div className={'risk ' + result.status} role="status">
      <strong>
        {result.status === 'warning'
          ? 'Clearance conflict'
          : result.status === 'unknown'
            ? 'Coverage unknown'
            : 'No simulated conflict ahead'}
      </strong>
      <span>
        {result.status === 'warning'
          ? `Ahead: ${result.checkpoint.maxHeight} m height / ${result.checkpoint.maxWeight / 1000} t weight limit · ${formatDistance(result.distance)}`
          : result.status === 'unknown'
            ? 'No usable restriction assessment'
            : 'Checked against this fixture only'}
      </span>
    </div>
  );
}

function Diagnostics() {
  const [gps, error, confidence, sequence, showGps, poseMode] = useLab(
    useShallow(
      (s) =>
        [
          s.snapshot.gps,
          s.snapshot.matched.error,
          s.snapshot.matched.confidence,
          s.snapshot.sequence,
          s.showGps,
          s.poseMode,
        ] as const,
    ),
  );
  return (
    <section className="diagnostics">
      <div className="section-title">
        <h3>GPS diagnostics</h3>
        <span className={'quality ' + gps}>{gps.toUpperCase()}</span>
      </div>
      <dl>
        <div>
          <dt>Cross-track error</dt>
          <dd>{error.toFixed(1)} m</dd>
        </div>
        <div>
          <dt>Match confidence</dt>
          <dd>
            {Math.round(confidence * 100)}% <small>heuristic</small>
          </dd>
        </div>
        <div>
          <dt>Observation</dt>
          <dd>#{sequence} · 2 Hz</dd>
        </div>
      </dl>
      <label className="check">
        <input type="checkbox" checked={showGps} onChange={(e) => useLab.setState({ showGps: e.target.checked })} />{' '}
        Show raw & matched GPS
      </label>
      <label className="pose-label">
        Vehicle position
        <select
          aria-label="Vehicle position"
          value={poseMode}
          onChange={(e) => useLab.setState({ poseMode: e.target.value as 'truth' | 'matched' })}
        >
          <option value="truth">Simulation truth</option>
          <option value="matched">GPS / matched (stale on loss)</option>
        </select>
      </label>
    </section>
  );
}
