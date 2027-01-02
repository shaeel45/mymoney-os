import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatMoney } from '../lib/money';
import { colors, fonts, radius, shadow, space } from './theme';

export type IoniconName = ComponentProps<typeof Ionicons>['name'];

/** Scrollable screen with pull-to-refresh and keyboard avoidance, so the focused field always stays visible. */
export function Screen({
  children,
  onRefresh,
  refreshing,
  topInset,
  keyboard = true,
  contentStyle,
  scrollEnabled = true,
}: {
  children: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  topInset?: boolean;
  keyboard?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  scrollEnabled?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const content = (
    <ScrollView
      style={s.screen}
      contentContainerStyle={[
        s.content,
        {
          paddingTop: (topInset ? insets.top : 0) + space.l,
          paddingBottom: Math.max(insets.bottom, space.l) + (topInset ? 84 : 24),
        },
        contentStyle,
      ]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
      scrollEnabled={scrollEnabled}
      refreshControl={
        onRefresh ? (
          <RefreshControl refreshing={Boolean(refreshing)} onRefresh={onRefresh} tintColor={colors.accent} colors={[colors.accent]} progressBackgroundColor={colors.raised} />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  );
  if (!keyboard) return <View style={s.screen}>{content}</View>;
  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      {content}
    </KeyboardAvoidingView>
  );
}

export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.32, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: colors.onAccent, fontSize: size * 0.5, fontWeight: fonts.bold, letterSpacing: -0.5 }}>M</Text>
    </View>
  );
}

/** The in-screen title row for tab screens (which hide the native header for a cleaner look). */
export function PageHeader({ title, subtitle, right, brand }: { title: string; subtitle?: string; right?: ReactNode; brand?: boolean }) {
  return (
    <View style={s.pageHeader}>
      <View style={s.pageTitleWrap}>
        {brand ? (
          <View style={s.brandRow}>
            <BrandMark size={30} />
            <Text style={s.pageTitle} numberOfLines={1}>{title}</Text>
          </View>
        ) : (
          <Text style={s.pageTitle} numberOfLines={1}>{title}</Text>
        )}
        {subtitle ? <Text style={s.pageSubtitle} numberOfLines={2}>{subtitle}</Text> : null}
      </View>
      {right ? <View style={s.pageHeaderRight}>{right}</View> : null}
    </View>
  );
}

export const Card = ({
  children,
  style,
  onPress,
  padded = true,
  tone = 'default',
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  padded?: boolean;
  tone?: 'default' | 'accent' | 'danger' | 'warn';
}) => {
  const toneStyle =
    tone === 'accent' ? { borderColor: colors.accentBorder } : tone === 'danger' ? { borderColor: colors.dangerBorder } : tone === 'warn' ? { borderColor: colors.warnBorder } : null;
  const base = [s.card, padded && s.cardPadded, toneStyle, style];
  if (!onPress) return <View style={base}>{children}</View>;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [base, pressed && s.pressed]}>
      {children}
    </Pressable>
  );
};

