/**
 * Keeps a playlist fed with clips that are already saved, a few ahead of the one playing.
 * The player never holds a clip it cannot load, so a lost connection ends in a clean stop
 * after the last saved clip instead of a run of skipped ones.
 * No React or Expo imports, so it can be tested with `node --test`.
 */

export interface FeederOptions {
  count: number;
  /** How many clips to keep saved beyond the one playing. */
  ahead: number;
  /** Save clip `i` and return its local address. Rejects when it cannot. */
  fetchClip: (i: number) => Promise<string>;
  /** Clip `i` is saved. Called once per clip, in order. */
  onReady: (i: number, uri: string) => void;
  /** The first failure in a row. `lastSaved` is -1 when nothing is saved yet. */
  onLost: (i: number, lastSaved: number, reason: string) => void;
  onRecovered: (i: number, failures: number) => void;
  retryMs: number;
  wait?: (ms: number) => Promise<void>;
}

export class Feeder {
  private current = 0;
  private stopped = false;
  private wake: (() => void) | null = null;
  private readonly o: FeederOptions;

  constructor(options: FeederOptions) {
    this.o = options;
  }

  /** The clip playing now. Moving on makes room for more downloads. */
  setCurrent(i: number): void {
    if (i === this.current) return;
    this.current = i;
    this.wake?.();
  }

  stop(): void {
    this.stopped = true;
    this.wake?.();
  }

  async run(): Promise<void> {
    const wait = this.o.wait ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
    for (let i = 0; i < this.o.count; i++) {
      while (!this.stopped && i > this.current + this.o.ahead) {
        await new Promise<void>((r) => (this.wake = r));
        this.wake = null;
      }
      for (let failures = 0; !this.stopped; ) {
        try {
          const uri = await this.o.fetchClip(i);
          if (this.stopped) return;
          if (failures) this.o.onRecovered(i, failures);
          this.o.onReady(i, uri);
          break;
        } catch (e) {
          if (this.stopped) return;
          failures += 1;
          if (failures === 1) this.o.onLost(i, i - 1, e instanceof Error ? e.message : String(e));
          await wait(this.o.retryMs);
        }
      }
      if (this.stopped) return;
    }
  }
}
