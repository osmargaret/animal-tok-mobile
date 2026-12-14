import React, { useState } from 'react';
import { View, Text, StyleSheet, Image, TouchableOpacity, ScrollView, SafeAreaView, Alert } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Star, ShoppingCart, ShoppingBag, ChevronLeft, MessageCircle, TrendingUp } from 'lucide-react-native';
import { useAuth } from '@/contexts/AuthContext';
import { BuyProductModal } from '@/components/BuyProductModal';
import GuestAuthModal from '@/components/GuestAuthModal';
import PromoteModal from '@/components/PromoteModal';
import { useSwipeGesture } from '@/hooks/useSwipeGesture';

export default function ProductDetailsModal() {
  const params = useLocalSearchParams();
  const router = useRouter();
  const { user, activeProfile } = useAuth();
  const [orderModalVisible, setOrderModalVisible] = useState(false);
  const [promoteVisible, setPromoteVisible] = useState(false);
  const [guestAuthVisible, setGuestAuthVisible] = useState(false);
  const [guestAuthTitle, setGuestAuthTitle] = useState("Join Animandler 🐾");
  const [guestAuthSubtitle, setGuestAuthSubtitle] = useState("");

  // Parse params
  const { id, name, price, rating, seller, sellerId, image, category } = params as Record<string, string>;
  const isOwner = Boolean(
    user &&
      ((sellerId && (String(sellerId) === String(user.id) || String(sellerId) === String(activeProfile?.id))) ||
        (seller &&
          (String(seller).toLowerCase().trim() === String(user.name || "").toLowerCase().trim() ||
            String(seller).toLowerCase().trim() === String(activeProfile?.name || "").toLowerCase().trim())))
  );

  const handleOrder = () => {
    if (!user) {
      setGuestAuthTitle("Buy Pet Product 🛍️");
      setGuestAuthSubtitle("Create a free account to purchase this item and track delivery updates!");
      setGuestAuthVisible(true);
      return;
    }
    setOrderModalVisible(true);
  };

  const handleChatSeller = () => {
    if (!user) {
      setGuestAuthTitle("Chat with Seller 💬");
      setGuestAuthSubtitle("Create a free account to chat directly with verified pet sellers and stores!");
      setGuestAuthVisible(true);
      return;
    }
    const threadId = `trade_${(seller || "seller").toLowerCase().replace(/[^a-z0-9]/g, "_")}`;
    router.push({
      pathname: "/(tabs)/message/[id]",
      params: {
        id: threadId,
        name: seller || "Seller",
        avatar: "🛍️",
        itemTitle: name,
        itemPrice: price,
        itemType: "product",
        itemImage: image,
        initialMessage: `Hi! I want to buy "${name}" (${price}). Is this still available?`,
      },
    });
  };

  const handleAddToCart = () => {
    if (!user) {
      setGuestAuthTitle("Add to Cart 🛒");
      setGuestAuthSubtitle("Create a free account to save items to your cart and checkout easily!");
      setGuestAuthVisible(true);
      return;
    }
    Alert.alert("Added to Cart 🛒", `${name} has been added to your cart.`);
  };

  const swipeHandlers = useSwipeGesture({
    enabled: !orderModalVisible && !guestAuthVisible && !promoteVisible,
    onSwipeRight: () => {
      router.back();
    },
  });

  return (
    <SafeAreaView style={styles.container} {...swipeHandlers}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        
        <View style={styles.imageContainer}>
          <Image source={{ uri: image }} style={styles.image} resizeMode="cover" />
          <TouchableOpacity 
            style={styles.backButton} 
            onPress={() => router.back()}
          >
            <ChevronLeft size={28} color="#ffffff" />
          </TouchableOpacity>
          <View style={styles.ratingBadge}>
            <Star size={14} color="#f59e0b" fill="#f59e0b" />
            <Text style={styles.ratingText}>{rating}</Text>
          </View>
        </View>

        <View style={styles.content}>
          <View style={styles.header}>
            <Text style={styles.category}>{category}</Text>
            <Text style={styles.title}>{name}</Text>
            <Text style={styles.seller}>By {seller}</Text>
          </View>

          <View style={styles.priceContainer}>
            <View>
              <Text style={styles.price}>{price || "Price unavailable"}</Text>
              <Text style={styles.stockStatus}>In Stock</Text>
            </View>
            {isOwner && (
              <TouchableOpacity
                style={styles.promoteBtn}
                onPress={() => setPromoteVisible(true)}
                activeOpacity={0.85}
              >
                <TrendingUp size={14} color="#2dd4bf" />
                <Text style={styles.promoteBtnText}>Promote Product</Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.descriptionSection}>
            <Text style={styles.sectionTitle}>Description</Text>
            <Text style={styles.descriptionText}>
              Spoil your furry friend with this premium quality {name.toLowerCase()}. 
              Sourced from the best materials and highly recommended by pet owners globally. 
              Perfect for keeping your pet happy and healthy!
            </Text>
          </View>
          
          <View style={styles.detailsSection}>
            <Text style={styles.sectionTitle}>Product Details</Text>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Brand</Text>
              <Text style={styles.detailValue}>{seller}</Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Condition</Text>
              <Text style={styles.detailValue}>New</Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Shipping</Text>
              <Text style={styles.detailValue}>Free Shipping</Text>
            </View>
          </View>
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <TouchableOpacity style={styles.cartBtn} onPress={handleChatSeller}>
          <MessageCircle size={20} color="#06b6d4" />
          <Text style={styles.cartBtnText}>Chat Seller</Text>
        </TouchableOpacity>
        
        <TouchableOpacity style={styles.buyBtn} onPress={handleOrder}>
          <ShoppingBag size={20} color="#ffffff" />
          <Text style={styles.buyBtnText}>Order Product</Text>
        </TouchableOpacity>
      </View>

      <BuyProductModal
        visible={orderModalVisible}
        onClose={() => setOrderModalVisible(false)}
        product={{
          id: id || "prod_1",
          name: name || "Pet Product",
          price: price || "",
          rating: rating || "5.0",
          seller: seller || "Verified Seller",
          image: image || "",
          category: category || "General",
        }}
        user={user}
      />

      <GuestAuthModal
        visible={guestAuthVisible}
        onClose={() => setGuestAuthVisible(false)}
        title={guestAuthTitle}
        subtitle={guestAuthSubtitle}
      />

      <PromoteModal
        visible={promoteVisible}
        user={user}
        onClose={() => setPromoteVisible(false)}
        item={{
          targetType: "product",
          targetId: id || "prod_1",
          title: name || "Pet Product",
          image,
          price,
          category: category || "Pet Product",
          adType: "image",
          advertiserName: seller || activeProfile?.name || user?.name,
          advertiserAvatar: activeProfile?.avatar || user?.avatar,
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0d1117',
  },
  scrollContent: {
    paddingBottom: 100, // Space for footer
  },
  imageContainer: {
    width: '100%',
    height: 350,
    position: 'relative',
    backgroundColor: '#161b22',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  backButton: {
    position: "absolute",
    top: 45,
    left: 16,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 10,
  },
  ratingBadge: {
    position: 'absolute',
    bottom: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(13, 17, 23, 0.85)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    gap: 6,
  },
  ratingText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: 'bold',
  },
  content: {
    padding: 20,
  },
  header: {
    marginBottom: 20,
  },
  category: {
    color: '#06b6d4',
    fontSize: 12,
    fontWeight: 'bold',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  title: {
    color: '#ffffff',
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 6,
    lineHeight: 30,
  },
  seller: {
    color: '#64748b',
    fontSize: 14,
  },
  priceContainer: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: 24,
    paddingBottom: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#1e293b',
  },
  price: {
    color: '#ffffff',
    fontSize: 28,
    fontWeight: '900',
  },
  stockStatus: {
    color: '#10b981',
    fontSize: 14,
    fontWeight: '600',
  },
  descriptionSection: {
    marginBottom: 24,
  },
  sectionTitle: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 12,
  },
  descriptionText: {
    color: '#94a3b8',
    fontSize: 15,
    lineHeight: 22,
  },
  detailsSection: {
    backgroundColor: '#161b22',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(30, 41, 59, 0.5)',
  },
  detailLabel: {
    color: '#64748b',
    fontSize: 14,
  },
  detailValue: {
    color: '#e2e8f0',
    fontSize: 14,
    fontWeight: '500',
  },
  footer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    gap: 12,
    padding: 16,
    paddingBottom: 24, // extra padding for safe area on real devices
    backgroundColor: 'rgba(13, 17, 23, 0.95)',
    borderTopWidth: 1,
    borderTopColor: '#1e293b',
  },
  cartBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: 'rgba(6, 182, 212, 0.1)',
    borderWidth: 1,
    borderColor: '#06b6d4',
    paddingVertical: 14,
    borderRadius: 12,
  },
  cartBtnText: {
    color: '#06b6d4',
    fontSize: 16,
    fontWeight: 'bold',
  },
  buyBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#06b6d4',
    paddingVertical: 14,
    borderRadius: 12,
  },
  buyBtnText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  promoteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(45, 212, 191, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(45, 212, 191, 0.45)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  promoteBtnText: {
    color: '#2dd4bf',
    fontSize: 12.5,
    fontWeight: '800',
  },
});
