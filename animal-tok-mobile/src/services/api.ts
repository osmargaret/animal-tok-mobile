import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { io, Socket } from "socket.io-client";
import { formatRelativeTime } from "@/utils/timeAgo";
import { feedPosts, type FeedPost } from "@/data/feedData";

export function getBaseUrl(): string {
  let url = process.env.EXPO_PUBLIC_API_URL || "https://animal-tok-backend.onrender.com/api";
  if (Platform.OS === "android" && url.includes("localhost")) {
    url = url.replace("localhost", "10.0.2.2");
  }
  return url;
}

export function getSocketUrl(): string {
  const base = getBaseUrl();
  return base.replace(/\/api\/?$/, "");
}

/**
 * Normalizes media URLs pointing to localhost:5000 / 10.0.2.2:5000 / relative uploads to the live Render backend
 */
export function normalizeMediaUrl(url?: string | null): string {
  if (!url) return "";
  if (typeof url !== "string") return "";
  if (url.startsWith("/uploads/")) {
    return `https://animal-tok-backend.onrender.com${url}`;
  }
  return url
    .replace(/^https?:\/\/(localhost|10\.0\.2\.2|127\.0\.0\.1)(:\d+)?(?=\/|$)/, "https://animal-tok-backend.onrender.com");
}

const BASE_URL = getBaseUrl();

let globalSocket: Socket | null = null;
let cachedAuthToken: string | null = null;
let socketToken: string | null = null;

export function setAuthToken(token?: string | null) {
  cachedAuthToken = token ? String(token).trim() : null;
}

export async function getAuthToken(): Promise<string | null> {
  if (cachedAuthToken) return cachedAuthToken;
  try {
    const raw = await AsyncStorage.getItem("animaltok_user");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.token) {
        cachedAuthToken = String(parsed.token).trim();
        return cachedAuthToken;
      }
    }
  } catch {}
  return null;
}

export async function getAuthHeaders(extra: Record<string, string> = {}): Promise<Record<string, string>> {
  const token = await getAuthToken();
  return {
    ...extra,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

// In-memory cache to store profile edits during the session
const profileCache: Record<string, any> = {};

/**
 * Upload a local file URI (from ImagePicker or DocumentPicker) to Cloudinary
 * via the backend /api/upload endpoint.
 *
 * Returns the Cloudinary secure_url of the uploaded file.
 */
export async function uploadMedia(
  localUri: string,
  folder = "animaltok/media",
  resourceType: "auto" | "image" | "video" | "raw" = "auto"
): Promise<string | null> {
  try {
    // If it's already a remote URL, return it directly
    if (localUri.startsWith("http://") || localUri.startsWith("https://")) {
      return localUri;
    }

    // If it's a data URI (base64 from Web), send it via JSON
    if (localUri.startsWith("data:")) {
      const response = await fetch(`${BASE_URL}/upload`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ data: localUri, folder, resourceType }),
      });
      if (response.ok) {
        const data = await response.json();
        return data.secure_url || data.url || null;
      }
    }

    const match = /\.(\w+)$/.exec(localUri.split("?")[0]);
    const ext = match ? match[1].toLowerCase() : (resourceType === "video" ? "mp4" : "jpg");
    const isVideo = resourceType === "video" || ["mp4", "mov", "avi", "mkv", "webm"].includes(ext);
    const isAudio = ["mp3", "m4a", "wav", "aac"].includes(ext);
    const prefix = isVideo ? "VID" : isAudio ? "AUD" : "IMG";

    const now = new Date();
    const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
    const seq = String(Math.floor(1000 + Math.random() * 9000));
    const filename = `ANIMANDLER-${prefix}-${dateStr}-${seq}.${ext}`;

    const mimeTypes: Record<string, string> = {
      jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
      gif: "image/gif", webp: "image/webp",
      mp4: "video/mp4", mov: "video/quicktime", avi: "video/x-msvideo",
      mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav",
    };
    const type = mimeTypes[ext] || (isVideo ? "video/mp4" : isAudio ? "audio/mpeg" : "image/jpeg");

    const formData = new FormData();

    if (Platform.OS === "web" && localUri.startsWith("blob:")) {
      const resp = await fetch(localUri);
      const blob = await resp.blob();
      formData.append("file", blob, `upload.${ext}`);
    } else {
      formData.append("file", { uri: localUri, name: filename, type } as any);
    }

    formData.append("folder", folder);
    formData.append("resourceType", resourceType);

    const response = await fetch(`${BASE_URL}/upload`, {
      method: "POST",
      headers: await getAuthHeaders(),
      body: formData,
    });

    if (!response.ok) {
      console.warn("Upload failed on server, using local fallback");
      return localUri;
    }

    const data = await response.json();
    const rawUrl = data.secure_url || data.url || localUri;
    return normalizeMediaUrl(rawUrl) || rawUrl;
  } catch (e) {
    console.error("uploadMedia error:", e);
    return localUri;
  }
}

/**
 * Upload multiple local file URIs to Cloudinary.
 * Returns an array of Cloudinary secure_urls.
 */
export async function uploadMultipleMedia(
  localUris: string[],
  folder = "animaltok/gallery"
): Promise<string[]> {
  const results = await Promise.all(localUris.map(uri => uploadMedia(uri, folder)));
  return results.filter(Boolean) as string[];
}


export interface AnimalProfileData {
  id: string;
  name: string;
  username: string;
  followers: number;
  bio: string;
  breed: string;
  age: string;
  location: string;
  handler: string;
  handlerId?: string;
  handlerName?: string;
  avatar: string;
  coverImage: string;
  photos: string[];
}

export interface SearchPetSummary {
  id: string;
  name: string;
  username: string;
  avatar: string;
  breed?: string;
  age?: string;
  location?: string;
  bio?: string;
  handlerId?: string;
  handlerName?: string;
  followersCount?: number;
  isVerified?: boolean;
}

