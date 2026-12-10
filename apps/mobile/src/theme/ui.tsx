import { createContext, useContext, useEffect, useState, type ReactNode, type Ref } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  I18nManager,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
  type ScrollViewProps,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { t } from '@/i18n';
import { PressableScale } from './motion';
import { ltrIsolate } from '@/lib/digits';
import type { AppErrorCode } from '@/lib/errors';

import { letterRoom, maxGrowth, minTouch, radius, raised, space, type, useTextGrowth, useTheme, type TypeName } from './tokens';

/**
 * True for the screens over a tab bar (the two tab layouts set it). The tab bar already keeps clear of the phone's bottom bar;
 * a screen that did so too left an empty strip above the tabs, where its content was cut off.
 */
export const AboveTabs = createContext(false);

export function Screen({ children, scroll = false }: { children: ReactNode; scroll?: boolean }) {
  const { colors } = useTheme();
  const aboveTabs = useContext(AboveTabs);
  const padding = { padding: space.lg, gap: space.lg };
  const body = scroll ? (
    <ScrollView
      contentContainerStyle={padding}
      automaticallyAdjustKeyboardInsets
      keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
      keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  ) : (
    <View style={[{ flex: 1 }, padding]}>{children}</View>
  );
  return (
    <SafeAreaView edges={aboveTabs ? ['top', 'left', 'right'] : undefined} style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* iOS moves the page with the scroll view. Android 15 and later draw the app under the system bars, so the window no
          longer shrinks for the keyboard: the page makes room for it itself, or a field near the bottom typed blind. */}
      {Platform.OS === 'android' ? <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>{body}</KeyboardAvoidingView> : body}
    </SafeAreaView>
  );
}

/** `ltr`: left-to-right text such as a phone number. iOS reads `writingDirection`; Android ignores it, so there the text is isolated. */
type TxtProps = TextProps & { variant?: TypeName; muted?: boolean; color?: string; heading?: boolean; ltr?: boolean };

export function Txt({ variant = 'body', muted, color, heading, ltr, style, children, ...rest }: TxtProps) {
  const { colors } = useTheme();
  const base: TextStyle = { ...type[variant], ...letterRoom, color: color ?? (muted ? colors.muted : colors.text), textAlign: 'auto', ...(ltr ? { writingDirection: 'ltr' } : null) };
  const text = ltr && Platform.OS === 'android' && typeof children === 'string' && children ? ltrIsolate(children) : children;
  // Android's default line breaking ('highQuality') moved the last word of a label sized to its own text onto a hidden second
  // line ("حيوان آخر" showed "حيوان"). iOS ignores the prop. The deeper cause, which still cut large text, was Android 15+
  // sizing text by its ink: plugins/withAndroidTextBounds.js.
  return <Text textBreakStrategy="simple" maxFontSizeMultiplier={maxGrowth[variant]} {...(heading ? { accessibilityRole: 'header' as const } : null)} {...rest} style={[base, style]}>{text}</Text>;
}

/**
 * An error line that screen readers announce when it appears or changes: Android through the live region,
 * iOS (no live regions) through an explicit announcement. The same text shown again is not re-announced.
 */
export function ErrorText({ text, variant = 'body', style }: { text: string; variant?: TypeName; style?: StyleProp<TextStyle> }) {
  const { colors } = useTheme();
  useEffect(() => {
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(text);
  }, [text]);
  return (
    <View accessible accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Txt variant={variant} color={colors.danger} style={style}>{text}</Txt>
    </View>
  );
}

/** How a control that cannot be used right now shows: a disabled button, a locked field or choice. */
export const DISABLED_OPACITY = 0.5;

