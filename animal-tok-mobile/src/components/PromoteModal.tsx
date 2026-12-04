import React, { useState, useEffect, useRef, useMemo } from "react";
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
  Platform,
  SafeAreaView,
} from "react-native";
import * as ExpoLinking from "expo-linking";
import { useVideoPlayer, VideoView } from "expo-video";
import {
  X,
  TrendingUp,
  CheckCircle2,
  Heart,
  Play,
  UserPlus,
  Calendar,
  Stethoscope,
  ShoppingBag,
  MessageCircle,
  ExternalLink,
  MapPin,
  Users,
  Plus,
  Sparkles,
  RefreshCw,
  Coins,
  ShieldCheck,
  Search,
} from "lucide-react-native";
import { api } from "@/services/api";
import {
  AD_ACTION_META,
  AD_PRICING_CONFIG,
  AdActionType,
  AdPlacement,
  ESTIMATED_REACH_PRESETS,
  NIGERIA_STATE_CITIES,
  PET_HANDLER_OPTIONS,
  PromoteTargetItem,
  calculateRequiredTokens,
  currencyForCountry,
  detectDefaultCountryCode,
  encodeLocationPreference,
  formatAdMoney,
  formatLocationSummary,
  getAdActionsForTarget,
  parseLocationPreference,
} from "@/utils/adBilling";
import { isAppForeground, subscribeAppForeground } from "@/utils/audioSession";

interface PromoteModalProps {
  visible: boolean;
  item: PromoteTargetItem | null;
  user: any;
  onClose: () => void;
  onLaunched?: (campaign: any) => void;
}

function ModalAdVideoPreview({ uri, visible }: { uri: string; visible: boolean }) {
  const [appActive, setAppActive] = useState(isAppForeground());
  const player = useVideoPlayer(visible && uri ? { uri } : null, (p) => {
    p.loop = true;
    p.muted = true;
    if (visible) p.play();
  });

  useEffect(() => {
    return subscribeAppForeground(setAppActive);
  }, []);

  useEffect(() => {
    if (!player) return;
    try {
      player.muted = true;
      if (visible && appActive) {
        player.play();
      } else {
        player.pause();
      }
    } catch {}
  }, [player, visible, appActive]);

  if (Platform.OS === "web") {
    return (
      <video
        src={uri}
        autoPlay
        loop
        muted
        playsInline
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          borderRadius: 10,
          backgroundColor: "#0d1117",
        }}
      />
    );
  }

  return (
    <VideoView
      player={player}
      style={StyleSheet.absoluteFillObject}
      contentFit="cover"
      nativeControls={false}
    />
  );
}

function renderActionIcon(action: AdActionType, active: boolean) {
  const color = active ? "#2dd4bf" : "#94a3b8";
  switch (action) {
    case "like":
      return <Heart size={16} color={color} />;
    case "watch":
      return <Play size={16} color={color} />;
    case "follow":
      return <UserPlus size={16} color={color} />;
    case "attend":
      return <Calendar size={16} color={color} />;
    case "book":
      return <Stethoscope size={16} color={color} />;
    case "order":
      return <ShoppingBag size={16} color={color} />;
    case "visit_link":
      return <ExternalLink size={16} color={color} />;
    default:
      return <MessageCircle size={16} color={color} />;
  }
}

const STATE_NAMES = Object.keys(NIGERIA_STATE_CITIES);

