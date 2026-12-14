import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { io, Socket } from "socket.io-client";
import { formatRelativeTime } from "@/utils/timeAgo";
import { type FeedPost } from "@/data/feedData";
import { readSessionToken, saveSessionToken } from "@/services/session";
import { chargeForQuantity, paystackChargeIsConfirmed } from "@/utils/listedPrice";
import { getVideoThumbnailUrl } from "@/utils/mediaThumbnail";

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
let cachedUserId: string | null = null;
let socketToken: string | null = null;
let activeUserRoomId: string | null = null;
let activeProfileRoomId: string | null = null;
const activeThreadRooms = new Set<string>();
let onUnauthorized: (() => void) | null = null;
let unauthorizedInFlight = false;

export function setUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorized = handler;
}

function syncJoinedRooms() {
  if (!globalSocket?.connected) return;
  const uid = activeUserRoomId || cachedUserId;
  if (uid) globalSocket.emit("join_user", uid);
  if (activeProfileRoomId) globalSocket.emit("join_profile", activeProfileRoomId);
  activeThreadRooms.forEach((tid) => {
    if (tid) globalSocket?.emit("join_thread", tid);
  });
}

export function setAuthToken(token?: string | null, userId?: string | null) {
  cachedAuthToken = token ? String(token).trim() : null;
  if (!cachedAuthToken) cachedUserId = null;
  else if (userId) {
    cachedUserId = String(userId);
    activeUserRoomId = cachedUserId;
  }
  void saveSessionToken(cachedAuthToken);

  if (globalSocket && socketToken !== cachedAuthToken) {
    socketToken = cachedAuthToken;
    globalSocket.auth = cachedAuthToken ? { token: cachedAuthToken } : {};
    if (globalSocket.connected) {
      globalSocket.disconnect().connect();
    } else {
      globalSocket.connect();
    }
  } else if (globalSocket?.connected) {
    syncJoinedRooms();
  }
}

export function getSessionUserId(): string | null {
  return cachedUserId;
}

/** Prefer the signed-in account over an id passed in from a screen. */
export function sessionActor(requested?: string | null): string | null {
  const sessionId = getSessionUserId();
  if (sessionId) return sessionId;
  const clean = requested ? String(requested).trim() : "";
  if (!clean || clean === "null" || clean === "undefined") return null;
  return clean;
}

export async function getAuthToken(): Promise<string | null> {
  if (cachedAuthToken) return cachedAuthToken;
  const stored = await readSessionToken();
  if (stored) {
    cachedAuthToken = stored;
    return cachedAuthToken;
  }
  try {
    const raw = await AsyncStorage.getItem("animaltok_user");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.token) {
        cachedAuthToken = String(parsed.token).trim();
        if (parsed.id) cachedUserId = String(parsed.id);
        delete parsed.token;
        await saveSessionToken(cachedAuthToken);
        await AsyncStorage.setItem("animaltok_user", JSON.stringify(parsed));
        return cachedAuthToken;
      }
    }
  } catch (error) {
    console.warn("Could not read a stored session token", error);
  }
  return null;
}

type RequestInitWithAuth = RequestInit & { auth?: boolean };

