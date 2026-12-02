import type { Feature, FeatureCollection, LineString, Polygon } from 'geojson';
import type { StyleSpecification } from 'maplibre-gl';
import { mainRoute, alternateRoute, origin, offset, type LngLat } from '../domain/route';
export function line(points: LngLat[]): Feature<LineString> {
  return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points } };
}
export function collection(features: Feature[]): FeatureCollection {
  return { type: 'FeatureCollection', features };
}
function polygon(x: number, y: number, w: number, h: number, height: number): Feature<Polygon> {
  return {
    type: 'Feature',
    properties: { height },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [x, y],
          [x + w, y],
          [x + w, y + h],
          [x, y + h],
          [x, y],
        ].map(([a, b]) => offset(origin, a, b)),
      ],
    },
  };
}
export function style(light: boolean): StyleSpecification {
  const roads: Feature[] = [line(mainRoute.points), line(alternateRoute.points)],
    buildings: Feature[] = [];
  for (let x = -780; x <= 1560; x += 130) roads.push(line([offset(origin, x, -600), offset(origin, x, 1560)]));
  for (const y of [-520, -260, 0, 130, 260, 420, 580, 750, 920, 1100, 1300])
    roads.push(line([offset(origin, -900, y), offset(origin, 1560, y)]));
  const ys = [-520, -260, 0, 130, 260, 420, 580, 750, 920, 1100];
  for (let x = -650; x < 1300; x += 130)
    for (let i = 0; i < ys.length - 1; i++) {
      const y = ys[i];
      const h = ys[i + 1] - y;
      buildings.push(
        polygon(x + 22, y + 22, 38, h - 44, 9 + ((x / 130 + i + 8) % 5) * 5),
        polygon(x + 70, y + 25, 35, h - 50, 7 + ((i + 2) % 4) * 5),
      );
    }
  return {
    version: 8,
    projection: { type: 'mercator' },
    sources: {
      roads: {
        type: 'geojson',
        data: collection(roads),
        attribution: 'SebLab · authored synthetic map & routes · not real roads',
      },
      buildings: { type: 'geojson', data: collection(buildings) },
      park: { type: 'geojson', data: polygon(950, 280, 400, 500, 0) },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': light ? '#d9e1d9' : '#15232a' } },
      { id: 'park', type: 'fill', source: 'park', paint: { 'fill-color': light ? '#bbd4b7' : '#233d32' } },
      {
        id: 'road-case',
        type: 'line',
        source: 'roads',
        paint: { 'line-color': light ? '#b4c2bd' : '#34454d', 'line-width': 22 },
      },
      {
        id: 'roads',
        type: 'line',
        source: 'roads',
        paint: { 'line-color': light ? '#f2f1e8' : '#24343e', 'line-width': 17 },
      },
      {
        id: 'buildings',
        type: 'fill-extrusion',
        source: 'buildings',
        paint: {
          'fill-extrusion-color': light ? '#c1c9c2' : '#2b3e46',
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-opacity': 0.8,
        },
      },
    ],
  };
}
