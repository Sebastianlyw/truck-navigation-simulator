# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

Node 24 is required (`.nvmrc`, `engines: >=24 <25`). Install with `npm ci`.

- `npm run dev`: Vite dev server on 127.0.0.1. The app is served under `/truck-navigation-simulator/`, not `/`.
- `npm run format` / `npm run format:check`: Prettier (config in `.prettierrc.json`, 120 columns)
- `npm run lint`: ESLint over `src tests e2e`
- `npm run typecheck`: `tsc --noEmit` (strict)
- `npm test`: Vitest, unit tests in `tests/**/*.test.ts`
  - Single test: `npx vitest run -t "<test name substring>"`
- `npm run build`: `tsc -b && vite build` into `dist/`
- `npm run test:e2e`: Playwright (Chromium, `e2e/`). It runs against the **production build**: `npm run preview` on port 4184, at the Pages subpath. Run `npm run build` first or it tests stale `dist/`. Run `npx playwright install chromium` once.
  - Single test: `npx playwright test -g "<title substring>"`
  - Chromium uses software WebGL (ANGLE/SwiftShader); one worker; 45 s timeout.

CI (`.github/workflows/pages.yml`) runs format:check → lint → typecheck → test → build → e2e on PRs and on main. A push to main deploys `dist/` to GitHub Pages.

## Architecture

A browser-only React 19 + MapLibre GL 6 + Three.js + Zustand app. There is no backend, no remote tiles and no API keys. All map data is synthetic and authored locally. Do not add network dependencies: an e2e test blocks all nonlocal requests.

Layers and data flow:

- `src/domain/route.ts`: pure functions with no React or map code. Route construction and validation (`routeOf`), arc-length `sample`, `drive` (vehicle pose with Bézier-rounded corners, used by the engine so heading never steps), `offset`/`local` metric projection around an anchor, route-only map `match`ing, `maneuver` guidance, the shared speed profile `targetSpeed` (used by both the engine and the `remainingSeconds` ETA), and `restriction` checks. Restrictions are data: the `checkpoints` fixture list is projected onto a route (`checkpointsOn`, within 5 m). A route built with `surveyed: false` (the bypass) always reports coverage `unknown`. `mainRoute`/`alternateRoute` are defined here as meter offsets from `origin`, near Brisbane.
- `src/simulation/engine.ts`: `Engine` is the authoritative simulation. It uses a fixed 60 Hz `tick()` driven by an accumulator in `advance(delta)`. Delta is capped at 0.25 s and multiplied by `rate`. GPS fixes come every 30 ticks (2 Hz). They use **stateless** seeded noise (`random(seed, index)`), so `seek()` can replay from zero deterministically. Scenario behaviour is hard-coded by simulation time: `loss` runs 18–31 s and `detour` runs 16–44 s as a lateral excursion to the left of the route heading at departure (windows are the exported `LOSS`/`DETOUR` constants). GPS course over ground (`raw.heading`) carries seeded noise too. Stale GPS triggers after 3 s, and off-route uses hysteresis (>25 m for 3 s / <12 m for 2 s). Tests assert identical results at 30/60/120 FPS, so keep all state changes inside `tick()`.
- `src/store.ts`: a single module-level `engine` instance plus the Zustand `useLab` store. The store holds UI settings and a **copied** `snapshot` of `engine.state`. The engine is mutated directly, and `publish()` copies its state into the store. UI commands follow the pattern `engine.x(); publish()`. `choose(scenario, alternate)` swaps the route and resets the engine. `seek()` coalesces slider input to one deterministic replay per animation frame.
- `src/clock.ts`: the **only** requestAnimationFrame loop. Each frame it calls `engine.advance`, then the `onFrame` subscribers (the map), then publishes to the store at about 10 Hz for the HUD. It pauses the engine on `visibilitychange`. `App` starts it.
- `src/App.tsx` + `src/ui/`: layout and panels. Each panel selects only the store fields it renders (`useShallow`), so the 10 Hz snapshot does not re-render the whole tree. `MapArea` lazy-loads `MapView` (MapLibre + Three.js are a separate ~1.6 MB chunk) and remounts it through a `key` for reload after an error.
- `src/map/MapView.tsx`: owns the MapLibre lifecycle and subscribes to the clock with `onFrame`. Camera bearing follows heading through a critically damped spring with a turn-rate cap (`CAMERA_OMEGA`, `MAX_TURN_RATE`); the follow look-ahead uses the smoothed bearing. It reads `engine.state` directly every frame instead of the throttled store, for smooth motion. It also handles camera modes (follow/north/heading/free) and switching between truth and matched pose. Style switches (light/dark) wipe sources and layers, so `install()` re-adds the owned sources, layers and the truck layer after each style load. If WebGL fails, it sets `useLab.error` and the rest of the app keeps working.
- `src/map/style.ts`: an inline local MapLibre style with synthetic road and building GeoJSON (no glyphs or tiles).
- `src/map/truck.ts`: `TruckLayer` is a MapLibre `CustomLayerInterface` that renders a procedural meter-scaled Three.js truck into **MapLibre's own WebGL2 context**. It must call `resetState()`, must never clear or destroy MapLibre's context, and must dispose geometry and materials on removal. `modelMatrix` is unit-tested against `MercatorCoordinate` for heading and scale.

Conventions:

- Units: meters, kilograms, m/s, and degrees as compass bearings. Coordinates are WGS84 `[lng, lat]`.
- The MapLibre worker is imported explicitly (`maplibre-gl-worker.mjs?worker&url` + `setWorkerUrl`) so it resolves under the Pages base path. Keep it.
- `vite.config.ts` sets `base: '/truck-navigation-simulator/'`. Any asset or URL must work under that subpath.
- Formatting is Prettier-enforced in CI; run `npm run format` before committing.
- Truck profile height and weight only affect `restriction()` checks. The 3D model has fixed geometry.
- e2e tests rely on `data-testid`s (`speed`, `sim-time`, `status`) and on accessible labels and roles (`Route progress`, `Height`, `Vehicle position`, …). Keep these stable.

`docs/verification.md` records what has and has not been measured. Update it when verification results change. The README's "Data provenance and limits" section states that everything is synthetic and lists the known gaps. Keep claims there accurate.
