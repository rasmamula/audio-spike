/** What each test button plays. */

const BASE = 'https://verses.quran.com/Alafasy/mp3/';

export interface Clip {
  surah: number;
  ayah: number;
  url: string;
}

export interface Scenario {
  id: string;
  label: string;
  title: string;
  loop: 'none' | 'single' | 'all';
  /** Save clips a few ahead of the one playing, instead of queueing them all. */
  ahead?: boolean;
  clips: Clip[];
}

const pad3 = (n: number): string => String(n).padStart(3, '0');

export function clip(surah: number, ayah: number): Clip {
  return { surah, ayah, url: `${BASE}${pad3(surah)}${pad3(ayah)}.mp3` };
}

const surah = (number: number, verses: number): Clip[] =>
  Array.from({ length: verses }, (_, i) => clip(number, i + 1));

const ikhlas = surah(112, 4);

/** The whole surah as one file, as some reciters are only available. */
const wholeBaqarah: Clip = { surah: 2, ayah: 0, url: 'https://download.quranicaudio.com/quran/mishaari_raashid_al_3afaasee/002.mp3' };

export const SCENARIOS: readonly Scenario[] = [
  { id: 'yasin', label: 'Tests 1, 3, 4, 5, 8, 9: Ya-Sin (83 verses)', title: 'Ya-Sin', loop: 'none', clips: surah(36, 83) },
  { id: 'baqarah', label: 'Test 2: Al-Baqarah (286 verses)', title: 'Al-Baqarah', loop: 'none', clips: surah(2, 286) },
  { id: 'repeat-verse', label: 'Test 6a: repeat one verse', title: 'Repeat 112:1', loop: 'single', clips: [clip(112, 1)] },
  {
    id: 'queued-verse',
    label: 'Test 6b: same verse queued 20 times',
    title: 'Queued 112:1',
    loop: 'none',
    clips: Array.from({ length: 20 }, () => clip(112, 1)),
  },
  { id: 'repeat-surah', label: 'Test 6c: repeat Al-Ikhlas', title: 'Repeat Al-Ikhlas', loop: 'all', clips: ikhlas },
  {
    id: 'broken',
    label: 'Test 7: broken link at position 3',
    title: 'Broken link',
    loop: 'none',
    // Ya-Sin has no verse 999, so this address answers 404.
    clips: [ikhlas[0], ikhlas[1], clip(36, 999), ikhlas[2], ikhlas[3]],
  },
  { id: 'ahead', label: 'Test 10: Al-Baqarah, saved 5 verses ahead', title: 'Al-Baqarah ahead', loop: 'none', ahead: true, clips: surah(2, 286) },
  { id: 'whole', label: 'Test 11: Al-Baqarah as one file (121 MB)', title: 'Al-Baqarah one file', loop: 'none', clips: [wholeBaqarah] },
];
