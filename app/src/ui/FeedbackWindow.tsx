// Help > Feedback and ideas: a window where a person types what is not working,
// what is missing, or what could be better, and the notes are kept on this
// device (see ../feedback/feedback.ts for the format). Nothing is sent anywhere.

import { useEffect, useRef, useState } from 'react';
import { DOWNLOAD_NAME, KINDS, KIND_HINTS, MAX_NOTE, isNew, notesAsText } from '../feedback/feedback.ts';
import type { Kind, Note } from '../feedback/feedback.ts';
import { fileText, openNotes, removeSaved, saveNote } from '../feedback/session.ts';
import type { FeedbackStore } from '../feedback/session.ts';
import { download } from './common.tsx';
import { openFeedbackStore } from './feedbackStore.ts';

export function FeedbackWindow({ place, onClose }: { place: string; onClose: () => void }) {
  const [store, setStore] = useState<FeedbackStore | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind>('Not working');
  const [where, setWhere] = useState(place);
  const [text, setText] = useState('');
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [asking, setAsking] = useState<number | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let alive = true;
    void openFeedbackStore().then(async (s) => {
      const state = await openNotes(s);
      if (!alive) return;
      setStore(s);
      setNotes(state.notes);
      setProblem(state.problem);
    });
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    box.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const say = (t: string, error = false) => setMessage({ text: t, error });
  const fail = (e: unknown) => say((e as Error).message, true);

  const save = async () => {
    if (!store) return;
    try {
      const state = await saveNote(store, kind, where, text);
      setNotes(state.notes);
      setText('');
      say('Saved. Thank you.');
    } catch (e) {
      fail(e); // the typed text stays in the box
    }
  };
  const remove = async (id: number) => {
    if (!store) return;
    setAsking(null);
    try {
      setNotes((await removeSaved(store, id)).notes);
      say(`Removed note ${id}.`);
    } catch (e) {
      fail(e);
    }
  };
  const copyAll = async () => {
    try {
      await navigator.clipboard.writeText(notesAsText(notes));
      say('All the notes are on the clipboard.');
    } catch {
      say('This browser would not copy. Use Download notes instead.', true);
    }
  };
  const downloadNotes = async () => {
    if (!store) return;
    try {
      download(DOWNLOAD_NAME, await fileText(store), 'text/markdown');
    } catch (e) {
      fail(e);
    }
  };

  const ready = !!store && !problem;
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog feedback" role="dialog" aria-modal="true" aria-labelledby="feedback-title">
        <h2 id="feedback-title">Feedback and ideas</h2>
        <div className="dialog-body">
          <p className="muted small">
            Note what is not working, what you looked for and did not find, or what could be better. Notes stay on this device; nothing is sent anywhere.
          </p>
          <div className="row" role="radiogroup" aria-label="Kind of note">
            {KINDS.map((k) => (
              <label key={k} className="row" style={{ gap: 4 }}>
                <input type="radio" name="feedback-kind" checked={kind === k} onChange={() => setKind(k)} />
                {k}
              </label>
            ))}
          </div>
          <label htmlFor="feedback-where" className="small muted">Where (the screen you were on)</label>
          <input id="feedback-where" type="text" value={where} onChange={(e) => setWhere(e.target.value)} />
          <label htmlFor="feedback-text" className="small muted">{KIND_HINTS[kind]}</label>
          <textarea id="feedback-text" ref={box} rows={6} maxLength={MAX_NOTE} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row">
            <button className="primary" disabled={!ready || !text.trim()} onClick={() => void save()}>Save note</button>
            <button disabled={!notes.length} onClick={() => void copyAll()}>Copy all</button>
            {store?.where === 'browser' ? <button disabled={!ready || !notes.length} onClick={() => void downloadNotes()}>Download notes</button> : null}
            <button onClick={onClose}>Close</button>
          </div>
          {problem ? <p className="chip error" style={{ whiteSpace: 'normal', display: 'block', padding: '6px 10px' }}>{problem}</p> : null}
          {message ? <p role="status" className="small" style={message.error ? { color: 'var(--error)' } : undefined}>{message.text}</p> : null}
          <h3 style={{ marginBottom: 4 }}>Saved notes ({notes.length})</h3>
          {notes.length === 0 ? <p className="muted small">{store ? 'No notes yet.' : 'Opening…'}</p> : null}
          <ul className="feedback-notes">
            {notes.map((n) => (
              <li key={n.id}>
                <div className="row small">
                  <strong>{n.kind}</strong>
                  <span className="muted">{n.date}</span>
                  <span className={`chip ${isNew(n) ? 'info' : 'ok'}`}>{n.status}</span>
                  <span style={{ marginLeft: 'auto' }}>
                    {asking === n.id ? (
                      <>
                        Remove this note?{' '}
                        <button onClick={() => void remove(n.id)}>Yes</button> <button onClick={() => setAsking(null)}>No</button>
                      </>
                    ) : (
                      <button className="link" onClick={() => setAsking(n.id)}>Remove</button>
                    )}
                  </span>
                </div>
                {n.place ? <div className="muted small">Where: {n.place}</div> : null}
                <div style={{ whiteSpace: 'pre-wrap' }}>{n.text}</div>
              </li>
            ))}
          </ul>
          <p className="muted small">Kept in {store ? store.location : '…'}.</p>
        </div>
      </div>
    </div>
  );
}
