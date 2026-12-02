import { lazy, Suspense, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { engine, useLab } from '../store';
import { maneuver } from '../domain/route';
import { formatDistance } from './format';

// MapLibre + Three.js are most of the bundle: load them after the controls are interactive.
const MapView = lazy(() => import('../map/MapView').then((m) => ({ default: m.MapView })));

export function MapArea() {
  const [ready, error] = useLab(useShallow((s) => [s.ready, s.error] as const));
  const [mapKey, setMapKey] = useState(0);
  return (
    <div className="map-area">
      <Suspense fallback={null}>
        <MapView key={mapKey} />
      </Suspense>
      <Guidance />
      <div className="map-tag">
        <span>BRISBANE COORDINATES</span>
        <strong>Local simulation map</strong>
      </div>
      {!ready && !error && <div className="map-notice">Preparing 3D map…</div>}
      {error && (
        <div className="map-notice" role="alert">
          {error}
          <button onClick={() => setMapKey((k) => k + 1)}>Reload map</button>
        </div>
      )}
      <CameraControls />
      <Legend />
    </div>
  );
}

function Guidance() {
  const [nav, progress] = useLab(useShallow((s) => [s.snapshot.nav, s.snapshot.matched.progress] as const));
  const next = maneuver(engine.route, progress),
    unavailable = nav === 'unavailable';
  return (
    <div className="guidance">
      <span className="turn-icon">{unavailable ? '⌁' : next.icon}</span>
      <div>
        <span className="eyebrow">{unavailable ? 'GPS UNAVAILABLE' : 'NEXT MANEUVER'}</span>
        <strong>{unavailable ? 'Waiting for signal' : next.instruction}</strong>
        <span>
          {unavailable ? 'Last known location retained' : formatDistance(next.distance) + ' · synthetic corridor'}
        </span>
      </div>
    </div>
  );
}

const cameraModes = [
  ['north', '2D north'],
  ['heading', '3D heading'],
  ['follow', 'Follow'],
  ['free', 'Free orbit'],
] as const;
function CameraControls() {
  const camera = useLab((s) => s.camera);
  return (
    <div className="camera-controls" aria-label="Camera modes">
      {cameraModes.map(([mode, label]) => (
        <button key={mode} aria-pressed={camera === mode} onClick={() => useLab.setState({ camera: mode })}>
          {label}
        </button>
      ))}
    </div>
  );
}

function Legend() {
  const showGps = useLab((s) => s.showGps);
  return (
    <div className="map-legend">
      <span>
        <i className="route-key" />
        Planned route
      </span>
      {showGps && (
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
  );
}
