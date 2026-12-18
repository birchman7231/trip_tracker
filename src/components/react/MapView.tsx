import { useEffect, useMemo, useRef, useState } from 'react';
import { THEMES, type Place, type Stop, type Localized, type Theme } from '../../data/schema';
import { createMap, maplibregl, mapDiag, baseRendered } from '../../lib/mapSetup';
import { localPins, refresh, PINS_EVENT, type Pin } from '../../lib/pins';
import { tripNow } from '../../lib/time';
import { dayNumber, appleDirHref, googleDirHref, telHref, routeCoords } from '../../lib/trip';
import { Tx, U } from './Tx';
import './map.css';

type MapStop = Pick<Stop, 'id' | 'name' | 'country' | 'lat' | 'lng' | 'sideTrip'> & { hotel: Pick<Stop['hotel'], 'name' | 'nameLocal' | 'address' | 'phone' | 'lat' | 'lng' | 'mapsQuery'> };
type MapPlace = Pick<Place, 'id' | 'stopId' | 'name' | 'nameLocal' | 'kind' | 'themes' | 'lat' | 'lng' | 'summary' | 'story' | 'look' | 'tip' | 'bestTime' | 'approx' | 'hostPick' | 'mapsQuery'>;
/** Timeline events that mention a place, for the "on the timeline" links. */
export type PlaceEvents = Record<string, { id: string; when: string; title: string }[]>;
interface MapDay {
  date: string;
  stopId: string;
  title: Localized;
  placeIds: string[];
}
type WishPin = Pin;
interface Airport { code: string; name: string; lat: number; lng: number }
interface Journey { id: string; date: string; time: string; detail: string; path: Airport[] }
interface Props {
  startDate: string;
  stops: MapStop[];
  places: MapPlace[];
  days: MapDay[];
  events: PlaceEvents;
  journeys: Journey[];
}

type Layer = 'plan' | 'idea' | 'wishlist' | 'hotels';
const LAYERS: Layer[] = ['plan', 'idea', 'wishlist', 'hotels'];
type Selection = { kind: 'place'; place: MapPlace } | { kind: 'hotel'; stop: MapStop } | { kind: 'pin'; pin: WishPin } | { kind: 'journey'; journey: Journey };

const LAYER_KEY = 'tc.mapLayers';

function loadLayers(): Record<Layer, boolean> {
  const all = { plan: true, idea: true, wishlist: true, hotels: true };
  try {
    return { ...all, ...JSON.parse(localStorage.getItem(LAYER_KEY) ?? '{}') };
  } catch {
    return all;
  }
}

const SHEET_PAD = { top: 170, bottom: 150, left: 40, right: 40 };

