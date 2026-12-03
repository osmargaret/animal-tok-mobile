export type BillingCurrency = "NGN" | "USD";
export type AdBillingModel = "click" | "view" | "impression";
export type AdTargetType = "product" | "service" | "event" | "post";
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

