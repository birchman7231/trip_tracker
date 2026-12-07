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
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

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
  return (await reg?.pushManager.getSubscription().catch(() => null)) ?? null;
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

/** Must be called straight from a tap (iPhone asks for permission only then). */
export async function enablePush(name: string): Promise<PushState> {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'denied' : 'off';
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) ?? (await subscribe(reg));
    if (!sub || !(await save(sub, name)).ok) return 'error';
    setWant(true);
    return 'on';
  } catch {
    return 'error';
  }
}

export async function disablePush(): Promise<PushState> {
  setWant(false);
  const sub = await subscription();
  if (sub) {
    fetch(API, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
  return 'off';
}

/** On app open: re-send the subscription, so the server has it and knows the current name. */
export async function resyncPush(name: string) {
  try {
    const sub = await subscription();
    if (sub && navigator.onLine) await save(sub, name);
  } catch {}
}
