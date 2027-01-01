import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Fab } from '../../ui/components';
import { colors, fonts } from '../../ui/theme';

const TABS = [
  { name: 'index', title: 'Home', icon: 'home', iconOutline: 'home-outline' },
  { name: 'activity', title: 'Activity', icon: 'receipt', iconOutline: 'receipt-outline' },
  { name: 'accounts', title: 'Accounts', icon: 'wallet', iconOutline: 'wallet-outline' },
  { name: 'wealth', title: 'Wealth', icon: 'trending-up', iconOutline: 'trending-up-outline' },
  { name: 'reports', title: 'Reports', icon: 'stats-chart', iconOutline: 'stats-chart-outline' },
] as const;

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const barHeight = 62 + Math.max(insets.bottom, 8);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Tabs
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: colors.bg },
          tabBarStyle: {
            backgroundColor: colors.bgSoft,
            borderTopColor: colors.border,
            borderTopWidth: StyleSheet.hairlineWidth,
            height: barHeight,
            paddingTop: 8,
            paddingBottom: Math.max(insets.bottom, 8),
          },
          tabBarActiveTintColor: colors.accent,
          tabBarInactiveTintColor: colors.faint,
          tabBarLabelStyle: { fontSize: 11, fontWeight: fonts.semibold, letterSpacing: 0.1, marginTop: 1 },
          tabBarItemStyle: { paddingVertical: 2 },
        }}
      >
        {TABS.map((t) => (
          <Tabs.Screen
            key={t.name}
            name={t.name}
            options={{
              title: t.title,
              tabBarIcon: ({ color, focused }) => (
                <View style={[styles.iconPill, focused && styles.iconPillOn]}>
                  <Ionicons name={focused ? t.icon : t.iconOutline} color={color as string} size={20} />
                </View>
              ),
            }}
          />
        ))}
      </Tabs>
      <Fab onPress={() => router.push('/add')} style={{ bottom: barHeight + 18, right: 20 }} />
    </View>
  );
}

const styles = StyleSheet.create({
  iconPill: { width: 46, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  iconPillOn: { backgroundColor: colors.accentSoft },
});
