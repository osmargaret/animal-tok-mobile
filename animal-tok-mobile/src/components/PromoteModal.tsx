import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Image,
  ActivityIndicator,
  Alert,
  Linking,
  AppState,
  SafeAreaView,
} from "react-native";
import * as ExpoLinking from "expo-linking";
import {
  X,
  TrendingUp,
  CreditCard,
  CheckCircle2,
  MousePointerClick,
  Eye,
  Play,
  Globe,
  Plus,
  Sparkles,
  ShieldCheck,
  RefreshCw,
} from "lucide-react-native";
import { api } from "@/services/api";
import {
  AD_PRICING_CONFIG,
  AdBillingModel,
  AdPlacement,
  PromoteTargetItem,
  SavedCardSummary,
  currencyForCountry,
  detectDefaultCountryCode,
  formatAdMoney,
} from "@/utils/adBilling";

interface PromoteModalProps {
  visible: boolean;
  item: PromoteTargetItem | null;
  user: any;
  onClose: () => void;
  onLaunched?: (campaign: any) => void;
}

function mergeAdPricingMap(remote: any): typeof AD_PRICING_CONFIG {
  if (!remote || typeof remote !== "object") return AD_PRICING_CONFIG;
  const next: any = {
    NGN: { ...AD_PRICING_CONFIG.NGN, models: { ...AD_PRICING_CONFIG.NGN.models } },
    USD: { ...AD_PRICING_CONFIG.USD, models: { ...AD_PRICING_CONFIG.USD.models } },
  };

  for (const curr of ["NGN", "USD"] as const) {
    const src = remote?.all?.[curr] || (remote?.currency === curr ? remote : null);
    if (!src || typeof src !== "object") continue;
    const def = AD_PRICING_CONFIG[curr];
    const budgets = Array.isArray(src.budgets)
      ? src.budgets.map(Number).filter((n: number) => Number.isFinite(n) && n > 0)
      : [];
    const mergedModels: any = { ...def.models };

    for (const modelKey of ["click", "view", "impression"] as const) {
      const mSrc = src.models?.[modelKey];
      const mDef = def.models[modelKey];
      if (!mSrc || typeof mSrc !== "object") continue;
      const rates = Array.isArray(mSrc.rates)
        ? mSrc.rates.map(Number).filter((n: number) => Number.isFinite(n) && n > 0)
        : [];
      mergedModels[modelKey] = {
        ...mDef,
        ...mSrc,
        rates: rates.length > 0 ? rates : mDef.rates,
        defaultRate: Number(mSrc.defaultRate) > 0 ? Number(mSrc.defaultRate) : mDef.defaultRate,
        shortUnit: mSrc.shortUnit || mDef.shortUnit,
      };
    }

    next[curr] = {
      ...def,
      verifyAmount: Number(src.verifyAmount) > 0 ? Number(src.verifyAmount) : def.verifyAmount,
      threshold: Number(src.threshold) > 0 ? Number(src.threshold) : def.threshold,
      budgets: budgets.length > 0 ? budgets : def.budgets,
      models: mergedModels,
    };
  }

  return next;
}

