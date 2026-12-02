# Verification record — 2026-12-02

Environment: Windows, Node 24.21.0, Chromium via Playwright 1.65.1, software WebGL (ANGLE/SwiftShader). Synthetic local map, no remote tiles. Browser viewports: 1440 × 1000 and 390 × 844.

- ESLint, TypeScript strict check and Vite production build: passed.
- Vitest: 28 passed (updated after the camera/turning and review changes). Includes four compass headings; meter scale at Brisbane and London latitudes; 30/60/120 FPS deterministic equivalence; seeded noise; pause/reset/seek; stale GPS and recovery; physical deviation and hysteresis; arrival; frame-delta cap; height/weight/unknown coverage; continuous corner heading; ETA/engine speed-profile agreement; noisy GPS course; detour direction on a non-northbound route; data-driven checkpoints.
- Playwright: 4 passed in the final local run (about one minute). Covers playback and destination, profiles, noise/loss/deviation selection, alternate route reset, camera modes, truth/matched control, light/dark styles, mobile settings, and operation with all nonlocal network requests blocked.
- 20 style/reset cycles: passed without unhandled JavaScript error or map error UI. This is a functional recovery check, not a GPU-memory leak certification.
- Desktop and mobile screenshots reviewed: rendered local map and truck visible, no horizontal overflow, mobile playback/progress controls in viewport.
- Production bundle: approximately 243 kB main JS (77 kB gzip) plus a lazily loaded 1.63 MB map chunk (434 kB gzip, MapLibre + Three.js), 556 kB worker and 81 kB CSS (13 kB gzip). No chunk-size warning; no secret keys or remote runtime dependencies.
- Not measured: p95 frame time, GPU memory growth, battery consumption, ten-minute real-time soak, hardware/mobile-device frame rates. No performance target is claimed as achieved.
- Not tested: Safari/iOS, real road data/provider integration, real navigation or regulatory compliance.
