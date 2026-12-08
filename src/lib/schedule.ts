// Scheduled notifications, worked out at build time from trip.json and written to
// /api/schedule.json. The server's 5-minute task (api/cron.php) sends whatever is due.
import { trip, places } from './data';
import type { Localized } from '../data/schema';

export interface Planned {
  id: string;
  /** UTC, ISO 8601. */
  at: string;
  title: string;
  body: string;
  url: string;
}

const HOME_TZ = 'Europe/Tallinn';
/** A briefing whose day starts this early goes out the evening before instead. */
const EARLY = '08:30';
const MORNING = '07:30';
const EVENING = '20:30';

const et = (v: Localized) => (typeof v === 'string' ? v : v.et);
const placeName = new Map(places.map((p) => [p.id, p.name]));

/** The first and last day are spent leaving and landing in Estonia; the rest in Vietnam or Cambodia (both UTC+7). */
const zoneOf = (date: string) => (date === trip.startDate || date === trip.endDate ? HOME_TZ : trip.timezone);

/** Wall-clock time in a zone → UTC. */
export function zonedToUtc(date: string, time: string, tz: string): Date {
  const guess = new Date(`${date}T${time}:00Z`);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(guess)
      .map((p) => [p.type, p.value]),
  );
  const asLocal = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return new Date(guess.getTime() - (asLocal - guess.getTime()));
}

const prevDate = (date: string) => new Date(Date.parse(`${date}T12:00:00Z`) - 864e5).toISOString().slice(0, 10);
const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

function itemText(i: { placeId?: string; text?: Localized }): string {
  return i.text ? et(i.text) : (placeName.get(i.placeId!) ?? i.placeId!);
}

export function buildSchedule(): Planned[] {
  const out: Planned[] = [];
  for (const day of trip.days) {
    if (day.date === trip.endDate) continue; // landing day: in the air or on the way home
    const timed = day.items.filter((i) => i.time).sort((a, b) => a.time!.localeCompare(b.time!));
    const url = `/plan/#d-${day.date}`;

    // Briefing: 07:30 that morning, or 20:30 the evening before if the day starts early.
    const early = timed.length > 0 && timed[0].time! < EARLY && day.date !== trip.startDate;
    const sendDate = early ? prevDate(day.date) : day.date;
    const lines = timed.slice(0, 4).map((i) => `${i.time} ${itemText(i)}`);
    if (timed.length > 4) lines.push(`… ja veel ${timed.length - 4}`);
    if (!lines.length) lines.push(day.note ? cut(flat(et(day.note)), 160) : 'Vaba päev.');
    out.push({
      id: `brief-${day.date}`,
      at: zonedToUtc(sendDate, early ? EVENING : MORNING, zoneOf(sendDate)).toISOString(),
      title: `${early ? 'Homme' : 'Täna'}: ${et(day.title)}`,
      body: lines.join('\n'),
      url,
    });

    // Reminders before departures and check-outs.
    for (const i of timed) {
      if (!i.remind) continue;
      const start = zonedToUtc(day.date, i.time!, zoneOf(day.date));
      const lead = i.remind === 60 ? 'Tunni pärast' : i.remind % 60 === 0 ? `${i.remind / 60} tunni pärast` : `${i.remind} min pärast`;
      out.push({
        id: `remind-${day.date}-${i.time!.replace(':', '')}`,
        at: new Date(start.getTime() - i.remind * 6e4).toISOString(),
        title: `${lead} (kell ${i.time})`,
        body: itemText(i),
        url,
      });
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}
