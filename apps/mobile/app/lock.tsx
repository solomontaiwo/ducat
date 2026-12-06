import { useState } from "react";
import { Pressable, SafeAreaView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useDucat } from "../src/context/DucatContext.js";

export default function LockScreen() {
  const { theme, strings, unlockLocal } = useDucat();
  const [code, setCode] = useState("");
  const [failed, setFailed] = useState(false);

  const handleUnlock = async () => {
    setFailed(false);
    const ok = await unlockLocal(code);
    if (!ok) setFailed(true);
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={styles.body}>
        <Ionicons name="lock-closed" size={48} color={theme.primary} />
        <Text style={[styles.title, { color: theme.foreground }]}>{strings.protectionCode}</Text>
        <TextInput
          value={code}
          onChangeText={setCode}
          secureTextEntry
          placeholder={strings.protectionCode}
          placeholderTextColor={theme.mutedForeground}
          style={[styles.input, { backgroundColor: theme.card, color: theme.foreground, borderColor: theme.border }]}
          onSubmitEditing={() => void handleUnlock()}
        />
        {failed && <Text style={{ color: theme.destructive }}>{strings.wrongCode}</Text>}
        <Pressable
          style={[styles.button, { backgroundColor: theme.primary, opacity: code ? 1 : 0.5 }]}
          disabled={!code}
          onPress={() => void handleUnlock()}
        >
          <Text style={[styles.buttonText, { color: theme.primaryForeground }]}>{strings.unlock}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, justifyContent: "center" },
  body: { gap: 16, alignItems: "center" },
  title: { fontSize: 22, fontWeight: "700" },
  input: { width: "100%", borderWidth: 1, borderRadius: 14, padding: 14, fontSize: 16 },
  button: { width: "100%", borderRadius: 14, paddingVertical: 15, alignItems: "center" },
  buttonText: { fontSize: 16, fontWeight: "700" },
});
