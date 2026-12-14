import React, { useEffect, useId, useRef, useState } from "react";
import { View, Image, StyleSheet, Platform } from "react-native";
import { useVideoPlayer, VideoView } from "expo-video";
import { Audio } from "expo-av";
import {
  claimActiveMediaOwner,
  ensureForegroundAudioMode,
  isAppForeground,
  pauseVideoSafely,
  registerFeedSound,
  registerVideoPlayer,
  subscribeAppForeground,
  unloadSoundSafely,
  unregisterVideoPlayer,
} from "@/utils/audioSession";

interface ModalVideoPlayerProps {
  videoUrl?: string;
  imageUrl?: string;
  audioUrl?: string;
  isActive?: boolean;
  mediaOwnerId?: string;
}

function NativeModalVideo({
  uri,
  audioUrl,
  isActive,
  ownerId,
}: {
  uri: string;
  audioUrl?: string;
  isActive: boolean;
  ownerId: string;
}) {
  const [appActive, setAppActive] = useState(isAppForeground());
  const effectiveActive = isActive && appActive;
  const soundRef = useRef<Audio.Sound | null>(null);
  const soundTokenRef = useRef(0);

  const player = useVideoPlayer(uri ? { uri } : null, (p) => {
    p.loop = true;
    p.muted = !effectiveActive || Boolean(audioUrl);
  });

  useEffect(() => {
    return subscribeAppForeground(setAppActive);
  }, []);

  useEffect(() => {
    if (!player) return;
    registerVideoPlayer(ownerId, player);
    return () => {
      pauseVideoSafely(player);
      unregisterVideoPlayer(ownerId, player);
    };
  }, [ownerId, player]);

  useEffect(() => {
    if (!player) return;
    try {
      if (effectiveActive) {
        claimActiveMediaOwner(ownerId);
        player.muted = Boolean(audioUrl);
        player.play();
      } else {
        pauseVideoSafely(player);
      }
    } catch {}
    return () => {
      pauseVideoSafely(player);
    };
  }, [player, effectiveActive, audioUrl, ownerId]);

  useEffect(() => {
    let cancelled = false;
    const token = ++soundTokenRef.current;

    const syncCustomAudio = async () => {
      const existing = soundRef.current;
      soundRef.current = null;
      if (existing) {
        await unloadSoundSafely(existing);
      }
      if (!audioUrl || !effectiveActive || Platform.OS === "web") return;
      try {
        await ensureForegroundAudioMode();
        if (cancelled || soundTokenRef.current !== token || !isAppForeground()) return;
        const { sound } = await Audio.Sound.createAsync(
          { uri: audioUrl },
          { shouldPlay: false, isLooping: true, volume: 1.0 }
        );
        if (cancelled || soundTokenRef.current !== token || !isAppForeground()) {
          await unloadSoundSafely(sound);
          return;
        }
        claimActiveMediaOwner(ownerId);
        registerFeedSound(sound, ownerId);
        soundRef.current = sound;
        await sound.playAsync().catch(() => {});
      } catch {}
    };

    void syncCustomAudio();
    return () => {
      cancelled = true;
      soundTokenRef.current += 1;
      const toUnload = soundRef.current;
      soundRef.current = null;
      if (toUnload) {
        void unloadSoundSafely(toUnload);
      }
    };
  }, [audioUrl, effectiveActive, ownerId]);

  return (
    <VideoView
      player={player}
      style={styles.media}
      contentFit="cover"
      nativeControls={true}
      allowsFullscreen={true}
    />
  );
}

export function ModalVideoPlayer({
  videoUrl,
  imageUrl,
  audioUrl,
  isActive = true,
  mediaOwnerId,
}: ModalVideoPlayerProps) {
  const fallbackId = useId();
  const ownerId = mediaOwnerId || `modal_${fallbackId}`;

  if (videoUrl && Platform.OS === "web") {
    return (
      <View style={styles.container}>
        <video
          src={videoUrl}
          controls
          autoPlay={isActive}
          loop
          playsInline
          muted={!isActive || Boolean(audioUrl)}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            backgroundColor: "#000",
          }}
        />
      </View>
    );
  }

  if (videoUrl) {
    return (
      <View style={styles.container}>
        <NativeModalVideo
          uri={videoUrl}
          audioUrl={audioUrl}
          isActive={isActive}
          ownerId={ownerId}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Image
        source={{
          uri:
            imageUrl ||
            "https://images.unsplash.com/photo-1587300003388-59208cc962cb?w=600&fit=crop",
        }}
        style={styles.media}
        resizeMode="cover"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: "100%",
    height: "100%",
    backgroundColor: "#000",
  },
  media: {
    width: "100%",
    height: "100%",
  },
});
