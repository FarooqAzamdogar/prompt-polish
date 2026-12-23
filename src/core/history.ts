import type { Mode, RewriteOutcome } from './types';

export interface HistoryEntry {
  id: number;
  original: string;
  outcome: RewriteOutcome;
  /** Milliseconds since the epoch. */
  time: number;
}

/** What the panel shows for one entry: no full prompt text, just a short label. */
export interface HistoryItem {
  id: number;
  label: string;
  mode: Mode;
  time: number;
}

export const HISTORY_LIMIT = 10;

function label(text: string): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > 60 ? `${oneLine.slice(0, 57)}...` : oneLine;
}

/**
 * The most recent accepted rewrites of this editor session. Held in memory
 * only: nothing here is written to disk, settings or logs, and it is gone
 * when the window closes.
 */
export class SessionHistory {
  private entries: HistoryEntry[] = [];
  private nextId = 1;

  constructor(private readonly limit = HISTORY_LIMIT) {}

  /** Adds an accepted rewrite, newest first. An identical prompt and result is moved up, not duplicated. */
  add(original: string, outcome: RewriteOutcome, time = Date.now()): HistoryEntry {
    this.entries = this.entries.filter(
      (entry) =>
        !(entry.original === original && entry.outcome.improvedPrompt === outcome.improvedPrompt && entry.outcome.mode === outcome.mode),
    );
    const entry: HistoryEntry = { id: this.nextId++, original, outcome, time };
    this.entries.unshift(entry);
    this.entries.length = Math.min(this.entries.length, this.limit);
    return entry;
  }

  get(id: number): HistoryEntry | undefined {
    return this.entries.find((entry) => entry.id === id);
  }

  clear(): void {
    this.entries = [];
  }

  get size(): number {
    return this.entries.length;
  }

  items(): HistoryItem[] {
    return this.entries.map((entry) => ({ id: entry.id, label: label(entry.original), mode: entry.outcome.mode, time: entry.time }));
  }
}