export const Title = ({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) => (
  <Text style={[s.title, style]}>{children}</Text>
);
export const Body = ({ children, muted, style, numberOfLines }: { children: ReactNode; muted?: boolean; style?: StyleProp<TextStyle>; numberOfLines?: number }) => (
  <Text numberOfLines={numberOfLines} style={[s.body, muted && s.muted, style]}>{children}</Text>
);
export const Caption = ({ children, muted = true, style }: { children: ReactNode; muted?: boolean; style?: StyleProp<TextStyle> }) => (
  <Text style={[s.caption, muted ? s.muted : { color: colors.textDim }, style]}>{children}</Text>
);

export function SectionHeader({ title, detail, actionLabel, onAction }: { title: string; detail?: string; actionLabel?: string; onAction?: () => void }) {
  return (
    <View style={s.sectionHeader}>
      <View style={{ flex: 1 }}>
        <Text style={s.title}>{title}</Text>
        {detail ? <Text style={s.caption}>{detail}</Text> : null}
      </View>
      {actionLabel && onAction ? (
        <Pressable onPress={onAction} hitSlop={10} accessibilityRole="button" style={({ pressed }) => pressed && s.pressed}>
          <Text style={s.link}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Money({ value, size = 16, tone, weight = fonts.semibold, style }: { value: string; size?: number; tone?: 'good' | 'bad'; weight?: string; style?: StyleProp<TextStyle> }) {
  const color = tone === 'good' ? colors.accent : tone === 'bad' ? colors.danger : colors.text;
  return (
    <Text style={[{ color, fontSize: size, fontWeight: weight as TextStyle['fontWeight'], fontVariant: ['tabular-nums'], letterSpacing: -0.2 }, style]}>
      {formatMoney(value)}
    </Text>
  );
}

export function IconBadge({ name, tone = 'neutral', size = 36 }: { name: IoniconName; tone?: 'neutral' | 'accent' | 'danger' | 'warn' | 'info'; size?: number }) {
  const bg =
    tone === 'accent' ? colors.accentSoft : tone === 'danger' ? colors.dangerSoft : tone === 'warn' ? colors.warnSoft : tone === 'info' ? colors.infoSoft : colors.raised;
  const fg = tone === 'accent' ? colors.accent : tone === 'danger' ? colors.danger : tone === 'warn' ? colors.warn : tone === 'info' ? colors.info : colors.textDim;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={name} size={size * 0.48} color={fg} />
    </View>
  );
}

export function IconButton({ name, onPress, label, tone = 'default' }: { name: IoniconName; onPress: () => void; label: string; tone?: 'default' | 'accent' }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [s.iconButton, tone === 'accent' && { backgroundColor: colors.accent, borderColor: colors.accent }, pressed && s.pressed]}
    >
      <Ionicons name={name} size={20} color={tone === 'accent' ? colors.onAccent : colors.textDim} />
    </Pressable>
  );
}

export function Row({
  label,
  detail,
  right,
  onPress,
  leading,
  chevron,
  style,
  destructive,
}: {
  label: string;
  detail?: string;
  right?: ReactNode;
  onPress?: () => void;
  leading?: ReactNode;
  chevron?: boolean;
  style?: StyleProp<ViewStyle>;
  destructive?: boolean;
}) {
  const inner = (
    <>
      {leading}
      <View style={s.grow}>
        <Text style={[s.rowLabel, destructive && { color: colors.danger }]} numberOfLines={1}>{label}</Text>
        {detail ? <Text style={s.rowDetail} numberOfLines={2}>{detail}</Text> : null}
      </View>
      {right}
      {chevron && onPress ? <Ionicons name="chevron-forward" size={16} color={colors.faint} /> : null}
    </>
  );
  if (!onPress) return <View style={[s.row, style]}>{inner}</View>;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.row, style, pressed && s.pressed]}>{inner}</Pressable>
  );
}

export function Button({
  title,
  onPress,
  kind = 'primary',
  busy,
  disabled,
  icon,
  style,
  compact,
}: {
  title: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger' | 'ghost';
  busy?: boolean;
  disabled?: boolean;
  icon?: IoniconName;
  style?: StyleProp<ViewStyle>;
  compact?: boolean;
}) {
  const off = busy || disabled;
  const fg = kind === 'primary' ? colors.onAccent : kind === 'danger' ? colors.danger : kind === 'ghost' ? colors.accent : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: Boolean(off), busy: Boolean(busy) }}
      onPress={onPress}
      disabled={off}
      style={({ pressed }) => [
        s.button,
        compact && s.buttonCompact,
        s[kind],
        (pressed || off) && (pressed ? s.pressed : s.disabled),
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={compact ? 18 : 20} color={fg} /> : null}
          <Text style={[s.buttonText, compact && s.buttonTextCompact, { color: fg }]}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

export function Field({
  label,
  error,
  hint,
  leadingIcon,
  ...input
}: TextInputProps & { label: string; error?: string; hint?: string; leadingIcon?: IoniconName }) {
  const [focused, setFocused] = useState(false);
  const multiline = Boolean(input.multiline);
  return (
    <View style={s.field}>
      <Text style={s.fieldLabel}>{label}</Text>
      <View style={[s.inputWrap, focused && s.inputWrapFocused, error ? s.inputWrapError : null, multiline && s.inputWrapMultiline]}>
        {leadingIcon ? <Ionicons name={leadingIcon} size={18} color={focused ? colors.accent : colors.faint} style={{ marginRight: space.s }} /> : null}
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={colors.faint}
          selectionColor={colors.accent}
          {...input}
          onFocus={(e) => { setFocused(true); input.onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); input.onBlur?.(e); }}
          style={[s.input, multiline && s.inputMultiline, input.style]}
        />
      </View>
      {error ? <Text style={s.error}>{error}</Text> : hint ? <Text style={s.hint}>{hint}</Text> : null}
    </View>
  );
}

