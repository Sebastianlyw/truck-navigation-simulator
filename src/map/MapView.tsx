import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useRef } from 'react';
import { Map, setWorkerUrl, NavigationControl, AttributionControl, GeoJSONSource, Marker } from 'maplibre-gl';
import { TruckLayer } from './truck';
import { style, line, collection } from './style';
import { engine, useLab, type Camera } from '../store';
import { onFrame } from '../clock';
import { angleDelta, checkpointsOn, offset, sample, type LngLat, type Pose } from '../domain/route';
setWorkerUrl(workerUrl);
const CAMERA_OMEGA = 2.5, // camera bearing spring stiffness (1/s)
  MAX_TURN_RATE = 75, // camera turn-rate cap (deg/s)
  FOLLOW_LOOKAHEAD = 55, // m ahead of the truck in follow mode
  OVERLAY_INTERVAL = 100; // ms between GPS / traveled-line source updates
const lookAhead = (position: LngLat, bearing: number, distance: number) =>
  offset(position, Math.sin((bearing * Math.PI) / 180) * distance, Math.cos((bearing * Math.PI) / 180) * distance);
const cameraBearing = (camera: Camera, pose: Pose) => (camera === 'north' ? 0 : pose.heading);

export function MapView() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    let map: Map;
    let overlayAt = 0,
      loaded = false,
      disposed = false,
      lastSequence = -1,
      lastProgress = -1,
      bearingVelocity = 0;
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const pose = (): Pose => {
      const state = useLab.getState(),
        s = engine.state;
      return state.poseMode === 'truth'
        ? s.pose
        : { ...s.raw, position: s.nav === 'offRoute' ? s.raw.position : s.matched.position };
    };
    try {
      map = new Map({
        container: ref.current,
        style: style(useLab.getState().light),
        center: offset(engine.state.pose.position, 0, 75),
        zoom: 18,
        pitch: 58,
        bearing: 0,
        maxPitch: 70,
        attributionControl: false,
        canvasContextAttributes: { antialias: true },
        pixelRatio: Math.min(devicePixelRatio, 2),
      });
    } catch (e) {
      useLab.setState({
        error: 'WebGL could not start. Navigation controls and telemetry remain available. ' + String(e),
      });
      return;
    }
    map.addControl(new NavigationControl({ visualizePitch: true }), 'bottom-right');
    map.addControl(new AttributionControl({ compact: false }), 'bottom-left');
    const marker = (text: string, cls: string) => {
      const el = document.createElement('span');
      el.className = cls;
      el.textContent = text;
      return new Marker({ element: el, offset: [65, -10] });
    };
    const start = marker('DEPOT', 'map-label').setLngLat(engine.route.points[0]).addTo(map);
    const end = marker('DISTRIBUTION HUB', 'map-label').setLngLat(engine.route.points.at(-1)!).addTo(map);
    // Restriction labels follow the fixture: shown only for checkpoints on the current, surveyed route.
    let restrictionMarkers: Marker[] = [];
    const placeRestrictions = () => {
      restrictionMarkers.forEach((m) => m.remove());
      restrictionMarkers = (engine.route.surveyed ? checkpointsOn(engine.route) : []).map(({ checkpoint }) =>
        marker(
          `${checkpoint.maxHeight} m · ${checkpoint.maxWeight / 1000} t · SIMULATED`,
          'map-label restriction-label',
        )
          .setLngLat(checkpoint.position)
          .addTo(map),
      );
    };
    placeRestrictions();
    function install() {
      if (disposed) return;
      map.addSource('route', { type: 'geojson', data: line(engine.route.points) });
      map.addLayer({
        id: 'route-halo',
        type: 'line',
        source: 'route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#172b1c', 'line-width': 14 },
      });
      map.addLayer({
        id: 'route',
        type: 'line',
        source: 'route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#d5fa4a', 'line-width': 7 },
      });
      map.addSource('traveled', { type: 'geojson', data: line([engine.route.points[0], engine.route.points[0]]) });
      map.addLayer({
        id: 'traveled',
        type: 'line',
        source: 'traveled',
        paint: { 'line-color': '#6f9591', 'line-width': 5 },
      });
      map.addSource('gps', { type: 'geojson', data: collection([]) });
      map.addLayer({
        id: 'gps',
        type: 'circle',
        source: 'gps',
        layout: { visibility: useLab.getState().showGps ? 'visible' : 'none' },
        paint: {
          'circle-radius': 6,
          'circle-color': ['match', ['get', 'kind'], 'raw', '#f6a463', '#63ccff'],
          'circle-stroke-width': 2,
          'circle-stroke-color': '#14222b',
        },
      });
      map.addLayer(new TruckLayer(pose));
      loaded = true;
      lastSequence = -1;
      lastProgress = -1;
      useLab.setState({ ready: true, error: '' });
    }
    map.on('style.load', install);
    const free = (e: { originalEvent?: Event }) => {
      if (e.originalEvent) useLab.setState({ camera: 'free' });
    };
    map.on('dragstart', free);
    map.on('rotatestart', free);
    map.on('zoomstart', free);
    map.on('error', (event) => {
      useLab.setState({ error: 'Map rendering was interrupted: ' + event.error.message });
    });
    const lost = (e: Event) => {
      e.preventDefault();
      engine.pause();
      useLab.getState().publish();
      useLab.setState({ error: 'Graphics context lost. Reload the map to recover.' });
    };
    const restored = () => {
      useLab.setState({ error: '' });
      map.triggerRepaint();
    };
    map.getCanvas().addEventListener('webglcontextlost', lost);
    map.getCanvas().addEventListener('webglcontextrestored', restored);
    const resize = new ResizeObserver(() => map.resize());
    resize.observe(ref.current);
    const unsubscribe = useLab.subscribe((state, prev) => {
      const jumped =
        Math.abs(state.snapshot.progress - prev.snapshot.progress) > 30 ||
        (state.snapshot.progress === 0 && prev.snapshot.progress > 0);
      if (jumped) {
        if (state.camera !== 'free') {
          const p = pose(),
            bearing = cameraBearing(state.camera, p);
          bearingVelocity = 0;
          map.jumpTo({
            center: lookAhead(p.position, bearing, state.camera === 'follow' ? FOLLOW_LOOKAHEAD : 0),
            bearing,
          });
        }
        map.triggerRepaint();
      }
      if (state.light !== prev.light) {
        loaded = false;
        useLab.setState({ ready: false });
        map.setStyle(style(state.light));
      }
      if (state.alternate !== prev.alternate || state.scenario !== prev.scenario) {
        if (loaded) (map.getSource('route') as GeoJSONSource)?.setData(line(engine.route.points));
        lastSequence = -1;
        lastProgress = -1;
        placeRestrictions();
      }
      if (state.camera !== prev.camera && state.camera !== 'free')
        map.jumpTo({ pitch: state.camera === 'north' ? 0 : 58, zoom: state.camera === 'north' ? 16.2 : 18 });
      if (state.showGps !== prev.showGps && loaded)
        map.setLayoutProperty('gps', 'visibility', state.showGps ? 'visible' : 'none');
    });
    function updateOverlays() {
      const s = engine.state;
      if (s.sequence !== lastSequence || s.progress < lastProgress) {
        const points =
          s.gps === 'lost'
            ? []
            : [
                {
                  type: 'Feature' as const,
                  properties: { kind: 'raw' },
                  geometry: { type: 'Point' as const, coordinates: s.raw.position },
                },
                {
                  type: 'Feature' as const,
                  properties: { kind: 'matched' },
                  geometry: { type: 'Point' as const, coordinates: s.matched.position },
                },
              ];
        (map.getSource('gps') as GeoJSONSource)?.setData(collection(points));
        lastSequence = s.sequence;
      }
      if (Math.abs(s.progress - lastProgress) > 1 || s.progress === 0) {
        const p = sample(engine.route, s.progress);
        (map.getSource('traveled') as GeoJSONSource)?.setData(
          line([...engine.route.points.slice(0, p.segment + 1), p.position]),
        );
        lastProgress = s.progress;
      }
    }
    function updateCamera(camera: Camera, dt: number) {
      const p = pose(),
        target = cameraBearing(camera, p),
        reduced = reducedMotion.matches;
      // Critically damped spring with a turn-rate cap: the bearing eases in and out instead of snapping
      // when the heading steps (2 Hz GPS heading in matched mode, seeks, camera mode changes).
      let bearing = map.getBearing();
      if (reduced) {
        bearing = target;
        bearingVelocity = 0;
      } else
        for (let rest = dt; rest > 1e-6; rest -= 1 / 60) {
          const h = Math.min(rest, 1 / 60);
          bearingVelocity += (CAMERA_OMEGA ** 2 * angleDelta(bearing, target) - 2 * CAMERA_OMEGA * bearingVelocity) * h;
          bearingVelocity = Math.max(-MAX_TURN_RATE, Math.min(MAX_TURN_RATE, bearingVelocity));
          bearing += bearingVelocity * h;
        }
      // Look ahead along the smoothed camera bearing, so the center does not swing sideways at a turn.
      const center = lookAhead(p.position, bearing, camera === 'follow' ? FOLLOW_LOOKAHEAD : 0);
      const a = reduced ? 1 : 1 - Math.exp(-dt / 0.3),
        c = map.getCenter();
      map.jumpTo({ center: [c.lng + (center[0] - c.lng) * a, c.lat + (center[1] - c.lat) * a], bearing });
    }
    const stopFrames = onFrame((now, dt) => {
      if (disposed || !loaded) return;
      if (now - overlayAt > OVERLAY_INTERVAL) {
        overlayAt = now;
        updateOverlays();
      }
      const camera = useLab.getState().camera;
      if (camera !== 'free') updateCamera(camera, dt);
      else bearingVelocity = 0;
      if (engine.state.status === 'running') map.triggerRepaint();
    });
    return () => {
      disposed = true;
      stopFrames();
      unsubscribe();
      resize.disconnect();
      map.getCanvas().removeEventListener('webglcontextlost', lost);
      map.getCanvas().removeEventListener('webglcontextrestored', restored);
      start.remove();
      end.remove();
      restrictionMarkers.forEach((m) => m.remove());
      map.remove();
      useLab.setState({ ready: false });
    };
  }, []);
  return <div ref={ref} className="map" role="region" aria-label="Interactive 3D synthetic road map" />;
}