export default function MapView({ startDate, stops, places, days, events, journeys }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const meRef = useRef<maplibregl.Marker | null>(null);
  const stripRef = useRef<HTMLOListElement>(null);
  const [layers, setLayers] = useState(loadLayers);
  const [sel, setSel] = useState<Selection | null>(null);
  const [activeDay, setActiveDay] = useState<string | null>(null);
  const [today, setToday] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [theme, setTheme] = useState<Theme | null>(null);
  const [baseFailed, setBaseFailed] = useState(false);
  const [debug, setDebug] = useState<string | null>(null);

  const stopById = useMemo(() => new Map(stops.map((s) => [s.id, s])), [stops]);
  const placeById = useMemo(() => new Map(places.map((p) => [p.id, p])), [places]);

  const flyToDay = (date: string, animate = true) => {
    const map = mapRef.current;
    const day = days.find((d) => d.date === date);
    if (!map || !day) return;
    setActiveDay(date);
    const stop = stopById.get(day.stopId)!;
    const pts: [number, number][] = [[stop.hotel.lng, stop.hotel.lat], ...day.placeIds.map((id) => placeById.get(id)!).map((p) => [p.lng, p.lat] as [number, number])];
    if (pts.length === 1) map.flyTo({ center: pts[0], zoom: 14, animate });
    else {
      const b = new maplibregl.LngLatBounds(pts[0], pts[0]);
      pts.forEach((p) => b.extend(p));
      map.fitBounds(b, { padding: SHEET_PAD, maxZoom: 15, animate, duration: 900 });
    }
  };

  /** Whole flight in view: every airport plus the first stop. */
  const flyToJourney = (j: Journey, animate = true) => {
    const map = mapRef.current;
    if (!map) return;
    setActiveDay(j.date);
    setSel({ kind: 'journey', journey: j });
    map.fitBounds(boundsOf([...j.path.map((a) => [a.lng, a.lat] as [number, number]), [stops[0].lng, stops[0].lat]]), {
      padding: { ...SHEET_PAD, bottom: 260 }, animate, duration: 1200,
    });
  };

  const focus = (lng: number, lat: number) => mapRef.current?.flyTo({ center: [lng, lat], zoom: Math.max(mapRef.current.getZoom(), 14), offset: [0, -80] });

  // Create the map once.
  useEffect(() => {
    let cancelled = false;
    let map: maplibregl.Map | undefined;
    let pinMarkers: maplibregl.Marker[] = [];
    const drawPins = async () => {
      const pins = await localPins();
      if (cancelled || !map) return;
      pinMarkers.forEach((m) => m.remove());
      pinMarkers = pins.map((pin) =>
        marker(`mkr-wishlist${pin.pending ? ' pending' : ''}`, pin.name, () => {
          setSel({ kind: 'pin', pin });
          focus(pin.lng, pin.lat);
        }).setLngLat([pin.lng, pin.lat]).addTo(map!),
      );
    };
    addEventListener(PINS_EVENT, drawPins);
    (async () => {
      if (!mapEl.current) return;
      const created = await createMap(mapEl.current, {
        bounds: boundsOf(stops.map((s) => [s.lng, s.lat])),
        fitBoundsOptions: { padding: SHEET_PAD },
      });
      map = created.map;
      const dark = created.dark;
      if (cancelled) return map.remove();
      mapRef.current = map;
      // Never fail silently: say so when the base map didn't come.
      if (created.base === 'blank') setBaseFailed(navigator.onLine);
      else setTimeout(() => !cancelled && navigator.onLine && !baseRendered(map!) && setBaseFailed(true), 8000);
      if (new URLSearchParams(location.search).has('debug')) {
        const show = () => {
          baseRendered(map!);
          setDebug(
            JSON.stringify(
              { ...mapDiag, online: navigator.onLine, sw: !!navigator.serviceWorker?.controller, zoom: Math.round(map!.getZoom() * 10) / 10, ua: navigator.userAgent },
              null,
              1,
            ),
          );
        };
        show();
        setInterval(show, 1500);
      }

      map.on('load', () => {
        // Keep the attribution folded into its (i) button so it doesn't cover the controls.
        mapEl.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
        map!.addSource('route', {
          type: 'geojson',
          data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: routeCoords(stops) } },
        });
        map!.addLayer({
          id: 'route',
          type: 'line',
          source: 'route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': dark ? '#f5ecdd' : '#1b1915', 'line-width': 3, 'line-dasharray': [0.1, 2] },
        });
        // Long flights: great-circle arcs between the airports.
        map!.addSource('journey', {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: journeys.map((j) => ({
              type: 'Feature',
              properties: { id: j.id },
              geometry: { type: 'LineString', coordinates: j.path.slice(1).flatMap((a, i) => arc(j.path[i], a).slice(i ? 1 : 0)) },
            })),
          },
        });
        map!.addLayer({
          id: 'journey',
          type: 'line',
          source: 'journey',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#b3261e', 'line-width': 2.5, 'line-dasharray': [2, 1.5] },
        });
      });
      const drawn = new Set<string>(); // one marker per airport, even when several flights use it
      for (const j of journeys) {
        j.path.forEach((a, i) => {
          if (drawn.has(a.code)) return;
          drawn.add(a.code);
          // Tallinn and Helsinki are 100 km apart: label only the later one so they don't overlap.
          const next = j.path[i + 1];
          const crowded = next && Math.hypot(next.lat - a.lat, next.lng - a.lng) < 3;
          marker(`mkr-airport${crowded ? ' nolabel' : ''}`, `${a.code} · ${a.name}`, () => flyToJourney(j), PLANE_ICON).setLngLat([a.lng, a.lat]).addTo(map!);
        });
      }

      // Far out: only stops (hotels) with names; mid: places without labels; close: everything.
      const zoomClass = () => {
        const z = map!.getZoom();
        wrapRef.current?.classList.toggle('zoom-far', z < 9);
        wrapRef.current?.classList.toggle('zoom-low', z < 12);
      };
      map.on('zoom', zoomClass);
      zoomClass();

      for (const p of places) {
        marker(`mkr-${p.kind} ${p.themes.map((t) => `th-${t}`).join(' ')}`, p.name, () => {
          setSel({ kind: 'place', place: p });
          focus(p.lng, p.lat);
        }).setLngLat([p.lng, p.lat]).addTo(map);
      }
      for (const s of stops) {
        marker('mkr-hotels', s.name, () => {
          setSel({ kind: 'hotel', stop: s });
          focus(s.hotel.lng, s.hotel.lat);
        }, BED_ICON).setLngLat([s.hotel.lng, s.hotel.lat]).addTo(map);
      }
      drawPins();
      refresh();

      // Initial view: ?place=… › ?day=… › today › whole route.
      const q = new URLSearchParams(location.search);
      const now = tripNow().date;
      setToday(now);
      const place = q.get('place') && placeById.get(q.get('place')!);
      const pinParam = q.get('pin');
      if (place) {
        setSel({ kind: 'place', place });
        map.jumpTo({ center: [place.lng, place.lat], zoom: 15 });
      } else if (pinParam) {
        const pin = (await localPins()).find((p) => p.id === pinParam);
        if (pin) {
          setSel({ kind: 'pin', pin });
          map.jumpTo({ center: [pin.lng, pin.lat], zoom: 15 });
        }
      } else if (q.get('day') && days.some((d) => d.date === q.get('day'))) {
        flyToDay(q.get('day')!, false);
      } else if (days.some((d) => d.date === now)) {
        flyToDay(now, false);
      }
    })();
    return () => {
      cancelled = true;
      removeEventListener(PINS_EVENT, drawPins);
      map?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the selected day visible in the strip.
  useEffect(() => {
    const d = activeDay ?? today;
    stripRef.current?.querySelector(`[data-date="${d}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [activeDay, today]);

  useEffect(() => {
    try {
      localStorage.setItem(LAYER_KEY, JSON.stringify(layers));
    } catch {}
  }, [layers]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSel(null);
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const locate = () => {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const ll: [number, number] = [pos.coords.longitude, pos.coords.latitude];
        const map = mapRef.current;
        if (!map) return;
        if (!meRef.current) {
          const el = document.createElement('div');
          el.className = 'me';
          meRef.current = new maplibregl.Marker({ element: el }).setLngLat(ll).addTo(map);
        } else meRef.current.setLngLat(ll);
        map.flyTo({ center: ll, zoom: Math.max(map.getZoom(), 15) });
      },
      () => setLocating(false),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
    );
  };

  const active = days.find((d) => d.date === activeDay);
  const activeStop = active && stopById.get(active.stopId);
  const hidden = LAYERS.filter((l) => !layers[l]).map((l) => `hide-${l}`).join(' ') + (theme ? ` theme-on theme-${theme}` : '');

  return (
    <div ref={wrapRef} className={`mapwrap ${hidden}`}>
      <div ref={mapEl} className="map" />

      <div className="map-top">
        <div className="where">
          <strong>
            {sel?.kind === 'journey' ? (
              sel.journey.path[0].code === 'TLL'
                ? <Tx v={{ et: 'Teekond Vietnami', en: 'Journey to Vietnam' }} />
                : sel.journey.path[sel.journey.path.length - 1].code === 'TLL'
                  ? <Tx v={{ et: 'Teekond koju', en: 'Journey home' }} />
                  : <Tx v={{ et: 'Lend', en: 'Flight' }} />
            ) : activeStop ? (
              <>
                {activeStop.name} · <Tx v={{ et: `${dayNumber({ startDate }, active!.date)}. päev`, en: `day ${dayNumber({ startDate }, active!.date)}` }} />
              </>
            ) : (
              <U k="tab.map" />
            )}
          </strong>
          <span className="pill offline-pill"><U k="offline" /></span>
        </div>
        <div className="chips" role="group">
          {LAYERS.map((l) => (
            <button key={l} type="button" className={`chip chip-${l}`} aria-pressed={layers[l]} onClick={() => setLayers({ ...layers, [l]: !layers[l] })}>
              <span className="chip-mk" aria-hidden="true" />
              <U k={`layer.${l}`} />
            </button>
          ))}
        </div>
        <div className="themes" role="group">
          <button type="button" aria-pressed={theme === null} onClick={() => setTheme(null)}><U k="theme.all" /></button>
          {THEMES.map((t) => (
            <button key={t} type="button" aria-pressed={theme === t} onClick={() => setTheme(theme === t ? null : t)}>
              <U k={`theme.${t}`} />
            </button>
          ))}
        </div>
      </div>

      <button type="button" className={`locate${locating ? ' busy' : ''}`} onClick={locate} aria-label="Minu asukoht / My location">
        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2.5" fill="currentColor" /><path d="M12 1v4m0 14v4M1 12h4m14 0h4" /></svg>
      </button>

      <ol className="strip" ref={stripRef}>
        {journeys.filter((j) => j.date < (days[0]?.date ?? '')).map((j) => (
          <li key={j.id}>
            <button type="button" data-date={j.date} className={`dayb journey${j.date === activeDay ? ' active' : ''}${today && j.date < today ? ' past' : ''}`} onClick={() => flyToJourney(j)}>
              <span className="dnum">{Number(j.date.slice(8))}</span>
              <span className="dstop"><Tx v={{ et: 'Teele', en: 'Travel' }} /></span>
            </button>
          </li>
        ))}
        {days.map((d) => {
          const isToday = d.date === today;
          return (
            <li key={d.date}>
              <button type="button" data-date={d.date} className={`dayb${isToday ? ' today' : ''}${d.date === activeDay ? ' active' : ''}${today && d.date < today ? ' past' : ''}`} onClick={() => { setSel(null); flyToDay(d.date); }}>
                <span className="dnum">{Number(d.date.slice(8))}</span>
                <span className="dstop">{isToday ? <U k="today" /> : stopById.get(d.stopId)!.name}</span>
              </button>
            </li>
          );
        })}
        {journeys.filter((j) => j.path[j.path.length - 1].code === 'TLL').map((j) => (
          <li key={j.id}>
            <button type="button" data-date={j.date} className={`dayb journey${today && j.date < today ? ' past' : ''}`} onClick={() => flyToJourney(j)}>
              <span className="dnum">{Number(j.date.slice(8))}</span>
              <span className="dstop"><Tx v={{ et: 'Koju', en: 'Home' }} /></span>
            </button>
          </li>
        ))}
      </ol>

      {baseFailed && !sel && (
        <div className="base-failed" role="status">
          <span><U k="map.baseFailed" /></span>
          <button type="button" onClick={() => location.reload()}><U k="map.retry" /></button>
        </div>
      )}
      {debug && <pre className="map-debug">{debug}</pre>}

      {sel && <Sheet sel={sel} events={events} onClose={() => setSel(null)} />}
    </div>
  );
}

function Sheet({ sel, events, onClose }: { sel: Selection; events: PlaceEvents; onClose: () => void }) {
  if (sel.kind === 'journey') return <JourneySheet j={sel.journey} onClose={onClose} />;
  const lat = sel.kind === 'place' ? sel.place.lat : sel.kind === 'hotel' ? sel.stop.hotel.lat : sel.pin.lat;
  const lng = sel.kind === 'place' ? sel.place.lng : sel.kind === 'hotel' ? sel.stop.hotel.lng : sel.pin.lng;
  const target = sel.kind === 'place'
    ? sel.place
    : sel.kind === 'hotel' ? { lat, lng, name: sel.stop.hotel.name, mapsQuery: sel.stop.hotel.mapsQuery } : { lat, lng, name: sel.pin.name };
  return (
    <section className="sheet" role="dialog" aria-modal="false">
      <button type="button" className="close" onClick={onClose} aria-label="Sulge / Close">×</button>
      {sel.kind === 'place' && (
        <>
          <p className={`kind kind-${sel.place.kind}`}>
            <span className="chip-mk" />
            <span>
              <U k={`kind.${sel.place.kind}`} /> · {sel.place.themes.map((t, i) => <span key={t}>{i > 0 && ', '}<U k={`theme.${t}`} /></span>)}
            </span>
          </p>
          {sel.place.hostPick && <p className="host-pick"><U k="map.hostPick" /></p>}
          <h2>{sel.place.name}</h2>
          {sel.place.nameLocal && <p className="local">{sel.place.nameLocal}</p>}
          <p className="summary">{sel.place.summary}</p>
          {sel.place.story.map((para, i) => <p key={i}>{para}</p>)}
          {sel.place.look && <p className="note-line"><strong><U k="map.look" />:</strong> {sel.place.look}</p>}
          {sel.place.tip && <p className="note-line"><strong><U k="map.tip" />:</strong> {sel.place.tip}</p>}
          <p className="best"><strong><U k="map.bestTime" />:</strong> {sel.place.bestTime}</p>
          {events[sel.place.id]?.length > 0 && (
            <div className="events">
              <p className="kind"><U k="map.history" /></p>
              {events[sel.place.id].map((e) => (
                <a key={e.id} href={`/lood/ajajoon/#${e.id}`}><b>{e.when}</b> {e.title}</a>
              ))}
            </div>
          )}
          {sel.place.approx && <p className="small muted"><U k="map.approx" /></p>}
        </>
      )}
      {sel.kind === 'hotel' && (
        <>
          <p className="kind kind-hotels"><span className="chip-mk" /> <U k="hotel" /> · {sel.stop.name}</p>
          <h2>{sel.stop.hotel.name}</h2>
          <p className="local">{sel.stop.hotel.nameLocal}</p>
          <p>{sel.stop.hotel.address}</p>
        </>
      )}
      {sel.kind === 'pin' && (
        <>
          <p className="kind kind-wishlist"><span className="chip-mk" /> <U k="layer.wishlist" /> · {sel.pin.addedBy}</p>
          <h2>{sel.pin.name}</h2>
          {sel.pin.note && <p className="aside">„{sel.pin.note}“</p>}
        </>
      )}
      <div className="sheet-actions">
        <a className="btn btn-ink" href={appleDirHref(target)} target="_blank" rel="noopener noreferrer"><U k="map.dirApple" /></a>
        <a className="btn" href={googleDirHref(target)} target="_blank" rel="noopener noreferrer"><U k="map.dirGoogle" /></a>
        {sel.kind === 'hotel' && (
          <>
            <a className="btn" href={`/driver/?hotel=${sel.stop.id}`}><U k="today.driver" /></a>
            <a className="btn" href={telHref(sel.stop.hotel.phone)}><U k="plan.callHotel" /></a>
          </>
        )}
      </div>
    </section>
  );
}