export function Chips<T extends string>({
  label,
  options,
  value,
  onChange,
  error,
  horizontal,
}: {
  label?: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  error?: string;
  horizontal?: boolean;
}) {
  const items = options.map((o) => {
    const on = o.value === value;
    return (
      <Pressable
        key={o.value}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        onPress={() => onChange(o.value)}
        style={({ pressed }) => [s.chip, on && s.chipOn, pressed && s.pressed]}
      >
        <Text style={[s.chipText, on && s.chipTextOn]} numberOfLines={1}>{o.label}</Text>
      </Pressable>
    );
  });
  return (
    <View style={s.field}>
      {label ? <Text style={s.fieldLabel}>{label}</Text> : null}
      {horizontal ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={s.chipsRow}>
          {items}
        </ScrollView>
      ) : (
        <View style={s.chips}>{items}</View>
      )}
      {error ? <Text style={s.error}>{error}</Text> : null}
    </View>
  );
}

export function Pill({ label, tone = 'neutral', icon }: { label: string; tone?: 'neutral' | 'positive' | 'negative' | 'warning' | 'info'; icon?: IoniconName }) {
  const bg = tone === 'positive' ? colors.accentSoft : tone === 'negative' ? colors.dangerSoft : tone === 'warning' ? colors.warnSoft : tone === 'info' ? colors.infoSoft : colors.raised;
  const fg = tone === 'positive' ? colors.accent : tone === 'negative' ? colors.danger : tone === 'warning' ? colors.warn : tone === 'info' ? colors.info : colors.muted;
  return (
    <View style={[s.pill, { backgroundColor: bg }]}>
      {icon ? <Ionicons name={icon} size={11} color={fg} /> : null}
      <Text style={[s.pillText, { color: fg }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

export function ProgressBar({ value, tone = 'accent', height = 8 }: { value: number; tone?: 'accent' | 'danger' | 'warn' | 'neutral'; height?: number }) {
  const pct = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  const bg = tone === 'danger' ? colors.danger : tone === 'warn' ? colors.warn : tone === 'neutral' ? colors.muted : colors.accent;
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: colors.raisedHigh, overflow: 'hidden' }}>
      {pct > 0 ? <View style={{ height, width: `${pct}%`, borderRadius: height / 2, backgroundColor: bg }} /> : null}
    </View>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  return <View style={[{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border }, style]} />;
}

export function Banner({ icon, children, tone = 'info' }: { icon?: IoniconName; children: ReactNode; tone?: 'info' | 'warning' | 'accent' }) {
  const bg = tone === 'warning' ? colors.warnSoft : tone === 'accent' ? colors.accentSoft : colors.infoSoft;
  const fg = tone === 'warning' ? colors.warn : tone === 'accent' ? colors.accent : colors.info;
  return (
    <View style={[s.banner, { backgroundColor: bg }]}>
      {icon ? <Ionicons name={icon} size={18} color={fg} style={{ marginTop: 1 }} /> : null}
      <Text style={[s.bannerText, { color: colors.textDim }]}>{children}</Text>
    </View>
  );
}

export function EmptyState({ icon = 'file-tray-outline', title, message, actionLabel, onAction }: { icon?: IoniconName; title: string; message?: string; actionLabel?: string; onAction?: () => void }) {
  return (
    <View style={s.empty}>
      <View style={s.emptyIcon}><Ionicons name={icon} size={22} color={colors.muted} /></View>
      <Text style={s.emptyTitle}>{title}</Text>
      {message ? <Text style={s.emptyText}>{message}</Text> : null}
      {actionLabel && onAction ? <Button title={actionLabel} kind="secondary" compact onPress={onAction} style={{ marginTop: space.s, alignSelf: 'stretch' }} /> : null}
    </View>
  );
}

export function ActionTile({ icon, label, detail, badge, onPress, tone = 'neutral' }: { icon: IoniconName; label: string; detail?: string; badge?: string; onPress: () => void; tone?: 'neutral' | 'accent' | 'warn' }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.actionTile, pressed && s.pressed]}>
      <View style={s.actionTileTop}>
        <IconBadge name={icon} tone={tone === 'warn' ? 'warn' : tone === 'accent' ? 'accent' : 'neutral'} size={34} />
        {badge ? <Pill label={badge} tone={tone === 'warn' ? 'warning' : 'positive'} /> : null}
      </View>
      <Text style={s.actionTileLabel} numberOfLines={1}>{label}</Text>
      {detail ? <Text style={s.actionTileDetail} numberOfLines={1}>{detail}</Text> : null}
    </Pressable>
  );
}

