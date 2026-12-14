import React, { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  Image,
  TouchableOpacity,
  Animated,
  Easing,
  useWindowDimensions,
  Platform,
  Share,
  Alert,
} from "react-native";
import { useVideoPlayer, VideoView } from "expo-video";
import { Audio } from "expo-av";
import { Heart, MessageCircle, Share2, Music, Play, Volume2, VolumeX, Sparkles, Bookmark, Flag } from "lucide-react-native";
import Svg, { Defs, LinearGradient, Stop, Rect } from "react-native-svg";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useRouter } from "expo-router";
import type { FeedPost } from "@/data/feedData";
import { api } from "@/services/api";
import { useAuth } from "@/contexts/AuthContext";
import { formatRelativeTime } from "@/utils/timeAgo";
import { getFilterById } from "@/data/filters";
import { isPostSavedForProfile, toggleSavedPostForProfile } from "@/utils/savedPosts";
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

interface VideoPostProps {
  post: FeedPost;
  isActive: boolean;
  onCommentOpen?: () => void;
  onEventsOpen?: () => void;
  onAuthPrompt?: () => void;
}

export default function VideoPost({
  post,
  isActive,
  onCommentOpen,
  onEventsOpen,
  onAuthPrompt,
}: VideoPostProps) {
  if (!post) return null;

  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const router = useRouter();
  const { user, activeProfile } = useAuth();
  const [isLiked, setIsLiked] = useState(Boolean((post as any)?.isLiked));
  const [likeCount, setLikeCount] = useState(Number(post?.likes ?? (post as any)?.likesCount ?? 0));
  const [sharesCount, setSharesCount] = useState(Number(post?.saves ?? (post as any)?.sharesCount ?? 0));
  const [commentCount, setCommentCount] = useState(Number(post?.comments ?? (post as any)?.commentsCount ?? 0));
  const [isSaved, setIsSaved] = useState(false);
  const [savesCount, setSavesCount] = useState(Number(post?.saves ?? (post as any)?.savesCount ?? 0));
  const [isPlaying, setIsPlaying] = useState(isActive);
  const [appActive, setAppActive] = useState(isAppForeground());
  const [isMuted, setIsMuted] = useState(false);
  const [showMuteToast, setShowMuteToast] = useState(false);
  const muteToastTimer = useRef<any>(null);
  const [showPlayPulse, setShowPlayPulse] = useState(false);
  const scaleAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    return subscribeAppForeground(setAppActive);
  }, []);

  const effectiveActive = isActive && appActive;
  const mediaOwnerId = `post_${String(post.id)}`;

  // Sync real-time post stats when post changes & check saved state
  useEffect(() => {
    if (post) {
      setLikeCount(Number(post?.likes ?? (post as any)?.likesCount ?? 0));
      setSharesCount(Number(post?.saves ?? (post as any)?.sharesCount ?? 0));
      setCommentCount(Number(post?.comments ?? (post as any)?.commentsCount ?? 0));
      setSavesCount(Number(post?.saves ?? (post as any)?.savesCount ?? 0));
      setIsLiked(Boolean((post as any)?.isLiked));

      // Check saved posts in AsyncStorage
      const checkSaved = async () => {
        try {
          const stored = await AsyncStorage.getItem("animaltok_saved_posts");
          if (stored) {
            const list = JSON.parse(stored);
            if (Array.isArray(list)) {
              setIsSaved(list.some((p: any) => String(p.id) === String(post.id)));
            }
          }
        } catch (e) {}
      };
      checkSaved();
    }
  }, [post?.id, post?.likes, post?.comments, post?.saves]);

  const isVideo = Boolean(post.videoUrl && post.videoUrl.trim().length > 0 && !post.videoUrl.match(/\.(png|jpg|jpeg|webp|gif)$/i));

  // Modern expo-video player instance
  const videoSource = isVideo ? { uri: post.videoUrl } : null;
  const player = useVideoPlayer(videoSource, (p) => {
    p.loop = true;
    p.muted = isMuted || !!post.audioUrl;
  });

  useEffect(() => {
    if (!isVideo || !player) return;
    registerVideoPlayer(mediaOwnerId, player);
    return () => {
      pauseVideoSafely(player);
      unregisterVideoPlayer(mediaOwnerId, player);
    };
  }, [mediaOwnerId, player, isVideo]);

  useEffect(() => {
    setIsPlaying(effectiveActive);
    if (!effectiveActive) {
      if (isVideo && player) {
        pauseVideoSafely(player);
      }
      if (webAudioRef.current) {
        try {
          webAudioRef.current.pause();
          if (!isActive) webAudioRef.current.currentTime = 0;
        } catch (e) {}
      }
      if (nativeSoundRef.current) {
        try {
          nativeSoundRef.current.pauseAsync().catch(() => {});
          if (!isActive) nativeSoundRef.current.setPositionAsync(0).catch(() => {});
        } catch (e) {}
      }
    } else {
      claimActiveMediaOwner(mediaOwnerId);
      if (isVideo && player) {
        try {
          player.muted = isMuted || !!post.audioUrl;
          player.play();
        } catch (e) {}
      }
      if (webAudioRef.current && !isMuted) {
        try {
          webAudioRef.current.play().catch(() => {});
        } catch (e) {}
      }
      if (nativeSoundRef.current && !isMuted) {
        try {
          nativeSoundRef.current.playAsync().catch(() => {});
        } catch (e) {}
      }
    }
    return () => {
      if (isVideo && player) {
        pauseVideoSafely(player);
      }
    };
  }, [effectiveActive, isActive, isVideo, player, isMuted, post.audioUrl, mediaOwnerId]);

  useEffect(() => {
    if (player && isVideo) {
      player.muted = isMuted || !!post.audioUrl;
    }
  }, [isMuted, post.audioUrl, player, isVideo]);

  // Audio track playback for both images with audio and videos with custom sound
  const webAudioRef = useRef<any>(null);
  const nativeSoundRef = useRef<Audio.Sound | null>(null);
  const audioLoadTokenRef = useRef(0);
  const loadedAudioUrlRef = useRef<string | undefined>(undefined);

  // Unload prior native/web sound immediately if FlashList recycles this cell to a different audioUrl
  useEffect(() => {
    if (loadedAudioUrlRef.current !== post.audioUrl) {
      audioLoadTokenRef.current += 1;
      loadedAudioUrlRef.current = post.audioUrl;
      if (webAudioRef.current) {
        try {
          webAudioRef.current.pause();
        } catch {}
        webAudioRef.current = null;
      }
      const prevSound = nativeSoundRef.current;
      nativeSoundRef.current = null;
      if (prevSound) {
        void unloadSoundSafely(prevSound);
      }
    }
  }, [post.audioUrl]);

  useEffect(() => {
    let isCancelled = false;
    const myToken = ++audioLoadTokenRef.current;
    const shouldPlayAudio = Boolean(post.audioUrl && effectiveActive && isPlaying && !isMuted);

    const syncAudio = async () => {
      if (!post.audioUrl || !shouldPlayAudio) {
        if (webAudioRef.current) {
          try {
            webAudioRef.current.pause();
          } catch {}
        }
        if (nativeSoundRef.current) {
          nativeSoundRef.current.pauseAsync().catch(() => {});
        }
        return;
      }

      if (Platform.OS === "web" && typeof window !== "undefined") {
        if (!webAudioRef.current) {
          const audio = new window.Audio(post.audioUrl);
          audio.loop = true;
          webAudioRef.current = audio;
        }
        webAudioRef.current.play().catch(() => {});
        return;
      }

      try {
        await ensureForegroundAudioMode();
        if (isCancelled || audioLoadTokenRef.current !== myToken || !isAppForeground()) {
          return;
        }

        if (!nativeSoundRef.current) {
          const { sound } = await Audio.Sound.createAsync(
            { uri: post.audioUrl },
            { shouldPlay: false, isLooping: true, volume: 1.0 }
          );
          if (isCancelled || audioLoadTokenRef.current !== myToken || !isAppForeground()) {
            await unloadSoundSafely(sound);
            return;
          }
          registerFeedSound(sound, mediaOwnerId);
          nativeSoundRef.current = sound;
          loadedAudioUrlRef.current = post.audioUrl;
        }

        if (!isCancelled && audioLoadTokenRef.current === myToken && isAppForeground()) {
          claimActiveMediaOwner(mediaOwnerId);
          await nativeSoundRef.current.setIsMutedAsync(false).catch(() => {});
          await nativeSoundRef.current.playAsync().catch(() => {});
        }
      } catch (err) {
        console.warn("Native audio play error:", err);
      }
    };

    void syncAudio();

    return () => {
      isCancelled = true;
      audioLoadTokenRef.current += 1;
      if (webAudioRef.current) {
        try {
          webAudioRef.current.pause();
        } catch {}
      }
      if (nativeSoundRef.current) {
        nativeSoundRef.current.pauseAsync().catch(() => {});
      }
    };
  }, [effectiveActive, isPlaying, isMuted, post.audioUrl]);

  useEffect(() => {
    return () => {
      audioLoadTokenRef.current += 1;
      if (muteToastTimer.current) {
        clearTimeout(muteToastTimer.current);
      }
      if (webAudioRef.current) {
        try {
          webAudioRef.current.pause();
        } catch {}
        webAudioRef.current = null;
      }
      const soundToUnload = nativeSoundRef.current;
      nativeSoundRef.current = null;
      if (soundToUnload) {
        void unloadSoundSafely(soundToUnload);
      }
    };
  }, []);



  const getPillarBadge = () => {
    const text = `${post.caption || ""} ${post.hashtags || ""}`.toLowerCase();
    if (text.includes("sports") || text.includes("agility")) return { label: "🏆 Sports & Agility", color: "#f59e0b" };
    if (text.includes("gaming") || text.includes("game") || text.includes("play")) return { label: "🎮 Pet Gaming", color: "#8b5cf6" };
    if (text.includes("mating") || text.includes("breed") || text.includes("stud")) return { label: "🐾 Mating & Breeding", color: "#0d9488" };
    if (text.includes("vet") || text.includes("health") || text.includes("doctor")) return { label: "🩺 Vet Program", color: "#10b981" };
    if (text.includes("event") || text.includes("meetup")) return { label: "🎉 Pet Event", color: "#06b6d4" };
    return null;
  };

  useEffect(() => {
    if (!post || !post.id) return;

    // Connect to WebSocket for real-time like/share/comment updates
    const socket = api.connectSocket();
    if (!socket) return;

    const onStats = (data: { postId: string; likes: number; isLiked: boolean }) => {
      if (data && data.postId === post.id.toString()) {
        setLikeCount(data.likes);
      }
    };

    const onShare = (data: { postId: string; shares: number }) => {
      if (data && data.postId === post.id.toString()) {
        setSharesCount(data.shares);
      }
    };

    const onComment = (data: { postId: string; totalComments: number }) => {
      if (data && data.postId === post.id.toString()) {
        setCommentCount(data.totalComments);
      }
    };

    socket.on("post_stats_updated", onStats);
    socket.on("post_shared", onShare);
    socket.on("new_comment", onComment);

    return () => {
      socket.off("post_stats_updated", onStats);
      socket.off("post_shared", onShare);
      socket.off("new_comment", onComment);
    };
  }, [post?.id]);

  // Check saved state from AsyncStorage on mount / active profile switch
  useEffect(() => {
    let isMounted = true;
    const profileKeyId = activeProfile?.id || user?.id;
    isPostSavedForProfile(post.id, profileKeyId, user?.id).then((saved) => {
      if (isMounted) setIsSaved(saved);
    });
    return () => {
      isMounted = false;
    };
  }, [post?.id, activeProfile?.id, user?.id]);

  const handleReport = () => {
    if (!user) {
      onAuthPrompt?.();
      return;
    }
    const send = (reason: string) => {
      api.reportContent({
        targetType: "post",
        targetId: String(post.id),
        targetTitle: post.caption || post.username || "Post",
        reason,
      }).then(() => {
        Alert.alert("Report sent", "Thanks. We will review this post.");
      }).catch((error: any) => {
        Alert.alert("Report failed", error?.message || "Could not send this report.");
      });
    };
    Alert.alert("Report this post", "Choose a reason.", [
      { text: "Spam", onPress: () => send("Spam") },
      { text: "Harassment", onPress: () => send("Harassment") },
      { text: "Other", onPress: () => send("Other") },
      { text: "Cancel", style: "cancel" },
    ]);
  };

  const handleLike = async () => {
    if (!user && onAuthPrompt) {
      onAuthPrompt();
      return;
    }

    Animated.sequence([
      Animated.timing(scaleAnim, { toValue: 1.3, duration: 120, useNativeDriver: true }),
      Animated.timing(scaleAnim, { toValue: 1.0, duration: 120, useNativeDriver: true }),
    ]).start();

    // Optimistic UI Update
    const nextIsLiked = !isLiked;
    setIsLiked(nextIsLiked);
    setLikeCount((prev) => (nextIsLiked ? prev + 1 : Math.max(0, prev - 1)));

    // Send real-time call to backend
    const res = await api.likePost(post.id.toString(), user?.id);
    if (res) {
      setIsLiked(res.isLiked);
      setLikeCount(res.likesCount ?? res.likes ?? (res.isLiked ? likeCount + 1 : Math.max(0, likeCount - 1)));
    }
  };

  const handleShare = async () => {
    try {
      const shareUrl = post.videoUrl || post.imageUrl || "https://animal-tok-landingpage.vercel.app";
      const shareMsg = `Check out ${post.displayName}'s pet post on Animandler: "${post.caption}" 🐾\n${shareUrl}`;

      const result = await Share.share({
        title: `${post.displayName} on Animandler`,
        message: shareMsg,
        url: shareUrl,
      });

      if (result.action === Share.sharedAction) {
        setSharesCount((prev) => prev + 1);
        api.sharePost(post.id.toString()).then((res) => {
          if (res && (res.sharesCount !== undefined || res.shares !== undefined)) {
            setSharesCount(res.sharesCount ?? res.shares);
          }
        });
      }
    } catch (e: any) {
      console.warn("Share sheet error:", e);
    }
  };

  const handleSave = async () => {
    if (!user && onAuthPrompt) {
      onAuthPrompt();
      return;
    }

    const nextSaved = !isSaved;
    setIsSaved(nextSaved);
    setSavesCount((prev) => (nextSaved ? prev + 1 : Math.max(0, prev - 1)));

    try {
      const profileKeyId = activeProfile?.id || user?.id;
      await toggleSavedPostForProfile(post, nextSaved, profileKeyId, user?.id);
    } catch (e) {
      console.warn("Failed to persist saved post:", e);
    }
  };

  const handleProfilePress = () => {
    const animalId = post.animalId || (post as any)?.animal_id || post.username?.replace(/^@/, "") || "1";
    router.push(`/animal/${animalId}` as const);
  };

  const handleTogglePlay = () => {
    if (!effectiveActive) return;

    const nextState = !isPlaying;
    setIsPlaying(nextState);

    if (isVideo && player) {
      try {
        if (nextState) {
          player.play();
        } else {
          player.pause();
        }
      } catch (e) {}
    }

    if (webAudioRef.current) {
      try {
        if (nextState && !isMuted) {
          webAudioRef.current.play().catch(() => {});
        } else {
          webAudioRef.current.pause();
        }
      } catch (e) {}
    }

    if (nativeSoundRef.current) {
      try {
        if (nextState && !isMuted) {
          nativeSoundRef.current.playAsync().catch(() => {});
        } else {
          nativeSoundRef.current.pauseAsync().catch(() => {});
        }
      } catch (e) {}
    }
  };

  const handleToggleMute = (e?: any) => {
    e?.stopPropagation?.();
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);

    if (isVideo && player) {
      try {
        player.muted = nextMuted || !!post.audioUrl;
      } catch (err) {}
    }

    if (webAudioRef.current) {
      try {
        webAudioRef.current.muted = nextMuted;
        webAudioRef.current.volume = nextMuted ? 0 : 1;
        if (!nextMuted && isPlaying && effectiveActive) {
          webAudioRef.current.play().catch(() => {});
        }
      } catch (err) {}
    }
    if (nativeSoundRef.current) {
      try {
        nativeSoundRef.current.setIsMutedAsync(nextMuted).catch(() => {});
        if (!nextMuted && isPlaying && effectiveActive) {
          nativeSoundRef.current.playAsync().catch(() => {});
        }
      } catch (err) {}
    }

    setShowMuteToast(true);
    if (muteToastTimer.current) clearTimeout(muteToastTimer.current);
    muteToastTimer.current = setTimeout(() => setShowMuteToast(false), 1200);
  };

  const filterDef = getFilterById(post.filterId);
  const hasFilter = (post.filterId && post.filterId !== "normal") || (post.filterColor && post.filterColor !== "transparent");
  const scrimGradientId = `feedScrim_${String(post.id || "item").replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const scrimWidth = Math.max(Math.ceil(windowWidth || 420), 420);

  return (
    <View style={[styles.container, { width: '100%', height: '100%' }]}>
      {/* Background Video / Image Player with pointerEvents="none" */}
      <View style={[StyleSheet.absoluteFillObject, { width: '100%', height: '100%' }]} pointerEvents="none">
        {isVideo && player ? (
          <VideoView
            player={player}
            style={[
              StyleSheet.absoluteFillObject,
              { width: '100%', height: '100%' },
              Platform.OS === 'web' && filterDef.css !== 'none' ? ({ filter: filterDef.css } as any) : undefined
            ]}
            contentFit="cover"
            nativeControls={false}
            allowsFullscreen={false}
          />
        ) : (
          <Image
            source={{ uri: post.imageUrl || post.posterUrl || "https://images.unsplash.com/photo-1543466835-00a7907e9de1" }}
            style={[
              StyleSheet.absoluteFillObject,
              { width: '100%', height: '100%' },
              Platform.OS === 'web' && filterDef.css !== 'none' ? ({ filter: filterDef.css } as any) : undefined
            ]}
            resizeMode="cover"
          />
        )}

        {/* Native & Web Filter Tint Overlay */}
        {hasFilter && (
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFillObject,
              {
                backgroundColor: post.filterColor || filterDef.tintColor || "#000000",
                opacity: post.filterOpacity ?? filterDef.tintOpacity ?? 0.18,
              },
            ]}
          />
        )}
      </View>

      {/* Screen Tap Overlay to Toggle Play / Pause */}
      <TouchableOpacity
        activeOpacity={1}
        onPress={handleTogglePlay}
        style={StyleSheet.absoluteFillObject}
      >
        {/* Play Icon Indicator when Paused */}
        {isActive && !isPlaying && (
          <View style={styles.playPulseContainer} pointerEvents="none">
            <View style={styles.playPulseCircle}>
              <Play size={44} color="#ffffff" fill="#ffffff" />
            </View>
          </View>
        )}
      </TouchableOpacity>

      {/* Seamless continuous bottom gradient so overlay text stays crisp with zero visible lines */}
      {Platform.OS === "web" ? (
        <View
          style={[
            styles.gradientOverlay,
            {
              background:
                "linear-gradient(to top, rgba(6, 10, 18, 0.88) 0%, rgba(6, 10, 18, 0.56) 44%, rgba(6, 10, 18, 0.16) 78%, rgba(6, 10, 18, 0) 100%)",
            } as any,
          ]}
          pointerEvents="none"
        />
      ) : (
        <View style={styles.gradientOverlayNative} pointerEvents="none">
          <Svg width={scrimWidth} height={300}>
            <Defs>
              <LinearGradient
                id={scrimGradientId}
                gradientUnits="userSpaceOnUse"
                x1="0"
                y1="0"
                x2="0"
                y2="300"
              >
                <Stop offset="0" stopColor="#060a12" stopOpacity="0" />
                <Stop offset="0.22" stopColor="#060a12" stopOpacity="0.06" />
                <Stop offset="0.46" stopColor="#060a12" stopOpacity="0.26" />
                <Stop offset="0.7" stopColor="#060a12" stopOpacity="0.54" />
                <Stop offset="0.88" stopColor="#060a12" stopOpacity="0.76" />
                <Stop offset="1" stopColor="#060a12" stopOpacity="0.88" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width={scrimWidth} height={300} fill={`url(#${scrimGradientId})`} />
          </Svg>
        </View>
      )}

      {/* Center Toast Feedback for Mute / Unmute */}
      {showMuteToast && (
        <View style={styles.muteToastContainer} pointerEvents="none">
          <View style={[styles.muteToastPill, isMuted && styles.muteToastPillMuted]}>
            {isMuted ? (
              <>
                <VolumeX size={16} color="#06b6d4" />
                <Text style={styles.muteToastTextMuted}>Muted</Text>
              </>
            ) : (
              <>
                <Volume2 size={16} color="#06b6d4" />
                <Text style={styles.muteToastText}>Sound ON</Text>
              </>
            )}
          </View>
        </View>
      )}

      {/* Action Sidebar (Right Side) */}
      <View style={styles.actionSidebar}>
        {/* Profile Avatar Button */}
        <TouchableOpacity style={styles.avatarButton} onPress={handleProfilePress} activeOpacity={0.8}>
          <View style={styles.avatarCircle}>
            {post.avatar && (post.avatar.startsWith("http") || post.avatar.startsWith("data:") || post.avatar.startsWith("file:")) ? (
              <Image source={{ uri: post.avatar }} style={styles.avatarImg} resizeMode="cover" />
            ) : (
              <Text style={{ fontSize: 20 }}>{post.avatar || "🐾"}</Text>
            )}
          </View>
        </TouchableOpacity>

        {/* Like Button - Animandler teal when liked (no red colors) */}
        <TouchableOpacity style={styles.actionItem} onPress={handleLike} activeOpacity={0.75}>
          <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
            <View style={[styles.actionIconCircle, isLiked && styles.actionIconCircleLiked]}>
              <Heart
                size={23}
                color={isLiked ? "#2dd4bf" : "#06b6d4"}
                fill={isLiked ? "#2dd4bf" : "none"}
                strokeWidth={2.5}
              />
            </View>
          </Animated.View>
          <Text style={[styles.actionText, isLiked && { color: "#2dd4bf", fontWeight: "800" }]}>{likeCount}</Text>
        </TouchableOpacity>

        {/* Comment Button - Bolder, teal green, filled (not outline alone), reduced size */}
        <TouchableOpacity style={styles.actionItem} onPress={onCommentOpen} activeOpacity={0.75}>
          <View style={styles.actionIconCircle}>
            <MessageCircle
              size={23}
              color="#06b6d4"
              fill="#06b6d4"
              strokeWidth={2.6}
            />
          </View>
          <Text style={styles.actionText}>{commentCount}</Text>
        </TouchableOpacity>

        {/* Share Button - Displays native system share sheet (WhatsApp, Email, Facebook, etc.) */}
        <TouchableOpacity style={styles.actionItem} onPress={handleShare} activeOpacity={0.75}>
          <View style={styles.actionIconCircle}>
            <Share2
              size={21}
              color="#06b6d4"
              fill="#06b6d4"
              strokeWidth={2.6}
            />
          </View>
          <Text style={styles.actionText}>{sharesCount}</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.actionItem} onPress={handleReport} activeOpacity={0.75}>
          <View style={styles.actionIconCircle}>
            <Flag size={20} color="#06b6d4" strokeWidth={2.6} />
          </View>
          <Text style={styles.actionText}>Report</Text>
        </TouchableOpacity>

        {/* Save / Bookmark Button */}
        <TouchableOpacity style={styles.actionItem} onPress={handleSave} activeOpacity={0.75}>
          <View style={[styles.actionIconCircle, isSaved && styles.actionIconCircleSaved]}>
            <Bookmark
              size={21}
              color={isSaved ? "#2dd4bf" : "#06b6d4"}
              fill={isSaved ? "#2dd4bf" : "none"}
              strokeWidth={2.6}
            />
          </View>
          <Text style={[styles.actionText, isSaved && { color: "#2dd4bf", fontWeight: "700" }]}>{savesCount}</Text>
        </TouchableOpacity>
      </View>

      {/* Bottom Info Section */}
      <View style={styles.bottomInfo}>
        {/* Category Pillar Badge */}
        {getPillarBadge() && (
          <View style={[styles.pillarBadge, { backgroundColor: getPillarBadge()!.color }]}>
            <Text style={styles.pillarBadgeText}>{getPillarBadge()!.label}</Text>
          </View>
        )}

        <TouchableOpacity style={styles.userHeader} onPress={handleProfilePress}>
          <Text style={styles.displayName}>{post.displayName}</Text>
          <Text style={styles.username}>@{post.username ? post.username.replace(/^@+/, '') : 'pet'}</Text>
          <Text style={styles.timeTag}>• {formatRelativeTime(post.createdAt || (post as any)?.created_at || post.time, post.id)}</Text>
        </TouchableOpacity>

        <Text style={styles.caption} numberOfLines={2}>
          {post.caption}
        </Text>
        <Text style={styles.hashtags}>{post.hashtags}</Text>

        {/* Audio ticker with compact matching speaker button */}
        <View style={styles.audioRowContainer}>
          <TouchableOpacity
            style={[styles.prominentSpeakerBtn, isMuted && styles.prominentSpeakerBtnMuted]}
            onPress={handleToggleMute}
            activeOpacity={0.75}
            accessibilityLabel={isMuted ? "Unmute video" : "Mute video"}
          >
            {isMuted ? (
              <>
                <VolumeX size={12} color="#94a3b8" strokeWidth={2.4} />
                <Text style={styles.prominentSpeakerTextMuted}>MUTED</Text>
              </>
            ) : (
              <>
                <Volume2 size={12} color="#06b6d4" strokeWidth={2.4} />
                <Text style={styles.prominentSpeakerText}>SOUND</Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.audioTickerWrap}
            onPress={handleToggleMute}
            activeOpacity={0.8}
          >
            <Music size={13} color="#2dd4bf" />
            <Text style={styles.audioText} numberOfLines={1}>
              {post.audioName
                ? post.audioName.replace(/^[\s\u{1F3B5}\u{1F3B6}\u{1F3BC}\u{1F3A7}]+/u, "")
                : `Original Sound - ${post.displayName}'s Pet Log`}
            </Text>
            {post.audioName?.toLowerCase().includes("promoted") || post.audioName?.toLowerCase().includes("sponsored") ? (
              <View style={styles.audioPromotedTag}>
                <Sparkles size={10} color="#f59e0b" />
                <Text style={styles.audioPromotedText}>PROMO</Text>
              </View>
            ) : null}
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0d1117",
    position: "relative",
    overflow: "hidden",
  },
  video: {
    ...StyleSheet.absoluteFillObject,
  },
  gradientOverlay: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 300,
    backgroundColor: "transparent",
  },
  gradientOverlayNative: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 300,
    overflow: "hidden",
    backgroundColor: "transparent",
  },
  actionSidebar: {
    position: "absolute",
    right: 14,
    bottom: 80,
    alignItems: "center",
    gap: 16,
    zIndex: 20,
  },
  avatarButton: {
    marginBottom: 4,
  },
  avatarCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: "rgba(13, 17, 23, 0.75)",
    borderWidth: 2,
    borderColor: "#06b6d4",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.4,
    shadowRadius: 5,
    elevation: 4,
  },
  avatarImg: {
    width: 42,
    height: 42,
    borderRadius: 21,
    overflow: "hidden",
  },
  actionItem: {
    alignItems: "center",
  },
  actionIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(13, 17, 23, 0.72)",
    borderWidth: 1.5,
    borderColor: "rgba(6, 182, 212, 0.45)",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.4,
    shadowRadius: 5,
    elevation: 4,
  },
  actionIconCircleLiked: {
    borderColor: "rgba(45, 212, 191, 0.85)",
    backgroundColor: "rgba(45, 212, 191, 0.22)",
  },
  actionIconCircleSaved: {
    borderColor: "rgba(45, 212, 191, 0.8)",
    backgroundColor: "rgba(45, 212, 191, 0.22)",
  },
  actionText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "800",
    marginTop: 4,
    textShadowColor: "rgba(0, 0, 0, 0.9)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  bottomInfo: {
    position: "absolute",
    left: 16,
    right: 75,
    bottom: 52,
    zIndex: 20,
  },
  userHeader: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 6,
  },
  displayName: {
    color: "#ffffff",
    fontSize: 16.5,
    fontWeight: "800",
    textShadowColor: "rgba(0, 0, 0, 0.98)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  username: {
    color: "#f1f5f9",
    fontSize: 13.5,
    fontWeight: "700",
    textShadowColor: "rgba(0, 0, 0, 0.98)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  timeTag: {
    color: "#e2e8f0",
    fontSize: 12,
    fontWeight: "600",
    textShadowColor: "rgba(0, 0, 0, 0.98)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  caption: {
    color: "#ffffff",
    fontSize: 14.5,
    fontWeight: "600",
    lineHeight: 20,
    marginBottom: 4,
    textShadowColor: "rgba(0, 0, 0, 0.98)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  hashtags: {
    color: "#5eead4",
    fontSize: 13.5,
    fontWeight: "700",
    marginBottom: 8,
    textShadowColor: "rgba(0, 0, 0, 0.98)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  audioRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  audioText: {
    color: "#ffffff",
    fontSize: 12.5,
    fontWeight: "700",
    flexShrink: 1,
    textShadowColor: "rgba(0, 0, 0, 0.98)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  playPulseContainer: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  playPulseCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: "rgba(0, 0, 0, 0.55)",
    alignItems: "center",
    justifyContent: "center",
  },
  muteTag: {
    color: "#06b6d4",
    fontSize: 11,
    fontWeight: "bold",
    marginLeft: 4,
  },
  discContainer: {
    marginTop: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  discOuter: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#111827",
    borderWidth: 8,
    borderColor: "#1e293b",
    alignItems: "center",
    justifyContent: "center",
    elevation: 3,
  },
  discInner: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#06b6d4",
    alignItems: "center",
    justifyContent: "center",
  },
  pillarBadge: {
    alignSelf: "flex-start",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginBottom: 6,
  },
  pillarBadgeText: {
    color: "#ffffff",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  audioPromotedTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    backgroundColor: "rgba(245, 158, 11, 0.2)",
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    marginLeft: 4,
  },
  audioPromotedText: {
    color: "#fbbf24",
    fontSize: 9,
    fontWeight: "800",
  },
  audioRowContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 4,
  },
  prominentSpeakerBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "rgba(8, 51, 68, 0.88)",
    borderWidth: 1,
    borderColor: "#06b6d4",
    paddingHorizontal: 5.5,
    paddingVertical: 2,
    borderRadius: 9,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.25,
    shadowRadius: 1.5,
    elevation: 2,
  },
  prominentSpeakerBtnMuted: {
    backgroundColor: "rgba(13, 17, 23, 0.75)",
    borderColor: "rgba(148, 163, 184, 0.4)",
  },
  prominentSpeakerText: {
    color: "#06b6d4",
    fontSize: 8.5,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  prominentSpeakerTextMuted: {
    color: "#94a3b8",
    fontSize: 8.5,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  audioTickerWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  muteToastContainer: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 40,
  },
  muteToastPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(15, 23, 42, 0.9)",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: "rgba(6, 182, 212, 0.5)",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 8,
  },
  muteToastPillMuted: {
    borderColor: "rgba(6, 182, 212, 0.7)",
    backgroundColor: "rgba(15, 23, 42, 0.92)",
  },
  muteToastText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  muteToastTextMuted: {
    color: "#06b6d4",
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
});
