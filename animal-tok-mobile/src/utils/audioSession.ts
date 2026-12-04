import { AppState, AppStateStatus, Platform } from "react-native";
import { Audio } from "expo-av";

type ForegroundListener = (isForeground: boolean) => void;

const previewSounds = new Set<Audio.Sound>();
const feedSounds = new Set<Audio.Sound>();
const foregroundListeners = new Set<ForegroundListener>();

let appStateSubAttached = false;

/**
 * Configures Expo AV so audio stays foreground-only and ducks other audio on Android.
 */
export async function ensureForegroundAudioMode(): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    await Audio.setAudioModeAsync({
      allowsRecordingIOS: false,
      playsInSilentModeIOS: true,
      staysActiveInBackground: false,
      shouldDuckAndroid: true,
      playThroughEarpieceAndroid: false,
    });
  } catch {
    // Best-effort across platforms
  }
}

export async function unloadSoundSafely(sound: Audio.Sound | null | undefined): Promise<void> {
  if (!sound) return;
  previewSounds.delete(sound);
  feedSounds.delete(sound);
  try {
    await sound.stopAsync();
  } catch {}
  try {
    await sound.unloadAsync();
  } catch {}
}

export async function stopAllPreviewSounds(): Promise<void> {
  const list = Array.from(previewSounds);
  previewSounds.clear();
  await Promise.all(list.map((s) => unloadSoundSafely(s)));
}

export async function pauseAllFeedSounds(): Promise<void> {
  const list = Array.from(feedSounds);
  await Promise.all(
    list.map(async (s) => {
      try {
        await s.pauseAsync();
      } catch {}
    })
  );
}

export async function stopAllActiveSounds(): Promise<void> {
  await Promise.all([stopAllPreviewSounds(), pauseAllFeedSounds()]);
}

function handleAppStateChange(nextState: AppStateStatus) {
  const nextFg = nextState !== "background" && nextState !== "inactive";
  if (!nextFg) {
    void stopAllActiveSounds();
  }
  foregroundListeners.forEach((cb) => {
    try {
      cb(nextFg);
    } catch {}
  });
}

function ensureAppStateListener() {
  if (appStateSubAttached || Platform.OS === "web") return;
  appStateSubAttached = true;
  AppState.addEventListener("change", handleAppStateChange);
}

export function isAppForeground(): boolean {
  if (Platform.OS === "web") return true;
  const s = AppState.currentState;
  return s !== "background" && s !== "inactive";
}

export function subscribeAppForeground(listener: ForegroundListener): () => void {
  ensureAppStateListener();
  foregroundListeners.add(listener);
  return () => {
    foregroundListeners.delete(listener);
  };
}

export function registerPreviewSound(sound: Audio.Sound): void {
  ensureAppStateListener();
  previewSounds.add(sound);
}

export function unregisterPreviewSound(sound: Audio.Sound | null | undefined): void {
  if (sound) previewSounds.delete(sound);
}

export function registerFeedSound(sound: Audio.Sound): void {
  ensureAppStateListener();
  feedSounds.add(sound);
}

export function unregisterFeedSound(sound: Audio.Sound | null | undefined): void {
  if (sound) feedSounds.delete(sound);
}

