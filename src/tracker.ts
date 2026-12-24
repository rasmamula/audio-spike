/**
 * Turns the player's status updates into log lines a person can read after a locked
 * run: which clips played, which never did, gaps between clips, pauses and repeats.
 * No React or Expo imports, so it can be tested with `node --test`.
 */

export interface Status {
  currentIndex: number;
  currentTime: number;
  duration: number;
  playing: boolean;
  isBuffering: boolean;
  didJustFinish: boolean;
  /** How many clips the player holds. Fewer than the full list while clips are still being added. */
  trackCount?: number;
  error?: unknown;
}

export class Tracker {
  private index = 0;
  private heard = false;
  private startedAt = 0;
  private lastTime = 0;
  private duration = 0;
  private repeats = 0;
  private pausedAt: number | null = null;
  private pausedMs = 0;
  private everHeard = false;
  private previousEnd: number | null = null;
  private finished = false;
  private lastSoundAt = 0;
  private silentSince: number | null = null;
  private waitReported = false;
  private lastError = '';
  /** Positions that produced sound, and positions passed over in silence. */
  readonly played = new Set<number>();
  readonly silent = new Set<number>();

  private readonly labels: readonly string[];
  private readonly log: (line: string) => void;

  constructor(labels: readonly string[], log: (line: string) => void) {
    this.labels = labels;
    this.log = log;
  }

  update(s: Status, now: number): void {
    if (s.error) {
      const text = typeof s.error === 'string' ? s.error : JSON.stringify(s.error);
      if (text !== this.lastError) this.log(`ERROR ${text}`);
      this.lastError = text;
    }

    if (s.currentIndex !== this.index) this.moveTo(s.currentIndex);

    if (s.playing && s.currentTime > 0) {
      // Compare the clock with the playback position, so silence is caught even if
      // the player never reported it.
      const lost = this.heard ? now - this.lastSoundAt - Math.max(0, s.currentTime - this.lastTime) * 1000 : 0;
      this.lastSoundAt = now;
      this.silentSince = null;
      this.waitReported = false;
      if (!this.heard) this.start(s, now);
      else if (s.currentTime < this.lastTime - 0.3) {
        this.repeats += 1;
        this.log(`repeat ${this.repeats} of ${this.label(this.index)}`);
      }
      if (this.pausedAt !== null) {
        const ms = now - this.pausedAt;
        this.pausedMs += ms;
        this.pausedAt = null;
        this.log(`resumed ${this.label(this.index)} after ${seconds(ms)}`);
      } else if (lost > 1500) {
        this.pausedMs += lost;
        this.log(`sound returned in ${this.label(this.index)} after ${seconds(lost)} of silence`);
      }
      this.finished = false;
      this.lastTime = s.currentTime;
      if (s.duration > 0) this.duration = s.duration;
    } else if (!s.playing && !s.isBuffering && !s.didJustFinish && this.heard && this.pausedAt === null && !this.finished) {
      // A clip that has just ended also reports "not playing"; that is not a pause.
      const ended = this.duration > 0 && this.lastTime >= this.duration - 0.5;
      if (!ended) {
        this.pausedAt = now;
        this.log(`paused ${this.label(this.index)} at ${this.lastTime.toFixed(1)}s`);
      }
    }

    // Not paused, not finished, and still no sound: the player is stuck.
    if (!(s.playing && s.currentTime > 0) && this.pausedAt === null && !this.finished && !s.didJustFinish) {
      this.silentSince ??= now;
      if (!this.waitReported && now - this.silentSince >= 10_000) {
        this.waitReported = true;
        this.log(`ERROR no sound for 10s, waiting on ${this.label(this.index)}`);
      }
    }

    if (s.didJustFinish && !this.finished) {
      this.finished = true;
      if (!this.heard) this.markSilent(this.index);
      const more = s.trackCount !== undefined && s.trackCount < this.labels.length;
      this.log(more ? `RAN OUT after ${this.label(this.index)}: no more saved clips` : this.summary('FINISHED'));
    }
  }

  summary(prefix: string): string {
    const missing = [...this.silent].filter((i) => !this.played.has(i));
    const tail = missing.length ? ` NOT PLAYED: ${missing.map((i) => this.label(i)).join(', ')}` : '';
    return `${prefix}: ${this.played.size} of ${this.labels.length} clips played.${tail}`;
  }

  private moveTo(next: number): void {
    if (!this.heard) this.markSilent(this.index);
    // iOS can drop a failed clip before it ever becomes current, which shows up as a jump.
    for (let i = this.index + 1; i < next; i++) this.markSilent(i);

    const reachedEnd = this.heard && this.duration > 0 && this.lastTime >= this.duration - 0.8;
    this.previousEnd = reachedEnd ? this.startedAt + this.duration * 1000 + this.pausedMs : null;
    if (this.heard && !reachedEnd) {
      this.log(`left ${this.label(this.index)} early at ${this.lastTime.toFixed(1)}s of ${this.duration.toFixed(1)}s`);
    }
    this.index = next;
    this.heard = false;
    this.lastTime = 0;
    this.duration = 0;
    this.repeats = 0;
    this.pausedMs = 0;
    this.pausedAt = null;
    this.silentSince = null;
    this.waitReported = false;
  }

  private start(s: Status, now: number): void {
    this.heard = true;
    this.everHeard = true;
    this.played.add(this.index);
    this.startedAt = now - s.currentTime * 1000;
    const gap = this.previousEnd === null ? '' : `, gap ${Math.max(0, Math.round(this.startedAt - this.previousEnd))}ms`;
    this.log(`playing ${this.label(this.index)}${gap}`);
  }

  private markSilent(i: number): void {
    // Before the first sound there is nothing to skip: the player may still be loading.
    if (!this.everHeard && i === 0) {
      this.silent.add(i);
      return;
    }
    this.silent.add(i);
    this.log(`NOT PLAYED ${this.label(i)} (skipped, or left before it made a sound)`);
  }

  private label(i: number): string {
    return `#${i + 1} ${this.labels[i] ?? '?'}`;
  }
}

const seconds = (ms: number): string => (ms < 90_000 ? `${(ms / 1000).toFixed(1)}s` : `${(ms / 60_000).toFixed(1)} min`);
