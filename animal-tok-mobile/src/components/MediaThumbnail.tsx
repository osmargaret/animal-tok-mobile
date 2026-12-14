import React, { useState, useEffect } from "react";
import { View, Image, StyleSheet, Platform, type StyleProp, type ImageStyle, type ViewStyle } from "react-native";
import { useVideoPlayer, VideoView } from "expo-video";
import { getVideoThumbnailUrl, isVideoMediaUrl } from "@/utils/mediaThumbnail";

interface MediaThumbnailProps {
  videoUrl?: string | null;
  imageUrl?: string | null;
  posterUrl?: string | null;
  style?: StyleProp<ViewStyle & ImageStyle>;
  fallbackUri?: string;
}

function SilentFrameThumbnail({
  uri,
  style,
}: {
  uri: string;
  style?: StyleProp<ViewStyle>;
}) {
  const player = useVideoPlayer({ uri }, (p) => {
    p.muted = true;
    p.loop = false;
    p.pause();
  });

  useEffect(() => {
    return () => {
      try {
        player.muted = true;
        player.pause();
      } catch {}
    };
  }, [player]);

  if (Platform.OS === "web") {
    return (
      <video
        src={`${uri}#t=0.1`}
        muted
        playsInline
        preload="metadata"
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          backgroundColor: "#0d1117",
        }}
      />
    );
  }

  return (
    <View style={[styles.fill, style]} pointerEvents="none">
      <VideoView
        player={player}
        style={StyleSheet.absoluteFillObject}
        contentFit="cover"
        nativeControls={false}
        allowsFullscreen={false}
      />
    </View>
  );
}

/**
 * Displays the real thumbnail of a photo or video:
 * - Genuine imageUrl / posterUrl when present
 * - Cloudinary first-frame JPEG derived from videoUrl
 * - Muted paused first frame from local/raw video files
 */
export default function MediaThumbnail({
  videoUrl,
  imageUrl,
  posterUrl,
  style,
  fallbackUri,
}: MediaThumbnailProps) {
  const [imgError, setImgError] = useState(false);

  const directImage = getVideoThumbnailUrl(videoUrl, imageUrl) || getVideoThumbnailUrl(videoUrl, posterUrl);
  const rawVideo =
    (typeof videoUrl === "string" && videoUrl.trim()) ||
    (isVideoMediaUrl(posterUrl) ? String(posterUrl).trim() : "") ||
    (isVideoMediaUrl(imageUrl) ? String(imageUrl).trim() : "");

  if (directImage && !imgError) {
    return (
      <Image
        source={{ uri: directImage }}
        style={[styles.fill, style]}
        resizeMode="cover"
        onError={() => setImgError(true)}
      />
    );
  }

  if (rawVideo) {
    return <SilentFrameThumbnail uri={rawVideo} style={style} />;
  }

  if (fallbackUri) {
    return (
      <Image
        source={{ uri: fallbackUri }}
        style={[styles.fill, style]}
        resizeMode="cover"
      />
    );
  }

  return <View style={[styles.fill, { backgroundColor: "#0f172a" }, style]} />;
}

const styles = StyleSheet.create({
  fill: {
    width: "100%",
    height: "100%",
    overflow: "hidden",
    backgroundColor: "#0f172a",
  },
});

