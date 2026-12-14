import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  Image,
  TouchableOpacity,
  useWindowDimensions,
  Animated,
  Easing,
  Linking,
  Platform,
  Share,
} from "react-native";
import { useVideoPlayer, VideoView } from "expo-video";
import { Audio } from "expo-av";
import {
  Heart,
  Share2,
  Bookmark,
  Volume2,
  VolumeX,
  Play,
  Pause,
  ExternalLink,
  Sparkles,
  ShieldCheck,
  Disc,
} from "lucide-react-native";
import { useRouter } from "expo-router";
import type { FeedPost } from "@/data/feedData";
import { api } from "@/services/api";
import { useAuth } from "@/contexts/AuthContext";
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

interface VerticalAdCardProps {
  post: FeedPost;
  isActive: boolean;
}

export default function VerticalAdCard({ post, isActive }: VerticalAdCardProps) {
  const router = useRouter();
  const { user } = useAuth();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [isLiked, setIsLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(Number(post.likes || 1420));
  const [isSaved, setIsSaved] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [audioPlaying, setAudioPlaying] = useState(isActive);
  const [ctaDoneLabel, setCtaDoneLabel] = useState<string | null>(null);
  const [appActive, setAppActive] = useState(isAppForeground());
  const soundObjRef = useRef<Audio.Sound | null>(null);
  const audioTokenRef = useRef(0);

  useEffect(() => {
    return subscribeAppForeground(setAppActive);
  }, []);

  const effectiveActive = isActive && appActive;
  const mediaOwnerId = `ad_${String(post.id)}`;

  // Subtle breathing / Ken-Burns animation for Image Ads
  const scaleAnim = useRef(new Animated.Value(1)).current;
  // Vinyl spinning animation for Audio Ads
  const spinAnim = useRef(new Animated.Value(0)).current;

  // Determine Ad Format
  const adType = post.adType || (post.videoUrl && post.videoUrl.trim().length > 0 ? "video" : post.audioUrl ? "audio" : "image");

  // Track impression once + active view after 2 seconds when visible
  const impressionLoggedRef = useRef(false);
  const viewLoggedRef = useRef(false);
  useEffect(() => {
    if (!isActive) return;
    if (!impressionLoggedRef.current) {
      impressionLoggedRef.current = true;
      api.recordAdImpression(String(post.id), user?.id);
    }
    if (!viewLoggedRef.current) {
      const timer = setTimeout(() => {
        if (!viewLoggedRef.current) {
          viewLoggedRef.current = true;
          api.recordAdView(String(post.id), user?.id);
        }
      }, 2000);
      return () => clearTimeout(timer);
    }
  }, [isActive, post.id, user?.id]);

  // Video Player instance
  const videoSource = adType === "video" && post.videoUrl ? { uri: post.videoUrl } : null;
  const player = useVideoPlayer(videoSource, (p) => {
    p.loop = true;
    p.muted = isMuted;
  });

  useEffect(() => {
    if (adType !== "video" || !player) return;
    registerVideoPlayer(mediaOwnerId, player);
    return () => {
      pauseVideoSafely(player);
      unregisterVideoPlayer(mediaOwnerId, player);
    };
  }, [mediaOwnerId, player, adType]);

  // Sync Video playback with effectiveActive
  useEffect(() => {
    if (adType === "video" && player) {
      try {
        if (effectiveActive) {
          claimActiveMediaOwner(mediaOwnerId);
          player.muted = isMuted;
          player.play();
        } else {
          pauseVideoSafely(player);
        }
      } catch {}
    }
    return () => {
      if (adType === "video" && player) {
        pauseVideoSafely(player);
      }
    };
  }, [effectiveActive, player, adType, isMuted, mediaOwnerId]);

  // Image Ken-Burns zoom effect
  useEffect(() => {
    if (adType === "image" && effectiveActive) {
      Animated.loop(
        Animated.sequence([
          Animated.timing(scaleAnim, {
            toValue: 1.08,
            duration: 6000,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(scaleAnim, {
            toValue: 1,
            duration: 6000,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ])
      ).start();
    } else {
      scaleAnim.setValue(1);
    }
  }, [effectiveActive, adType]);

  // Audio spinning vinyl effect & playback
  useEffect(() => {
    let isCancelled = false;
    const myToken = ++audioTokenRef.current;

    if (adType === "audio" && effectiveActive) {
      Animated.loop(
        Animated.timing(spinAnim, {
          toValue: 1,
          duration: 7000,
          easing: Easing.linear,
          useNativeDriver: true,
        })
      ).start();

      if (post.audioUrl) {
        (async () => {
          try {
            await ensureForegroundAudioMode();
            if (isCancelled || audioTokenRef.current !== myToken || !isAppForeground()) {
              return;
            }
            const { sound: s } = await Audio.Sound.createAsync(
              { uri: post.audioUrl! },
              { shouldPlay: false, isLooping: true, isMuted }
            );
            if (isCancelled || audioTokenRef.current !== myToken || !isAppForeground()) {
              await unloadSoundSafely(s);
              return;
            }
            claimActiveMediaOwner(mediaOwnerId);
            registerFeedSound(s, mediaOwnerId);
            soundObjRef.current = s;
            await s.playAsync().catch(() => {});
            if (!isCancelled && audioTokenRef.current === myToken) {
              setAudioPlaying(true);
            }
          } catch (e) {
            console.warn("Audio ad play error:", e);
          }
        })();
      }
    }

    return () => {
      isCancelled = true;
      audioTokenRef.current += 1;
      const existing = soundObjRef.current;
      soundObjRef.current = null;
      if (existing) {
        void unloadSoundSafely(existing);
      }
      setAudioPlaying(false);
    };
  }, [effectiveActive, adType, post.audioUrl]);

  // Sync mute state
  useEffect(() => {
    if (player) {
      player.muted = isMuted;
    }
    if (soundObjRef.current) {
      soundObjRef.current.setIsMutedAsync(isMuted).catch(() => {});
    }
  }, [isMuted, player]);

  const handleCtaPress = async () => {
    api.recordAdClick(String(post.id), user?.id);
    const action = post.ctaAction;

    if (action === "visit_link" && post.ctaUrl) {
      const targetUrl = String(post.ctaUrl).trim();
      try {
        const supported = await Linking.canOpenURL(targetUrl);
        await Linking.openURL(supported ? targetUrl : "https://animandler.com");
      } catch (e) {
        console.warn("Failed to open Visit Link URL:", e);
      }
      return;
    }

    if (action === "message") {
      if (!user) {
        router.push({ pathname: "/auth", params: { mode: "signup" } });
        return;
      }
      const recipientId = String(post.ownerId || post.targetId || post.id);
      router.push({
        pathname: "/(tabs)/message/[id]",
        params: {
          id: `dm_${recipientId}`,
          recipientId,
          name: post.advertiserName || post.title || "Creator",
          avatar: post.advertiserAvatar || "🐾",
        },
      });
      return;
    }

    if (action === "like" && post.targetId) {
      if (!user) {
        router.push({ pathname: "/auth", params: { mode: "signup" } });
        return;
      }
      try {
        await api.likePost(String(post.targetId), user.id);
        setIsLiked(true);
        setLikeCount((prev) => prev + 1);
        setCtaDoneLabel("❤️ Liked!");
      } catch {}
      return;
    }

    if (action === "follow" && post.targetId) {
      if (!user) {
        router.push({ pathname: "/auth", params: { mode: "signup" } });
        return;
      }
      try {
        await api.toggleFollow(String(post.targetId), user.id);
        setCtaDoneLabel("✓ Following");
      } catch {}
      return;
    }

    if (action === "watch" && player) {
      try {
        player.play();
      } catch {}
      return;
    }

    // Route promoted in-app items straight into their detail / booking / purchase screens
    if (post.targetType === "product" && post.targetId) {
      router.push({
        pathname: "/(tabs)/product/[id]",
        params: {
          id: String(post.targetId),
          name: post.title || "Promoted Pet Product",
          price: post.ctaPrice || "",
          rating: "5.0",
          seller: post.advertiserName || "Verified Seller",
          sellerId: post.ownerId || "",
          image: post.imageUrl || post.mediaUrl || "",
          category: post.category || "Pet Product",
        },
      });
      return;
    }
    if (post.targetType === "service" && post.targetId) {
      router.push({
        pathname: "/(tabs)/service/[id]",
        params: {
          id: String(post.targetId),
          name: post.title || "Promoted Pet Service",
          price: post.ctaPrice || "",
          rating: "5.0",
          provider: post.advertiserName || "Top Rated Pro",
          providerId: post.ownerId || "",
          image: post.imageUrl || post.mediaUrl || "",
          category: post.category || "Care Service",
          description: post.caption || "",
        },
      });
      return;
    }
    if (post.targetType === "event" && post.targetId) {
      router.push({
        pathname: "/(tabs)/explore",
        params: { initialTab: "events", focusEventId: String(post.targetId) },
      });
      return;
    }
    if (post.targetType === "profile" && post.targetId) {
      router.push(`/animal/${post.targetId}` as const);
      return;
    }
    if (post.targetType === "post" && post.targetId) {
      router.push({
        pathname: "/(tabs)/",
        params: { focusPostId: String(post.targetId) },
      });
      return;
    }

    const targetUrl = post.ctaUrl || "https://animandler.com";
    try {
      const supported = await Linking.canOpenURL(targetUrl);
      if (supported) {
        await Linking.openURL(targetUrl);
      } else {
        await Linking.openURL("https://animandler.com");
      }
    } catch (e) {
      console.warn("Failed to open CTA URL:", e);
    }
  };

  const handleShare = async () => {
    try {
      await Share.share({
        title: post.title || post.advertiserName || "Animandler Partner",
        message: `Check out ${post.advertiserName} on Animandler: ${post.caption} - ${post.ctaUrl || 'https://animandler.com'}`,
      });
    } catch (e) {}
  };

  const spin = spinAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "360deg"],
  });

  return (
    <View style={[styles.container, { width: windowWidth, height: windowHeight }]}>
      {/* ─── 1. MEDIA LAYER (Video, Picture, or Audio) ─── */}
      {adType === "video" && player ? (
        <VideoView
          player={player}
          style={StyleSheet.absoluteFillObject}
          contentFit="cover"
          nativeControls={false}
        />
      ) : adType === "image" ? (
        <Animated.Image
          source={{ uri: post.imageUrl || post.posterUrl || post.mediaUrl }}
          style={[StyleSheet.absoluteFillObject, { transform: [{ scale: scaleAnim }] }]}
          resizeMode="cover"
        />
      ) : (
        /* Audio Ad Backdrop with spinning disc & glow */
        <View style={[StyleSheet.absoluteFillObject, styles.audioBackdrop]}>
          <View style={styles.audioAmbientGlow} />
          <Animated.View style={[styles.vinylDisc, { transform: [{ rotate: spin }] }]}>
            <View style={styles.vinylGroove} />
            <Image
              source={{ uri: post.advertiserAvatar || post.posterUrl }}
              style={styles.vinylCenterAvatar}
            />
          </Animated.View>
          <View style={styles.audioWavePill}>
            <Sparkles size={14} color="#06b6d4" />
            <Text style={styles.audioWaveText}>Sponsored Audio • {post.audioName || "Artist Single"}</Text>
          </View>
        </View>
      )}

      {/* ─── 2. CINEMATIC GRADIENT OVERLAY ─── */}
      <View style={styles.vignetteOverlay} />

      {/* ─── 3. TOP SPONSOR BAR ─── */}
      <View style={styles.topSponsorRow}>
        <View style={styles.sponsorBadgeBox}>
          <ShieldCheck size={12} color="#000" />
          <Text style={styles.sponsorBadgeText}>
            {post.sponsorBadge ? post.sponsorBadge.toUpperCase() : "SPONSORED"}
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => setIsMuted(!isMuted)}
          style={styles.muteButton}
          activeOpacity={0.8}
        >
          {isMuted ? <VolumeX size={18} color="#fff" /> : <Volume2 size={18} color="#fff" />}
        </TouchableOpacity>
      </View>

      {/* ─── 4. RIGHT SIDE ACTIONS ─── */}
      <View style={styles.rightActionsColumn}>
        {/* Like */}
        <TouchableOpacity
          style={styles.actionBtn}
          onPress={() => {
            setIsLiked(!isLiked);
            setLikeCount(isLiked ? likeCount - 1 : likeCount + 1);
          }}
          activeOpacity={0.8}
        >
          <View style={[styles.actionIconCircle, isLiked && styles.actionIconLiked]}>
            <Heart size={24} color={isLiked ? "#2dd4bf" : "#06b6d4"} fill={isLiked ? "#2dd4bf" : "none"} />
          </View>
          <Text style={styles.actionCount}>{likeCount.toLocaleString()}</Text>
        </TouchableOpacity>

        {/* Bookmark / Save */}
        <TouchableOpacity
          style={styles.actionBtn}
          onPress={() => setIsSaved(!isSaved)}
          activeOpacity={0.8}
        >
          <View style={[styles.actionIconCircle, isSaved && styles.actionIconSaved]}>
            <Bookmark size={22} color={isSaved ? "#fbbf24" : "#ffffff"} fill={isSaved ? "#fbbf24" : "none"} />
          </View>
          <Text style={styles.actionCount}>{isSaved ? "Saved" : "Save"}</Text>
        </TouchableOpacity>

        {/* Share */}
        <TouchableOpacity style={styles.actionBtn} onPress={handleShare} activeOpacity={0.8}>
          <View style={styles.actionIconCircle}>
            <Share2 size={22} color="#ffffff" />
          </View>
          <Text style={styles.actionCount}>{post.saves || 42}</Text>
        </TouchableOpacity>
      </View>

      {/* ─── 5. BOTTOM ADVERTISER INFO & CALL TO ACTION ─── */}
      <View style={styles.bottomInfoContainer}>
        {/* Advertiser Header */}
        <View style={styles.advertiserHeader}>
          <Image
            source={{ uri: post.advertiserAvatar || post.avatar || "https://images.unsplash.com/photo-1628009368231-7bb7cfcb0def?w=150&auto=format&fit=crop&q=80" }}
            style={styles.advertiserLogo}
          />
          <View style={styles.advertiserTextWrap}>
            <View style={styles.advertiserNameRow}>
              <Text style={styles.advertiserName} numberOfLines={1}>
                {post.advertiserName || post.displayName}
              </Text>
              <ShieldCheck size={14} color="#06b6d4" />
            </View>
            <Text style={styles.advertiserCategory}>
              {post.category || "Verified Veterinary Partner"}
            </Text>
          </View>
        </View>

        {/* Headline */}
        {post.title ? (
          <Text style={styles.adTitle} numberOfLines={2}>
            {post.title}
          </Text>
        ) : null}

        {/* Caption */}
        <Text style={styles.adCaption} numberOfLines={3}>
          {post.caption}
        </Text>

        {/* High-Converting CTA Button */}
        <TouchableOpacity
          style={styles.ctaButton}
          onPress={handleCtaPress}
          activeOpacity={0.85}
        >
          <Text style={styles.ctaButtonText}>{ctaDoneLabel || post.ctaText || "Learn More"}</Text>
          <ExternalLink size={16} color="#ffffff" />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: "#0b0f19",
    position: "relative",
    justifyContent: "space-between",
    overflow: "hidden",
  },
  audioBackdrop: {
    backgroundColor: "#0f172a",
    alignItems: "center",
    justifyContent: "center",
  },
  audioAmbientGlow: {
    position: "absolute",
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: "rgba(6, 182, 212, 0.22)",
    shadowColor: "#06b6d4",
    shadowOpacity: 0.8,
    shadowRadius: 50,
  },
  vinylDisc: {
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: "#090d16",
    borderWidth: 6,
    borderColor: "#1e293b",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.7,
    shadowRadius: 20,
    elevation: 10,
  },
  vinylGroove: {
    position: "absolute",
    width: 170,
    height: 170,
    borderRadius: 85,
    borderWidth: 2,
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  vinylCenterAvatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 3,
    borderColor: "#06b6d4",
  },
  audioWavePill: {
    position: "absolute",
    bottom: 220,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: "rgba(15, 23, 42, 0.85)",
    borderWidth: 1,
    borderColor: "rgba(6, 182, 212, 0.4)",
  },
  audioWaveText: {
    color: "#e2e8f0",
    fontSize: 12,
    fontWeight: "700",
  },
  vignetteOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.35)",
    // Note: linear gradients in React Native can be achieved with expo-linear-gradient or layered backdrops
  },
  topSponsorRow: {
    position: "absolute",
    top: Platform.OS === "ios" ? 54 : 40,
    left: 16,
    right: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    zIndex: 20,
  },
  sponsorBadgeBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#f59e0b",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    shadowColor: "#f59e0b",
    shadowOpacity: 0.5,
    shadowRadius: 8,
    elevation: 4,
  },
  sponsorBadgeText: {
    color: "#000",
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.8,
  },
  muteButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(15, 23, 42, 0.75)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  rightActionsColumn: {
    position: "absolute",
    right: 14,
    bottom: 120,
    alignItems: "center",
    gap: 16,
    zIndex: 25,
  },
  actionBtn: {
    alignItems: "center",
  },
  actionIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(15, 23, 42, 0.75)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.18)",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.5,
    shadowRadius: 6,
  },
  actionIconLiked: {
    borderColor: "rgba(45, 212, 191, 0.85)",
    backgroundColor: "rgba(45, 212, 191, 0.22)",
  },
  actionIconSaved: {
    borderColor: "rgba(251, 191, 36, 0.6)",
  },
  actionCount: {
    color: "#ffffff",
    fontSize: 11,
    fontWeight: "700",
    marginTop: 4,
    textShadowColor: "rgba(0,0,0,0.8)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  bottomInfoContainer: {
    position: "absolute",
    left: 16,
    right: 80,
    bottom: Platform.OS === "ios" ? 44 : 26,
    zIndex: 20,
  },
  advertiserHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 8,
  },
  advertiserLogo: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: "#06b6d4",
  },
  advertiserTextWrap: {
    flex: 1,
  },
  advertiserNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  advertiserName: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "800",
    textShadowColor: "rgba(0,0,0,0.8)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  advertiserCategory: {
    color: "#06b6d4",
    fontSize: 12,
    fontWeight: "700",
  },
  adTitle: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "800",
    lineHeight: 20,
    marginBottom: 4,
    textShadowColor: "rgba(0,0,0,0.8)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  adCaption: {
    color: "rgba(255, 255, 255, 0.88)",
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 14,
    textShadowColor: "rgba(0,0,0,0.8)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  ctaButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#06b6d4",
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 12,
    shadowColor: "#06b6d4",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.6,
    shadowRadius: 12,
    elevation: 8,
  },
  ctaButtonText: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
});

