/** Saved log and downloaded clips, on the device. Web has its own version. */
import { Directory, File, Paths } from 'expo-file-system';

import type { Clip } from './scenarios';

const logFile = new File(Paths.document, 'audio-spike.log');
const clipDir = new Directory(Paths.document, 'clips');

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
export async function downloadClips(clips: readonly Clip[], onProgress: (done: number, total: number) => void): Promise<string[]> {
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
          await File.downloadFileAsync(c.url, partial);
        } catch (e) {
          waiting.length = 0;
          throw new Error(`Could not download ${c.surah}:${c.ayah}: ${e instanceof Error ? e.message : String(e)}`);
        }
        await partial.move(target);
      }
      local.set(c.url, new File(clipDir, c.url.split('/').pop()!).uri);
      onProgress(++done, unique.length);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return clips.map((c) => local.get(c.url)!);
}
