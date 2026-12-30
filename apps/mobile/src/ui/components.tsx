import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import {
  ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
  type TextInputProps,
} from 'react-native';
import { formatMoney } from '../lib/money';
import { colors, space } from './theme';

export function Screen({ children, onRefresh, refreshing }: { children: ReactNode; onRefresh?: () => void; refreshing?: boolean }) {
  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={s.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={onRefresh && <RefreshControl refreshing={Boolean(refreshing)} onRefresh={onRefresh} tintColor={colors.accent} />}
    >
      {children}
    </ScrollView>
  );
}

export const Card = ({ children }: { children: ReactNode }) => <View style={s.card}>{children}</View>;
export const Title = ({ children }: { children: ReactNode }) => <Text style={s.title}>{children}</Text>;
export const Body = ({ children, muted }: { children: ReactNode; muted?: boolean }) => (
  <Text style={[s.body, muted && s.muted]}>{children}</Text>
);

export function Money({ value, size = 16, tone }: { value: string; size?: number; tone?: 'good' | 'bad' }) {
  const color = tone === 'good' ? colors.accent : tone === 'bad' ? colors.danger : colors.text;
  return <Text style={{ color, fontSize: size, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{formatMoney(value)}</Text>;
}

export function Row({ label, detail, right, onPress }: { label: string; detail?: string; right?: ReactNode; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [s.row, pressed && s.pressed]}>
      <View style={s.grow}>
        <Text style={s.body} numberOfLines={1}>{label}</Text>
        {detail ? <Text style={s.detail} numberOfLines={1}>{detail}</Text> : null}
      </View>
      {right}
    </Pressable>
  );
}

export function Button({ title, onPress, kind = 'primary', busy, disabled }: {
  title: string; onPress: () => void; kind?: 'primary' | 'secondary' | 'danger'; busy?: boolean; disabled?: boolean;
}) {
  const off = busy || disabled;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={off}
      style={({ pressed }) => [s.button, s[kind], (pressed || off) && s.pressed]}
    >
      {busy ? <ActivityIndicator color={colors.text} /> : (
        <Text style={[s.buttonText, kind === 'primary' && { color: colors.onAccent }]}>{title}</Text>
      )}
    </Pressable>
  );
}

export function Field({ label, error, ...input }: TextInputProps & { label: string; error?: string }) {
  return (
    <View style={s.field}>
      <Text style={s.detail}>{label}</Text>
      <TextInput accessibilityLabel={label} placeholderTextColor={colors.muted} {...input} style={[s.input, input.style]} />
      {error ? <Text style={s.error}>{error}</Text> : null}
    </View>
  );
}

export function Chips<T extends string>({ label, options, value, onChange, error }: {
  label?: string; options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; error?: string;
}) {
  return (
    <View style={s.field}>
      {label ? <Text style={s.detail}>{label}</Text> : null}
      <View style={s.chips}>
        {options.map((o) => (
          <Pressable
            key={o.value}
            accessibilityRole="button"
            accessibilityState={{ selected: o.value === value }}
            onPress={() => onChange(o.value)}
            style={[s.chip, o.value === value && s.chipOn]}
          >
            <Text style={[s.body, o.value === value && { color: colors.onAccent }]}>{o.label}</Text>
          </Pressable>
        ))}
      </View>
      {error ? <Text style={s.error}>{error}</Text> : null}
    </View>
  );
}

/** Loading and failure states for server data. */
export function Status({ loading, error, onRetry }: { loading?: boolean; error?: Error | null; onRetry?: () => void }) {
  if (error) {
    return (
      <Card>
        <Text style={s.error}>{error.message}</Text>
        {onRetry && <Button title="Try again" kind="secondary" onPress={onRetry} />}
      </Card>
    );
  }
  return loading ? <ActivityIndicator color={colors.accent} /> : null;
}

export function Fab({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Add transaction" onPress={onPress} style={s.fab}>
      <Ionicons name="add" size={30} color={colors.onAccent} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.l, gap: space.m, paddingBottom: 96 },
  card: { backgroundColor: colors.surface, borderRadius: 16, padding: space.l, gap: space.s },
  title: { color: colors.text, fontSize: 17, fontWeight: '700' },
  body: { color: colors.text, fontSize: 15 },
  muted: { color: colors.muted },
  detail: { color: colors.muted, fontSize: 13 },
  error: { color: colors.danger, fontSize: 13 },
  grow: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 48 },
  pressed: { opacity: 0.6 },
  button: { minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.l },
  primary: { backgroundColor: colors.accent },
  secondary: { backgroundColor: colors.raised },
  danger: { backgroundColor: '#7F1D1D' },
  buttonText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  field: { gap: 6 },
  input: { backgroundColor: colors.raised, color: colors.text, borderRadius: 12, paddingHorizontal: space.m, minHeight: 48, fontSize: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  chip: { backgroundColor: colors.raised, borderRadius: 20, paddingHorizontal: space.l, minHeight: 40, justifyContent: 'center' },
  chipOn: { backgroundColor: colors.accent },
  fab: {
    position: 'absolute', right: 20, bottom: 20, width: 60, height: 60, borderRadius: 30,
    backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', elevation: 6,
  },
});
