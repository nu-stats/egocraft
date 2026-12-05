// Feedback notes: the file format every Craft shares, and the steps behind the
// Feedback and ideas window.
import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_NOTE, addNote, clampNote, isNew, notesAsText, parseNotes, removeNote, renderNotes, today } from './feedback.ts';
import type { Note } from './feedback.ts';
import { openNotes, removeSaved, saveNote } from './session.ts';
import type { FeedbackStore } from './session.ts';

function memoryStore(initial = ''): FeedbackStore & { text: string; fail: boolean } {
  const s = {
    where: 'file' as const,
    location: 'memory',
    text: initial,
    fail: false,
    read: async () => s.text,
    write: async (t: string) => {
      if (s.fail) throw new Error('disk full');
      s.text = t;
    },
  };
  return s;
}

test('the file starts with the craft line and notes round-trip in the shared format', () => {
  let t = '';
  t = addNote(t, 'Not working', 'Measures', '  Run did nothing.\nTwice.  ', '2026-12-05').text;
  t = addNote(t, 'Improvement', '', 'Bigger fonts', '2026-12-06').text;
  assert.equal(t.split('\n')[0], '# EgoCraft feedback');
  assert.match(t, /\n## 1 \| 2026-12-05 \| Not working \| new\nWhere: Measures\nRun did nothing\.\nTwice\.\n/);
  assert.match(t, /\n## 2 \| 2026-12-06 \| Improvement \| new\nBigger fonts\n/);
  const notes = parseNotes(t);
  assert.deepEqual(
    notes.map((n) => [n.id, n.date, n.kind, n.status, n.place, n.text]),
    [
      [1, '2026-12-05', 'Not working', 'new', 'Measures', 'Run did nothing.\nTwice.'],
      [2, '2026-12-06', 'Improvement', 'new', '', 'Bigger fonts'],
    ],
  );
  assert.ok(notes.every(isNew));
  assert.equal(renderNotes(notes), t);
});

test('numbering is one more than the highest and a removed number is not reused while a higher stands', () => {
  let t = addNote('', 'Missing', '', 'a', '2026-12-05').text;
  t = addNote(t, 'Missing', '', 'b', '2026-12-05').text;
  t = removeNote(t, 1);
  assert.throws(() => removeNote(t, 1), /no note 1/);
  assert.equal(addNote(t, 'Missing', '', 'c', '2026-12-05').note.id, 3);
  assert.throws(() => addNote(t, 'Missing', '', '   '), /empty/);
});

test('a review’s status, odd kinds and bad blocks are read; nothing throws', () => {
  const text =
    '# EgoCraft feedback\n\n## 4 | 2026-12-05 | missing | reviewed 2026-12-06\nWhere: Help\nline one\n\n## not a note\n## 5 | 2026-12-05 | Nonsense | new\nskipped\n## 6 | 2026-12-05 | Improvement\nno status\n## 7 | 2026-12-05 | Missing | done 2026-12-07\r\nwindows line\r\n';
  const notes = parseNotes(text);
  assert.deepEqual(notes.map((n) => n.id), [4, 6, 7]);
  assert.equal(notes[0]!.kind, 'Missing');
  assert.equal(notes[0]!.status, 'reviewed 2026-12-06');
  assert.equal(isNew(notes[0]!), false);
  assert.equal(notes[0]!.place, 'Help');
  assert.equal(notes[0]!.text, 'line one');
  assert.equal(notes[1]!.status, 'new');
  assert.equal(notes[2]!.status, 'done 2026-12-07');
  assert.equal(notes[2]!.text, 'windows line');
  // the review's status survives the next save
  const again = addNote(text, 'Missing', '', 'x', '2026-12-08').text;
  assert.match(again, /## 4 \| 2026-12-05 \| Missing \| reviewed 2026-12-06/);
  assert.match(again, /## 8 \| 2026-12-08 \| Missing \| new/);
});

test('a bad file gives no notes, not a crash', () => {
  for (const bad of ['', '\0\0\0', '## ', '##', '## | | |', '## 99999999999999999999 | d | Missing | new\nx', '�� binary', 'no headers at all\njust text']) {
    assert.deepEqual(parseNotes(bad), [], JSON.stringify(bad));
  }
  assert.deepEqual(parseNotes(undefined as unknown as string), []);
  // a note added to a file of nothing but junk starts at 1 and keeps the craft line
  const { text, note } = addNote('\0\0 junk', 'Missing', '', 'ok', '2026-12-05');
  assert.equal(note.id, 1);
  assert.ok(text.startsWith('# EgoCraft feedback'));
});

test('lines that look like headers or places, and pipes, are kept safe', () => {
  const n: Note = { id: 1, date: '2026-12-05', kind: 'Improvement', status: 'new', place: 'a | b\nc', text: '## not a header\nWhere: not a place' };
  const back = parseNotes(renderNotes([n]));
  assert.equal(back.length, 1);
  assert.equal(back[0]!.text, n.text);
  assert.equal(back[0]!.place, 'a   b c');
  const m: Note = { ...n, place: '', text: 'Where: the menus\nare\n## here too' };
  const back2 = parseNotes(renderNotes([m]));
  assert.equal(back2.length, 1);
  assert.equal(back2[0]!.text, m.text);
  assert.equal(back2[0]!.place, '');
});

test('a long note is cut at 10,000 characters, never in the middle of a character', () => {
  assert.equal(clampNote('x'.repeat(MAX_NOTE + 500)).length, MAX_NOTE);
  const emoji = '😀'.repeat(MAX_NOTE + 5);
  const cut = clampNote(emoji);
  assert.equal(Array.from(cut).length, MAX_NOTE);
  assert.ok(!cut.includes('�'));
  const { text } = addNote('', 'Missing', '', 'y'.repeat(50_000), '2026-12-05');
  assert.equal(parseNotes(text)[0]!.text.length, MAX_NOTE);
});

test('Copy all gives every note, newest first', () => {
  let t = addNote('', 'Missing', 'Data', 'first', '2026-12-05').text;
  t = addNote(t, 'Not working', '', 'second', '2026-12-06').text;
  const out = notesAsText(parseNotes(t));
  assert.ok(out.indexOf('second') < out.indexOf('first'));
  assert.match(out, /Missing \(2026-12-05, Data, new\)\nfirst/);
  assert.match(out, /no place given/);
});

test('today is YYYY-MM-DD in the local time zone', () => {
  assert.equal(today(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('the window opens on the saved notes, newest first, and saves and removes through the store', async () => {
  const store = memoryStore();
  const opened = await openNotes(store);
  assert.deepEqual(opened, { notes: [], problem: null });
  await saveNote(store, 'Missing', 'Import', 'one', '2026-12-05');
  const two = await saveNote(store, 'Not working', 'Results', 'two', '2026-12-06');
  assert.deepEqual(two.notes.map((n) => n.text), ['two', 'one']);
  assert.ok(store.text.startsWith('# EgoCraft feedback'));
  // a status the review wrote while the window was open is kept
  store.text = store.text.replace('## 1 | 2026-12-05 | Missing | new', '## 1 | 2026-12-05 | Missing | reviewed 2026-12-07');
  const three = await saveNote(store, 'Improvement', '', 'three', '2026-12-08');
  assert.equal(three.notes.find((n) => n.id === 1)!.status, 'reviewed 2026-12-07');
  const after = await removeSaved(store, 2);
  assert.deepEqual(after.notes.map((n) => n.id), [3, 1]);
  await assert.rejects(removeSaved(store, 2), /no note 2/);
});

test('a note that cannot be saved is not lost to the window, and an unreadable file is never written over', async () => {
  const store = memoryStore();
  store.fail = true;
  await assert.rejects(saveNote(store, 'Missing', '', 'keep me', '2026-12-05'), /disk full/);
  assert.equal(store.text, '');
  const broken: FeedbackStore = {
    where: 'file',
    location: 'x',
    read: async () => {
      throw new Error('too large');
    },
    write: async () => assert.fail('must not write'),
  };
  assert.deepEqual(await openNotes(broken), { notes: [], problem: 'too large' });
  await assert.rejects(saveNote(broken, 'Missing', '', 'x'), /too large/);
});
