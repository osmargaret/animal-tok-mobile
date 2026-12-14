import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  Image,
  ActivityIndicator,
  Alert,
  SafeAreaView,
} from "react-native";
import {
  X,
  TrendingUp,
  Coins,
  Pause,
  Play,
  Trash2,
  Eye,
  MousePointerClick,
  BarChart2,
  Copy,
  MapPin,
} from "lucide-react-native";
import { api } from "@/services/api";
import { detectDefaultCountryCode, formatLocationSummary } from "@/utils/adBilling";
import MediaThumbnail from "@/components/MediaThumbnail";
import { isVideoMediaUrl } from "@/utils/mediaThumbnail";

interface PromotionsManagerModalProps {
  visible: boolean;
  userId?: string;
  onClose: () => void;
  onDuplicateCampaign?: (campaign: any) => void;
}

export default function PromotionsManagerModal({
  visible,
  userId,
  onClose,
  onDuplicateCampaign,
}: PromotionsManagerModalProps) {
  const [loading, setLoading] = useState(false);
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [tokenBalance, setTokenBalance] = useState<number>(0);
  const [countryCode, setCountryCode] = useState<string>(detectDefaultCountryCode());

  const loadData = async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const detected = detectDefaultCountryCode();
      const [promoRes, walletRes] = await Promise.all([
        api.getMyPromotions(userId),
        api.getTokenWallet(detected),
      ]);
      setCampaigns(promoRes.campaigns || []);
      if (typeof walletRes?.tokenBalance === "number") {
        setTokenBalance(walletRes.tokenBalance);
      }
      if (walletRes?.countryCode) {
        setCountryCode(String(walletRes.countryCode).toUpperCase());
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (visible && userId) {
      void loadData();
    }
  }, [visible, userId]);

  const handleTogglePause = async (ad: any) => {
    if (!userId) return;
    const nextStatus = ad.status === "active" ? "paused" : "active";
    try {
      await api.updatePromotion(ad.id, { userId, status: nextStatus });
      void loadData();
    } catch (e: any) {
      Alert.alert("Update Failed", e.message || "Could not update promotion.");
    }
  };

  const handleDeleteCampaign = (ad: any) => {
    if (!userId) return;
    Alert.alert(
      "End & Remove Boost",
      `Remove "${ad.title}" from your active campaigns?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: async () => {
            try {
              await api.deletePromotion(ad.id, userId);
              void loadData();
            } catch (e: any) {
              Alert.alert("Delete Failed", e.message || "Could not remove promotion.");
            }
          },
        },
      ]
    );
  };

  return (
    <Modal visible={visible} animationType="slide" transparent={false} onRequestClose={onClose}>
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <View style={styles.headerTitleRow}>
            <BarChart2 size={18} color="#2dd4bf" />
            <Text style={styles.headerTitle}>My Boosts & Tokens</Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <X size={18} color="#ffffff" />
          </TouchableOpacity>
        </View>

        {loading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color="#06b6d4" />
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
            {/* Token Wallet Card */}
            <View style={styles.cardRow}>
              <Coins size={18} color="#2dd4bf" />
              <View style={{ flex: 1 }}>
                <Text style={styles.cardLabel}>
                  Boost Token Balance: {tokenBalance.toLocaleString()} Tokens
                </Text>
                <Text style={styles.cardSub}>
                  Billed automatically in your region currency. Tap New State on any boost to run it in another state.
                </Text>
              </View>
            </View>

            {/* Campaigns */}
            <Text style={[styles.sectionTitle, { marginTop: 14 }]}>
              Active & Past Boosts ({campaigns.length})
            </Text>
            {campaigns.length === 0 ? (
              <View style={styles.emptyCardBox}>
                <TrendingUp size={26} color="#06b6d4" style={{ marginBottom: 6 }} />
                <Text style={styles.emptyText}>
                  No active promotions yet. Boost your posts, profile, products, services, or events to grow on Animandler!
                </Text>
              </View>
            ) : (
              campaigns.map((ad) => {
                const isPaused = ad.status === "paused";
                const isCompleted = ad.status === "completed";
                const locText = formatLocationSummary(ad.locationPreference, ad.countryCode || countryCode);
                const reachCap = Number(ad.targetReach || 0);
                const tokensUsed = Number(ad.tokensSpent || 0);

                return (
                  <View key={ad.id} style={styles.campaignCard}>
                    <View style={styles.campaignTop}>
                      <MediaThumbnail
                        videoUrl={isVideoMediaUrl(ad.mediaUrl) ? ad.mediaUrl : undefined}
                        imageUrl={!isVideoMediaUrl(ad.mediaUrl) ? ad.mediaUrl : undefined}
                        posterUrl={ad.mediaUrl}
                        fallbackUri={
                          typeof ad.advertiserAvatar === "string" && ad.advertiserAvatar.startsWith("http")
                            ? ad.advertiserAvatar
                            : undefined
                        }
                        style={styles.campaignThumb}
                      />
                      <View style={{ flex: 1 }}>
                        <View style={styles.badgeRow}>
                          <Text style={styles.targetBadge}>{String(ad.targetType).toUpperCase()}</Text>
                          <View
                            style={[
                              styles.statusPill,
                              isCompleted
                                ? styles.statusDone
                                : isPaused
                                ? styles.statusPaused
                                : styles.statusLive,
                            ]}
                          >
                            <Text style={styles.statusText}>
                              {String(ad.status || "active").toUpperCase()}
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.campaignTitle} numberOfLines={1}>
                          {ad.title}
                        </Text>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 }}>
                          <MapPin size={10} color="#2dd4bf" />
                          <Text style={[styles.rateMeta, { marginTop: 0 }]} numberOfLines={1}>
                            {locText} • {(ad.placements || ["feed", "explore"]).join(" & ")}
                          </Text>
                        </View>
                      </View>
                    </View>

                    {/* Live Metrics */}
                    <View style={styles.metricsRow}>
                      <View style={styles.metricCell}>
                        <Eye size={13} color="#06b6d4" />
                        <Text style={styles.metricVal}>{ad.impressions || 0}</Text>
                        <Text style={styles.metricLbl}>
                          {reachCap > 0 ? `/ ${reachCap.toLocaleString()} Reach` : "Reach"}
                        </Text>
                      </View>
                      <View style={styles.metricCell}>
                        <Play size={13} color="#2dd4bf" />
                        <Text style={styles.metricVal}>{ad.views || 0}</Text>
                        <Text style={styles.metricLbl}>Views</Text>
                      </View>
                      <View style={styles.metricCell}>
                        <MousePointerClick size={13} color="#f59e0b" />
                        <Text style={styles.metricVal}>{ad.clicks || 0}</Text>
                        <Text style={styles.metricLbl}>Actions</Text>
                      </View>
                    </View>

                    {/* Goal & Tokens summary (no rates shown) */}
                    <View style={styles.billingBox}>
                      <Text style={styles.billingLine}>
                        Action: <Text style={styles.billingVal}>{ad.ctaText || "Learn More"}</Text>
                      </Text>
                      {tokensUsed > 0 && (
                        <Text style={styles.billingLine}>
                          Tokens: <Text style={styles.billingVal}>{tokensUsed.toLocaleString()}</Text>
                        </Text>
                      )}
                    </View>

                    {/* Controls */}
                    <View style={styles.actionsRow}>
                      {onDuplicateCampaign && (
                        <TouchableOpacity
                          style={[
                            styles.actionBtn,
                            { borderWidth: 1, borderColor: "rgba(45, 212, 191, 0.35)" },
                          ]}
                          onPress={() => onDuplicateCampaign(ad)}
                        >
                          <Copy size={13} color="#2dd4bf" />
                          <Text style={[styles.actionBtnText, { color: "#2dd4bf" }]}>
                            New State
                          </Text>
                        </TouchableOpacity>
                      )}
                      {!isCompleted && (
                        <TouchableOpacity
                          style={styles.actionBtn}
                          onPress={() => handleTogglePause(ad)}
                        >
                          {isPaused ? (
                            <>
                              <Play size={13} color="#10b981" />
                              <Text style={[styles.actionBtnText, { color: "#10b981" }]}>Resume</Text>
                            </>
                          ) : (
                            <>
                              <Pause size={13} color="#f59e0b" />
                              <Text style={[styles.actionBtnText, { color: "#f59e0b" }]}>Pause</Text>
                            </>
                          )}
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        style={styles.actionBtn}
                        onPress={() => handleDeleteCampaign(ad)}
                      >
                        <Trash2 size={13} color="#94a3b8" />
                        <Text style={styles.actionBtnText}>Delete</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}
          </ScrollView>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#0d1117" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#1e293b",
  },
  headerTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  headerTitle: { color: "#ffffff", fontSize: 17, fontWeight: "800" },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#161b22",
    alignItems: "center",
    justifyContent: "center",
  },
  centerBox: { flex: 1, alignItems: "center", justifyContent: "center" },
  scrollContent: { padding: 16, paddingBottom: 40 },
  sectionTitle: { color: "#ffffff", fontSize: 14, fontWeight: "800", marginBottom: 10 },
  emptyCardBox: {
    backgroundColor: "#161b22",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#1e293b",
    padding: 16,
    alignItems: "center",
  },
  emptyText: { color: "#94a3b8", fontSize: 12, textAlign: "center", lineHeight: 17 },
  cardRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#161b22",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(45, 212, 191, 0.3)",
    padding: 12,
    marginBottom: 8,
  },
  cardLabel: { color: "#ffffff", fontSize: 13.5, fontWeight: "800" },
  cardSub: { color: "#94a3b8", fontSize: 11, marginTop: 2 },
  campaignCard: {
    backgroundColor: "#161b22",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#1e293b",
    padding: 12,
    marginBottom: 12,
  },
  campaignTop: { flexDirection: "row", gap: 10, marginBottom: 10 },
  campaignThumb: { width: 54, height: 54, borderRadius: 10, backgroundColor: "#0d1117" },
  badgeRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 3 },
  targetBadge: { color: "#06b6d4", fontSize: 10, fontWeight: "800" },
  statusPill: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  statusLive: { backgroundColor: "rgba(16, 185, 129, 0.18)" },
  statusPaused: { backgroundColor: "rgba(245, 158, 11, 0.18)" },
  statusDone: { backgroundColor: "rgba(100, 116, 139, 0.25)" },
  statusText: { color: "#ffffff", fontSize: 9.5, fontWeight: "800" },
  campaignTitle: { color: "#ffffff", fontSize: 13.5, fontWeight: "700" },
  rateMeta: { color: "#94a3b8", fontSize: 11, flex: 1 },
  metricsRow: {
    flexDirection: "row",
    backgroundColor: "#0d1117",
    borderRadius: 10,
    paddingVertical: 8,
    marginBottom: 8,
  },
  metricCell: { flex: 1, alignItems: "center", gap: 2 },
  metricVal: { color: "#ffffff", fontSize: 13, fontWeight: "800" },
  metricLbl: { color: "#64748b", fontSize: 10 },
  billingBox: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  billingLine: { color: "#94a3b8", fontSize: 11 },
  billingVal: { color: "#2dd4bf", fontWeight: "700" },
  actionsRow: {
    flexDirection: "row",
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: "#1e293b",
    paddingTop: 8,
  },
  actionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    backgroundColor: "#0d1117",
    paddingVertical: 7,
    borderRadius: 8,
  },
  actionBtnText: { color: "#94a3b8", fontSize: 11.5, fontWeight: "700" },
});
