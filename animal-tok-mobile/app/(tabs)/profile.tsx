import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Image,
  Dimensions,
  SafeAreaView,
  Alert,
  ActivityIndicator,
  Modal,
  Platform,
  StatusBar,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ShieldCheck,
  PawPrint,
  Award,
  LogOut,
  Grid,
  Heart,
  Bookmark,
  Edit2,
  Camera,
  Play,
  X,
  Music,
  Video as VideoIcon,
  Plus,
  ShoppingBag,
  Wrench,
  Calendar,
  Stethoscope,
  Store,
  MapPin,
  Users,
  Check,
  Star,
  PlusCircle,
  Trash2,
  CalendarDays,
  TrendingUp,
} from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAuth } from "@/contexts/AuthContext";
import { marketProducts, marketServices, ProductItem, ServiceItem } from "@/data/marketData";
import { useRouter, useFocusEffect } from "expo-router";
import { api } from "@/services/api";
import HostEventModal from "@/components/HostEventModal";
import EventDetailModal, { type EventDetailItem } from "@/components/EventDetailModal";
import PromoteModal from "@/components/PromoteModal";
import PromotionsManagerModal from "@/components/PromotionsManagerModal";
import type { PromoteTargetItem } from "@/utils/adBilling";
import { ModalVideoPlayer } from "@/components/ModalVideoPlayer";
import MediaThumbnail from "@/components/MediaThumbnail";
import { stopAllMediaPlayback } from "@/utils/audioSession";
import { getFilterById } from "@/data/filters";
import { getSavedPostsForProfile, toggleSavedPostForProfile } from "@/utils/savedPosts";
import { formatRelativeTime } from "@/utils/timeAgo";
import { useSwipeGesture } from "@/hooks/useSwipeGesture";

