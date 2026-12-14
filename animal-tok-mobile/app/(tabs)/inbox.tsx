import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  SafeAreaView,
  ActivityIndicator,
  TextInput,
  Image,
  Platform,
  StatusBar,
} from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MessageSquare, ArrowLeft, Search, Sparkles, ChevronRight } from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/services/api";
import { formatRelativeTime } from "@/utils/timeAgo";
import { localThreadsStorageKey } from "@/utils/conversationHelper";

interface ThreadItem {
  threadId: string;
  lastMessage: {
    id: string;
    text: string;
    timestamp: string;
    senderId: string;
  };
  participant: {
    id: string;
    name: string;
    avatar: string;
    role?: string;
  };
  unreadCount: number;
}

function getCleanParticipantName(item: ThreadItem): string {
  if (item.participant.name && item.participant.name !== "Chat Partner") {
    return item.participant.name;
  }
  const tid = item.threadId;
  if (tid.startsWith("trade_")) {
    const clean = tid.replace(/^trade_/, "").replace(/_/g, " ");
    return clean.replace(/\b\w/g, (c) => c.toUpperCase());
  }
  if (tid.startsWith("booking_")) {
    const clean = tid.replace(/^booking_/, "").replace(/_/g, " ");
    return clean.replace(/\b\w/g, (c) => c.toUpperCase());
  }
  if (tid.startsWith("event_")) {
    return "Event Host";
  }
  if (tid.startsWith("t_service_")) {
    return "Pet Care Specialist";
  }
  if (tid.startsWith("t_animal_") || tid.startsWith("animal_")) {
    return "Pet Handler";
  }
  return "Pet Handler";
}

function getCleanAvatar(item: ThreadItem): string {
  if (
    item.participant.avatar &&
    item.participant.avatar !== "🐾" &&
    item.participant.avatar !== "👤"
  ) {
    return item.participant.avatar;
  }
  const tid = item.threadId;
  if (tid.startsWith("trade_")) {
    return "https://images.unsplash.com/photo-1583337130417-3346a1be7dee?w=400&fit=crop";
  }
  if (tid.startsWith("booking_")) {
    return "https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?w=400&fit=crop";
  }
  if (tid.startsWith("event_")) {
    return "https://images.unsplash.com/photo-1548767797-d8c844163c4c?w=400&fit=crop";
  }
  return "https://images.unsplash.com/photo-1543466835-00a7907e9de1?w=200&fit=crop";
}

