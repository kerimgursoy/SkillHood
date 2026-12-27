import React, { useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing, fonts } from '../theme/theme';
import { formatDate, formatDateTime, sameLocalDay } from '../utils/datetime';

interface Props {
  label?: string;
  value: Date;
  onChange: (next: Date) => void;
  /** 'datetime' (default) shows a calendar and a time row; 'date' only the calendar. */
  mode?: 'date' | 'datetime';
  /** Days before this one are greyed out. */
  minimumDate?: Date;
}

const MINUTE_STEP = 5;
const pad = (n: number) => String(n).padStart(2, '0');

// Monday-first weekday initials, built from a fixed week so they follow the device language.
const WEEKDAYS = Array.from({ length: 7 }, (_, i) =>
  new Date(2024, 0, 1 + i).toLocaleDateString(undefined, { weekday: 'narrow' })
);

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/**
 * A date (and time) picker built only from React Native parts, so it behaves the same on
 * web, Expo Go and native builds. Everything is in the device's local time zone; callers
 * convert to UTC with `.toISOString()` when talking to the server.
 */
export const DateTimeField: React.FC<Props> = ({ label, value, onChange, mode = 'datetime', minimumDate }) => {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [viewYear, setViewYear] = useState(value.getFullYear());
  const [viewMonth, setViewMonth] = useState(value.getMonth());

  // Start from the current value every time the picker opens.
  const handleOpen = () => {
    setDraft(value);
    setViewYear(value.getFullYear());
    setViewMonth(value.getMonth());
    setOpen(true);
  };

  const minDay = minimumDate ? startOfDay(minimumDate) : null;

  const weeks = useMemo(() => {
    const firstOffset = (new Date(viewYear, viewMonth, 1).getDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const out: (number | null)[] = Array(firstOffset).fill(null);
    for (let d = 1; d <= daysInMonth; d++) out.push(d);
    while (out.length % 7 !== 0) out.push(null);
    const rows: (number | null)[][] = [];
    for (let i = 0; i < out.length; i += 7) rows.push(out.slice(i, i + 7));
    return rows;
  }, [viewYear, viewMonth]);

  const monthTitle = new Date(viewYear, viewMonth, 1).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });

  const canGoPrev = !minDay || new Date(viewYear, viewMonth, 1) > startOfDay(new Date(minDay.getFullYear(), minDay.getMonth(), 1));

  const shiftMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  const pickDay = (day: number) => {
    const next = new Date(draft);
    // Set year, month and day together so moving from Jan 31 to Feb never overflows.
    next.setFullYear(viewYear, viewMonth, day);
    setDraft(next);
  };

  const stepHour = (delta: number) => {
    const next = new Date(draft);
    next.setHours((next.getHours() + delta + 24) % 24);
    setDraft(next);
  };

  const stepMinute = (delta: number) => {
    const next = new Date(draft);
    const rounded = Math.round(next.getMinutes() / MINUTE_STEP) * MINUTE_STEP;
    next.setMinutes((rounded + delta * MINUTE_STEP + 60) % 60, 0, 0);
    setDraft(next);
  };

  const done = () => {
    onChange(draft);
    setOpen(false);
  };

  const shown = mode === 'date' ? formatDate(value) : formatDateTime(value);

  return (
    <View>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <Pressable
        style={styles.field}
        onPress={handleOpen}
        accessibilityRole="button"
        accessibilityLabel={`${label ?? 'Date'}: ${shown}. Tap to change.`}
      >
        <Ionicons name={mode === 'date' ? 'calendar-outline' : 'time-outline'} size={18} color={colors.primary} />
        <Text style={styles.fieldText}>{shown}</Text>
        <Ionicons name="chevron-down" size={16} color={colors.textMuted} />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          {/* Stop propagation so tapping inside the card never dismisses on web or native. */}
          <Pressable style={styles.card} onPress={(e) => e.stopPropagation?.()}>
            <View style={styles.monthRow}>
              <Pressable onPress={() => shiftMonth(-1)} disabled={!canGoPrev} hitSlop={10} style={styles.navBtn}>
                <Ionicons name="chevron-back" size={20} color={canGoPrev ? colors.text : colors.border} />
              </Pressable>
              <Text style={styles.monthTitle}>{monthTitle}</Text>
              <Pressable onPress={() => shiftMonth(1)} hitSlop={10} style={styles.navBtn}>
                <Ionicons name="chevron-forward" size={20} color={colors.text} />
              </Pressable>
            </View>

            <View style={styles.weekRow}>
              {WEEKDAYS.map((w, i) => (
                <Text key={i} style={styles.weekday}>
                  {w}
                </Text>
              ))}
            </View>

            <View style={styles.grid}>
              {weeks.map((row, wi) => (
                <View key={wi} style={styles.weekRow}>
                  {row.map((day, di) => {
                    if (day === null) return <View key={di} style={styles.cell} />;
                    const date = new Date(viewYear, viewMonth, day);
                    const disabled = !!minDay && date < minDay;
                    const selected = sameLocalDay(date, draft);
                    return (
                      <Pressable
                        key={di}
                        style={styles.cell}
                        disabled={disabled}
                        onPress={() => pickDay(day)}
                        accessibilityRole="button"
                        accessibilityState={{ disabled, selected }}
                      >
                        <View style={[styles.dayBubble, selected && styles.dayBubbleSelected]}>
                          <Text
                            style={[
                              styles.dayText,
                              disabled && styles.dayTextDisabled,
                              selected && styles.dayTextSelected,
                            ]}
                          >
                            {day}
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </View>

            {mode === 'datetime' && (
              <View style={styles.timeRow}>
                <Stepper
                  label="Hour"
                  value={pad(draft.getHours())}
                  onUp={() => stepHour(1)}
                  onDown={() => stepHour(-1)}
                />
                <Text style={styles.colon}>:</Text>
                <Stepper
                  label="Min"
                  value={pad(draft.getMinutes())}
                  onUp={() => stepMinute(1)}
                  onDown={() => stepMinute(-1)}
                />
              </View>
            )}

            <Text style={styles.preview}>{mode === 'date' ? formatDate(draft) : formatDateTime(draft)}</Text>

            <View style={styles.actions}>
              <Pressable style={styles.cancelBtn} onPress={() => setOpen(false)}>
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
              <Pressable style={styles.doneBtn} onPress={done}>
                <Text style={styles.doneText}>Done</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
};

const Stepper: React.FC<{ label: string; value: string; onUp: () => void; onDown: () => void }> = ({
  label,
  value,
  onUp,
  onDown,
}) => (
  <View style={styles.stepper}>
    <Text style={styles.stepLabel}>{label}</Text>
    <Pressable onPress={onUp} hitSlop={8} style={styles.stepBtn} accessibilityLabel={`${label} up`}>
      <Ionicons name="chevron-up" size={20} color={colors.primary} />
    </Pressable>
    <Text style={styles.stepValue}>{value}</Text>
    <Pressable onPress={onDown} hitSlop={8} style={styles.stepBtn} accessibilityLabel={`${label} down`}>
      <Ionicons name="chevron-down" size={20} color={colors.primary} />
    </Pressable>
  </View>
);

const styles = StyleSheet.create({
  label: { fontFamily: fonts.bodyBold, fontSize: 12, color: colors.textMuted, marginBottom: 4 },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 11,
    backgroundColor: colors.background,
  },
  fieldText: { fontFamily: fonts.bodySemi, flex: 1, fontSize: 14, color: colors.text },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.md,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: 10,
  },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  navBtn: { padding: 4 },
  monthTitle: { fontFamily: fonts.bodyBold, fontSize: 16, color: colors.text },
  weekRow: { flexDirection: 'row' },
  weekday: { fontFamily: fonts.bodyBold, flex: 1, textAlign: 'center', fontSize: 12, color: colors.textMuted },
  grid: { gap: 2 },
  cell: { flex: 1, aspectRatio: 1, alignItems: 'center', justifyContent: 'center' },
  dayBubble: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  dayBubbleSelected: { backgroundColor: colors.primary },
  dayText: { fontFamily: fonts.body, fontSize: 14, color: colors.text },
  dayTextDisabled: { color: colors.border },
  dayTextSelected: { fontFamily: fonts.bodyBold, color: '#FFFFFF' },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 10,
  },
  colon: { fontFamily: fonts.bodyBold, fontSize: 28, color: colors.text, marginTop: 14 },
  stepper: { alignItems: 'center', gap: 2 },
  stepLabel: { fontFamily: fonts.bodyBold, fontSize: 11, color: colors.textMuted },
  stepBtn: { padding: 4 },
  stepValue: { fontFamily: fonts.bodyBold, fontSize: 28, color: colors.text, minWidth: 48, textAlign: 'center' },
  preview: { fontFamily: fonts.bodySemi, textAlign: 'center', fontSize: 13, color: colors.secondary },
  actions: { flexDirection: 'row', gap: 8 },
  cancelBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: radius.sm,
    alignItems: 'center',
    backgroundColor: colors.background,
  },
  cancelText: { fontFamily: fonts.bodyBold, color: colors.textMuted, fontSize: 14 },
  doneBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: radius.sm,
    alignItems: 'center',
    backgroundColor: colors.primary,
  },
  doneText: { fontFamily: fonts.bodyBold, color: '#FFFFFF', fontSize: 14 },
});
