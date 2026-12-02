import { engine, useLab } from './store';
// The one animation clock: advances the simulation, then runs per-frame subscribers (map/camera),
// then publishes a HUD snapshot at ~10 Hz. Hiding the tab pauses the simulation.
type FrameListener = (now: number, dt: number) => void;
const listeners = new Set<FrameListener>();
const HUD_INTERVAL = 100;
export function onFrame(listener: FrameListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function startClock(): () => void {
  let frame = 0,
    last = performance.now(),
    published = 0;
  const tick = (now: number) => {
    const dt = Math.min(Math.max((now - last) / 1000, 0), 0.25);
    last = now;
    engine.advance(dt);
    for (const listener of listeners) listener(now, dt);
    if (now - published >= HUD_INTERVAL) {
      useLab.getState().publish();
      published = now;
    }
    frame = requestAnimationFrame(tick);
  };
  const visibility = () => {
    if (document.hidden) {
      engine.pause();
      useLab.getState().publish();
    }
    last = performance.now();
  };
  document.addEventListener('visibilitychange', visibility);
  frame = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(frame);
    document.removeEventListener('visibilitychange', visibility);
  };
}
