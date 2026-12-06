import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import {
  addMonths,
  computeTotals,
  cycleMonth,
  cycleRange,
  daysBetween,
  formatVisibleMoney,
  todayDateKey,
} from "@ducat/core";
import { useDucat } from "../../src/context/DucatContext.js";

export default function InsightsTab() {
  const { state, options, theme, strings, locale, exportCsvFile } = useDucat();
  const [mode, setMode] = useState<"month" | "year">("month");
  const ledger = state.status === "open" ? state.ledger : null;
  const today = todayDateKey();

  const currentYm = cycleMonth(today, ledger?.preferences.monthStartDay ?? 1);
  const activeRange = useMemo(() => {
    if (mode === "year") {
      return { start: `${currentYm.year}-01-01`, end: `${currentYm.year}-12-31` };
    }
    return cycleRange(currentYm, ledger?.preferences.monthStartDay ?? 1);
  }, [currentYm, ledger?.preferences.monthStartDay, mode]);

  if (!ledger) return null;

  const activeMoves = ledger.movements.filter(
    (m) => m.dateKey >= activeRange.start && m.dateKey <= activeRange.end,
  );
  const totals = computeTotals(activeMoves);

  const elapsedDays = Math.max(1, daysBetween(activeRange.start, today < activeRange.end ? today : activeRange.end) + 1);
  const dailyAvg = Math.round(totals.expenses / elapsedDays);

  const trend = [-5, -4, -3, -2, -1, 0].map((offset) => {
    const ym = addMonths(currentYm, offset);
    const range = cycleRange(ym, ledger.preferences.monthStartDay);
    const t = computeTotals(ledger.movements.filter((m) => m.dateKey >= range.start && m.dateKey <= range.end));
    const label = new Intl.DateTimeFormat(locale, { month: "short" }).format(new Date(Date.UTC(ym.year, ym.month - 1, 1)));
    return { key: `${ym.year}-${ym.month}`, label, income: t.income, expenses: t.expenses };
  });
  const maxTrend = Math.max(1, ...trend.flatMap((t) => [t.income, t.expenses]));

  const categoryMap = new Map<string, number>();
  for (const m of activeMoves) {
    if (m.type === "expense") categoryMap.set(m.category, (categoryMap.get(m.category) ?? 0) + m.amountMinor);
  }
  const categories = Array.from(categoryMap.entries()).sort((a, b) => b[1] - a[1]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: theme.background }} contentContainerStyle={styles.container}>
      <View style={[styles.segmented, { backgroundColor: theme.secondarySurface }]}>
        {(["month", "year"] as const).map((opt) => (
          <Pressable
            key={opt}
            style={[styles.segment, mode === opt && { backgroundColor: theme.card }]}
            onPress={() => setMode(opt)}
          >
            <Text style={{ color: mode === opt ? theme.foreground : theme.mutedForeground, fontWeight: "700" }}>
              {opt === "month" ? strings.insightsMonth : strings.insightsYear}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.metricRow}>
        <View style={[styles.metricCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={{ color: theme.mutedForeground, fontSize: 12 }}>{strings.income}</Text>
          <Text style={{ color: theme.income, fontSize: 18, fontWeight: "800" }}>
            {formatVisibleMoney(totals.income, ledger.currency, locale, options.masked)}
          </Text>
        </View>
        <View style={[styles.metricCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={{ color: theme.mutedForeground, fontSize: 12 }}>{strings.expense}</Text>
          <Text style={{ color: theme.foreground, fontSize: 18, fontWeight: "800" }}>
            {formatVisibleMoney(totals.expenses, ledger.currency, locale, options.masked)}
          </Text>
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Text style={{ color: theme.mutedForeground, fontSize: 12 }}>{strings.insightsDailyAvg}</Text>
        <Text style={{ color: theme.primary, fontSize: 20, fontWeight: "800" }}>
          {formatVisibleMoney(dailyAvg, ledger.currency, locale, options.masked)}
        </Text>
      </View>

      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Text style={[styles.sectionTitle, { color: theme.foreground }]}>{strings.insightsTrend}</Text>
        <View style={styles.chartRow}>
          {trend.map((col) => (
            <View key={col.key} style={styles.chartCol}>
              <View style={styles.barsGroup}>
                <View
                  style={[
                    styles.bar,
                    {
                      height: options.masked ? 4 : Math.max(4, Math.round((col.income / maxTrend) * 110)),
                      backgroundColor: theme.income,
                    },
                  ]}
                />
                <View
                  style={[
                    styles.bar,
                    {
                      height: options.masked ? 4 : Math.max(4, Math.round((col.expenses / maxTrend) * 110)),
                      backgroundColor: theme.chartExpense,
                    },
                  ]}
                />
              </View>
              <Text style={{ color: theme.mutedForeground, fontSize: 11 }}>{col.label}</Text>
            </View>
          ))}
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Text style={[styles.sectionTitle, { color: theme.foreground }]}>{strings.insightsCategories}</Text>
        {categories.length === 0 ? (
          <Text style={{ color: theme.mutedForeground }}>{strings.emptyTransactions}</Text>
        ) : (
          categories.map(([cat, minor]) => {
            const pct = Math.round((minor / Math.max(totals.expenses, 1)) * 100);
            return (
              <View key={cat} style={styles.catRow}>
                <Text style={{ color: theme.foreground, fontWeight: "600", flex: 1 }}>
                  {strings.categories[cat] ?? cat}
                </Text>
                <Text style={{ color: theme.mutedForeground, fontSize: 12 }}>{pct}%</Text>
                <Text style={{ color: theme.foreground, fontWeight: "700" }}>
                  {formatVisibleMoney(minor, ledger.currency, locale, options.masked)}
                </Text>
              </View>
            );
          })
        )}
      </View>

      <Pressable
        style={[styles.exportBtn, { backgroundColor: theme.primary }]}
        onPress={() => void exportCsvFile(activeMoves, `${mode}-${currentYm.year}-${currentYm.month}`)}
      >
        <Text style={{ color: theme.primaryForeground, fontWeight: "700" }}>{strings.exportCsv}</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14 },
  segmented: { flexDirection: "row", padding: 4, borderRadius: 14, gap: 4 },
  segment: { flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: "center" },
  metricRow: { flexDirection: "row", gap: 10 },
  metricCard: { flex: 1, padding: 14, borderRadius: 16, borderWidth: 1, gap: 6 },
  card: { padding: 16, borderRadius: 18, borderWidth: 1, gap: 12 },
  sectionTitle: { fontSize: 16, fontWeight: "700" },
  chartRow: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", height: 140, paddingTop: 12 },
  chartCol: { alignItems: "center", gap: 6, flex: 1 },
  barsGroup: { flexDirection: "row", alignItems: "flex-end", gap: 3, height: 112 },
  bar: { width: 10, borderRadius: 4 },
  catRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  exportBtn: { paddingVertical: 15, borderRadius: 14, alignItems: "center" },
});
