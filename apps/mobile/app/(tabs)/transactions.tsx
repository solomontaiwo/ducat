import { useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { filterMovements, formatVisibleMoney, type MovementType } from "@ducat/core";
import { useDucat } from "../../src/context/DucatContext.js";
import { CATEGORY_ICONS } from "../../src/theme/tokens.js";

export default function TransactionsTab() {
  const { state, options, theme, strings, locale, undoMovement, undoDelete } = useDucat();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<MovementType | null>(null);

  const ledger = state.status === "open" ? state.ledger : null;

  const items = useMemo(() => {
    if (!ledger) return [];
    return filterMovements(
      ledger.movements,
      query,
      { type: typeFilter },
      (catId) => strings.categories[catId] ?? catId,
    );
  }, [ledger, query, strings.categories, typeFilter]);

  if (!ledger) return null;

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={styles.searchBox}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={strings.searchPlaceholder}
          placeholderTextColor={theme.mutedForeground}
          style={[styles.input, { backgroundColor: theme.card, color: theme.foreground, borderColor: theme.border }]}
        />
        <View style={styles.filterRow}>
          {([null, "expense", "income"] as const).map((opt) => {
            const active = typeFilter === opt;
            const label = opt === null ? strings.transactions : opt === "expense" ? strings.expense : strings.income;
            return (
              <Pressable
                key={opt ?? "all"}
                style={[
                  styles.chip,
                  { backgroundColor: active ? theme.primary : theme.card, borderColor: theme.border },
                ]}
                onPress={() => setTypeFilter(opt)}
              >
                <Text style={{ color: active ? theme.primaryForeground : theme.foreground, fontWeight: "600", fontSize: 13 }}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <Text style={[styles.empty, { color: theme.mutedForeground }]}>
            {query || typeFilter ? strings.noSearchResults : strings.emptyTransactions}
          </Text>
        }
        renderItem={({ item }) => {
          const iconName = (CATEGORY_ICONS[item.category] ?? "grid") as keyof typeof Ionicons.glyphMap;
          const signed = item.type === "expense" ? -item.amountMinor : item.amountMinor;
          return (
            <Pressable
              style={[styles.row, { backgroundColor: theme.card, borderColor: theme.border }]}
              onPress={() => router.push({ pathname: "/movement-editor", params: { id: item.id } })}
            >
              <View style={[styles.catIcon, { backgroundColor: theme.secondarySurface }]}>
                <Ionicons name={iconName} size={18} color={item.type === "income" ? theme.income : theme.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ color: theme.foreground, fontWeight: "600" }}>
                  {item.description}
                </Text>
                <Text style={{ color: theme.mutedForeground, fontSize: 12 }}>
                  {(strings.categories[item.category] ?? item.category)} · {item.dateKey}
                </Text>
              </View>
              <Text style={{ color: item.type === "income" ? theme.income : theme.foreground, fontWeight: "700" }}>
                {formatVisibleMoney(signed, item.currency, locale, options.masked)}
              </Text>
            </Pressable>
          );
        }}
      />

      {undoMovement && (
        <View style={[styles.undoBar, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={{ color: theme.foreground }}>{strings.deletedNotice}</Text>
          <Pressable onPress={() => void undoDelete()}>
            <Text style={{ color: theme.primary, fontWeight: "700" }}>{strings.undo}</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  searchBox: { padding: 16, gap: 10 },
  input: { borderWidth: 1, borderRadius: 12, padding: 12, fontSize: 15 },
  filterRow: { flexDirection: "row", gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 18, borderWidth: 1 },
  list: { paddingHorizontal: 16, paddingBottom: 24, gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 14, borderWidth: 1 },
  catIcon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  empty: { textAlign: "center", paddingTop: 48, fontSize: 15 },
  undoBar: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 16,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
});
