import { createAudioPlaylist, setAudioModeAsync, type AudioPlaylist } from 'expo-audio';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, Pressable, ScrollView, Share, StyleSheet, Switch, Text, View } from 'react-native';

import { SCENARIOS, type Scenario } from './src/scenarios';
import { appendLog, clearLog, downloadClips, readLog } from './src/storage';
import { Tracker, type Status } from './src/tracker';

interface Run {
  scenario: Scenario;
  playlist: AudioPlaylist;
  tracker: Tracker;
  unsubscribe: () => void;
}

const stamp = (): string => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [lines, setLines] = useState<string[]>(readLog);
  const [status, setStatus] = useState<Status | null>(null);
  const [downloaded, setDownloaded] = useState(false);
  const [busy, setBusy] = useState('');
  const [activeId, setActiveId] = useState('');
  const run = useRef<Run | null>(null);

  const log = useCallback((text: string) => {
    const line = `${stamp()} [${AppState.currentState}] ${text}`;
    appendLog(line);
    setLines((old) => [...old, line]);
  }, []);

  const stop = useCallback(() => {
    const r = run.current;
    if (!r) return;
    run.current = null;
    r.unsubscribe();
    r.playlist.pause();
    r.playlist.clearLockScreenControls();
    r.playlist.destroy();
    log(r.tracker.summary('STOPPED'));
    setStatus(null);
    setActiveId('');
  }, [log]);

  useEffect(() => {
    setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix', // lock-screen controls need this
    }).catch((e) => log(`ERROR audio mode: ${errorText(e)}`));

    const sub = AppState.addEventListener('change', (state) => {
      const s = run.current?.playlist.currentStatus;
      log(s ? `app is ${state}; clip #${s.currentIndex + 1} at ${s.currentTime.toFixed(1)}s, ${s.playing ? 'playing' : 'not playing'}` : `app is ${state}`);
    });
    return () => sub.remove();
  }, [log]);

  async function start(scenario: Scenario) {
    stop();
    log(`START ${scenario.title}, ${downloaded ? 'downloaded' : 'streaming'}, ${Platform.OS} ${Platform.Version ?? ''}`);
    let urls = scenario.clips.map((c) => c.url);
    if (downloaded) {
      try {
        setBusy('Downloading…');
        urls = await downloadClips(scenario.clips, (done, total) => setBusy(`Downloading ${done} of ${total}`));
      } catch (e) {
        log(`ERROR ${errorText(e)}`);
        return;
      } finally {
        setBusy('');
      }
    }

    const names = scenario.clips.map((c) => `${c.surah}:${c.ayah}`);
    const metadata = (i: number) => ({ title: `${scenario.title} ${names[i]}`, artist: 'Mishari al-Afasy', albumTitle: `Clip ${i + 1} of ${names.length}` });
    const tracker = new Tracker(names, log);
    const before = Date.now();
    const playlist = createAudioPlaylist({ sources: urls.map((uri) => ({ uri })), loop: scenario.loop, updateInterval: 250 });
    log(`queue of ${urls.length} created in ${Date.now() - before}ms`);

    const onStatus = playlist.addListener('playlistStatusUpdate', (s) => {
      tracker.update(s, Date.now());
      setStatus(s);
    });
    const onTrack = playlist.addListener('trackChanged', ({ currentIndex }) => playlist.updateLockScreenMetadata(metadata(currentIndex)));
    // Events alone can miss a pause, so sample the player too.
    const sampler = setInterval(() => {
      const s = playlist.currentStatus;
      tracker.update(s, Date.now());
      setStatus(s);
    }, 500);
    run.current = {
      scenario,
      playlist,
      tracker,
      unsubscribe: () => {
        clearInterval(sampler);
        onStatus.remove();
        onTrack.remove();
      },
    };
    setActiveId(scenario.id);
    playlist.setActiveForLockScreen(true, metadata(0), { showNextTrack: true, showPreviousTrack: true });
    playlist.play();
  }

  const act = (name: string, fn: (p: AudioPlaylist) => void) => () => {
    if (!run.current) return;
    log(`tapped ${name}`);
    fn(run.current.playlist);
  };

  const current = SCENARIOS.find((s) => s.id === activeId);
  const clip = current && status ? current.clips[status.currentIndex] : undefined;

  return (
    <View style={styles.page}>
      <StatusBar style="dark" />
      <Text style={styles.title}>Audio spike</Text>

      <Text style={styles.now}>
        {busy || (current && clip && status
          ? `${current.title} ${clip.surah}:${clip.ayah} (${status.currentIndex + 1} of ${current.clips.length}), ${status.playing ? 'playing' : status.isBuffering ? 'loading' : 'not playing'}`
          : 'Nothing playing')}
      </Text>

      <View style={styles.row}>
        <Button label="Previous" disabled={!current} onPress={act('previous', (p) => p.previous())} />
        <Button label={status?.playing ? 'Pause' : 'Play'} disabled={!current} onPress={act('play/pause', (p) => (p.playing ? p.pause() : p.play()))} />
        <Button label="Next" disabled={!current} onPress={act('next', (p) => p.next())} />
        <Button label="Stop" disabled={!current} onPress={stop} />
      </View>

      <View style={styles.row}>
        <Switch value={downloaded} onValueChange={setDownloaded} disabled={!!busy || Platform.OS === 'web'} accessibilityLabel="Download before playing" />
        <Text>Download before playing</Text>
      </View>

      <View style={styles.list}>
        {SCENARIOS.map((s) => (
          <Button key={s.id} label={s.label} disabled={!!busy} selected={s.id === activeId} onPress={() => void start(s)} />
        ))}
      </View>

      <View style={styles.row}>
        <Text style={styles.logTitle}>Log ({lines.length})</Text>
        <Button label="Share" disabled={!lines.length} onPress={() => void Share.share({ message: lines.join('\n') }).catch((e) => log(`ERROR share: ${errorText(e)}`))} />
        <Button
          label="Clear"
          disabled={!lines.length}
          onPress={() => {
            clearLog();
            setLines([]);
          }}
        />
      </View>
      <ScrollView style={styles.log}>
        {lines.slice(-200).reverse().map((l, i) => (
          <Text key={lines.length - i} style={/ERROR|NOT PLAYED/.test(l) ? styles.bad : styles.line}>
            {l}
          </Text>
        ))}
      </ScrollView>
    </View>
  );
}

function Button(p: { label: string; onPress: () => void; disabled?: boolean; selected?: boolean }) {
  return (
    <Pressable accessibilityRole="button" disabled={p.disabled} onPress={p.onPress} style={[styles.button, p.selected && styles.selected, p.disabled && styles.disabled]}>
      <Text style={p.selected ? styles.selectedText : undefined}>{p.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#fff', paddingTop: 60, paddingHorizontal: 16, gap: 10 },
  title: { fontSize: 22, fontWeight: '700' },
  now: { fontSize: 16, minHeight: 40 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  list: { gap: 6 },
  button: { borderWidth: 1, borderColor: '#888', borderRadius: 8, paddingVertical: 10, paddingHorizontal: 12 },
  selected: { backgroundColor: '#1c4e80', borderColor: '#1c4e80' },
  selectedText: { color: '#fff' },
  disabled: { opacity: 0.4 },
  logTitle: { flex: 1, fontWeight: '600' },
  log: { flex: 1 },
  line: { fontSize: 12, paddingVertical: 2 },
  bad: { fontSize: 12, paddingVertical: 2, color: '#b00020', fontWeight: '600' },
});