async function request(url: string, init: RequestInitWithAuth = {}): Promise<Response> {
  const { auth = true, headers: initHeaders, ...rest } = init;
  const headers: Record<string, string> = {};
  if (initHeaders && typeof initHeaders === "object" && !(initHeaders instanceof Headers)) {
    Object.assign(headers, initHeaders as Record<string, string>);
  }
  let sentToken = false;
  if (auth) {
    const token = await getAuthToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
      sentToken = true;
    }
  }
  const res = await fetch(url, { ...rest, headers });
  if (auth && sentToken && res.status === 401 && onUnauthorized && !unauthorizedInFlight) {
    unauthorizedInFlight = true;
    try {
      onUnauthorized();
    } finally {
      unauthorizedInFlight = false;
    }
  }
  return res;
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
      const response = await request(`${BASE_URL}/upload`, {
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

    const response = await request(`${BASE_URL}/upload`, {
      method: "POST",
      headers: await getAuthHeaders(),
      body: formData,
    });

    if (!response.ok) {
      console.warn("Upload failed on server");
      return null;
    }

    const data = await response.json();
    const rawUrl = data.secure_url || data.url || "";
    const normalized = normalizeMediaUrl(rawUrl) || rawUrl;
    if (!/^https?:\/\//i.test(normalized)) return null;
    return normalized;
  } catch (e) {
    console.error("uploadMedia error:", e);
    return null;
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
  const normalizedVideoUrl = normalizeMediaUrl(p.videoUrl) || "";
  const normalizedImageUrl = normalizeMediaUrl(p.imageUrl) || "";
  const derivedPoster = getVideoThumbnailUrl(normalizedVideoUrl, normalizedImageUrl);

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
    videoUrl: normalizedVideoUrl,
    posterUrl:
      derivedPoster ||
      normalizedImageUrl ||
      normalizedVideoUrl ||
      "",
    imageUrl: normalizedImageUrl || derivedPoster || "",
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
   * Connect to the persistent real-time websocket and keep rooms synced across reconnects/token hydration
   */
  connectSocket: (profileRoomId?: string) => {
    const cleanRoomId = profileRoomId ? String(profileRoomId).trim() : "";
    if (cleanRoomId) {
      if (cleanRoomId.startsWith("u_") || cleanRoomId === cachedUserId) {
        activeUserRoomId = cleanRoomId;
      } else {
        activeProfileRoomId = cleanRoomId;
      }
    }

    const activeToken = cachedAuthToken;

    if (!globalSocket) {
      socketToken = activeToken;
      globalSocket = io(getSocketUrl(), {
        transports: ["websocket", "polling"],
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 5000,
        auth: activeToken ? { token: activeToken } : {},
      });

      globalSocket.on("connect", () => {
        console.log("Connected to real-time socket server:", globalSocket?.id);
        syncJoinedRooms();
      });
    } else if (socketToken !== activeToken) {
      socketToken = activeToken;
      globalSocket.auth = activeToken ? { token: activeToken } : {};
      if (globalSocket.connected) {
        globalSocket.disconnect().connect();
      } else {
        globalSocket.connect();
      }
    }

    if (!activeToken) {
      void getAuthToken().then((tok) => {
        if (tok && globalSocket && socketToken !== tok) {
          socketToken = tok;
          globalSocket.auth = { token: tok };
          if (globalSocket.connected) {
            globalSocket.disconnect().connect();
          } else {
            globalSocket.connect();
          }
        }
      });
    }

    syncJoinedRooms();
    return globalSocket;
  },

  joinThreadRoom: (threadId: string) => {
    const cleanId = String(threadId || "").trim();
    if (!cleanId) return null;
    activeThreadRooms.add(cleanId);
    const sock = api.connectSocket();
    if (sock?.connected) {
      sock.emit("join_thread", cleanId);
    }
    return sock;
  },

  leaveThreadRoom: (threadId: string) => {
    const cleanId = String(threadId || "").trim();
    if (!cleanId) return;
    activeThreadRooms.delete(cleanId);
    if (globalSocket?.connected) {
      globalSocket.emit("leave_thread", cleanId);
    }
  },

  getSocket: () => globalSocket,

  /**
   * Disconnect from the websocket
   */
  disconnectSocket: () => {
    activeUserRoomId = null;
    activeProfileRoomId = null;
    activeThreadRooms.clear();
    if (globalSocket) {
      globalSocket.disconnect();
      globalSocket = null;
    }
    socketToken = null;
  },

  /**
   * Fetch an animal profile by ID. Returns null when the profile cannot be loaded.
   */
  getAnimalProfile: async (id: string) => {
    try {
      const response = await request(`${BASE_URL}/animal/${id}`);
      if (!response.ok) return null;
      const data = await response.json();
      return {
        ...data,
        avatar: normalizeMediaUrl(data.avatar) || data.avatar,
        coverImage: normalizeMediaUrl(data.coverImage) || data.coverImage,
        followers: Number(data.followers ?? data.followersCount ?? 0),
        handler: data.handler || data.handlerName || "",
        photos: Array.isArray(data.photos) ? data.photos.map((ph: string) => normalizeMediaUrl(ph) || ph) : [],
      };
    } catch (e) {
      console.warn("Backend profile fetch failed", e);
      return profileCache[id] || null;
    }
  },

  /**
   * Create a new animal profile. Returns null when the server does not save it.
   */
  createAnimal: async (data: any) => {
    try {
      const response = await request(`${BASE_URL}/animals/create`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(data),
      });
      if (!response.ok) return null;
      const result = await response.json();
      if (result?.id) profileCache[result.id] = result;
      return result;
    } catch (e) {
      console.warn("createAnimal failed", e);
      return null;
    }
  },

  /**
   * Update an animal profile or the signed-in user. Returns null when the server rejects the save.
   */
  updateProfile: async (id: string, data: any) => {
    try {
      const isUser = id.startsWith("u_") || id.startsWith("user-");
      const url = isUser ? `${BASE_URL}/auth/me` : `${BASE_URL}/animals/${id}`;
      const body = isUser ? { ...data } : data;
      const response = await request(url, {
        method: "PUT",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(body),
      });
      if (response.ok) {
        const updated = await response.json();
        profileCache[id] = { ...(profileCache[id] || {}), ...data, ...(updated.animal || updated.user || updated) };
        return { success: true, data: updated };
      }
      if (!isUser && response.status === 404) {
        const userRes = await request(`${BASE_URL}/auth/me`, {
          method: "PUT",
          headers: await getAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify(data),
        });
        if (userRes.ok) {
          const updated = await userRes.json().catch(() => ({}));
          return { success: true, data: updated };
        }
      }
      return null;
    } catch (e) {
      console.warn("Backend updateProfile failed", e);
      return null;
    }
  },

  getMe: async () => {
    try {
      const response = await request(`${BASE_URL}/auth/me`);
      if (!response.ok) return null;
      const data = await response.json();
      return data.user || data;
    } catch (e) {
      console.warn("Failed to load the signed-in profile", e);
      return null;
    }
  },

  updateMe: async (data: Record<string, unknown>) => {
    try {
      const response = await request(`${BASE_URL}/auth/me`, {
        method: "PUT",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(data),
      });
      if (!response.ok) return null;
      const body = await response.json().catch(() => ({}));
      return body.user || body;
    } catch (e) {
      console.warn("Failed to update the signed-in profile", e);
      return null;
    }
  },

  /**
   * Fetch handler profile data. Returns null when the account cannot be loaded.
   */
  getHandlerProfile: async (id: string) => {
    try {
      const response = await request(`${BASE_URL}/auth/me`, {
        headers: await getAuthHeaders(),
      });
      if (!response.ok) return null;
      const data = await response.json();
      const user = data.user || data;
      if (!user) return null;
      return {
        id: user.id || id,
        followers: Number(user.followers ?? user.followersCount ?? 0),
        following: Number(user.following ?? user.followingCount ?? 0),
        likes: String(user.likes ?? "0"),
        bio: user.bio || "",
        name: user.name || "",
        username: user.username
          ? (String(user.username).startsWith("@") ? user.username : `@${user.username}`)
          : "",
        ...(profileCache[id] || {}),
      };
    } catch (e) {
      console.warn("Backend handler fetch failed", e);
      return null;
    }
  },

  checkIsFollowing: async (animalId: string, userId: string) => {
    const actor = sessionActor(userId);
    if (!actor) return false;
    try {
      const response = await request(`${BASE_URL}/follow/check?animalId=${encodeURIComponent(animalId)}&userId=${encodeURIComponent(actor)}`);
      if (!response.ok) return false;
      const data = await response.json();
      return !!data.isFollowing;
    } catch {
      return false;
    }
  },

  toggleFollow: async (animalId: string, userId: string) => {
    const actor = sessionActor(userId);
    if (!actor) return null;
    try {
      const response = await request(`${BASE_URL}/follow`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ animalId, userId: actor }),
      });
      if (!response.ok) return null;
      return await response.json();
    } catch (e) {
      console.warn("Backend follow toggle failed", e);
      return null;
    }
  },

  /**
   * Real-time like post
   */
  likePost: async (postId: string, userId?: string) => {
    const actor = sessionActor(userId);
    try {
      const response = await request(`${BASE_URL}/posts/${postId}/like`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ userId: actor })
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
      const response = await request(`${BASE_URL}/posts/${postId}/share`, {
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
      const response = await request(`${BASE_URL}/posts/${postId}/comment`, {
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
      const response = await request(`${BASE_URL}/posts/${postId}/comments`);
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
    const actor = sessionActor(userId);
    if (!actor) return [];
    try {
      const response = await request(`${BASE_URL}/notifications?userId=${encodeURIComponent(actor)}`, {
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
    const actor = sessionActor(userId);
    if (!actor) return { success: false };
    try {
      const response = await request(`${BASE_URL}/notifications/read-all`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ userId: actor })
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
    const actor = sessionActor(userId);
    if (!actor) return [];
    try {
      const response = await request(`${BASE_URL}/messages/threads?userId=${encodeURIComponent(actor)}`, {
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
      const response = await request(`${BASE_URL}/feed?${q.toString()}`);
      if (!response.ok) return [];
      const data = await response.json();
      if (!Array.isArray(data)) return [];
      return data.map(mapServerPostToFeedPost);
    } catch (e) {
      console.warn("Backend feed fetch failed", e);
      return [];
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
      const res = await request(`${BASE_URL}/ads${q.toString() ? `?${q.toString()}` : ""}`);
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
      const res = await request(`${BASE_URL}/ads/pricing${qs}`, {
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
      const res = await request(`${BASE_URL}/payments/tokens${qs}`, {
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
    const res = await request(`${BASE_URL}/payments/tokens/initialize`, {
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

  /**
   * Load the product price from the API. Checkout must use this amount, not a total typed on the device.
   */
  quoteProductCharge: async (productId: string, quantity: number) => {
    let raw: any = null;
    try {
      const one = await request(`${BASE_URL}/marketplace/products/${encodeURIComponent(productId)}`);
      if (one.ok) raw = await one.json();
    } catch (error) {
      console.warn("Product price lookup failed", error);
    }
    if (!raw?.price && raw?.product) raw = raw.product;
    if (!raw?.price) {
      try {
        const list = await request(`${BASE_URL}/marketplace/products`);
        if (list.ok) {
          const data = await list.json();
          const rows = Array.isArray(data) ? data : data?.products;
          raw = Array.isArray(rows) ? rows.find((item: { id?: string }) => String(item.id) === String(productId)) : null;
        }
      } catch (error) {
        console.warn("Product list lookup failed", error);
      }
    }
    if (!raw) return null;
    const charge = chargeForQuantity(raw.price, raw.currency, quantity);
    if (!charge) return null;
    return {
      ...charge,
      sellerId: raw.sellerId || raw.seller_id || "",
    };
  },

  /**
   * Start Paystack for a product. The listed amount is sent with the product id
   * so the server can price the charge. The order is confirmed only after verify.
   */
  initializeProductPayment: async (payload: {
    email: string;
    amount: number;
    currency: string;
    productId: string;
    quantity: number;
    fulfillment: "delivery" | "pickup";
    callbackUrl?: string;
    metadata?: Record<string, string>;
  }) => {
    const res = await request(`${BASE_URL}/payments/initialize`, {
      method: "POST",
      headers: await getAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        email: payload.email,
        amount: payload.amount,
        currency: payload.currency,
        productId: payload.productId,
        quantity: payload.quantity,
        fulfillment: payload.fulfillment,
        ...(payload.callbackUrl ? { callback_url: payload.callbackUrl } : {}),
        metadata: payload.metadata,
      }),
    });
    const data = await res.json().catch(() => ({}));
    const authorizationUrl = data?.data?.authorization_url || data?.authorization_url || data?.authorizationUrl;
    const reference = data?.data?.reference || data?.reference;
    if (!res.ok || !authorizationUrl) {
      throw new Error(data?.error || data?.message || "Unable to start Paystack checkout");
    }
    return { authorizationUrl: String(authorizationUrl), reference: String(reference || "") };
  },

  verifyProductPayment: async (reference: string) => {
    const res = await request(`${BASE_URL}/payments/verify/${encodeURIComponent(reference)}`);
    const data = await res.json().catch(() => ({}));
    if (!paystackChargeIsConfirmed(data)) {
      throw new Error(data?.message || data?.error || "Payment is not confirmed yet");
    }
    const rawAmount = Number(data?.data?.amount);
    const currency = String(data?.data?.currency || "");
    return {
      reference: String(data?.data?.reference || reference),
      amount: Number.isFinite(rawAmount) ? rawAmount / 100 : null,
      currency,
    };
  },

  verifyTokenPurchase: async (reference: string) => {
    const res = await request(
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
    const actor = sessionActor(userId);
    try {
      if (!actor) return { campaigns: [], charges: [] };
      const res = await request(`${BASE_URL}/ads/mine?userId=${encodeURIComponent(actor)}`, {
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
    const res = await request(`${BASE_URL}/ads/promote`, {
      method: "POST",
      headers: await getAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ ...payload, userId: sessionActor(payload.userId) }),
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
    const actor = sessionActor(payload.userId);
    const res = await request(`${BASE_URL}/ads/${encodeURIComponent(adId)}`, {
      method: "PATCH",
      headers: await getAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ ...payload, userId: actor }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Failed to update promotion");
    return data;
  },

  deletePromotion: async (adId: string, userId: string) => {
    const actor = sessionActor(userId);
    if (!actor) throw new Error("Sign in required");
    const res = await request(
      `${BASE_URL}/ads/${encodeURIComponent(adId)}?userId=${encodeURIComponent(actor)}`,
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
    const actor = sessionActor(userId);
    try {
      if (!actor) return [];
      const res = await request(`${BASE_URL}/payments/cards?userId=${encodeURIComponent(actor)}`, {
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
    const res = await request(`${BASE_URL}/payments/cards/initialize`, {
      method: "POST",
      headers: await getAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        userId: sessionActor(payload.userId),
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
    const actor = sessionActor(userId);
    if (!actor) throw new Error("Sign in required");
    const res = await request(
      `${BASE_URL}/payments/cards/verify/${encodeURIComponent(reference)}?userId=${encodeURIComponent(actor)}&countryCode=${encodeURIComponent(countryCode)}`,
      { headers: await getAuthHeaders() }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.status) {
      throw new Error(data.error || "Card verification is not complete yet");
    }
    return data;
  },

  deleteSavedCard: async (cardId: string, userId: string) => {
    const actor = sessionActor(userId);
    if (!actor) return false;
    const res = await request(
      `${BASE_URL}/payments/cards/${encodeURIComponent(cardId)}?userId=${encodeURIComponent(actor)}`,
      { method: "DELETE", headers: await getAuthHeaders() }
    );
    return res.ok;
  },

  /**
   * Record ad impression / view / click (with optional viewerId for dedupe & owner exemption)
   */
  recordAdImpression: async (adId: string, viewerId?: string) => {
    try {
      await request(`${BASE_URL}/ads/${encodeURIComponent(adId)}/impression`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ viewerId: sessionActor(viewerId) }),
      });
    } catch (error) {
      console.warn("Ad impression was not recorded", error);
    }
  },

  recordAdView: async (adId: string, viewerId?: string) => {
    try {
      await request(`${BASE_URL}/ads/${encodeURIComponent(adId)}/view`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ viewerId: sessionActor(viewerId) }),
      });
    } catch (error) {
      console.warn("Ad impression was not recorded", error);
    }
  },

  /**
   * Record ad click
   */
  recordAdClick: async (adId: string, viewerId?: string) => {
    try {
      await request(`${BASE_URL}/ads/${encodeURIComponent(adId)}/click`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ viewerId: sessionActor(viewerId) }),
      });
    } catch (error) {
      console.warn("Ad impression was not recorded", error);
    }
  },

  /**
   * Fetch sounds catalog including artist promoted sounds
   */
  getSoundsCatalog: async () => {
    try {
      const res = await request(`${BASE_URL}/sounds`);
      if (res.ok) {
        return await res.json();
      }
    } catch (error) {
      console.warn("Ad impression was not recorded", error);
    }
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
      const response = await request(`${BASE_URL}/feed`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(postData)
      });
      if (!response.ok) throw new Error("Failed to create post");
      return await response.json();
    } catch (e: any) {
      console.error("Failed to create post on server", e);
      throw e;
    }
  },

  /**
   * Delete post on backend API
   */
  deletePost: async (postId: string) => {
    try {
      const response = await request(`${BASE_URL}/feed/${encodeURIComponent(postId)}`, {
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
      const response = await request(`${BASE_URL}/messages/${encodeURIComponent(threadId)}`, {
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
      const response = await request(`${BASE_URL}/messages/send`, {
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
      const response = await request(`${BASE_URL}/marketplace/products`);
      if (!response.ok) throw new Error("Failed to fetch products");
      const data = await response.json();
      if (Array.isArray(data) && data.length > 0) {
        return data.map((p: any) => ({
          id: p.id,
          name: p.title || p.name || "Pet Product",
          title: p.title || p.name || "Pet Product",
          price: typeof p.price === "number" ? `${p.currency || "$"}${p.price.toFixed(2)}` : (p.price || ""),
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
      const response = await request(`${BASE_URL}/marketplace/services`);
      if (!response.ok) throw new Error("Failed to fetch services");
      const data = await response.json();
      if (Array.isArray(data) && data.length > 0) {
        return data.map((s: any) => ({
          id: s.id,
          name: s.title || s.name || "Pet Service",
          title: s.title || s.name || "Pet Service",
          price: s.price || "",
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
      const response = await request(`${BASE_URL}/events`);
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
      const response = await request(`${BASE_URL}/events/${eventId}/rsvp`, {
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
      const response = await request(`${BASE_URL}/events`, {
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
      const response = await request(`${BASE_URL}/marketplace/products`, {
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
      const response = await request(`${BASE_URL}/marketplace/services`, {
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
      const response = await request(`${BASE_URL}/notifications/register-token`, {
        method: "POST",
        headers: await getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ userId: sessionActor(userId), pushToken }),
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
    const response = await request(`${BASE_URL}/auth/forgot-password`, {
      auth: false,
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
    const response = await request(`${BASE_URL}/auth/verify-otp`, {
      auth: false,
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
    const response = await request(`${BASE_URL}/auth/reset-password`, {
      auth: false,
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
    const response = await request(`${BASE_URL}/auth/register`, {
      auth: false,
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
  deleteAccount: async () => {
    const response = await request(`${BASE_URL}/auth/me`, { method: "DELETE" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Could not delete this account.");
    return data;
  },

  reportContent: async (payload: {
    targetType: "post" | "comment" | "user" | "profile" | "product";
    targetId: string;
    targetTitle?: string;
    reason: string;
  }) => {
    const response = await request(`${BASE_URL}/feed/report`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Could not send this report.");
    return data;
  },

  verifyRegistrationOtp: async (email: string, otp: string) => {
    const response = await request(`${BASE_URL}/auth/verify-registration`, {
      auth: false,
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
    const response = await request(`${BASE_URL}/auth/resend-registration-otp`, {
      auth: false,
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
      const response = await request(`${BASE_URL}/search?${params.toString()}`, { signal });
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
              price: typeof p.price === "number" ? `${p.currency || "$"}${p.price.toFixed(2)}` : (p.price || ""),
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
              price: s.price || "",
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
