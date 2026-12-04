export type BillingCurrency = "NGN" | "USD";
export type AdBillingModel = "click" | "view" | "impression";
export type AdTargetType = "product" | "service" | "event" | "post" | "profile";
export type AdActionType =
  | "like"
  | "watch"
  | "follow"
  | "attend"
  | "book"
  | "order"
  | "message"
  | "visit_link";
export type AdPlacement = "feed" | "explore";

export interface SavedCardSummary {
  id: string;
  userId: string;
  email: string;
  countryCode: string;
  currency: BillingCurrency;
  cardType: string;
  last4: string;
  expMonth: string;
  expYear: string;
  bank?: string;
  isDefault: boolean;
}

export interface PromoteTargetItem {
  targetType: AdTargetType;
  targetId: string;
  title: string;
  image?: string;
  videoUrl?: string;
  caption?: string;
  category?: string;
  price?: string;
  adType?: "video" | "image";
  advertiserName?: string;
  advertiserAvatar?: string;
  isDuplicate?: boolean;
  initialAction?: AdActionType;
  initialUrl?: string;
  initialReach?: number;
  initialPets?: string[];
  initialPlacements?: AdPlacement[];
  initialLocationPreference?: string;
}

export const ESTIMATED_REACH_PRESETS = [500, 1000, 2500, 5000, 10000];

export const LOCATION_SCOPE_OPTIONS = [
  { id: "country", label: "All States", hint: "Show across the whole country" },
  { id: "state", label: "Select State", hint: "Pick 1 state & its cities" },
] as const;

export const NIGERIA_STATE_CITIES: Record<string, string[]> = {
  "Abuja (FCT)": ["Wuse", "Maitama", "Garki", "Gwarinpa", "Kubwa", "Lugbe", "Asokoro", "Jabi"],
  Lagos: ["Yaba", "Ikeja", "Lekki", "Victoria Island", "Surulere", "Ajah", "Ikoyi", "Festac"],
  Edo: ["Benin City", "Ekpoma", "Auchi", "Uromi", "Okada", "Igueben", "Ehor", "Sabongida-Ora"],
  Rivers: ["Port Harcourt", "Obio-Akpor", "Eleme", "Bonny", "Okrika"],
  Oyo: ["Ibadan", "Ogbomosho", "Oyo Town", "Iseyin", "Saki"],
  Kano: ["Kano Municipal", "Nassarawa", "Fagge", "Tarauni", "Bompai"],
  Enugu: ["Enugu Urban", "Nsukka", "Awgu", "Udi"],
  Ogun: ["Abeokuta", "Ota", "Sagamu", "Ijebu-Ode"],
  Delta: ["Warri", "Asaba", "Ughelli", "Sapele"],
  Kaduna: ["Kaduna North", "Kaduna South", "Zaria", "Kafanchan"],
  Anambra: ["Awka", "Onitsha", "Nnewi", "Ekwulobia"],
  "Cross River": ["Calabar", "Ikom", "Ogoja"],
  "Akwa Ibom": ["Uyo", "Eket", "Ikot Ekpene"],
  Abia: ["Umuahia", "Aba", "Ohafia"],
  Imo: ["Owerri", "Orlu", "Okigwe"],
  Kwara: ["Ilorin", "Offa", "Omu-Aran"],
  Osun: ["Osogbo", "Ile-Ife", "Ilesa", "Ede"],
  Ondo: ["Akure", "Owo", "Ondo Town", "Ikare"],
  Ekiti: ["Ado-Ekiti", "Ikole-Ekiti", "Ikere-Ekiti"],
  Plateau: ["Jos", "Bukuru", "Pankshin"],
  Benue: ["Makurdi", "Gboko", "Otukpo"],
  Borno: ["Maiduguri", "Biu"],
  Adamawa: ["Yola", "Jimeta", "Mubi"],
  Bauchi: ["Bauchi", "Azare"],
  Bayelsa: ["Yenagoa", "Ogbia"],
  Ebonyi: ["Abakaliki", "Afikpo"],
  Gombe: ["Gombe", "Billiri"],
  Jigawa: ["Dutse", "Hadejia"],
  Katsina: ["Katsina", "Funtua", "Daura"],
  Kebbi: ["Birnin Kebbi", "Argungu"],
  Kogi: ["Lokoja", "Okene", "Kabba"],
  Nasarawa: ["Lafia", "Karu", "Keffi"],
  Niger: ["Minna", "Suleja", "Bida"],
  Sokoto: ["Sokoto", "Tambuwal"],
  Taraba: ["Jalingo", "Wukari"],
  Yobe: ["Damaturu", "Potiskum"],
  Zamfara: ["Gusau", "Kaura Namoda"],
};

