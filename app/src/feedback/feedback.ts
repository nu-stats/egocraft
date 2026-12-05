// Feedback notes: what a person finds not working, missing or worth improving,
// typed in Help > Feedback and ideas and kept on this device (desktop: the
// file `feedback.md` in EgoCraft's own folder; web: the browser's own storage,
// with a Download notes button). Nothing is sent anywhere.
//
// The format is the one every Craft app writes, so one review can read them all:
//
//   # EgoCraft feedback
//
//   ## 3 | 2026-12-05 | Not working | new
//   Where: Measures
//   What the person typed, on as many lines as it has.
//
// This file works on the file's text only (no DOM, no disk), so the desktop
// window, the web page and the tests all use the same code.

/** The craft's name, which the first line of the file carries. */
export const CRAFT = 'EgoCraft';
/** The file's name in EgoCraft's folder (desktop). */
export const FILE_NAME = 'feedback.md';
/** The name of the file the web page saves. */
export const DOWNLOAD_NAME = 'feedback-egocraft.md';
/** The longest note kept, in characters; the rest is cut. */
export const MAX_NOTE = 10_000;
/** The most of a file that is read, in bytes. */
export const MAX_FILE_BYTES = 8 * 1024 * 1024;

export const KINDS = ['Not working', 'Missing', 'Improvement'] as const;
export type Kind = (typeof KINDS)[number];

/** What to write, for the window. */
export const KIND_HINTS: Record<Kind, string> = {
  'Not working': 'What you did, what you expected, and what happened instead (an error’s words help)',
  Missing: 'A screen, button, option or measure you looked for and did not find',
  Improvement: 'Anything that could be easier, clearer or quicker',
};

export interface Note {
  id: number;
  /** `YYYY-MM-DD`. */
  date: string;
  kind: Kind;
  /** `new` until reviewed; then `reviewed …` or `done …`, as the review writes it. */
  status: string;
  /** Where the person was: a screen or menu path. May be empty. */
  place: string;
  text: string;
}

const TOP = `# ${CRAFT} feedback\n\nNotes typed in Help > Feedback and ideas. They stay on this device. Each starts with \`## number | date | kind | status\`; the status is \`new\` until the notes are reviewed.\n`;

const kindOf = (label: string): Kind | null => KINDS.find((k) => k.toLowerCase() === label.trim().toLowerCase()) ?? null;

export const isNew = (n: Note): boolean => n.status.trim().toLowerCase() === 'new';

/** Date, status and place go on one line with no `|`. */
const oneLine = (s: string): string => s.replace(/[\n\r|]/g, ' ').trim();

function header(head: string): Note | null {
  // At most four parts; the status keeps any further `|`.
  const parts: string[] = [];
  let rest = head;
  while (parts.length < 3) {
    const i = rest.indexOf('|');
    if (i < 0) break;
    parts.push(rest.slice(0, i).trim());
    rest = rest.slice(i + 1);
  }
  parts.push(rest.trim());
  if (parts.length < 3) return null;
  if (!/^\d+$/.test(parts[0]!)) return null;
  const id = Number(parts[0]);
  if (!Number.isSafeInteger(id)) return null;
  const kind = kindOf(parts[2]!);
  if (!kind) return null;
  const status = parts.length > 3 ? parts[3]! : '';
  return { id, date: parts[1]!, kind, status: status || 'new', place: '', text: '' };
}

/** The notes in a file's text, oldest first. A block that cannot be read is left out. Never throws. */
export function parseNotes(text: string): Note[] {
  const notes: Note[] = [];
  let current: { note: Note; lines: string[] } | null = null;
  const finish = () => {
    if (current) {
      current.note.text = current.lines.join('\n').trim();
      notes.push(current.note);
    }
    current = null;
  };
  for (const line of String(text ?? '').split(/\r\n|\r|\n/)) {
    if (line.startsWith('## ')) {
      finish();
      const note = header(line.slice(3));
      current = note ? { note, lines: [] } : null;
      continue;
    }
    if (!current) continue;
    if (line.startsWith('Where: ') && current.lines.length === 0 && current.note.place === '') {
      current.note.place = line.slice(7).trim();
    } else if (line.startsWith(' ## ') || line.startsWith(' Where: ')) {
      // A line of the note that began `## ` or `Where: ` was saved with a space before it.
      current.lines.push(line.slice(1));
    } else {
      current.lines.push(line);
    }
  }
  finish();
  return notes;
}

/** The file's text for these notes. */
export function renderNotes(notes: readonly Note[]): string {
  let t = TOP;
  for (const n of notes) {
    t += `\n## ${n.id} | ${oneLine(n.date)} | ${n.kind} | ${oneLine(n.status) || 'new'}\n`;
    if (n.place.trim()) t += `Where: ${oneLine(n.place)}\n`;
    n.text.split(/\r\n|\r|\n/).forEach((line, k) => {
      // A line that would read as a new note's start, or a first line that
      // would read as the place, keeps a space before it.
      if (line.startsWith('## ') || (k === 0 && line.startsWith('Where: '))) t += ' ';
      t += `${line}\n`;
    });
  }
  return t;
}

/** `YYYY-MM-DD` in the person's own time zone. */
export function today(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** The text of a note as kept: trimmed, cut at MAX_NOTE characters (not in the middle of a character). */
export function clampNote(text: string): string {
  const t = text.trim();
  const chars = Array.from(t);
  return chars.length > MAX_NOTE ? chars.slice(0, MAX_NOTE).join('').trim() : t;
}

/** The file's text with a note added (number one more than the highest). Throws a plain message for an empty note. */
export function addNote(fileText: string, kind: Kind, place: string, text: string, date: string = today()): { text: string; note: Note } {
  const body = clampNote(text);
  if (!body) throw new Error('The note is empty.');
  const notes = parseNotes(fileText);
  const id = notes.reduce((m, n) => Math.max(m, n.id), 0) + 1;
  const note: Note = { id, date, kind, status: 'new', place: oneLine(place), text: body };
  return { text: renderNotes([...notes, note]), note };
}

/** The file's text with a note taken out. Throws when there is no such note. */
export function removeNote(fileText: string, id: number): string {
  const notes = parseNotes(fileText);
  const kept = notes.filter((n) => n.id !== id);
  if (kept.length === notes.length) throw new Error(`There is no note ${id}.`);
  return renderNotes(kept);
}

/** Every note as text to paste into a message, newest first. */
export function notesAsText(notes: readonly Note[]): string {
  return [...notes]
    .reverse()
    .map((n) => `${n.kind} (${n.date}, ${n.place || 'no place given'}, ${n.status})\n${n.text}\n\n`)
    .join('');
}

/** True when a file's text is too big to read (8 MB). */
export const tooBig = (text: string): boolean => text.length > MAX_FILE_BYTES;
