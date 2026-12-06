import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useDucat } from "../../src/context/DucatContext.js";

function tabIcon(name: keyof typeof Ionicons.glyphMap) {
  return ({ color, size }: { color: unknown; size: number }) => (
    <Ionicons name={name} size={size} color={typeof color === "string" ? color : undefined} />
  );
}

export default function TabsLayout() {
  const { theme, strings } = useDucat();

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: theme.background },
        headerTintColor: theme.foreground,
        headerShadowVisible: false,
        tabBarActiveTintColor: theme.primary,
        tabBarInactiveTintColor: theme.mutedForeground,
        tabBarStyle: {
          backgroundColor: theme.card,
          borderTopColor: theme.border,
        },
      }}
    >
      <Tabs.Screen name="index" options={{ title: strings.dashboard, tabBarIcon: tabIcon("home") }} />
      <Tabs.Screen name="transactions" options={{ title: strings.transactions, tabBarIcon: tabIcon("list") }} />
      <Tabs.Screen name="plan" options={{ title: strings.plan, tabBarIcon: tabIcon("calendar") }} />
      <Tabs.Screen name="insights" options={{ title: strings.insights, tabBarIcon: tabIcon("bar-chart") }} />
      <Tabs.Screen name="settings" options={{ title: strings.settings, tabBarIcon: tabIcon("person-circle") }} />
    </Tabs>
  );
}
