import type { APIRoute } from 'astro';
import { buildSchedule } from '../../lib/schedule';

// Read by api/cron.php on the server (and by Torm's status card on the Abi page).
export const GET: APIRoute = () =>
  new Response(JSON.stringify({ site: import.meta.env.SITE, items: buildSchedule() }, null, 1), {
    headers: { 'Content-Type': 'application/json' },
  });
