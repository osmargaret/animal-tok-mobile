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
  Platform,
  Alert,
  Linking,
  AppState,
} from "react-native";
import {
  X,
  Truck,
  MapPin,
  CheckCircle,
  Calendar,
  Clock,
  Layers,
  Box,
  Palette,
  Minus,
  Plus,
  User,
  Phone,
  Mail,
  ShieldCheck,
  ExternalLink,
  MessageSquare,
} from "lucide-react-native";
import { useRouter } from "expo-router";
import * as ExpoLinking from "expo-linking";
import { ProductItem } from "@/data/marketData";
import { api } from "@/services/api";
import { rememberPendingCheckout, reconcilePendingCheckouts, type CheckoutDraft } from "@/utils/checkout";

interface BuyProductModalProps {
  visible: boolean;
  product: ProductItem | null;
  onClose: () => void;
  onSuccess?: (order: any) => void;
  user?: any;
}

const PICKUP_TIME_SLOTS = [
  "Today • 4:00 PM – 6:00 PM",
  "Tomorrow • 10:00 AM – 12:00 PM",
  "Tomorrow • 2:00 PM – 4:00 PM",
  "Saturday • 11:00 AM – 1:00 PM",
  "Sunday • 1:00 PM – 3:00 PM",
];

export const BuyProductModal: React.FC<BuyProductModalProps> = ({
  visible,
  product,
  onClose,
  onSuccess,
  user,
}) => {
  if (!product) return null;

  const router = useRouter();

  // Variants & Options
  const availableTypes =
    product.types && product.types.length > 0
      ? product.types
      : ["Standard", "Organic", "Premium"];
  const availableSizes =
    product.sizes && product.sizes.length > 0
      ? product.sizes
      : ["300g", "1kg", "5kg", "300kg"];
  const availableColors =
    product.colors && product.colors.length > 0
      ? product.colors
      : ["Blue", "Black", "Natural", "Red"];

  const [selectedType, setSelectedType] = useState(availableTypes[0]);
  const [selectedSize, setSelectedSize] = useState(availableSizes[0]);
  const [selectedColor, setSelectedColor] = useState(availableColors[0]);
  const [quantity, setQuantity] = useState(1);

  // Fulfillment: "delivery" | "pickup"
  const defaultFulfillment = product.fulfillment === "pickup" ? "pickup" : "delivery";
  const [fulfillment, setFulfillment] = useState<"delivery" | "pickup">(defaultFulfillment);

  // Delivery details
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryNotes, setDeliveryNotes] = useState("");

  // Pickup details
  const [pickupSlot, setPickupSlot] = useState(PICKUP_TIME_SLOTS[0]);
  const [customPickupTime, setCustomPickupTime] = useState("");

  // Buyer details
  const [buyerName, setBuyerName] = useState(user?.name || "");
  const [buyerPhone, setBuyerPhone] = useState(user?.phone || "");
  const [buyerEmail, setBuyerEmail] = useState(user?.email || "");

  // States
  const [submitting, setSubmitting] = useState(false);
  const [awaitingPayment, setAwaitingPayment] = useState(false);
  const [orderComplete, setOrderComplete] = useState(false);
  const [confirmedOrderId, setConfirmedOrderId] = useState("");
  const [confirmedTotal, setConfirmedTotal] = useState("");
  const [confirmedCurrency, setConfirmedCurrency] = useState("USD");
  const pendingRef = useRef("");

  useEffect(() => {
    if (product) {
      if (product.types && product.types.length > 0) setSelectedType(product.types[0]);
      if (product.sizes && product.sizes.length > 0) setSelectedSize(product.sizes[0]);
      if (product.colors && product.colors.length > 0) setSelectedColor(product.colors[0]);
      setQuantity(1);
      setFulfillment(product.fulfillment === "pickup" ? "pickup" : "delivery");
      setOrderComplete(false);
      setAwaitingPayment(false);
      setSubmitting(false);
    }
  }, [product]);

  useEffect(() => {
    if (user) {
      if (!buyerName && user.name) setBuyerName(user.name);
      if (!buyerEmail && user.email) setBuyerEmail(user.email);
      if (!buyerPhone && user.phone) setBuyerPhone(user.phone);
    }
  }, [user]);

  // Pricing comes from the listed product price. Shipping is not invented on the device.
  const rawNumeric = parseFloat(String(product.price || "").replace(/[^0-9.]/g, ""));
  const priceIsValid = Number.isFinite(rawNumeric) && rawNumeric > 0;
  const subtotal = priceIsValid ? rawNumeric * quantity : 0;
  const shippingFee = 0;
  const totalAmount = subtotal.toFixed(2);
  const isNairaPrice = String(product.price || "").includes("₦") || String((product as any).currency || "").toUpperCase() === "NGN";
  const orderCurrency = isNairaPrice ? "NGN" : "USD";
  const moneyLabel = (amount: string, currency = orderCurrency) =>
    currency === "NGN" ? `₦${amount}` : `$${amount}`;

  const resetForm = () => {
    setSubmitting(false);
    setOrderComplete(false);
    onClose();
  };

  const markConfirmed = (order: CheckoutDraft) => {
    setConfirmedOrderId(order.id);
    setConfirmedTotal(order.total);
    setConfirmedCurrency(order.currency || orderCurrency);
    setAwaitingPayment(false);
    setOrderComplete(true);
    setSubmitting(false);
    if (onSuccess) onSuccess(order);
  };

  const checkPayment = async (reference?: string) => {
    const ref = reference || pendingRef.current;
    if (!ref) return false;
    setSubmitting(true);
    try {
      const { confirmed } = await reconcilePendingCheckouts();
      const match = confirmed.find((order) => order.paymentReference === ref || order.id === ref);
      if (match) {
        markConfirmed(match);
        return true;
      }
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    if (!visible) return;
    const appSub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active" && pendingRef.current) {
        void checkPayment(pendingRef.current);
      }
    });
    const urlSub = ExpoLinking.addEventListener("url", ({ url }) => {
      if (!url) return;
      const parsed = ExpoLinking.parse(url);
      const refFromUrl = String(parsed?.queryParams?.reference || parsed?.queryParams?.trxref || "").trim();
      const targetRef = refFromUrl || pendingRef.current;
      if (targetRef) void checkPayment(targetRef);
    });
    return () => {
      appSub.remove();
      urlSub.remove();
    };
  }, [visible]);

  const handlePay = async () => {
    if (!user?.id) {
      alertMsg("Sign in required", "Sign in before paying for an order.");
      return;
    }
    if (!buyerName.trim()) {
      alertMsg("Required", "Please enter your full name.");
      return;
    }
    if (!buyerPhone.trim()) {
      alertMsg("Required", "Please enter your phone number so the seller can reach you.");
      return;
    }
    if (fulfillment === "delivery" && !deliveryAddress.trim()) {
      alertMsg("Delivery Address Required", "Please enter your complete delivery address.");
      return;
    }
    if (!buyerEmail.trim() || !buyerEmail.includes("@")) {
      alertMsg("Email Required", "Please enter a valid email address to receive your payment confirmation.");
      return;
    }
    if (!product.sellerId) {
      alertMsg("Seller unavailable", "This product is missing a seller, so checkout cannot continue.");
      return;
    }

    setSubmitting(true);
    try {
      const quote = await api.quoteProductCharge(String(product.id), quantity);
      if (!quote) {
        setSubmitting(false);
        alertMsg("Price unavailable", "The server did not return a price for this product, so checkout was not started.");
        return;
      }
      const chargedTotal = quote.amount.toFixed(2);
      const orderId = `ORD-${Date.now().toString(36).toUpperCase()}`;
      const orderData: CheckoutDraft = {
        id: orderId,
        productId: String(product.id),
        productName: product.name,
        seller: product.seller,
        sellerId: quote.sellerId || product.sellerId,
        image: product.image,
        type: selectedType,
        size: selectedSize,
        color: selectedColor,
        quantity,
        fulfillment,
        deliveryAddress: fulfillment === "delivery" ? deliveryAddress : undefined,
        deliveryNotes: fulfillment === "delivery" ? deliveryNotes : undefined,
        pickupLocation: fulfillment === "pickup" ? (product.pickupAddress || "") : undefined,
        pickupTime: fulfillment === "pickup" ? (customPickupTime.trim() || pickupSlot) : undefined,
        buyerId: user.id,
        buyerName: buyerName.trim(),
        buyerPhone: buyerPhone.trim(),
        buyerEmail: buyerEmail.trim(),
        buyerAvatar: user?.avatar,
        unitPrice: String(quote.unitAmount),
        subtotal: chargedTotal,
        shippingFee: "0.00",
        total: chargedTotal,
        currency: quote.currency,
        status: "awaiting_payment",
        createdAt: new Date().toISOString(),
      };

      const callbackUrl = ExpoLinking.createURL("order-return", {
        queryParams: { orderId },
      });
      const paystackData = await api.initializeProductPayment({
        email: buyerEmail.trim(),
        amount: quote.amount,
        currency: quote.currency,
        productId: String(product.id),
        quantity,
        fulfillment,
        callbackUrl,
        metadata: {
          orderId,
          itemName: product.name,
          buyerName: buyerName.trim(),
          customerId: user.id,
        },
      });

      orderData.paymentReference = paystackData.reference || orderId;
      pendingRef.current = orderData.paymentReference;
      await rememberPendingCheckout({
        reference: orderData.paymentReference,
        order: orderData,
      });
      setAwaitingPayment(true);
      setSubmitting(false);
      await Linking.openURL(paystackData.authorizationUrl);
    } catch (err: any) {
      setSubmitting(false);
      alertMsg(
        "Checkout Unavailable",
        err?.message || "Could not reach payment server. Please check your connection and try again."
      );
    }
  };

  const alertMsg = (title: string, msg: string) => {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.alert(`${title}\n\n${msg}`);
    } else {
      Alert.alert(title, msg);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={resetForm}>
      <View style={styles.backdrop}>
        <View style={styles.sheetContainer}>
          {/* Header */}
          <View style={styles.sheetHeader}>
            <View>
              <Text style={styles.sheetTitle}>
                {orderComplete ? "Payment confirmed" : awaitingPayment ? "Waiting for payment" : "Order Product"}
              </Text>
              <Text style={styles.sheetSub}>
                {orderComplete
                  ? "Paystack has verified this payment"
                  : awaitingPayment
                  ? "This order is not placed until payment succeeds"
                  : "Select your preferences and checkout"}
              </Text>
            </View>
            <TouchableOpacity onPress={resetForm} style={styles.closeBtn}>
              <X size={20} color="#ffffff" />
            </TouchableOpacity>
          </View>

          {orderComplete ? (
            /* Success Screen */
            <View style={styles.successBox}>
              <View style={styles.successIconWrap}>
                <CheckCircle size={52} color="#10b981" />
              </View>
              <Text style={styles.successHeadline}>Payment confirmed</Text>
              <Text style={styles.orderNumberText}>Reference: #{confirmedOrderId}</Text>
              <Text style={styles.successDesc}>
                {fulfillment === "pickup"
                  ? `Paystack confirmed payment for "${product.name}". Pick up: ${customPickupTime.trim() || pickupSlot}.`
                  : `Paystack confirmed payment for "${product.name}". Delivery address: ${deliveryAddress}.`}
              </Text>

              <View style={styles.orderSummaryCard}>
                <View style={styles.summaryItemRow}>
                  <Text style={styles.summaryItemLabel}>Variant & Size:</Text>
                  <Text style={styles.summaryItemVal}>
                    {selectedType} • {selectedSize} • {selectedColor}
                  </Text>
                </View>
                <View style={styles.summaryItemRow}>
                  <Text style={styles.summaryItemLabel}>Quantity:</Text>
                  <Text style={styles.summaryItemVal}>{quantity}</Text>
                </View>
                <View style={styles.summaryItemRow}>
                  <Text style={styles.summaryItemLabel}>Total Paid:</Text>
                  <Text style={[styles.summaryItemVal, { color: "#06b6d4", fontWeight: "800" }]}>
                    {moneyLabel(confirmedTotal || totalAmount, confirmedCurrency)}
                  </Text>
                </View>
              </View>

              <View style={styles.successActions}>
                <TouchableOpacity
                  style={styles.chatBtn}
                  onPress={() => {
                    const orderIdToOpen = confirmedOrderId;
                    resetForm();
                    router.push({
                      pathname: "/(tabs)/message/[id]",
                      params: {
                        id: `order_${orderIdToOpen}`,
                        recipientId: product.sellerId,
                        name: product.seller,
                        avatar: product.image || "https://images.unsplash.com/photo-1583337130417-3346a1be7dee?w=400&fit=crop",
                        itemTitle: product.name,
                        itemPrice: moneyLabel(confirmedTotal || totalAmount, confirmedCurrency),
                        itemType: "product",
                        itemImage: product.image,
                      },
                    });
                  }}
                  activeOpacity={0.85}
                >
                  <MessageSquare size={16} color="#ffffff" />
                  <Text style={styles.chatBtnText}>Chat with Seller</Text>
                </TouchableOpacity>

                <TouchableOpacity style={styles.finishBtn} onPress={resetForm}>
                  <Text style={styles.finishBtnText}>Done</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : awaitingPayment ? (
            <View style={styles.successBox}>
              <ActivityIndicator size="large" color="#06b6d4" />
              <Text style={styles.successHeadline}>Finish payment in Paystack</Text>
              <Text style={styles.successDesc}>
                The order is saved as unpaid until Paystack confirms it. Closing this screen does not place the order.
              </Text>
              <View style={styles.successActions}>
                <TouchableOpacity
                  style={styles.finishBtn}
                  onPress={() => void checkPayment()}
                  disabled={submitting}
                >
                  <Text style={styles.finishBtnText}>{submitting ? "Checking..." : "I've paid — check again"}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.chatBtn} onPress={resetForm}>
                  <Text style={styles.chatBtnText}>Close</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            /* Main Form */
            <ScrollView
              style={styles.scrollArea}
              contentContainerStyle={styles.scrollContent}
              showsVerticalScrollIndicator={false}
            >
              {/* Product Preview Card */}
              <View style={styles.previewCard}>
                <Image source={{ uri: product.image }} style={styles.previewImage} resizeMode="cover" />
                <View style={styles.previewDetails}>
                  <Text style={styles.previewCategory}>{product.category}</Text>
                  <Text style={styles.previewTitle} numberOfLines={2}>
                    {product.name}
                  </Text>
                  <Text style={styles.previewSeller}>By {product.seller}</Text>
                  <Text style={styles.previewPrice}>{product.price}</Text>
                </View>
              </View>

              {/* 1. SELECT TYPE / VARIANT */}
              <View style={styles.section}>
                <View style={styles.sectionHeaderRow}>
                  <Layers size={15} color="#06b6d4" />
                  <Text style={styles.sectionTitle}>Select Type / Variant</Text>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsScroll}>
                  {availableTypes.map((t) => {
                    const isSelected = selectedType === t;
                    return (
                      <TouchableOpacity
                        key={t}
                        style={[styles.chip, isSelected && styles.chipActive]}
                        onPress={() => setSelectedType(t)}
                      >
                        <Text style={[styles.chipText, isSelected && styles.chipTextActive]}>{t}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>

              {/* 2. SELECT SIZE */}
              <View style={styles.section}>
                <View style={styles.sectionHeaderRow}>
                  <Box size={15} color="#06b6d4" />
                  <Text style={styles.sectionTitle}>Select Size</Text>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsScroll}>
                  {availableSizes.map((s) => {
                    const isSelected = selectedSize === s;
                    return (
                      <TouchableOpacity
                        key={s}
                        style={[styles.chip, isSelected && styles.chipActive]}
                        onPress={() => setSelectedSize(s)}
                      >
                        <Text style={[styles.chipText, isSelected && styles.chipTextActive]}>{s}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>

              {/* 3. SELECT COLOUR */}
              <View style={styles.section}>
                <View style={styles.sectionHeaderRow}>
                  <Palette size={15} color="#06b6d4" />
                  <Text style={styles.sectionTitle}>Select Colour</Text>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsScroll}>
                  {availableColors.map((c) => {
                    const isSelected = selectedColor === c;
                    return (
                      <TouchableOpacity
                        key={c}
                        style={[styles.chip, isSelected && styles.chipActive]}
                        onPress={() => setSelectedColor(c)}
                      >
                        <Text style={[styles.chipText, isSelected && styles.chipTextActive]}>{c}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>

              {/* 4. QUANTITY SELECTOR */}
              <View style={styles.section}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={styles.sectionTitle}>Quantity</Text>
                </View>
                <View style={styles.quantityRow}>
                  <TouchableOpacity
                    style={styles.qtyBtn}
                    onPress={() => setQuantity((q) => Math.max(1, q - 1))}
                  >
                    <Minus size={16} color="#ffffff" />
                  </TouchableOpacity>
                  <Text style={styles.qtyNumber}>{quantity}</Text>
                  <TouchableOpacity
                    style={styles.qtyBtn}
                    onPress={() => setQuantity((q) => q + 1)}
                  >
                    <Plus size={16} color="#ffffff" />
                  </TouchableOpacity>
                  <Text style={styles.qtyTotalSummary}>
                    Subtotal: <Text style={{ color: "#06b6d4", fontWeight: "700" }}>${subtotal.toFixed(2)}</Text>
                  </Text>
                </View>
              </View>

              {/* 5. FULFILLMENT: DELIVERY VS PICK UP */}
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Fulfillment Method</Text>
                <View style={styles.fulfillmentRow}>
                  <TouchableOpacity
                    style={[
                      styles.fulfillmentCard,
                      fulfillment === "delivery" && styles.fulfillmentCardActive,
                    ]}
                    onPress={() => setFulfillment("delivery")}
                  >
                    <Truck
                      size={20}
                      color={fulfillment === "delivery" ? "#06b6d4" : "#94a3b8"}
                    />
                    <Text
                      style={[
                        styles.fulfillmentTitle,
                        fulfillment === "delivery" && styles.fulfillmentTitleActive,
                      ]}
                    >
                      Door Delivery
                    </Text>
                    <Text style={styles.fulfillmentDesc}>Ships to your address ($4.99)</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.fulfillmentCard,
                      fulfillment === "pickup" && styles.fulfillmentCardActive,
                    ]}
                    onPress={() => setFulfillment("pickup")}
                  >
                    <MapPin
                      size={20}
                      color={fulfillment === "pickup" ? "#06b6d4" : "#94a3b8"}
                    />
                    <Text
                      style={[
                        styles.fulfillmentTitle,
                        fulfillment === "pickup" && styles.fulfillmentTitleActive,
                      ]}
                    >
                      Store Pick Up
                    </Text>
                    <Text style={styles.fulfillmentDesc}>Free pickup at seller hub</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* 6A. IF DELIVERY: SHIPPING ADDRESS */}
              {fulfillment === "delivery" && (
                <View style={styles.section}>
                  <View style={styles.sectionHeaderRow}>
                    <Truck size={15} color="#06b6d4" />
                    <Text style={styles.sectionTitle}>Delivery Address</Text>
                  </View>
                  <TextInput
                    style={styles.input}
                    value={deliveryAddress}
                    onChangeText={setDeliveryAddress}
                    placeholder="Enter complete street address, apt, city..."
                    placeholderTextColor="#64748b"
                  />
                  <TextInput
                    style={[styles.input, { marginTop: 8, height: 60 }]}
                    value={deliveryNotes}
                    onChangeText={setDeliveryNotes}
                    placeholder="Delivery instructions (e.g. Leave at gate, call on arrival)"
                    placeholderTextColor="#64748b"
                    multiline
                  />
                </View>
              )}

              {/* 6B. IF PICK UP: PICKUP DATE & TIME SELECTOR */}
              {fulfillment === "pickup" && (
                <View style={styles.section}>
                  <View style={styles.sectionHeaderRow}>
                    <Clock size={15} color="#06b6d4" />
                    <Text style={styles.sectionTitle}>Select Pick Up Date & Time</Text>
                  </View>
                  <Text style={styles.pickupLocationText}>
                    📍 Hub: {product.pickupAddress || "Official Pet Hub, Central Store"}
                  </Text>

                  <View style={styles.slotGrid}>
                    {PICKUP_TIME_SLOTS.map((slot) => {
                      const isSelected = pickupSlot === slot && !customPickupTime;
                      return (
                        <TouchableOpacity
                          key={slot}
                          style={[styles.slotCard, isSelected && styles.slotCardActive]}
                          onPress={() => {
                            setPickupSlot(slot);
                            setCustomPickupTime("");
                          }}
                        >
                          <Calendar size={13} color={isSelected ? "#06b6d4" : "#94a3b8"} />
                          <Text style={[styles.slotText, isSelected && styles.slotTextActive]}>
                            {slot}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  <TextInput
                    style={[styles.input, { marginTop: 8 }]}
                    value={customPickupTime}
                    onChangeText={setCustomPickupTime}
                    placeholder="Or enter custom pick up date & time..."
                    placeholderTextColor="#64748b"
                  />
                </View>
              )}

              {/* 7. CONTACT DETAILS */}
              <View style={styles.section}>
                <View style={styles.sectionHeaderRow}>
                  <User size={15} color="#06b6d4" />
                  <Text style={styles.sectionTitle}>Contact Information</Text>
                </View>
                <TextInput
                  style={styles.input}
                  value={buyerName}
                  onChangeText={setBuyerName}
                  placeholder="Your Full Name"
                  placeholderTextColor="#64748b"
                />
                <TextInput
                  style={[styles.input, { marginTop: 8 }]}
                  value={buyerPhone}
                  onChangeText={setBuyerPhone}
                  placeholder="Phone Number (for order updates)"
                  placeholderTextColor="#64748b"
                  keyboardType="phone-pad"
                />
                <TextInput
                  style={[styles.input, { marginTop: 8 }]}
                  value={buyerEmail}
                  onChangeText={setBuyerEmail}
                  placeholder="Email Address"
                  placeholderTextColor="#64748b"
                  keyboardType="email-address"
                  autoCapitalize="none"
                />
              </View>

              {/* 8. ORDER SUMMARY */}
              <View style={styles.summaryBox}>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Items ({quantity}):</Text>
                  <Text style={styles.summaryVal}>${subtotal.toFixed(2)}</Text>
                </View>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>
                    {fulfillment === "delivery" ? "Shipping Fee:" : "Pick Up:"}
                  </Text>
                  <Text style={[styles.summaryVal, { color: "#10b981" }]}>
                    Not added here
                  </Text>
                </View>
                <View style={styles.summaryDivider} />
                <View style={styles.summaryRow}>
                  <Text style={styles.totalLabel}>Order Total:</Text>
                  <Text style={styles.totalVal}>${totalAmount}</Text>
                </View>
              </View>

              {/* Order Button */}
              <TouchableOpacity
                style={[styles.payBtn, submitting && styles.payBtnDisabled]}
                onPress={handlePay}
                disabled={submitting}
                activeOpacity={0.85}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <>
                    <CheckCircle size={18} color="#ffffff" />
                    <Text style={styles.payBtnText}>Confirm Order</Text>
                  </>
                )}
              </TouchableOpacity>
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.75)",
    justifyContent: "flex-end",
  },
  sheetContainer: {
    backgroundColor: "#0d1117",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: "92%",
    paddingBottom: 24,
    borderWidth: 1,
    borderColor: "#1e293b",
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#1e293b",
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: "#ffffff",
  },
  sheetSub: {
    fontSize: 12,
    color: "#94a3b8",
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#161b22",
    alignItems: "center",
    justifyContent: "center",
  },
  scrollArea: {
    maxHeight: 560,
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 30,
  },
  previewCard: {
    flexDirection: "row",
    gap: 12,
    backgroundColor: "#161b22",
    borderRadius: 14,
    padding: 10,
    borderWidth: 1,
    borderColor: "#1e293b",
    marginBottom: 16,
  },
  previewImage: {
    width: 74,
    height: 74,
    borderRadius: 10,
    backgroundColor: "#0d1117",
  },
  previewDetails: {
    flex: 1,
    justifyContent: "center",
  },
  previewCategory: {
    fontSize: 11,
    color: "#06b6d4",
    fontWeight: "700",
    textTransform: "uppercase",
  },
  previewTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#ffffff",
    marginTop: 2,
  },
  previewSeller: {
    fontSize: 12,
    color: "#94a3b8",
    marginTop: 2,
  },
  previewPrice: {
    fontSize: 16,
    fontWeight: "800",
    color: "#06b6d4",
    marginTop: 4,
  },
  section: {
    marginBottom: 16,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#e2e8f0",
  },
  chipsScroll: {
    flexDirection: "row",
  },
  chip: {
    backgroundColor: "#161b22",
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#1e293b",
    marginRight: 8,
  },
  chipActive: {
    backgroundColor: "#06b6d4",
    borderColor: "#06b6d4",
  },
  chipText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#94a3b8",
  },
  chipTextActive: {
    color: "#ffffff",
    fontWeight: "700",
  },
  quantityRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#161b22",
    padding: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#1e293b",
  },
  qtyBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: "#06b6d4",
    alignItems: "center",
    justifyContent: "center",
  },
  qtyNumber: {
    fontSize: 16,
    fontWeight: "800",
    color: "#ffffff",
    minWidth: 26,
    textAlign: "center",
  },
  qtyTotalSummary: {
    marginLeft: "auto",
    fontSize: 13,
    color: "#94a3b8",
    paddingRight: 6,
  },
  fulfillmentRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 8,
  },
  fulfillmentCard: {
    flex: 1,
    backgroundColor: "#161b22",
    borderRadius: 12,
    padding: 12,
    borderWidth: 1.5,
    borderColor: "#1e293b",
  },
  fulfillmentCardActive: {
    borderColor: "#06b6d4",
    backgroundColor: "rgba(6, 182, 212, 0.1)",
  },
  fulfillmentTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#ffffff",
    marginTop: 6,
  },
  fulfillmentTitleActive: {
    color: "#06b6d4",
  },
  fulfillmentDesc: {
    fontSize: 11,
    color: "#94a3b8",
    marginTop: 2,
  },
  input: {
    backgroundColor: "#161b22",
    borderWidth: 1,
    borderColor: "#1e293b",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: "#ffffff",
    fontSize: 13,
  },
  pickupLocationText: {
    fontSize: 12,
    color: "#06b6d4",
    marginBottom: 8,
  },
  slotGrid: {
    gap: 6,
  },
  slotCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#161b22",
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#1e293b",
  },
  slotCardActive: {
    borderColor: "#06b6d4",
    backgroundColor: "rgba(6, 182, 212, 0.12)",
  },
  slotText: {
    fontSize: 12,
    color: "#94a3b8",
  },
  slotTextActive: {
    color: "#ffffff",
    fontWeight: "700",
  },
  summaryBox: {
    backgroundColor: "#161b22",
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: "#1e293b",
    marginBottom: 16,
  },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  summaryLabel: {
    fontSize: 13,
    color: "#94a3b8",
  },
  summaryVal: {
    fontSize: 13,
    fontWeight: "600",
    color: "#ffffff",
  },
  summaryDivider: {
    height: 1,
    backgroundColor: "#1e293b",
    marginVertical: 6,
  },
  totalLabel: {
    fontSize: 14,
    fontWeight: "700",
    color: "#ffffff",
  },
  totalVal: {
    fontSize: 18,
    fontWeight: "900",
    color: "#06b6d4",
  },
  payBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#06b6d4",
    borderRadius: 14,
    paddingVertical: 14,
  },
  payBtnDisabled: {
    opacity: 0.6,
  },
  payBtnText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "700",
  },
  successBox: {
    padding: 24,
    alignItems: "center",
  },
  successIconWrap: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: "rgba(16, 185, 129, 0.12)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  successHeadline: {
    fontSize: 20,
    fontWeight: "800",
    color: "#ffffff",
  },
  orderNumberText: {
    fontSize: 13,
    color: "#06b6d4",
    fontWeight: "700",
    marginTop: 4,
  },
  successDesc: {
    fontSize: 13,
    color: "#94a3b8",
    textAlign: "center",
    marginTop: 10,
    lineHeight: 18,
  },
  orderSummaryCard: {
    width: "100%",
    backgroundColor: "#161b22",
    borderRadius: 12,
    padding: 12,
    marginTop: 16,
    borderWidth: 1,
    borderColor: "#1e293b",
  },
  summaryItemRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  summaryItemLabel: {
    fontSize: 12,
    color: "#94a3b8",
  },
  summaryItemVal: {
    fontSize: 12,
    color: "#ffffff",
    fontWeight: "600",
  },
  successActions: {
    width: "100%",
    gap: 10,
    marginTop: 20,
  },
  chatBtn: {
    width: "100%",
    backgroundColor: "#06b6d4",
    borderRadius: 12,
    paddingVertical: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  chatBtnText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "700",
  },
  finishBtn: {
    width: "100%",
    backgroundColor: "#161b22",
    borderWidth: 1,
    borderColor: "#1e293b",
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: "center",
  },
  finishBtnText: {
    color: "#94a3b8",
    fontSize: 14,
    fontWeight: "600",
  },
  awaitingBox: {
    padding: 28,
    alignItems: "center",
  },
  awaitingTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: "#ffffff",
    marginTop: 14,
  },
  awaitingSub: {
    fontSize: 13,
    color: "#94a3b8",
    textAlign: "center",
    marginTop: 6,
    lineHeight: 18,
  },
  refInfoBox: {
    backgroundColor: "#161b22",
    padding: 12,
    borderRadius: 10,
    alignItems: "center",
    marginTop: 14,
    width: "100%",
  },
  refLabel: {
    fontSize: 15,
    fontWeight: "800",
    color: "#06b6d4",
  },
  refCode: {
    fontSize: 11,
    color: "#64748b",
    marginTop: 2,
  },
  verifyBtn: {
    backgroundColor: "#10b981",
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 12,
    marginTop: 16,
    width: "100%",
    alignItems: "center",
  },
  verifyBtnText: {
    color: "#ffffff",
    fontWeight: "700",
    fontSize: 14,
  },
  reopenBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 12,
  },
  reopenText: {
    color: "#06b6d4",
    fontSize: 13,
    fontWeight: "600",
  },
});

