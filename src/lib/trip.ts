// Pure helpers over validated trip data; used at build time and in islands.
import type { Trip, Stop, Transfer } from '../data/schema';
import { daysBetween } from './time';

export type Phase = 'before' | 'during' | 'after';

export function phaseOf(trip: Pick<Trip, 'startDate' | 'endDate'>, date: string): Phase {
  if (date < trip.startDate) return 'before';
  if (date > trip.endDate) return 'after';
  return 'during';
}

export const tripLength = (trip: Pick<Trip, 'startDate' | 'endDate'>) => daysBetween(trip.startDate, trip.endDate) + 1;
export const dayNumber = (trip: Pick<Trip, 'startDate'>, date: string) => daysBetween(trip.startDate, date) + 1;

type Stay = Pick<Stop, 'arrive' | 'depart'> & { sideTrip?: boolean };

/** Where you sleep the night of `date` (none on departure day). A side trip wins over its base. */
export function stopForNight<S extends Stay>(stops: S[], date: string): S | undefined {
  const here = stops.filter((s) => s.arrive <= date && date < s.depart);
  return here.find((s) => s.sideTrip) ?? here[0];
}

/** The stop you are in during `date` (arrival day counts as the new stop). */
export function stopForDate<S extends Stay>(stops: S[], date: string): S | undefined {
  return stopForNight(stops, date) ?? stops.find((s) => s.depart === date);
}

/** Next transfer at or after date+time. */
export function nextTransfer(transfers: Transfer[], date: string, time: string): Transfer | undefined {
  return [...transfers]
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
    .find((t) => t.date > date || (t.date === date && t.time >= time));
}

export const nights = (s: Pick<Stop, 'arrive' | 'depart'>) => daysBetween(s.arrive, s.depart);

export const telHref = (phone: string) => `tel:${phone.replace(/[^+0-9]/g, '')}`;
export const gmapsHref = (lat: number, lng: number) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
/**
 * Directions from wherever the phone is: Apple Maps (the iPhone default) and Google Maps.
 * With a search name the maps app routes to its own pin for that place; otherwise to our coordinates.
 */
type Target = { lat: number; lng: number; name: string; mapsQuery?: string };
const dest = (t: Target) => encodeURIComponent(t.mapsQuery ?? `${t.lat},${t.lng}`);
export const appleDirHref = (t: Target) => `https://maps.apple.com/?daddr=${dest(t)}${t.mapsQuery ? '' : `&q=${encodeURIComponent(t.name)}`}`;
export const googleDirHref = (t: Target) => `https://www.google.com/maps/dir/?api=1&destination=${dest(t)}`;

/** Hotel to show by default: tonight's; before the trip the first, after it the last. */
export function defaultStopId(trip: Pick<Trip, 'startDate' | 'endDate' | 'stops'>, date: string): string {
  const phase = phaseOf(trip, date);
  if (phase === 'before') return trip.stops[0].id;
  if (phase === 'after') return trip.stops[trip.stops.length - 1].id;
  return (stopForNight(trip.stops, date) ?? stopForDate(trip.stops, date) ?? trip.stops[0]).id;
}

/** Great-circle distance in metres. */
export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000, r = Math.PI / 180;
  const dLat = (lat2 - lat1) * r, dLng = (lng2 - lng1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Initial great-circle bearing, degrees clockwise from north. */
export function bearingDeg(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = Math.PI / 180;
  const y = Math.sin((lng2 - lng1) * r) * Math.cos(lat2 * r);
  const x = Math.cos(lat1 * r) * Math.sin(lat2 * r) - Math.sin(lat1 * r) * Math.cos(lat2 * r) * Math.cos((lng2 - lng1) * r);
  return ((Math.atan2(y, x) / r) + 360) % 360;
}

/** Closest stop within maxKm, for labelling pins by city. */
export function nearestStop<S extends { lat: number; lng: number }>(stops: S[], lat: number, lng: number, maxKm = 60): S | undefined {
  let best: S | undefined, bestD = maxKm * 1000;
  for (const s of stops) {
    const d = distanceM(lat, lng, s.lat, s.lng);
    if (d < bestD) (best = s), (bestD = d);
  }
  return best;
}

/** Route line: stops in order; after a side trip, back to its base. */
export function routeCoords(stops: (Pick<Stop, 'lat' | 'lng'> & { sideTrip?: boolean })[]): [number, number][] {
  const out: [number, number][] = [];
  stops.forEach((s, i) => {
    out.push([s.lng, s.lat]);
    if (s.sideTrip && i > 0) out.push([stops[i - 1].lng, stops[i - 1].lat]);
  });
  return out;
}

/** Consecutive days grouped by stop (travel days form their own group). */
export function groupDays<D extends { stopId?: string }>(days: D[]): { stopId?: string; days: D[] }[] {
  const groups: { stopId?: string; days: D[] }[] = [];
  for (const d of days) {
    const last = groups[groups.length - 1];
    if (last && last.stopId === d.stopId) last.days.push(d);
    else groups.push({ stopId: d.stopId, days: [d] });
  }
  return groups;
}
