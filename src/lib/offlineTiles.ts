// "Save city for offline": fetch every tile in a bbox so the service worker caches it.
// Uses the self-hosted PMTiles file when it's on the server (byte ranges, see
// public/sw-tiles.js), otherwise OpenFreeMap's tiles (cached by Workbox).
import { PMTiles } from 'pmtiles';
import { MAP } from '../config';
import { hasOwnTiles, hasRelay } from './mapStyle';

type BBox = [number, number, number, number];
export type TileSource = 'own' | 'relay' | 'openfreemap';

const lon2x = (lng: number, z: number) => Math.floor(((lng + 180) / 360) * 2 ** z);
const lat2y = (lat: number, z: number) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

export function tilesFor([w, s, e, n]: BBox, [zMin, zMax]: [number, number]): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let z = zMin; z <= zMax; z++)
    for (let x = lon2x(w, z); x <= lon2x(e, z); x++)
      for (let y = lat2y(n, z); y <= lat2y(s, z); y++) out.push([z, x, y]);
  return out;
}

/** OpenFreeMap tiles stop at zoom 14; the map stretches them beyond. */
const zoomsFor = (source: TileSource): [number, number] =>
  source === 'own' ? MAP.saveZooms : [MAP.saveZooms[0], Math.min(MAP.saveZooms[1], 14)];

export function planFor(bbox: BBox, source: TileSource = 'own') {
  const tiles = [...tilesFor(MAP.regionBbox, MAP.regionZooms), ...tilesFor(bbox, zoomsFor(source))];
  return { tiles, estimateMb: Math.round((tiles.length * MAP.avgTileKb) / 1024) };
}

/** Which tiles can be saved: own file, OpenFreeMap via our server or direct, or none reachable. */
export async function tileSource(): Promise<TileSource | null> {
  if (await hasOwnTiles()) return 'own';
  if (await hasRelay()) return 'relay';
  try {
    if ((await fetch(MAP.fallbackTiles)).ok) return 'openfreemap';
  } catch {}
  return null;
}

export async function saveTiles(bbox: BBox, source: TileSource, onProgress: (done: number, total: number) => void): Promise<{ failed: number }> {
  navigator.storage?.persist?.().catch(() => {});
  const { tiles } = planFor(bbox, source);
  let get: (z: number, x: number, y: number) => Promise<unknown>;
  let glyphs = MAP.glyphs;
  if (source === 'own') {
    const pm = new PMTiles(new URL(MAP.pmtiles, location.origin).href);
    get = (z, x, y) => pm.getZxy(z, x, y);
  } else {
    const template: string =
      source === 'relay' ? `${MAP.relay}?z={z}&x={x}&y={y}` : (await (await fetch(MAP.fallbackTiles)).json()).tiles[0];
    get = async (z, x, y) => {
      const r = await fetch(template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)));
      if (!r.ok && r.status !== 204 && r.status !== 404) throw new Error(String(r.status));
    };
    glyphs = source === 'relay' ? `${MAP.relay}?font={fontstack}&range={range}` : MAP.fallbackGlyphs;
  }
  let next = 0, done = 0, failed = 0;
  const worker = async () => {
    while (next < tiles.length) {
      const [z, x, y] = tiles[next++];
      try {
        await get(z, x, y);
      } catch {
        failed++;
      }
      onProgress(++done, tiles.length);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  // Label fonts for the offline map.
  const fonts = source === 'own' ? ['Noto Sans Regular'] : ['Noto Sans Regular', 'Noto Sans Bold', 'Noto Sans Italic'];
  await Promise.all(
    fonts.flatMap((f) => MAP.glyphRanges.map((r) => fetch(glyphs.replace('{fontstack}', encodeURIComponent(f)).replace('{range}', r)).catch(() => {}))),
  );
  return { failed };
}

export async function storageUsedMb(): Promise<number | null> {
  const est = await navigator.storage?.estimate?.();
  return est?.usage != null ? Math.round(est.usage / 1024 / 1024) : null;
}
