import type { APIRoute } from 'astro';
import { z } from 'zod';
import { buildSchedule } from '../../lib/schedule';
import updatesJson from '../../data/updates.json';

// Bad entries fail the build, like the other data files.
const Updates = z.object({
  updates: z.array(z.object({ id: z.string().regex(/^[\w-]+$/), text: z.string().min(1).max(200) }).strict()),
}).passthrough();
const update = Updates.parse(updatesJson).updates[0] ?? null;

// `update` is the newest entry of updates.json; cron.php sends it once as "Uuendus".
// Read by api/cron.php on the server (and by Torm's status card on the Abi page).
export const GET: APIRoute = () =>
  new Response(JSON.stringify({ site: import.meta.env.SITE, items: buildSchedule(), update }, null, 1), {
    headers: { 'Content-Type': 'application/json' },
  });
