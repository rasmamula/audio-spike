import { createAudioPlaylist, setAudioModeAsync, type AudioPlaylist } from 'expo-audio';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, Pressable, ScrollView, Share, StyleSheet, Switch, Text, View } from 'react-native';

import { Feeder } from './src/feeder';
import { allowNotices, notice } from './src/notify';
import { SCENARIOS, type Scenario } from './src/scenarios';
import { appendLog, clearAhead, clearLog, downloadAhead, downloadClips, readLog } from './src/storage';
import { Tracker, type Status } from './src/tracker';

interface Run {
  scenario: Scenario;
  playlist: AudioPlaylist;
  tracker: Tracker;
  unsubscribe: () => void;
}

/** Small on purpose: about a minute of audio, so a lost connection is quick to test. */
const AHEAD = 5;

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
    const ahead = !!scenario.ahead;
    log(`START ${scenario.title}, ${ahead ? 'saving ahead' : downloaded ? 'downloaded' : 'streaming'}, ${Platform.OS} ${Platform.Version ?? ''}`);
    let urls = scenario.clips.map((c) => c.url);
    if (ahead) {
      clearAhead();
      try {
        log(`notices ${(await allowNotices()) ? 'allowed' : 'not allowed'}`);
      } catch (e) {
        log(`ERROR notices: ${errorText(e)}`);
      }
    } else if (downloaded) {
      try {
        setBusy('Downloading…');
        urls = await downloadClips(scenario.clips, (text) => setBusy(`Downloading ${text}`));
      } catch (e) {
        log(`ERROR ${errorText(e)}`);
        return;
      } finally {
        setBusy('');
      }
    }

    const names = scenario.clips.map((c) => `${c.surah}:${c.ayah || 'whole'}`);
    const metadata = (i: number) => ({ title: `${scenario.title} ${names[i]}`, artist: 'Mishari al-Afasy', albumTitle: `Clip ${i + 1} of ${names.length}` });
    const tracker = new Tracker(names, log);
    const before = Date.now();
    const playlist = createAudioPlaylist({ sources: ahead ? [] : urls.map((uri) => ({ uri })), loop: scenario.loop, updateInterval: 250 });
    log(ahead ? `saving ${AHEAD} clips ahead` : `queue of ${urls.length} created in ${Date.now() - before}ms`);

    // Set when the player used up every saved clip, so the next one has to be started.
    let ranOut = false;
    const tell = (title: string, body: string) => {
      log(`NOTICE ${title}: ${body}`);
      notice(title, body).catch((e) => log(`ERROR notice: ${errorText(e)}`));
    };
    const feeder = new Feeder({
      count: ahead ? scenario.clips.length : 0,
      ahead: AHEAD,
      retryMs: 3000,
      fetchClip: (i) => downloadAhead(scenario.clips[i]),
      onReady: (i, uri) => {
        log(`saved #${i + 1} ${names[i]}`);
        playlist.add({ uri });
        if (i === 0) playlist.play();
        else if (ranOut) {
          ranOut = false;
          log(`starting again at #${i + 1} ${names[i]}`);
          // On web the finished clip is still current; on iOS the added one already is.
          if (Platform.OS === 'web') playlist.next();
          playlist.play();
        }
      },
      onLost: (i, last, reason) => {
        log(`LOST CONNECTION saving #${i + 1} ${names[i]}: ${reason}`);
        tell('Connection lost', last < 0 ? 'Waiting for the internet.' : `Playback will stop after verse ${names[last]}.`);
      },
      onRecovered: (i, failures) => {
        log(`connection back at #${i + 1} ${names[i]} after ${failures} failed tries`);
        tell('Connection is back', 'Playback will continue.');
      },
    });

    const onStatus = playlist.addListener('playlistStatusUpdate', (s) => {
      tracker.update(s, Date.now());
      setStatus(s);
      if (ahead && s.didJustFinish && s.trackCount < names.length && !ranOut) {
        ranOut = true;
        tell('Playback stopped', `Stopped after verse ${names[s.trackCount - 1]}. No internet.`);
      }
    });
    const onTrack = playlist.addListener('trackChanged', ({ currentIndex }) => {
      feeder.setCurrent(currentIndex);
      playlist.updateLockScreenMetadata(metadata(currentIndex));
    });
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
        feeder.stop();
        clearInterval(sampler);
        onStatus.remove();
        onTrack.remove();
      },
    };
    setActiveId(scenario.id);
    playlist.setActiveForLockScreen(true, metadata(0), { showNextTrack: true, showPreviousTrack: true });
    if (ahead) void feeder.run();
    else playlist.play();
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
          <Text key={lines.length - i} style={/ERROR|NOT PLAYED|LOST|RAN OUT/.test(l) ? styles.bad : styles.line}>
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
  page: { flex: 1, backgroundColor: '#fff', paddingTop: 56, paddingHorizontal: 16, gap: 8 },
  title: { fontSize: 20, fontWeight: '700' },
  now: { fontSize: 16, minHeight: 40 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  list: { gap: 6 },
  button: { borderWidth: 1, borderColor: '#888', borderRadius: 8, paddingVertical: 7, paddingHorizontal: 12 },
  selected: { backgroundColor: '#1c4e80', borderColor: '#1c4e80' },
  selectedText: { color: '#fff' },
  disabled: { opacity: 0.4 },
  logTitle: { flex: 1, fontWeight: '600' },
  log: { flex: 1 },
  line: { fontSize: 12, paddingVertical: 2 },
  bad: { fontSize: 12, paddingVertical: 2, color: '#b00020', fontWeight: '600' },
});
