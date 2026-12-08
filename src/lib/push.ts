// Notifications for new to-dos. iPhone: only in the Home Screen app, iOS 16.4+.
//
// The choice is remembered by the app itself (localStorage 'tc.push'), not only by
// the browser: iPhones sometimes come back from a restart with no push subscription.
// When that happens and permission is still granted, we quietly subscribe again.
const API = '/api/push.php';
const WANT = 'tc.push';

/** 'lost': wanted on, but the phone dropped it and it couldn't be restored without a tap. */
export type PushState = 'loading' | 'unsupported' | 'install' | 'denied' | 'off' | 'on' | 'lost' | 'error';

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
/** Debugging tools (Abi status card, error details) are shown to Torm only. */
export const isAdmin = (name: string | null) => name?.trim().toLowerCase() === 'torm';

export const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

export function wantsPush(): boolean {
  try {
    return localStorage.getItem(WANT) === 'on';
  } catch {
    return false;
  }
}
function setWant(on: boolean) {
  try {
    if (on) localStorage.setItem(WANT, 'on');
    else localStorage.removeItem(WANT);
  } catch {}
}

/** The active service worker. Waits for it (right after launch it may not be running yet). */
function registration(ms = 6000): Promise<ServiceWorkerRegistration | null> {
  return Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

async function subscription(): Promise<PushSubscription | null> {
  const reg = await registration();
  if (!reg) return null;
  return Promise.race([reg.pushManager.getSubscription().catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 8000))]);
}

function keyBytes(b64u: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64u.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function subscribe(reg: ServiceWorkerRegistration): Promise<PushSubscription | null> {
  const r = await fetch(API, { cache: 'no-store' });
  if (!r.ok) return null;
  const { publicKey } = (await r.json()) as { publicKey: string };
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
}

function save(sub: PushSubscription, name: string) {
  return fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...sub.toJSON(), name }),
  });
}

let checking: Promise<PushState> | null = null;
/** Current state; restores a dropped subscription if the person had it on. One check at a time. */
export function pushState(): Promise<PushState> {
  checking ??= checkState().finally(() => {
    checking = null;
  });
  return checking;
}

async function checkState(): Promise<PushState> {
  if (!('serviceWorker' in navigator)) return 'unsupported';
  // iPhone Safari tabs have no Push API at all; the Home Screen app does.
  if (!('PushManager' in window) || !('Notification' in window)) return isIos() && !standalone() ? 'install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await registration();
  if (!reg) return wantsPush() ? 'on' : 'off'; // worker not up yet: trust the remembered choice
  if (await reg.pushManager.getSubscription().catch(() => null)) {
    setWant(true);
    return 'on';
  }
  if (!wantsPush()) return 'off';
  if (Notification.permission !== 'granted') return 'lost';
  if (!navigator.onLine) return 'on'; // try again next time the app opens online
  try {
    return (await subscribe(reg)) ? 'on' : 'lost';
  } catch {
    return 'lost';
  }
}

/** Why the last enable failed, in one line to show and send on (empty when it worked). */
export let pushProblem = '';

/** Rejects with the step's name if it doesn't finish in time — a stuck step must never mean a stuck switch. */
function step<T>(p: Promise<T>, ms: number, name: string): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`${name}: ei vastanud ${ms / 1000} s`)), ms))]);
}

/** One line about the app's background worker, for diagnosing. */
export async function workerStatus(): Promise<string> {
  try {
    const reg = await step(navigator.serviceWorker.getRegistration(), 3000, 'getRegistration');
    const err = sessionStorage.getItem('tc.swError');
    const parts = [
      reg ? `reg ${reg.active ? 'active' : ''}${reg.waiting ? ' waiting' : ''}${reg.installing ? ' installing' : ''}`.trim() : 'reg puudub',
      navigator.serviceWorker.controller ? 'controller jah' : 'controller ei',
      `perm ${Notification.permission}`,
      standalone() ? 'avakuva' : 'brauser',
      (navigator.userAgent.match(/(iPhone OS [\d_]+|Android [\d.]+|Mac OS X [\d_]+|Windows NT [\d.]+)/)?.[1] ?? '?') +
        ' ' + (navigator.userAgent.match(/(CriOS|FxiOS|EdgiOS|Edg|SamsungBrowser|Firefox|Chrome|Version)\/[\d]+/)?.[0] ?? ''),
    ];
    if (err) parts.push(`viga: ${err}`);
    return parts.join(' · ');
  } catch (e) {
    return String((e as Error).message ?? e);
  }
}