export default function PromoteModal({
  visible,
  item,
  user,
  onClose,
  onLaunched,
}: PromoteModalProps) {
  if (!item) return null;

  const isVideoPost = item.targetType === "post" && (item.adType === "video" || Boolean(item.videoUrl));

  const [pricingMap, setPricingMap] = useState(AD_PRICING_CONFIG);
  const [countryCode, setCountryCode] = useState<"NG" | "US">(detectDefaultCountryCode());
  const currency = currencyForCountry(countryCode);
  const pricing = pricingMap[currency];

  const [billingModel, setBillingModel] = useState<AdBillingModel>(isVideoPost ? "view" : "click");
  const [unitRate, setUnitRate] = useState<number>(pricing.models[isVideoPost ? "view" : "click"].defaultRate);
  const [budgetCap, setBudgetCap] = useState<number>(pricing.budgets[1] ?? pricing.budgets[0]);
  const [placements, setPlacements] = useState<AdPlacement[]>(["feed", "explore"]);
  const hasUserEditedRef = useRef(false);

  // Saved Card State
  const [cards, setCards] = useState<SavedCardSummary[]>([]);
  const [selectedCardId, setSelectedCardId] = useState<string>("");
  const [loadingCards, setLoadingCards] = useState(false);
  const [showAddCardForm, setShowAddCardForm] = useState(false);
  const [cardEmail, setCardEmail] = useState(user?.email || "");
  const [pendingCardRef, setPendingCardRef] = useState("");
  const [cardBusy, setCardBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const pendingRefForAppState = useRef("");

  const fetchCards = async () => {
    if (!user?.id) return;
    setLoadingCards(true);
    try {
      const list = await api.getSavedCards(user.id);
      setCards(list);
      if (list.length > 0) {
        const def = list.find((c: SavedCardSummary) => c.isDefault) || list[0];
        setSelectedCardId(def.id);
        setShowAddCardForm(false);
      } else {
        setSelectedCardId("");
        setShowAddCardForm(true);
      }
    } finally {
      setLoadingCards(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (visible && item) {
      hasUserEditedRef.current = false;
      const defaultModel: AdBillingModel = isVideoPost ? "view" : "click";
      setBillingModel(defaultModel);
      const curr = currencyForCountry(countryCode);
      const currentCfg = pricingMap[curr];
      setUnitRate(currentCfg.models[defaultModel].defaultRate);
      setBudgetCap(currentCfg.budgets[1] ?? currentCfg.budgets[0]);
      setPlacements(["feed", "explore"]);
      setCardEmail(user?.email || "");
      setPendingCardRef("");
      pendingRefForAppState.current = "";
      fetchCards();

      api.getAdPricing(countryCode).then((remote) => {
        if (cancelled || !remote) return;
        const updatedMap = mergeAdPricingMap(remote);
        setPricingMap(updatedMap);
        if (!hasUserEditedRef.current) {
          const updatedCfg = updatedMap[curr];
          setUnitRate(updatedCfg.models[defaultModel].defaultRate);
          setBudgetCap(updatedCfg.budgets[1] ?? updatedCfg.budgets[0]);
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [visible, item?.targetId]);

  // Reset selected rate & budget cleanly whenever country/currency switches
  const handleSwitchCountry = (nextCountry: "NG" | "US") => {
    hasUserEditedRef.current = true;
    setCountryCode(nextCountry);
    const nextCurr = currencyForCountry(nextCountry);
    const cfg = pricingMap[nextCurr];
    setUnitRate(cfg.models[billingModel].defaultRate);
    setBudgetCap(cfg.budgets[1] ?? cfg.budgets[0]);
  };

  const handleSelectModel = (model: AdBillingModel) => {
    hasUserEditedRef.current = true;
    setBillingModel(model);
    setUnitRate(pricing.models[model].defaultRate);
  };

  const togglePlacement = (p: AdPlacement) => {
    setPlacements((prev) => {
      if (prev.includes(p)) {
        return prev.length === 1 ? prev : prev.filter((x) => x !== p);
      }
      return [...prev, p];
    });
  };

  // Auto-verify card when user returns via deep-link callback or AppState foregrounding
  useEffect(() => {
    const appStateSub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active" && pendingRefForAppState.current && user?.id) {
        verifyCardReference(pendingRefForAppState.current, true);
      }
    });
    const urlSub = ExpoLinking.addEventListener("url", (event) => {
      if (!user?.id) return;
      const parsed = ExpoLinking.parse(event.url);
      const refParam = parsed?.queryParams?.reference || parsed?.queryParams?.trxref;
      const targetRef = typeof refParam === "string" && refParam ? refParam : pendingRefForAppState.current;
      if (targetRef) {
        verifyCardReference(targetRef, false);
      }
    });
    return () => {
      appStateSub.remove();
      urlSub.remove();
    };
  }, [user?.id, countryCode]);

  const handleStartAddCard = async () => {
    if (!user?.id) {
      Alert.alert("Sign In Required", "Please sign in to add a card and promote.");
      return;
    }
    const cleanEmail = cardEmail.trim() || user?.email;
    if (!cleanEmail || !cleanEmail.includes("@")) {
      Alert.alert("Valid Email Required", "Enter a valid billing email for your card receipt.");
      return;
    }

    setCardBusy(true);
    try {
      const init = await api.initSaveCard({
        userId: user.id,
        email: cleanEmail,
        countryCode,
        callbackUrl: ExpoLinking.createURL("promote-callback"),
      });
      setPendingCardRef(init.reference);
      pendingRefForAppState.current = init.reference;
      await Linking.openURL(init.authorizationUrl);
    } catch (e: any) {
      Alert.alert("Card Setup Error", e.message || "Could not open Paystack card form.");
    } finally {
      setCardBusy(false);
    }
  };

  const verifyCardReference = async (refToCheck = pendingCardRef, silent = false) => {
    if (!refToCheck || !user?.id) return;
    setCardBusy(true);
    try {
      const res = await api.verifySavedCard(refToCheck, user.id, countryCode);
      if (res?.card) {
        pendingRefForAppState.current = "";
        setPendingCardRef("");
        setShowAddCardForm(false);
        await fetchCards();
        setSelectedCardId(res.card.id);
        Alert.alert(
          "Card Saved! 💳",
          `${String(res.card.cardType || "Card").toUpperCase()} •••• ${res.card.last4} is linked and ready for auto-charge.`
        );
      }
    } catch (e: any) {
      if (!silent) {
        Alert.alert(
          "Verification Pending",
          e.message || "Complete card entry in Paystack first, then tap Verify Card."
        );
      }
    } finally {
      setCardBusy(false);
    }
  };

  const handleLaunch = async () => {
    if (!user?.id) {
      Alert.alert("Sign In Required", "Please sign in to promote your item.");
      return;
    }
    if (!selectedCardId && cards.length === 0) {
      setShowAddCardForm(true);
      Alert.alert(
        "Add Payment Card First",
        "Please link a card via Paystack so your boost can auto-charge per click/view threshold."
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.promoteItem({
        userId: user.id,
        targetType: item.targetType,
        targetId: item.targetId,
        billingModel,
        unitRate,
        budgetCap,
        countryCode,
        placements,
        paymentMethodId: selectedCardId || cards[0]?.id,
        title: item.title,
        mediaUrl: item.videoUrl || item.image,
        caption: item.caption,
        category: item.category,
        price: item.price,
        adType: isVideoPost ? "video" : "image",
        advertiserName: item.advertiserName || user?.name,
        advertiserAvatar: item.advertiserAvatar || user?.avatar,
      });

      if (onLaunched) onLaunched(res.ad);
      Alert.alert(
        "Promotion Launched! 🚀",
        `"${item.title}" is now boosted across ${placements.map((p) => (p === "feed" ? "Home Feed" : "Explore Top")).join(" & ")}.\n\nAuto-charge triggers at ${formatAdMoney(pricing.threshold, currency)} (capped at ${formatAdMoney(budgetCap, currency)}).`
      );
      onClose();
    } catch (e: any) {
      if (e?.requiresCard) {
        setShowAddCardForm(true);
      }
      Alert.alert("Could Not Launch Boost", e.message || "Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const selectedCard = cards.find((c) => c.id === selectedCardId) || cards[0];
  const estimatedResults = unitRate > 0 ? Math.floor(budgetCap / unitRate) : 0;
  const activeModelCfg = pricing.models[billingModel];

  return (
    <Modal visible={visible} animationType="slide" transparent={false} onRequestClose={onClose}>
      <SafeAreaView style={styles.container}>
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerTitleRow}>
            <TrendingUp size={18} color="#2dd4bf" />
            <Text style={styles.headerTitle}>Boost & Promote</Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.8}>
            <X size={18} color="#ffffff" />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {/* Promoted Item Preview */}
          <View style={styles.previewCard}>
            <Image
              source={{
                uri:
                  item.image ||
                  "https://images.unsplash.com/photo-1583337130417-3346a1be7dee?w=400&fit=crop",
              }}
              style={styles.previewThumb}
              resizeMode="cover"
            />
            <View style={{ flex: 1 }}>
              <View style={styles.typeChip}>
                <Sparkles size={10} color="#2dd4bf" />
                <Text style={styles.typeChipText}>{item.targetType.toUpperCase()}</Text>
              </View>
              <Text style={styles.previewTitle} numberOfLines={2}>
                {item.title}
              </Text>
              {item.price ? <Text style={styles.previewPrice}>{item.price}</Text> : null}
            </View>
          </View>

          {/* Country & Billing Currency */}
          <Text style={styles.sectionLabel}>BILLING REGION & CURRENCY</Text>
          <View style={styles.countryRow}>
            <TouchableOpacity
              style={[styles.countryBtn, countryCode === "NG" && styles.countryBtnActive]}
              onPress={() => handleSwitchCountry("NG")}
              activeOpacity={0.8}
            >
              <Text style={[styles.countryBtnText, countryCode === "NG" && styles.countryBtnTextActive]}>
                🇳🇬 Nigeria (NGN ₦)
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.countryBtn, countryCode !== "NG" && styles.countryBtnActive]}
              onPress={() => handleSwitchCountry("US")}
              activeOpacity={0.8}
            >
              <Globe size={13} color={countryCode !== "NG" ? "#ffffff" : "#94a3b8"} />
              <Text style={[styles.countryBtnText, countryCode !== "NG" && styles.countryBtnTextActive]}>
                Other Country (USD $)
              </Text>
            </TouchableOpacity>
          </View>

          {/* Saved Payment Card / Add Card Details */}
          <View style={styles.cardSectionHeader}>
            <Text style={styles.sectionLabel}>PAYMENT CARD (AUTO-CHARGE THRESHOLD)</Text>
            {cards.length > 0 && (
              <TouchableOpacity onPress={() => setShowAddCardForm((v) => !v)}>
                <Text style={styles.linkActionText}>
                  {showAddCardForm ? "Cancel" : "+ Add Card"}
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {loadingCards ? (
            <View style={styles.cardBox}>
              <ActivityIndicator size="small" color="#06b6d4" />
            </View>
          ) : (
            <>
              {cards.length > 0 && !showAddCardForm && selectedCard && (
                <View style={styles.savedCardRow}>
                  <View style={styles.cardIconCircle}>
                    <CreditCard size={18} color="#2dd4bf" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.savedCardTitle}>
                      {String(selectedCard.cardType || "Card").toUpperCase()} •••• {selectedCard.last4}
                    </Text>
                    <Text style={styles.savedCardSub}>
                      Exp {selectedCard.expMonth}/{selectedCard.expYear} • Auto-charges every{" "}
                      {formatAdMoney(pricing.threshold, currency)}
                    </Text>
                  </View>
                  <CheckCircle2 size={18} color="#10b981" />
                </View>
              )}

              {showAddCardForm && (
                <View style={styles.addCardBox}>
                  <View style={styles.addCardBadge}>
                    <ShieldCheck size={14} color="#10b981" />
                    <Text style={styles.addCardBadgeText}>
                      Paystack Encrypted Card Tokenization
                    </Text>
                  </View>
                  <Text style={styles.addCardDesc}>
                    Add your debit/credit card once via Paystack ({" "}
                    {formatAdMoney(pricing.verifyAmount, currency)} verification hold). Your card is
                    only billed automatically when accrued spend reaches{" "}
                    {formatAdMoney(pricing.threshold, currency)}.
                  </Text>

                  <Text style={styles.inputLabel}>Billing Email for Receipts</Text>
                  <TextInput
                    style={styles.input}
                    value={cardEmail}
                    onChangeText={setCardEmail}
                    placeholder="you@example.com"
                    placeholderTextColor="#64748b"
                    keyboardType="email-address"
                    autoCapitalize="none"
                  />

                  <TouchableOpacity
                    style={[styles.paystackBtn, cardBusy && { opacity: 0.65 }]}
                    onPress={handleStartAddCard}
                    disabled={cardBusy}
                    activeOpacity={0.85}
                  >
                    {cardBusy ? (
                      <ActivityIndicator size="small" color="#ffffff" />
                    ) : (
                      <>
                        <CreditCard size={16} color="#ffffff" />
                        <Text style={styles.paystackBtnText}>
                          Enter Card Details on Paystack ({formatAdMoney(pricing.verifyAmount, currency)})
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>

                  {pendingCardRef ? (
                    <TouchableOpacity
                      style={styles.verifyBtn}
                      onPress={() => verifyCardReference(pendingCardRef, false)}
                      disabled={cardBusy}
                    >
                      <RefreshCw size={14} color="#2dd4bf" />
                      <Text style={styles.verifyBtnText}>
                        Completed Card Entry? Tap to Verify & Save
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              )}
            </>
          )}

          {/* Billing Model Selection */}
          <Text style={[styles.sectionLabel, { marginTop: 14 }]}>BILLING MODEL</Text>
          <View style={styles.modelsColumn}>
            {(["click", "view", "impression"] as AdBillingModel[]).map((modelKey) => {
              const mCfg = pricing.models[modelKey];
              const isSelected = billingModel === modelKey;
              return (
                <TouchableOpacity
                  key={modelKey}
                  style={[styles.modelCard, isSelected && styles.modelCardActive]}
                  onPress={() => handleSelectModel(modelKey)}
                  activeOpacity={0.85}
                >
                  <View style={styles.modelLeft}>
                    {modelKey === "click" ? (
                      <MousePointerClick size={16} color={isSelected ? "#2dd4bf" : "#94a3b8"} />
                    ) : modelKey === "view" ? (
                      <Play size={16} color={isSelected ? "#2dd4bf" : "#94a3b8"} />
                    ) : (
                      <Eye size={16} color={isSelected ? "#2dd4bf" : "#94a3b8"} />
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.modelTitle, isSelected && { color: "#ffffff" }]}>
                        {mCfg.label}
                      </Text>
                      <Text style={styles.modelSub}>{mCfg.description}</Text>
                    </View>
                  </View>
                  {isSelected && <CheckCircle2 size={16} color="#2dd4bf" />}
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Selectable Rate Tier */}
          <Text style={[styles.sectionLabel, { marginTop: 14 }]}>
            SELECT RATE PER {activeModelCfg.shortUnit.toUpperCase()}
          </Text>
          <View style={styles.pillsRow}>
            {activeModelCfg.rates.map((r, idx) => {
              const active = unitRate === r;
              const tierNames = ["Standard", "Priority", "Top Boost"];
              return (
                <TouchableOpacity
                  key={r}
                  style={[styles.rateChip, active && styles.rateChipActive]}
                  onPress={() => {
                    hasUserEditedRef.current = true;
                    setUnitRate(r);
                  }}
                >
                  <Text style={[styles.rateChipLabel, active && { color: "#2dd4bf" }]}>
                    {tierNames[idx] || "Custom"}
                  </Text>
                  <Text style={[styles.rateChipValue, active && { color: "#ffffff" }]}>
                    {formatAdMoney(r, currency)}/{activeModelCfg.shortUnit}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Max Spend Cap */}
          <Text style={[styles.sectionLabel, { marginTop: 14 }]}>MAX SPEND CAP</Text>
          <View style={styles.pillsRow}>
            {pricing.budgets.map((b) => {
              const active = budgetCap === b;
              return (
                <TouchableOpacity
                  key={b}
                  style={[styles.budgetChip, active && styles.budgetChipActive]}
                  onPress={() => {
                    hasUserEditedRef.current = true;
                    setBudgetCap(b);
                  }}
                >
                  <Text style={[styles.budgetChipText, active && { color: "#ffffff" }]}>
                    {formatAdMoney(b, currency)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Placements */}
          <Text style={[styles.sectionLabel, { marginTop: 14 }]}>AD PLACEMENTS</Text>
          <View style={styles.countryRow}>
            <TouchableOpacity
              style={[styles.placementBtn, placements.includes("feed") && styles.placementBtnActive]}
              onPress={() => togglePlacement("feed")}
            >
              <Text style={[styles.placementText, placements.includes("feed") && { color: "#ffffff" }]}>
                {placements.includes("feed") ? "✓ " : ""}Home Video Feed
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.placementBtn, placements.includes("explore") && styles.placementBtnActive]}
              onPress={() => togglePlacement("explore")}
            >
              <Text style={[styles.placementText, placements.includes("explore") && { color: "#ffffff" }]}>
                {placements.includes("explore") ? "✓ " : ""}Top of Explore
              </Text>
            </TouchableOpacity>
          </View>

          {/* Summary */}
          <View style={styles.summaryBox}>
            <Text style={styles.summaryTitle}>Boost Summary</Text>
            <Text style={styles.summaryLine}>
              Estimated delivery: up to <Text style={styles.summaryStrong}>{estimatedResults.toLocaleString()} {activeModelCfg.shortUnit}s</Text>
            </Text>
            <Text style={styles.summaryLine}>
              Auto-charge threshold: <Text style={styles.summaryStrong}>{formatAdMoney(pricing.threshold, currency)}</Text> (capped at {formatAdMoney(budgetCap, currency)})
            </Text>
          </View>
        </ScrollView>

        {/* Bottom CTA */}
        <View style={styles.footer}>
          <TouchableOpacity
            style={[styles.launchBtn, submitting && { opacity: 0.65 }]}
            onPress={selectedCard ? handleLaunch : () => setShowAddCardForm(true)}
            disabled={submitting}
            activeOpacity={0.85}
          >
            {submitting ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : selectedCard ? (
              <>
                <TrendingUp size={18} color="#ffffff" />
                <Text style={styles.launchBtnText}>
                  Launch Boost • Up to {formatAdMoney(budgetCap, currency)}
                </Text>
              </>
            ) : (
              <>
                <Plus size={18} color="#ffffff" />
                <Text style={styles.launchBtnText}>Add Card Above to Launch Boost</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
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
  scrollContent: { padding: 16, paddingBottom: 32 },
  previewCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#161b22",
    borderRadius: 14,
    padding: 10,
    borderWidth: 1,
    borderColor: "#1e293b",
    marginBottom: 16,
  },
  previewThumb: { width: 64, height: 64, borderRadius: 10, backgroundColor: "#0d1117" },
  typeChip: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(45, 212, 191, 0.14)",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    marginBottom: 4,
  },
  typeChipText: { color: "#2dd4bf", fontSize: 9.5, fontWeight: "800" },
  previewTitle: { color: "#ffffff", fontSize: 13.5, fontWeight: "700" },
  previewPrice: { color: "#10b981", fontSize: 12.5, fontWeight: "800", marginTop: 2 },
  sectionLabel: {
    color: "#64748b",
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  countryRow: { flexDirection: "row", gap: 8, marginBottom: 14 },
  countryBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    backgroundColor: "#161b22",
    borderWidth: 1,
    borderColor: "#1e293b",
    paddingVertical: 9,
    borderRadius: 10,
  },
  countryBtnActive: { backgroundColor: "#06b6d4", borderColor: "#06b6d4" },
  countryBtnText: { color: "#94a3b8", fontSize: 12, fontWeight: "700" },
  countryBtnTextActive: { color: "#ffffff" },
  cardSectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  linkActionText: { color: "#2dd4bf", fontSize: 12, fontWeight: "700", marginBottom: 8 },
  cardBox: {
    backgroundColor: "#161b22",
    padding: 16,
    borderRadius: 12,
    alignItems: "center",
  },
  savedCardRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#161b22",
    borderWidth: 1,
    borderColor: "rgba(45, 212, 191, 0.35)",
    borderRadius: 12,
    padding: 12,
  },
  cardIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: "rgba(45, 212, 191, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  savedCardTitle: { color: "#ffffff", fontSize: 13.5, fontWeight: "800" },
  savedCardSub: { color: "#94a3b8", fontSize: 11, marginTop: 2 },
  addCardBox: {
    backgroundColor: "#161b22",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#334155",
    padding: 12,
  },
  addCardBadge: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6 },
  addCardBadgeText: { color: "#10b981", fontSize: 11.5, fontWeight: "700" },
  addCardDesc: { color: "#94a3b8", fontSize: 11.5, lineHeight: 16, marginBottom: 10 },
  inputLabel: { color: "#cbd5e1", fontSize: 11.5, fontWeight: "600", marginBottom: 5 },
  input: {
    backgroundColor: "#0d1117",
    borderWidth: 1,
    borderColor: "#1e293b",
    borderRadius: 10,
    color: "#ffffff",
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    marginBottom: 10,
  },
  paystackBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#06b6d4",
    paddingVertical: 11,
    borderRadius: 10,
  },
  paystackBtnText: { color: "#ffffff", fontSize: 12.5, fontWeight: "700" },
  verifyBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 8,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: "rgba(45, 212, 191, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(45, 212, 191, 0.35)",
  },
  verifyBtnText: { color: "#2dd4bf", fontSize: 12, fontWeight: "700" },
  modelsColumn: { gap: 8 },
  modelCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#161b22",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#1e293b",
    padding: 11,
  },
  modelCardActive: {
    borderColor: "#2dd4bf",
    backgroundColor: "rgba(45, 212, 191, 0.08)",
  },
  modelLeft: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1, marginRight: 8 },
  modelTitle: { color: "#cbd5e1", fontSize: 13, fontWeight: "700" },
  modelSub: { color: "#64748b", fontSize: 11, marginTop: 1 },
  pillsRow: { flexDirection: "row", gap: 8 },
  rateChip: {
    flex: 1,
    backgroundColor: "#161b22",
    borderWidth: 1,
    borderColor: "#1e293b",
    borderRadius: 10,
    paddingVertical: 8,
    alignItems: "center",
  },
  rateChipActive: { borderColor: "#2dd4bf", backgroundColor: "rgba(45, 212, 191, 0.12)" },
  rateChipLabel: { color: "#64748b", fontSize: 10, fontWeight: "700" },
  rateChipValue: { color: "#cbd5e1", fontSize: 12, fontWeight: "800", marginTop: 2 },
  budgetChip: {
    flex: 1,
    backgroundColor: "#161b22",
    borderWidth: 1,
    borderColor: "#1e293b",
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: "center",
  },
  budgetChipActive: { backgroundColor: "#06b6d4", borderColor: "#06b6d4" },
  budgetChipText: { color: "#94a3b8", fontSize: 12, fontWeight: "800" },
  placementBtn: {
    flex: 1,
    backgroundColor: "#161b22",
    borderWidth: 1,
    borderColor: "#1e293b",
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: "center",
  },
  placementBtnActive: { backgroundColor: "rgba(16, 185, 129, 0.18)", borderColor: "#10b981" },
  placementText: { color: "#94a3b8", fontSize: 12, fontWeight: "700" },
  summaryBox: {
    marginTop: 6,
    backgroundColor: "#161b22",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#1e293b",
    padding: 12,
  },
  summaryTitle: { color: "#ffffff", fontSize: 12.5, fontWeight: "800", marginBottom: 4 },
  summaryLine: { color: "#94a3b8", fontSize: 11.5, lineHeight: 17 },
  summaryStrong: { color: "#2dd4bf", fontWeight: "700" },
  footer: {
    padding: 14,
    borderTopWidth: 1,
    borderTopColor: "#1e293b",
    backgroundColor: "#0d1117",
  },
  launchBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#06b6d4",
    paddingVertical: 13,
    borderRadius: 12,
  },
  launchBtnText: { color: "#ffffff", fontSize: 14, fontWeight: "800" },
});

