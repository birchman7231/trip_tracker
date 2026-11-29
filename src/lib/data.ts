// Single entry point for trip data. Importing this validates every data file;
// a problem throws during `astro build` with a list of what to fix.
import tripRaw from '../data/trip.json';
import placesRaw from '../data/places.json';
import pricesRaw from '../data/prices.json';
import phrasesRaw from '../data/phrases.json';
import banknotesRaw from '../data/banknotes.json';
import emergencyRaw from '../data/emergency.json';
import guideRaw from '../data/guide.json';
import timelineRaw from '../data/timeline.json';
import { parseAll, hasPlaceholders } from '../data/schema';

const raw = {
  trip: tripRaw,
  places: placesRaw,
  prices: pricesRaw,
  phrases: phrasesRaw,
  banknotes: banknotesRaw,
  emergency: emergencyRaw,
  guide: guideRaw,
  timeline: timelineRaw,
};

export const data = parseAll(raw);
export const { trip, places, prices, phrases, banknotes, emergency, guide, timeline } = data;
export const hasPlaceholderData = hasPlaceholders(raw);

/** Human-readable list of what is still marked "placeholder" (shown in Abi). */
export const missingData: string[] = [
  // Per hotel: which fields still hold a "[…]" placeholder.
  ...trip.stops.flatMap((s) => {
    const h = s.hotel;
    const gaps = [
      h.name.includes('[') && 'nimi',
      (h.address.includes('[') || h.addressLocal.includes('[')) && 'aadress',
      h.phone.includes('[') && 'telefon',
      typeof h.hint === 'string' && h.hint.includes('[') && 'villa number',
    ].filter(Boolean);
    return gaps.length ? [`${s.name}: ${gaps.join(', ')}`] : [];
  }),
  ...(trip.travellers.some((t) => t.placeholder) ? ['Reisijate nimekiri'] : []),
  ...(emergency.insurance.placeholder ? ['Reisikindlustus'] : []),
  ...(emergency.lostContact.placeholder ? ['Kontakt eksimise korral'] : []),
  ...(emergency.embassies.some((e) => e.placeholder) ? ['Saatkondade kontaktid'] : []),
  ...(prices.countries.some((c) => c.categories.some((k) => k.items.some((i) => i.placeholder))) ? ['Hinnad (kontrollimata)'] : []),
  ...(banknotes.countries.some((c) => c.notes.some((n) => n.placeholder)) ? ['Rahatähtede värvid ja eurokurss'] : []),
  ...(places.some((p) => p.placeholder) ? ['Mõned kohad kaardil'] : []),
];

export const stopById = new Map(trip.stops.map((s) => [s.id, s]));
export const placeById = new Map(places.map((p) => [p.id, p]));
export const chapterById = new Map(guide.chapters.map((c) => [c.id, c]));