export default function PromoteModal({
  visible,
  item,
  user,
  onClose,
  onLaunched,
}: PromoteModalProps) {
  if (!item) return null;

  const isVideoPost =
    item.adType === "video" ||
    Boolean(
      item.videoUrl &&
        item.videoUrl.trim().length > 0 &&
        !/\.(jpg|jpeg|png|webp|gif)(\?.*)?$/i.test(item.videoUrl)
    );

  const availableActions = getAdActionsForTarget(item.targetType, isVideoPost);

  // Automatically detected country currency (never manually selectable)
  const [countryCode, setCountryCode] = useState<string>(detectDefaultCountryCode());
  const currency = currencyForCountry(countryCode);
  const [tokenConfig, setTokenConfig] = useState(() => ({
    tokenPrice: AD_PRICING_CONFIG[currency].tokenPrice,
    tokensPer100Reach: AD_PRICING_CONFIG[currency].tokensPer100Reach,
    tokenPacks: AD_PRICING_CONFIG[currency].tokenPacks,
  }));

  // Step 1: Objective / Ad Action
  const [ctaAction, setCtaAction] = useState<AdActionType>(
    item.initialAction || availableActions[0]
  );
  const [visitUrl, setVisitUrl] = useState(item.initialUrl || "");

  // Step 2: Audience - Location & City (All States or 1 State at a time + Cities in that State)
  const [locationScope, setLocationScope] = useState<"country" | "state">("country");
  const [selectedState, setSelectedState] = useState<string>("Lagos");
  const [stateSearch, setStateSearch] = useState("");
  const [selectedCities, setSelectedCities] = useState<string[]>([]);
  const [customCityInput, setCustomCityInput] = useState("");
  const [customStateInput, setCustomStateInput] = useState("");

  // Step 3: Audience - Pet Profiles
  const [petPreferences, setPetPreferences] = useState<string[]>(["all"]);

  // Step 4: Add Budget - Estimated Number of Reach
  const [targetReach, setTargetReach] = useState<number>(1000);
  const [customReachInput, setCustomReachInput] = useState("");
  const defaultPlacements: AdPlacement[] = ["feed", "explore"];

  // Step 5: Token Wallet & Paystack Top-up
  const [tokenBalance, setTokenBalance] = useState<number>(Number(user?.tokenBalance || 0));
  const [loadingWallet, setLoadingWallet] = useState(false);
  const [showAddTokenBox, setShowAddTokenBox] = useState(false);
  const [selectedTopUpTokens, setSelectedTopUpTokens] = useState<number>(100);
  const [topUpEmail, setTopUpEmail] = useState(user?.email || "");
  const [pendingTokenRef, setPendingTokenRef] = useState("");
  const [tokenBusy, setTokenBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const pendingRefForAppState = useRef("");
  const scrollRef = useRef<ScrollView | null>(null);

  const effectiveReach = (() => {
    const customNum = Number(customReachInput.replace(/[^0-9]/g, ""));
    if (customReachInput.trim().length > 0 && Number.isFinite(customNum) && customNum > 0) {
      return Math.min(1_000_000, Math.max(100, Math.round(customNum)));
    }
    return targetReach;
  })();

  const activeStateName =
    countryCode === "NG" || STATE_NAMES.includes(selectedState)
      ? selectedState
      : customStateInput.trim() || selectedState;

  const encodedLocation = encodeLocationPreference(
    locationScope,
    activeStateName,
    selectedCities
  );

  const requiredTokens = calculateRequiredTokens({
    targetReach: effectiveReach,
    locationScope,
    petPreferences,
    tokensPer100Reach: tokenConfig.tokensPer100Reach,
  });

  const missingTokens = Math.max(0, requiredTokens - tokenBalance);
  const hasEnoughTokens = tokenBalance >= requiredTokens;

  const filteredStates = useMemo(() => {
    const q = stateSearch.trim().toLowerCase();
    if (!q) return STATE_NAMES;
    return STATE_NAMES.filter((s) => s.toLowerCase().includes(q));
  }, [stateSearch]);

  const hydrateWalletAndPricing = async () => {
    const deviceCountry = detectDefaultCountryCode();
    setLoadingWallet(true);
    try {
      const [pricingRes, walletRes] = await Promise.all([
        api.getAdPricing(deviceCountry),
        user?.id ? api.getTokenWallet(deviceCountry) : Promise.resolve(null),
      ]);

      const resolvedCountry = String(
        walletRes?.countryCode || pricingRes?.countryCode || deviceCountry
      ).toUpperCase();
      setCountryCode(resolvedCountry);
      const curr = currencyForCountry(resolvedCountry);
      const def = AD_PRICING_CONFIG[curr];
      const src = pricingRes?.all?.[curr] || pricingRes || def;

      setTokenConfig({
        tokenPrice:
          Number(walletRes?.tokenPrice || src?.tokenPrice) > 0
            ? Number(walletRes?.tokenPrice || src?.tokenPrice)
            : def.tokenPrice,
        tokensPer100Reach:
          Number(walletRes?.tokensPer100Reach || src?.tokensPer100Reach) > 0
            ? Number(walletRes?.tokensPer100Reach || src?.tokensPer100Reach)
            : def.tokensPer100Reach,
        tokenPacks:
          Array.isArray(walletRes?.tokenPacks) && walletRes.tokenPacks.length > 0
            ? walletRes.tokenPacks.map(Number)
            : Array.isArray(src?.tokenPacks) && src.tokenPacks.length > 0
            ? src.tokenPacks.map(Number)
            : def.tokenPacks,
      });

      if (typeof walletRes?.tokenBalance === "number") {
        setTokenBalance(walletRes.tokenBalance);
      } else if (typeof pricingRes?.tokenBalance === "number") {
        setTokenBalance(pricingRes.tokenBalance);
      }
    } catch {
      // Keep local auto-detected country currency & defaults
    } finally {
      setLoadingWallet(false);
    }
  };

  useEffect(() => {
    if (!visible || !item) return;
    const actions = getAdActionsForTarget(item.targetType, isVideoPost);
    setCtaAction(
      item.initialAction && actions.includes(item.initialAction)
        ? item.initialAction
        : actions[0]
    );
    setVisitUrl(item.initialUrl || "");

    const presetReach = item.initialReach && item.initialReach >= 100 ? item.initialReach : 1000;
    if (ESTIMATED_REACH_PRESETS.includes(presetReach)) {
      setTargetReach(presetReach);
      setCustomReachInput("");
    } else {
      setTargetReach(1000);
      setCustomReachInput(String(presetReach));
    }

    if (item.isDuplicate) {
      const parsed = parseLocationPreference(item.initialLocationPreference);
      const nextDefaultState = parsed.stateName === "Lagos" ? "Edo" : "Abuja (FCT)";
      setLocationScope("state");
      setSelectedState(nextDefaultState);
      setSelectedCities([]);
    } else if (item.initialLocationPreference) {
      const parsed = parseLocationPreference(item.initialLocationPreference);
      setLocationScope(parsed.scope);
      setSelectedState(parsed.stateName || "Lagos");
      setSelectedCities(parsed.cities || []);
    } else {
      setLocationScope("country");
      setSelectedState("Lagos");
      setSelectedCities([]);
    }

    setStateSearch("");
    setCustomCityInput("");
    setCustomStateInput("");
    setPetPreferences(
      Array.isArray(item.initialPets) && item.initialPets.length > 0
        ? item.initialPets
        : ["all"]
    );
    setTopUpEmail(user?.email || "");
    setPendingTokenRef("");
    pendingRefForAppState.current = "";
    setShowAddTokenBox(false);
    void hydrateWalletAndPricing();
  }, [visible, item?.targetId, item?.targetType, item?.isDuplicate]);

  useEffect(() => {
    if (missingTokens > 0) {
      setSelectedTopUpTokens(Math.max(10, missingTokens));
    } else if (
      tokenConfig.tokenPacks.length > 0 &&
      !tokenConfig.tokenPacks.includes(selectedTopUpTokens)
    ) {
      setSelectedTopUpTokens(tokenConfig.tokenPacks[0]);
    }
  }, [missingTokens, tokenConfig.tokenPacks]);

  const verifyTokenPayment = async (ref: string, silent = false) => {
    const cleanRef = String(ref || "").trim();
    if (!cleanRef) return;
    setTokenBusy(true);
    try {
      const res = await api.verifyTokenPurchase(cleanRef);
      if (typeof res?.tokenBalance === "number") {
        setTokenBalance(res.tokenBalance);
      }
      setPendingTokenRef("");
      pendingRefForAppState.current = "";
      setShowAddTokenBox(false);
      if (!silent) {
        Alert.alert(
          "Tokens Added! 🎉",
          `+${Number(res?.addedTokens || 0).toLocaleString()} Boost Tokens credited.\nBalance: ${Number(res?.tokenBalance || 0).toLocaleString()} Tokens.`
        );
      }
    } catch (e: any) {
      if (!silent) {
        Alert.alert(
          "Verification Pending",
          e.message || "Complete payment on Paystack first, then tap Verify Tokens."
        );
      }
    } finally {
      setTokenBusy(false);
    }
  };

  useEffect(() => {
    if (!visible) return;
    const appSub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active" && pendingRefForAppState.current) {
        verifyTokenPayment(pendingRefForAppState.current, true);
      }
    });
    const urlSub = ExpoLinking.addEventListener("url", ({ url }) => {
      if (!url) return;
      const parsed = ExpoLinking.parse(url);
      const refFromUrl = String(
        parsed?.queryParams?.reference || parsed?.queryParams?.trxref || ""
      ).trim();
      const targetRef = refFromUrl || pendingRefForAppState.current;
      if (targetRef) {
        verifyTokenPayment(targetRef, false);
      }
    });
    return () => {
      appSub.remove();
      urlSub.remove();
    };
  }, [visible]);

  const handleSelectState = (stateName: string) => {
    setSelectedState(stateName);
    setSelectedCities([]);
    setCustomCityInput("");
  };

  const handleToggleCity = (cityName: string) => {
    setSelectedCities((prev) =>
      prev.includes(cityName) ? prev.filter((c) => c !== cityName) : [...prev, cityName]
    );
  };

  const handleAddCustomCity = () => {
    const clean = customCityInput.trim();
    if (!clean) return;
    if (!selectedCities.includes(clean)) {
      setSelectedCities((prev) => [...prev, clean]);
    }
    setCustomCityInput("");
  };

  const handleTogglePetPreference = (prefId: string) => {
    if (prefId === "all") {
      setPetPreferences(["all"]);
      return;
    }
    setPetPreferences((prev) => {
      const withoutAll = prev.filter((p) => p !== "all");
      const exists = withoutAll.includes(prefId);
      const next = exists ? withoutAll.filter((p) => p !== prefId) : [...withoutAll, prefId];
      return next.length === 0 ? ["all"] : next;
    });
  };

  const handleStartAddTokens = async (tokensToBuy?: number) => {
    const qty = Math.max(10, Math.round(tokensToBuy ?? selectedTopUpTokens));
    if (!user?.id) {
      Alert.alert("Sign In Required", "Please sign in to add Boost Tokens.");
      return;
    }
    const resolvedEmail = String(topUpEmail || user?.email || "").trim();
    if (!resolvedEmail || !resolvedEmail.includes("@")) {
      setShowAddTokenBox(true);
      Alert.alert("Email Required", "Enter your email address for payment receipts.");
      return;
    }

    setTokenBusy(true);
    try {
      const callbackUrl = ExpoLinking.createURL("token-return", {
        queryParams: { targetId: item.targetId },
      });
      const initRes = await api.initializeTokenPurchase({
        tokens: qty,
        email: resolvedEmail,
        countryCode,
        callback_url: callbackUrl,
      });

      const ref = String(initRes.reference || "");
      setPendingTokenRef(ref);
      pendingRefForAppState.current = ref;
      await Linking.openURL(initRes.authorization_url);
    } catch (e: any) {
      Alert.alert("Paystack Error", e.message || "Could not open Paystack checkout.");
    } finally {
      setTokenBusy(false);
    }
  };

  const handleToggleAddTokenPanel = () => {
    setShowAddTokenBox((prev) => {
      const next = !prev;
      if (next) {
        if (missingTokens > 0) {
          setSelectedTopUpTokens(Math.max(10, missingTokens));
        }
        setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
      }
      return next;
    });
  };

  const handleOpenAddTokenPanel = () => {
    setShowAddTokenBox(true);
    if (missingTokens > 0) {
      setSelectedTopUpTokens(Math.max(10, missingTokens));
    }
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
  };

  const handleLaunch = async () => {
    if (!user?.id) {
      Alert.alert("Sign In Required", "Please sign in to boost your content.");
      return;
    }
    if (ctaAction === "visit_link" && !visitUrl.trim()) {
      Alert.alert("Website URL Required", "Please enter the destination URL for Visit Link.");
      return;
    }
    if (locationScope === "state" && !activeStateName.trim()) {
      Alert.alert("Select a State", "Please choose a state to run this ad in.");
      return;
    }
    if (!hasEnoughTokens) {
      handleOpenAddTokenPanel();
      Alert.alert(
        "More Tokens Required",
        `This boost requires ${requiredTokens.toLocaleString()} tokens, and you currently have ${tokenBalance.toLocaleString()}. Tap Add Token below.`
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.promoteItem({
        userId: user.id,
        targetType: item.targetType,
        targetId: item.targetId,
        ctaAction,
        ctaUrl: ctaAction === "visit_link" ? visitUrl.trim() : undefined,
        ctaText: AD_ACTION_META[ctaAction].ctaLabel,
        targetReach: effectiveReach,
        locationScope,
        locationPreference: encodedLocation,
        petHandlerPreference: petPreferences,
        countryCode,
        placements: item.initialPlacements && item.initialPlacements.length > 0 ? item.initialPlacements : defaultPlacements,
        title: item.title,
        mediaUrl: item.videoUrl || item.image,
        caption: item.caption,
        category: item.category,
        price: item.price,
        adType: isVideoPost ? "video" : "image",
        advertiserName: item.advertiserName || user?.name,
        advertiserAvatar: item.advertiserAvatar || user?.avatar,
      });

      if (typeof res?.tokenBalance === "number") {
        setTokenBalance(res.tokenBalance);
      }
      if (onLaunched) onLaunched(res.ad);
      Alert.alert(
        "Boost Launched! 🚀",
        `"${item.title}" is now boosted in ${formatLocationSummary(encodedLocation, countryCode)} for ~${effectiveReach.toLocaleString()} reach (${requiredTokens.toLocaleString()} tokens used).`
      );
      onClose();
    } catch (e: any) {
      if (e?.requiresTokens) {
        if (typeof e?.tokenBalance === "number") {
          setTokenBalance(e.tokenBalance);
        }
        handleOpenAddTokenPanel();
      }
      Alert.alert("Could Not Launch Boost", e.message || "Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const quickPackChoices = Array.from(
    new Set([
      ...(missingTokens > 0 ? [Math.max(10, missingTokens)] : []),
      ...tokenConfig.tokenPacks,
    ])
  ).sort((a, b) => a - b);

  const selectedTopUpCost = Number((selectedTopUpTokens * tokenConfig.tokenPrice).toFixed(2));
  const citiesForSelectedState = NIGERIA_STATE_CITIES[activeStateName] || [];
  const allCitiesForState = Array.from(new Set([...citiesForSelectedState, ...selectedCities]));

  return (
    <Modal visible={visible} animationType="slide" transparent={false} onRequestClose={onClose}>
      <SafeAreaView style={styles.container}>
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerTitleRow}>
            <TrendingUp size={18} color="#2dd4bf" />
            <Text style={styles.headerTitle}>
              {item.isDuplicate ? "Duplicate Boost to State" : "Boost & Promote"}
            </Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.8}>
            <X size={18} color="#ffffff" />
          </TouchableOpacity>
        </View>

        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {item.isDuplicate && (
            <View style={styles.duplicateBanner}>
              <Sparkles size={14} color="#2dd4bf" />
              <Text style={styles.duplicateBannerText}>
                Duplicating ad setup — choose another state & cities below to launch a new campaign.
              </Text>
            </View>
          )}

          {/* 1. Video / Ad Preview */}
          <Text style={styles.sectionLabel}>AD PREVIEW</Text>
          <View style={styles.previewCard}>
            <View style={styles.previewMediaBox}>
              {isVideoPost && item.videoUrl ? (
                <ModalAdVideoPreview uri={item.videoUrl} visible={visible} />
              ) : (
                <Image
                  source={{
                    uri:
                      item.image ||
                      "https://images.unsplash.com/photo-1583337130417-3346a1be7dee?w=400&fit=crop",
                  }}
                  style={styles.previewThumb}
                  resizeMode="cover"
                />
              )}
              {isVideoPost && (
                <View style={styles.videoTagOverlay}>
                  <Play size={10} color="#ffffff" fill="#ffffff" />
                </View>
              )}
            </View>
            <View style={{ flex: 1 }}>
              <View style={styles.typeChip}>
                <Sparkles size={10} color="#2dd4bf" />
                <Text style={styles.typeChipText}>{item.targetType.toUpperCase()}</Text>
              </View>
              <Text style={styles.previewTitle} numberOfLines={2}>
                {item.title}
              </Text>
              {item.caption ? (
                <Text style={styles.previewCaption} numberOfLines={2}>
                  {item.caption}
                </Text>
              ) : null}
              {item.price ? <Text style={styles.previewPrice}>{item.price}</Text> : null}
            </View>
          </View>

          {/* 2. Objective / Ad Action */}
          <Text style={styles.sectionLabel}>OBJECTIVE & AD ACTION</Text>
          <View style={styles.actionsColumn}>
            {availableActions.map((actionKey) => {
              const meta = AD_ACTION_META[actionKey];
              const active = ctaAction === actionKey;
              return (
                <TouchableOpacity
                  key={actionKey}
                  style={[styles.actionCard, active && styles.actionCardActive]}
                  onPress={() => setCtaAction(actionKey)}
                  activeOpacity={0.85}
                >
                  <View style={styles.actionLeft}>
                    <View style={[styles.actionIconBox, active && styles.actionIconBoxActive]}>
                      {renderActionIcon(actionKey, active)}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.actionTitle, active && { color: "#ffffff" }]}>
                        {meta.label}
                      </Text>
                      <Text style={styles.actionSub}>{meta.subtitle}</Text>
                    </View>
                  </View>
                  {active && <CheckCircle2 size={17} color="#2dd4bf" />}
                </TouchableOpacity>
              );
            })}
          </View>

          {ctaAction === "visit_link" && (
            <View style={styles.urlBox}>
              <Text style={styles.inputLabel}>Destination Link (URL)</Text>
              <TextInput
                style={styles.input}
                value={visitUrl}
                onChangeText={setVisitUrl}
                placeholder="https://yourwebsite.com/offer"
                placeholderTextColor="#64748b"
                keyboardType="url"
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>
          )}

          {/* 3. Audience — Location & City */}
          <Text style={[styles.sectionLabel, { marginTop: 18 }]}>AUDIENCE • LOCATION</Text>
          <View style={styles.pillsRow}>
            <TouchableOpacity
              style={[styles.locScopeBtn, locationScope === "country" && styles.locScopeBtnActive]}
              onPress={() => setLocationScope("country")}
              activeOpacity={0.85}
            >
              <MapPin size={13} color={locationScope === "country" ? "#ffffff" : "#94a3b8"} />
              <Text style={[styles.locScopeText, locationScope === "country" && { color: "#ffffff" }]}>
                {countryCode === "NG" ? "All States in Nigeria" : "All States"}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.locScopeBtn, locationScope === "state" && styles.locScopeBtnActive]}
              onPress={() => setLocationScope("state")}
              activeOpacity={0.85}
            >
              <MapPin size={13} color={locationScope === "state" ? "#ffffff" : "#94a3b8"} />
              <Text style={[styles.locScopeText, locationScope === "state" && { color: "#ffffff" }]}>
                {locationScope === "state" ? activeStateName : "Select State (e.g. Lagos)"}
              </Text>
            </TouchableOpacity>
          </View>

          {locationScope === "country" && (
            <View style={styles.cityAllRow}>
              <Text style={styles.inputLabel}>City</Text>
              <View style={[styles.prefChip, styles.cityChipActive, { alignSelf: "flex-start" }]}>
                <Text style={[styles.prefChipText, { color: "#ffffff" }]}>✓ All Cities</Text>
              </View>
            </View>
          )}

          {locationScope === "state" && (
            <View style={styles.stateBox}>
              <Text style={styles.stateHelpText}>
                Pick 1 state at a time (e.g. Lagos or Abuja). To run in another state like Edo, duplicate this boost after launch.
              </Text>

              <View style={styles.searchWrap}>
                <Search size={14} color="#64748b" />
                <TextInput
                  style={styles.searchInput}
                  value={stateSearch}
                  onChangeText={setStateSearch}
                  placeholder="Search state (e.g. Lagos, Abuja, Edo)..."
                  placeholderTextColor="#64748b"
                />
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.stateScrollRow}
              >
                {filteredStates.map((st) => {
                  const active = activeStateName === st;
                  return (
                    <TouchableOpacity
                      key={st}
                      style={[styles.stateChip, active && styles.stateChipActive]}
                      onPress={() => handleSelectState(st)}
                    >
                      <Text style={[styles.stateChipText, active && { color: "#ffffff" }]}>
                        {st}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {countryCode !== "NG" && (
                <TextInput
                  style={[styles.input, { marginTop: 8 }]}
                  value={customStateInput}
                  onChangeText={setCustomStateInput}
                  placeholder="Or type your state / region name"
                  placeholderTextColor="#64748b"
                />
              )}

              {/* City Selection within the selected State */}
              <Text style={[styles.inputLabel, { marginTop: 10 }]}>
                City ({activeStateName})
              </Text>
              <View style={styles.pillsWrapRow}>
                <TouchableOpacity
                  style={[
                    styles.prefChip,
                    selectedCities.length === 0 && styles.cityChipActive,
                  ]}
                  onPress={() => setSelectedCities([])}
                >
                  <Text
                    style={[
                      styles.prefChipText,
                      selectedCities.length === 0 && { color: "#ffffff" },
                    ]}
                  >
                    {selectedCities.length === 0 ? "✓ " : ""}All Cities in {activeStateName}
                  </Text>
                </TouchableOpacity>

                {allCitiesForState.map((city) => {
                  const active = selectedCities.includes(city);
                  return (
                    <TouchableOpacity
                      key={city}
                      style={[styles.prefChip, active && styles.cityChipActive]}
                      onPress={() => handleToggleCity(city)}
                    >
                      <Text style={[styles.prefChipText, active && { color: "#ffffff" }]}>
                        {active ? "✓ " : ""}{city}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={styles.customCityRow}>
                <TextInput
                  style={[styles.input, { flex: 1, marginBottom: 0 }]}
                  value={customCityInput}
                  onChangeText={setCustomCityInput}
                  placeholder={`Add another city in ${activeStateName}...`}
                  placeholderTextColor="#64748b"
                  onSubmitEditing={handleAddCustomCity}
                />
                <TouchableOpacity
                  style={styles.addCityBtn}
                  onPress={handleAddCustomCity}
                  activeOpacity={0.85}
                >
                  <Plus size={15} color="#ffffff" />
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* 4. Audience — Pet Profiles */}
          <Text style={[styles.sectionLabel, { marginTop: 16 }]}>AUDIENCE • PET PROFILES</Text>
          <View style={styles.pillsWrapRow}>
            {PET_HANDLER_OPTIONS.map((pref) => {
              const active = petPreferences.includes(pref.id);
              return (
                <TouchableOpacity
                  key={pref.id}
                  style={[styles.prefChip, active && styles.prefChipActive]}
                  onPress={() => handleTogglePetPreference(pref.id)}
                  activeOpacity={0.85}
                >
                  <Users size={12} color={active ? "#ffffff" : "#94a3b8"} />
                  <Text style={[styles.prefChipText, active && { color: "#ffffff" }]}>
                    {pref.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* 5. Add Budget — Estimated Number of Reach */}
          <Text style={[styles.sectionLabel, { marginTop: 18 }]}>
            ADD BUDGET • ESTIMATED NUMBER OF REACH
          </Text>
          <View style={styles.reachRow}>
            {ESTIMATED_REACH_PRESETS.map((preset) => {
              const active = !customReachInput.trim() && targetReach === preset;
              return (
                <TouchableOpacity
                  key={preset}
                  style={[styles.reachChip, active && styles.reachChipActive]}
                  onPress={() => {
                    setCustomReachInput("");
                    setTargetReach(preset);
                  }}
                >
                  <Text style={[styles.reachChipText, active && { color: "#ffffff" }]}>
                    {preset >= 1000 ? `${preset / 1000}k` : preset}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <TextInput
            style={[styles.input, { marginTop: 8 }]}
            value={customReachInput}
            onChangeText={setCustomReachInput}
            placeholder="Or enter custom reach (e.g. 3500 people, min 100)"
            placeholderTextColor="#64748b"
            keyboardType="number-pad"
          />

          {/* 6. Total Tokens Required & Token Wallet */}
          <View style={styles.tokenSummaryCard}>
            <View style={styles.tokenHeaderRow}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <View style={styles.tokenIconCircle}>
                  <Coins size={18} color="#2dd4bf" />
                </View>
                <View>
                  <Text style={styles.tokenReqLabel}>Total Tokens Required</Text>
                  <Text style={styles.tokenReqValue}>
                    {requiredTokens.toLocaleString()} Tokens
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                style={styles.addTokenTopBtn}
                onPress={handleToggleAddTokenPanel}
                activeOpacity={0.85}
              >
                <Plus size={14} color="#ffffff" />
                <Text style={styles.addTokenTopBtnText}>Add Token</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.tokenMetaGrid}>
              <Text style={styles.summaryLine}>
                Action:{" "}
                <Text style={styles.summaryStrong}>{AD_ACTION_META[ctaAction].label}</Text> • Reach:{" "}
                <Text style={styles.summaryStrong}>~{effectiveReach.toLocaleString()} people</Text>
              </Text>
              <Text style={styles.summaryLine}>
                Location:{" "}
                <Text style={styles.summaryStrong}>
                  {formatLocationSummary(encodedLocation, countryCode)}
                </Text>
              </Text>
              <Text style={styles.summaryLine}>
                Pet Profiles:{" "}
                <Text style={styles.summaryStrong}>
                  {petPreferences.includes("all")
                    ? "All Profiles"
                    : petPreferences
                        .map((id) => PET_HANDLER_OPTIONS.find((o) => o.id === id)?.label || id)
                        .join(", ")}
                </Text>
              </Text>
            </View>

            <View style={styles.walletBalanceRow}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Text style={styles.walletBalanceLabel}>Your Token Balance:</Text>
                {loadingWallet ? (
                  <ActivityIndicator size="small" color="#2dd4bf" />
                ) : (
                  <Text
                    style={[
                      styles.walletBalanceVal,
                      { color: hasEnoughTokens ? "#10b981" : "#f59e0b" },
                    ]}
                  >
                    {tokenBalance.toLocaleString()} Tokens
                  </Text>
                )}
              </View>
              <TouchableOpacity
                onPress={hydrateWalletAndPricing}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <RefreshCw size={14} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            {!hasEnoughTokens && (
              <Text style={styles.shortfallHint}>
                Need {missingTokens.toLocaleString()} more token
                {missingTokens === 1 ? "" : "s"} — tap below to pay on Paystack (Card, Bank Transfer, USSD & more).
              </Text>
            )}
          </View>

          {/* Token Packs Drawer (shown when user taps Add Token or has pending Paystack verification) */}
          {(showAddTokenBox || Boolean(pendingTokenRef)) && (
            <View style={styles.addTokenBox}>
              <View style={styles.addCardBadge}>
                <ShieldCheck size={14} color="#10b981" />
                <Text style={styles.addCardBadgeText}>
                  Paystack Checkout ({currency} {AD_PRICING_CONFIG[currency].symbol})
                </Text>
              </View>
              <Text style={styles.addCardDesc}>
                Select a token pack to buy with Card, Bank Transfer, USSD, or OPay on Paystack:
              </Text>

              <View style={styles.packsWrapRow}>
                {quickPackChoices.map((pack) => {
                  const active = selectedTopUpTokens === pack;
                  const packPrice = Number((pack * tokenConfig.tokenPrice).toFixed(2));
                  return (
                    <TouchableOpacity
                      key={pack}
                      style={[styles.packChip, active && styles.packChipActive]}
                      onPress={() => setSelectedTopUpTokens(pack)}
                    >
                      <Text style={[styles.packChipTitle, active && { color: "#2dd4bf" }]}>
                        +{pack.toLocaleString()} Tokens
                      </Text>
                      <Text style={[styles.packChipPrice, active && { color: "#ffffff" }]}>
                        {formatAdMoney(packPrice, currency)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {!user?.email && (
                <>
                  <Text style={[styles.inputLabel, { marginTop: 10 }]}>Receipt Email</Text>
                  <TextInput
                    style={styles.input}
                    value={topUpEmail}
                    onChangeText={setTopUpEmail}
                    placeholder="you@example.com"
                    placeholderTextColor="#64748b"
                    keyboardType="email-address"
                    autoCapitalize="none"
                  />
                </>
              )}

              <TouchableOpacity
                style={[styles.paystackBtn, tokenBusy && { opacity: 0.65 }]}
                onPress={() => handleStartAddTokens(selectedTopUpTokens)}
                disabled={tokenBusy}
                activeOpacity={0.85}
              >
                {tokenBusy ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <>
                    <Plus size={16} color="#ffffff" />
                    <Text style={styles.paystackBtnText}>
                      Pay {formatAdMoney(selectedTopUpCost, currency)} on Paystack (
                      {selectedTopUpTokens.toLocaleString()} Tokens)
                    </Text>
                  </>
                )}
              </TouchableOpacity>

              {pendingTokenRef ? (
                <TouchableOpacity
                  style={styles.verifyBtn}
                  onPress={() => verifyTokenPayment(pendingTokenRef, false)}
                  disabled={tokenBusy}
                >
                  <RefreshCw size={14} color="#2dd4bf" />
                  <Text style={styles.verifyBtnText}>
                    Completed Payment? Tap to Credit Tokens
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          )}
        </ScrollView>

        {/* Bottom CTA */}
        <View style={styles.footer}>
          {hasEnoughTokens ? (
            <TouchableOpacity
              style={[styles.launchBtn, submitting && { opacity: 0.65 }]}
              onPress={handleLaunch}
              disabled={submitting}
              activeOpacity={0.85}
            >
              {submitting ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <>
                  <TrendingUp size={18} color="#ffffff" />
                  <Text style={styles.launchBtnText}>
                    Boost Now • Use {requiredTokens.toLocaleString()} Tokens
                  </Text>
                </>
              )}
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[
                styles.launchBtn,
                { backgroundColor: "#0d9488" },
                tokenBusy && { opacity: 0.65 },
              ]}
              onPress={() => handleStartAddTokens(Math.max(10, missingTokens))}
              disabled={tokenBusy}
              activeOpacity={0.85}
            >
              {tokenBusy ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <>
                  <Coins size={18} color="#ffffff" />
                  <Text style={styles.launchBtnText}>
                    Add {Math.max(10, missingTokens).toLocaleString()} Tokens • Pay{" "}
                    {formatAdMoney(
                      Number((Math.max(10, missingTokens) * tokenConfig.tokenPrice).toFixed(2)),
                      currency
                    )}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          )}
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
  duplicateBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(45, 212, 191, 0.1)",
    borderWidth: 1,
    borderColor: "rgba(45, 212, 191, 0.35)",
    borderRadius: 10,
    padding: 10,
    marginBottom: 14,
  },
  duplicateBannerText: { color: "#cbd5e1", fontSize: 11.5, fontWeight: "600", flex: 1 },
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
  previewMediaBox: {
    width: 78,
    height: 98,
    borderRadius: 10,
    backgroundColor: "#0d1117",
    overflow: "hidden",
    position: "relative",
  },
  previewThumb: { width: "100%", height: "100%" },
  videoTagOverlay: {
    position: "absolute",
    bottom: 5,
    right: 5,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "rgba(6, 182, 212, 0.9)",
    alignItems: "center",
    justifyContent: "center",
  },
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
  previewCaption: { color: "#94a3b8", fontSize: 11, marginTop: 2 },
  previewPrice: { color: "#10b981", fontSize: 12.5, fontWeight: "800", marginTop: 3 },
  sectionLabel: {
    color: "#64748b",
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  actionsColumn: { gap: 8 },
  actionCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#161b22",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#1e293b",
    padding: 11,
  },
  actionCardActive: {
    borderColor: "#2dd4bf",
    backgroundColor: "rgba(45, 212, 191, 0.08)",
  },
  actionLeft: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1, marginRight: 8 },
  actionIconBox: {
    width: 32,
    height: 32,
    borderRadius: 9,
    backgroundColor: "#0d1117",
    alignItems: "center",
    justifyContent: "center",
  },
  actionIconBoxActive: { backgroundColor: "rgba(45, 212, 191, 0.16)" },
  actionTitle: { color: "#cbd5e1", fontSize: 13, fontWeight: "700" },
  actionSub: { color: "#64748b", fontSize: 11, marginTop: 1 },
  urlBox: {
    marginTop: 10,
    backgroundColor: "#161b22",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#2dd4bf",
    padding: 12,
  },
  locScopeBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#161b22",
    borderWidth: 1,
    borderColor: "#1e293b",
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
  locScopeBtnActive: { backgroundColor: "#06b6d4", borderColor: "#06b6d4" },
  locScopeText: { color: "#94a3b8", fontSize: 12, fontWeight: "800" },
  cityAllRow: { marginTop: 10 },
  stateBox: {
    marginTop: 10,
    backgroundColor: "#161b22",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#1e293b",
    padding: 12,
  },
  stateHelpText: { color: "#94a3b8", fontSize: 11, lineHeight: 16, marginBottom: 8 },
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#0d1117",
    borderWidth: 1,
    borderColor: "#1e293b",
    borderRadius: 9,
    paddingHorizontal: 10,
    marginBottom: 8,
  },
  searchInput: {
    flex: 1,
    color: "#ffffff",
    fontSize: 12.5,
    paddingVertical: 8,
  },
  stateScrollRow: { gap: 7, paddingVertical: 2 },
  stateChip: {
    backgroundColor: "#0d1117",
    borderWidth: 1,
    borderColor: "#1e293b",
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  stateChipActive: { backgroundColor: "#06b6d4", borderColor: "#06b6d4" },
  stateChipText: { color: "#cbd5e1", fontSize: 12, fontWeight: "700" },
  cityChipActive: { backgroundColor: "#0d9488", borderColor: "#2dd4bf" },
  customCityRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 10,
  },
  addCityBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: "#06b6d4",
    alignItems: "center",
    justifyContent: "center",
  },
  reachRow: { flexDirection: "row", gap: 7 },
  reachChip: {
    flex: 1,
    backgroundColor: "#161b22",
    borderWidth: 1,
    borderColor: "#1e293b",
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
  },
  reachChipActive: { backgroundColor: "#06b6d4", borderColor: "#06b6d4" },
  reachChipText: { color: "#94a3b8", fontSize: 12.5, fontWeight: "800" },
  pillsWrapRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  prefChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#161b22",
    borderWidth: 1,
    borderColor: "#1e293b",
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  prefChipActive: { backgroundColor: "#06b6d4", borderColor: "#06b6d4" },
  prefChipText: { color: "#94a3b8", fontSize: 12, fontWeight: "700" },
  pillsRow: { flexDirection: "row", gap: 8 },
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
  tokenSummaryCard: {
    marginTop: 16,
    backgroundColor: "#161b22",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(45, 212, 191, 0.35)",
    padding: 14,
  },
  tokenHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  tokenIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: "rgba(45, 212, 191, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  tokenReqLabel: { color: "#94a3b8", fontSize: 11, fontWeight: "600" },
  tokenReqValue: { color: "#ffffff", fontSize: 17, fontWeight: "900", marginTop: 1 },
  addTokenTopBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#06b6d4",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 9,
  },
  addTokenTopBtnText: { color: "#ffffff", fontSize: 12, fontWeight: "800" },
  tokenMetaGrid: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#1e293b",
    gap: 3,
  },
  walletBalanceRow: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#1e293b",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  walletBalanceLabel: { color: "#94a3b8", fontSize: 12, fontWeight: "600" },
  walletBalanceVal: { fontSize: 13, fontWeight: "800" },
  shortfallHint: { color: "#f59e0b", fontSize: 11.5, fontWeight: "600", marginTop: 6 },
  addTokenBox: {
    marginTop: 12,
    backgroundColor: "#161b22",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#334155",
    padding: 12,
  },
  addCardBadge: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6 },
  addCardBadgeText: { color: "#10b981", fontSize: 11.5, fontWeight: "700" },
  addCardDesc: { color: "#94a3b8", fontSize: 11.5, lineHeight: 16, marginBottom: 10 },
  packsWrapRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  packChip: {
    minWidth: "47%",
    flex: 1,
    backgroundColor: "#0d1117",
    borderWidth: 1,
    borderColor: "#1e293b",
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 10,
    alignItems: "center",
  },
  packChipActive: { borderColor: "#2dd4bf", backgroundColor: "rgba(45, 212, 191, 0.12)" },
  packChipTitle: { color: "#cbd5e1", fontSize: 12, fontWeight: "800" },
  packChipPrice: { color: "#94a3b8", fontSize: 11.5, fontWeight: "700", marginTop: 2 },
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
    marginBottom: 4,
  },
  paystackBtn: {
    marginTop: 10,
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
