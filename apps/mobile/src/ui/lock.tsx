import * as LocalAuthentication from 'expo-local-authentication';
import { useCallback, useEffect, useRef } from 'react';
import { AppState, Modal, StyleSheet, View } from 'react-native';
import { syncCaptured } from '../lib/capture';
import { queue } from '../lib/client';
import { scheduleReminders } from '../lib/reminders';
import { useSession } from '../lib/session';
import { Body, Button, Title } from './components';
import { colors, space } from './theme';

const GRACE_MS = 60_000;

/** Hides everything until the phone's fingerprint, face or screen lock is confirmed. */
export function LockGate() {
  const { locked, lockEnabled, tokens, setLocked } = useSession();
  const leftAt = useRef<number | null>(null);

  const unlock = useCallback(async () => {
    const level = await LocalAuthentication.getEnrolledLevelAsync();
    // A phone with no screen lock has nothing to check against.
    if (level === LocalAuthentication.SecurityLevel.NONE) return setLocked(false);
    const result = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock MyMoney OS' });
    if (result.success) setLocked(false);
  }, [setLocked]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') leftAt.current = Date.now();
      if (state !== 'active') return;
      const { lockEnabled: on, tokens: signedIn } = useSession.getState();
      if (on && signedIn && leftAt.current && Date.now() - leftAt.current > GRACE_MS) setLocked(true);
      leftAt.current = null;
      if (signedIn) void queue.flush().then(syncCaptured).then(() => scheduleReminders()).catch(() => {});
    });
    return () => sub.remove();
  }, [setLocked]);

  const visible = Boolean(locked && lockEnabled && tokens);
  useEffect(() => {
    if (visible) void unlock();
  }, [visible, unlock]);

  return (
    <Modal visible={visible} animationType="none" onRequestClose={() => {}}>
      <View style={s.lock}>
        <Title>MyMoney OS is locked</Title>
        <Body muted>Confirm it is you to continue.</Body>
        <Button title="Unlock" onPress={() => void unlock()} />
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({ lock: { flex: 1, backgroundColor: colors.bg, justifyContent: 'center', padding: space.xl, gap: space.l } });
