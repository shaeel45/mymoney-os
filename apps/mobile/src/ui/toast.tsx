import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';
import { colors, fonts, radius, shadow, space } from './theme';

export type ToastKind = 'success' | 'error' | 'info';

export interface ToastItem {
  id: number;
  kind: ToastKind;
  title: string;
  message?: string;
}

interface ToastState {
  toasts: ToastItem[];
  push(item: Omit<ToastItem, 'id'>): void;
  dismiss(id: number): void;
}

const DURATION: Record<ToastKind, number> = { success: 3200, info: 4200, error: 5500 };
const MAX_VISIBLE = 3;
let nextId = 1;
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function clearTimer(id: number) {
  const timer = timers.get(id);
  if (timer) {
    clearTimeout(timer);
    timers.delete(id);
  }
}

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  push(item) {
    const current = get().toasts;
    // The same message firing from several requests at once only needs one toast.
    if (current.some((t) => t.kind === item.kind && t.title === item.title && t.message === item.message)) return;
    const id = nextId++;
    const toasts = [...current, { ...item, id }].slice(-MAX_VISIBLE);
    const dropped = current.slice(0, Math.max(0, current.length + 1 - MAX_VISIBLE));
    dropped.forEach((t) => clearTimer(t.id));
    set({ toasts });
    timers.set(id, setTimeout(() => get().dismiss(id), DURATION[item.kind]));
  },
  dismiss(id) {
    clearTimer(id);
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
  },
}));

export const toast = {
  success: (title: string, message?: string) => useToastStore.getState().push({ kind: 'success', title, message }),
  error: (title: string, message?: string) => useToastStore.getState().push({ kind: 'error', title, message }),
  info: (title: string, message?: string) => useToastStore.getState().push({ kind: 'info', title, message }),
  dismiss: (id: number) => useToastStore.getState().dismiss(id),
};

const ICON: Record<ToastKind, { name: 'checkmark-circle' | 'alert-circle' | 'information-circle'; color: string }> = {
  success: { name: 'checkmark-circle', color: colors.accent },
  error: { name: 'alert-circle', color: colors.danger },
  info: { name: 'information-circle', color: colors.info },
};

function ToastCard({ item, onDismiss }: { item: ToastItem; onDismiss: () => void }) {
  const appear = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(appear, { toValue: 1, useNativeDriver: true, damping: 18, stiffness: 190, mass: 0.8 }).start();
  }, [appear]);
  const icon = ICON[item.kind];
  const accent = item.kind === 'success' ? colors.accent : item.kind === 'error' ? colors.danger : colors.info;
  const tint = item.kind === 'success' ? colors.accentSoft : item.kind === 'error' ? colors.dangerSoft : colors.infoSoft;
  const border = item.kind === 'success' ? colors.accentBorder : item.kind === 'error' ? colors.dangerBorder : 'rgba(124,184,255,0.34)';

  return (
    <Animated.View
      style={[
        s.toastWrap,
        {
          opacity: appear,
          transform: [{ translateY: appear.interpolate({ inputRange: [0, 1], outputRange: [-18, 0] }) }, { scale: appear.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }],
        },
      ]}
    >
      <Pressable
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        onPress={onDismiss}
        style={[s.toast, { borderColor: border }]}
      >
        <View style={[s.iconWrap, { backgroundColor: tint }]}>
          <Ionicons name={icon.name} size={18} color={icon.color} />
        </View>
        <View style={s.textWrap}>
          <Text style={s.title} numberOfLines={1}>{item.title}</Text>
          {item.message ? <Text style={s.message} numberOfLines={3}>{item.message}</Text> : null}
        </View>
        <View style={[s.dot, { backgroundColor: accent }]} />
      </Pressable>
    </Animated.View>
  );
}

/** Rendered once at the root, above every screen. */
export function ToastHost() {
  const insets = useSafeAreaInsets();
  const toasts = useToastStore((state) => state.toasts);
  const dismiss = useToastStore((state) => state.dismiss);
  if (!toasts.length) return null;
  return (
    <View pointerEvents="box-none" style={[s.host, { top: insets.top + space.s }]}>
      {toasts.map((item) => (
        <ToastCard key={item.id} item={item} onDismiss={() => dismiss(item.id)} />
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  host: {
    position: 'absolute',
    left: space.l,
    right: space.l,
    zIndex: 1000,
    elevation: 1000,
    gap: space.s,
  },
  toastWrap: { width: '100%' },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: space.m,
    paddingVertical: space.m,
    ...shadow.toast,
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textWrap: { flex: 1, gap: 2 },
  title: { color: colors.text, fontSize: 14, fontWeight: fonts.semibold, letterSpacing: -0.1 },
  message: { color: colors.muted, fontSize: 12.5, lineHeight: 17 },
  dot: { width: 6, height: 6, borderRadius: 3, opacity: 0.9 },
});
