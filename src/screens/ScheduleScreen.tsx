import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { AvailabilitySlot } from '../types/models';
import { colors, radius, shadows, spacing, fonts } from '../theme/theme';
import { DateTimeField } from '../components/DateTimeField';
import { formatRange, nextFullHour } from '../utils/datetime';

export const ScheduleScreen: React.FC = () => {
  const {
    currentUser,
    slots,
    addAvailabilitySlot,
    deleteAvailabilitySlot,
    scheduleLoading,
    scheduleError,
    refreshSchedule,
  } = useApp();
  // Default suggestion: today, next full hour, 1 hour long (always in the future).
  // These are local-time Dates; they are converted to UTC only when sent to the server.
  const [start, setStart] = useState(() => nextFullHour(0));
  const [end, setEnd] = useState(() => new Date(nextFullHour(0).getTime() + 60 * 60_000));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const mySlots = useMemo(
    () =>
      slots
        .filter((s) => s.user_id === currentUser?._id)
        .sort((a, b) => a.start_time.localeCompare(b.start_time)),
    [slots, currentUser]
  );

  // Moving the start moves the end with it, so the slot keeps its length.
  const handleStartChange = (next: Date) => {
    setEnd((prevEnd) => new Date(next.getTime() + Math.max(prevEnd.getTime() - start.getTime(), 15 * 60_000)));
    setStart(next);
  };

  const handleAdd = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    const res = await addAvailabilitySlot(start.toISOString(), end.toISOString());
    setBusy(false);
    if (!res.ok) {
      setError(res.error ?? 'Could not add slot.');
      return;
    }
    setBanner('Availability slot added.');
    setTimeout(() => setBanner(null), 3000);
  };

  const handleDelete = async (slotId: string) => {
    setError(null);
    const res = await deleteAvailabilitySlot(slotId);
    if (!res.ok) {
      setError(res.error ?? 'Could not delete slot.');
      return;
    }
    setBanner('Availability slot removed.');
    setTimeout(() => setBanner(null), 3000);
  };

  const renderSlot = ({ item }: { item: AvailabilitySlot }) => (
    <View style={styles.slotCard}>
      <View style={styles.slotInfo}>
        <Text style={styles.slotTime}>{formatRange(item.start_time, item.end_time)}</Text>
        <Text style={[styles.slotStatus, item.is_booked ? styles.booked : styles.open]}>
          {item.is_booked ? 'BOOKED' : 'OPEN'}
        </Text>
      </View>

      {!item.is_booked && (
        <Pressable onPress={() => handleDelete(item._id)} style={styles.deleteBtn}>
          <Ionicons name="trash-outline" size={18} color={colors.danger} />
        </Pressable>
      )}
    </View>
  );

  return (
    <View style={styles.container}>
      {banner && (
        <View style={styles.banner}>
          <Ionicons name="checkmark-circle" size={18} color={colors.success} />
          <Text style={styles.bannerText}>{banner}</Text>
        </View>
      )}

      <FlatList
        data={mySlots}
        keyExtractor={(item) => item._id}
        renderItem={renderSlot}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={scheduleLoading} onRefresh={refreshSchedule} />}
        ListHeaderComponent={
          <View style={styles.formCard}>
            <Text style={styles.title}>Add Availability Window</Text>
            <DateTimeField label="Starts" value={start} onChange={handleStartChange} minimumDate={new Date()} />
            <DateTimeField label="Ends" value={end} onChange={setEnd} minimumDate={start} />
            <Text style={styles.hint}>Times are in your local time zone.</Text>
            {(error || scheduleError) && <Text style={styles.error}>{error ?? scheduleError}</Text>}
            <Pressable style={styles.addBtn} onPress={handleAdd} disabled={busy}>
              <Text style={styles.addBtnText}>{busy ? 'Adding...' : 'Add Time Slot'}</Text>
            </Pressable>
          </View>
        }
        ListEmptyComponent={
          <Text style={styles.empty}>No availability slots defined yet.</Text>
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.successSoft,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  bannerText: { fontFamily: fonts.bodySemi, color: colors.success, fontSize: 13, flex: 1 },
  formCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 10,
    marginBottom: 4,
    ...shadows.card,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 26,
    color: colors.text,
    lineHeight: 28,
    textTransform: 'uppercase',
  },
  hint: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted },
  error: { fontFamily: fonts.bodySemi, color: colors.danger, fontSize: 12 },
  addBtn: {
    backgroundColor: colors.ink,
    paddingVertical: 12,
    borderRadius: radius.sm,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: colors.border,
  },
  addBtnText: {
    fontFamily: fonts.bodyHeavy,
    color: colors.onInk,
    fontSize: 14,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  list: {
    padding: spacing.md,
    gap: 10,
    maxWidth: 900,
    width: '100%',
    alignSelf: 'center',
  },
  slotCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    padding: 14,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: colors.border,
    ...shadows.card,
  },
  slotInfo: { flex: 1, gap: 4, paddingRight: 8 },
  slotTime: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.text },
  slotStatus: { fontFamily: fonts.bodyHeavy, fontSize: 11 },
  open: { color: colors.success },
  booked: { color: colors.textMuted },
  deleteBtn: { padding: 6 },
  empty: { textAlign: 'center', color: colors.textMuted, marginTop: 32 },
});
