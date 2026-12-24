/** Saved log and downloaded clips, on the device. Web has its own version. */
import { Directory, File, Paths } from 'expo-file-system';

import type { Clip } from './scenarios';

const logFile = new File(Paths.document, 'audio-spike.log');
const clipDir = new Directory(Paths.document, 'clips');
const aheadDir = new Directory(Paths.document, 'ahead');
const GIVE_UP_MS = 20_000;

export function readLog(): string[] {
  return logFile.exists ? logFile.textSync().split('\n').filter(Boolean) : [];
}

export function appendLog(line: string): void {
  if (!logFile.exists) logFile.create();
  logFile.write(`${line}\n`, { append: true });
}

export function clearLog(): void {
  if (logFile.exists) logFile.delete();
}

/**
 * Download every clip and return local addresses in playing order. Any failure stops
 * the run and names the clip, so a missing verse is caught before playback starts.
 */
export async function downloadClips(clips: readonly Clip[], onProgress: (text: string) => void): Promise<string[]> {
  if (!clipDir.exists) clipDir.create();
  const unique = [...new Map(clips.map((c) => [c.url, c])).values()];
  const local = new Map<string, string>();
  const waiting = [...unique];
  let done = 0;

  const worker = async (): Promise<void> => {
    for (let c = waiting.shift(); c; c = waiting.shift()) {
      const target = new File(clipDir, c.url.split('/').pop()!);
      if (!target.exists) {
        // Download under another name first, so an interrupted download is never played.
        const partial = new File(clipDir, `${target.name}.part`);
        if (partial.exists) partial.delete();
        try {
          await File.downloadFileAsync(c.url, partial, {
            // One big file would otherwise sit at "0 of 1" for minutes.
            onProgress: unique.length > 1 ? undefined : (p) => onProgress(`${Math.round(p.bytesWritten / 1e6)} of ${Math.round(p.totalBytes / 1e6)} MB`),
          });
        } catch (e) {
          waiting.length = 0;
          throw new Error(`Could not download ${c.surah}:${c.ayah}: ${e instanceof Error ? e.message : String(e)}`);
        }
        await partial.move(target);
      }
      local.set(c.url, new File(clipDir, c.url.split('/').pop()!).uri);
      onProgress(`${++done} of ${unique.length}`);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return clips.map((c) => local.get(c.url)!);
}

/** Start the save-ahead test empty, so it always uses the network. */
export function clearAhead(): void {
  if (aheadDir.exists) aheadDir.delete();
  aheadDir.create();
}

/** Save one clip. Gives up after 20 seconds, because a weak connection can hang. */
export async function downloadAhead(clip: Clip): Promise<string> {
  const target = new File(aheadDir, clip.url.split('/').pop()!);
  const partial = new File(aheadDir, `${target.name}.part`);
  const giveUp = new AbortController();
  const timer = setTimeout(() => giveUp.abort(), GIVE_UP_MS);
  try {
    await File.downloadFileAsync(clip.url, partial, { idempotent: true, signal: giveUp.signal });
  } finally {
    clearTimeout(timer);
  }
  await partial.move(target);
  return new File(aheadDir, clip.url.split('/').pop()!).uri;
}