export interface SearchHandlerResult {
  id: string;
  name: string;
  username: string;
  avatar: string;
  bio?: string;
  role?: string;
  accountType?: string;
  clinicName?: string;
  businessName?: string;
  specialization?: string;
  pets: SearchPetSummary[];
}

export interface ExploreSearchResponse {
  query: string;
  handlers: SearchHandlerResult[];
  pets: SearchPetSummary[];
  posts: FeedPost[];
  events: any[];
  products: any[];
  services: any[];
}

function mapServerPostToFeedPost(p: any): FeedPost {
  return {
    id: p.id,
    animalId: p.animalId || p.animal_id,
    username: p.animalUsername || `@${(p.animalName || "pet").toLowerCase().replace(/\s+/g, "")}`,
    displayName: p.animalName || "Pet",
    avatar: normalizeMediaUrl(p.animalAvatar) || p.animalAvatar || "🐾",
    time: formatRelativeTime(p.createdAt || p.created_at || p.time, p.id),
    createdAt: p.createdAt || p.created_at,
    caption: p.caption || "",
    hashtags: Array.isArray(p.tags)
      ? p.tags.map((t: string) => `#${String(t).replace(/^#/, "")}`).join(" ")
      : p.tags || "#Animandler",
    videoUrl: normalizeMediaUrl(p.videoUrl) || "",
    posterUrl:
      normalizeMediaUrl(p.imageUrl || p.videoUrl) ||
      "https://images.unsplash.com/photo-1587300003388-59208cc962cb?w=400&h=700&fit=crop",
    imageUrl: normalizeMediaUrl(p.imageUrl) || "",
    audioUrl: normalizeMediaUrl(p.audioUrl) || p.audioUrl,
    audioName: p.audioName,
    likes: p.likesCount || 0,
    comments: p.commentsCount || 0,
    saves: p.sharesCount || 0,
    commentsList: [],
    isAd: Boolean(p.isAd),
    adType: p.adType || (p.videoUrl ? "video" : p.audioUrl ? "audio" : "image"),
    targetType: p.targetType,
    targetId: p.targetId,
    ownerId: p.ownerId,
    billingModel: p.billingModel,
    ctaPrice: p.ctaPrice,
    title: p.title,
    advertiserName: p.advertiserName || p.animalName,
    advertiserAvatar: normalizeMediaUrl(p.advertiserAvatar || p.animalAvatar) || p.advertiserAvatar,
    sponsorBadge: p.sponsorBadge || "Sponsored",
    ctaText: p.ctaText || "Learn More",
    ctaUrl: p.ctaUrl,
    ctaAction: p.ctaAction,
    targetReach: p.targetReach,
    category: p.category,
    mediaUrl: normalizeMediaUrl(p.mediaUrl) || p.mediaUrl,
    filterId: p.filterId || p.filter_id,
    filterName: p.filterName || p.filter_name,
    filterColor: p.filterColor || p.filter_color,
    filterOpacity: p.filterOpacity ?? p.filter_opacity,
    filterCss: p.filterCss || p.filter_css,
  };
}

