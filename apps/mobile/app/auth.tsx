import { useState } from "react";
import { Pressable, SafeAreaView, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { useDucat } from "../src/context/DucatContext.js";

export default function AuthModal() {
  const { theme, strings, saving, cloudError, signIn, signUp } = useDucat();
  const router = useRouter();
  const [isRegister, setIsRegister] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const submit = async () => {
    try {
      if (isRegister) await signUp(email, password, name);
      else await signIn(email, password);
      router.back();
    } catch {
      // error is displayed from cloudError
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: theme.foreground }]}>
          {isRegister ? strings.createAccount : strings.signIn}
        </Text>
        <Pressable onPress={() => router.back()}>
          <Text style={{ color: theme.primary, fontWeight: "600" }}>{strings.cancel}</Text>
        </Pressable>
      </View>

      <View style={styles.toggleRow}>
        <Pressable
          style={[styles.toggleBtn, !isRegister && { backgroundColor: theme.primary }]}
          onPress={() => setIsRegister(false)}
        >
          <Text style={{ color: !isRegister ? theme.primaryForeground : theme.foreground, fontWeight: "600" }}>
            {strings.signIn}
          </Text>
        </Pressable>
        <Pressable
          style={[styles.toggleBtn, isRegister && { backgroundColor: theme.primary }]}
          onPress={() => setIsRegister(true)}
        >
          <Text style={{ color: isRegister ? theme.primaryForeground : theme.foreground, fontWeight: "600" }}>
            {strings.createAccount}
          </Text>
        </Pressable>
      </View>

      <View style={styles.form}>
        {isRegister && (
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder={strings.name}
            placeholderTextColor={theme.mutedForeground}
            style={[styles.input, { backgroundColor: theme.card, color: theme.foreground, borderColor: theme.border }]}
          />
        )}
        <TextInput
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          placeholder={strings.email}
          placeholderTextColor={theme.mutedForeground}
          style={[styles.input, { backgroundColor: theme.card, color: theme.foreground, borderColor: theme.border }]}
        />
        <TextInput
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          placeholder={strings.password}
          placeholderTextColor={theme.mutedForeground}
          style={[styles.input, { backgroundColor: theme.card, color: theme.foreground, borderColor: theme.border }]}
        />
        {cloudError && <Text style={{ color: theme.destructive }}>{cloudError}</Text>}
        <Pressable
          style={[styles.submit, { backgroundColor: theme.primary, opacity: saving || !email || password.length < 8 ? 0.5 : 1 }]}
          disabled={saving || !email || password.length < 8}
          onPress={() => void submit()}
        >
          <Text style={{ color: theme.primaryForeground, fontWeight: "700", fontSize: 16 }}>
            {isRegister ? strings.createAccount : strings.signIn}
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 20, gap: 20 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  title: { fontSize: 22, fontWeight: "800" },
  toggleRow: { flexDirection: "row", gap: 8 },
  toggleBtn: { flex: 1, paddingVertical: 10, borderRadius: 12, alignItems: "center" },
  form: { gap: 12 },
  input: { borderWidth: 1, borderRadius: 14, padding: 14, fontSize: 16 },
  submit: { borderRadius: 14, paddingVertical: 15, alignItems: "center", marginTop: 6 },
});
