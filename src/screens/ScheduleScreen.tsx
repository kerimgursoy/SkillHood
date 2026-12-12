import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { AvailabilitySlot } from '../types/models';
import { colors, radius, spacing } from '../theme/theme';

function defaultSlot(): { start: string; end: string } {
  const start = new Date();
  start.setUTCDate(start.getUTCDate() + 1);
  start.setUTCMinutes(0, 0, 0);
  start.setUTCHours(start.getUTCHours() + 1);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  // Drop milliseconds: "2026-12-13T10:00:00Z" is easier to read and edit than "...:00.000Z"
  return { start: start.toISOString().replace('.000Z', 'Z'), end: end.toISOString().replace('.000Z', 'Z') };
}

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
  // Default suggestion: tomorrow, next full hour, 1 hour long (always in the future).
  const [startInput, setStartInput] = useState(() => defaultSlot().start);
  const [endInput, setEndInput] = useState(() => defaultSlot().end);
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

  const handleAdd = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    const res = await addAvailabilitySlot(startInput, endInput);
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
        <Text style={styles.slotTime}>
          {item.start_time.slice(0, 10)} • {item.start_time.slice(11, 16)} – {item.end_time.slice(11, 16)} UTC
        </Text>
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

      <View style={styles.formCard}>
        <Text style={styles.title}>Add Availability Window</Text>
        <TextInput
          style={styles.input}
          placeholder="Start ISO (e.g. 2026-12-15T16:00:00Z)"
          autoCapitalize="none"
          value={startInput}
          onChangeText={setStartInput}
        />
        <TextInput
          style={styles.input}
          placeholder="End ISO (e.g. 2026-12-15T17:00:00Z)"
          autoCapitalize="none"
          value={endInput}
          onChangeText={setEndInput}
        />
        {(error || scheduleError) && <Text style={styles.error}>{error ?? scheduleError}</Text>}
        <Pressable style={styles.addBtn} onPress={handleAdd} disabled={busy}>
          <Text style={styles.addBtnText}>{busy ? 'Adding...' : 'Add Time Slot'}</Text>
        </Pressable>
      </View>

      <FlatList
        data={mySlots}
        keyExtractor={(item) => item._id}
        renderItem={renderSlot}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={scheduleLoading} onRefresh={refreshSchedule} />}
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
    backgroundColor: '#DCFCE7',
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  bannerText: { color: '#166534', fontSize: 13, fontWeight: '600', flex: 1 },
  formCard: {
    backgroundColor: colors.surface,
    padding: spacing.md,
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  title: { fontSize: 16, fontWeight: '700', color: colors.text },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: 10,
    fontSize: 13,
    backgroundColor: colors.background,
    color: colors.text,
  },
  error: { color: colors.danger, fontSize: 12, fontWeight: '600' },
  addBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: radius.sm,
    alignItems: 'center',
  },
  addBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  list: { padding: spacing.md, gap: 10 },
  slotCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    padding: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  slotInfo: { gap: 4 },
  slotTime: { fontSize: 14, fontWeight: '600', color: colors.text },
  slotStatus: { fontSize: 11, fontWeight: '800' },
  open: { color: colors.success },
  booked: { color: colors.textMuted },
  deleteBtn: { padding: 6 },
  empty: { textAlign: 'center', color: colors.textMuted, marginTop: 32 },
});