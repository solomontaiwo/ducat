import { useEffect, useState } from "react";
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, View } from "react-native";
import { Stack, useRouter, useSegments } from "expo-router";
import { BlurView } from "expo-blur";
import { StatusBar } from "expo-status-bar";
import { DucatProvider, useDucat } from "../src/context/DucatContext.js";

function RootNavigator() {
  const { state, cloud, theme, isDark, strings, appLocked, unlockBiometricApp } = useDucat();
  const router = useRouter();
  const segments = useSegments();
  const [obscured, setObscured] = useState(false);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      setObscured(next !== "active");
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (state.status === "loading") return;
    const top = segments[0];

    if (cloud.status === "access") {
      if (top !== "vault") router.replace("/vault");
      return;
    }

    if (state.status === "welcome") {
      if (top !== "onboarding" && top !== "auth") router.replace("/onboarding");
      return;
    }

    if (state.status === "locked") {
      if (top !== "lock") router.replace("/lock");
      return;
    }

    if (state.status === "open" && (top === "onboarding" || top === "lock" || top === "vault")) {
      router.replace("/(tabs)");
    }
  }, [cloud.status, router, segments, state.status]);

  if (state.status === "loading") {
    return (
      <View style={[styles.center, { backgroundColor: theme.background }]}>
        <ActivityIndicator size="large" color={theme.primary} />
      </View>
    );
  }

  return (
    <View style={[styles.flex, { backgroundColor: theme.background }]}>
      <StatusBar style={isDark ? "light" : "dark"} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: theme.background },
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="onboarding" />
        <Stack.Screen name="lock" />
        <Stack.Screen name="auth" options={{ presentation: "modal" }} />
        <Stack.Screen name="vault" />
        <Stack.Screen name="movement-editor" options={{ presentation: "modal" }} />
      </Stack>

      {appLocked && (
        <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: theme.background }]}>
          <Text style={[styles.lockTitle, { color: theme.foreground }]}>Ducat</Text>
          <Pressable
            style={[styles.primaryButton, { backgroundColor: theme.primary }]}
            onPress={() => void unlockBiometricApp()}
          >
            <Text style={{ color: theme.primaryForeground, fontWeight: "700" }}>{strings.unlock}</Text>
          </Pressable>
        </View>
      )}

      {obscured && <BlurView intensity={70} tint={isDark ? "dark" : "light"} style={StyleSheet.absoluteFill} />}
    </View>
  );
}

export default function RootLayout() {
  return (
    <DucatProvider>
      <RootNavigator />
    </DucatProvider>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 16 },
  lockTitle: { fontSize: 28, fontWeight: "800" },
  primaryButton: { paddingHorizontal: 28, paddingVertical: 14, borderRadius: 14 },
});
