// Notifications for new to-dos. iPhone: only in the Home Screen app, iOS 16.4+.
const API = '/api/push.php';

export type PushState = 'loading' | 'unsupported' | 'install' | 'denied' | 'off' | 'on' | 'error';

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

async function subscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export async function pushState(): Promise<PushState> {
  if (!('serviceWorker' in navigator)) return 'unsupported';
  // iPhone Safari tabs have no Push API at all; the Home Screen app does.
  if (!('PushManager' in window) || !('Notification' in window)) return isIos() && !standalone() ? 'install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  try {
    return (await subscription()) ? 'on' : 'off';
  } catch {
    return 'off';
  }
}

function save(sub: PushSubscription, name: string) {
  return fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...sub.toJSON(), name }),
  });
}

function keyBytes(b64u: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64u.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Must be called straight from a tap (iPhone asks for permission only then). */
export async function enablePush(name: string): Promise<PushState> {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'denied' : 'off';
  try {
    const reg = await navigator.serviceWorker.ready;
    const r = await fetch(API, { cache: 'no-store' });
    if (!r.ok) return 'error';
    const { publicKey } = (await r.json()) as { publicKey: string };
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
    return (await save(sub, name)).ok ? 'on' : 'error';
  } catch {
    return 'error';
  }
}

export async function disablePush(): Promise<PushState> {
  const sub = await subscription();
  if (sub) {
    fetch(API, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
  return 'off';
}

/** On app open: re-send the subscription, so the server knows the current name. */
export async function resyncPush(name: string) {
  try {
    const sub = await subscription();
    if (sub && navigator.onLine) await save(sub, name);
  } catch {}
}