export default function ProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const topSafeInset = Math.max(insets.top, Platform.OS === "android" ? ((StatusBar.currentHeight || 28) + 16) : 24);
  const { activeProfile, user, switchProfile, switchToHandler, logout, pets } = useAuth();
  const [activeTab, setActiveTab] = useState<"grid" | "products" | "services" | "events" | "saved">("grid");
  const [savedPosts, setSavedPosts] = useState<any[]>([]);

  const [loading, setLoading] = useState(true);
  const [profileStats, setProfileStats] = useState<any>(null);
  const [selectedPost, setSelectedPost] = useState<any>(null);

  // Products, Services, Events owned or hosted by this profile
  const [userProducts, setUserProducts] = useState<ProductItem[]>([]);
  const [userServices, setUserServices] = useState<ServiceItem[]>([]);
  const [userEvents, setUserEvents] = useState<any[]>([]);
  const [hostEventModalVisible, setHostEventModalVisible] = useState(false);
  const [selectedEventDetail, setSelectedEventDetail] = useState<EventDetailItem | null>(null);
  const [promoteTarget, setPromoteTarget] = useState<PromoteTargetItem | null>(null);
  const [promotionsManagerVisible, setPromotionsManagerVisible] = useState(false);
  const [serviceAppointments, setServiceAppointments] = useState<any[]>([]);
  const [orderCount, setOrderCount] = useState(0);
  const [isScreenFocused, setIsScreenFocused] = useState(true);
  const prevProfileIdRef = React.useRef<string | undefined>(activeProfile?.id);

  const isAnimal = activeProfile?.type === "animal";
  const isVet = user?.role === "vet" || user?.accountType === "vet";
  const isBusiness = user?.role === "business" || user?.accountType === "business";

  const formatNumber = (num?: number | string | null) => {
    const val = typeof num === "number" ? num : Number(num) || 0;
    if (val >= 1000000) return (val / 1000000).toFixed(1) + "M";
    if (val >= 1000) return (val / 1000).toFixed(1) + "K";
    return val.toString();
  };

  const fetchStats = async (switchedProfile = false) => {
    setLoading(true);
    if (switchedProfile) {
      setProfileStats(null);
      setSavedPosts([]);
      setUserProducts([]);
      setUserServices([]);
      setUserEvents([]);
    }

    const activeProfId = activeProfile?.id || user?.id;

    // Load per-profile saved posts immediately
    try {
      const scopedSaved = await getSavedPostsForProfile(activeProfId, user?.id);
      setSavedPosts(scopedSaved);
    } catch {
      setSavedPosts([]);
    }

    let allPosts: any[] = [];

    // Also attempt fetching from server
    try {
      const serverPosts = await api.getFeedPosts(1, 40);
      if (serverPosts && Array.isArray(serverPosts)) {
        serverPosts.forEach((p) => {
          const formatted = {
            ...p,
            time: formatRelativeTime(p.createdAt || (p as any)?.created_at || p.time, p.id),
          };
          const existingIdx = allPosts.findIndex((existing) => String(existing.id) === String(p.id));
          if (existingIdx !== -1) {
            allPosts[existingIdx] = formatted;
          } else {
            allPosts.push(formatted);
          }
        });
      }
    } catch (e) {}

    if (isAnimal && activeProfile) {
      let animalData: any = null;
      try {
        animalData = await api.getAnimalProfile(activeProfile.id);
      } catch (e) {}

      // Find all posts belonging to this animal
      const animalPosts = allPosts.filter((p: any) => {
        const pAnimalId = p.animalId ? String(p.animalId).toLowerCase() : "";
        const curId = String(activeProfile.id).toLowerCase();
        if (pAnimalId && (pAnimalId === curId || pAnimalId === curId.replace(/^a_/, ""))) return true;

        const pUser = (p.username || "").toLowerCase().replace(/^@/, "");
        const curUser = (activeProfile.username || "").toLowerCase().replace(/^@/, "");
        if (pUser && curUser && (pUser === curUser || pUser.includes(curUser) || curUser.includes(pUser))) return true;

        const pName = (p.displayName || "").toLowerCase();
        const curName = (activeProfile.name || "").toLowerCase();
        if (pName && curName && (pName === curName || pName.includes(curName) || curName.includes(pName))) return true;

        return false;
      });

      // Sum likes on pet's posts
      const totalLikes = animalPosts.reduce((acc: number, p: any) => acc + (Number(p.likes) || 0), 0);

      // Follower count: real followers from profile/database (default 0)
      const followersCount = Number(animalData?.followers || 0);

      // Bio: DO NOT use Bailey's tennis ball bio for other pets!
      let petBio = activeProfile.bio;
      if (!petBio && animalData?.bio) {
        if (!animalData.bio.includes("tennis balls")) {
          petBio = animalData.bio;
        }
      }
      if (!petBio) {
        petBio = `Loving life on Animandler! 🐾`;
      }

      // Photos from profile gallery if any
      const galleryPhotos =
        activeProfile.photos && activeProfile.photos.length > 0
          ? activeProfile.photos
          : animalData?.photos
          ? animalData.photos
          : [];

      // Combine animal posts or fallback to gallery photos
      const displayPosts =
        animalPosts.length > 0
          ? animalPosts
          : galleryPhotos.map((photoUrl: string, idx: number) => ({
              id: `gallery_${idx}`,
              posterUrl: photoUrl,
              imageUrl: photoUrl,
              videoUrl: "",
              caption: `${activeProfile.name}'s Photo`,
              likes: 0,
              comments: 0,
            }));

      setProfileStats({
        followers: followersCount,
        following: 0,
        likes: totalLikes > 0 ? formatNumber(totalLikes) : "0",
        bio: petBio,
        coverImage: activeProfile.coverImage || animalData?.coverImage || "",
        photos: galleryPhotos,
        avatar: activeProfile.avatar || animalData?.avatar || "🐾",
        badges: [{ icon: "🏆", label: "Top Creator" }],
        posts: displayPosts,
      });
    } else if (user) {
      // Handler profile: collect posts from all pets managed by this handler AND handler's own direct posts
      const curUserId = user?.id ? String(user.id).toLowerCase() : "";
      const curUsername = user?.username ? user.username.toLowerCase().replace(/^@/, "") : "";

      const handlerPosts = allPosts.filter((p: any) => {
        const pAnimalId = p.animalId ? String(p.animalId).toLowerCase() : "";
        const pUserId = p.userId ? String(p.userId).toLowerCase() : "";
        const pHandlerId = p.handlerId ? String(p.handlerId).toLowerCase() : "";
        const pUsername = (p.username || "").toLowerCase().replace(/^@/, "");

        // Match handler's own direct posts
        if (curUserId && (pAnimalId === curUserId || pUserId === curUserId || pHandlerId === curUserId)) return true;
        if (curUsername && pUsername === curUsername) return true;
        const curName = (user?.name || "").toLowerCase().trim();
        const pDispName = (p.displayName || "").toLowerCase().trim();
        if (curName && pDispName && curName === pDispName) return true;

        // Match posts belonging to any pets owned by this handler
        return pets.some((pet) => {
          const petId = String(pet.id).toLowerCase();
          if (pAnimalId && (pAnimalId === petId || pAnimalId === petId.replace(/^a_/, ""))) return true;

          const petUser = (pet.username || "").toLowerCase().replace(/^@/, "");
          if (petUser && pUsername && (petUser === pUsername || pUsername.includes(petUser))) return true;

          const petName = (pet.name || "").toLowerCase();
          const pName = (p.displayName || "").toLowerCase();
          if (petName && pName && (petName === pName || pName.includes(petName))) return true;

          return false;
        });
      });

      const totalLikes = handlerPosts.reduce((acc: number, p: any) => acc + (Number(p.likes) || 0), 0);

      setProfileStats({
        followers: 0,
        following: 0,
        likes: totalLikes > 0 ? formatNumber(totalLikes) : "0",
        bio:
          (user as any)?.bio ||
          (pets.length > 0
            ? `Pet parent to ${pets.map((p) => p.name).join(", ")} 🐾`
            : "Sharing pet moments on Animandler 🐾"),
        coverImage: (user as any)?.coverImage || activeProfile?.coverImage || "",
        posts: handlerPosts,
      });
    }

    // Synchronize custom products, services, and events scoped to the active profile
    try {
      const curProfileId = String(activeProfile?.id || user?.id || "").toLowerCase();
      const curProfileName = String(activeProfile?.name || user?.name || "").toLowerCase().trim();
      const curUid = String(user?.id || "").toLowerCase();
      const curUname = (user?.name || "").toLowerCase().trim();

      const matchesActiveOwner = (itemIdField: string, itemNameField: string) => {
        if (isAnimal && activeProfile) {
          return (
            (curProfileId && itemIdField === curProfileId) ||
            (curProfileName && itemNameField === curProfileName)
          );
        }
        return (
          (curUid && itemIdField === curUid) ||
          (curUname && itemNameField === curUname)
        );
      };

      // 1. PRODUCTS
      let combinedProds: any[] = [];
      try {
        const storedProds = await AsyncStorage.getItem("animaltok_custom_products");
        if (storedProds) {
          const parsed = JSON.parse(storedProds);
          if (Array.isArray(parsed)) combinedProds.push(...parsed);
        }
      } catch (e) {}
      try {
        const serverProds = await api.getMarketplaceProducts();
        if (Array.isArray(serverProds)) {
          serverProds.forEach((sp: any) => {
            if (!combinedProds.some((p) => String(p.id) === String(sp.id))) {
              combinedProds.push(sp);
            }
          });
        }
      } catch (e) {}
      const myProds = combinedProds.filter((p: any) => {
        const sid = String(p.sellerId || p.userId || "").toLowerCase();
        const sname = String(p.sellerName || p.seller || "").toLowerCase().trim();
        return matchesActiveOwner(sid, sname);
      });
      setUserProducts(myProds);

      // 2. SERVICES
      let combinedSrvs: any[] = [];
      try {
        const storedSrvs = await AsyncStorage.getItem("animaltok_custom_services");
        if (storedSrvs) {
          const parsed = JSON.parse(storedSrvs);
          if (Array.isArray(parsed)) combinedSrvs.push(...parsed);
        }
      } catch (e) {}
      try {
        const serverSrvs = await api.getMarketplaceServices();
        if (Array.isArray(serverSrvs)) {
          serverSrvs.forEach((ss: any) => {
            if (!combinedSrvs.some((s) => String(s.id) === String(ss.id))) {
              combinedSrvs.push(ss);
            }
          });
        }
      } catch (e) {}
      const mySrvs = combinedSrvs.filter((s: any) => {
        const pid = String(s.providerId || s.sellerId || s.userId || "").toLowerCase();
        const pname = String(s.providerName || s.provider || "").toLowerCase().trim();
        return matchesActiveOwner(pid, pname);
      });
      setUserServices(mySrvs);

      // 3. EVENTS
      let combinedEvts: any[] = [];
      try {
        const storedEvts = await AsyncStorage.getItem("animaltok_custom_events");
        if (storedEvts) {
          const parsed = JSON.parse(storedEvts);
          if (Array.isArray(parsed)) combinedEvts.push(...parsed);
        }
      } catch (e) {}
      try {
        const serverEvts = await api.getEvents();
        if (Array.isArray(serverEvts)) {
          serverEvts.forEach((se: any) => {
            if (!combinedEvts.some((e) => String(e.id) === String(se.id))) {
              combinedEvts.push(se);
            }
          });
        }
      } catch (e) {}
      const myEvts = combinedEvts.filter((e: any) => {
        const oid = String(e.organizerId || e.userId || "").toLowerCase();
        const oname = String(e.organizerName || "").toLowerCase().trim();
        return matchesActiveOwner(oid, oname);
      });
      setUserEvents(myEvts);
    } catch (e) {
      console.warn("Error refreshing user marketplace items:", e);
    }

    setLoading(false);
  };

  const handleUnsavePost = async (post: any) => {
    try {
      const profileKeyId = activeProfile?.id || user?.id;
      await toggleSavedPostForProfile(post, false, profileKeyId, user?.id);
      setSavedPosts((prev) => prev.filter((p) => String(p.id) !== String(post.id)));
      setSelectedPost(null);
    } catch (err) {
      console.warn("Failed to remove saved post:", err);
    }
  };

  const handleDeletePost = (postId: string | number) => {
    const doDelete = async () => {
      const idStr = String(postId);
      try {
        // Immediate real-time UI removal
        setSelectedPost(null);
        const deleted = await api.deletePost(idStr);
        if (!deleted) {
          Alert.alert("Could not delete", "The post is still on the server.");
          fetchStats();
          return;
        }
        setProfileStats((prev: any) => {
          if (!prev) return prev;
          return {
            ...prev,
            posts: (prev.posts || []).filter((p: any) => String(p.id) !== idStr),
          };
        });

        fetchStats();
      } catch (err) {
        console.warn("Failed to delete post:", err);
      }
    };

    if (Platform.OS === "web") {
      if (typeof window !== "undefined" && window.confirm("Are you sure you want to permanently delete this post?")) {
        doDelete();
      }
    } else {
      Alert.alert(
        "Delete Post",
        "Are you sure you want to permanently take down this post? It will be removed from your profile and the feed.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Delete Post", style: "destructive", onPress: doDelete },
        ]
      );
    }
  };

  useEffect(() => {
    const didSwitch = prevProfileIdRef.current !== activeProfile?.id;
    prevProfileIdRef.current = activeProfile?.id;
    fetchStats(didSwitch);
  }, [activeProfile?.id, user?.id]);

  const loadServiceAppointments = async () => {
    try {
      const stored = await AsyncStorage.getItem("animaltok_service_bookings");
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          setServiceAppointments(parsed);
          return;
        }
      }
      setServiceAppointments([]);
    } catch {
      setServiceAppointments([]);
    }
  };

  const getUpcomingCountForService = (serviceId: string, serviceName: string) => {
    return serviceAppointments.filter((a: any) => {
      const match =
        a.serviceId === serviceId ||
        a.serviceName === serviceName ||
        (serviceId === "s1" && (a.serviceId === "srv_1" || a.serviceId === "s1"));
      if (!match) return false;
      const status = (a.status || "").toLowerCase();
      if (status === "past" || status === "completed" || status === "cancelled") return false;
      const dateStr = (a.appointmentDate || "").toLowerCase();
      if (dateStr.includes("yesterday") || dateStr.includes("last week")) return false;
      return true;
    }).length;
  };

  useFocusEffect(
    React.useCallback(() => {
      setIsScreenFocused(true);
      fetchStats(false);
      loadServiceAppointments();
      // Load order count from AsyncStorage
      AsyncStorage.getItem("animaltok_product_orders").then((raw) => {
        try {
          const list = raw ? JSON.parse(raw) : [];
          setOrderCount(Array.isArray(list) ? list.length : 0);
        } catch {
          setOrderCount(0);
        }
      });
      return () => {
        setIsScreenFocused(false);
        void stopAllMediaPlayback();
      };
    }, [activeProfile?.id, user?.id])
  );

  const handleDeleteAccount = () => {
    const run = async () => {
      try {
        await api.deleteAccount();
        await logout();
        router.replace("/auth");
      } catch (error: any) {
        Alert.alert("Could not delete account", error?.message || "Try again in a moment.");
      }
    };
    Alert.alert(
      "Delete account",
      "This permanently removes your account, pets, and posts. This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => { void run(); } },
      ]
    );
  };

  const handleLogout = async () => {
    const doSignOut = async () => {
      try {
        await logout();
      } finally {
        router.replace("/auth");
      }
    };

    if (Platform.OS === "web") {
      const ok = typeof window !== "undefined" ? window.confirm("Are you sure you want to sign out?") : true;
      if (ok) {
        await doSignOut();
      }
      return;
    }

    Alert.alert("Sign Out", "Are you sure you want to sign out?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Sign Out",
        style: "destructive",
        onPress: doSignOut,
      },
    ]);
  };

  const PROFILE_TABS: ("grid" | "products" | "services" | "events" | "saved")[] = [
    "grid",
    "products",
    "services",
    "events",
    "saved",
  ];

  const handleProfileSwipeLeft = () => {
    const idx = PROFILE_TABS.indexOf(activeTab);
    if (idx >= 0 && idx < PROFILE_TABS.length - 1) {
      setActiveTab(PROFILE_TABS[idx + 1]);
    }
  };

  const handleProfileSwipeRight = () => {
    const idx = PROFILE_TABS.indexOf(activeTab);
    if (idx > 0) {
      setActiveTab(PROFILE_TABS[idx - 1]);
    }
  };

  const isAnyModalOpen =
    hostEventModalVisible ||
    !!selectedPost ||
    !!selectedEventDetail ||
    !!promoteTarget ||
    promotionsManagerVisible;

  const swipeHandlers = useSwipeGesture({
    enabled: !isAnyModalOpen,
    onSwipeLeft: handleProfileSwipeLeft,
    onSwipeRight: handleProfileSwipeRight,
  });

  if (!user) {
    return (
      <View style={[styles.container, { paddingTop: topSafeInset + 16 }]}>
        <View style={styles.guestProfileBox}>
          <Text style={{ fontSize: 60, marginBottom: 16 }}>🐾</Text>
          <Text style={styles.guestTitle}>Your Pet Journey Starts Here</Text>
          <Text style={styles.guestSub}>
            Join Animandler to manage your pets, share videos, bookmark clips, and connect with other pet parents!
          </Text>
          <TouchableOpacity
            style={styles.guestPrimaryBtn}
            onPress={() => router.push({ pathname: "/auth", params: { mode: "signup" } })}
          >
            <Text style={styles.guestPrimaryBtnText}>Create Account</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.guestSecondaryBtn}
            onPress={() => router.push({ pathname: "/auth", params: { mode: "login" } })}
          >
            <Text style={styles.guestSecondaryBtnText}>Sign In</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const currentPosts = profileStats?.posts || [];

  const isImgAvatar = (val?: string | null) =>
    !!val && (val.startsWith("http") || val.startsWith("data:") || val.startsWith("file:") || val.startsWith("/"));

  const closeSelectedPost = () => {
    setSelectedPost(null);
    void stopAllMediaPlayback();
  };

  const renderUniformMediaGrid = (items: any[], isSavedTab = false) => (
    <View style={styles.uniformGrid}>
      {items.map((post: any, idx: number) => {
        const isVid = !!(
          post.videoUrl ||
          (post.posterUrl && post.posterUrl.match(/\.(mp4|mov|webm)$/i))
        );
        const rawImage = post.imageUrl || (typeof post === "string" ? post : "");

        return (
          <TouchableOpacity
            key={post.id || idx}
            style={styles.uniformMediaCard}
            activeOpacity={0.85}
            onPress={() => setSelectedPost(post)}
          >
            <View style={styles.uniformCardThumbWrap}>
              <MediaThumbnail
                videoUrl={post.videoUrl}
                imageUrl={rawImage}
                posterUrl={post.posterUrl}
                style={styles.uniformCardImg}
              />
              <View style={styles.uniformCardPlayPill}>
                <Play size={10} color="#ffffff" fill="#ffffff" />
                <Text style={styles.uniformCardPlayText}>
                  {isVid ? (post.likes ? formatNumber(post.likes) : "Play") : "View"}
                </Text>
              </View>
              {isSavedTab && (
                <View style={styles.uniformSavedPill}>
                  <Bookmark size={10} color="#2dd4bf" fill="#2dd4bf" />
                </View>
              )}
            </View>
            <View style={styles.uniformCardBody}>
              <Text style={styles.uniformCardTag} numberOfLines={1}>
                {post.displayName || activeProfile?.name || "Post"}
              </Text>
              <Text style={styles.uniformCardTitle} numberOfLines={1}>
                {post.caption || (isVid ? "Pet Video Clip" : "Pet Photo")}
              </Text>
              <Text style={styles.uniformCardMeta} numberOfLines={1}>
                {post.likes ? `${formatNumber(post.likes)} likes` : post.time || "Tap to play"}
              </Text>
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  return (
    <View style={styles.container} {...swipeHandlers}>
      {/* Sticky Header Bar */}
      <View style={[styles.stickyHeaderBar, { paddingTop: topSafeInset + 14 }]}>
        <Text style={styles.barTitle}>Profile</Text>
        <View style={styles.topBarActions}>
          <TouchableOpacity
            style={styles.boostTopBtn}
            onPress={() => setPromotionsManagerVisible(true)}
            activeOpacity={0.8}
          >
            <TrendingUp size={12} color="#2dd4bf" />
            <Text style={styles.boostTopBtnText}>Boosts</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.editTopBtn} onPress={() => router.push("/edit-profile")} activeOpacity={0.8}>
            <Edit2 size={13} color="#06b6d4" />
            <Text style={styles.editTopBtnText}>Edit</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.signOutBtn} onPress={handleLogout} activeOpacity={0.8}>
            <LogOut size={13} color="#06b6d4" />
            <Text style={styles.signOutBtnText}>Sign Out</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.deleteAccountBtn} onPress={handleDeleteAccount} activeOpacity={0.8}>
            <Text style={styles.deleteAccountBtnText}>Delete</Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Profile Card Main */}
        <View style={styles.compactHeaderCard}>
          {/* Cover Photo Banner */}
          <View style={styles.cardCoverBox}>
            {profileStats?.coverImage || activeProfile?.coverImage ? (
              <Image
                source={{
                  uri: profileStats?.coverImage || activeProfile?.coverImage,
                }}
                style={styles.cardCoverImg}
                resizeMode="cover"
              />
            ) : (
              <View style={[styles.cardCoverImg, { backgroundColor: "#0f232e", alignItems: "center", justifyContent: "center" }]}>
                <PawPrint size={34} color="#06b6d4" opacity={0.35} />
              </View>
            )}
            <TouchableOpacity
              style={styles.cardCoverEditBtn}
              onPress={() => router.push("/edit-profile")}
              activeOpacity={0.8}
            >
              <Camera size={11} color="#ffffff" />
              <Text style={styles.cardCoverEditText}>Change Cover</Text>
            </TouchableOpacity>
          </View>

          {/* Avatar (Left) + Stats (Right) */}
          <View style={styles.avatarAndStatsRow}>
            <View style={styles.avatarWrap}>
              {activeProfile?.avatar &&
              (activeProfile.avatar.startsWith("http") ||
                activeProfile.avatar.startsWith("data:") ||
                activeProfile.avatar.startsWith("file:")) ? (
                <Image source={{ uri: activeProfile.avatar }} style={styles.avatarPhoto} />
              ) : activeProfile?.photos && activeProfile.photos.length > 0 ? (
                <Image source={{ uri: activeProfile.photos[0] }} style={styles.avatarPhoto} />
              ) : (
                <Text style={{ fontSize: 36 }}>{activeProfile?.avatar || "🐾"}</Text>
              )}
            </View>

            <View style={styles.statsContainer}>
              <View style={styles.statItem}>
                <Text style={styles.statNumber}>{formatNumber(profileStats?.followers || 0)}</Text>
                <Text style={styles.statLabel}>Followers</Text>
              </View>
              <View style={styles.statDivider} />
              <View style={styles.statItem}>
                <Text style={styles.statNumber}>{profileStats?.following || 0}</Text>
                <Text style={styles.statLabel}>Following</Text>
              </View>
              <View style={styles.statDivider} />
              <View style={styles.statItem}>
                <Text style={styles.statNumber}>{profileStats?.likes || 0}</Text>
                <Text style={styles.statLabel}>Likes</Text>
              </View>
            </View>
          </View>

          {/* Name & Info */}
          <View style={styles.nameSection}>
            <View style={styles.nameRow}>
              <Text style={styles.profileName}>{activeProfile?.name}</Text>
              <View
                style={[
                  styles.typePill,
                  isAnimal
                    ? styles.typePillAnimal
                    : isVet
                    ? styles.typePillVet
                    : isBusiness
                    ? styles.typePillBusiness
                    : styles.typePillHandler,
                ]}
              >
                {isAnimal ? (
                  <PawPrint size={12} color="#06b6d4" />
                ) : isVet ? (
                  <Stethoscope size={12} color="#10b981" />
                ) : isBusiness ? (
                  <Store size={12} color="#f59e0b" />
                ) : (
                  <ShieldCheck size={12} color="#8b5cf6" />
                )}
                <Text
                  style={[
                    styles.typePillText,
                    isAnimal
                      ? { color: "#06b6d4" }
                      : isVet
                      ? { color: "#10b981" }
                      : isBusiness
                      ? { color: "#f59e0b" }
                      : { color: "#8b5cf6" },
                  ]}
                >
                  {isAnimal
                    ? "Verified Pet"
                    : isVet
                    ? "Verified Vet"
                    : isBusiness
                    ? "Pet Business"
                    : "Handler"}
                </Text>
              </View>
            </View>
            <Text style={styles.profileUsername}>
              {activeProfile?.username}
              {isAnimal && (activeProfile?.breed || activeProfile?.age)
                ? ` • ${[activeProfile.breed, activeProfile.age].filter(Boolean).join(" • ")}`
                : ""}
            </Text>
            {isVet && (user?.clinicName || user?.specialization) ? (
              <View style={styles.clinicInfoRow}>
                <Stethoscope size={13} color="#10b981" />
                <Text style={styles.clinicInfoText}>
                  {user.clinicName || "Licensed Veterinary Care"}
                  {user.specialization ? ` • ${user.specialization}` : ""}
                </Text>
              </View>
            ) : null}
            {profileStats?.bio ? <Text style={styles.bioText}>{profileStats.bio}</Text> : null}
            <TouchableOpacity
              style={{
                marginTop: 10,
                flexDirection: "row",
                alignItems: "center",
                alignSelf: "flex-start",
                gap: 6,
                backgroundColor: "rgba(45, 212, 191, 0.14)",
                borderWidth: 1,
                borderColor: "rgba(45, 212, 191, 0.4)",
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: 20,
              }}
              activeOpacity={0.85}
              onPress={() =>
                setPromoteTarget({
                  targetType: "profile",
                  targetId: String(activeProfile?.id || user?.id || ""),
                  title: activeProfile?.name || user?.name || "My Profile",
                  image:
                    profileStats?.coverImage ||
                    activeProfile?.coverImage ||
                    activeProfile?.photos?.[0] ||
                    activeProfile?.avatar ||
                    user?.avatar,
                  caption: profileStats?.bio || `${activeProfile?.name || "Creator"} on Animandler`,
                  category: isAnimal ? "Pet Profile" : "Creator Profile",
                  adType: "image",
                  advertiserName: activeProfile?.name || user?.name,
                  advertiserAvatar: activeProfile?.avatar || user?.avatar,
                })
              }
            >
              <TrendingUp size={12} color="#2dd4bf" />
              <Text style={{ color: "#2dd4bf", fontSize: 12, fontWeight: "800" }}>
                Boost Profile (Get Followers)
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Switch Active Profile - Clean Horizontal Selector */}
        <View style={styles.switchWrapper}>
          <Text style={styles.switchHeaderTitle}>SWITCH PROFILE</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.switchScroll}>
            {/* Personal Account Option */}
            <TouchableOpacity
              style={[styles.switchChip, !isAnimal && styles.switchChipActive]}
              onPress={switchToHandler}
            >
              {isImgAvatar(user?.avatar) ? (
                <Image source={{ uri: user!.avatar }} style={styles.switchPetPhoto} />
              ) : (
                <ShieldCheck size={14} color={!isAnimal ? "#06b6d4" : "#64748b"} />
              )}
              <Text style={[styles.switchChipText, !isAnimal && styles.switchChipTextActive]}>
                {user?.name ? user.name.split(" ")[0] : "Me"}
              </Text>
            </TouchableOpacity>

            {/* Animals List - Deduplicated */}
            {Array.from(new Map(pets.map((p) => [p.name.trim().toLowerCase(), p])).values()).map((pet) => {
              const isSelected = activeProfile?.id === pet.id && isAnimal;
              return (
                <TouchableOpacity
                  key={pet.id}
                  style={[styles.switchChip, isSelected && styles.switchChipActive]}
                  onPress={() => switchProfile(pet)}
                >
                  {isImgAvatar(pet.avatar) ? (
                    <Image source={{ uri: pet.avatar }} style={styles.switchPetPhoto} />
                  ) : (
                    <Text style={{ fontSize: 15 }}>{pet.avatar || "🐾"}</Text>
                  )}
                  <Text style={[styles.switchChipText, isSelected && styles.switchChipTextActive]}>
                    {pet.name}
                  </Text>
                </TouchableOpacity>
              );
            })}

            {/* Add Pet */}
            <TouchableOpacity style={[styles.switchChip, styles.addPetChip]} onPress={() => router.push("/onboarding")}>
              <Plus size={14} color="#06b6d4" />
              <Text style={styles.addPetText}>Add Pet</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>

        {loading ? (
          <ActivityIndicator size="large" color="#06b6d4" style={{ marginTop: 24 }} />
        ) : (
          <>
            {/* Command Center Tabs: Posts | Products | Services | Events | Saved */}
            <View style={styles.gridTabRow}>
              <TouchableOpacity
                style={[styles.gridTabBtn, activeTab === "grid" && styles.gridTabActive]}
                onPress={() => setActiveTab("grid")}
              >
                <Grid size={11} color={activeTab === "grid" ? "#06b6d4" : "#64748b"} />
                <Text
                  style={[styles.gridTabLabel, activeTab === "grid" && styles.gridTabLabelActive]}
                  numberOfLines={1}
                >
                  Posts <Text style={styles.tabCount}>({currentPosts.length})</Text>
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.gridTabBtn, activeTab === "products" && styles.gridTabActive]}
                onPress={() => setActiveTab("products")}
              >
                <ShoppingBag size={11} color={activeTab === "products" ? "#06b6d4" : "#64748b"} />
                <Text
                  style={[styles.gridTabLabel, activeTab === "products" && styles.gridTabLabelActive]}
                  numberOfLines={1}
                >
                  Products <Text style={styles.tabCount}>({userProducts.length})</Text>
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.gridTabBtn, activeTab === "services" && styles.gridTabActive]}
                onPress={() => setActiveTab("services")}
              >
                <Wrench size={11} color={activeTab === "services" ? "#06b6d4" : "#64748b"} />
                <Text
                  style={[styles.gridTabLabel, activeTab === "services" && styles.gridTabLabelActive]}
                  numberOfLines={1}
                >
                  Services <Text style={styles.tabCount}>({userServices.length})</Text>
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.gridTabBtn, activeTab === "events" && styles.gridTabActive]}
                onPress={() => setActiveTab("events")}
              >
                <Calendar size={11} color={activeTab === "events" ? "#06b6d4" : "#64748b"} />
                <Text
                  style={[styles.gridTabLabel, activeTab === "events" && styles.gridTabLabelActive]}
                  numberOfLines={1}
                >
                  Events <Text style={styles.tabCount}>({userEvents.length})</Text>
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.gridTabBtn, activeTab === "saved" && styles.gridTabActive]}
                onPress={() => setActiveTab("saved")}
              >
                <Bookmark size={11} color={activeTab === "saved" ? "#06b6d4" : "#64748b"} />
                <Text
                  style={[styles.gridTabLabel, activeTab === "saved" && styles.gridTabLabelActive]}
                  numberOfLines={1}
                >
                  Saved <Text style={styles.tabCount}>({savedPosts.length})</Text>
                </Text>
              </TouchableOpacity>
            </View>

            {/* TAB 1: POSTS & VIDEOS (2-column uniform grid) */}
            {activeTab === "grid" && (
              currentPosts.length > 0 ? (
                renderUniformMediaGrid(currentPosts, false)
              ) : (
                <View style={styles.emptyPostsBox}>
                  <Text style={{ fontSize: 44, marginBottom: 10 }}>🎬</Text>
                  <Text style={styles.emptyPostsTitle}>No posts yet for {activeProfile?.name}</Text>
                  <Text style={styles.emptyPostsSub}>
                    Capture live pet videos or upload photos to showcase {activeProfile?.name}!
                  </Text>
                  <TouchableOpacity style={styles.createPostBtn} onPress={() => router.push("/create")}>
                    <Plus size={16} color="#ffffff" />
                    <Text style={styles.createPostBtnText}>Create First Post</Text>
                  </TouchableOpacity>
                </View>
              )
            )}

            {/* TAB 2: PRODUCTS */}
            {activeTab === "products" && (
              <View style={styles.tabSectionBox}>
                <View style={styles.tabSectionHeaderRow}>
                  {/* Teal orders link */}
                  <TouchableOpacity
                    onPress={() => router.push("/orders")}
                    activeOpacity={0.75}
                    style={styles.ordersLink}
                  >
                    <ShoppingBag size={14} color="#06b6d4" />
                    <Text style={styles.ordersLinkText}>
                      {orderCount === 0
                        ? "0 orders · tap to view"
                        : `${orderCount} order${orderCount !== 1 ? "s" : ""} · tap to view`}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.tabActionBtn}
                    onPress={() => router.push("/add-product")}
                  >
                    <Plus size={12} color="#ffffff" />
                    <Text style={styles.tabActionBtnText}>List Product</Text>
                  </TouchableOpacity>
                </View>

                {userProducts.length > 0 ? (
                  <View style={styles.uniformGrid}>
                    {userProducts.map((prod) => (
                      <TouchableOpacity
                        key={prod.id}
                        style={styles.uniformMediaCard}
                        activeOpacity={0.85}
                        onPress={() =>
                          router.push({
                            pathname: "/(tabs)/product/[id]",
                            params: {
                              id: String(prod.id),
                              name: prod.name,
                              price: prod.price,
                              rating: String(prod.rating || "4.9"),
                              seller: prod.seller || activeProfile?.name || "Seller",
                              sellerId: prod.sellerId || activeProfile?.id || user?.id || "",
                              image: prod.image,
                              category: prod.category || "Pet Supply",
                            },
                          })
                        }
                      >
                        <Image source={{ uri: prod.image }} style={styles.uniformProductImg} resizeMode="cover" />
                        <View style={styles.uniformCardBody}>
                          <Text style={styles.uniformCardTag} numberOfLines={1}>{prod.category}</Text>
                          <Text style={styles.uniformCardTitle} numberOfLines={1}>{prod.name}</Text>
                          <View style={styles.cardFooterSplit}>
                            <Text style={[styles.uniformCardMeta, { color: "#10b981", fontWeight: "800" }]}>
                              {prod.price}
                            </Text>
                            <TouchableOpacity
                              style={styles.cardPromotePill}
                              activeOpacity={0.8}
                              onPress={(e) => {
                                e.stopPropagation?.();
                                setPromoteTarget({
                                  targetType: "product",
                                  targetId: String(prod.id),
                                  title: prod.name,
                                  image: prod.image,
                                  caption: prod.description || prod.category,
                                  category: prod.category || "Pet Product",
                                  price: prod.price,
                                  adType: "image",
                                  advertiserName: prod.seller || activeProfile?.name || user?.name,
                                  advertiserAvatar: activeProfile?.avatar || user?.avatar,
                                });
                              }}
                            >
                              <TrendingUp size={10} color="#2dd4bf" />
                              <Text style={styles.cardPromoteText}>Promote</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : (
                  <View style={styles.emptyHubBox}>
                    <Text style={{ fontSize: 36, marginBottom: 8 }}>🛍️</Text>
                    <Text style={styles.emptyHubTitle}>No Products Listed Yet</Text>
                    <Text style={styles.emptyHubSub}>
                      Turn pet treats, accessories, or merch into sales for the community.
                    </Text>
                    <TouchableOpacity
                      style={styles.emptyHubBtn}
                      onPress={() => router.push("/add-product")}
                    >
                      <Plus size={15} color="#ffffff" />
                      <Text style={styles.emptyHubBtnText}>List Your First Product</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            )}

            {/* TAB 3: SERVICES */}
            {activeTab === "services" && (
              <View style={styles.tabSectionBox}>
                <View style={styles.tabSectionHeaderRow}>
                  <View>
                    <Text style={styles.tabSectionTitle}>
                      {isVet ? "Veterinary Services & Consults" : "My Pet Services"}
                    </Text>
                    <Text style={styles.tabSectionSub}>Bookable services for pet parents</Text>
                  </View>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <TouchableOpacity
                      style={[styles.tabActionBtn, isVet && { backgroundColor: "#10b981" }]}
                      onPress={() => router.push({ pathname: "/add-product", params: { type: "service" } })}
                    >
                      <Plus size={12} color="#ffffff" />
                      <Text style={styles.tabActionBtnText}>
                        {isVet ? "Add Vet Service" : "Add Service"}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {userServices.length > 0 ? (
                  <View style={styles.uniformGrid}>
                    {userServices.map((srv) => (
                      <TouchableOpacity
                        key={srv.id}
                        style={styles.uniformMediaCard}
                        onPress={() =>
                          router.push({
                            pathname: "/(tabs)/service/[id]",
                            params: {
                              id: srv.id,
                              name: srv.name,
                              price: srv.price,
                              rating: srv.rating || "5.0",
                              provider: srv.provider,
                              providerId: srv.providerId || activeProfile?.id || user?.id || "",
                              image: srv.image,
                              category: srv.category || "Professional Care",
                              description: srv.description || "",
                              availability: srv.availability || "Monday to Friday, 9:00 AM – 10:00 PM",
                              locationName: srv.locationName || "",
                              locationAddress: srv.locationAddress || "",
                              mode: srv.mode || "onsite",
                              isOwner: "true",
                            },
                          })
                        }
                        activeOpacity={0.85}
                      >
                        <Image source={{ uri: srv.image }} style={styles.uniformProductImg} resizeMode="cover" />
                        <View style={styles.uniformCardBody}>
                          <Text style={styles.uniformCardTag} numberOfLines={1}>
                            {srv.category || "SERVICE"}
                          </Text>
                          <Text style={styles.uniformCardTitle} numberOfLines={1}>
                            {srv.name}
                          </Text>
                          <Text style={[styles.uniformCardMeta, { color: "#10b981", fontWeight: "800" }]}>
                            {srv.price}
                          </Text>
                          <View style={[styles.cardFooterSplit, { marginTop: 4 }]}>
                            <Text style={[styles.uniformCardMeta, { color: "#06b6d4" }]} numberOfLines={1}>
                              {getUpcomingCountForService(srv.id, srv.name)} upcoming
                            </Text>
                            <TouchableOpacity
                              style={styles.cardPromotePill}
                              activeOpacity={0.8}
                              onPress={(e) => {
                                e.stopPropagation?.();
                                setPromoteTarget({
                                  targetType: "service",
                                  targetId: String(srv.id),
                                  title: srv.name,
                                  image: srv.image,
                                  caption: srv.description || srv.category,
                                  category: srv.category || "Pet Service",
                                  price: srv.price,
                                  adType: "image",
                                  advertiserName: srv.provider || activeProfile?.name || user?.name,
                                  advertiserAvatar: activeProfile?.avatar || user?.avatar,
                                });
                              }}
                            >
                              <TrendingUp size={10} color="#2dd4bf" />
                              <Text style={styles.cardPromoteText}>Promote</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : (
                  <View style={styles.emptyHubBox}>
                    <Text style={{ fontSize: 36, marginBottom: 8 }}>🩺</Text>
                    <Text style={styles.emptyHubTitle}>No Services Offered Yet</Text>
                    <Text style={styles.emptyHubSub}>
                      Offer veterinary checks, mobile grooming, training, or pet sitting.
                    </Text>
                    <TouchableOpacity
                      style={[styles.emptyHubBtn, isVet && { backgroundColor: "#10b981" }]}
                      onPress={() => router.push({ pathname: "/add-product", params: { type: "service" } })}
                    >
                      <Plus size={15} color="#ffffff" />
                      <Text style={styles.emptyHubBtnText}>Add Your First Service</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            )}

            {/* TAB 4: EVENTS */}
            {activeTab === "events" && (
              <View style={styles.tabSectionBox}>
                <View style={styles.tabSectionHeaderRow}>
                  <View>
                    <Text style={styles.tabSectionTitle}>Events I'm Hosting</Text>
                    <Text style={styles.tabSectionSub}>Public meetups, mating days & clinics</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.tabActionBtn}
                    onPress={() => setHostEventModalVisible(true)}
                  >
                    <Plus size={12} color="#ffffff" />
                    <Text style={styles.tabActionBtnText}>Host Event</Text>
                  </TouchableOpacity>
                </View>

                {userEvents.length > 0 ? (
                  <View style={styles.uniformGrid}>
                    {userEvents.map((evt) => (
                      <TouchableOpacity
                        key={evt.id}
                        style={styles.uniformMediaCard}
                        activeOpacity={0.85}
                        onPress={() =>
                          setSelectedEventDetail({
                            id: String(evt.id),
                            title: evt.title,
                            date: evt.date || "Upcoming",
                            location: evt.location || "Community Park",
                            attendees: Number(evt.attendeesCount ?? evt.attendees ?? 1),
                            category: evt.category,
                            categoryLabel: evt.categoryLabel || evt.category || "Pet Event",
                            petType: evt.petType,
                            description: evt.description || "Join us for this pet community event!",
                            image: evt.image,
                            isPaid: evt.isPaid,
                            ticketPrice: evt.ticketPrice,
                            organizerId: evt.organizerId || activeProfile?.id || user?.id,
                            organizerName: evt.organizerName || activeProfile?.name,
                          })
                        }
                      >
                        <Image
                          source={{
                            uri:
                              evt.image ||
                              "https://images.unsplash.com/photo-1548767797-d8c844163c4c?w=600&fit=crop",
                          }}
                          style={styles.uniformProductImg}
                          resizeMode="cover"
                        />
                        <View style={styles.uniformCardBody}>
                          <Text style={styles.uniformCardTag} numberOfLines={1}>
                            {evt.category || "EVENT"}
                          </Text>
                          <Text style={styles.uniformCardTitle} numberOfLines={2}>
                            {evt.title}
                          </Text>
                          <View style={[styles.cardFooterSplit, { marginTop: 4 }]}>
                            <Text style={[styles.uniformCardMeta, { flex: 1 }]} numberOfLines={1}>
                              {evt.date}
                            </Text>
                            <TouchableOpacity
                              style={styles.cardPromotePill}
                              activeOpacity={0.8}
                              onPress={(e) => {
                                e.stopPropagation?.();
                                setPromoteTarget({
                                  targetType: "event",
                                  targetId: String(evt.id),
                                  title: evt.title,
                                  image: evt.image,
                                  caption: `${evt.date || ""} • ${evt.location || ""}`,
                                  category: evt.category || "Pet Event",
                                  price: evt.isPaid ? evt.ticketPrice : "Free",
                                  adType: "image",
                                  advertiserName: evt.organizerName || activeProfile?.name || user?.name,
                                  advertiserAvatar: evt.image || activeProfile?.avatar || user?.avatar,
                                });
                              }}
                            >
                              <TrendingUp size={10} color="#2dd4bf" />
                              <Text style={styles.cardPromoteText}>Promote</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : (
                  <View style={styles.emptyHubBox}>
                    <Text style={{ fontSize: 36, marginBottom: 8 }}>📅</Text>
                    <Text style={styles.emptyHubTitle}>No Events Hosted Yet</Text>
                    <Text style={styles.emptyHubSub}>
                      Host a dog park meetup, agility competition, pedigree mating day, or clinic.
                    </Text>
                    <TouchableOpacity
                      style={styles.emptyHubBtn}
                      onPress={() => setHostEventModalVisible(true)}
                    >
                      <Plus size={15} color="#ffffff" />
                      <Text style={styles.emptyHubBtnText}>Host Your First Event</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            )}

            {/* TAB 5: SAVED VIDEOS & POSTS (2-column uniform grid) */}
            {activeTab === "saved" && (
              savedPosts.length > 0 ? (
                renderUniformMediaGrid(savedPosts, true)
              ) : (
                <View style={styles.emptyHubBox}>
                  <Text style={{ fontSize: 40, marginBottom: 12 }}>🔖</Text>
                  <Text style={styles.emptyHubTitle}>No Saved Posts for {activeProfile?.name}</Text>
                  <Text style={styles.emptyHubSub}>
                    Bookmark clips and videos from the feed to watch them anytime on this profile.
                  </Text>
                  <TouchableOpacity
                    style={styles.createPostBtn}
                    onPress={() => router.push("/(tabs)")}
                  >
                    <Play size={14} color="#ffffff" />
                    <Text style={styles.createPostBtnText}>Explore Feed</Text>
                  </TouchableOpacity>
                </View>
              )
            )}
          </>
        )}
      </ScrollView>

      {/* Fullscreen Post Detail / Viewer Modal */}
      {selectedPost && (
        <Modal visible={true} transparent={true} animationType="fade" onRequestClose={closeSelectedPost}>
          <View style={styles.postModalBackdrop}>
            <View style={styles.postModalCard}>
              {/* Modal Top Bar */}
              <View style={styles.postModalHeader}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  {isImgAvatar(selectedPost.avatar || activeProfile?.avatar) ? (
                    <Image
                      source={{ uri: selectedPost.avatar || activeProfile?.avatar }}
                      style={{ width: 28, height: 28, borderRadius: 14 }}
                      resizeMode="cover"
                    />
                  ) : (
                    <Text style={{ fontSize: 20 }}>{selectedPost.avatar || activeProfile?.avatar || "🐾"}</Text>
                  )}
                  <View>
                    <Text style={styles.postModalAuthor}>{selectedPost.displayName || activeProfile?.name}</Text>
                    <Text style={styles.postModalUsername}>{selectedPost.username || activeProfile?.username}</Text>
                  </View>
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  {activeTab === "saved" ? (
                    <TouchableOpacity
                      style={styles.postModalTopDeleteBtn}
                      onPress={() => handleUnsavePost(selectedPost)}
                      activeOpacity={0.7}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    >
                      <Bookmark size={18} color="#2dd4bf" fill="#2dd4bf" />
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={styles.postModalTopDeleteBtn}
                      onPress={() => handleDeletePost(selectedPost.id)}
                      activeOpacity={0.7}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    >
                      <Trash2 size={18} color="#94a3b8" />
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity style={styles.postModalCloseBtn} onPress={closeSelectedPost}>
                    <X size={18} color="#ffffff" />
                  </TouchableOpacity>
                </View>
              </View>

              {/* Media Container (plays video natively on mobile & web) */}
              <View style={styles.postModalMediaBox}>
                <ModalVideoPlayer
                  key={String(selectedPost.id)}
                  videoUrl={selectedPost.videoUrl}
                  imageUrl={selectedPost.imageUrl || selectedPost.posterUrl}
                  audioUrl={selectedPost.audioUrl}
                  isActive={isScreenFocused}
                  mediaOwnerId={`profile_modal_${String(selectedPost.id)}`}
                />
                {((selectedPost.filterId && selectedPost.filterId !== "normal") ||
                  (selectedPost.filterColor && selectedPost.filterColor !== "transparent")) && (
                  <View
                    pointerEvents="none"
                    style={[
                      StyleSheet.absoluteFillObject,
                      {
                        backgroundColor:
                          selectedPost.filterColor ||
                          getFilterById(selectedPost.filterId).tintColor ||
                          "transparent",
                        opacity:
                          selectedPost.filterOpacity ??
                          getFilterById(selectedPost.filterId).tintOpacity ??
                          0.18,
                      },
                    ]}
                  />
                )}
              </View>

              {/* Caption & Metadata */}
              <View style={styles.postModalInfo}>
                {selectedPost.caption ? (
                  <Text style={styles.postModalCaption}>{selectedPost.caption}</Text>
                ) : null}
                {selectedPost.hashtags ? (
                  <Text style={styles.postModalHashtags}>{selectedPost.hashtags}</Text>
                ) : null}
                {selectedPost.audioName ? (
                  <View style={styles.postModalAudioRow}>
                    <Music size={13} color="#2dd4bf" />
                    <Text style={styles.postModalAudioText} numberOfLines={1}>
                      {String(selectedPost.audioName).replace(/^[\s\u{1F3B5}\u{1F3B6}\u{1F3BC}\u{1F3A7}]+/u, "")}
                    </Text>
                  </View>
                ) : null}
                <View style={styles.postModalStatsRow}>
                  <View style={styles.postModalStatItem}>
                    <Heart size={14} color="#2dd4bf" fill="#2dd4bf" />
                    <Text style={styles.postModalStatText}>{formatNumber(selectedPost.likes || 0)} Likes</Text>
                  </View>
                  {activeTab !== "saved" && (
                    <TouchableOpacity
                      style={styles.postModalPromoteBtn}
                      onPress={() => {
                        const target = selectedPost;
                        setSelectedPost(null);
                        setPromoteTarget({
                          targetType: "post",
                          targetId: String(target.id),
                          title: target.caption || `${target.displayName || "Pet"} Spotlight`,
                          image: target.imageUrl || target.posterUrl,
                          videoUrl: target.videoUrl,
                          caption: target.caption,
                          category: "Promoted Post",
                          adType: target.videoUrl ? "video" : "image",
                          advertiserName: target.displayName || activeProfile?.name || user?.name,
                          advertiserAvatar: target.avatar || activeProfile?.avatar || user?.avatar,
                        });
                      }}
                    >
                      <TrendingUp size={12} color="#2dd4bf" />
                      <Text style={styles.postModalPromoteText}>Promote Post</Text>
                    </TouchableOpacity>
                  )}
                  <Text style={styles.postModalTimeText}>{formatRelativeTime(selectedPost.createdAt || (selectedPost as any)?.created_at || selectedPost.time, selectedPost.id)}</Text>
                </View>
              </View>
            </View>
          </View>
        </Modal>
      )}
      {/* Host Event Modal */}
      <HostEventModal
        visible={hostEventModalVisible}
        onClose={() => setHostEventModalVisible(false)}
        onEventCreated={(newEvent) => setUserEvents((prev) => [newEvent, ...prev])}
      />

      {/* Event Detail Popup Modal */}
      <EventDetailModal
        visible={!!selectedEventDetail}
        event={selectedEventDetail}
        isAttending={true}
        canPromote={true}
        onPromotePress={(evt) => {
          setSelectedEventDetail(null);
          setPromoteTarget({
            targetType: "event",
            targetId: String(evt.id),
            title: evt.title,
            image: evt.image,
            caption: `${evt.date} • ${evt.location}`,
            category: evt.categoryLabel || evt.category || "Pet Event",
            price: evt.isPaid ? evt.ticketPrice : "Free",
            adType: "image",
            advertiserName: evt.organizerName || activeProfile?.name || user?.name,
            advertiserAvatar: evt.image || activeProfile?.avatar || user?.avatar,
          });
        }}
        onClose={() => setSelectedEventDetail(null)}
        onToggleAttend={async (evt) => {
          await api.toggleEventRsvp(evt.id);
          setSelectedEventDetail(null);
          fetchStats(false);
        }}
      />

      {/* Promote Item Modal & Campaigns Manager */}
      <PromoteModal
        visible={!!promoteTarget}
        item={promoteTarget}
        user={user}
        onClose={() => setPromoteTarget(null)}
      />
      <PromotionsManagerModal
        visible={promotionsManagerVisible}
        userId={user?.id}
        onClose={() => setPromotionsManagerVisible(false)}
        onDuplicateCampaign={(ad) => {
          setPromotionsManagerVisible(false);
          const rawTargetType = String(ad.targetType || "post");
          const validTargetType: "product" | "service" | "event" | "post" | "profile" =
            rawTargetType === "product" ||
            rawTargetType === "service" ||
            rawTargetType === "event" ||
            rawTargetType === "profile"
              ? rawTargetType
              : "post";
          setPromoteTarget({
            targetType: validTargetType,
            targetId: String(ad.targetId || ad.id),
            title: ad.title,
            image: ad.adType === "image" ? ad.mediaUrl : ad.advertiserAvatar,
            videoUrl: ad.adType === "video" ? ad.mediaUrl : undefined,
            caption: ad.caption,
            category: ad.category,
            price: ad.ctaPrice,
            adType: ad.adType === "video" ? "video" : "image",
            advertiserName: ad.advertiserName || activeProfile?.name || user?.name,
            advertiserAvatar: ad.advertiserAvatar || activeProfile?.avatar || user?.avatar,
            isDuplicate: true,
            initialAction: ad.ctaAction,
            initialUrl: ad.ctaAction === "visit_link" ? ad.ctaUrl : undefined,
            initialReach: Number(ad.targetReach || 1000),
            initialPets: Array.isArray(ad.petHandlerPreference) ? ad.petHandlerPreference : ["all"],
            initialPlacements: Array.isArray(ad.placements) ? ad.placements : ["feed", "explore"],
            initialLocationPreference: ad.locationPreference,
          });
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0d1117",
  },
  stickyHeaderBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: Platform.OS === "android" ? ((StatusBar.currentHeight || 44) + 14) : 14,
    paddingBottom: 12,
    backgroundColor: "#0d1117",
    borderBottomWidth: 1,
    borderBottomColor: "#1e293b",
    zIndex: 50,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 40,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
    paddingTop: 4,
  },
  barTitle: {
    color: "#ffffff",
    fontSize: 17.5,
    fontWeight: "800",
  },
  topBarActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  editTopBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(6, 182, 212, 0.15)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "rgba(6, 182, 212, 0.35)",
  },
  editTopBtnText: {
    color: "#06b6d4",
    fontSize: 12,
    fontWeight: "bold",
  },
  signOutBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(6, 182, 212, 0.15)",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "rgba(6, 182, 212, 0.35)",
  },
  signOutBtnText: {
    color: "#06b6d4",
    fontSize: 12,
    fontWeight: "bold",
  },
  deleteAccountBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "rgba(248, 113, 113, 0.45)",
    backgroundColor: "rgba(248, 113, 113, 0.12)",
  },
  deleteAccountBtnText: {
    color: "#f87171",
    fontSize: 12,
    fontWeight: "bold",
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#161b22",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#1e293b",
  },
  compactHeaderCard: {
    backgroundColor: "#161b22",
    borderRadius: 16,
    padding: 10,
    borderWidth: 1,
    borderColor: "#1e293b",
    marginBottom: 12,
    overflow: "hidden",
  },
  cardCoverBox: {
    height: 120,
    width: "100%",
    borderRadius: 12,
    overflow: "hidden",
    position: "relative",
    backgroundColor: "#0d1117",
    marginBottom: 6,
  },
  cardCoverImg: {
    width: "100%",
    height: "100%",
  },
  cardCoverEditBtn: {
    position: "absolute",
    top: 8,
    right: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(0, 0, 0, 0.65)",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.2)",
  },
  cardCoverEditText: {
    color: "#ffffff",
    fontSize: 10,
    fontWeight: "600",
  },
  avatarAndStatsRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 8,
    marginTop: -32,
    marginBottom: 4,
  },
  avatarWrap: {
    width: 70,
    height: 70,
    borderRadius: 35,
    backgroundColor: "#161b22",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2.5,
    borderColor: "#06b6d4",
    overflow: "hidden",
    elevation: 5,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 4,
  },
  avatarPhoto: {
    width: "100%",
    height: "100%",
    borderRadius: 33,
  },
  switchPetPhoto: {
    width: 18,
    height: 18,
    borderRadius: 9,
  },
  statsContainer: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "center",
    paddingVertical: 8,
    paddingHorizontal: 8,
    backgroundColor: "#0d1117",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(30, 41, 59, 0.7)",
    marginLeft: 6,
  },
  statItem: {
    alignItems: "center",
    paddingHorizontal: 4,
  },
  statNumber: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "800",
  },
  statLabel: {
    color: "#94a3b8",
    fontSize: 11,
    fontWeight: "600",
    marginTop: 2,
    letterSpacing: 0.2,
  },
  statDivider: {
    width: 1,
    height: 22,
    backgroundColor: "#1e293b",
  },
  nameSection: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: "rgba(30, 41, 59, 0.6)",
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  profileName: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "bold",
  },
  profileUsername: {
    color: "#94a3b8",
    fontSize: 12,
    marginTop: 1,
    marginBottom: 4,
  },
  typePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 10,
  },
  typePillAnimal: {
    backgroundColor: "rgba(6, 182, 212, 0.15)",
  },
  typePillHandler: {
    backgroundColor: "rgba(139, 92, 246, 0.15)",
  },
  typePillVet: {
    backgroundColor: "rgba(16, 185, 129, 0.18)",
  },
  typePillBusiness: {
    backgroundColor: "rgba(245, 158, 11, 0.18)",
  },
  typePillText: {
    fontSize: 11,
    fontWeight: "600",
  },
  clinicInfoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 3,
    marginBottom: 4,
  },
  clinicInfoText: {
    color: "#10b981",
    fontSize: 12,
    fontWeight: "600",
  },
  bioText: {
    color: "#cbd5e1",
    fontSize: 13,
    lineHeight: 18,
    marginTop: 2,
  },
  switchWrapper: {
    marginBottom: 12,
  },
  switchHeaderTitle: {
    color: "#64748b",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.8,
    marginBottom: 6,
  },
  switchScroll: {
    gap: 8,
    paddingVertical: 2,
  },
  switchChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#161b22",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: "#1e293b",
  },
  switchChipActive: {
    borderColor: "#06b6d4",
    backgroundColor: "rgba(6, 182, 212, 0.18)",
  },
  switchChipText: {
    color: "#94a3b8",
    fontSize: 12,
  },
  switchChipTextActive: {
    color: "#ffffff",
    fontWeight: "bold",
  },
  addPetChip: {
    borderStyle: "dashed",
    borderColor: "rgba(6, 182, 212, 0.4)",
    backgroundColor: "rgba(6, 182, 212, 0.05)",
  },
  addPetText: {
    color: "#06b6d4",
    fontSize: 12,
    fontWeight: "700",
  },
  badgesCard: {
    backgroundColor: "#161b22",
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: "#1e293b",
    marginBottom: 12,
  },
  badgeHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 6,
  },
  badgeTitle: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "bold",
  },
  badgeRow: {
    flexDirection: "row",
    gap: 8,
  },
  badgeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#0d1117",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
  },
  badgeEmoji: {
    fontSize: 12,
  },
  badgeText: {
    color: "#cbd5e1",
    fontSize: 11,
  },
  gridTabRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#1e293b",
    marginBottom: 12,
    paddingHorizontal: 2,
  },
  gridTabBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    paddingVertical: 9,
    paddingHorizontal: 1,
  },
  gridTabLabel: {
    color: "#64748b",
    fontSize: 9.5,
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  gridTabLabelActive: {
    color: "#06b6d4",
    fontWeight: "800",
  },
  tabCount: {
    fontSize: 8.5,
    fontWeight: "600",
    opacity: 0.9,
  },
  gridTabActive: {
    borderBottomWidth: 2,
    borderBottomColor: "#06b6d4",
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },
  gridItem: {
    width: "48.2%",
    aspectRatio: 0.78,
    borderRadius: 14,
    overflow: "hidden",
    position: "relative",
    backgroundColor: "#161b22",
    borderWidth: 1,
    borderColor: "#1e293b",
    marginBottom: 12,
  },
  uniformGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    marginTop: 4,
  },
  uniformMediaCard: {
    width: "48.2%",
    backgroundColor: "#161b22",
    borderRadius: 14,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#1e293b",
    marginBottom: 12,
  },
  uniformCardThumbWrap: {
    width: "100%",
    height: 132,
    position: "relative",
    backgroundColor: "#0d1117",
  },
  uniformCardImg: {
    width: "100%",
    height: "100%",
  },
  uniformProductImg: {
    width: "100%",
    height: 120,
    backgroundColor: "#0d1117",
  },
  uniformCardPlayPill: {
    position: "absolute",
    top: 8,
    left: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(13, 17, 23, 0.78)",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  uniformCardPlayText: {
    color: "#ffffff",
    fontSize: 10,
    fontWeight: "700",
  },
  uniformSavedPill: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "rgba(13, 17, 23, 0.85)",
    alignItems: "center",
    justifyContent: "center",
  },
  uniformCardBody: {
    padding: 8,
  },
  uniformCardTag: {
    color: "#06b6d4",
    fontSize: 9.5,
    fontWeight: "700",
    marginBottom: 2,
  },
  uniformCardTitle: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "700",
    marginBottom: 2,
  },
  uniformCardMeta: {
    color: "#94a3b8",
    fontSize: 10.5,
  },
  gridImg: {
    width: "100%",
    height: "100%",
  },
  gridVideoBadge: {
    position: "absolute",
    bottom: 6,
    left: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(0, 0, 0, 0.7)",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
  },
  gridVideoBadgeText: {
    color: "#ffffff",
    fontSize: 10,
    fontWeight: "700",
  },
  gridCaptionOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: "rgba(0, 0, 0, 0.4)",
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  gridCaptionText: {
    color: "#ffffff",
    fontSize: 9,
    fontWeight: "600",
  },
  emptyPostsBox: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 36,
    paddingHorizontal: 20,
    backgroundColor: "#161b22",
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: "#21262d",
    borderStyle: "dashed",
    marginTop: 8,
  },
  emptyPostsTitle: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "bold",
    marginBottom: 4,
    textAlign: "center",
  },
  emptyPostsSub: {
    color: "#94a3b8",
    fontSize: 12,
    textAlign: "center",
    marginBottom: 16,
    lineHeight: 18,
  },
  createPostBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#06b6d4",
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 20,
  },
  createPostBtnText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "bold",
  },
  emptyTabBox: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 40,
  },
  emptyTabText: {
    color: "#64748b",
    fontSize: 13,
  },
  postModalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.85)",
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
  },
  postModalCard: {
    width: "100%",
    maxWidth: 420,
    backgroundColor: "#161b22",
    borderRadius: 18,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#30363d",
  },
  postModalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#21262d",
  },
  postModalAuthor: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "bold",
  },
  postModalUsername: {
    color: "#94a3b8",
    fontSize: 11,
  },
  postModalTopDeleteBtn: {
    padding: 6,
    borderRadius: 8,
  },
  postModalCloseBtn: {
    padding: 6,
  },
  postModalMediaBox: {
    width: "100%",
    height: 360,
    backgroundColor: "#000",
  },
  postModalImage: {
    width: "100%",
    height: "100%",
  },
  postModalInfo: {
    padding: 12,
  },
  postModalCaption: {
    color: "#ffffff",
    fontSize: 14,
    lineHeight: 19,
    marginBottom: 4,
  },
  postModalHashtags: {
    color: "#06b6d4",
    fontSize: 12,
    marginBottom: 8,
  },
  postModalAudioRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 8,
  },
  postModalAudioText: {
    color: "#94a3b8",
    fontSize: 11,
  },
  postModalStatsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: "#21262d",
  },
  postModalStatItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  postModalStatText: {
    color: "#cbd5e1",
    fontSize: 12,
    fontWeight: "600",
  },
  postModalTimeText: {
    color: "#64748b",
    fontSize: 11,
  },
  tabSectionBox: {
    marginTop: 6,
    marginBottom: 24,
  },
  tabSectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  ordersLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  ordersLinkText: {
    color: "#06b6d4",
    fontSize: 11.5,
    fontWeight: "700",
    textDecorationLine: "underline",
  },
  tabSectionTitle: {
    color: "#ffffff",
    fontSize: 13.5,
    fontWeight: "700",
  },
  tabSectionSub: {
    color: "#94a3b8",
    fontSize: 11,
    marginTop: 1,
  },
  tabActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#06b6d4",
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 12,
  },
  tabActionBtnText: {
    color: "#ffffff",
    fontSize: 11,
    fontWeight: "700",
  },
  hubProductsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },
  hubProductCard: {
    width: "48.2%",
    backgroundColor: "#161b22",
    borderRadius: 14,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#1e293b",
    marginBottom: 12,
  },
  hubProductImg: {
    width: "100%",
    height: 120,
  },
  hubProductBody: {
    padding: 8,
  },
  hubProductTag: {
    color: "#06b6d4",
    fontSize: 10,
    fontWeight: "700",
    textTransform: "uppercase",
    marginBottom: 2,
  },
  hubProductTitle: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "bold",
    marginBottom: 4,
  },
  hubProductPrice: {
    color: "#10b981",
    fontSize: 13,
    fontWeight: "800",
  },
  emptyHubBox: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 32,
    paddingHorizontal: 20,
    backgroundColor: "#161b22",
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: "#21262d",
    borderStyle: "dashed",
  },
  emptyHubTitle: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "bold",
    marginTop: 10,
    marginBottom: 4,
    textAlign: "center",
  },
  emptyHubSub: {
    color: "#94a3b8",
    fontSize: 12,
    textAlign: "center",
    marginBottom: 16,
    lineHeight: 18,
  },
  emptyHubBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#06b6d4",
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 20,
  },
  emptyHubBtnText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "bold",
  },
  hubServicesList: {
    gap: 10,
  },
  hubServiceCard: {
    flexDirection: "row",
    backgroundColor: "#161b22",
    borderRadius: 12,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#1e293b",
  },
  hubServiceImg: {
    width: 90,
    height: 90,
  },
  hubServiceBody: {
    flex: 1,
    padding: 10,
    justifyContent: "center",
  },
  hubServiceTitle: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "bold",
    marginBottom: 3,
  },
  hubServiceProvider: {
    color: "#94a3b8",
    fontSize: 12,
    marginBottom: 6,
  },
  hubServicePrice: {
    color: "#10b981",
    fontSize: 13,
    fontWeight: "800",
  },
  hubServiceAppointments: {
    color: "#06b6d4",
    fontSize: 12,
    fontWeight: "600",
    marginTop: 4,
  },
  hubEventsList: {
    gap: 10,
  },
  hubEventCard: {
    flexDirection: "row",
    backgroundColor: "#161b22",
    borderRadius: 12,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#1e293b",
  },
  hubEventImg: {
    width: 100,
    height: 100,
  },
  hubEventBody: {
    flex: 1,
    padding: 10,
    justifyContent: "center",
  },
  hubEventCategoryPill: {
    alignSelf: "flex-start",
    backgroundColor: "rgba(6, 182, 212, 0.15)",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    marginBottom: 4,
  },
  hubEventCategoryText: {
    color: "#06b6d4",
    fontSize: 10,
    fontWeight: "700",
  },
  hubEventTitle: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "bold",
    marginBottom: 4,
  },
  hubEventMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 2,
  },
  hubEventMetaText: {
    color: "#94a3b8",
    fontSize: 11,
  },
  postModalDeleteBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 14,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: "rgba(245, 158, 11, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(245, 158, 11, 0.35)",
  },
  postModalDeleteText: {
    color: "#f59e0b",
    fontSize: 13,
    fontWeight: "700",
  },
  guestProfileBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    backgroundColor: "#0d1117",
  },
  guestTitle: {
    color: "#ffffff",
    fontSize: 22,
    fontWeight: "900",
    marginBottom: 8,
    textAlign: "center",
  },
  guestSub: {
    color: "#94a3b8",
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
    marginBottom: 24,
  },
  guestPrimaryBtn: {
    width: "100%",
    backgroundColor: "#06b6d4",
    paddingVertical: 14,
    borderRadius: 16,
    alignItems: "center",
    marginBottom: 12,
  },
  guestPrimaryBtnText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "bold",
  },
  guestSecondaryBtn: {
    width: "100%",
    backgroundColor: "rgba(6, 182, 212, 0.15)",
    borderWidth: 1.2,
    borderColor: "rgba(6, 182, 212, 0.35)",
    paddingVertical: 13,
    borderRadius: 16,
    alignItems: "center",
  },
  guestSecondaryBtnText: {
    color: "#06b6d4",
    fontSize: 14,
    fontWeight: "700",
  },
  boostTopBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(45, 212, 191, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(45, 212, 191, 0.4)",
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 16,
  },
  boostTopBtnText: {
    color: "#2dd4bf",
    fontSize: 11.5,
    fontWeight: "700",
  },
  cardFooterSplit: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 4,
    marginTop: 3,
  },
  cardPromotePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "rgba(45, 212, 191, 0.15)",
    borderWidth: 1,
    borderColor: "rgba(45, 212, 191, 0.4)",
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
  },
  cardPromoteText: {
    color: "#2dd4bf",
    fontSize: 10,
    fontWeight: "700",
  },
  postModalPromoteBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(45, 212, 191, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(45, 212, 191, 0.4)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
  },
  postModalPromoteText: {
    color: "#2dd4bf",
    fontSize: 11.5,
    fontWeight: "700",
  },
});
