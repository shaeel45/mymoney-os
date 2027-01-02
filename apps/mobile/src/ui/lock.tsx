import * as LocalAuthentication from 'expo-local-authentication';
import { useCallback, useEffect, useRef } from 'react';
import { AppState, Modal, StyleSheet, Text, View } from 'react-native';
import { syncCaptured } from '../lib/capture';
import { queue } from '../lib/client';
import { scheduleReminders } from '../lib/reminders';
import { useSession } from '../lib/session';
import { BrandMark, Button, Caption, IconBadge } from './components';
import { colors, fonts, space } from './theme';
import { toast } from './toast';

const GRACE_MS = 60_000;

/** Hides everything until the phone's fingerprint, face or screen lock is confirmed. */
export function LockGate() {
  const { locked, lockEnabled, tokens, setLocked } = useSession();
  const leftAt = useRef<number | null>(null);

  const unlock = useCallback(async () => {
    try {
      const level = await LocalAuthentication.getEnrolledLevelAsync();
      // A phone with no screen lock has nothing to check against.
      if (level === LocalAuthentication.SecurityLevel.NONE) return setLocked(false);
      const result = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock MyMoney OS' });
      if (result.success) setLocked(false);
      else toast.info('Still locked', 'Confirm it is you to open your books.');
    } catch (e) {
      toast.error('Unlock not available', (e as Error).message);
    }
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
        <View style={s.glow} />
        <View style={s.markWrap}>
          <BrandMark size={64} />
        </View>
        <View style={s.copy}>
          <Text style={s.title}>MyMoney OS is locked</Text>
          <Caption style={{ textAlign: 'center' }}>Your books stay hidden until you confirm it is you.</Caption>
        </View>
        <View style={s.iconRow}>
          <IconBadge name="finger-print-outline" tone="accent" size={44} />
        </View>
        <Button title="Unlock" icon="lock-open-outline" onPress={() => void unlock()} style={{ alignSelf: 'stretch' }} />
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  lock: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: space.xxl, gap: space.xl },
  glow: { position: 'absolute', width: 280, height: 280, borderRadius: 140, backgroundColor: colors.accentSoft, opacity: 0.5, top: '18%' },
  markWrap: { padding: space.s, borderRadius: 32, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  copy: { alignItems: 'center', gap: space.s, maxWidth: 300 },
  title: { color: colors.text, fontSize: 22, fontWeight: fonts.bold, letterSpacing: -0.4, textAlign: 'center' },
  iconRow: { flexDirection: 'row', gap: space.m },
});
