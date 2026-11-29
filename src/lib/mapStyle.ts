// Paper-and-ink basemaps in the app's own colours, for two tile sources:
// a self-hosted Protomaps (v4 schema) PMTiles extract, or OpenFreeMap (OpenMapTiles schema).
import type { StyleSpecification, ExpressionSpecification, LineLayerSpecification } from 'maplibre-gl';
import { MAP } from '../config';

type Palette = typeof LIGHT;
const LIGHT = {
  bg: '#efe4cf', // paper, a touch deeper than the cards so they stand out
  water: '#a3cbc6',
  waterLabel: '#3e6e6a',
  forest: '#d2dcb6',
  grass: '#dce4c3',
  farm: '#e8e1c2',
  sand: '#f3e4be',
  residential: '#e9ddc6',
  building: '#dfd0b3',
  buildingLine: '#d0bf9f',
  minor: '#fffbf2',
  minorCase: '#d9c8a8',
  major: '#fff7e8',
  majorCase: '#d6bc94',
  motorway: '#f4d4a4',
  motorwayCase: '#c9a06a',
  path: '#c4ae89',
  rail: '#b5a68b',
  boundary: '#8a7a66',
  label: '#2b261f',
  minorLabel: '#5a5044',
  halo: '#efe4cf',
};
const DARK: Palette = {
  bg: '#16130f',
  water: '#1e3b3e',
  waterLabel: '#7fb3ae',
  forest: '#1c271c',
  grass: '#202b1f',
  farm: '#1f1c16',
  sand: '#2a2418',
  residential: '#1c1813',
  building: '#29231c',
  buildingLine: '#332b22',
  minor: '#3a332a',
  minorCase: '#16130f',
  major: '#4c4031',
  majorCase: '#16130f',
  motorway: '#6a5238',
  motorwayCase: '#16130f',
  path: '#4a4136',
  rail: '#4a4136',
  boundary: '#a89a86',
  label: '#ede2cf',
  minorLabel: '#c9bda9',
  halo: '#16130f',
};

const w = (z10: number, z16: number) => ['interpolate', ['exponential', 1.6], ['zoom'], 10, z10, 16, z16] as ExpressionSpecification;
const roundLine = { 'line-cap': 'round', 'line-join': 'round' } as const;

// ---------- Protomaps (self-hosted PMTiles) ----------

