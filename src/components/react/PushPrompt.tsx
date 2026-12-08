import { useEffect, useRef, useState } from 'react';
import { enablePush, pushProblem, pushState, resyncPush, standalone, isAdmin, type PushState } from '../../lib/push';
import './push.css';

const readName = () => {
  try {
    return localStorage.getItem('tc.name');
  } catch {
    return null;
  }
};

/**
 * Notifications are mandatory in the Home Screen app: until they're on, this banner
 * stays above the tab bar on every page. It can't be closed, but it never blocks
 * the app (the trip info must keep working, offline too).
 */
export default function PushPrompt() {
  const [state, setState] = useState<PushState>('loading');
  const [me, setMe] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  useEffect(() => {
    if (!standalone() || !('PushManager' in window)) return; // browsers: no banner
    const readMe = () => setMe(readName());
    const check = () => {
      if (document.visibilityState !== 'visible' || busyRef.current) return;
      pushState().then((s) => !busyRef.current && setState(s));
    };
    readMe();
    check();
    addEventListener('tc:name', readMe);
    document.addEventListener('visibilitychange', check); // e.g. back from Settings
    return () => {
      removeEventListener('tc:name', readMe);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);

  useEffect(() => {
    if (me && state === 'on') resyncPush(me);
  }, [me, state]);

  // Name first (the picker asks), then this.
  if (!me || ['loading', 'on', 'unsupported', 'install'].includes(state)) return null;

  const enable = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      setState(await enablePush(me));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="pp-banner" role="alertdialog" aria-labelledby="pp-title">
      <div className="pp-head">
        <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2Zm4 4a2 2 0 0 0 4 0" /></svg>
        <p className="pp-title" id="pp-title">{state === 'denied' ? 'Teavitused on keelatud' : 'Lülita teavitused sisse'}</p>
      </div>
      {state === 'denied' ? (
        <p className="pp-text">
          Teavitused on selles äpis kohustuslikud. Luba need: <b>Seaded → Teavitused → Reis → Luba teavitused</b>, siis tule äppi tagasi.
        </p>
      ) : (
        <>
          <p className="pp-text">
            Teavitused on selles äpis kohustuslikud: nii saavad kõik kohe teada, kui keegi lisab Teha-nimekirja midagi uut.
          </p>
          <button className="btn btn-primary" onClick={enable} disabled={busy}>
            {busy ? 'Hetk …' : 'Luba teavitused'}
          </button>
          {state === 'error' && (isAdmin(me)
            ? <code className="pp-diag">Ei õnnestunud: {pushProblem || 'tundmatu viga'}</code>
            : <span className="pp-fail">Ei õnnestunud. Proovi uuesti või sulge äpp ja ava uuesti.</span>)}
        </>
      )}
    </div>
  );
}
