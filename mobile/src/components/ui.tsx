import Ionicons from '@expo/vector-icons/Ionicons';
import React from 'react';
import {
  ActivityIndicator, Animated, Image, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View,
  type TextInputProps, type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, font, radius, shadow } from '@/lib/theme';

export type IconName = React.ComponentProps<typeof Ionicons>['name'];

export function Screen({ children, scroll = true, padded = true, topSafe = false, style }: {
  children: React.ReactNode; scroll?: boolean; padded?: boolean; topSafe?: boolean; style?: ViewStyle;
}) {
  const inner = (
    <View style={[padded && { paddingHorizontal: 18, paddingTop: topSafe ? 12 : 8, paddingBottom: 20 }, { gap: 14 }, style]}>
      {children}
    </View>
  );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={topSafe ? ['top', 'left', 'right'] : ['left', 'right']}>
      {scroll ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 100 }}
        >
          {inner}
        </ScrollView>
      ) : inner}
    </SafeAreaView>
  );
}

export function Button({ title, onPress, variant = 'primary', loading, disabled, icon, style }: {
  title: string; onPress?: () => void; variant?: 'primary' | 'secondary' | 'ghost' | 'saffron' | 'danger';
  loading?: boolean; disabled?: boolean; icon?: IconName; style?: ViewStyle;
}) {
  const bg = { primary: colors.navy, secondary: colors.white, ghost: 'transparent', saffron: colors.saffron, danger: colors.white }[variant];
  const fg = { primary: colors.white, secondary: colors.navy, ghost: colors.navy, saffron: colors.navy, danger: colors.red }[variant];
  const border = variant === 'secondary' || variant === 'danger' ? colors.border : 'transparent';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        s.btn, { backgroundColor: bg, borderColor: border, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 }, style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : (
        <>
          {icon ? <Ionicons name={icon} size={18} color={fg} /> : null}
          <Text style={[s.btnText, { color: fg }]}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

export function Card({ children, style, onPress }: { children: React.ReactNode; style?: ViewStyle; onPress?: () => void }) {
  if (onPress) {
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [s.card, style, pressed && { opacity: 0.92 }]}>{children}</Pressable>
    );
  }
  return <View style={[s.card, style]}>{children}</View>;
}

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput placeholderTextColor="#9AA7B8" style={[s.input, props.multiline && { minHeight: 80, textAlignVertical: 'top' }]} {...props} />
      {hint ? <Text style={font.tiny}>{hint}</Text> : null}
    </View>
  );
}

export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={s.toggle}>
      <Text style={[font.body, { flex: 1 }]}>{label}</Text>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.saffron, false: colors.border }} thumbColor={colors.white} />
    </View>
  );
}

export function Chip({ label, active, onPress, icon }: { label: string; active?: boolean; onPress?: () => void; icon?: IconName }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, active && { backgroundColor: colors.navy, borderColor: colors.navy }]}>
      {icon ? <Ionicons name={icon} size={14} color={active ? colors.white : colors.navy} /> : null}
      <Text style={{ fontSize: 13, fontWeight: '600', color: active ? colors.white : colors.navy }}>{label}</Text>
    </Pressable>
  );
}

export function Badge({ label, tone = 'navy' }: { label: string; tone?: 'navy' | 'green' | 'amber' | 'red' | 'saffron' | 'grey' }) {
  const map = {
    navy: [colors.navy, '#E8EEF7'], green: [colors.green, colors.greenSoft], amber: [colors.amber, colors.amberSoft],
    red: [colors.red, colors.redSoft], saffron: [colors.navy, colors.saffronSoft], grey: [colors.sub, '#EEF1F5'],
  } as const;
  const [fg, bg] = map[tone];
  return (
    <View style={{ backgroundColor: bg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, alignSelf: 'flex-start' }}>
      <Text style={{ color: fg, fontSize: 11, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

export function ScoreRing({ score, size = 52 }: { score: number; size?: number }) {
  const tone = score >= 70 ? colors.green : score >= 45 ? colors.amber : colors.red;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 4, borderColor: tone, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white }}>
      <Text style={{ fontSize: size * 0.32, fontWeight: '800', color: tone }}>{score}</Text>
    </View>
  );
}

export function Empty({ icon, title, sub, children }: { icon: IconName; title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: 40, gap: 10 }}>
      <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: colors.saffronSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={34} color={colors.saffron} />
      </View>
      <Text style={[font.h3, { textAlign: 'center' }]}>{title}</Text>
      {sub ? <Text style={[font.small, { textAlign: 'center', maxWidth: 280 }]}>{sub}</Text> : null}
      {children}
    </View>
  );
}

