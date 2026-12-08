import { useEffect, useState } from 'react';
import { enablePush, pushState, pushSubscribers, standalone, testPush, isAdmin, type PushState } from '../../lib/push';
import './push.css';

/** Abi page (Torm only): is this phone notified, who else is, and a test button. */
export default function PushStatus() {
  const [state, setState] = useState<PushState>('loading');
  const [names, setNames] = useState<string[] | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [me, setMe] = useState<string | null>(null);

  useEffect(() => {
    const read = () => {
      try {
        setMe(localStorage.getItem('tc.name'));
      } catch {}
    };
    read();
    addEventListener('tc:name', read);
    return () => removeEventListener('tc:name', read);
  }, []);

  useEffect(() => {
    if (!isAdmin(me)) return;
    pushState().then(setState);
    pushSubscribers().then(setNames);
  }, [me]);

  if (!isAdmin(me)) return null;

  const others = names?.filter((n) => n !== me) ?? [];
  const who = names && (others.length ? `Teavitusi saavad ka: ${others.join(', ')}.` : 'Teised pole veel teavitusi sisse lülitanud.');

  let line: string;
  if (state === 'loading') line = 'Kontrollin …';
  else if (state === 'on') line = 'Sellel telefonil on teavitused sees. Enda lisatud asjadest sulle teadet ei tule.';
  else if (state === 'install' || (!standalone() && state !== 'unsupported'))
    line = 'Teavitused töötavad iPhone\'is ainult avakuvalt avatud äpis: Safari → Jaga → Lisa avakuvale.';
  else if (state === 'denied') line = 'Teavitused on keelatud: Seaded → Teavitused → Reis → Luba teavitused.';
  else if (state === 'unsupported') line = 'See brauser ei toeta teavitusi.';
  else line = 'Sellel telefonil on teavitused väljas.';

  return (
    <section className="card pp-status">
      <h2>Teavitused</h2>
      <p>{line}</p>
      {who && <p className="muted">{who}</p>}
      {state === 'on' && (
        <button className="btn" onClick={async () => { setResult('Saadan …'); setResult(await testPush()); }}>Saada mulle proovisõnum</button>
      )}
      {(state === 'off' || state === 'lost' || state === 'error') && me && (
        <button className="btn btn-primary" onClick={async () => setState(await enablePush(me))}>Luba teavitused</button>
      )}
      {result && <p className="pp-result" role="status">{result}</p>}
    </section>
  );
}