export function protomapsStyle(pmtilesUrl: string, dark: boolean): StyleSpecification {
  const c = dark ? DARK : LIGHT;
  const kind = (...k: string[]) => ['in', ['get', 'kind'], ['literal', k]] as ExpressionSpecification;
  const font = ['Noto Sans Regular'];
  // MapLibre can't shape Khmer script, so prefer English names; Vietnamese
  // streets usually have no English name and keep their own (Latin) one.
  const label = ['coalesce', ['get', 'name:en'], ['get', 'name']] as ExpressionSpecification;
  const src = { source: 'pm' };
  return {
    version: 8,
    glyphs: new URL(MAP.glyphs, location.origin).href.replace(/%7B/g, '{').replace(/%7D/g, '}'),
    sources: {
      pm: { type: 'vector', url: `pmtiles://${new URL(pmtilesUrl, location.origin).href}`, attribution: '© OpenStreetMap · Protomaps' },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': c.bg } },
      { id: 'earth', type: 'fill', ...src, 'source-layer': 'earth', paint: { 'fill-color': c.bg } },
      { id: 'farm', type: 'fill', ...src, 'source-layer': 'landuse', filter: kind('farmland', 'orchard', 'allotments'), paint: { 'fill-color': c.farm } },
      { id: 'residential', type: 'fill', ...src, 'source-layer': 'landuse', filter: kind('residential', 'neighbourhood'), paint: { 'fill-color': c.residential } },
      { id: 'forest', type: 'fill', ...src, 'source-layer': 'landcover', filter: kind('forest', 'scrub'), paint: { 'fill-color': c.forest } },
      { id: 'grass', type: 'fill', ...src, 'source-layer': 'landuse', filter: kind('park', 'forest', 'wood', 'nature_reserve', 'garden', 'grass', 'golf_course', 'cemetery', 'national_park'), paint: { 'fill-color': c.grass } },
      { id: 'sand', type: 'fill', ...src, 'source-layer': 'landuse', filter: kind('beach', 'sand'), paint: { 'fill-color': c.sand } },
      { id: 'water', type: 'fill', ...src, 'source-layer': 'water', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': c.water } },
      { id: 'water-line', type: 'line', ...src, 'source-layer': 'water', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': c.water, 'line-width': w(1, 4) } },
      { id: 'buildings', type: 'fill', ...src, 'source-layer': 'buildings', minzoom: 14, paint: { 'fill-color': c.building, 'fill-outline-color': c.buildingLine } },
      { id: 'boundaries', type: 'line', ...src, 'source-layer': 'boundaries', filter: kind('country'), paint: { 'line-color': c.boundary, 'line-width': 1.5, 'line-dasharray': [3, 2] } },
      { id: 'road-path', type: 'line', ...src, 'source-layer': 'roads', minzoom: 14, filter: kind('path'), paint: { 'line-color': c.path, 'line-width': 1.2, 'line-dasharray': [2, 1.5] } },
      { id: 'road-minor-case', type: 'line', ...src, 'source-layer': 'roads', minzoom: 12, filter: kind('minor_road', 'other'), layout: roundLine, paint: { 'line-color': c.minorCase, 'line-width': w(1.5, 10) } },
      { id: 'road-major-case', type: 'line', ...src, 'source-layer': 'roads', filter: kind('major_road'), layout: roundLine, paint: { 'line-color': c.majorCase, 'line-width': w(2.5, 14) } },
      { id: 'road-highway-case', type: 'line', ...src, 'source-layer': 'roads', filter: kind('highway'), layout: roundLine, paint: { 'line-color': c.motorwayCase, 'line-width': w(3, 15) } },
      { id: 'road-minor', type: 'line', ...src, 'source-layer': 'roads', minzoom: 12, filter: kind('minor_road', 'other'), layout: roundLine, paint: { 'line-color': c.minor, 'line-width': w(0.6, 8) } },
      { id: 'road-major', type: 'line', ...src, 'source-layer': 'roads', filter: kind('major_road'), layout: roundLine, paint: { 'line-color': c.major, 'line-width': w(1.5, 12) } },
      { id: 'road-highway', type: 'line', ...src, 'source-layer': 'roads', filter: kind('highway'), layout: roundLine, paint: { 'line-color': c.motorway, 'line-width': w(2, 13) } },
      { id: 'road-label', type: 'symbol', ...src, 'source-layer': 'roads', minzoom: 14, filter: kind('major_road', 'minor_road'), layout: { 'symbol-placement': 'line', 'text-field': label, 'text-font': font, 'text-size': 12 }, paint: { 'text-color': c.minorLabel, 'text-halo-color': c.halo, 'text-halo-width': 1.5 } },
      { id: 'place-label', type: 'symbol', ...src, 'source-layer': 'places', filter: kind('locality', 'neighbourhood', 'macrohood', 'region', 'country'), layout: { 'text-field': label, 'text-font': font, 'text-size': ['match', ['get', 'kind'], 'country', 15, 'locality', 14, 12], 'text-max-width': 8 }, paint: { 'text-color': c.label, 'text-halo-color': c.halo, 'text-halo-width': 2 } },
    ],
  };
}

// ---------- OpenFreeMap (OpenMapTiles schema) ----------

/** Through our own server (relay) or straight from OpenFreeMap (direct). */
export type OmtVia = 'relay' | 'direct';

export function openMapTilesStyle(dark: boolean, via: OmtVia = 'direct'): StyleSpecification {
  const c = dark ? DARK : LIGHT;
  const cls = (...k: string[]) => ['in', ['get', 'class'], ['literal', k]] as ExpressionSpecification;
  const line = ['==', ['geometry-type'], 'LineString'] as ExpressionSpecification;
  // name:latin keeps Vietnamese diacritics and transliterates Khmer (which MapLibre can't shape).
  const label = ['coalesce', ['get', 'name:latin'], ['get', 'name']] as ExpressionSpecification;
  const src = { source: 'omt' };
  const road = (id: string, classes: string[], color: string, width: ExpressionSpecification, minzoom = 0): LineLayerSpecification => ({
    id, type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom,
    filter: ['all', line, cls(...classes), ['!=', ['get', 'brunnel'], 'tunnel']],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': color, 'line-width': width },
  });
  return {
    version: 8,
    glyphs: via === 'relay' ? `${location.origin}${MAP.relay}?font={fontstack}&range={range}` : MAP.fallbackGlyphs,
    sources: {
      omt:
        via === 'relay'
          ? { type: 'vector', tiles: [`${location.origin}${MAP.relay}?z={z}&x={x}&y={y}`], minzoom: 0, maxzoom: 14, attribution: '© OpenStreetMap · OpenFreeMap' }
          : { type: 'vector', url: MAP.fallbackTiles, attribution: '© OpenStreetMap · OpenFreeMap' },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': c.bg } },
      { id: 'residential', type: 'fill', ...src, 'source-layer': 'landuse', filter: cls('residential', 'suburb', 'neighbourhood'), paint: { 'fill-color': c.residential } },
      { id: 'farm', type: 'fill', ...src, 'source-layer': 'landcover', filter: cls('farmland'), paint: { 'fill-color': c.farm } },
      { id: 'forest', type: 'fill', ...src, 'source-layer': 'landcover', filter: cls('wood', 'forest'), paint: { 'fill-color': c.forest } },
      { id: 'grass', type: 'fill', ...src, 'source-layer': 'landcover', filter: cls('grass', 'wetland', 'scrub'), paint: { 'fill-color': c.grass } },
      { id: 'sand', type: 'fill', ...src, 'source-layer': 'landcover', filter: cls('sand', 'beach'), paint: { 'fill-color': c.sand } },
      { id: 'park', type: 'fill', ...src, 'source-layer': 'park', paint: { 'fill-color': c.grass, 'fill-opacity': 0.8 } },
      { id: 'water', type: 'fill', ...src, 'source-layer': 'water', paint: { 'fill-color': c.water } },
      { id: 'waterway', type: 'line', ...src, 'source-layer': 'waterway', paint: { 'line-color': c.water, 'line-width': w(1, 4) } },
      { id: 'buildings', type: 'fill', ...src, 'source-layer': 'building', minzoom: 14, paint: { 'fill-color': c.building, 'fill-outline-color': c.buildingLine } },
      { id: 'boundary', type: 'line', ...src, 'source-layer': 'boundary', filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]], paint: { 'line-color': c.boundary, 'line-width': 1.5, 'line-dasharray': [3, 2] } },
      { id: 'path', type: 'line', ...src, 'source-layer': 'transportation', minzoom: 14, filter: ['all', line, cls('path', 'track')], paint: { 'line-color': c.path, 'line-width': 1.2, 'line-dasharray': [2, 1.5] } },
      { id: 'rail', type: 'line', ...src, 'source-layer': 'transportation', minzoom: 11, filter: ['all', line, cls('rail', 'transit')], paint: { 'line-color': c.rail, 'line-width': 1.5, 'line-dasharray': [3, 3] } },
      road('minor-case', ['minor', 'service', 'tertiary'], c.minorCase, w(1.5, 10), 12),
      road('major-case', ['primary', 'secondary', 'trunk'], c.majorCase, w(2.5, 14)),
      road('motorway-case', ['motorway'], c.motorwayCase, w(3, 15)),
      road('minor', ['minor', 'service', 'tertiary'], c.minor, w(0.6, 8), 12),
      road('major', ['primary', 'secondary', 'trunk'], c.major, w(1.5, 12)),
      road('motorway', ['motorway'], c.motorway, w(2, 13)),
      { id: 'water-label', type: 'symbol', ...src, 'source-layer': 'water_name', layout: { 'text-field': label, 'text-font': ['Noto Sans Italic'], 'text-size': 13, 'text-max-width': 8 }, paint: { 'text-color': c.waterLabel, 'text-halo-color': c.halo, 'text-halo-width': 1.5 } },
      { id: 'road-label', type: 'symbol', ...src, 'source-layer': 'transportation_name', minzoom: 14, layout: { 'symbol-placement': 'line', 'text-field': label, 'text-font': ['Noto Sans Regular'], 'text-size': 12 }, paint: { 'text-color': c.minorLabel, 'text-halo-color': c.halo, 'text-halo-width': 1.5 } },
      { id: 'place-label', type: 'symbol', ...src, 'source-layer': 'place', filter: cls('country', 'state', 'city', 'town', 'village', 'suburb'), layout: { 'text-field': label, 'text-font': ['match', ['get', 'class'], ['country', 'city'], ['literal', ['Noto Sans Bold']], ['literal', ['Noto Sans Regular']]], 'text-size': ['match', ['get', 'class'], 'country', 15, 'city', 15, 'town', 13, 12], 'text-max-width': 8 }, paint: { 'text-color': c.label, 'text-halo-color': c.halo, 'text-halo-width': 2 } },
    ],
  };
}