export function encodeLocationPreference(
  scope: "country" | "state",
  stateName?: string,
  cities?: string[]
): string {
  if (scope !== "state" || !stateName?.trim()) return "country";
  const cleanState = stateName.trim();
  const cleanCities = Array.isArray(cities)
    ? Array.from(new Set(cities.map((c) => c.trim()).filter(Boolean)))
    : [];
  return cleanCities.length > 0
    ? `state:${cleanState}|${cleanCities.join(",")}`
    : `state:${cleanState}|ALL`;
}

export function parseLocationPreference(raw?: string): {
  scope: "country" | "state";
  stateName: string;
  cities: string[];
} {
  const s = String(raw || "").trim();
  if (!s.startsWith("state:")) {
    return { scope: "country", stateName: "Lagos", cities: [] };
  }
  const body = s.slice(6);
  const [stPart, citiesPart] = body.split("|");
  const stateName = (stPart || "Lagos").trim();
  const cities =
    citiesPart && citiesPart !== "ALL"
      ? citiesPart
          .split(",")
          .map((c) => c.trim())
          .filter(Boolean)
      : [];
  return { scope: "state", stateName, cities };
}

export function formatLocationSummary(raw?: string, countryCode = "NG"): string {
  const parsed = parseLocationPreference(raw);
  if (parsed.scope === "country") {
    return countryCode === "NG" ? "All States in Nigeria • All Cities" : "All States • All Cities";
  }
  return parsed.cities.length > 0
    ? `${parsed.stateName} (${parsed.cities.join(", ")})`
    : `${parsed.stateName} (All Cities in ${parsed.stateName})`;
}

export const PET_HANDLER_OPTIONS = [
  { id: "all", label: "All Profiles" },
  { id: "cats", label: "Cat Profiles" },
  { id: "dogs", label: "Dog Profiles" },
  { id: "vets_breeders", label: "Vets & Breeders" },
  { id: "pet_shoppers", label: "Pet Shoppers" },
  { id: "exotic_birds", label: "Birds & Exotics" },
] as const;

export const AD_ACTION_META: Record<
  AdActionType,
  { label: string; subtitle: string; ctaLabel: string }
> = {
  like: { label: "Like", subtitle: "Get more likes on this post", ctaLabel: "❤️ Like Post" },
  watch: { label: "Watch", subtitle: "Maximize full video views & plays", ctaLabel: "▶️ Watch Video" },
  follow: { label: "Follow", subtitle: "Grow followers on this profile", ctaLabel: "➕ Follow Profile" },
  attend: { label: "Attend", subtitle: "Drive event RSVPs & tickets", ctaLabel: "📅 Attend Event" },
  book: { label: "Book", subtitle: "Drive direct service bookings", ctaLabel: "🩺 Book Service" },
  order: { label: "Order", subtitle: "Drive product orders & checkout", ctaLabel: "🛍️ Order Now" },
  message: { label: "Message", subtitle: "Receive direct inbox chats", ctaLabel: "💬 Message" },
  visit_link: { label: "Visit Link", subtitle: "Send users to an external URL", ctaLabel: "🔗 Visit Link" },
};

export function getAdActionsForTarget(targetType: AdTargetType, isVideo = false): AdActionType[] {
  switch (targetType) {
    case "post":
      return isVideo
        ? ["watch", "like", "message", "visit_link"]
        : ["like", "message", "visit_link"];
    case "profile":
      return ["follow", "message", "visit_link"];
    case "event":
      return ["attend", "message", "visit_link"];
    case "service":
      return ["book", "message", "visit_link"];
    case "product":
      return ["order", "message", "visit_link"];
    default:
      return ["message", "visit_link"];
  }
}