export function Row({ label, value, icon }: { label: string; value: string; icon?: IconName }) {
  const isMuted = /^(not specified|not known|unknown|—|-|नहीं बताया|अज्ञात)$/i.test(value.trim());
  const isLong = value.length > 24 || label.length + value.length > 38;
  const valColor = isMuted ? colors.sub : colors.navy;
  const valWeight = isMuted ? '500' : '700';

  if (isLong) {
    return (
      <View style={[s.row, { flexDirection: 'column', alignItems: 'stretch', gap: 4 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {icon ? <Ionicons name={icon} size={15} color={colors.sub} /> : null}
          <Text style={[font.small, { fontSize: 12.5, lineHeight: 17, color: colors.sub }]}>{label}</Text>
        </View>
        <Text style={[font.body, { fontSize: 13.5, lineHeight: 19, fontWeight: valWeight, color: valColor, paddingLeft: icon ? 23 : 0 }]}>{value}</Text>
      </View>
    );
  }
  return (
    <View style={s.row}>
      {icon ? <Ionicons name={icon} size={15} color={colors.sub} /> : null}
      <Text style={[font.small, { flex: 1, fontSize: 13, lineHeight: 18 }]}>{label}</Text>
      <Text style={[font.body, { fontSize: 13.5, lineHeight: 18, fontWeight: valWeight, maxWidth: '55%', textAlign: 'right', color: valColor }]}>{value}</Text>
    </View>
  );
}

export function Header({ title, sub, right }: { title: string; sub?: string; right?: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={font.h1}>{title}</Text>
        {sub ? <Text style={font.small}>{sub}</Text> : null}
      </View>
      {right}
    </View>
  );
}

export function Logo({ size = 64 }: { size?: number }) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return <Image source={require('../../assets/icon.png')} style={{ width: size, height: size, borderRadius: size * 0.23 }} />;
}

/** Brand splash (native splash ke baad, session load hote waqt) */
export function BrandSplash() {
  const fade = React.useRef(new Animated.Value(0)).current;
  React.useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 600, useNativeDriver: true }).start();
  }, [fade]);
  return (
    <View style={{ flex: 1, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
      <Animated.View style={{ opacity: fade, transform: [{ scale: fade.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }], alignItems: 'center', gap: 14 }}>
        <Logo size={96} />
        <Text style={{ color: colors.white, fontSize: 34, fontWeight: '900', letterSpacing: -0.5 }}>TenderNinja</Text>
        <Text style={{ color: '#C9D6EA', fontSize: 15 }}>टेंडर निंजा · Tender alerts for MSME</Text>
      </Animated.View>
      <ActivityIndicator color={colors.saffron} style={{ position: 'absolute', bottom: 70 }} />
    </View>
  );
}

export function Loading() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
      <ActivityIndicator size="large" color={colors.navy} />
    </View>
  );
}