/** Plain paper map: used when no tiles are reachable, so the screen is never blank. */
export function blankStyle(dark: boolean): StyleSpecification {
  return { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': (dark ? DARK : LIGHT).bg } }] };
}

/** What happened while picking the base map; shown by /map/?debug. */
// `tiles` = base-map features drawn on screen at the last check.
export const mapDiag: { own?: string; relay?: string; openfreemap?: string; style?: 'own' | 'relay' | 'openfreemap' | 'blank'; tiles: number; errors: string[] } = {
  tiles: 0,
  errors: [],
};

/** Is the self-hosted PMTiles file there? Reads only its first bytes. */
export async function hasOwnTiles(): Promise<boolean> {
  try {
    const r = await fetch(MAP.pmtiles, { headers: { Range: 'bytes=0-6' }, credentials: 'same-origin' });
    // Read only the first chunk, in case a server ignores Range and sends the whole file.
    const reader = r.body?.getReader();
    const first = reader && (await reader.read()).value;
    reader?.cancel().catch(() => {});
    const ok = r.ok && !!first && new TextDecoder().decode(first.slice(0, 7)) === 'PMTiles';
    mapDiag.own = `${r.status}${ok ? ' PMTiles' : ''}`;
    return ok;
  } catch (e) {
    mapDiag.own = `error: ${(e as Error).message}`;
    return false;
  }
}

/** Is the tile relay on our server working? */
export async function hasRelay(): Promise<boolean> {
  try {
    const r = await fetch(`${MAP.relay}?probe=1`, { credentials: 'same-origin', cache: 'no-store' });
    const ok = r.ok && (await r.json()).ok === true;
    mapDiag.relay = String(r.status);
    return ok;
  } catch (e) {
    mapDiag.relay = `error: ${(e as Error).message}`;
    return false;
  }
}

/**
 * Pick the best available style: own PMTiles → OpenFreeMap through our server
 * → OpenFreeMap direct → blank. Tiles are cached offline by the service worker.
 */
export async function resolveStyle(dark: boolean): Promise<StyleSpecification> {
  if (await hasOwnTiles()) {
    mapDiag.style = 'own';
    return protomapsStyle(MAP.pmtiles, dark);
  }
  if (!navigator.onLine || (await hasRelay())) {
    // Offline we can't probe; the relay's tiles are what the service worker cached.
    mapDiag.style = 'relay';
    return openMapTilesStyle(dark, 'relay');
  }
  try {
    const r = await fetch(MAP.fallbackTiles);
    mapDiag.openfreemap = String(r.status);
    if (r.ok) {
      mapDiag.style = 'openfreemap';
      return openMapTilesStyle(dark);
    }
  } catch (e) {
    mapDiag.openfreemap = `error: ${(e as Error).message}`;
  }
  mapDiag.style = 'blank';
  return blankStyle(dark);
}
