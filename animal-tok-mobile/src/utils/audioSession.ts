import { AppState, AppStateStatus, Platform } from "react-native";
import { Audio } from "expo-av";

type ForegroundListener = (isForeground: boolean) => void;

export interface VideoPlayerLike {
  play?: () => void;
  pause?: () => void;
  muted?: boolean;
}

const previewSounds = new Set<Audio.Sound>();
const feedSounds = new Map<Audio.Sound, string | undefined>();
const videoPlayers = new Map<string, VideoPlayerLike>();
const foregroundListeners = new Set<ForegroundListener>();

let appStateSubAttached = false;
let activeMediaOwnerId: string | null = null;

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

export function pauseVideoSafely(player: VideoPlayerLike | null | undefined): void {
  if (!player) return;
  try {
    player.muted = true;
  } catch {}
  try {
    player.pause?.();
  } catch {}
}

export function registerVideoPlayer(ownerId: string, player: VideoPlayerLike | null | undefined): void {
  if (!ownerId || !player) return;
  ensureAppStateListener();
  videoPlayers.set(ownerId, player);
}

export function unregisterVideoPlayer(ownerId: string, player?: VideoPlayerLike | null): void {
  if (!ownerId) return;
  const existing = videoPlayers.get(ownerId);
  if (!player || existing === player) {
    videoPlayers.delete(ownerId);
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

export async function pauseAllFeedSounds(exceptOwnerId?: string): Promise<void> {
  const entries = Array.from(feedSounds.entries());
  await Promise.all(
    entries.map(async ([s, ownerId]) => {
      if (exceptOwnerId && ownerId === exceptOwnerId) return;
      try {
        await s.pauseAsync();
      } catch {}
    })
  );
}

export function claimActiveMediaOwner(ownerId: string): void {
  activeMediaOwnerId = ownerId;
  videoPlayers.forEach((player, id) => {
    if (id !== ownerId) {
      pauseVideoSafely(player);
    }
  });
  void stopAllPreviewSounds();
  void pauseAllFeedSounds(ownerId);
}

export async function stopAllActiveSounds(): Promise<void> {
  await Promise.all([stopAllPreviewSounds(), pauseAllFeedSounds()]);
}

export async function stopAllMediaPlayback(): Promise<void> {
  activeMediaOwnerId = null;
  videoPlayers.forEach((player) => {
    pauseVideoSafely(player);
  });
  await stopAllActiveSounds();
}

export function getActiveMediaOwnerId(): string | null {
  return activeMediaOwnerId;
}

function handleAppStateChange(nextState: AppStateStatus) {
  const nextFg = nextState !== "background" && nextState !== "inactive";
  if (!nextFg) {
    void stopAllMediaPlayback();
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

export function registerFeedSound(sound: Audio.Sound, ownerId?: string): void {
  ensureAppStateListener();
  feedSounds.set(sound, ownerId);
}

export function unregisterFeedSound(sound: Audio.Sound | null | undefined): void {
  if (sound) feedSounds.delete(sound);
}

