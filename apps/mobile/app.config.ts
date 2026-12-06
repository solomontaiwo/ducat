import type { ConfigContext, ExpoConfig } from "expo/config";

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "Ducat",
  slug: "ducat",
  scheme: "ducat",
  version: process.env.DUCAT_MOBILE_VERSION || "1.0.0",
  orientation: "portrait",
  userInterfaceStyle: "automatic",
  ios: {
    supportsTablet: true,
    bundleIdentifier: "com.ducatapp.ducat",
    associatedDomains: [
      "applinks:ducatapp.com",
      "applinks:www.ducatapp.com",
      "webcredentials:ducatapp.com",
    ],
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      NSFaceIDUsageDescription:
        "Use Face ID to protect your balances and transactions, and to sign in to Ducat quickly.",
      NSCameraUsageDescription:
        "Scan receipts to prefill a new expense in Ducat.",
      LSApplicationCategoryType: "public.app-category.finance",
      CFBundleLocalizations: ["it", "en", "es", "fr", "de", "pt", "nl", "pl", "sv", "ro"],
    },
  },
  android: {
    package: "com.ducatapp.ducat",
    adaptiveIcon: {
      backgroundColor: "#1D4ED8",
    },
    intentFilters: [
      {
        action: "VIEW",
        autoVerify: true,
        data: [
          { scheme: "https", host: "ducatapp.com", pathPrefix: "/dashboard" },
          { scheme: "https", host: "ducatapp.com", pathPrefix: "/transactions" },
          { scheme: "https", host: "ducatapp.com", pathPrefix: "/analytics" },
          { scheme: "https", host: "ducatapp.com", pathPrefix: "/profile" },
          { scheme: "https", host: "ducatapp.com", pathPrefix: "/recurring" },
          { scheme: "https", host: "ducatapp.com", pathPrefix: "/budgets" },
          { scheme: "https", host: "ducatapp.com", pathPrefix: "/reset-password" },
          { scheme: "https", host: "ducatapp.com", pathPrefix: "/verify-email" },
        ],
        category: ["BROWSABLE", "DEFAULT"],
      },
    ],
  },
  plugins: [
    "expo-router",
    "expo-secure-store",
    "expo-local-authentication",
    "expo-notifications",
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL || "",
    supabasePublishableKey:
      process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || "",
    publicUrl: process.env.EXPO_PUBLIC_WEB_URL || process.env.VITE_DESKTOP_WEB_URL || "https://ducatapp.com/",
  },
});