export const api = {
  /**
   * Connect to the real-time websocket
   */
  connectSocket: (userIdOrProfileId?: string) => {
    const activeToken = cachedAuthToken;
    if (globalSocket && socketToken !== activeToken) {
      globalSocket.disconnect();
      globalSocket = null;
    }

    if (!globalSocket) {
      socketToken = activeToken;
      globalSocket = io(getSocketUrl(), {
        transports: ["websocket", "polling"],
        reconnection: true,
        reconnectionAttempts: 20,
        reconnectionDelay: 1000,
        auth: activeToken ? { token: activeToken } : undefined,
      });

      globalSocket.on("connect", () => {
        console.log("🔌 Connected to real-time socket server:", globalSocket?.id);
      });
    }

    if (userIdOrProfileId) {
      if (globalSocket.connected) {
        globalSocket.emit("join_user", userIdOrProfileId);
        globalSocket.emit("join_profile", userIdOrProfileId);
      } else {
        globalSocket.once("connect", () => {
          globalSocket?.emit("join_user", userIdOrProfileId);
          globalSocket?.emit("join_profile", userIdOrProfileId);
        });
      }
    }
    return globalSocket;
  },

  getSocket: () => globalSocket,

  /**
   * Disconnect from the websocket
   */
  disconnectSocket: () => {
    if (globalSocket) {
      globalSocket.disconnect();
      globalSocket = null;
    }
  },

  /**
   * Fetch an animal profile by ID from the Express backend with local fallback
   */
  getAnimalProfile: async (id: string) => {
    try {
      const response = await fetch(`${BASE_URL}/animal/${id}`);
      if (!response.ok) throw new Error("Failed to fetch");
      const data = await response.json();
      return {
        ...data,
        avatar: normalizeMediaUrl(data.avatar) || data.avatar,
        coverImage: normalizeMediaUrl(data.coverImage) || data.coverImage,
        followers: Number(data.followers ?? data.followersCount ?? 0),
        handler: data.handler || data.handlerName || "Alex Morgan",
        photos: Array.isArray(data.photos) ? data.photos.map((ph: string) => normalizeMediaUrl(ph) || ph) : [
          "https://images.unsplash.com/photo-1552053831-71594a27632d?w=500&auto=format&fit=crop&q=80",
          "https://images.unsplash.com/photo-1537151625747-768eb6cf92b2?w=500&auto=format&fit=crop&q=80"
        ]
      };
    } catch (e) {
      console.warn("Backend profile fetch failed, using fallback mock", e);
      
      if (profileCache[id]) {
        return profileCache[id];
      }

      let defaultData;
      if (id === "2" || id.toLowerCase().includes("luna")) {
        defaultData = {
          id: "2",
          name: "Luna",
          username: "@luna.cat",
          followers: 0,
          likes: "0",
          bio: "Box enthusiast and laser pointer chaser 📦🐈",
          breed: "Maine Coon",
          age: "4 yrs",
          location: "Austin, TX",
          handler: "Alex Morgan",
          avatar: "🐈",
          coverImage: "https://images.unsplash.com/photo-1514888286974-6c03e2ca1dba?w=800&auto=format&fit=crop&q=80",
          photos: [
            "https://images.unsplash.com/photo-1514888286974-6c03e2ca1dba?w=500&auto=format&fit=crop&q=80",
            "https://images.unsplash.com/photo-1513360371669-4adf3dd7dff8?w=500&auto=format&fit=crop&q=80",
            "https://images.unsplash.com/photo-1573865526739-10659fec78a5?w=500&auto=format&fit=crop&q=80"
          ]
        };
      } else if (id === "3" || id.toLowerCase().includes("coco")) {
        defaultData = {
          id: "3",
          name: "Coco",
          username: "@coco.parrot",
          followers: 0,
          likes: "0",
          bio: "Talkative and loves seeds! 🦜✨",
          breed: "Macaw Parrot",
          age: "6 yrs",
          location: "Austin, TX",
          handler: "Alex Morgan",
          avatar: "🦜",
          coverImage: "https://images.unsplash.com/photo-1552728089-57bdde30beb3?w=800&auto=format&fit=crop&q=80",
          photos: [
            "https://images.unsplash.com/photo-1552728089-57bdde30beb3?w=500&auto=format&fit=crop&q=80",
            "https://images.unsplash.com/photo-1601138248889-8d8a7c29bece?w=500&auto=format&fit=crop&q=80"
          ]
        };
      } else if (id === "1" || id === "bailey" || id.toLowerCase().includes("bailey")) {
        defaultData = {
          id: "1",
          name: "Bailey",
          username: "@bailey.thelab",
          followers: 0,
          likes: "0",
          bio: "Obsessed with tennis balls & park swims. 🎾🐕",
          breed: "Golden Retriever",
          age: "2 yrs",
          location: "Austin, TX",
          handler: "Alex Morgan",
          avatar: "🐕",
          coverImage: "https://images.unsplash.com/photo-1552053831-71594a27632d?w=800&auto=format&fit=crop&q=80",
          photos: [
            "https://images.unsplash.com/photo-1552053831-71594a27632d?w=500&auto=format&fit=crop&q=80",
            "https://images.unsplash.com/photo-1537151625747-768eb6cf92b2?w=500&auto=format&fit=crop&q=80",
            "https://images.unsplash.com/photo-1543466835-00a7907e9de1?w=500&auto=format&fit=crop&q=80"
          ]
        };
      } else {
        defaultData = {
          id: id,
          name: id.startsWith("a_") ? "Pet" : id.charAt(0).toUpperCase() + id.slice(1),
          username: `@${id.toLowerCase().replace(/[^a-z0-9_]/g, "")}.pet`,
          followers: 0,
          likes: "0",
          bio: "Loving life on AnimalTok! 🐾",
          breed: "Pet",
          age: "1 yr",
          location: "Global",
          handler: "Alex Morgan",
          avatar: "🐾",
          coverImage: "https://images.unsplash.com/photo-1548199973-03cce0bbc87b?w=800&auto=format&fit=crop&q=80",
          photos: []
        };
      }
      
      // If we have cached edits for this profile, merge them
      if (profileCache[id]) {
        return { ...defaultData, ...profileCache[id] };
      }
      return defaultData;
    }
  },

  /**
   * Create a new animal profile in backend and local cache
   */
  createAnimal: async (data: any) => {
    try {
      const response = await fetch(`${BASE_URL}/animals/create`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(data),
      });
      if (response.ok) {
        const result = await response.json();
        if (result && result.id) {
          profileCache[result.id] = result;
        }
        return result;
      }
    } catch (e) {
      console.warn("createAnimal network failed, using local result:", e);
    }
    const fallbackId = `a_${Date.now()}`;
    const localAnimal = {
      id: fallbackId,
      ...data,
      followers: 0,
      likes: "0",
    };
    profileCache[fallbackId] = localAnimal;
    return localAnimal;
  },

  /**
   * Update profile data (Neon Postgres backend + local cache)
   * Supports both animal profiles (/api/animals/:id) and handler profiles (/api/auth/me)
   */
  updateProfile: async (id: string, data: any) => {
    try {
      profileCache[id] = { ...(profileCache[id] || {}), ...data };

      const isUser = id.startsWith("u_") || id.startsWith("user-");
      const url = isUser ? `${BASE_URL}/auth/me` : `${BASE_URL}/animals/${id}`;
      const body = isUser ? { userId: id, ...data } : data;

      const response = await fetch(url, {
        method: "PUT",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(body),
      });

      if (response.ok) {
        const updated = await response.json();
        profileCache[id] = { ...profileCache[id], ...(updated.animal || updated.user || updated) };
        return { success: true, data: updated };
      }

      // If animal PUT failed with 404, try user PUT
      if (!isUser && response.status === 404) {
        const userRes = await fetch(`${BASE_URL}/auth/me`, {
          method: "PUT",
          headers: await getAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ userId: id, ...data }),
        });
        if (userRes.ok) return { success: true };
      }

      return { success: true };
    } catch (e) {
      console.warn("Backend updateProfile failed, saved to local cache:", e);
      return { success: true };
    }
  },

  /**
   * Fetch handler profile data from backend with cache & fallback
   */
  getHandlerProfile: async (id: string) => {
    const defaultData = {
      followers: 0,
      following: 0,
      likes: "0",
      bio: "Pet parent & animal advocate. Managing profiles for Bailey, Luna, and Coco! 🐾",
      name: "Alex Morgan",
      username: "@alex.morgan",
      badges: [
        { icon: "🏆", label: "Top Creator 2026" },
        { icon: "🎓", label: "Good Citizen Dog" }
      ]
    };

    try {
      const response = await fetch(`${BASE_URL}/auth/me?userId=${encodeURIComponent(id)}`, {
        headers: await getAuthHeaders(),
      });
      if (response.ok) {
        const data = await response.json();
        if (data.user) {
          return {
            ...defaultData,
            name: data.user.name,
            username: data.user.username.startsWith("@") ? data.user.username : `@${data.user.username}`,
            bio: data.user.bio || defaultData.bio,
            ...(profileCache[id] || {})
          };
        }
      }
    } catch (e) {
      console.warn("Backend handler fetch failed, using fallback:", e);
    }

    if (profileCache[id]) {
      return { ...defaultData, ...profileCache[id] };
    }
    return defaultData;
  },

  /**
   * Check if user is following an animal
   */
  checkIsFollowing: async (animalId: string, userId: string) => {
    try {
      const response = await fetch(`${BASE_URL}/follow/check?animalId=${encodeURIComponent(animalId)}&userId=${encodeURIComponent(userId)}`);
      if (response.ok) {
        const data = await response.json();
        return !!data.isFollowing;
      }
    } catch (e) {}

    // Local fallback check
    try {
      const stored = await AsyncStorage.getItem("animaltok_followed_animals");
      if (stored) {
        const list = JSON.parse(stored);
        if (Array.isArray(list)) {
          return list.includes(String(animalId).toLowerCase());
        }
      }
    } catch (e) {}
    return false;
  },

  /**
   * Toggle follow state via POST to Express API
   */
  toggleFollow: async (animalId: string, userId: string) => {
    // 1. Maintain local persisted state
    let localNext = true;
    try {
      const stored = await AsyncStorage.getItem("animaltok_followed_animals");
      let list: string[] = stored ? JSON.parse(stored) : [];
      if (!Array.isArray(list)) list = [];
      const idKey = String(animalId).toLowerCase();
      if (list.includes(idKey)) {
        list = list.filter((x) => x !== idKey);
        localNext = false;
      } else {
        list.push(idKey);
        localNext = true;
      }
      await AsyncStorage.setItem("animaltok_followed_animals", JSON.stringify(list));
    } catch (e) {}

    try {
      const response = await fetch(`${BASE_URL}/follow`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ animalId, userId })
      });
      if (response.ok) {
        return await response.json();
      }
    } catch (e) {
      console.warn("Backend follow toggle failed, using local fallback:", e);
    }
    return { isFollowing: localNext, followerCount: localNext ? 1 : 0 };
  },

  /**
   * Real-time like post
   */
  likePost: async (postId: string, userId?: string) => {
    try {
      const response = await fetch(`${BASE_URL}/posts/${postId}/like`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ userId })
      });
      if (!response.ok) throw new Error("Failed to like post");
      const data = await response.json();
      return {
        isLiked: Boolean(data.isLiked),
        likes: typeof data.likesCount === "number" ? data.likesCount : (data.likes ?? 0),
        likesCount: typeof data.likesCount === "number" ? data.likesCount : (data.likes ?? 0),
      };
    } catch (e) {
      console.error("Failed to like post", e);
      return null;
    }
  },

  /**
   * Real-time share post
   */
  sharePost: async (postId: string) => {
    try {
      const response = await fetch(`${BASE_URL}/posts/${postId}/share`, {
        method: "POST",
        headers: { "Content-Type": "application/json" }
      });
      if (!response.ok) throw new Error("Failed to share post");
      const data = await response.json();
      const count = typeof data.sharesCount === "number" ? data.sharesCount : (data.shares ?? 1);
      return { success: true, shares: count, sharesCount: count };
    } catch (e) {
      console.error("Failed to share post", e);
      return null;
    }
  },

  /**
   * Real-time comment post
   */
  commentPost: async (postId: string, comment: any) => {
    try {
      const response = await fetch(`${BASE_URL}/posts/${postId}/comment`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(comment)
      });
      if (!response.ok) throw new Error("Failed to comment");
      return await response.json();
    } catch (e) {
      console.error("Failed to comment", e);
      return null;
    }
  },

  /**
   * Fetch real comments for post
   */
  getComments: async (postId: string) => {
    try {
      const response = await fetch(`${BASE_URL}/posts/${postId}/comments`);
      if (!response.ok) return [];
      const data = await response.json();
      if (!Array.isArray(data)) return [];
      return data.map((c: any) => ({
        user: c.user || "@guest",
        avatar: c.avatar || "🐾",
        text: c.text || "",
        time: formatRelativeTime(c.createdAt || c.created_at || c.time, c.id),
        createdAt: c.createdAt || c.created_at,
      }));
    } catch (e) {
      console.warn("Failed to fetch comments", e);
      return [];
    }
  },

  /**
   * Fetch live notifications
   */
  getNotifications: async (userId?: string) => {
    if (!userId || userId === "null" || userId === "undefined") return [];
    try {
      const response = await fetch(`${BASE_URL}/notifications?userId=${encodeURIComponent(userId)}`, {
        headers: await getAuthHeaders(),
      });
      if (!response.ok) throw new Error("Failed to fetch notifications");
      return await response.json();
    } catch (e) {
      console.error("Failed to fetch notifications", e);
      return [];
    }
  },

  /**
   * Mark all notifications as read
   */
  markNotificationsRead: async (userId?: string) => {
    if (!userId || userId === "null" || userId === "undefined") return { success: false };
    try {
      const response = await fetch(`${BASE_URL}/notifications/read-all`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ userId })
      });
      return await response.json();
    } catch (e) {
      console.error("Failed to mark notifications as read", e);
      return { success: false };
    }
  },

  /**
   * Fetch user conversation threads for the Inbox
   */
  getInboxThreads: async (userId?: string) => {
    if (!userId || userId === "null" || userId === "undefined") return [];
    try {
      const response = await fetch(`${BASE_URL}/messages/threads?userId=${encodeURIComponent(userId)}`, {
        headers: await getAuthHeaders(),
      });
      if (!response.ok) throw new Error("Failed to fetch inbox threads");
      const data = await response.json();
      if (Array.isArray(data)) {
        return data.map((t: any) => ({
          ...t,
          avatar: normalizeMediaUrl(t.avatar) || t.avatar,
          participantAvatar: normalizeMediaUrl(t.participantAvatar) || t.participantAvatar,
        }));
      }
      return data;
    } catch (e) {
      console.warn("Failed to fetch inbox threads", e);
      return [];
    }
  },

  /**
   * Fetch live feed posts from the Express API with pagination and fallback
   */
  getFeedPosts: async (page = 1, limit = 10, focusPostId?: string): Promise<FeedPost[]> => {
    try {
      const q = new URLSearchParams({
        page: String(page),
        limit: String(limit),
      });
      if (focusPostId) q.set("focusPostId", String(focusPostId));
      const response = await fetch(`${BASE_URL}/feed?${q.toString()}`);
      if (!response.ok) throw new Error("Failed to fetch feed");
      const data = await response.json();
      if (!Array.isArray(data)) return page === 1 ? feedPosts : [];
      if (data.length === 0 && page === 1) return feedPosts;
      return data.map(mapServerPostToFeedPost);
    } catch (e) {
      console.warn("Backend feed fetch failed, using fallback mock", e);
      return page === 1 ? feedPosts : [];
    }
  },

  /**
   * Fetch active ads for placement ('feed' | 'explore')
   */
  getActiveAds: async (placement?: "feed" | "explore", targetType?: string) => {
    try {
      const q = new URLSearchParams();
      if (placement) q.set("placement", placement);
      if (targetType) q.set("targetType", targetType);
      const res = await fetch(`${BASE_URL}/ads${q.toString() ? `?${q.toString()}` : ""}`);
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data)
        ? data.map((a: any) => ({
            ...a,
            mediaUrl: normalizeMediaUrl(a.mediaUrl) || a.mediaUrl,
            advertiserAvatar: normalizeMediaUrl(a.advertiserAvatar) || a.advertiserAvatar,
          }))
        : [];
    } catch {
      return [];
    }
  },

  /**
   * Fetch selectable ad pricing & Boost Token balance for the user's auto-detected country
   */
  getAdPricing: async (countryCode?: string) => {
    try {
      const qs = countryCode ? `?countryCode=${encodeURIComponent(countryCode)}` : "";
      const res = await fetch(`${BASE_URL}/ads/pricing${qs}`, {
        headers: await getAuthHeaders(),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  },

  /**
   * Fetch authenticated user's Boost Token wallet & local currency packs
   */
  getTokenWallet: async (countryCode?: string) => {
    try {
      const qs = countryCode ? `?countryCode=${encodeURIComponent(countryCode)}` : "";
      const res = await fetch(`${BASE_URL}/payments/tokens${qs}`, {
        headers: await getAuthHeaders(),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  },

  /**
   * Initialize Paystack checkout to purchase Boost Tokens in user's local currency
   */
  initializeTokenPurchase: async (payload: {
    tokens: number;
    email?: string;
    countryCode?: string;
    callback_url?: string;
  }) => {
    const res = await fetch(`${BASE_URL}/payments/tokens/initialize`, {
      method: "POST",
      headers: await getAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.status) {
      throw new Error(data.error || "Could not start token purchase");
    }
    return data;
  },

  /**
   * Verify Paystack token top-up reference and credit user's token balance
   */
  verifyTokenPurchase: async (reference: string) => {
    const res = await fetch(
      `${BASE_URL}/payments/tokens/verify/${encodeURIComponent(reference)}`,
      { headers: await getAuthHeaders() }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.status) {
      throw new Error(data.error || "Token payment verification pending");
    }
    return data;
  },

  /**
   * Fetch creator's promoted campaigns & auto-charge receipts
   */
  getMyPromotions: async (userId: string) => {
    try {
      if (!userId) return { campaigns: [], charges: [] };
      const res = await fetch(`${BASE_URL}/ads/mine?userId=${encodeURIComponent(userId)}`, {
        headers: await getAuthHeaders(),
      });
      if (!res.ok) return { campaigns: [], charges: [] };
      const data = await res.json();
      return {
        campaigns: Array.isArray(data.campaigns)
          ? data.campaigns.map((a: any) => ({
              ...a,
              mediaUrl: normalizeMediaUrl(a.mediaUrl) || a.mediaUrl,
            }))
          : [],
        charges: Array.isArray(data.charges) ? data.charges : [],
      };
    } catch {
      return { campaigns: [], charges: [] };
    }
  },

  /**
   * Launch a self-serve promotion using Boost Tokens & Reach / Targeting selections
   */
  promoteItem: async (payload: {
    userId: string;
    targetType: "product" | "service" | "event" | "post" | "profile";
    targetId: string;
    ctaAction?: "like" | "watch" | "follow" | "attend" | "book" | "order" | "message" | "visit_link";
    ctaUrl?: string;
    targetReach?: number;
    locationScope?: string;
    locationPreference?: string;
    petHandlerPreference?: string[];
    billingModel?: "click" | "view" | "impression";
    unitRate?: number;
    budgetCap?: number;
    countryCode?: string;
    placements: ("feed" | "explore")[];
    paymentMethodId?: string;
    title?: string;
    mediaUrl?: string;
    caption?: string;
    category?: string;
    price?: string;
    ctaText?: string;
    adType?: "video" | "image";
    advertiserName?: string;
    advertiserAvatar?: string;
  }) => {
    const res = await fetch(`${BASE_URL}/ads/promote`, {
      method: "POST",
      headers: await getAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err: any = new Error(data.error || "Failed to launch promotion");
      err.requiresCard = Boolean(data.requiresCard);
      err.requiresTokens = Boolean(data.requiresTokens);
      err.requiredTokens = data.requiredTokens;
      err.tokenBalance = data.tokenBalance;
      err.status = res.status;
      throw err;
    }
    return data;
  },

  /**
   * Update campaign (pause, resume, budget, rate, settle)
   */
  updatePromotion: async (
    adId: string,
    payload: {
      userId: string;
      status?: "active" | "paused" | "completed";
      budgetCap?: number;
      unitRate?: number;
      billingModel?: "click" | "view" | "impression";
      placements?: ("feed" | "explore")[];
      paymentMethodId?: string;
      settleNow?: boolean;
    }
  ) => {
    const res = await fetch(`${BASE_URL}/ads/${encodeURIComponent(adId)}`, {
      method: "PATCH",
      headers: await getAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Failed to update promotion");
    return data;
  },

  deletePromotion: async (adId: string, userId: string) => {
    const res = await fetch(
      `${BASE_URL}/ads/${encodeURIComponent(adId)}?userId=${encodeURIComponent(userId)}`,
      { method: "DELETE", headers: await getAuthHeaders() }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Failed to delete promotion");
    return data;
  },

  /**
   * Saved Paystack cards for auto-charge ad billing
   */
  getSavedCards: async (userId: string) => {
    try {
      if (!userId) return [];
      const res = await fetch(`${BASE_URL}/payments/cards?userId=${encodeURIComponent(userId)}`, {
        headers: await getAuthHeaders(),
      });
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  },

  initSaveCard: async (payload: { userId: string; email: string; countryCode: string; callbackUrl?: string }) => {
    const res = await fetch(`${BASE_URL}/payments/cards/initialize`, {
      method: "POST",
      headers: await getAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        userId: payload.userId,
        email: payload.email,
        countryCode: payload.countryCode,
        ...(payload.callbackUrl ? { callback_url: payload.callbackUrl } : {}),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.authorizationUrl) {
      throw new Error(data.error || data.message || "Could not initialize card linking");
    }
    return data;
  },

  verifySavedCard: async (reference: string, userId: string, countryCode: string) => {
    const res = await fetch(
      `${BASE_URL}/payments/cards/verify/${encodeURIComponent(reference)}?userId=${encodeURIComponent(userId)}&countryCode=${encodeURIComponent(countryCode)}`,
      { headers: await getAuthHeaders() }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.status) {
      throw new Error(data.error || "Card verification is not complete yet");
    }
    return data;
  },

  deleteSavedCard: async (cardId: string, userId: string) => {
    const res = await fetch(
      `${BASE_URL}/payments/cards/${encodeURIComponent(cardId)}?userId=${encodeURIComponent(userId)}`,
      { method: "DELETE", headers: await getAuthHeaders() }
    );
    return res.ok;
  },

  /**
   * Record ad impression / view / click (with optional viewerId for dedupe & owner exemption)
   */
  recordAdImpression: async (adId: string, viewerId?: string) => {
    try {
      await fetch(`${BASE_URL}/ads/${encodeURIComponent(adId)}/impression`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ viewerId }),
      });
    } catch (e) {}
  },

  recordAdView: async (adId: string, viewerId?: string) => {
    try {
      await fetch(`${BASE_URL}/ads/${encodeURIComponent(adId)}/view`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ viewerId }),
      });
    } catch (e) {}
  },

  /**
   * Record ad click
   */
  recordAdClick: async (adId: string, viewerId?: string) => {
    try {
      await fetch(`${BASE_URL}/ads/${encodeURIComponent(adId)}/click`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ viewerId }),
      });
    } catch (e) {}
  },

  /**
   * Fetch sounds catalog including artist promoted sounds
   */
  getSoundsCatalog: async () => {
    try {
      const res = await fetch(`${BASE_URL}/sounds`);
      if (res.ok) {
        return await res.json();
      }
    } catch (e) {}
    return null;
  },

  /**
   * Create new post on backend API
   */
  createPost: async (postData: {
    animalId?: string;
    animalName?: string;
    animalUsername?: string;
    animalAvatar?: string;
    caption: string;
    videoUrl?: string;
    imageUrl?: string;
    tags?: string[];
    audioUrl?: string;
    audioName?: string;
    filterId?: string;
    filterName?: string;
    filterColor?: string;
    filterOpacity?: number;
    filterCss?: string;
  }) => {
    try {
      const response = await fetch(`${BASE_URL}/feed`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(postData)
      });
      if (!response.ok) throw new Error("Failed to create post");
      return await response.json();
    } catch (e) {
      console.error("Failed to create post on server", e);
      return null;
    }
  },

  /**
   * Delete post on backend API
   */
  deletePost: async (postId: string) => {
    try {
      const response = await fetch(`${BASE_URL}/feed/${encodeURIComponent(postId)}`, {
        method: "DELETE",
        headers: await getAuthHeaders(),
      });
      if (!response.ok) throw new Error("Failed to delete post");
      return await response.json();
    } catch (e) {
      console.warn("Failed to delete post on server", e);
      return null;
    }
  },

  /**
   * Fetch thread messages
   */
  getThreadMessages: async (threadId: string) => {
    try {
      const response = await fetch(`${BASE_URL}/messages/${encodeURIComponent(threadId)}`, {
        headers: await getAuthHeaders(),
      });
      if (!response.ok) throw new Error("Failed to fetch messages");
      const messages = await response.json();
      if (Array.isArray(messages)) {
        return messages.map((m: any) => ({
          ...m,
          senderAvatar: normalizeMediaUrl(m.senderAvatar) || m.senderAvatar,
          mediaUrl: normalizeMediaUrl(m.mediaUrl) || m.mediaUrl,
        }));
      }
      return messages;
    } catch (e) {
      console.warn("Backend messages fetch failed, using fallback", e);
      return [];
    }
  },

  /**
   * Send real-time 1-on-1 message
   */
  sendMessage: async (
    threadId: string,
    text: string,
    senderId?: string,
    recipientId?: string,
    senderName?: string,
    senderAvatar?: string,
    recipientName?: string,
    recipientAvatar?: string,
    meta?: { eventId?: string; serviceId?: string }
  ) => {
    try {
      const response = await fetch(`${BASE_URL}/messages/send`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          threadId,
          text,
          senderId,
          recipientId,
          senderName,
          senderAvatar,
          recipientName,
          recipientAvatar,
          ...(meta || {}),
        })
      });
      if (!response.ok) throw new Error("Failed to send message");
      return await response.json();
    } catch (e) {
      console.error("Failed to send message via API", e);
      return null;
    }
  },

  /**
   * Fetch live marketplace products with fallback
   */
  getMarketplaceProducts: async () => {
    try {
      const response = await fetch(`${BASE_URL}/marketplace/products`);
      if (!response.ok) throw new Error("Failed to fetch products");
      const data = await response.json();
      if (Array.isArray(data) && data.length > 0) {
        return data.map((p: any) => ({
          id: p.id,
          name: p.title || p.name || "Pet Product",
          title: p.title || p.name || "Pet Product",
          price: typeof p.price === "number" ? `${p.currency || "$"}${p.price.toFixed(2)}` : (p.price || "$19.99"),
          currency: p.currency || "$",
          rating: String(p.rating || "5.0"),
          seller: p.sellerName || p.seller || "Verified Seller",
          sellerName: p.sellerName || p.seller || "Verified Seller",
          sellerId: p.sellerId || p.seller_id || "",
          description: p.description || "",
          image: normalizeMediaUrl(p.image) || p.image || "https://images.unsplash.com/photo-1545249390-6bdfa286032f?w=500&auto=format&fit=crop&q=80",
          category: p.category || "General",
        }));
      }
      return null;
    } catch (e) {
      console.warn("Backend products fetch failed, using fallback", e);
      return null;
    }
  },

  /**
   * Fetch live marketplace services with fallback
   */
  getMarketplaceServices: async () => {
    try {
      const response = await fetch(`${BASE_URL}/marketplace/services`);
      if (!response.ok) throw new Error("Failed to fetch services");
      const data = await response.json();
      if (Array.isArray(data) && data.length > 0) {
        return data.map((s: any) => ({
          id: s.id,
          name: s.title || s.name || "Pet Service",
          title: s.title || s.name || "Pet Service",
          price: s.price || "$40/session",
          rating: String(s.rating || "5.0"),
          provider: s.providerName || s.provider || "Top Rated Pro",
          providerName: s.providerName || s.provider || "Top Rated Pro",
          providerId: s.providerId || s.provider_id || "",
          category: s.category || "Care",
          description: s.description || "",
          availability: s.availability,
          locationName: s.locationName || s.location,
          locationAddress: s.locationAddress || s.location,
          mode: s.mode || "onsite",
          image: normalizeMediaUrl(s.image) || s.image || "https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?w=500&auto=format&fit=crop&q=80",
          providerAvatar: normalizeMediaUrl(s.providerAvatar) || s.providerAvatar,
        }));
      }
      return null;
    } catch (e) {
      console.warn("Backend services fetch failed, using fallback", e);
      return null;
    }
  },

  /**
   * Fetch live events with fallback
   */
  getEvents: async () => {
    try {
      const response = await fetch(`${BASE_URL}/events`);
      if (!response.ok) throw new Error("Failed to fetch events");
      const data = await response.json();
      if (Array.isArray(data) && data.length > 0) {
        return data.map((e: any) => ({
          id: e.id,
          title: e.title,
          date: e.date ? `${e.date} • ${e.time || '10:00 AM'}` : (e.time || "Upcoming"),
          location: e.location || "Community Park",
          attendees: Number(e.attendeesCount || e.attendees || 0),
          category: e.category || "Meetup",
          categoryLabel: e.category || "Meetup",
          petType: e.petType || "all",
          description: e.description || "",
          image: normalizeMediaUrl(e.image) || e.image,
          organizerId: e.organizerId || e.organizer_id || "",
          organizerName: e.organizerName || e.organizer_name || "",
          isAttending: !!e.isAttending,
          isPaid: Boolean(e.isPaid),
          ticketPrice: e.ticketPrice ? String(e.ticketPrice) : "Free",
          capacity: e.capacity,
        }));
      }
      return null;
    } catch (e) {
      console.warn("Backend events fetch failed, using fallback", e);
      return null;
    }
  },

  /**
   * Toggle RSVP for an event
   */
  toggleEventRsvp: async (eventId: string) => {
    try {
      const response = await fetch(`${BASE_URL}/events/${eventId}/rsvp`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
      });
      if (!response.ok) throw new Error("Failed to toggle RSVP");
      return await response.json();
    } catch (e) {
      console.error("Backend RSVP failed:", e);
      return null;
    }
  },

  /**
   * Create new event on backend
   */
  createEvent: async (data: {
    title: string;
    date: string;
    time?: string;
    location: string;
    category?: string;
    petType?: string;
    description?: string;
    image?: string;
    organizerId?: string;
    organizerName?: string;
  }) => {
    try {
      const response = await fetch(`${BASE_URL}/events`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(data),
      });
      if (!response.ok) throw new Error("Failed to create event");
      return await response.json();
    } catch (e) {
      console.error("Failed to create event:", e);
      return null;
    }
  },

  /**
   * Create new marketplace product on backend
   */
  createProduct: async (data: {
    title: string;
    price: number | string;
    category?: string;
    image?: string;
    description?: string;
    sellerId?: string;
  }) => {
    try {
      const response = await fetch(`${BASE_URL}/marketplace/products`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(data),
      });
      if (!response.ok) throw new Error("Failed to create product");
      return await response.json();
    } catch (e) {
      console.error("Failed to create product:", e);
      return null;
    }
  },

  /**
   * Create new marketplace service on backend
   */
  createService: async (data: {
    title: string;
    price: string;
    category?: string;
    image?: string;
    description?: string;
    providerId?: string;
    location?: string;
  }) => {
    try {
      const response = await fetch(`${BASE_URL}/marketplace/services`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(data),
      });
      if (!response.ok) throw new Error("Failed to create service");
      return await response.json();
    } catch (e) {
      console.error("Failed to create service:", e);
      return null;
    }
  },

  /**
   * Register device push notification token with backend
   */
  registerPushToken: async (userId: string, pushToken: string) => {
    try {
      const response = await fetch(`${BASE_URL}/notifications/register-token`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ userId, pushToken }),
      });
      return await response.json();
    } catch (e) {
      console.warn("Failed to register push token with backend:", e);
      return null;
    }
  },

  /**
   * Request password reset OTP to email
   */
  forgotPassword: async (email: string) => {
    const response = await fetch(`${BASE_URL}/auth/forgot-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Failed to send reset code.");
    return data;
  },

  /**
   * Verify password reset OTP code
   */
  verifyOtp: async (email: string, otp: string) => {
    const response = await fetch(`${BASE_URL}/auth/verify-otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, otp }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Invalid or expired verification code.");
    return data;
  },

  /**
   * Reset password with verified OTP code
   */
  resetPassword: async (email: string, otp: string, newPassword: string) => {
    const response = await fetch(`${BASE_URL}/auth/reset-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, otp, newPassword }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Failed to reset password.");
    return data;
  },

  /**
   * Step 1: Send Registration Email Verification OTP
   */
  requestRegistrationOtp: async (registrationData: {
    name: string;
    email: string;
    username: string;
    password?: string;
    accountType?: "handler" | "vet" | "business";
    clinicName?: string;
    specialization?: string;
    petName?: string;
    petBreed?: string;
    petAge?: string;
    petBio?: string;
  }) => {
    const response = await fetch(`${BASE_URL}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(registrationData),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Registration request failed.");
    return data;
  },

  /**
   * Step 2: Verify Registration OTP and Complete Account Creation
   */
  verifyRegistrationOtp: async (email: string, otp: string) => {
    const response = await fetch(`${BASE_URL}/auth/verify-registration`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, otp }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Verification failed. Invalid or expired code.");
    return data;
  },

  /**
   * Resend Registration OTP
   */
  resendRegistrationOtp: async (email: string) => {
    const response = await fetch(`${BASE_URL}/auth/resend-registration-otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Failed to resend code.");
    return data;
  },

  /**
   * Real-time unified search across handlers, pets, posts, events, products, and services
   */
  searchExplore: async (
    query: string,
    petType = "all",
    signal?: AbortSignal
  ): Promise<ExploreSearchResponse | null> => {
    try {
      const params = new URLSearchParams({
        q: query.trim(),
        petType: petType || "all",
        limit: "25",
      });
      const response = await fetch(`${BASE_URL}/search?${params.toString()}`, { signal });
      if (!response.ok) return null;
      const data = await response.json();
      return {
        query: data.query || query,
        handlers: Array.isArray(data.handlers)
          ? data.handlers.map((h: any) => ({
              ...h,
              avatar: normalizeMediaUrl(h.avatar) || h.avatar || "🐾",
              pets: Array.isArray(h.pets)
                ? h.pets.map((p: any) => ({
                    ...p,
                    avatar: normalizeMediaUrl(p.avatar) || p.avatar || "🐾",
                  }))
                : [],
            }))
          : [],
        pets: Array.isArray(data.pets)
          ? data.pets.map((p: any) => ({
              ...p,
              avatar: normalizeMediaUrl(p.avatar) || p.avatar || "🐾",
            }))
          : [],
        posts: Array.isArray(data.posts) ? data.posts.map(mapServerPostToFeedPost) : [],
        events: Array.isArray(data.events)
          ? data.events.map((e: any) => ({
              id: e.id,
              title: e.title,
              date: e.date ? `${e.date}${e.time ? ` • ${e.time}` : ""}` : e.time || "Upcoming",
              location: e.location || "Community Park",
              attendees: Number(e.attendeesCount ?? e.attendees ?? 0),
              category: String(e.category || "meetup").toLowerCase(),
              categoryLabel: e.category || "Meetup",
              petType: String(e.petType || "all").toLowerCase(),
              description: e.description || "",
              image: normalizeMediaUrl(e.image) || e.image,
              isPaid: Boolean(e.isPaid),
              ticketPrice: e.ticketPrice ? String(e.ticketPrice) : "Free",
              capacity: e.capacity,
              organizerId: e.organizerId || e.organizer_id || "",
              organizerName: e.organizerName,
            }))
          : [],
        products: Array.isArray(data.products)
          ? data.products.map((p: any) => ({
              id: p.id,
              name: p.title || p.name || "Pet Product",
              price: typeof p.price === "number" ? `$${p.price.toFixed(2)}` : p.price || "$19.99",
              rating: String(p.rating || "5.0"),
              seller: p.sellerName || p.seller || "Verified Seller",
              sellerId: p.sellerId || p.seller_id || "",
              image:
                normalizeMediaUrl(p.image) ||
                p.image ||
                "https://images.unsplash.com/photo-1545249390-6bdfa286032f?w=500&auto=format&fit=crop&q=80",
              category: p.category || "General",
            }))
          : [],
        services: Array.isArray(data.services)
          ? data.services.map((s: any) => ({
              id: s.id,
              name: s.title || s.name || "Pet Service",
              price: s.price || "$40/session",
              rating: String(s.rating || "5.0"),
              provider: s.providerName || s.provider || "Top Rated Pro",
              providerId: s.providerId || s.provider_id || "",
              image:
                normalizeMediaUrl(s.image) ||
                s.image ||
                "https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?w=500&auto=format&fit=crop&q=80",
              category: s.category || "Care",
              description: s.description || "",
            }))
          : [],
      };
    } catch (e: any) {
      if (e?.name === "AbortError") return null;
      console.warn("Real-time explore search failed:", e);
      return null;
    }
  },
};
