import React, { useState, useRef, useCallback, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ViewToken,
  SafeAreaView,
  useWindowDimensions,
  RefreshControl,
  Platform,
  StatusBar,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FlashList } from "@shopify/flash-list";
import { Bell, ShieldCheck, PawPrint, MessageCircle, X, UserPlus } from "lucide-react-native";
import { useRouter, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import VideoPost from "@/components/VideoPost.native";
import VerticalAdCard from "@/components/VerticalAdCard.native";
import CommentsModal from "@/components/CommentsModal.native";
import ProfileSwitcherModal from "@/components/ProfileSwitcherModal.native";
import NotificationsModal from "@/components/NotificationsModal.native";
import GuestAuthModal from "@/components/GuestAuthModal";
import { type FeedPost } from "@/data/feedData";
import { useAuth } from "@/contexts/AuthContext";
import { api, normalizeMediaUrl } from "@/services/api";
import { formatRelativeTime } from "@/utils/timeAgo";
import { stopAllMediaPlayback } from "@/utils/audioSession";
import { getVideoThumbnailUrl } from "@/utils/mediaThumbnail";

export default function FeedScreen() {
  const insets = useSafeAreaInsets();
  const topSafeInset = Math.max(insets.top, Platform.OS === "android" ? ((StatusBar.currentHeight || 28) + 16) : 24);
  const { height: windowHeight } = useWindowDimensions();
  const router = useRouter();
  const { refresh, focusPostId } = useLocalSearchParams<{ refresh?: string; focusPostId?: string }>();
  const { activeProfile, switchProfile, user } = useAuth();
  const queryClient = useQueryClient();
  const listRef = useRef<any>(null);
  
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedPost, setSelectedPost] = useState<FeedPost | null>(null);
  const [commentsVisible, setCommentsVisible] = useState(false);
  const [profileSwitcherVisible, setProfileSwitcherVisible] = useState(false);
  const [notificationsVisible, setNotificationsVisible] = useState(false);
  const [hasUnreadNotification, setHasUnreadNotification] = useState(false);
  const [hasUnreadMessage, setHasUnreadMessage] = useState(false);
  const [guestAuthVisible, setGuestAuthVisible] = useState(false);
  const [show15SecBanner, setShow15SecBanner] = useState(false);
  const [feedVersion, setFeedVersion] = useState(0);

  // 15-second guest banner prompt
  useEffect(() => {
    if (!user) {
      const timer = setTimeout(() => {
        setShow15SecBanner(true);
      }, 15000);
      return () => clearTimeout(timer);
    }
  }, [user]);
  const [displayPosts, setDisplayPosts] = useState<FeedPost[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  const feedQuery = useQuery({
    queryKey: ["home-feed", String(focusPostId || "")],
    queryFn: async () => {
      const posts = await api.getFeedPosts(1, 10, focusPostId);
      return Array.isArray(posts) ? posts : [];
    },
  });

  useEffect(() => {
    if (!feedQuery.data) return;
    const merged = feedQuery.data.map((sp) => ({
      ...sp,
      time: formatRelativeTime(sp.createdAt || (sp as any)?.created_at || sp.time, sp.id),
    }));
    if (focusPostId) {
      const focusIdx = merged.findIndex((p) => String(p.id) === String(focusPostId));
      if (focusIdx > 0) {
        const [focusedItem] = merged.splice(focusIdx, 1);
        merged.unshift(focusedItem);
      }
    }
    setDisplayPosts(merged);
    setPage(1);
    setHasMore(feedQuery.data.length >= 10);
    setFeedVersion((v) => v + 1);
  }, [feedQuery.data, focusPostId]);

  useEffect(() => {
    if (!user?.id) {
      setHasUnreadNotification(false);
      return;
    }
    api.getNotifications(user.id).then((items) => {
      setHasUnreadNotification(items.some((item: any) => !item.read));
    });
  }, [user?.id]);

  const loadMorePosts = async () => {
    if (isLoadingMore || !hasMore) return;
    setIsLoadingMore(true);
    const nextPage = page + 1;
    try {
      const morePosts = await api.getFeedPosts(nextPage, 10);
      if (morePosts && morePosts.length > 0) {
        setDisplayPosts((prev) => {
          const existingIds = new Set(prev.map((p) => p.id));
          const filtered = morePosts.filter((p) => !existingIds.has(p.id));
          return [...prev, ...filtered];
        });
        setPage(nextPage);
        setHasMore(morePosts.length >= 10);
        setFeedVersion((v) => v + 1);
      } else {
        setHasMore(false);
      }
    } catch (e) {
      console.warn("Failed to load more posts:", e);
    } finally {
      setIsLoadingMore(false);
    }
  };

  const [isScreenFocused, setIsScreenFocused] = useState(true);

  useFocusEffect(
    useCallback(() => {
      setIsScreenFocused(true);
      void queryClient.invalidateQueries({ queryKey: ["home-feed"] });
      return () => {
        setIsScreenFocused(false);
        void stopAllMediaPlayback();
      };
    }, [queryClient])
  );

  useEffect(() => {
    if (!refresh) return;
    void queryClient.invalidateQueries({ queryKey: ["home-feed"] });
  }, [refresh, queryClient]);

  useEffect(() => {
    const socket = user?.id ? api.connectSocket(user.id) : api.connectSocket();
    if (socket) {
      const handlePostCreated = (newPost: any) => {
        const videoUrl = normalizeMediaUrl(newPost.videoUrl) || "";
        const rawImageUrl = normalizeMediaUrl(newPost.imageUrl) || "";
        const derivedThumb = getVideoThumbnailUrl(videoUrl, rawImageUrl);
        const mappedPost: FeedPost = {
          id: newPost.id,
          username: newPost.animalUsername || `@${(newPost.animalName || "pet").toLowerCase().replace(/\s+/g, "")}`,
          displayName: newPost.animalName || "Pet",
          avatar: newPost.animalAvatar || "🐾",
          time: formatRelativeTime(newPost.createdAt || newPost.created_at || newPost.time, newPost.id),
          createdAt: newPost.createdAt || newPost.created_at,
          caption: newPost.caption || "",
          hashtags: Array.isArray(newPost.tags) ? newPost.tags.map((t: string) => `#${t.replace(/^#/, "")}`).join(" ") : (newPost.tags || "#Animandler"),
          videoUrl,
          posterUrl: derivedThumb || rawImageUrl || videoUrl || "",
          imageUrl: rawImageUrl || derivedThumb || "",
          audioUrl: newPost.audioUrl,
          audioName: newPost.audioName,
          likes: newPost.likesCount || 0,
          comments: newPost.commentsCount || 0,
          saves: newPost.sharesCount || 0,
          commentsList: []
        };
        setDisplayPosts((prev) => [mappedPost, ...prev.filter(p => String(p.id) !== String(mappedPost.id))]);
        setFeedVersion((v) => v + 1);
        setActiveIndex(0);
        if (listRef.current) {
          try {
            listRef.current.scrollToOffset({ offset: 0, animated: true });
          } catch (error) {
            console.warn("Feed scroll position could not be restored", error);
          }
        }
      };

      const handlePostRemoved = ({ postId }: { postId: string }) => {
        setDisplayPosts((prev) => prev.filter((p) => String(p.id) !== String(postId)));
        setFeedVersion((v) => v + 1);
      };
      const handleFeedInvalidate = () => {
        void queryClient.invalidateQueries({ queryKey: ["home-feed"] });
      };
      const handleNewNotif = () => {
        setHasUnreadNotification(true);
      };
      const handleNotifsCleared = () => {
        setHasUnreadNotification(false);
      };
      const handleNewMsgAlert = () => {
        setHasUnreadMessage(true);
      };

      socket.on("post_created", handlePostCreated);
      socket.on("post_deleted", handlePostRemoved);
      socket.on("post_suspended", handlePostRemoved);
      socket.on("post_restored", handleFeedInvalidate);
      socket.on("ad_updated", handleFeedInvalidate);
      socket.on("ad_deleted", handleFeedInvalidate);
      socket.on("new_notification", handleNewNotif);
      socket.on("notifications_cleared", handleNotifsCleared);
      socket.on("new_message_alert", handleNewMsgAlert);

      return () => {
        socket.off("post_created", handlePostCreated);
        socket.off("post_deleted", handlePostRemoved);
        socket.off("post_suspended", handlePostRemoved);
        socket.off("post_restored", handleFeedInvalidate);
        socket.off("ad_updated", handleFeedInvalidate);
        socket.off("ad_deleted", handleFeedInvalidate);
        socket.off("new_notification", handleNewNotif);
        socket.off("notifications_cleared", handleNotifsCleared);
        socket.off("new_message_alert", handleNewMsgAlert);
      };
    }
  }, [user?.id, queryClient]);

  useEffect(() => {
    if (activeProfile?.id) {
      void queryClient.invalidateQueries({ queryKey: ["home-feed"] });
    }
  }, [activeProfile?.id, queryClient]);

  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: ViewToken[] }) => {
      if (viewableItems.length > 0 && viewableItems[0].index !== null && viewableItems[0].index !== undefined) {
        setActiveIndex(viewableItems[0].index);
      }
    }
  ).current;

  const viewabilityConfig = useRef({
    itemVisiblePercentThreshold: 50,
    waitForInteraction: false,
    minimumViewTime: 0,
  }).current;

  const [feedHeight, setFeedHeight] = useState(
    windowHeight > 120 ? Math.max(300, windowHeight - 62) : 600
  );

  const handleScroll = useCallback(
    (e: any) => {
      const offsetY = e.nativeEvent?.contentOffset?.y ?? 0;
      if (feedHeight > 0) {
        const nextIndex = Math.round(offsetY / feedHeight);
        if (nextIndex >= 0 && nextIndex < displayPosts.length && nextIndex !== activeIndex) {
          setActiveIndex(nextIndex);
        }
      }
    },
    [feedHeight, displayPosts.length, activeIndex]
  );

  return (
    <View 
      style={styles.container}
      onLayout={(e) => {
        const h = e.nativeEvent.layout.height;
        if (h > 100 && Math.abs(h - feedHeight) > 2) {
          setFeedHeight(h);
        }
      }}
    >
      {/* Floating Header */}
      <View style={[styles.topHeader, { top: topSafeInset + 14 }]}>
        <View style={styles.logoContainer}>
          <Text style={styles.logoText}>
            Anim<Text style={{ color: "#06b6d4" }}>andler</Text>
          </Text>
        </View>

        {/* Header Right Actions: Notifications */}
        <View style={styles.headerRight}>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => {
              setNotificationsVisible(true);
              setHasUnreadNotification(false);
            }}
          >
            <Bell size={19} color="#ffffff" />
            {hasUnreadNotification && <View style={styles.unreadBadge} />}
          </TouchableOpacity>
        </View>
      </View>

      {feedQuery.isError && displayPosts.length === 0 && (
        <View style={{ paddingHorizontal: 24, paddingTop: 24 }}>
          <Text style={{ color: "#e2e8f0", fontSize: 15, marginBottom: 12 }}>The feed could not be loaded.</Text>
          <TouchableOpacity onPress={() => void feedQuery.refetch()}>
            <Text style={{ color: "#2dd4bf", fontWeight: "700" }}>Try again</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Vertical Snap Video Feed with 50% threshold snap physics */}
      {feedHeight > 0 && (
        <FlashList
          ref={listRef}
          data={displayPosts}
          extraData={`${activeIndex}_${isScreenFocused}_${feedVersion}`}
          estimatedItemSize={feedHeight}
          pagingEnabled
          snapToInterval={feedHeight}
          snapToAlignment="start"
          decelerationRate="fast"
          disableIntervalMomentum={true}
          showsVerticalScrollIndicator={false}
          refreshing={isRefreshing}
          onRefresh={async () => {
            setIsRefreshing(true);
            await queryClient.invalidateQueries({ queryKey: ["home-feed"] });
            setIsRefreshing(false);
          }}
          onEndReached={loadMorePosts}
          onEndReachedThreshold={0.5}
          onScroll={handleScroll}
          scrollEventThrottle={16}
          onMomentumScrollEnd={handleScroll}
          onViewableItemsChanged={onViewableItemsChanged}
          viewabilityConfig={viewabilityConfig}
          keyExtractor={(item) => item.id.toString()}
          renderItem={({ item, index }) => (
            <View style={{ height: feedHeight }}>
              {(() => {
                const feedCanPlay =
                  isScreenFocused &&
                  !commentsVisible &&
                  !notificationsVisible &&
                  !profileSwitcherVisible &&
                  !guestAuthVisible &&
                  index === activeIndex;
                return item.isAd ? (
                  <VerticalAdCard post={item} isActive={feedCanPlay} />
                ) : (
                  <VideoPost
                    post={item}
                    isActive={feedCanPlay}
                    onCommentOpen={() => {
                      if (!user) {
                        setGuestAuthVisible(true);
                        return;
                      }
                      setSelectedPost(item);
                      setCommentsVisible(true);
                    }}
                    onAuthPrompt={() => setGuestAuthVisible(true)}
                  />
                );
              })()}
            </View>
          )}
        />
      )}

      {/* 15-Second Floating Guest Toast Prompt */}
      {show15SecBanner && !user && (
        <View style={styles.floatingGuestToast}>
          <View style={{ flex: 1, marginRight: 8 }}>
            <Text style={styles.toastTitle}>Your Pet World Awaits 🐾✨</Text>
            <Text style={styles.toastSubtitle} numberOfLines={2}>
              Join free to view your favourite pets, funny comics, games, pet events & the marketplace!
            </Text>
          </View>
          <TouchableOpacity
            style={styles.toastJoinBtn}
            onPress={() => {
              setShow15SecBanner(false);
              setGuestAuthVisible(true);
            }}
          >
            <Text style={styles.toastJoinBtnText}>Join Free</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.toastCloseBtn}
            onPress={() => setShow15SecBanner(false)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <X size={14} color="#94a3b8" />
          </TouchableOpacity>
        </View>
      )}

      {/* Guest Authentication Modal */}
      <GuestAuthModal
        visible={guestAuthVisible}
        onClose={() => setGuestAuthVisible(false)}
      />

      {/* Comments Sheet */}
      <CommentsModal
        post={selectedPost}
        visible={commentsVisible}
        onClose={() => setCommentsVisible(false)}
      />

      {/* Profile Switcher Modal */}
      <ProfileSwitcherModal
        visible={profileSwitcherVisible}
        onClose={() => setProfileSwitcherVisible(false)}
      />

      {/* Notifications Modal */}
      <NotificationsModal
        visible={notificationsVisible}
        onClose={() => setNotificationsVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0d1117",
  },
  topHeader: {
    position: "absolute",
    top: Platform.OS === "android" ? ((StatusBar.currentHeight || 44) + 14) : 48,
    left: 16,
    right: 16,
    zIndex: 100,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  logoText: {
    color: "#ffffff",
    fontSize: 22,
    fontWeight: "900",
    letterSpacing: 0.8,
  },
  logoContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(13, 17, 23, 0.72)",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.15)",
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
  },
  unreadBadge: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#2dd4bf",
    borderWidth: 1.5,
    borderColor: "#0d1117",
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(13, 17, 23, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.15)",
    alignItems: "center",
    justifyContent: "center",
  },
  floatingGuestToast: {
    position: "absolute",
    bottom: 24,
    left: 16,
    right: 16,
    zIndex: 120,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "rgba(15, 23, 42, 0.94)",
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1.5,
    borderColor: "#06b6d4",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.5,
    shadowRadius: 8,
    elevation: 8,
  },
  toastTitle: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "800",
    marginBottom: 2,
  },
  toastSubtitle: {
    color: "#94a3b8",
    fontSize: 11,
    lineHeight: 15,
  },
  toastJoinBtn: {
    backgroundColor: "#06b6d4",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    marginRight: 6,
  },
  toastJoinBtnText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "bold",
  },
  toastCloseBtn: {
    padding: 4,
  },
});