const PLANE_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z"/></svg>';
const BED_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M3 18V7m0 7h18v4M3 11h7v3m11 0v-1a2 2 0 0 0-2-2h-9"/></svg>';

function marker(cls: string, label: string, onClick: () => void, inner = '') {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `mkr ${cls}`;
  b.setAttribute('aria-label', label);
  b.innerHTML = `<span class="shape">${inner}</span><span class="lbl"></span>`;
  b.querySelector('.lbl')!.textContent = label;
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  // Anchor on the shape's centre, label hangs to the right.
  return new maplibregl.Marker({ element: b, anchor: 'left', offset: [-16, 0] });
}

function JourneySheet({ j, onClose }: { j: Journey; onClose: () => void }) {
  const [y, m, d] = j.date.split('-').map(Number);
  return (
    <section className="sheet" role="dialog" aria-modal="false">
      <button type="button" className="close" onClick={onClose} aria-label="Sulge / Close">×</button>
      <p className="kind kind-journey"><span className="chip-mk" /> <Tx v={{ et: 'Lend', en: 'Flight' }} /> · {d}.{m}.{y} kl {j.time}</p>
      <h2>{j.path.map((a) => a.name).join(' → ')}</h2>
      <p>{j.detail.replace(/^[^,]*→[^,]*,\s*/, '').replace(/^./, (c) => c.toUpperCase())}</p>
    </section>
  );
}

