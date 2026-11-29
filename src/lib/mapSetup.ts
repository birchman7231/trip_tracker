// One place to boot MapLibre: worker URL, PMTiles protocol, best available style.
import * as maplibregl from 'maplibre-gl';
import { Protocol } from 'pmtiles';
// MapLibre locates its worker relative to its own file, which bundling breaks.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { resolveStyle, mapDiag } from './mapStyle';
import { MAP } from '../config';

let ready = false;
function init() {
  if (ready) return;
  maplibregl.setWorkerUrl(workerUrl);
  maplibregl.addProtocol('pmtiles', new Protocol().tile);
  ready = true;
}

export async function createMap(container: HTMLElement, options: Omit<maplibregl.MapOptions, 'container' | 'style'>) {
  init();
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  const style = await resolveStyle(dark);
  const map = new maplibregl.Map({
    container,
    style,
    maxZoom: MAP.maxDataZoom + 3,
    dragRotate: false,
    pitchWithRotate: false,
    attributionControl: { compact: true },
    ...options,
  });
  map.touchZoomRotate.disableRotation();
  // Missing tiles offline are expected; keep the console quiet but remember them for /map/?debug.
  map.on('error', (e) => {
    const err = e.error as Error & { url?: string; status?: number };
    if (mapDiag.errors.length < 8) mapDiag.errors.push(`${err?.status ?? ''} ${err?.message ?? 'error'} ${err?.url ?? ''}`.trim());
  });
  return { map, dark, base: mapDiag.style };
}

/** Does the base map show anything (not counting our route line and markers)? */
export function baseRendered(map: maplibregl.Map): boolean {
  const layers = (map.getStyle()?.layers ?? []).filter((l) => l.type !== 'background' && l.id !== 'route').map((l) => l.id);
  const n = layers.length ? map.queryRenderedFeatures({ layers }).length : 0;
  mapDiag.tiles = n;
  return n > 0;
}

export { maplibregl, mapDiag };
