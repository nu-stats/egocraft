// What the Feedback and ideas window does, apart from how it looks: open the
// notes, add one, remove one. It works on a `FeedbackStore` (a file on the
// desktop, browser storage on the web), so the same steps run in the window and
// in the tests. Every step reads the notes again before it writes, so a change
// made meanwhile (the review marking notes reviewed) is kept, and nothing is
// written over a file that could not be read.

import type { Kind, Note } from './feedback.ts';
import { addNote, parseNotes, removeNote } from './feedback.ts';

export interface FeedbackStore {
  /** `file`: a file on this computer; `browser`: this browser's own storage. */
  where: 'file' | 'browser';
  /** Where the notes are, in words, for the window. */
  location: string;
  /** The whole file's text ('' when there is none yet). Rejects with a plain message. */
  read(): Promise<string>;
  write(text: string): Promise<void>;
}

export interface FeedbackState {
  /** Newest first. */
  notes: Note[];
  /** Why the notes could not be opened (then nothing is written); null when all is well. */
  problem: string | null;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : 'The notes could not be reached.');

const newestFirst = (text: string): Note[] => parseNotes(text).reverse();

/** Opens the notes. Never throws. */
export async function openNotes(store: FeedbackStore): Promise<FeedbackState> {
  try {
    return { notes: newestFirst(await store.read()), problem: null };
  } catch (e) {
    return { notes: [], problem: message(e) };
  }
}

/** Saves a note; resolves with the notes as now kept. Rejects with a plain message (nothing is lost: the caller keeps the typed text). */
export async function saveNote(store: FeedbackStore, kind: Kind, place: string, text: string, date?: string): Promise<FeedbackState> {
  const before = await store.read();
  const { text: after } = addNote(before, kind, place, text, date);
  await store.write(after);
  return { notes: newestFirst(after), problem: null };
}

/** Removes a note; resolves with the notes as now kept. */
export async function removeSaved(store: FeedbackStore, id: number): Promise<FeedbackState> {
  const after = removeNote(await store.read(), id);
  await store.write(after);
  return { notes: newestFirst(after), problem: null };
}

/** The file's text, for the Download notes button. */
export const fileText = (store: FeedbackStore): Promise<string> => store.read();
