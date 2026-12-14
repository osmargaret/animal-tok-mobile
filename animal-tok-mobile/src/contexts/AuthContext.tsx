import React, { createContext, useContext, useState, useEffect, type ReactNode } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { api, getBaseUrl, setAuthToken, setUnauthorizedHandler } from "@/services/api";
import { readSessionToken } from "@/services/session";
import { Alert } from "react-native";

export interface MockUser {
  id: string;
  name: string;
  username: string;
  email: string;
  avatar: string;
  token?: string;
  accountType?: "regular" | "pending" | "business" | "vet" | "handler";
  role?: "user" | "business" | "vet" | "admin";
  clinicName?: string;
  specialization?: string;
}

export interface ActiveProfile {
  id: string;
  name: string;
  username: string;
  avatar: string;
  type: "handler" | "animal";
  role?: string;
  clinicName?: string;
  breed?: string;
  age?: string;
  bio?: string;
  coverImage?: string;
  photos?: string[];
  photo?: string;
}

interface AuthContextType {
  user: MockUser | null;
  isAuthenticated: boolean;
  activeProfile: ActiveProfile | null;
  pets: ActiveProfile[];
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (
    name: string,
    email: string,
    username: string,
    accountType?: "handler" | "vet" | "business",
    clinicName?: string,
    specialization?: string,
    password?: string
  ) => Promise<any>;
  completeRegistrationWithOtp: (email: string, otp: string) => Promise<any>;
  updateAccountType: (type: "regular" | "business" | "vet" | "handler") => Promise<void>;
  updateUser: (updatedData: Partial<MockUser>) => Promise<void>;
  addPet: (pet: ActiveProfile) => void;
  logout: () => Promise<void>;
  switchProfile: (profile: ActiveProfile) => void;
  switchToHandler: () => void;
}

const AuthContext = createContext<AuthContextType | null>(null);

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
};

