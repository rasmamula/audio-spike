/** Notices the phone shows by itself. No server and no Apple push service involved. */
import * as Notifications from 'expo-notifications';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

export async function allowNotices(): Promise<boolean> {
  const { granted } = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true } });
  return granted;
}

/** The same id replaces the previous notice instead of piling them up. */
export async function notice(title: string, body: string): Promise<void> {
  await Notifications.scheduleNotificationAsync({ identifier: 'playback', content: { title, body }, trigger: null });
}
