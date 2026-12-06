import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import * as Crypto from "expo-crypto";
import {
  cycleMonth,
  cycleRange,
  formatVisibleMoney,
  parseAmountMinor,
  ruleNextDate,
  todayDateKey,
  type Frequency,
  type MovementType,
} from "@ducat/core";
import { useDucat } from "../../src/context/DucatContext.js";

export default function PlanTab() {
  const {
    state,
    options,
    theme,
    strings,
    locale,
    saveRecurring,
    recordRecurringOccurrence,
    skipRecurringOccurrence,
    togglePauseRecurring,
    saveBudgets,
  } = useDucat();

  const [addingRule, setAddingRule] = useState(false);
  const [desc, setDesc] = useState("");
  const [amount, setAmount] = useState("");
  const [type, setType] = useState<MovementType>("expense");
  const [frequency, setFrequency] = useState<Frequency>("monthly");
  const [budgetCat, setBudgetCat] = useState("supermercato");
  const [budgetAmount, setBudgetAmount] = useState("");

  const ledger = state.status === "open" ? state.ledger : null;
  const today = todayDateKey();

  const spentByCategory = useMemo(() => {
    const map: Record<string, number> = {};
    if (!ledger) return map;
    const ym = cycleMonth(today, ledger.preferences.monthStartDay);
    const period = cycleRange(ym, ledger.preferences.monthStartDay);
    for (const m of ledger.movements) {
      if (m.type === "expense" && m.dateKey >= period.start && m.dateKey <= period.end) {
        map[m.category] = (map[m.category] ?? 0) + m.amountMinor;
      }
    }
    return map;
  }, [ledger, today]);

  if (!ledger) return null;

  const createRule = async () => {
    const minor = parseAmountMinor(amount, ledger.currency);
    if (!minor || !desc.trim()) return;
    await saveRecurring({
      id: Crypto.randomUUID(),
      type,
      amountMinor: minor,
      description: desc.trim(),
      category: type === "income" ? "stipendio" : "abbonamenti",
      currency: ledger.currency,
      anchorDateKey: today,
      frequency,
      mode: "confirm",
      nextIndex: 0,
      paused: false,
    });
    setDesc("");
    setAmount("");
    setAddingRule(false);
  };

  const addOrUpdateBudget = async () => {
    const minor = parseAmountMinor(budgetAmount, ledger.currency);
    if (!minor) return;
    await saveBudgets({ ...ledger.budgets, [budgetCat]: minor });
    setBudgetAmount("");
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: theme.background }} contentContainerStyle={styles.container}>
      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: theme.foreground }]}>{strings.recurring}</Text>
          <Pressable onPress={() => setAddingRule(!addingRule)}>
            <Text style={{ color: theme.primary, fontWeight: "700" }}>{strings.recurringNew}</Text>
          </Pressable>
        </View>

        {addingRule && (
          <View style={styles.inlineForm}>
            <TextInput
              value={desc}
              onChangeText={setDesc}
              placeholder={strings.description}
              placeholderTextColor={theme.mutedForeground}
              style={[styles.input, { color: theme.foreground, borderColor: theme.border }]}
            />
            <TextInput
              value={amount}
              onChangeText={setAmount}
              placeholder={strings.amount}
              placeholderTextColor={theme.mutedForeground}
              keyboardType="decimal-pad"
              style={[styles.input, { color: theme.foreground, borderColor: theme.border }]}
            />
            <View style={styles.row}>
              {(["expense", "income"] as const).map((t) => (
                <Pressable
                  key={t}
                  style={[styles.pill, { backgroundColor: type === t ? theme.primary : theme.secondarySurface }]}
                  onPress={() => setType(t)}
                >
                  <Text style={{ color: type === t ? theme.primaryForeground : theme.foreground, fontWeight: "600" }}>
                    {t === "expense" ? strings.expense : strings.income}
                  </Text>
                </Pressable>
              ))}
              {(["weekly", "monthly", "yearly"] as const).map((f) => (
                <Pressable
                  key={f}
                  style={[styles.pill, { backgroundColor: frequency === f ? theme.primary : theme.secondarySurface }]}
                  onPress={() => setFrequency(f)}
                >
                  <Text style={{ color: frequency === f ? theme.primaryForeground : theme.foreground, fontSize: 12 }}>
                    {f}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Pressable style={[styles.primaryBtn, { backgroundColor: theme.primary }]} onPress={() => void createRule()}>
              <Text style={{ color: theme.primaryForeground, fontWeight: "700" }}>{strings.save}</Text>
            </Pressable>
          </View>
        )}

        {ledger.recurring.length === 0 ? (
          <Text style={{ color: theme.mutedForeground }}>{strings.recurringEmpty}</Text>
        ) : (
          ledger.recurring.map((rule) => (
            <View key={rule.id} style={[styles.ruleItem, { borderTopColor: theme.border }]}>
              <View style={styles.sectionHeader}>
                <Text style={{ color: theme.foreground, fontWeight: "700" }}>{rule.description}</Text>
                <Text style={{ color: rule.type === "income" ? theme.income : theme.foreground, fontWeight: "700" }}>
                  {formatVisibleMoney(rule.amountMinor, rule.currency, locale, options.masked)}
                </Text>
              </View>
              <Text style={{ color: theme.mutedForeground, fontSize: 12 }}>
                {rule.frequency} · {ruleNextDate(rule)}
              </Text>
              <View style={styles.row}>
                {!rule.paused && rule.mode === "confirm" && ruleNextDate(rule) <= today && (
                  <Pressable
                    style={[styles.pill, { backgroundColor: theme.primary }]}
                    onPress={() => void recordRecurringOccurrence(rule.id, rule.nextIndex)}
                  >
                    <Text style={{ color: theme.primaryForeground, fontSize: 12, fontWeight: "700" }}>
                      {strings.recurringRecord}
                    </Text>
                  </Pressable>
                )}
                {!rule.paused && (
                  <Pressable
                    style={[styles.pill, { backgroundColor: theme.secondarySurface }]}
                    onPress={() => void skipRecurringOccurrence(rule.id)}
                  >
                    <Text style={{ color: theme.foreground, fontSize: 12 }}>{strings.recurringSkip}</Text>
                  </Pressable>
                )}
                <Pressable
                  style={[styles.pill, { backgroundColor: theme.secondarySurface }]}
                  onPress={() => void togglePauseRecurring(rule.id)}
                >
                  <Text style={{ color: theme.foreground, fontSize: 12 }}>
                    {rule.paused ? strings.recurringResume : strings.recurringPause}
                  </Text>
                </Pressable>
              </View>
            </View>
          ))
        )}
      </View>

      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Text style={[styles.sectionTitle, { color: theme.foreground }]}>{strings.budgets}</Text>
        {Object.entries(ledger.budgets).map(([cat, limit]) => {
          const spent = spentByCategory[cat] ?? 0;
          const pct = Math.min(1, spent / Math.max(limit, 1));
          const color = spent > limit ? theme.destructive : pct >= 0.8 ? theme.warning : theme.primary;
          return (
            <View key={cat} style={{ gap: 6 }}>
              <View style={styles.sectionHeader}>
                <Text style={{ color: theme.foreground, fontWeight: "600" }}>{strings.categories[cat] ?? cat}</Text>
                <Text style={{ color: theme.mutedForeground, fontSize: 12 }}>
                  {formatVisibleMoney(spent, ledger.currency, locale, options.masked)} /{" "}
                  {formatVisibleMoney(limit, ledger.currency, locale, options.masked)}
                </Text>
              </View>
              <View style={[styles.barTrack, { backgroundColor: theme.secondarySurface }]}>
                <View style={[styles.barFill, { width: `${Math.round(pct * 100)}%`, backgroundColor: color }]} />
              </View>
            </View>
          );
        })}

        <View style={styles.inlineForm}>
          <View style={styles.row}>
            {["supermercato", "alimentazione", "trasporti", "casa", "shopping"].map((cat) => (
              <Pressable
                key={cat}
                style={[styles.pill, { backgroundColor: budgetCat === cat ? theme.primary : theme.secondarySurface }]}
                onPress={() => setBudgetCat(cat)}
              >
                <Text style={{ color: budgetCat === cat ? theme.primaryForeground : theme.foreground, fontSize: 12 }}>
                  {strings.categories[cat] ?? cat}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.row}>
            <TextInput
              value={budgetAmount}
              onChangeText={setBudgetAmount}
              placeholder={`${strings.amount} (${ledger.currency})`}
              placeholderTextColor={theme.mutedForeground}
              keyboardType="decimal-pad"
              style={[styles.input, { flex: 1, color: theme.foreground, borderColor: theme.border }]}
            />
            <Pressable style={[styles.primaryBtn, { backgroundColor: theme.primary, paddingHorizontal: 18 }]} onPress={() => void addOrUpdateBudget()}>
              <Text style={{ color: theme.primaryForeground, fontWeight: "700" }}>{strings.save}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14 },
  card: { padding: 16, borderRadius: 18, borderWidth: 1, gap: 12 },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  sectionTitle: { fontSize: 17, fontWeight: "700" },
  inlineForm: { gap: 10, paddingTop: 6 },
  input: { borderWidth: 1, borderRadius: 10, padding: 10, fontSize: 15 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  pill: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10 },
  primaryBtn: { paddingVertical: 12, borderRadius: 10, alignItems: "center" },
  ruleItem: { borderTopWidth: 1, paddingTop: 10, gap: 6 },
  barTrack: { height: 8, borderRadius: 4, overflow: "hidden" },
  barFill: { height: 8, borderRadius: 4 },
});