/** `accessibilityLabel`: what a screen reader says when the visible label needs its context ("تعديل" → "تعديل سجل …"). */
export function Button({
  label,
  onPress,
  loading = false,
  disabled = false,
  variant = 'primary',
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'danger';
  accessibilityLabel?: string;
}) {
  const { colors } = useTheme();
  const inactive = disabled || loading;
  const look = {
    primary: { bg: colors.primary, fg: colors.onPrimary, border: colors.primary },
    secondary: { bg: 'transparent', fg: colors.primary, border: colors.primary },
    danger: { bg: colors.danger, fg: colors.bg, border: colors.danger },
  }[variant];
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      style={{
        minHeight: minTouch,
        // Only matters once the text is as tall as the button: large text, or two lines.
        paddingVertical: space.xs,
        paddingHorizontal: space.xl,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: look.border,
        backgroundColor: look.bg,
        ...(variant === 'primary' && !inactive ? raised(colors) : null),
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'row',
        gap: space.sm,
        opacity: inactive ? DISABLED_OPACITY : 1,
      }}>
      {loading ? <ActivityIndicator color={look.fg} /> : null}
      {/* Centred on two lines too (large text). */}
      <Txt variant="heading" color={look.fg} style={{ flexShrink: 1, textAlign: 'center' }}>
        {label}
      </Txt>
    </PressableScale>
  );
}

/**
 * `noAutocorrect`: the field holds a name or a code, which the keyboard must not "correct" ("Rabies" became "Raves",
 * "DHPP" "DHPPi"); autocorrect and spell check are off. Free text (notes, descriptions) keeps the keyboard's defaults.
 * `editable={false}`: the box (and its prefix) shows dimmed and takes no typing; the label stays as it is.
 */
export function Field({
  label,
  value,
  onChangeText,
  error,
  noAutocorrect = false,
  prefix,
  style,
  onFocus,
  onBlur,
  editable,
  ...rest
}: TextInputProps & {
  label: string; value: string; onChangeText: (text: string) => void; error?: string; noAutocorrect?: boolean; prefix?: string;
}) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const dim = editable === false ? { opacity: DISABLED_OPACITY } : null;
  const input = (
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        maxFontSizeMultiplier={maxGrowth.body}
        {...(noAutocorrect ? { autoCorrect: false, spellCheck: false } : null)}
        {...rest}
        accessibilityHint={error || rest.accessibilityHint}
        editable={editable}
        value={value}
        onChangeText={onChangeText}
        onFocus={(e) => { setFocused(true); onFocus?.(e); }}
        onBlur={(e) => { setFocused(false); onBlur?.(e); }}
        style={[
          {
            ...type.body,
            minHeight: minTouch,
            paddingHorizontal: space.md,
            borderRadius: radius.md,
            borderColor: error ? colors.danger : focused ? colors.gold : colors.border,
            borderWidth: focused ? 1.5 : 1,
            backgroundColor: colors.surface,
            color: colors.text,
            // An explicit side: on iOS a text input's text carries no layout direction, so React Native turns 'auto'
            // into left even in Arabic, which put typed text and the caret on the left. If a React Native upgrade starts
            // giving inputs a layout direction, iOS would swap 'right' to the left: check a field on a simulator after one.
            textAlign: I18nManager.isRTL ? 'right' : 'left',
          },
          prefix ? { flex: 1 } : null,
          style,
          // Last, so a caller's style never makes a locked field look editable.
          dim,
        ]}
      />
  );
  return (
    <View style={{ gap: space.xs }}>
      <Txt variant="small" muted>
        {label}
      </Txt>
      {prefix ? (
        // The prefix stays before the value, left to right in either language («+966 5…»), beside the box itself so
        // it lines up with it while an error shows underneath.
        <View style={{ direction: 'ltr', flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Txt variant="heading" style={dim}>{prefix}</Txt>
          {input}
        </View>
      ) : input}
      {error ? (
        <Txt variant="small" color={colors.danger} accessibilityLiveRegion="polite">
          {error}
        </Txt>
      ) : null}
    </View>
  );
}

/**
 * Right above a form's submit button while fields further up show errors: on a long form they can be off screen, and
 * pressing the button would otherwise seem to do nothing. Announced when it appears.
 */
export function CheckAbove({ show }: { show: boolean }) {
  const { colors } = useTheme();
  if (!show) return null;
  return (
    <Txt color={colors.danger} accessibilityRole="alert" accessibilityLiveRegion="polite">
      {t('common.checkAbove')}
    </Txt>
  );
}

export function Chip({ label, selected, onPress, tone = 'default' }: { label: string; selected: boolean; onPress: () => void; tone?: 'default' | 'hero' }) {
  const { colors } = useTheme();
  const hero = tone === 'hero';
  const bg = hero ? (selected ? colors.gold : 'rgba(255,255,255,0.14)') : selected ? colors.primary : colors.surface;
  const fg = hero ? (selected ? colors.onGold : colors.onHero) : selected ? colors.onPrimary : colors.text;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      scaleTo={0.94}
      style={{
        minHeight: minTouch,
        paddingVertical: space.xs,
        paddingHorizontal: space.lg,
        borderRadius: radius.lg,
        borderWidth: hero ? 0 : 1,
        borderColor: selected ? colors.primary : colors.border,
        backgroundColor: bg,
        alignItems: 'center',
        justifyContent: 'center',
        ...(selected && !hero ? raised(colors) : null),
      }}>
      <Txt color={fg} style={selected ? { fontFamily: 'IBMPlexSansArabic_600SemiBold' } : undefined}>{label}</Txt>
    </PressableScale>
  );
}

