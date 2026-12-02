# Truck Navigation Lab

An interactive, browser-only heavy vehicle navigation demonstrator built with React, strict TypeScript, MapLibre GL JS, Three.js and Zustand.

Live app: https://sebastianlyw.github.io/truck-navigation-simulator/

SebLab integration: https://sebastianlyw.github.io/#/projects/truck-navigation-simulator

## Run and verify

Node 24 LTS is pinned in .nvmrc. Install with npm ci, then npm run dev. Vite serves /truck-navigation-simulator/.

    npm run lint
    npm run typecheck
    npm test
    npm run build
    npx playwright install chromium
    npm run test:e2e

CI installs Chromium with Linux system dependencies. Browser tests exercise the production build under the actual Pages repository subpath. The lockfile pins dependency versions. npm audit reported zero vulnerabilities at initial installation.

## Implemented

- Procedural, meter-scaled truck shares MapLibre's WebGL2 context. Mercator projection, correct compass heading basis, synthetic extruded buildings.
- Local authored GeoJSON road network near Brisbane coordinates, requiring no tiles, fonts, API keys, location permission or remote data service.
- Fixed 60 Hz simulation; 10 Hz HUD; seeded 2 Hz GPS. Play/pause/reset, deterministic seek, 0.5/1/2/4x speed, end-of-route stop, pause on tab hiding.
- Route-aware local metric projection and continuity/heading scoring. Raw and matched GPS display, truth/matched render selection.
- Four scenarios: normal, 20 m noise, signal loss (18–31 simulation seconds), physical excursion to the left of the direction of travel (16–44 seconds). Three-second stale detection and off-route hysteresis.
- 2D north, 3D heading, follow, and free orbit. Manual gestures release camera control. Light/dark styles restore owned layers.
- Synthetic 3.8 m / 18 t clearance checkpoint, configurable truck profiles, and a preset western bypass. Bypass coverage stays unknown. Route switches deliberately reset the session.
- Keyboard-accessible native controls, responsive settings drawer, visible simulation disclosure and local-data attribution.
- Static GitHub Pages release, plus a link-based SebLab project registry entry.

## Architecture

src/domain holds pure route validation, geometry, matching, guidance, the shared speed profile and data-driven restriction checkpoints. src/simulation owns authoritative motion, simulation time and seeded GPS. src/store publishes UI snapshots. src/clock.ts is the single animation clock. src/map owns MapLibre lifecycle, local style fixtures and the procedural Three.js layer. React panels in src/ui subscribe only to the fields they render, and the map chunk is lazy-loaded; simulation continues to work if WebGL cannot initialize.

Three.js receives MapLibre's canvas/context and projection matrix; it resets its state and never clears or destroys MapLibre's context. Geometry and materials are disposed on removal. MapLibre 6's module worker is bundled explicitly with Vite's worker URL import, so it works under the Pages subdirectory.

Distances are meters, weight is kilograms, velocity is m/s, coordinates are WGS84 longitude/latitude. Turf supplies geodesic segment lengths; local equirectangular projection is limited to this short urban fixture. Seek replays the deterministic engine from zero rather than approximating state.

## Data provenance and limits

All map geometry, routes, building footprints, names, truck mesh and restriction fixtures are authored synthetic demonstration content, created 2026-12-02. The anchor is near central Brisbane; the geometry is NOT a surveyed Brisbane road dataset. No actual bridge limits, legal truck permissions, real traffic, routing provider, GPS feed, terrain or third-party models are included. Main and bypass geometry are defined in src/domain/route.ts; map fixtures in src/map/style.ts.

The original technical specification describes a larger proposed product. This release is its local simulation vertical slice, not full acceptance of every proposed feature. Real road fixtures/provenance validation, external map adapters, server routing, checkpoint acceleration, delayed/out-of-order GPS ingestion, physically modelled turning (corners are a fixed 12 m Bézier rounding) and iOS/Safari qualification remain future work. Map matching is a route-only heuristic, not a road-network HMM. The 13 m model is fixed geometry; profile height/weight settings affect rule checks only. ETA integrates the scenario speed profile, excludes acceleration, and is unavailable with stale GPS or when stopped.

No PWA/service worker is installed: the app needs its initial static assets, but then needs no external network service. WebGL2 is required for the 3D map; error UI offers map reload, while controls/telemetry remain available.

## Validation

See docs/verification.md for measured checks and limitations. Automated tests do not certify navigation safety or cross-device graphics performance.

## Deployment and rollback

GitHub Actions verifies main/PR changes, builds dist, then deploys main to the github-pages environment with job-scoped Pages/OIDC permissions. Pages build source is GitHub Actions. No secret is embedded in the app. All assets and the worker resolve through Vite's /truck-navigation-simulator/ base.

SebLab remains an independent Angular deployment. Its public/projects.json links to this URL without importing the React or WebGL runtime. Revert a release commit and push main to roll back.

Technical references:

- https://maplibre.org/maplibre-gl-js/docs/API/interfaces/CustomLayerInterface/
- https://maplibre.org/maplibre-gl-js/docs/guides/v5-to-v6-migration-guide/
- https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages

Dependency licenses are retained in installed package distributions. MapLibre is BSD-3-Clause; Three.js, React, Zustand, Turf and Vite use MIT licenses. This repository contains no third-party map imagery or model assets.
