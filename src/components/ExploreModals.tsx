import React, { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { slotDurationMinutes, useApp } from '../context/AppContext';
import { calculateCreditValuation, getTierMultiplier } from '../engine/creditReputation';
import { ExchangeType, SkillListing, SkillTier, ValuationBreakdown } from '../types/models';
import { colors, radius, spacing } from '../theme/theme';
import { ValuationBreakdownCard } from './ValuationBreakdownCard';

const newIdempotencyKey = () => `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

/** Default service deadline: one week from today, as YYYY-MM-DD. */
const defaultDeadline = () => new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

interface DetailModalProps {
  listing: SkillListing | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export const ListingDetailModal: React.FC<DetailModalProps> = ({
  listing,
  onClose,
  onSuccess,
}) => {
  const {
    currentUser,
    users,
    categories,
    slots,
    getListingValuation,
    bookLiveSession,
    createServiceRequest,
    fetchProviderSlots,
    getPriceEstimate,
  } = useApp();

  const [selectedSlotId, setSelectedSlotId] = useState<string>('');
  const [taskNotes, setTaskNotes] = useState('');
  const [deadline, setDeadline] = useState(defaultDeadline);
  const [error, setError] = useState<string | null>(null);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [estimate, setEstimate] = useState<ValuationBreakdown | null>(null);
  // One key per time the modal opens: a double tap or retry re-sends the SAME key, so the
  // server returns the first booking instead of creating (and charging for) a second one.
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);

  useEffect(() => {
    setError(null);
    setTaskNotes('');
    setSelectedSlotId('');
    setEstimate(null);
    setDeadline(defaultDeadline());
    setIdempotencyKey(newIdempotencyKey());
    if (listing && listing.exchange_type === 'LIVE' && listing.user_id !== currentUser?._id) {
      setSlotsLoading(true);
      fetchProviderSlots(listing.user_id).then((res) => {
        setSlotsLoading(false);
        if (!res.ok) setError(res.error ?? 'Could not load time slots.');
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listing]);

  // Selected slot length decides the price, so ask the server for the exact amount.
  useEffect(() => {
    if (!listing || !selectedSlotId) {
      setEstimate(null);
      return;
    }
    const slot = slots.find((s) => s._id === selectedSlotId);
    if (!slot) return;
    let cancelled = false;
    getPriceEstimate(listing._id, slotDurationMinutes(slot)).then((b) => {
      if (!cancelled) setEstimate(b);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listing, selectedSlotId]);

  if (!listing) return null;

  const provider = users.find((u) => u._id === listing.user_id);
  const category = categories.find((c) => c._id === listing.category_id);
  const breakdown = estimate ?? getListingValuation(listing);
  const isOwn = currentUser?._id === listing.user_id;
  const openSlots = slots
    // Slots under 15 min (made before that rule existed) can never be booked, so don't offer them.
    .filter(
      (s) =>
        s.user_id === listing.user_id &&
        !s.is_booked &&
        Date.parse(s.end_time) - Date.parse(s.start_time) >= 15 * 60_000
    )
    .sort((a, b) => a.start_time.localeCompare(b.start_time));

  const handleConfirm = async () => {
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    const result =
      listing.exchange_type === 'LIVE'
        ? await bookLiveSession(listing._id, selectedSlotId, idempotencyKey)
        : await createServiceRequest(listing._id, taskNotes, `${deadline.trim()}T18:00:00Z`, idempotencyKey);
    setSubmitting(false);

    if (!result.ok) {
      setError(result.error ?? 'Operation failed.');
      return;
    }
    onSuccess(
      listing.exchange_type === 'LIVE'
        ? `Session booked! ${breakdown.total_credits.toFixed(2)} CR locked in escrow.`
        : `Service requested! ${breakdown.total_credits.toFixed(2)} CR locked in escrow.`
    );
    onClose();
  };

  return (
    <Modal visible={!!listing} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <ScrollView contentContainerStyle={styles.sheetContent}>
            <Text style={styles.badge}>
              {listing.exchange_type} • {category?.name} • {listing.tier_level}
            </Text>
            <Text style={styles.title}>{listing.title}</Text>
            <Text style={styles.meta}>
              Provider: @{provider?.username} • ★ {provider?.reputation_score.toFixed(1)} (
              {provider?.reputation_factor}x)
            </Text>
            <Text style={styles.body}>{listing.description}</Text>

            <ValuationBreakdownCard
              breakdown={breakdown}
              title={estimate ? 'Exact price for the selected slot' : undefined}
            />

            {!isOwn && listing.exchange_type === 'LIVE' && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Select Available Time Slot</Text>
                {slotsLoading ? (
                  <Text style={styles.emptyText}>Loading time slots...</Text>
                ) : openSlots.length === 0 ? (
                  <Text style={styles.emptyText}>No open slots published by this provider.</Text>
                ) : (
                  openSlots.map((slot) => {
                    const active = selectedSlotId === slot._id;
                    const label = `${slot.start_time.slice(0, 10)}  ${slot.start_time.slice(11, 16)} - ${slot.end_time.slice(11, 16)} UTC`;
                    return (
                      <Pressable
                        key={slot._id}
                        style={[styles.slotChip, active && styles.slotChipActive]}
                        onPress={() => setSelectedSlotId(slot._id)}
                      >
                        <Text style={[styles.slotText, active && styles.slotTextActive]}>{label}</Text>
                      </Pressable>
                    );
                  })
                )}
              </View>
            )}

            {!isOwn && listing.exchange_type === 'SERVICE' && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Task Details</Text>
                <TextInput
                  style={[styles.input, styles.multiline]}
                  multiline
                  placeholder="Describe what you need done..."
                  value={taskNotes}
                  onChangeText={setTaskNotes}
                />
                <TextInput
                  style={styles.input}
                  placeholder="Target deadline (YYYY-MM-DD)"
                  value={deadline}
                  onChangeText={setDeadline}
                />
              </View>
            )}

            {error && <Text style={styles.error}>{error}</Text>}

            <View style={styles.actions}>
              <Pressable style={styles.secondaryBtn} onPress={onClose}>
                <Text style={styles.secondaryBtnText}>Close</Text>
              </Pressable>
              {!isOwn && (
                <Pressable style={styles.primaryBtn} onPress={handleConfirm} disabled={submitting}>
                  <Text style={styles.primaryBtnText}>
                    {submitting
                      ? 'Locking credits...'
                      : listing.exchange_type === 'LIVE'
                        ? 'Confirm & Escrow'
                        : 'Request Service'}
                  </Text>
                </Pressable>
              )}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

interface CreateModalProps {
  visible: boolean;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

const TIERS: SkillTier[] = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'];

export const CreateListingModal: React.FC<CreateModalProps> = ({
  visible,
  onClose,
  onSuccess,
}) => {
  const { currentUser, categories, createListing } = useApp();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState(categories[0]?._id ?? '');

  // The category list is replaced when real data arrives from the backend. If the
  // remembered id no longer exists (e.g. an old mock id), fall back to the first real one.
  useEffect(() => {
    if (categories.length > 0 && !categories.some((c) => c._id === categoryId)) {
      setCategoryId(categories[0]._id);
    }
  }, [categories, categoryId]);
  const [exchangeType, setExchangeType] = useState<ExchangeType>('LIVE');
  const [tierLevel, setTierLevel] = useState<SkillTier>('BEGINNER');
  const [error, setError] = useState<string | null>(null);

  const selectedCategory = categories.find((c) => c._id === categoryId) ?? categories[0];
  // Demand is computed by the server from live activity after publishing,
  // so the preview assumes neutral demand (1.0). Tier is included like on the server.
  const preview = calculateCreditValuation(
    (selectedCategory?.base_skill_value ?? 1.0) * getTierMultiplier(tierLevel),
    1.0,
    currentUser?.reputation_factor ?? 1.0
  );

  const [publishing, setPublishing] = useState(false);

  const handlePublish = async () => {
    if (publishing) return;
    setError(null);
    setPublishing(true);
    const result = await createListing({
      title,
      description,
      category_id: categoryId,
      exchange_type: exchangeType,
      tier_level: tierLevel,
    });
    setPublishing(false);
    if (!result.ok) {
      setError(result.error ?? 'Could not publish listing.');
      return;
    }
    setTitle('');
    setDescription('');
    onSuccess('Skill listing published to Marketplace.');
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <ScrollView contentContainerStyle={styles.sheetContent}>
            <Text style={styles.title}>Offer a New Skill</Text>

            <TextInput
              style={styles.input}
              placeholder="Listing title (e.g. TypeScript Code Review)"
              value={title}
              onChangeText={setTitle}
            />
            <TextInput
              style={[styles.input, styles.multiline]}
              multiline
              placeholder="Describe what learners or requesters will get..."
              value={description}
              onChangeText={setDescription}
            />

            <Text style={styles.sectionTitle}>Exchange Type</Text>
            <View style={styles.pillRow}>
              {(['LIVE', 'SERVICE'] as ExchangeType[]).map((type) => (
                <Pressable
                  key={type}
                  style={[styles.pill, exchangeType === type && styles.pillActive]}
                  onPress={() => setExchangeType(type)}
                >
                  <Text style={[styles.pillText, exchangeType === type && styles.pillTextActive]}>
                    {type === 'LIVE' ? 'Live Session' : 'Service Task'}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={styles.sectionTitle}>Category</Text>
            <View style={styles.pillRow}>
              {categories.map((cat) => (
                <Pressable
                  key={cat._id}
                  style={[styles.pill, categoryId === cat._id && styles.pillActive]}
                  onPress={() => setCategoryId(cat._id)}
                >
                  <Text style={[styles.pillText, categoryId === cat._id && styles.pillTextActive]}>
                    {cat.name}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={styles.sectionTitle}>Difficulty Tier</Text>
            <View style={styles.pillRow}>
              {TIERS.map((tier) => (
                <Pressable
                  key={tier}
                  style={[styles.pill, tierLevel === tier && styles.pillActive]}
                  onPress={() => setTierLevel(tier)}
                >
                  <Text style={[styles.pillText, tierLevel === tier && styles.pillTextActive]}>
                    {tier}
                  </Text>
                </Pressable>
              ))}
            </View>

            <ValuationBreakdownCard breakdown={preview} title="Estimated Earnings Preview (at demand 1.0)" />

            {error && <Text style={styles.error}>{error}</Text>}

            <View style={styles.actions}>
              <Pressable style={styles.secondaryBtn} onPress={onClose}>
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </Pressable>
              <Pressable style={styles.primaryBtn} onPress={handlePublish} disabled={publishing}>
                <Text style={styles.primaryBtnText}>{publishing ? 'Publishing...' : 'Publish Skill'}</Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '88%',
  },
  sheetContent: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  badge: { fontSize: 12, fontWeight: '700', color: colors.secondary },
  title: { fontSize: 20, fontWeight: '800', color: colors.text },
  meta: { fontSize: 13, color: colors.textMuted, fontWeight: '600' },
  body: { fontSize: 14, color: colors.text, lineHeight: 20 },
  section: { gap: spacing.sm },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: colors.text },
  emptyText: { fontSize: 13, color: colors.warning },
  slotChip: {
    padding: 12,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  slotChipActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  slotText: { fontSize: 13, color: colors.text, fontWeight: '600' },
  slotTextActive: { color: colors.primary },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: 12,
    fontSize: 14,
    backgroundColor: colors.background,
    color: colors.text,
  },
  multiline: { minHeight: 76, textAlignVertical: 'top' },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  pillActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  pillText: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  pillTextActive: { color: '#FFFFFF' },
  error: { color: colors.danger, fontSize: 13, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  secondaryBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  secondaryBtnText: { color: colors.text, fontWeight: '700' },
  primaryBtn: {
    flex: 2,
    paddingVertical: 13,
    borderRadius: radius.sm,
    backgroundColor: colors.primary,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '700' },
});