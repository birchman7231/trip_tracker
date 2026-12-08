import { useEffect, useState } from 'react';
import { enablePush, pushState, pushServer, standalone, testPush, isAdmin, upcomingPushes, type Planned, type PushState } from '../../lib/push';
import './push.css';

/** Abi page (Torm only): is this phone notified, who else is, and a test button. */
const fmt = new Intl.DateTimeFormat('et-EE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
/** In the phone's own time: when it will buzz. */
const when = (iso: string) => fmt.format(new Date(iso));

function cronLine(last: string | null): string {
  if (!last) return 'Plaaniliste teadete ülesanne pole serveris veel kordagi käinud (vaata DEPLOY.md).';
  const min = Math.round((Date.now() - Date.parse(last)) / 6e4);
  const ago = min < 1 ? 'just praegu' : min < 120 ? `${min} min tagasi` : `${Math.round(min / 60)} h tagasi`;
  return `Plaaniliste teadete ülesanne käis viimati ${ago}${min > 15 ? ' — see peaks käima iga 5 minuti järel.' : '.'}`;
}

export default function PushStatus() {
  const [state, setState] = useState<PushState>('loading');
  const [names, setNames] = useState<string[] | null>(null);
  const [cronLast, setCronLast] = useState<string | null | undefined>(undefined);
  const [next, setNext] = useState<Planned[] | null>(null);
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
    pushServer().then((s) => {
      setNames(s?.subscribers ?? null);
      setCronLast(s ? s.cronLast : undefined);
    });
    upcomingPushes().then(setNext);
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
      {cronLast !== undefined && <p className="muted">{cronLine(cronLast)}</p>}
      {next && next.length > 0 && (
        <div className="pp-next">
          <p className="pp-next-h">Järgmised plaanilised teated ({next.length})</p>
          {next.slice(0, 3).map((n) => (
            <p key={n.id}>
              <strong>{when(n.at)}</strong> {n.title}
            </p>
          ))}
        </div>
      )}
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
