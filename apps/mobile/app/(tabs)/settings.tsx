import { useState } from "react";
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { useRouter } from "expo-router";
import {
  isValidLocalPasscode,
  SUPPORTED_CURRENCIES,
  SUPPORTED_LANGUAGES,
  type AppTheme,
} from "@ducat/core";
import { useDucat } from "../../src/context/DucatContext.js";

export default function SettingsTab() {
  const {
    state,
    cloud,
    options,
    theme,
    strings,
    cloudAvailable,
    updateOptions,
    setCurrency,
    updatePreferences,
    enableLocalProtection,
    removeLocalProtection,
    exportBackupFile,
    restoreBackupFromJson,
    importCsvText,
    syncCloud,
    signOut,
  } = useDucat();
  const router = useRouter();
  const [passcodeInput, setPasscodeInput] = useState("");
  const ledger = state.status === "open" ? state.ledger : null;
  const isProtected = state.status === "open" && state.protected;

  if (!ledger) return null;

  const pickBackup = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: "application/json" });
    if (res.canceled || !res.assets[0]) return;
    const raw = await new File(res.assets[0].uri).text();
    try {
      await restoreBackupFromJson(raw);
      Alert.alert("Ducat", strings.restoreBackup);
    } catch (err) {
      Alert.alert("Ducat", err instanceof Error ? err.message : "Invalid backup");
    }
  };

  const pickCsv = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: ["text/csv", "text/plain"] });
    if (res.canceled || !res.assets[0]) return;
    const raw = await new File(res.assets[0].uri).text();
    const summary = await importCsvText(raw);
    Alert.alert("Ducat", `+${summary.added} · ${summary.duplicates} dup · ${summary.skipped} skipped`);
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: theme.background }} contentContainerStyle={styles.container}>
      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Text style={[styles.sectionTitle, { color: theme.foreground }]}>Account</Text>
        {cloud.status === "signedIn" ? (
          <>
            <Text style={{ color: theme.foreground, fontWeight: "700" }}>{cloud.user.name || cloud.user.email}</Text>
            <Text style={{ color: theme.mutedForeground, fontSize: 13 }}>{cloud.user.email}</Text>
            <View style={styles.row}>
              <Pressable style={[styles.btn, { backgroundColor: theme.primary }]} onPress={() => void syncCloud()}>
                <Text style={{ color: theme.primaryForeground, fontWeight: "700" }}>{strings.syncNow}</Text>
              </Pressable>
              <Pressable style={[styles.btn, { backgroundColor: `${theme.destructive}18` }]} onPress={() => void signOut()}>
                <Text style={{ color: theme.destructive, fontWeight: "700" }}>{strings.signOut}</Text>
              </Pressable>
            </View>
          </>
        ) : cloudAvailable ? (
          <Pressable style={[styles.btn, { backgroundColor: theme.primary }]} onPress={() => router.push("/auth")}>
            <Text style={{ color: theme.primaryForeground, fontWeight: "700" }}>{strings.signIn}</Text>
          </Pressable>
        ) : (
          <Text style={{ color: theme.mutedForeground }}>{strings.localBadge}</Text>
        )}
      </View>

      {cloud.status === "guest" && (
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.sectionTitle, { color: theme.foreground }]}>{strings.protectionCode}</Text>
          <TextInput
            value={passcodeInput}
            onChangeText={setPasscodeInput}
            secureTextEntry
            placeholder={strings.protectionCode}
            placeholderTextColor={theme.mutedForeground}
            style={[styles.input, { color: theme.foreground, borderColor: theme.border }]}
          />
          <Pressable
            style={[
              styles.btn,
              {
                backgroundColor: isProtected ? `${theme.destructive}18` : theme.primary,
                opacity: (isProtected ? Boolean(passcodeInput) : isValidLocalPasscode(passcodeInput)) ? 1 : 0.5,
              },
            ]}
            disabled={isProtected ? !passcodeInput : !isValidLocalPasscode(passcodeInput)}
            onPress={async () => {
              if (isProtected) await removeLocalProtection(passcodeInput);
              else await enableLocalProtection(passcodeInput);
              setPasscodeInput("");
            }}
          >
            <Text style={{ color: isProtected ? theme.destructive : theme.primaryForeground, fontWeight: "700" }}>
              {isProtected ? strings.delete : strings.save}
            </Text>
          </Pressable>
        </View>
      )}

      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Text style={[styles.sectionTitle, { color: theme.foreground }]}>{strings.currency}</Text>
        <View style={styles.wrapRow}>
          {SUPPORTED_CURRENCIES.slice(0, 8).map((code) => (
            <Pressable
              key={code}
              style={[styles.chip, { backgroundColor: ledger.currency === code ? theme.primary : theme.secondarySurface }]}
              onPress={() => void setCurrency(code)}
            >
              <Text style={{ color: ledger.currency === code ? theme.primaryForeground : theme.foreground, fontWeight: "600" }}>
                {code}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={[styles.subLabel, { color: theme.mutedForeground }]}>{strings.monthStart}: {ledger.preferences.monthStartDay}</Text>
        <View style={styles.wrapRow}>
          {[1, 5, 10, 15, 20, 25, 27].map((day) => (
            <Pressable
              key={day}
              style={[
                styles.chip,
                { backgroundColor: ledger.preferences.monthStartDay === day ? theme.primary : theme.secondarySurface },
              ]}
              onPress={() => void updatePreferences((p) => ({ ...p, monthStartDay: day }))}
            >
              <Text style={{ color: ledger.preferences.monthStartDay === day ? theme.primaryForeground : theme.foreground }}>
                {day}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Text style={[styles.sectionTitle, { color: theme.foreground }]}>{strings.appearance}</Text>
        <View style={styles.row}>
          {(["system", "light", "dark"] as AppTheme[]).map((t) => (
            <Pressable
              key={t}
              style={[styles.chip, { backgroundColor: options.theme === t ? theme.primary : theme.secondarySurface }]}
              onPress={() => void updateOptions({ theme: t })}
            >
              <Text style={{ color: options.theme === t ? theme.primaryForeground : theme.foreground, fontWeight: "600" }}>
                {t === "system" ? strings.themeSystem : t === "light" ? strings.themeLight : strings.themeDark}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={[styles.subLabel, { color: theme.mutedForeground }]}>{strings.language}</Text>
        <View style={styles.wrapRow}>
          {SUPPORTED_LANGUAGES.map((lang) => (
            <Pressable
              key={lang.code}
              style={[styles.chip, { backgroundColor: options.language === lang.code ? theme.primary : theme.secondarySurface }]}
              onPress={() => void updateOptions({ language: lang.code })}
            >
              <Text style={{ color: options.language === lang.code ? theme.primaryForeground : theme.foreground, fontSize: 12 }}>
                {lang.nativeName}
              </Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.switchRow}>
          <Text style={{ color: theme.foreground }}>{strings.hideAmounts}</Text>
          <Switch value={options.masked} onValueChange={(masked) => void updateOptions({ masked })} />
        </View>
        <View style={styles.switchRow}>
          <Text style={{ color: theme.foreground }}>{strings.biometricLock}</Text>
          <Switch value={options.biometric} onValueChange={(biometric) => void updateOptions({ biometric })} />
        </View>
        <View style={styles.switchRow}>
          <Text style={{ color: theme.foreground }}>{strings.reminders}</Text>
          <Switch value={options.reminders} onValueChange={(reminders) => void updateOptions({ reminders })} />
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Text style={[styles.sectionTitle, { color: theme.foreground }]}>{strings.fullBackup}</Text>
        <View style={styles.wrapRow}>
          <Pressable style={[styles.btn, { backgroundColor: theme.primary }]} onPress={() => void exportBackupFile()}>
            <Text style={{ color: theme.primaryForeground, fontWeight: "700" }}>{strings.fullBackup}</Text>
          </Pressable>
          <Pressable style={[styles.btn, { backgroundColor: theme.secondarySurface }]} onPress={() => void pickBackup()}>
            <Text style={{ color: theme.foreground, fontWeight: "600" }}>{strings.restoreBackup}</Text>
          </Pressable>
          <Pressable style={[styles.btn, { backgroundColor: theme.secondarySurface }]} onPress={() => void pickCsv()}>
            <Text style={{ color: theme.foreground, fontWeight: "600" }}>{strings.importCsv}</Text>
          </Pressable>
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Pressable onPress={() => void Linking.openURL("https://ducatapp.com/privacy")}>
          <Text style={{ color: theme.primary, fontWeight: "600" }}>{strings.privacyPolicy}</Text>
        </Pressable>
        <Pressable onPress={() => void Linking.openURL("https://ducatapp.com/terms")}>
          <Text style={{ color: theme.primary, fontWeight: "600" }}>{strings.termsOfUse}</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14 },
  card: { padding: 16, borderRadius: 18, borderWidth: 1, gap: 12 },
  sectionTitle: { fontSize: 16, fontWeight: "700" },
  subLabel: { fontSize: 13, fontWeight: "600" },
  row: { flexDirection: "row", gap: 8 },
  wrapRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10 },
  btn: { paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12, alignItems: "center" },
  input: { borderWidth: 1, borderRadius: 10, padding: 10, fontSize: 15 },
  switchRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
});
