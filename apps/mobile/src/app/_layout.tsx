import { QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { queryClient, queue } from '../lib/client';
import { useSession } from '../lib/session';
import { syncCaptured } from '../lib/capture';
import { scheduleReminders } from '../lib/reminders';
import { LockGate } from '../ui/lock';
import { colors } from '../ui/theme';
import { ToastHost } from '../ui/toast';

export default function RootLayout() {
  const { ready, tokens, load } = useSession();

  useEffect(() => {
    void load().then(() => queue.refresh()).then(() => {
      if (useSession.getState().tokens) void queue.flush().then(syncCaptured).then(() => scheduleReminders()).catch(() => {});
    });
  }, [load]);

  if (!ready) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center' }}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  const signedIn = Boolean(tokens);
  return (
    <QueryClientProvider client={queryClient}>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.bg },
          headerTintColor: colors.text,
          headerTitleStyle: { fontSize: 17, fontWeight: '700' },
          headerShadowVisible: false,
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: colors.bg },
          animation: 'slide_from_right',
        }}
      >
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="add" options={{ title: 'New entry', presentation: 'modal' }} />
          <Stack.Screen name="transaction/[id]" options={{ title: 'Transaction' }} />
          <Stack.Screen name="account/[id]" options={{ title: 'Account' }} />
          <Stack.Screen name="new-account" options={{ title: 'New account', presentation: 'modal' }} />
          <Stack.Screen name="settings" options={{ title: 'Settings' }} />
          <Stack.Screen name="reconcile/[id]" options={{ title: 'Reconcile' }} />
          <Stack.Screen name="check" options={{ title: 'Check my books' }} />
          <Stack.Screen name="budgets" options={{ title: 'Budgets' }} />
          <Stack.Screen name="imports" options={{ title: 'Import statement' }} />
          <Stack.Screen name="inbox" options={{ title: 'Review inbox' }} />
          <Stack.Screen name="automation" options={{ title: 'Automation' }} />
          <Stack.Screen name="assistant" options={{ title: 'Assistant' }} />
          <Stack.Screen name="import/[id]" options={{ title: 'Review import' }} />
          <Stack.Screen name="recurring" options={{ title: 'Bills and salary' }} />
          <Stack.Screen name="create" options={{ title: 'New', presentation: 'modal' }} />
          <Stack.Screen name="investment/[id]" options={{ title: 'Investment' }} />
          <Stack.Screen name="committee/[id]" options={{ title: 'Committee' }} />
          <Stack.Screen name="person/[id]" options={{ title: 'Person' }} />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="login" options={{ headerShown: false }} />
        </Stack.Protected>
      </Stack>
      <ToastHost />
      <LockGate />
    </QueryClientProvider>
  );
}
