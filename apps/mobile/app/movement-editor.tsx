import { useMemo, useState } from "react";
import { Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Crypto from "expo-crypto";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  categoriesForType,
  formatMoney,
  parseAmountExpression,
  plainMajorString,
  todayDateKey,
  type MovementType,
} from "@ducat/core";
import { useDucat } from "../src/context/DucatContext.js";
import { CATEGORY_ICONS } from "../src/theme/tokens.js";

export default function MovementEditorScreen() {
  const { state, theme, strings, locale, saveMovement, deleteMovement } = useDucat();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string; type?: string }>();

  const ledger = state.status === "open" ? state.ledger : null;
  const existing = useMemo(
    () => (params.id && ledger ? ledger.movements.find((m) => m.id === params.id) ?? null : null),
    [ledger, params.id],
  );

  const initialType: MovementType = existing?.type ?? (params.type === "income" ? "income" : "expense");
  const [type, setType] = useState<MovementType>(initialType);
  const [amountText, setAmountText] = useState(
    existing ? plainMajorString(existing.amountMinor, existing.currency) : "",
  );
  const [description, setDescription] = useState(existing?.description ?? "");
  const [category, setCategory] = useState(
    existing?.category ?? (initialType === "income" ? "stipendio" : "supermercato"),
  );
  const [dateKey, setDateKey] = useState(existing?.dateKey ?? todayDateKey());

  if (!ledger) return null;

  const parsedAmount = parseAmountExpression(amountText, ledger.currency);
  const categories = categoriesForType(type, ledger.preferences);
  const canSave = parsedAmount !== null && description.trim().length > 0;

  const handleSave = async () => {
    if (!parsedAmount || !description.trim()) return;
    const id = existing?.id ?? `${ledger.owner}_${Crypto.randomUUID()}`;
    await saveMovement({
      id,
      type,
      amountMinor: parsedAmount,
      description: description.trim(),
      dateKey,
      category,
      currency: existing?.currency ?? ledger.currency,
    });
    router.back();
  };

  const handleDelete = async () => {
    if (!existing) return;
    await deleteMovement(existing);
    router.back();
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()}>
          <Text style={{ color: theme.mutedForeground, fontSize: 16 }}>{strings.cancel}</Text>
        </Pressable>
        <Text style={[styles.title, { color: theme.foreground }]}>
          {existing ? strings.editTransaction : strings.addTransaction}
        </Text>
        <Pressable disabled={!canSave} onPress={() => void handleSave()}>
          <Text style={{ color: canSave ? theme.primary : theme.mutedForeground, fontSize: 16, fontWeight: "700" }}>
            {strings.save}
          </Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        <View style={[styles.segmented, { backgroundColor: theme.secondarySurface }]}>
          {(["expense", "income"] as const).map((option) => (
            <Pressable
              key={option}
              style={[styles.segment, type === option && { backgroundColor: theme.card }]}
              onPress={() => {
                setType(option);
                const valid = categoriesForType(option, ledger.preferences);
                if (!valid.some((c) => c.id === category)) setCategory(valid[0]?.id ?? "altro");
              }}
            >
              <Text style={{ color: type === option ? theme.foreground : theme.mutedForeground, fontWeight: "700" }}>
                {option === "expense" ? strings.expense : strings.income}
              </Text>
            </Pressable>
          ))}
        </View>

        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.label, { color: theme.mutedForeground }]}>{strings.amount} ({ledger.currency})</Text>
          <TextInput
            value={amountText}
            onChangeText={setAmountText}
            placeholder="0.00"
            placeholderTextColor={theme.mutedForeground}
            keyboardType="numbers-and-punctuation"
            style={[styles.amountInput, { color: theme.foreground }]}
          />
          {parsedAmount !== null && /[+\-−*×/÷()]/.test(amountText) && (
            <Text style={{ color: theme.primary, fontWeight: "600" }}>
              = {formatMoney(parsedAmount, ledger.currency, locale)}
            </Text>
          )}
          <View style={styles.quickRow}>
            {ledger.preferences.quickAmounts.map((quick) => (
              <Pressable
                key={quick}
                style={[styles.quickChip, { backgroundColor: theme.secondarySurface }]}
                onPress={() => {
                  const next = (parsedAmount ?? 0) + quick * 100;
                  setAmountText(plainMajorString(next, ledger.currency));
                }}
              >
                <Text style={{ color: theme.foreground, fontWeight: "600" }}>+{quick}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <TextInput
            value={description}
            onChangeText={setDescription}
            placeholder={strings.description}
            placeholderTextColor={theme.mutedForeground}
            style={[styles.input, { color: theme.foreground, borderColor: theme.border }]}
          />
          <TextInput
            value={dateKey}
            onChangeText={setDateKey}
            placeholder="YYYY-MM-DD"
            placeholderTextColor={theme.mutedForeground}
            style={[styles.input, { color: theme.foreground, borderColor: theme.border }]}
          />
        </View>

        <View style={styles.grid}>
          {categories.map((cat) => {
            const selected = cat.id === category;
            const iconName = (CATEGORY_ICONS[cat.id] ?? "grid") as keyof typeof Ionicons.glyphMap;
            return (
              <Pressable
                key={cat.id}
                style={[
                  styles.catChip,
                  {
                    backgroundColor: selected ? `${theme.primary}20` : theme.card,
                    borderColor: selected ? theme.primary : theme.border,
                  },
                ]}
                onPress={() => setCategory(cat.id)}
              >
                <Ionicons name={iconName} size={20} color={selected ? theme.primary : theme.foreground} />
                <Text
                  numberOfLines={1}
                  style={{ color: selected ? theme.primary : theme.foreground, fontSize: 12, fontWeight: "600" }}
                >
                  {strings.categories[cat.id] ?? cat.id}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {existing && (
          <Pressable
            style={[styles.deleteButton, { backgroundColor: `${theme.destructive}18` }]}
            onPress={() => void handleDelete()}
          >
            <Text style={{ color: theme.destructive, fontWeight: "700" }}>{strings.delete}</Text>
          </Pressable>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 16 },
  title: { fontSize: 17, fontWeight: "700" },
  body: { padding: 16, gap: 16 },
  segmented: { flexDirection: "row", padding: 4, borderRadius: 14, gap: 4 },
  segment: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: "center" },
  card: { padding: 16, borderRadius: 16, borderWidth: 1, gap: 12 },
  label: { fontSize: 13, fontWeight: "600" },
  amountInput: { fontSize: 32, fontWeight: "800" },
  quickRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  quickChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10 },
  input: { borderBottomWidth: 1, paddingVertical: 10, fontSize: 16 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  catChip: { width: "31%", paddingVertical: 12, paddingHorizontal: 8, borderRadius: 14, borderWidth: 1, alignItems: "center", gap: 6 },
  deleteButton: { paddingVertical: 14, borderRadius: 14, alignItems: "center" },
});
