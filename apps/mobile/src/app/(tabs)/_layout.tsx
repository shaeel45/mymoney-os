import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Fab } from '../../ui/components';
import { colors } from '../../ui/theme';

const TABS = [
  { name: 'index', title: 'Home', icon: 'home' },
  { name: 'activity', title: 'Activity', icon: 'list' },
  { name: 'accounts', title: 'Accounts', icon: 'wallet' },
  { name: 'wealth', title: 'Wealth', icon: 'trending-up' },
  { name: 'reports', title: 'Reports', icon: 'bar-chart' },
] as const;

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1 }}>
      <Tabs
        screenOptions={{
          headerStyle: { backgroundColor: colors.bg },
          headerTintColor: colors.text,
          headerShadowVisible: false,
          sceneStyle: { backgroundColor: colors.bg },
          tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
          tabBarActiveTintColor: colors.accent,
          tabBarInactiveTintColor: colors.muted,
          headerRight: () => (
            <Pressable accessibilityLabel="Settings" onPress={() => router.push('/settings')} style={{ padding: 12 }}>
              <Ionicons name="settings-outline" size={22} color={colors.text} />
            </Pressable>
          ),
        }}
      >
        {TABS.map((t) => (
          <Tabs.Screen
            key={t.name}
            name={t.name}
            options={{ title: t.title, tabBarIcon: ({ color, size }) => <Ionicons name={t.icon} color={color as string} size={size} /> }}
          />
        ))}
      </Tabs>
      <View pointerEvents="box-none" style={{ position: 'absolute', right: 0, bottom: 52 + insets.bottom, width: 100, height: 100 }}>
        <Fab onPress={() => router.push('/add')} />
      </View>
    </View>
  );
}
