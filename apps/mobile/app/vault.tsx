import { useState } from "react";
import { Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useDucat } from "../src/context/DucatContext.js";

export default function VaultScreen() {
  const {
    cloud,
    theme,
    strings,
    saving,
    cloudError,
    beginVaultSetup,
    createVault,
    unlockVault,
    requestPairing,
    checkPairing,
    signOut,
  } = useDucat();

  const [credential, setCredential] = useState("");
  const [useRecovery, setUseRecovery] = useState(true);

  if (cloud.status !== "access") return null;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.title, { color: theme.foreground }]}>
          {cloud.account ? strings.vaultUnlock : strings.vaultSetup}
        </Text>
        <Text style={{ color: theme.mutedForeground }}>{cloud.user.email}</Text>

        {!cloud.account ? (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            {cloud.recoveryCode ? (
              <>
                <Text style={[styles.label, { color: theme.foreground }]}>{strings.recoveryCode}</Text>
                <Text selectable style={[styles.mono, { color: theme.primary }]}>{cloud.recoveryCode}</Text>
                <Pressable
                  style={[styles.primaryButton, { backgroundColor: theme.primary }]}
                  disabled={saving}
                  onPress={() => void createVault()}
                >
                  <Text style={{ color: theme.primaryForeground, fontWeight: "700" }}>{strings.save}</Text>
                </Pressable>
              </>
            ) : (
              <Pressable
                style={[styles.primaryButton, { backgroundColor: theme.primary }]}
                onPress={beginVaultSetup}
              >
                <Text style={{ color: theme.primaryForeground, fontWeight: "700" }}>{strings.vaultSetup}</Text>
              </Pressable>
            )}
          </View>
        ) : (
          <>
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <Text style={[styles.label, { color: theme.foreground }]}>{strings.requestPairing}</Text>
              {cloud.pairingCode ? (
                <View style={styles.row}>
                  <Text style={[styles.pairingCode, { color: theme.primary }]}>{cloud.pairingCode}</Text>
                  <Pressable
                    style={[styles.primaryButton, { backgroundColor: theme.primary, paddingHorizontal: 20 }]}
                    onPress={() => void checkPairing()}
                  >
                    <Text style={{ color: theme.primaryForeground, fontWeight: "700" }}>{strings.unlock}</Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable
                  style={[styles.secondaryButton, { borderColor: theme.border }]}
                  onPress={() => void requestPairing()}
                >
                  <Text style={{ color: theme.foreground, fontWeight: "600" }}>{strings.requestPairing}</Text>
                </Pressable>
              )}
            </View>

            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
              {cloud.account.keys.v === 1 && (
                <View style={styles.row}>
                  <Pressable onPress={() => setUseRecovery(false)}>
                    <Text style={{ color: !useRecovery ? theme.primary : theme.mutedForeground, fontWeight: "700" }}>
                      {strings.passphrase}
                    </Text>
                  </Pressable>
                  <Pressable onPress={() => setUseRecovery(true)}>
                    <Text style={{ color: useRecovery ? theme.primary : theme.mutedForeground, fontWeight: "700" }}>
                      {strings.recoveryCode}
                    </Text>
                  </Pressable>
                </View>
              )}
              <TextInput
                value={credential}
                onChangeText={setCredential}
                secureTextEntry={!useRecovery}
                autoCapitalize="none"
                placeholder={useRecovery ? strings.recoveryCode : strings.passphrase}
                placeholderTextColor={theme.mutedForeground}
                style={[styles.input, { color: theme.foreground, borderColor: theme.border }]}
              />
              <Pressable
                style={[styles.primaryButton, { backgroundColor: theme.primary, opacity: credential ? 1 : 0.5 }]}
                disabled={!credential || saving}
                onPress={() => void unlockVault(credential, useRecovery)}
              >
                <Text style={{ color: theme.primaryForeground, fontWeight: "700" }}>{strings.unlock}</Text>
              </Pressable>
            </View>
          </>
        )}

        {cloudError && <Text style={{ color: theme.destructive }}>{cloudError}</Text>}

        <Pressable onPress={() => void signOut()} style={styles.signOut}>
          <Text style={{ color: theme.destructive, fontWeight: "600" }}>{strings.signOut}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 20, gap: 16 },
  title: { fontSize: 26, fontWeight: "800" },
  card: { padding: 16, borderRadius: 16, borderWidth: 1, gap: 12 },
  label: { fontSize: 15, fontWeight: "700" },
  mono: { fontFamily: "Courier", fontSize: 14, fontWeight: "700" },
  pairingCode: { fontSize: 32, fontWeight: "800", letterSpacing: 4 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  input: { borderWidth: 1, borderRadius: 12, padding: 12, fontSize: 15 },
  primaryButton: { paddingVertical: 14, borderRadius: 12, alignItems: "center" },
  secondaryButton: { paddingVertical: 14, borderRadius: 12, alignItems: "center", borderWidth: 1 },
  signOut: { alignItems: "center", paddingVertical: 12 },
});