/** Dropdown: dabane par neeche se list khulti hai (search ke saath agar lambi list ho) */
export function Select<T extends string>({ label, value, selectedValues, options, onChange, placeholder, dark, searchPlaceholder, doneLabel }: {
  label?: string; value: T | null | undefined; selectedValues?: T[]; options: { value: T; label: string; sub?: string }[];
  onChange: (v: T) => void; placeholder?: string; dark?: boolean; searchPlaceholder?: string; doneLabel?: string;
}) {
  // multi-select (selectedValues given): the list stays open after each tap, so several items can be picked in one go
  const multi = selectedValues !== undefined;
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState('');
  const cur = options.find((o) => o.value === value);
  const list = q ? options.filter((o) => (o.label + ' ' + (o.sub ?? '')).toLowerCase().includes(q.toLowerCase())) : options;
  return (
    <View style={{ gap: 6 }}>
      {label ? <Text style={[s.label, dark && { color: colors.white }]}>{label}</Text> : null}
      <Pressable accessibilityRole="button" onPress={() => setOpen(true)}
        style={[s.input, { flexDirection: 'row', alignItems: 'center', gap: 8 }, dark && { backgroundColor: '#111E40', borderColor: '#24365F' }]}>
        <Text style={{ flex: 1, fontSize: 16, color: cur ? (dark ? colors.white : colors.text) : '#9AA7B8' }}>{cur ? cur.label : placeholder ?? '—'}</Text>
        <Ionicons name="chevron-down" size={18} color={dark ? colors.saffron : colors.sub} />
      </Pressable>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(11,21,48,0.5)', justifyContent: 'flex-end' }} onPress={() => setOpen(false)}>
          <Pressable style={{ backgroundColor: colors.white, borderTopLeftRadius: 26, borderTopRightRadius: 26, maxHeight: '75%', paddingBottom: 24 }} onPress={() => null}>
            <View style={{ alignItems: 'center', paddingTop: 10 }}><View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border }} /></View>
            {label ? <Text style={[font.h3, { paddingHorizontal: 20, paddingTop: 12 }]}>{label}</Text> : null}
            {options.length > 12 ? (
              <TextInput value={q} onChangeText={setQ} placeholder={searchPlaceholder ?? '🔍'} placeholderTextColor="#9AA7B8" style={[s.input, { marginHorizontal: 20, marginTop: 10 }]} />
            ) : null}
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 6 }}>
              {list.map((o) => {
                const on = selectedValues ? selectedValues.includes(o.value) : o.value === value;
                return (
                  <Pressable key={o.value} onPress={() => { onChange(o.value); if (!multi) { setOpen(false); setQ(''); } }}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 17, fontWeight: on ? '800' : '500', color: colors.text }}>{o.label}</Text>
                      {o.sub ? <Text style={font.small}>{o.sub}</Text> : null}
                    </View>
                    <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={on ? colors.saffron : colors.border} />
                  </Pressable>
                );
              })}
            </ScrollView>
            {multi ? (
              <Pressable accessibilityRole="button" onPress={() => { setOpen(false); setQ(''); }}
                style={{ marginHorizontal: 20, marginTop: 10, minHeight: 48, borderRadius: radius.md, backgroundColor: colors.saffron, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontSize: 16, fontWeight: '800', color: colors.navy }}>{doneLabel ?? 'Done'}</Text>
              </Pressable>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

/** Khulne-band hone wala section (lambe form ke liye) */
export function Section({ title, icon, children, initiallyOpen = false, right }: {
  title: string; icon?: IconName; children: React.ReactNode; initiallyOpen?: boolean; right?: string;
}) {
  const [open, setOpen] = React.useState(initiallyOpen);
  return (
    <View style={[s.card, { gap: open ? 12 : 0 }]}>
      <Pressable onPress={() => setOpen(!open)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }} accessibilityRole="button">
        {icon ? <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: colors.saffronSoft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={icon} size={18} color={colors.navy} /></View> : null}
        <Text style={[font.h3, { flex: 1 }]}>{title}</Text>
        {right ? <Text style={font.small}>{right}</Text> : null}
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.sub} />
      </Pressable>
      {open ? children : null}
    </View>
  );
}

/** Progress bar (profile completeness) */
export function Progress({ value }: { value: number }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <View style={{ height: 8, borderRadius: 4, backgroundColor: '#E8EDF5', overflow: 'hidden' }}>
      <View style={{ width: `${v}%`, height: 8, borderRadius: 4, backgroundColor: v >= 80 ? colors.green : colors.saffron }} />
    </View>
  );
}

const s = StyleSheet.create({
  btn: { minHeight: 52, borderRadius: radius.md, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 18 },
  btnText: { fontSize: 16, fontWeight: '700' },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: 16, gap: 10, ...shadow },
  label: { fontSize: 14, fontWeight: '600', color: colors.text },
  input: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: colors.text },
  toggle: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.white, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, paddingVertical: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
});
