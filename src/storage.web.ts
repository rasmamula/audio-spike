/** Web is only used to check the screen, so the log lives in memory and nothing downloads. */
import type { Clip } from './scenarios';

let lines: string[] = [];

export const readLog = (): string[] => [...lines];
export const appendLog = (line: string): void => void lines.push(line);
export const clearLog = (): void => void (lines = []);

export async function downloadClips(_clips: readonly Clip[], _onProgress: (done: number, total: number) => void): Promise<string[]> {
  throw new Error('Downloads are not available on web.');
}
