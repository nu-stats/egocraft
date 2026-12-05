// Where the feedback notes are kept.
//
// Desktop (Tauri window): feedback.md in EgoCraft's own folder, read and
// written by the program itself (see src-tauri/src/main.rs).
// Web page (browser, iPad): the browser's own storage (localStorage); the
// Download notes button saves them as a file.
// Nothing is sent over the network either way.

import { tooBig } from '../feedback/feedback.ts';
import type { FeedbackStore } from '../feedback/session.ts';


const KEY = 'egocraft-feedback-notes';

type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

function tauriInvoke(): Invoke | null {
  const internals = (globalThis as { __TAURI_INTERNALS__?: { invoke?: Invoke } }).__TAURI_INTERNALS__;
  return typeof internals?.invoke === 'function' ? internals.invoke.bind(internals) : null;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : typeof e === 'string' ? e : 'The notes could not be reached.');

/** The store for this front end. Never throws. */
export async function openFeedbackStore(): Promise<FeedbackStore> {
  const invoke = tauriInvoke();
  if (invoke) {
    let path = 'EgoCraft’s own folder';
    try {
      path = String(await invoke('feedback_path'));
    } catch {
      // The window can still say where the notes are kept in general terms.
    }
    return {
      where: 'file',
      location: path,
      read: async () => {
        try {
          return String(await invoke('feedback_read'));
        } catch (e) {
          throw new Error(message(e));
        }
      },
      write: async (text) => {
        try {
          await invoke('feedback_write', { text });
        } catch (e) {
          throw new Error(message(e));
        }
      },
    };
  }
  return {
    where: 'browser',
    location: 'this browser’s own storage (nothing is sent anywhere); use Download notes to save them as a file',
    read: async () => {
      try {
        const text = localStorage.getItem(KEY) ?? '';
        if (tooBig(text)) throw new Error('The notes are too large to open (over 8 MB).');
        return text;
      } catch (e) {
        throw new Error(message(e));
      }
    },
    write: async (text) => {
      try {
        localStorage.setItem(KEY, text);
      } catch {
        throw new Error('This browser would not keep the note (private browsing, or no space left). Use Copy all to keep it.');
      }
    },
  };
}
