import { useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import {
  addMonths,
  computeTotals,
  cycleMonth,
  cycleRange,
  formatVisibleMoney,
  projectMonthEnd,
  ruleNextDate,
  todayDateKey,
  type YearMonth,
} from "@ducat/core";
import { useDucat } from "../../src/context/DucatContext.js";
import { CATEGORY_ICONS } from "../../src/theme/tokens.js";

export default function OverviewTab() {
  const {
    state,
    cloud,
    options,
    theme,
    strings,
    locale,
    updateOptions,
    recordRecurringOccurrence,
    syncCloud,
  } = useDucat();
  const router = useRouter();
  const ledger = state.status === "open" ? state.ledger : null;
  const today = todayDateKey();

  const [month, setMonth] = useState<YearMonth>(() =>
    cycleMonth(today, ledger?.preferences.monthStartDay ?? 1),
  );
  const [refreshing, setRefreshing] = useState(false);

  const period = useMemo(
    () => cycleRange(month, ledger?.preferences.monthStartDay ?? 1),
    [ledger?.preferences.monthStartDay, month],
  );

  const periodMovements = useMemo(() => {
    if (!ledger) return [];
    return ledger.movements
      .filter((m) => m.dateKey >= period.start && m.dateKey <= period.end)
      .sort((a, b) => b.dateKey.localeCompare(a.dateKey) || b.id.localeCompare(a.id));
  }, [ledger, period.end, period.start]);

  if (!ledger) return null;

  const totals = computeTotals(periodMovements);
  const projection = projectMonthEnd(ledger, period, today);
  const dueRules = ledger.recurring.filter(
    (r) => r.mode === "confirm" && !r.paused && ruleNextDate(r) <= today && r.nextIndex < 10_000,
  );

  const monthLabel = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(
    new Date(Date.UTC(month.year, month.month - 1, 1)),
  );

  const onRefresh = async () => {
    if (cloud.status !== "signedIn") return;
    setRefreshing(true);
    try {
      await syncCloud();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.background }}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />}
    >
      <View style={styles.monthBar}>
        <Pressable
          style={[styles.iconButton, { backgroundColor: theme.card }]}
          onPress={() => setMonth((m) => addMonths(m, -1))}
        >
          <Ionicons name="chevron-back" size={20} color={theme.foreground} />
        </Pressable>
        <Text style={[styles.monthTitle, { color: theme.foreground }]}>{monthLabel}</Text>
        <View style={styles.rightControls}>
          <Pressable
            style={[styles.iconButton, { backgroundColor: theme.card }]}
            onPress={() => void updateOptions({ masked: !options.masked })}
          >
            <Ionicons name={options.masked ? "eye-off" : "eye"} size={18} color={theme.foreground} />
          </Pressable>
          <Pressable
            style={[styles.iconButton, { backgroundColor: theme.card }]}
            onPress={() => setMonth((m) => addMonths(m, 1))}
          >
            <Ionicons name="chevron-forward" size={20} color={theme.foreground} />
          </Pressable>
        </View>
      </View>

      <View style={[styles.heroCard, { backgroundColor: theme.hero }]}>
        <Text style={[styles.heroLabel, { color: theme.heroMuted }]}>{strings.balance}</Text>
        <Text style={[styles.heroAmount, { color: theme.heroForeground }]}>
          {formatVisibleMoney(totals.balance, ledger.currency, locale, options.masked)}
        </Text>
        <View style={styles.heroSplit}>
          <View style={styles.heroPill}>
            <Text style={[styles.pillLabel, { color: theme.heroMuted }]}>{strings.income}</Text>
            <Text style={[styles.pillValue, { color: theme.heroForeground }]}>
              {formatVisibleMoney(totals.income, ledger.currency, locale, options.masked)}
            </Text>
          </View>
          <View style={styles.heroPill}>
            <Text style={[styles.pillLabel, { color: theme.heroMuted }]}>{strings.expense}</Text>
            <Text style={[styles.pillValue, { color: theme.heroForeground }]}>
              {formatVisibleMoney(totals.expenses, ledger.currency, locale, options.masked)}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.quickActions}>
        <Pressable
          style={[styles.actionBtn, { backgroundColor: theme.card, borderColor: theme.border }]}
          onPress={() => router.push({ pathname: "/movement-editor", params: { type: "expense" } })}
        >
          <Ionicons name="remove-circle" size={20} color={theme.foreground} />
          <Text style={[styles.actionText, { color: theme.foreground }]}>{strings.expense}</Text>
        </Pressable>
        <Pressable
          style={[styles.actionBtn, { backgroundColor: theme.card, borderColor: theme.border }]}
          onPress={() => router.push({ pathname: "/movement-editor", params: { type: "income" } })}
        >
          <Ionicons name="add-circle" size={20} color={theme.income} />
          <Text style={[styles.actionText, { color: theme.income }]}>{strings.income}</Text>
        </Pressable>
      </View>

      {projection && (
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.sectionCaption, { color: theme.mutedForeground }]}>{strings.forecast}</Text>
          <Text style={[styles.forecastValue, { color: projection.balance >= 0 ? theme.income : theme.foreground }]}>
            {formatVisibleMoney(projection.balance, ledger.currency, locale, options.masked)}
          </Text>
        </View>
      )}

      {dueRules.length > 0 && (
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.sectionTitle, { color: theme.foreground }]}>{strings.recurring}</Text>
          {dueRules.map((rule) => (
            <View key={rule.id} style={styles.dueRow}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.foreground, fontWeight: "600" }}>{rule.description}</Text>
                <Text style={{ color: theme.mutedForeground, fontSize: 12 }}>
                  {ruleNextDate(rule)} · {formatVisibleMoney(rule.amountMinor, rule.currency, locale, options.masked)}
                </Text>
              </View>
              <Pressable
                style={[styles.smallBtn, { backgroundColor: theme.primary }]}
                onPress={() => void recordRecurringOccurrence(rule.id, rule.nextIndex)}
              >
                <Text style={{ color: theme.primaryForeground, fontWeight: "700", fontSize: 12 }}>
                  {strings.recurringRecord}
                </Text>
              </Pressable>
            </View>
          ))}
        </View>
      )}

      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Text style={[styles.sectionTitle, { color: theme.foreground }]}>{strings.recentTransactions}</Text>
        {periodMovements.length === 0 ? (
          <Text style={{ color: theme.mutedForeground, paddingVertical: 12 }}>{strings.emptyTransactions}</Text>
        ) : (
          periodMovements.slice(0, 8).map((m) => {
            const iconName = (CATEGORY_ICONS[m.category] ?? "grid") as keyof typeof Ionicons.glyphMap;
            const signed = m.type === "expense" ? -m.amountMinor : m.amountMinor;
            return (
              <Pressable
                key={m.id}
                style={styles.moveRow}
                onPress={() => router.push({ pathname: "/movement-editor", params: { id: m.id } })}
              >
                <View style={[styles.catIcon, { backgroundColor: theme.secondarySurface }]}>
                  <Ionicons name={iconName} size={18} color={m.type === "income" ? theme.income : theme.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={{ color: theme.foreground, fontWeight: "600" }}>
                    {m.description}
                  </Text>
                  <Text style={{ color: theme.mutedForeground, fontSize: 12 }}>
                    {(strings.categories[m.category] ?? m.category)} · {m.dateKey}
                  </Text>
                </View>
                <Text style={{ color: m.type === "income" ? theme.income : theme.foreground, fontWeight: "700" }}>
                  {formatVisibleMoney(signed, m.currency, locale, options.masked)}
                </Text>
              </Pressable>
            );
          })
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14 },
  monthBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  monthTitle: { fontSize: 17, fontWeight: "700", textTransform: "capitalize" },
  rightControls: { flexDirection: "row", gap: 8 },
  iconButton: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  heroCard: { padding: 20, borderRadius: 20, gap: 14 },
  heroLabel: { fontSize: 14, fontWeight: "600" },
  heroAmount: { fontSize: 34, fontWeight: "800" },
  heroSplit: { flexDirection: "row", gap: 10 },
  heroPill: { flex: 1, backgroundColor: "rgba(255,255,255,0.14)", padding: 12, borderRadius: 12, gap: 4 },
  pillLabel: { fontSize: 12, fontWeight: "600" },
  pillValue: { fontSize: 16, fontWeight: "700" },
  quickActions: { flexDirection: "row", gap: 10 },
  actionBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 13, borderRadius: 14, borderWidth: 1 },
  actionText: { fontSize: 15, fontWeight: "700" },
  card: { padding: 16, borderRadius: 18, borderWidth: 1, gap: 12 },
  sectionCaption: { fontSize: 12, fontWeight: "600" },
  sectionTitle: { fontSize: 16, fontWeight: "700" },
  forecastValue: { fontSize: 22, fontWeight: "800" },
  dueRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  smallBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  moveRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 6 },
  catIcon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
});
