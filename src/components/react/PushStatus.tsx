import { useEffect, useState } from 'react';
import { enablePush, pushState, pushSubscribers, standalone, testPush, type PushState } from '../../lib/push';
import './push.css';

/** Abi page: is this phone notified, who else is, and a test button. */
export default function PushStatus() {
  const [state, setState] = useState<PushState>('loading');
  const [names, setNames] = useState<string[] | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [me, setMe] = useState<string | null>(null);

  useEffect(() => {
    try {
      setMe(localStorage.getItem('tc.name'));
    } catch {}
    pushState().then(setState);
    pushSubscribers().then(setNames);
  }, []);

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
    <div className="pp-status">
      <p>{line}</p>
      {who && <p className="muted">{who}</p>}
      {state === 'on' && (
        <button className="btn" onClick={async () => { setResult('Saadan …'); setResult(await testPush()); }}>Saada mulle proovisõnum</button>
      )}
      {(state === 'off' || state === 'lost' || state === 'error') && me && (
        <button className="btn btn-primary" onClick={async () => setState(await enablePush(me))}>Luba teavitused</button>
      )}
      {result && <p className="pp-result" role="status">{result}</p>}
    </div>
  );
}
