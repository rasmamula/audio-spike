/** Web is only used to check the screen, so the log lives in memory and nothing is saved. */
import type { Clip } from './scenarios';

let lines: string[] = [];

export const readLog = (): string[] => [...lines];
export const appendLog = (line: string): void => void lines.push(line);
export const clearLog = (): void => void (lines = []);

export async function downloadClips(_clips: readonly Clip[], _onProgress: (text: string) => void): Promise<string[]> {
  throw new Error('Downloads are not available on web.');
}

export const clearAhead = (): void => {};

/** Checks that the clip can be fetched, so losing the connection behaves as on the phone. */
export async function downloadAhead(clip: Clip): Promise<string> {
  const res = await fetch(clip.url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return URL.createObjectURL(await res.blob());
}
