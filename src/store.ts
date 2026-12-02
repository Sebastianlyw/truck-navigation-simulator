import { create } from 'zustand';
import { Engine, type Snapshot } from './simulation/engine';
import { alternateRoute, mainRoute, type Scenario } from './domain/route';
export const engine = new Engine();
export type Camera = 'follow' | 'north' | 'heading' | 'free';
type Store = {
  snapshot: Snapshot;
  scenario: Scenario;
  alternate: boolean;
  height: number;
  weight: number;
  rate: number;
  showGps: boolean;
  poseMode: 'truth' | 'matched';
  camera: Camera;
  light: boolean;
  ready: boolean;
  error: string;
  /** Copy the engine's mutable state into the store for React (the engine itself is authoritative). */
  publish: () => void;
  choose: (scenario: Scenario, alternate?: boolean) => void;
  /** Seek is a deterministic replay from zero; requests are coalesced to at most one replay per frame. */
  seek: (fraction: number) => void;
  setRate: (rate: number) => void;
};
let pendingSeek: number | undefined;
export const useLab = create<Store>((set, get) => ({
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
    pendingSeek = undefined;
    engine.route = alternate ? alternateRoute : mainRoute;
    engine.scenario = scenario;
    engine.reset();
    set({ scenario, alternate, snapshot: { ...engine.state } });
  },
  seek: (fraction) => {
    if (pendingSeek === undefined)
      requestAnimationFrame(() => {
        if (pendingSeek === undefined) return;
        engine.seek(pendingSeek);
        pendingSeek = undefined;
        get().publish();
      });
    pendingSeek = fraction;
  },
  setRate: (rate) => {
    engine.rate = rate;
    set({ rate });
  },
}));
