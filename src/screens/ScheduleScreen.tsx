import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { AvailabilitySlot } from '../types/models';
import { colors, radius, spacing } from '../theme/theme';

export const ScheduleScreen: React.FC = () => {
  const { currentUser, slots, addAvailabilitySlot, deleteAvailabilitySlot } = useApp();
  const [startInput, setStartInput] = useState('2026-12-15T16:00:00Z');
  const [endInput, setEndInput] = useState('2026-12-15T17:00:00Z');
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const mySlots = useMemo(
    () => slots.filter((s) => s.user_id === currentUser?._id),
    [slots, currentUser]
  );

  const handleAdd = () => {
    setError(null);
    const res = addAvailabilitySlot(startInput, endInput);
    if (!res.ok) {
      setError(res.error ?? 'Could not add slot.');
      return;
    }
    setBanner('Availability slot added.');
    setTimeout(() => setBanner(null), 3000);
  };

  const handleDelete = (slotId: string) => {
    setError(null);
    const res = deleteAvailabilitySlot(slotId);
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
        {error && <Text style={styles.error}>{error}</Text>}
        <Pressable style={styles.addBtn} onPress={handleAdd}>
          <Text style={styles.addBtnText}>Add Time Slot</Text>
        </Pressable>
      </View>

      <FlatList
        data={mySlots}
        keyExtractor={(item) => item._id}
        renderItem={renderSlot}
        contentContainerStyle={styles.list}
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