/** Great-circle arc between two airports, as [lng, lat] points (no antimeridian crossing on this trip). */
function arc(a: Airport, b: Airport, n = 64): [number, number][] {
  const r = Math.PI / 180;
  const [φ1, λ1, φ2, λ2] = [a.lat * r, a.lng * r, b.lat * r, b.lng * r];
  const v1 = [Math.cos(φ1) * Math.cos(λ1), Math.cos(φ1) * Math.sin(λ1), Math.sin(φ1)];
  const v2 = [Math.cos(φ2) * Math.cos(λ2), Math.cos(φ2) * Math.sin(λ2), Math.sin(φ2)];
  const ω = Math.acos(Math.min(1, v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]));
  if (ω < 1e-6) return [[a.lng, a.lat], [b.lng, b.lat]];
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const k1 = Math.sin((1 - t) * ω) / Math.sin(ω);
    const k2 = Math.sin(t * ω) / Math.sin(ω);
    const [x, y, z] = [0, 1, 2].map((c) => k1 * v1[c] + k2 * v2[c]);
    pts.push([Math.atan2(y, x) / r, Math.atan2(z, Math.hypot(x, y)) / r]);
  }
  return pts;
}

function boundsOf(pts: [number, number][]) {
  const b = new maplibregl.LngLatBounds(pts[0], pts[0]);
  pts.forEach((p) => b.extend(p));
  return b;
}