/** Must be called straight from a tap (iPhone asks for permission only then). */
export async function enablePush(name: string): Promise<PushState> {
  pushProblem = '';
  try {
    const perm = await step(Notification.requestPermission(), 120000, 'luba');
    if (perm !== 'granted') return perm === 'denied' ? 'denied' : 'off';
    const reg = await step(navigator.serviceWorker.ready, 10000, 'taustatöötaja');
    let sub = await step(reg.pushManager.getSubscription(), 10000, 'getSubscription');
    if (!sub) {
      const r = await step(fetch(API, { cache: 'no-store' }), 15000, 'server (võti)');
      if (!r.ok) throw new Error(`server (võti): ${r.status}`);
      const { publicKey } = (await r.json()) as { publicKey: string };
      sub = await step(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }), 20000, 'Apple (subscribe)');
    }
    const saved = await step(save(sub, name), 15000, 'server (salvesta)');
    if (!saved.ok) throw new Error(`server (salvesta): ${saved.status} ${(await saved.text().catch(() => '')).slice(0, 160)} [${new URL(sub.endpoint).host}]`);
    setWant(true);
    return 'on';
  } catch (e) {
    pushProblem = `${(e as Error).message ?? e} | ${await workerStatus()}`;
    return 'error';
  }
}

export async function disablePush(): Promise<PushState> {
  setWant(false);
  try {
    const sub = await step(subscription(), 8000, 'subscription');
    if (sub) {
      fetch(API, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
      await step(sub.unsubscribe(), 8000, 'unsubscribe').catch(() => {});
    }
  } catch {}
  return 'off';
}

/** On app open: re-send the subscription, so the server has it and knows the current name. */
export async function resyncPush(name: string) {
  try {
    const sub = await subscription();
    if (sub && navigator.onLine) await save(sub, name);
  } catch {}
}

/** Names that currently receive notifications (null when offline). */
export interface PushServer {
  subscribers: string[];
  /** When the scheduled-notification task last ran (ISO), null if never. */
  cronLast: string | null;
}

export async function pushServer(): Promise<PushServer | null> {
  try {
    const r = await fetch(API, { cache: 'no-store' });
    return r.ok ? ((await r.json()) as PushServer) : null;
  } catch {
    return null;
  }
}

export interface Planned {
  id: string;
  at: string;
  title: string;
  body: string;
}

/** The planned briefings and reminders still to come. */
export async function upcomingPushes(): Promise<Planned[]> {
  try {
    const r = await fetch('/api/schedule.json', { cache: 'no-store' });
    if (!r.ok) return [];
    const now = new Date().toISOString();
    return ((await r.json()) as { items: Planned[] }).items.filter((i) => i.at > now);
  } catch {
    return [];
  }
}

/** Send a test notification to this phone; returns a sentence to show, incl. the push service's raw reply. */
export async function testPush(): Promise<string> {
  const sub = await subscription();
  if (!sub) return 'Sellel telefonil pole teavitusi sees. Lülita välja ja uuesti sisse.';
  let r: Response;
  try {
    r = await fetch(API + '?test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) });
  } catch {
    return 'Internetti pole.';
  }
  if (r.status === 404) return 'Server ei tunne seda telefoni. Lülita teavitused välja ja uuesti sisse.';
  if (!r.ok) return `Server vastas ${r.status}: ${(await r.text()).slice(0, 200)}`;
  const { status, reply, service } = (await r.json()) as { status: number; reply: string; service: string };
  const raw = `(${service} → ${status}${reply ? ': ' + reply : ''})`;
  if (status >= 200 && status < 300)
    return `Saadetud. Kui telefon paari sekundi jooksul ei helise, vaata Seaded → Teavitused → Reis ja kas Fookus (Ära sega) on sees. ${raw}`;
  if (status === 404 || status === 410) return `Telefoni teavitusluba on aegunud. Lülita teavitused välja ja uuesti sisse. ${raw}`;
  if (status === 0) return `Server ei saanud teavitusteenusega ühendust. ${raw}`;
  return `Teavitusteenus keeldus. Saada see rida Claude'ile: ${raw}`;
}
