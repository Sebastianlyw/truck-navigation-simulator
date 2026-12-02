import { useEffect, useState } from 'react';
import { useLab } from './store';
import { startClock } from './clock';
import { Sidebar } from './ui/Sidebar';
import { MapArea } from './ui/MapArea';
import { Playback, Telemetry } from './ui/Dashboard';

// Layout only. Each panel subscribes to the store fields it renders, so the ~10 Hz HUD snapshot
// re-renders telemetry and diagnostics, not the whole app.
export function App() {
  useEffect(() => startClock(), []);
  const [panel, setPanel] = useState(false);
  return (
    <div className="app">
      <Header panel={panel} togglePanel={() => setPanel(!panel)} />
      <main>
        <Sidebar open={panel} onClose={() => setPanel(false)} />
        <div className="workspace">
          <MapArea />
          <Telemetry />
          <Playback />
          <footer>
            <span>SIMULATION ONLY · NOT FOR DRIVING</span>
            <span>MapLibre + Three.js · shared WebGL</span>
          </footer>
        </div>
      </main>
    </div>
  );
}

function Header({ panel, togglePanel }: { panel: boolean; togglePanel: () => void }) {
  const light = useLab((s) => s.light);
  return (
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
      <button className="mobile-toggle" onClick={togglePanel} aria-expanded={panel} aria-controls="settings">
        Settings
      </button>
      <button className="theme" onClick={() => useLab.setState({ light: !light })}>
        {light ? 'Dark map' : 'Light map'}
      </button>
    </header>
  );
}