/**
 * Chips side by side, scrolling. Nothing is cut at the row's own edges: a chosen chip keeps its shadow, and the row runs to the
 * edge of the screen.
 */
export function ChipRow(props: Omit<ScrollViewProps, 'horizontal' | 'style' | 'contentContainerStyle'> & { ref?: Ref<ScrollViewInstance> }) {
  return <ScrollView {...props} horizontal showsHorizontalScrollIndicator={false} style={{ overflow: 'visible' }} contentContainerStyle={{ gap: space.sm }} />;
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        {
          padding: space.lg,
          gap: space.sm,
          borderRadius: radius.lg,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.border,
          backgroundColor: colors.surface,
          ...raised(colors),
        },
        style,
      ]}>
      {children}
    </View>
  );
}

/** `disabled`: the choice shows, dimmed, but cannot be changed. */
export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
  tone = 'default',
  disabled = false,
  fit = false,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label?: string;
  tone?: 'default' | 'hero';
  disabled?: boolean;
  /** Many options: each label stays on one line and shrinks (to 75%) rather than breaking a word across lines. In large text they wrap. */
  fit?: boolean;
}) {
  const { colors } = useTheme();
  const hero = tone === 'hero';
  // In large text an equal share can be narrower than a word: each is as wide as its label, on as many rows as they need.
  const rows = useTextGrowth('body') > 1.3;
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={{
        flexDirection: 'row',
        flexWrap: rows ? 'wrap' : 'nowrap',
        borderRadius: radius.lg,
        padding: 3,
        gap: 3,
        backgroundColor: hero ? 'rgba(255,255,255,0.14)' : colors.border,
        opacity: disabled ? DISABLED_OPACITY : 1,
      }}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled }}
            disabled={disabled}
            onPress={() => onChange(o.value)}
            style={{
              ...(rows ? { flexGrow: 1, paddingHorizontal: space.md } : { flex: 1 }),
              minHeight: minTouch,
              paddingVertical: space.xs,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: radius.lg - 3,
              backgroundColor: selected ? (hero ? colors.gold : colors.primary) : 'transparent',
              ...(selected ? raised(colors) : null),
            }}>
            <Txt
              color={selected ? (hero ? colors.onGold : colors.onPrimary) : hero ? colors.onHero : colors.text}
              style={{ textAlign: 'center' }}
              {...(fit && !rows ? { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.75 } : null)}>
              {o.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <View style={{ alignItems: 'center', gap: space.sm, padding: space.xxl }}>
      <Txt variant="heading" style={{ textAlign: 'center' }}>
        {title}
      </Txt>
      {hint ? (
        <Txt muted style={{ textAlign: 'center' }}>
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

export function ErrorState({ code, onRetry }: { code: AppErrorCode; onRetry?: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: space.lg, padding: space.xxl }}>
      <Txt color={colors.danger} style={{ textAlign: 'center' }}>
        {t(`errors.${code}`, { defaultValue: t('errors.unknown') })}
      </Txt>
      {onRetry ? <Button label={t('common.retry')} onPress={onRetry} variant="secondary" /> : null}
    </View>
  );
}

/** A spinner. The default fills a screen; `compact` sits inside a section (a smaller padding, no stretching). */
export function Loading({ compact = false }: { compact?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={compact
      ? { alignItems: 'center', justifyContent: 'center', paddingVertical: space.lg }
      : { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xxl }}>
      <ActivityIndicator size="large" color={colors.primary} accessibilityLabel={t('common.loading')} />
    </View>
  );
}
