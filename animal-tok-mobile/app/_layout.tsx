import '../global.css';
import React, { useEffect } from "react";
import { Stack, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { registerForPushNotificationsAsync, setupNotificationListeners } from "@/services/notifications";
import { ensureForegroundAudioMode, subscribeAppForeground } from "@/utils/audioSession";

import { Platform, View, Text, StyleSheet } from "react-native";

class StartupErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    console.error("App startup render error:", error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <View style={[styles.container, { alignItems: "center", justifyContent: "center", padding: 24 }]}>
          <View style={{ width: 84, height: 84, borderRadius: 20, backgroundColor: "#027A69", alignItems: "center", justifyContent: "center", marginBottom: 18 }}>
            <Text style={{ fontSize: 38 }}>🐾</Text>
          </View>
          <Text style={{ color: "#f8fafc", fontSize: 18, fontWeight: "800", textAlign: "center" }}>Animandler</Text>
          <Text style={{ color: "#94a3b8", fontSize: 13, marginTop: 8, textAlign: "center" }}>The app needs a moment to recover. Please reopen it.</Text>
        </View>
      );
    }
    return this.props.children;
  }
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
    },
  },
});

function NotificationInitializer() {
  const { user } = useAuth();
  const router = useRouter();

  useEffect(() => {
    // Delay push token permission/registration briefly so Android cold-start UI mounts smoothly first
    const timer = setTimeout(() => {
      void registerForPushNotificationsAsync(user?.id).catch(() => {});
    }, 1200);

    // Handle user tapping on a notification
    let cleanup = () => {};
    try {
      cleanup = setupNotificationListeners((data) => {
        if (data?.threadId) {
          router.push({
            pathname: "/(tabs)/message/[id]",
            params: { id: data.threadId },
          });
        }
      });
    } catch (error) {
      console.warn("Notification listener setup skipped:", error);
    }

    return () => {
      clearTimeout(timer);
      cleanup();
    };
  }, [user?.id]);

  return null;
}

export default function RootLayout() {
  useEffect(() => {
    // Configure native audio for foreground-only playback and attach AppState stop guard from boot
    void ensureForegroundAudioMode().catch(() => {});
    return subscribeAppForeground(() => {});
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StartupErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <NotificationInitializer />
            <SafeAreaProvider>
            <StatusBar style="light" backgroundColor="#0d1117" />
            <View style={styles.container}>
              <Stack
                screenOptions={{
                  headerShown: false,
                  headerStyle: {
                    backgroundColor: "#0d1117",
                  },
                  headerTintColor: "#ffffff",
                  headerTitleStyle: {
                    fontWeight: "bold",
                  },
                  contentStyle: {
                    backgroundColor: "#0d1117",
                  },
                  animation: "slide_from_right",
                }}
              >
                <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                <Stack.Screen
                  name="auth"
                  options={{
                    headerShown: false,
                    presentation: "modal",
                  }}
                />
                <Stack.Screen
                  name="edit-profile"
                  options={{
                    headerShown: false,
                  }}
                />
                <Stack.Screen
                  name="add-product"
                  options={{
                    headerShown: false,
                  }}
                />
                <Stack.Screen
                  name="onboarding"
                  options={{
                    headerShown: false,
                  }}
                />
              </Stack>
            </View>
            </SafeAreaProvider>
          </AuthProvider>
        </QueryClientProvider>
      </StartupErrorBoundary>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0d1117",
    ...(Platform.OS === "web" && {
      maxWidth: 480,
      width: "100%",
      marginHorizontal: "auto",
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 0 },
      shadowOpacity: 0.5,
      shadowRadius: 20,
    }),
  },
});
