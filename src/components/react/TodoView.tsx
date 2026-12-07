import { useEffect, useRef, useState } from 'react';
import { addTodo, deleteTodo, flush, localTodos, pendingCount, refresh, setDone, TODOS_EVENT, type Todo } from '../../lib/todos';
import './todo.css';

interface Props {
  travellers: { name: string; color: string }[];
}

function useMe() {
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
  return me;
}

function ago(iso: string): string {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'just praegu';
  if (s < 3600) return `${Math.floor(s / 60)} min tagasi`;
  if (s < 86400) return `${Math.floor(s / 3600)} h tagasi`;
  return `${Math.floor(s / 86400)} p tagasi`;
}

const URL_RE = /(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]])/g;

/** A description: line breaks kept, links clickable, long ones folded to a few lines. */
function Note({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 220 || text.split('\n').length > 4;
  const parts = text.split(URL_RE);
  return (
    <div className="td-note">
      <p className={long && !open ? 'td-note-text td-clamp' : 'td-note-text'}>
        {parts.map((p, i) =>
          i % 2 ? <a key={i} href={p} target="_blank" rel="noopener noreferrer">{p.replace(/^https?:\/\/(www\.)?/, '')}</a> : p,
        )}
      </p>
      {long && <button className="td-more" onClick={() => setOpen(!open)}>{open ? 'Näita vähem' : 'Näita kõike'}</button>}
    </div>
  );
}

export default function TodoView({ travellers }: Props) {
  const me = useMe();
  const [todos, setTodos] = useState<Todo[]>([]);
  const [pending, setPending] = useState(0);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const [showDone, setShowDone] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const load = () => {
      setTodos(localTodos());
      setPending(pendingCount());
    };
    load();
    flush();
    // Others edit the same list: look again whenever the app comes back to the front.
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    addEventListener(TODOS_EVENT, load);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      removeEventListener(TODOS_EVENT, load);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const colorOf = (name: string | null) => travellers.find((t) => t.name === name)?.color ?? '#4b4338';
  const open = todos.filter((t) => !t.done).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const done = todos.filter((t) => t.done).sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? ''));

  const needName = () => {
    if (me) return false;
    dispatchEvent(new Event('tc:pick-name'));
    return true;
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || needName()) return;
    addTodo(text, note, me!);
    setText('');
    setNote('');
    if (noteRef.current) noteRef.current.style.height = '';
    input.current?.focus();
  };
  const toggle = (t: Todo) => {
    if (!needName()) setDone(t, !t.done, me!);
  };
  const remove = (t: Todo) => {
    if (confirm(`Kustutan „${t.text}“? See kaob kõigi nimekirjast.`)) deleteTodo(t);
  };

  const Row = ({ t }: { t: Todo }) => (
    <li className={t.done ? 'td-done' : undefined}>
      <button className="td-check" role="checkbox" aria-checked={t.done} aria-label={t.done ? 'Märgi tegemata' : 'Märgi tehtuks'} onClick={() => toggle(t)}>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M5 12.5 10 17 19 7" /></svg>
      </button>
      <div>
        <p className="td-text">{t.text}</p>
        {t.note && <Note text={t.note} />}
        <p className="td-meta">
          {t.done && t.doneBy ? (
            <><span className="td-av" style={{ background: colorOf(t.doneBy) }}>{t.doneBy[0]}</span>{t.doneBy} tegi · {ago(t.doneAt!)}</>
          ) : (
            <><span className="td-av" style={{ background: colorOf(t.addedBy) }}>{t.addedBy[0]}</span>{t.addedBy} · {ago(t.createdAt)}</>
          )}
          {t.pending && <span className="td-pend">ootab saatmist</span>}
        </p>
      </div>
      <button className="td-del" aria-label="Kustuta" onClick={() => remove(t)}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </li>
  );

  return (
    <>
      <h1 className="serif td-title">Teha</h1>
      <p className="muted td-sum">
        {open.length} lahtist · {done.length} tehtud
        {pending > 0 && <> · {pending} muudatust ootab internetti</>}
      </p>

      <form className="td-add" onSubmit={submit}>
        <label htmlFor="td-new" className="visually-hidden">Pealkiri</label>
        <input
          id="td-new" ref={input} value={text} maxLength={200} enterKeyHint="next" autoComplete="off"
          placeholder="Pealkiri, nt „Broneeri takso“" onChange={(e) => setText(e.target.value)} onFocus={() => needName()}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); noteRef.current?.focus(); } }}
        />
        {text.length > 160 && <p className="td-count">{200 - text.length} märki veel. Pikem jutt käib kirjeldusse.</p>}
        <label htmlFor="td-note" className="visually-hidden">Kirjeldus</label>
        <textarea
          id="td-note" ref={noteRef} value={note} rows={2}
          placeholder="Kirjeldus (valikuline): kellaajad, lingid, detailid … nii pikk kui vaja"
          onChange={(e) => {
            setNote(e.target.value);
            e.target.style.height = 'auto';
            e.target.style.height = `${e.target.scrollHeight + 4}px`;
          }}
        />
        <button type="submit" className="btn btn-ink" disabled={!text.trim()}>Lisa nimekirja</button>
      </form>

      {open.length === 0 && done.length === 0 ? (
        <div className="td-empty">
          <p className="serif">Nimekiri on tühi</p>
          <p className="muted">Kõik näevad sama nimekirja ja igaüks saab lisada, ära märkida ja kustutada. Näiteks: „vaheta raha“, „osta SIM-kaart“, „broneeri Mũi Né takso“.</p>
        </div>
      ) : (
        <ul className="td-list">{open.map((t) => <Row key={t.id} t={t} />)}</ul>
      )}
      {open.length === 0 && done.length > 0 && <p className="td-all">Kõik tehtud.</p>}

      {done.length > 0 && (
        <section className="td-donebox">
          <button className="td-toggle" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>
            Tehtud ({done.length}) <span aria-hidden="true">{showDone ? '▴' : '▾'}</span>
          </button>
          {showDone && <ul className="td-list">{done.map((t) => <Row key={t.id} t={t} />)}</ul>}
        </section>
      )}
      {me && <p className="muted td-who">Sina oled {me}</p>}
    </>
  );
}
