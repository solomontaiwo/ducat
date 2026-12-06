import { useState } from "react";
import { Pressable, SafeAreaView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useDucat } from "../src/context/DucatContext.js";

export default function OnboardingScreen() {
  const { theme, strings, cloudAvailable, startLocal } = useDucat();
  const router = useRouter();
  const [step, setStep] = useState(0);

  const steps = [
    { icon: "wallet-outline" as const, color: theme.primary, title: strings.onboardingTitle, body: strings.onboardingIntro },
    { icon: "shield-checkmark-outline" as const, color: theme.income, title: strings.onboardingPrivacyTitle, body: strings.onboardingPrivacyBody },
    { icon: "sparkles-outline" as const, color: theme.primary, title: strings.onboardingReadyTitle, body: strings.onboardingLocalNote },
  ];

  const current = steps[step];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <Text style={[styles.progress, { color: theme.mutedForeground }]}>{step + 1} / 3</Text>

      <View style={styles.content}>
        <View style={[styles.iconBadge, { backgroundColor: `${current.color}22` }]}>
          <Ionicons name={current.icon} size={48} color={current.color} />
        </View>
        <Text style={[styles.title, { color: theme.foreground }]}>{current.title}</Text>
        <Text style={[styles.body, { color: theme.mutedForeground }]}>{current.body}</Text>
      </View>

      <View style={styles.actions}>
        {step < 2 ? (
          <Pressable
            style={[styles.primaryButton, { backgroundColor: theme.primary }]}
            onPress={() => setStep(step + 1)}
          >
            <Text style={[styles.primaryLabel, { color: theme.primaryForeground }]}>
              {step === 0 ? strings.onboardingStart : strings.onboardingContinue}
            </Text>
          </Pressable>
        ) : (
          <>
            {cloudAvailable && (
              <Pressable
                style={[styles.primaryButton, { backgroundColor: theme.primary }]}
                onPress={() => router.push("/auth")}
              >
                <Text style={[styles.primaryLabel, { color: theme.primaryForeground }]}>{strings.signIn}</Text>
              </Pressable>
            )}
            <Pressable
              style={[styles.secondaryButton, { backgroundColor: theme.card, borderColor: theme.border }]}
              onPress={() => void startLocal()}
            >
              <Text style={[styles.secondaryLabel, { color: theme.foreground }]}>{strings.onboardingLocal}</Text>
            </Pressable>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, justifyContent: "space-between" },
  progress: { fontSize: 13, fontWeight: "600", textAlign: "center", marginTop: 8 },
  content: { alignItems: "center", gap: 16, paddingHorizontal: 12 },
  iconBadge: { width: 100, height: 100, borderRadius: 50, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 28, fontWeight: "800", textAlign: "center" },
  body: { fontSize: 16, lineHeight: 23, textAlign: "center" },
  actions: { gap: 12, paddingBottom: 12 },
  primaryButton: { paddingVertical: 16, borderRadius: 16, alignItems: "center" },
  primaryLabel: { fontSize: 16, fontWeight: "700" },
  secondaryButton: { paddingVertical: 16, borderRadius: 16, alignItems: "center", borderWidth: 1 },
  secondaryLabel: { fontSize: 16, fontWeight: "600" },
});