export function MonthSwitcher({ label, onPrev, onNext, nextDisabled }: { label: string; onPrev: () => void; onNext: () => void; nextDisabled?: boolean }) {
  return (
    <View style={s.monthRow}>
      <IconButton name="chevron-back" label="Previous month" onPress={onPrev} />
      <Text style={s.monthLabel}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Next month"
        onPress={onNext}
        disabled={nextDisabled}
        style={({ pressed }) => [s.iconButton, (nextDisabled || pressed) && (nextDisabled ? s.disabled : s.pressed)]}
      >
        <Ionicons name="chevron-forward" size={20} color={colors.textDim} />
      </Pressable>
    </View>
  );
}

/** Loading and failure states for server data. */
export function Status({ loading, error, onRetry }: { loading?: boolean; error?: Error | null; onRetry?: () => void }) {
  if (error) {
    return (
      <Card tone="danger" style={{ gap: space.m }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
          <IconBadge name="cloud-offline-outline" tone="danger" size={36} />
          <View style={{ flex: 1 }}>
            <Text style={s.title}>Couldn't load this</Text>
            <Text style={s.errorText}>{error.message}</Text>
          </View>
        </View>
        {onRetry ? <Button title="Try again" kind="secondary" compact icon="refresh" onPress={onRetry} /> : null}
      </Card>
    );
  }
  if (!loading) return null;
  return (
    <Card style={{ gap: space.m }}>
      <View style={[s.skeleton, { width: '38%', height: 12 }]} />
      <View style={[s.skeleton, { width: '72%', height: 24 }]} />
      <View style={[s.skeleton, { width: '55%', height: 12 }]} />
      <View style={s.skeletonRow}>
        <View style={[s.skeleton, { flex: 1, height: 42 }]} />
        <View style={[s.skeleton, { flex: 1, height: 42 }]} />
      </View>
    </Card>
  );
}

export function Fab({ onPress, style }: { onPress: () => void; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Add transaction"
      onPress={onPress}
      style={({ pressed }) => [s.fab, style, pressed && { transform: [{ scale: 0.94 }], opacity: 0.9 }]}
    >
      <Ionicons name="add" size={30} color={colors.onAccent} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: space.l, gap: space.l },
  pageHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: space.m, marginBottom: space.xs },
  pageTitleWrap: { flex: 1, gap: 2 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  pageTitle: { color: colors.text, fontSize: 24, fontWeight: fonts.bold, letterSpacing: -0.5 },
  pageSubtitle: { color: colors.muted, fontSize: 13.5, lineHeight: 18 },
  pageHeaderRight: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  card: { backgroundColor: colors.surface, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, gap: space.m },
  cardPadded: { padding: space.l },
  title: { color: colors.text, fontSize: 16.5, fontWeight: fonts.semibold, letterSpacing: -0.2 },
  body: { color: colors.text, fontSize: 15, lineHeight: 21 },
  muted: { color: colors.muted },
  caption: { color: colors.muted, fontSize: 12.5, lineHeight: 17 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  link: { color: colors.accent, fontSize: 13, fontWeight: fonts.semibold },
  grow: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 48, paddingVertical: 6 },
  rowLabel: { color: colors.text, fontSize: 15, fontWeight: fonts.medium },
  rowDetail: { color: colors.muted, fontSize: 12.5, lineHeight: 17, marginTop: 2 },
  pressed: { opacity: 0.65 },
  disabled: { opacity: 0.5 },
  iconButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  button: {
    minHeight: 52,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: space.s,
    paddingHorizontal: space.l,
  },
  buttonCompact: { minHeight: 44, paddingHorizontal: space.m },
  primary: { backgroundColor: colors.accent },
  secondary: { backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.borderStrong },
  danger: { backgroundColor: colors.dangerSoft, borderWidth: 1, borderColor: colors.dangerBorder },
  ghost: { backgroundColor: 'transparent' },
  buttonText: { fontSize: 15.5, fontWeight: fonts.bold, letterSpacing: -0.1 },
  buttonTextCompact: { fontSize: 14 },
  field: { gap: 7 },
  fieldLabel: { color: colors.textDim, fontSize: 13, fontWeight: fonts.medium },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: space.m,
    minHeight: 50,
  },
  inputWrapFocused: { borderColor: colors.accentBorder, backgroundColor: colors.raisedHigh },
  inputWrapError: { borderColor: colors.dangerBorder },
  inputWrapMultiline: { alignItems: 'flex-start', paddingVertical: space.m },
  input: { flex: 1, color: colors.text, fontSize: 15.5, paddingVertical: 12, includeFontPadding: false },
  inputMultiline: { minHeight: 88, textAlignVertical: 'top', paddingVertical: 0 },
  error: { color: colors.danger, fontSize: 12.5, lineHeight: 17 },
  errorText: { color: colors.danger, fontSize: 13, lineHeight: 18, marginTop: 2 },
  hint: { color: colors.faint, fontSize: 12, lineHeight: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  chipsRow: { flexDirection: 'row', gap: space.s, paddingRight: space.l },
  chip: {
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.full,
    paddingHorizontal: space.l,
    minHeight: 40,
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.textDim, fontSize: 13.5, fontWeight: fonts.medium },
  chipTextOn: { color: colors.onAccent, fontWeight: fonts.bold },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radius.full,
    paddingHorizontal: space.s,
    paddingVertical: 3,
    alignSelf: 'flex-start',
    flexShrink: 0,
  },
  pillText: { fontSize: 11, fontWeight: fonts.semibold },
  banner: { flexDirection: 'row', alignItems: 'flex-start', gap: space.m, borderRadius: radius.md, padding: space.m },
  bannerText: { flex: 1, fontSize: 13, lineHeight: 19 },
  empty: {
    alignItems: 'center',
    gap: space.s,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
    borderRadius: radius.lg,
    padding: space.xxl,
  },
  emptyIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { color: colors.text, fontSize: 15, fontWeight: fonts.semibold, textAlign: 'center' },
  emptyText: { color: colors.muted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  actionTile: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: space.m,
    gap: space.s,
    minHeight: 104,
  },
  actionTileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  actionTileLabel: { color: colors.text, fontSize: 14, fontWeight: fonts.semibold },
  actionTileDetail: { color: colors.muted, fontSize: 12 },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.m },
  monthLabel: { color: colors.text, fontSize: 16, fontWeight: fonts.semibold },
  skeleton: { backgroundColor: colors.raised, borderRadius: radius.sm },
  skeletonRow: { flexDirection: 'row', gap: space.m },
  fab: {
    position: 'absolute',
    right: space.xl,
    bottom: space.xl,
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.float,
  },
});
