import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useRef } from 'react';
import { Map, setWorkerUrl, NavigationControl, AttributionControl, GeoJSONSource, Marker } from 'maplibre-gl';
import { TruckLayer } from './truck';
import { style, line, collection } from './style';
import { engine, useLab } from '../store';
import { angleDelta, offset, sample, mainRoute, type Pose } from '../domain/route';
setWorkerUrl(workerUrl);
export function MapView() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    let map: Map;
    let frame = 0,
      last = performance.now(),
      hud = 0,
      loaded = false,
      disposed = false,
      lastSequence = -1,
      lastProgress = -1;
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
    const clearance = marker('3.8 m · SIMULATED', 'map-label restriction-label')
      .setLngLat(mainRoute.points[2])
      .addTo(map);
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
    const hidden = () => {
      if (document.hidden) {
        engine.pause();
        useLab.getState().publish();
      }
      last = performance.now();
    };
    document.addEventListener('visibilitychange', hidden);
    const unsubscribe = useLab.subscribe((state, prev) => {
      if (
        Math.abs(state.snapshot.progress - prev.snapshot.progress) > 30 ||
        (state.snapshot.progress === 0 && prev.snapshot.progress > 0)
      ) {
        if (state.camera !== 'free') {
          const p = pose();
          map.jumpTo({ center: offset(p.position, 0, 55), bearing: state.camera === 'north' ? 0 : p.heading });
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
        clearance.getElement().hidden = state.alternate;
      }
      if (state.camera !== prev.camera && state.camera !== 'free')
        map.jumpTo({ pitch: state.camera === 'north' ? 0 : 58, zoom: state.camera === 'north' ? 16.2 : 18 });
      if (state.showGps !== prev.showGps && loaded)
        map.setLayoutProperty('gps', 'visibility', state.showGps ? 'visible' : 'none');
    });
    function animate(now: number) {
      if (disposed) return;
      const dt = Math.min((now - last) / 1000, 0.25);
      last = now;
      const state = useLab.getState(),
        s = engine.state;
      if (now - hud > 100) {
        hud = now;
        if (loaded) {
          if (s.sequence !== lastSequence || s.progress < lastProgress) {
            const points =
              s.gps === 'lost' || !state.showGps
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
            const pts = [...engine.route.points.slice(0, p.segment + 1), p.position];
            (map.getSource('traveled') as GeoJSONSource)?.setData(line(pts));
            lastProgress = s.progress;
          }
        }
      }
      if (loaded && state.camera !== 'free') {
        const p = pose(),
          heading = state.camera === 'north' ? 0 : p.heading;
        const ahead = state.camera === 'follow' ? 55 : 0;
        const center = offset(
          p.position,
          Math.sin((heading * Math.PI) / 180) * ahead,
          Math.cos((heading * Math.PI) / 180) * ahead,
        );
        const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
        const a = reduced ? 1 : 1 - Math.exp(-dt / 0.3),
          c = map.getCenter();
        map.jumpTo({
          center: [c.lng + (center[0] - c.lng) * a, c.lat + (center[1] - c.lat) * a],
          bearing: map.getBearing() + angleDelta(map.getBearing(), heading) * a,
        });
      }
      if (s.status === 'running' && loaded) map.triggerRepaint();
      frame = requestAnimationFrame(animate);
    }
    frame = requestAnimationFrame(animate);
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      unsubscribe();
      resize.disconnect();
      document.removeEventListener('visibilitychange', hidden);
      map.getCanvas().removeEventListener('webglcontextlost', lost);
      map.getCanvas().removeEventListener('webglcontextrestored', restored);
      start.remove();
      end.remove();
      clearance.remove();
      map.remove();
      useLab.setState({ ready: false });
    };
  }, []);
  return <div ref={ref} className="map" role="region" aria-label="Interactive 3D synthetic road map" />;
}