const PETS_KEY = "animaltok_pets";
const ACTIVE_PROFILE_KEY = "animaltok_active_profile";

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<MockUser | null>(null);
  const [activeProfile, setActiveProfile] = useState<ActiveProfile | null>(null);
  const [pets, setPets] = useState<ActiveProfile[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      void logout();
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    Promise.all([
      AsyncStorage.getItem(ACTIVE_PROFILE_KEY),
      AsyncStorage.getItem(PETS_KEY),
      AsyncStorage.getItem("animaltok_user"),
    ]).then(async ([storedProfile, storedPets, storedUser]) => {
      if (storedUser) {
        try {
          const parsedUser = JSON.parse(storedUser);
          const legacyToken = parsedUser.token ? String(parsedUser.token) : null;
          if (parsedUser.token) {
            delete parsedUser.token;
          }
          if (parsedUser.avatar && (
            parsedUser.avatar.includes("images.unsplash.com") ||
            parsedUser.avatar.includes("534528741775") ||
            parsedUser.avatar.includes("507003211169")
          )) {
            parsedUser.avatar = `https://ui-avatars.com/api/?name=${encodeURIComponent(parsedUser.name || "User")}&background=027A69&color=fff&size=200&bold=true`;
            AsyncStorage.setItem("animaltok_user", JSON.stringify(parsedUser)).catch(() => {});
          }
          const sessionToken = legacyToken || await readSessionToken();
          if (sessionToken) setAuthToken(sessionToken, parsedUser.id);
          setUser(parsedUser);
          const me = sessionToken ? await api.getMe() : null;
          if (me) {
            const refreshed = {
              ...parsedUser,
              name: me.name || parsedUser.name,
              email: me.email || parsedUser.email,
              username: me.username
                ? (String(me.username).startsWith("@") ? me.username : `@${me.username}`)
                : parsedUser.username,
              avatar: me.avatar || parsedUser.avatar,
              accountType: me.accountType || parsedUser.accountType,
              role: me.role || parsedUser.role,
              clinicName: me.clinicName || parsedUser.clinicName,
              specialization: me.specialization || parsedUser.specialization,
            };
            delete (refreshed as { token?: string }).token;
            setUser(refreshed);
            AsyncStorage.setItem("animaltok_user", JSON.stringify(refreshed)).catch(() => {});
          }
          if (storedProfile) {
            try {
              const parsedProfile = JSON.parse(storedProfile);
              if (parsedProfile.avatar && (
                parsedProfile.avatar.includes("images.unsplash.com") ||
                parsedProfile.avatar.includes("534528741775") ||
                parsedProfile.avatar.includes("507003211169")
              )) {
                parsedProfile.avatar = parsedUser.avatar;
                AsyncStorage.setItem(ACTIVE_PROFILE_KEY, JSON.stringify(parsedProfile)).catch(() => {});
              }
              setActiveProfile(parsedProfile);
            } catch (e) {}
          } else {
            setActiveProfile({
              id: parsedUser.id,
              name: parsedUser.name,
              username: parsedUser.username,
              avatar: parsedUser.avatar || "🐾",
              type: "handler",
              role: parsedUser.role,
              clinicName: parsedUser.clinicName,
            });
          }
        } catch (e) {}
      }
      if (storedPets) {
        try {
          const parsed = JSON.parse(storedPets);
          if (Array.isArray(parsed)) {
            const seen = new Set<string>();
            const unique = parsed.filter((p: any) => {
              const key = `${p.id || ""}_${p.name || ""}`.toLowerCase().trim();
              if (seen.has(key) || seen.has(p.name?.toLowerCase()?.trim())) return false;
              seen.add(key);
              if (p.name) seen.add(p.name.toLowerCase().trim());
              return true;
            });
            setPets(unique);
            AsyncStorage.setItem(PETS_KEY, JSON.stringify(unique)).catch(() => {});
          }
        } catch (e) {}
      }
    }).catch((error) => {
      console.warn("Could not restore the saved app session", error);
    }).finally(() => setIsLoading(false));
  }, []);

  const persistProfile = (profile: ActiveProfile) => {
    setActiveProfile(profile);
    AsyncStorage.setItem(ACTIVE_PROFILE_KEY, JSON.stringify(profile)).catch(() => {});
  };

  const addPet = (pet: ActiveProfile) => {
    setPets((prev) => {
      const filtered = prev.filter(
        (p) =>
          String(p.id).toLowerCase() !== String(pet.id).toLowerCase() &&
          p.name.trim().toLowerCase() !== pet.name.trim().toLowerCase()
      );
      const updated = [pet, ...filtered];
      AsyncStorage.setItem(PETS_KEY, JSON.stringify(updated)).catch(() => {});
      return updated;
    });
    persistProfile(pet);
  };

  const login = async (email: string, password: string) => {
    const res = await fetch(`${getBaseUrl()}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: email, password }),
    });

    const data = await res.json();

    if (!res.ok) {
      // Clean up any stale or previous session immediately
      setAuthToken(null);
      setUser(null);
      setActiveProfile(null);
      await AsyncStorage.removeItem("animaltok_user").catch(() => {});
      await AsyncStorage.removeItem(ACTIVE_PROFILE_KEY).catch(() => {});
      throw new Error(data.error || "Invalid credentials. Please check your username/email and password.");
    }

    if (data.user) {
      const rawUsername = String(data.user.username || data.user.name || "user").trim();
      const loggedUser: MockUser = {
        id: data.user.id,
        name: data.user.name,
        username: rawUsername.startsWith("@") ? rawUsername : `@${rawUsername.replace(/\s+/g, "").toLowerCase()}`,
        email: data.user.email || email,
        avatar: data.user.avatar || (data.user.role === "vet" ? "🩺" : "🐾"),
        token: data.token,
        accountType: data.user.accountType || (data.user.role === "vet" ? "vet" : data.user.role === "business" ? "business" : "handler"),
        role: data.user.role || "user",
        clinicName: data.user.clinicName,
        specialization: data.user.specialization,
      };
      const { token: sessionToken, ...storedUser } = loggedUser;
      setAuthToken(sessionToken || null, loggedUser.id);
      setUser(storedUser);
      await AsyncStorage.setItem("animaltok_user", JSON.stringify(storedUser));
      persistProfile({
        id: loggedUser.id,
        name: loggedUser.name,
        username: loggedUser.username,
        avatar: loggedUser.avatar,
        type: "handler",
        role: loggedUser.role,
        clinicName: loggedUser.clinicName,
      });

      const returnedAnimals = Array.isArray(data.animals)
        ? data.animals
        : data.animal
        ? [data.animal]
        : [];
      if (returnedAnimals.length > 0) {
        const mappedPets: ActiveProfile[] = returnedAnimals.map((a: any) => ({
          id: a.id,
          name: a.name,
          username: a.username,
          avatar: a.avatar || "🐾",
          type: "animal" as const,
          breed: a.breed,
          age: a.age,
          bio: a.bio,
          coverImage: a.coverImage,
          photos: a.photos,
        }));
        setPets(mappedPets);
        AsyncStorage.setItem(PETS_KEY, JSON.stringify(mappedPets)).catch(() => {});
      }
    }
  };

  const signup = async (
    name: string,
    email: string,
    username: string,
    accountType: "handler" | "vet" | "business" = "handler",
    clinicName?: string,
    specialization?: string,
    password?: string
  ) => {
    const hasLetter = /[a-zA-Z]/.test(password || "");
    const hasNumber = /[0-9]/.test(password || "");
    if (!password || password.length < 8 || !hasLetter || !hasNumber) {
      throw new Error("Password must be at least 8 characters long and contain both letters and numbers.");
    }

    const res = await fetch(`${getBaseUrl()}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, username, password, accountType, clinicName, specialization }),
    });

    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error || "Registration failed. Please try again.");
    }

    if (data.requiresOtp) {
      return data;
    }

    if (data.user) {
      // Clear previous local test posts/items so the new registered user starts completely fresh
      await AsyncStorage.removeItem("animaltok_custom_posts").catch(() => {});
      await AsyncStorage.removeItem("animaltok_custom_products").catch(() => {});
      await AsyncStorage.removeItem("animaltok_custom_services").catch(() => {});
      await AsyncStorage.removeItem("animaltok_custom_events").catch(() => {});

      const rawUsername = String(data.user.username || data.user.name || "user").trim();
      const newUser: MockUser = {
        id: data.user.id,
        name: data.user.name,
        email: data.user.email,
        username: rawUsername.startsWith("@") ? rawUsername : `@${rawUsername.replace(/\s+/g, "").toLowerCase()}`,
        avatar: data.user.avatar || (accountType === "vet" ? "🩺" : "🐾"),
        token: data.token,
        accountType: data.user.accountType || accountType,
        role: data.user.role || (accountType === "vet" ? "vet" : accountType === "business" ? "business" : "user"),
        clinicName: data.user.clinicName || clinicName,
        specialization: data.user.specialization || specialization,
      };
      const { token: sessionToken, ...storedUser } = newUser;
      setAuthToken(sessionToken || null, newUser.id);
      setUser(storedUser);
      await AsyncStorage.setItem("animaltok_user", JSON.stringify(storedUser));
      persistProfile({
        id: newUser.id,
        name: newUser.name,
        username: newUser.username,
        avatar: newUser.avatar,
        type: "handler",
        role: newUser.role,
        clinicName: newUser.clinicName,
      });
      return data;
    }
    return data;
  };

  const completeRegistrationWithOtp = async (email: string, otp: string) => {
    const res = await fetch(`${getBaseUrl()}/auth/verify-registration`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, otp }),
    });

    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error || "Verification failed. Invalid or expired code.");
    }

    if (data.user) {
      await AsyncStorage.removeItem("animaltok_custom_posts").catch(() => {});
      await AsyncStorage.removeItem("animaltok_custom_products").catch(() => {});
      await AsyncStorage.removeItem("animaltok_custom_services").catch(() => {});
      await AsyncStorage.removeItem("animaltok_custom_events").catch(() => {});

      const rawUsername = String(data.user.username || data.user.name || "user").trim();
      const newUser: MockUser = {
        id: data.user.id,
        name: data.user.name,
        email: data.user.email,
        username: rawUsername.startsWith("@") ? rawUsername : `@${rawUsername.replace(/\s+/g, "").toLowerCase()}`,
        avatar: data.user.avatar || (data.user.accountType === "vet" ? "🩺" : "🐾"),
        token: data.token,
        accountType: data.user.accountType || "handler",
        role: data.user.role || (data.user.accountType === "vet" ? "vet" : data.user.accountType === "business" ? "business" : "user"),
        clinicName: data.user.clinicName,
        specialization: data.user.specialization,
      };
      const { token: sessionToken, ...storedUser } = newUser;
      setAuthToken(sessionToken || null, newUser.id);
      setUser(storedUser);
      await AsyncStorage.setItem("animaltok_user", JSON.stringify(storedUser));
      persistProfile({
        id: newUser.id,
        name: newUser.name,
        username: newUser.username,
        avatar: newUser.avatar,
        type: "handler",
        role: newUser.role,
        clinicName: newUser.clinicName,
      });
      return data;
    }
    return data;
  };

  const logout = async () => {
    setAuthToken(null);
    setUser(null);
    setActiveProfile(null);
    setPets([]);
    await AsyncStorage.removeItem(ACTIVE_PROFILE_KEY).catch(() => {});
    await AsyncStorage.removeItem("animaltok_user").catch(() => {});
    await AsyncStorage.removeItem(PETS_KEY).catch(() => {});
    await AsyncStorage.removeItem("animaltok_custom_posts").catch(() => {});
    await AsyncStorage.removeItem("animaltok_custom_products").catch(() => {});
    await AsyncStorage.removeItem("animaltok_custom_services").catch(() => {});
    await AsyncStorage.removeItem("animaltok_custom_events").catch(() => {});
  };

  const updateAccountType = async (type: "regular" | "business" | "vet" | "handler") => {
    if (!user) return;
    const serverUser = await api.updateMe({ accountType: type });
    if (!serverUser) return;
    const updatedUser: MockUser = {
      ...user,
      accountType: serverUser.accountType || user.accountType,
      role: serverUser.role || user.role,
    };
    delete updatedUser.token;
    setUser(updatedUser);
    await AsyncStorage.setItem("animaltok_user", JSON.stringify(updatedUser)).catch(() => {});
  };

  const updateUser = async (updatedData: Partial<MockUser>) => {
    if (!user) return;
    const mergedUser: MockUser = { ...user, ...updatedData };
    delete mergedUser.token;
    setUser(mergedUser);
    await AsyncStorage.setItem("animaltok_user", JSON.stringify(mergedUser)).catch(() => {});

    // If currently on handler profile, sync activeProfile too
    if (activeProfile?.type === "handler" || activeProfile?.id === user.id) {
      persistProfile({
        ...activeProfile,
        name: mergedUser.name || activeProfile.name,
        username: mergedUser.username || activeProfile.username,
        avatar: mergedUser.avatar || activeProfile.avatar,
        coverImage: (mergedUser as any).coverImage || activeProfile.coverImage,
      });
    }
  };

  const switchProfile = (profile: ActiveProfile) => {
    persistProfile(profile);
  };

  const switchToHandler = () => {
    if (user) {
      persistProfile({
        id: user.id,
        name: user.name,
        username: user.username,
        avatar: user.avatar,
        type: "handler",
        role: user.role,
        clinicName: user.clinicName,
        bio: (user as any).bio,
        coverImage: (user as any).coverImage,
      });
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        activeProfile,
        pets,
        isLoading,
        login,
        signup,
        completeRegistrationWithOtp,
        updateAccountType,
        updateUser,
        addPet,
        logout,
        switchProfile,
        switchToHandler,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