export default function InboxScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const topSafeInset = Math.max(insets.top, Platform.OS === "android" ? ((StatusBar.currentHeight || 28) + 16) : 24);
  const { user } = useAuth();
  const currentUserId = user?.id;

  const [threads, setThreads] = useState<ThreadItem[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isConnected, setIsConnected] = useState(false);

  const fetchThreads = useCallback(async () => {
    if (!currentUserId) {
      setThreads([]);
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const [serverData, localRaw] = await Promise.all([
        api.getInboxThreads(currentUserId),
        AsyncStorage.getItem(localThreadsStorageKey(currentUserId)).catch(() => null),
      ]);
      const serverThreads = Array.isArray(serverData) ? serverData : [];
      const localParsed = localRaw ? JSON.parse(localRaw) : [];
      const localThreads: ThreadItem[] = Array.isArray(localParsed) ? localParsed : [];

      const merged: ThreadItem[] = [...serverThreads];
      const seen = new Set(serverThreads.map((t: ThreadItem) => t.threadId));
      for (const lt of localThreads) {
        if (lt?.threadId && !seen.has(lt.threadId)) {
          seen.add(lt.threadId);
          merged.push(lt);
        }
      }
      setThreads(merged);
    } catch (e) {
      console.warn("Failed to load threads:", e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [currentUserId]);

  useFocusEffect(
    useCallback(() => {
      if (currentUserId) {
        fetchThreads();
      } else {
        setThreads([]);
        setLoading(false);
      }
    }, [fetchThreads, currentUserId])
  );

  useEffect(() => {
    if (!currentUserId) {
      setThreads([]);
      setLoading(false);
      return;
    }

    fetchThreads();

    const socket = api.connectSocket(currentUserId);
    if (socket) {
      setIsConnected(socket.connected);

      const handleConnect = () => {
        setIsConnected(true);
        void fetchThreads();
      };
      const handleDisconnect = () => setIsConnected(false);

      // Update visible thread order & preview immediately in memory, then sync with backend
      const handleIncoming = (payload: any) => {
        const msg = payload?.message || payload;
        if (msg?.threadId) {
          setThreads((prev) => {
            const idx = prev.findIndex((t) => t.threadId === msg.threadId);
            const fallbackName =
              payload?.senderName || msg.senderName || msg.recipientName || "Pet Handler";
            const fallbackAvatar = msg.senderAvatar || msg.recipientAvatar || "🐾";
            const updatedItem: ThreadItem =
              idx >= 0
                ? {
                    ...prev[idx],
                    lastMessage: {
                      id: String(msg.id || `m_${Date.now()}`),
                      text: String(msg.text || ""),
                      timestamp: msg.timestamp || "Just now",
                      senderId: String(msg.senderId || ""),
                    },
                    unreadCount:
                      msg.senderId !== currentUserId
                        ? (prev[idx].unreadCount || 0) + 1
                        : prev[idx].unreadCount || 0,
                  }
                : {
                    threadId: String(msg.threadId),
                    lastMessage: {
                      id: String(msg.id || `m_${Date.now()}`),
                      text: String(msg.text || ""),
                      timestamp: msg.timestamp || "Just now",
                      senderId: String(msg.senderId || ""),
                    },
                    participant: {
                      id: String(msg.senderId !== currentUserId ? msg.senderId : msg.recipientId || ""),
                      name: String(fallbackName),
                      avatar: String(fallbackAvatar),
                    },
                    unreadCount: msg.senderId !== currentUserId ? 1 : 0,
                  };
            return [updatedItem, ...prev.filter((t) => t.threadId !== msg.threadId)];
          });
        }
        void fetchThreads();
      };

      socket.on("connect", handleConnect);
      socket.on("disconnect", handleDisconnect);
      socket.on("new_message_alert", handleIncoming);
      socket.on("new_message", handleIncoming);

      return () => {
        socket.off("connect", handleConnect);
        socket.off("disconnect", handleDisconnect);
        socket.off("new_message_alert", handleIncoming);
        socket.off("new_message", handleIncoming);
      };
    }
  }, [currentUserId, fetchThreads]);

  const onRefresh = () => {
    if (!currentUserId) return;
    setRefreshing(true);
    fetchThreads();
  };

  const filteredThreads = threads.filter((t) =>
    t.participant.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    t.lastMessage.text.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const openChat = (item: ThreadItem) => {
    const cleanName = getCleanParticipantName(item);
    const cleanAvatar = getCleanAvatar(item);
    router.push({
      pathname: "/(tabs)/message/[id]",
      params: {
        id: item.threadId,
        recipientId: item.participant.id,
        name: cleanName,
        avatar: cleanAvatar,
      },
    });
  };

  if (!user) {
    return (
      <View style={[styles.safeArea, { paddingTop: topSafeInset + 16 }]}>
        <View style={styles.guestContainer}>
          <View style={styles.guestIconCircle}>
            <MessageSquare size={38} color="#06b6d4" />
          </View>
          <Text style={styles.guestTitle}>Direct Messages</Text>
          <Text style={styles.guestSubtitle}>
            Create an account or sign in to chat directly with pet handlers, ask questions about pets, and book care services.
          </Text>
          <TouchableOpacity
            style={styles.guestPrimaryBtn}
            onPress={() => router.push({ pathname: "/auth", params: { mode: "signup" } })}
            activeOpacity={0.85}
          >
            <Text style={styles.guestPrimaryBtnText}>Create Account</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.guestSecondaryBtn}
            onPress={() => router.push({ pathname: "/auth", params: { mode: "login" } })}
            activeOpacity={0.85}
          >
            <Text style={styles.guestSecondaryBtnText}>Sign In</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.safeArea}>
      {/* Top Header */}
      <View style={[styles.header, { paddingTop: topSafeInset + 14 }]}>
        <Text style={styles.headerTitle}>Direct Messages</Text>
      </View>

      {/* Search Bar */}
      <View style={styles.searchContainer}>
        <Search size={18} color="#64748b" style={styles.searchIcon} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search conversations..."
          placeholderTextColor="#64748b"
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
      </View>

      {/* Conversations List */}
      {loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#06b6d4" />
          <Text style={styles.loadingText}>Loading messages...</Text>
        </View>
      ) : filteredThreads.length === 0 ? (
        <View style={styles.centerContainer}>
          <View style={styles.emptyIconContainer}>
            <MessageSquare size={36} color="#06b6d4" />
          </View>
          <Text style={styles.emptyTitle}>No messages yet</Text>
          <Text style={styles.emptySubtitle}>
            Browse animal profiles and click "Message Handler" to start a direct 1-on-1 conversation.
          </Text>
          <TouchableOpacity
            style={styles.exploreButton}
            onPress={() => router.push("/(tabs)/explore" as any)}
          >
            <Sparkles size={16} color="#ffffff" />
            <Text style={styles.exploreButtonText}>Explore Pets</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={filteredThreads}
          keyExtractor={(item) => item.threadId}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor="#06b6d4"
            />
          }
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => {
            const isMe = item.lastMessage.senderId === currentUserId;
            const cleanName = getCleanParticipantName(item);
            const cleanAvatar = getCleanAvatar(item);
            return (
              <TouchableOpacity
                style={styles.threadItem}
                activeOpacity={0.7}
                onPress={() => openChat(item)}
              >
                {/* Avatar */}
                <View style={styles.avatarContainer}>
                  {cleanAvatar.startsWith("http") || cleanAvatar.startsWith("data:") || cleanAvatar.startsWith("/") ? (
                    <Image
                      source={{ uri: cleanAvatar }}
                      style={styles.avatarImage}
                      resizeMode="cover"
                    />
                  ) : (
                    <Text style={styles.avatarText}>{cleanAvatar}</Text>
                  )}
                </View>

                {/* Details */}
                <View style={styles.threadInfo}>
                  <View style={styles.topRow}>
                    <Text style={styles.participantName} numberOfLines={1}>
                      {cleanName}
                    </Text>
                    <Text style={styles.timestamp}>
                      {formatRelativeTime(item.lastMessage.timestamp)}
                    </Text>
                  </View>
                  <View style={styles.bottomRow}>
                    <Text style={styles.previewText} numberOfLines={1}>
                      {isMe ? "You: " : ""}{item.lastMessage.text}
                    </Text>
                    <ChevronRight size={16} color="#475569" />
                  </View>
                </View>
              </TouchableOpacity>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#0d1117",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: Platform.OS === "android" ? ((StatusBar.currentHeight || 44) + 14) : 14,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#1e293b",
    backgroundColor: "#0d1117",
    zIndex: 50,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#161b22",
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontSize: 17.5,
    fontWeight: "700",
    color: "#ffffff",
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 2,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  statusText: {
    fontSize: 11,
    color: "#94a3b8",
  },
  searchContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#161b22",
    marginHorizontal: 16,
    marginVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#1e293b",
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    height: 40,
    color: "#ffffff",
    fontSize: 14,
    borderWidth: 0,
    backgroundColor: "transparent",
    ...(Platform.OS === "web"
      ? ({ outlineStyle: "none", outlineWidth: 0, outlineColor: "transparent", boxShadow: "none" } as any)
      : {}),
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 40,
  },
  threadItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#161b22",
    gap: 12,
  },
  avatarContainer: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: "#1e293b",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: "#06b6d4",
    overflow: "hidden",
  },
  avatarImage: {
    width: "100%",
    height: "100%",
  },
  avatarText: {
    fontSize: 22,
  },
  threadInfo: {
    flex: 1,
  },
  topRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  participantName: {
    fontSize: 15,
    fontWeight: "600",
    color: "#ffffff",
    flex: 1,
    marginRight: 8,
  },
  timestamp: {
    fontSize: 11,
    color: "#64748b",
  },
  bottomRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  previewText: {
    fontSize: 13,
    color: "#94a3b8",
    flex: 1,
    marginRight: 8,
  },
  centerContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  loadingText: {
    color: "#94a3b8",
    fontSize: 14,
    marginTop: 12,
  },
  emptyIconContainer: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: "rgba(6, 182, 212, 0.12)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: "#ffffff",
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 13,
    color: "#94a3b8",
    textAlign: "center",
    lineHeight: 20,
    marginBottom: 20,
  },
  exploreButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#06b6d4",
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 20,
  },
  exploreButtonText: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "600",
  },
  guestContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  guestIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: "rgba(6, 182, 212, 0.14)",
    borderWidth: 1.5,
    borderColor: "rgba(6, 182, 212, 0.3)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
  },
  guestTitle: {
    color: "#ffffff",
    fontSize: 22,
    fontWeight: "800",
    marginBottom: 10,
    textAlign: "center",
  },
  guestSubtitle: {
    color: "#94a3b8",
    fontSize: 14,
    lineHeight: 22,
    textAlign: "center",
    marginBottom: 28,
  },
  guestPrimaryBtn: {
    width: "100%",
    backgroundColor: "#06b6d4",
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: "center",
    marginBottom: 12,
  },
  guestPrimaryBtnText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "700",
  },
  guestSecondaryBtn: {
    width: "100%",
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    borderWidth: 1,
    borderColor: "#30363d",
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: "center",
  },
  guestSecondaryBtnText: {
    color: "#e2e8f0",
    fontSize: 15,
    fontWeight: "600",
  },
});