export function calculateRequiredTokens(params: {
  targetReach: number;
  locationScope?: string;
  petPreferences?: string[];
  tokensPer100Reach?: number;
}): number {
  const cleanReach = Math.min(1_000_000, Math.max(100, Math.round(Number(params.targetReach) || 500)));
  const per100 = Math.max(1, Number(params.tokensPer100Reach || 10));
  const baseTokens = Math.max(1, Math.ceil((cleanReach / 100) * per100));
  const loc = String(params.locationScope || "country").toLowerCase();
  const locationMultiplier = loc === "global" ? 1.25 : 1.0;
  const prefs = Array.isArray(params.petPreferences) ? params.petPreferences : ["all"];
  const hasFocusedPets = prefs.length > 0 && !(prefs.length === 1 && prefs[0] === "all");
  const audienceMultiplier = hasFocusedPets ? 1.15 : 1.0;
  return Math.max(1, Math.ceil(baseTokens * locationMultiplier * audienceMultiplier));
}

export const AD_PRICING_CONFIG: Record<
  BillingCurrency,
  {
    currency: BillingCurrency;
    symbol: string;
    countryLabel: string;
    verifyAmount: number;
    threshold: number;
    budgets: number[];
    tokenPrice: number;
    tokensPer100Reach: number;
    tokenPacks: number[];
    models: Record<
      AdBillingModel,
      {
        label: string;
        shortUnit: string;
        description: string;
        rates: number[];
        defaultRate: number;
      }
    >;
  }
> = {
  NGN: {
    currency: "NGN",
    symbol: "₦",
    countryLabel: "Nigeria (NGN)",
    verifyAmount: 100,
    threshold: 2500,
    budgets: [2500, 5000, 10000, 25000],
    tokenPrice: 25,
    tokensPer100Reach: 10,
    tokenPacks: [100, 250, 500, 1000],
    models: {
      click: {
        label: "Per Click (CPC)",
        shortUnit: "click",
        description: "Debited only when users tap your item or CTA",
        rates: [25, 50, 100],
        defaultRate: 50,
      },
      view: {
        label: "Per Video View (CPV)",
        shortUnit: "view",
        description: "Debited when users watch your video ad",
        rates: [5, 10, 20],
        defaultRate: 10,
      },
      impression: {
        label: "Per Impression",
        shortUnit: "impression",
        description: "Broad visibility across Home Feed & Explore",
        rates: [3, 6, 12],
        defaultRate: 6,
      },
    },
  },
  USD: {
    currency: "USD",
    symbol: "$",
    countryLabel: "International (USD)",
    verifyAmount: 1,
    threshold: 10,
    budgets: [10, 25, 50, 100],
    tokenPrice: 0.05,
    tokensPer100Reach: 10,
    tokenPacks: [100, 250, 500, 1000],
    models: {
      click: {
        label: "Per Click (CPC)",
        shortUnit: "click",
        description: "Debited only when users tap your item or CTA",
        rates: [0.05, 0.1, 0.25],
        defaultRate: 0.1,
      },
      view: {
        label: "Per Video View (CPV)",
        shortUnit: "view",
        description: "Debited when users watch your video ad",
        rates: [0.01, 0.02, 0.05],
        defaultRate: 0.02,
      },
      impression: {
        label: "Per Impression",
        shortUnit: "impression",
        description: "Broad visibility across Home Feed & Explore",
        rates: [0.005, 0.01, 0.025],
        defaultRate: 0.01,
      },
    },
  },
};

export function detectDefaultCountryCode(): "NG" | "US" {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions();
    const tz = String(resolved.timeZone || "").toLowerCase();
    const loc = String(resolved.locale || "").toUpperCase();
    if (tz.includes("lagos") || loc.includes("-NG") || loc.includes("_NG")) {
      return "NG";
    }
  } catch {}
  return "US";
}

export function currencyForCountry(countryCode: string): BillingCurrency {
  return String(countryCode || "").toUpperCase() === "NG" ? "NGN" : "USD";
}

export function formatAdMoney(amount: number, currency: BillingCurrency): string {
  const num = Number(amount || 0);
  if (currency === "NGN") {
    return `₦${Math.round(num).toLocaleString()}`;
  }
  if (num > 0 && num < 0.01) {
    return `$${num.toFixed(3)}`;
  }
  return `$${num.toFixed(2)}`;
}

