import { create } from 'zustand';
import { Engine, type Snapshot } from './simulation/engine';
import { alternateRoute, mainRoute, type Scenario } from './domain/route';
export const engine = new Engine();
type Store = {
  snapshot: Snapshot;
  scenario: Scenario;
  alternate: boolean;
  height: number;
  weight: number;
  rate: number;
  showGps: boolean;
  poseMode: 'truth' | 'matched';
  camera: 'follow' | 'north' | 'heading' | 'free';
  light: boolean;
  ready: boolean;
  error: string;
  publish: () => void;
  choose: (scenario: Scenario, alternate?: boolean) => void;
};
export const useLab = create<Store>((set) => ({
  snapshot: { ...engine.state },
  scenario: 'baseline',
  alternate: false,
  height: 4.2,
  weight: 16000,
  rate: 1,
  showGps: true,
  poseMode: 'truth',
  camera: 'follow',
  light: false,
  ready: false,
  error: '',
  publish: () => set({ snapshot: { ...engine.state } }),
  choose: (scenario, alternate = false) => {
    engine.route = alternate ? alternateRoute : mainRoute;
    engine.scenario = scenario;
    engine.reset();
    set({ scenario, alternate, snapshot: { ...engine.state } });
  },
}));
