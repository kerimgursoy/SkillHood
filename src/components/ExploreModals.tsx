import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { slotDurationMinutes, useApp } from '../context/AppContext';
import { calculateCreditValuation, getTierMultiplier } from '../engine/creditReputation';
import {
  ExchangeType,
  ProviderReviewsData,
  SkillListing,
  SkillTier,
  ValuationBreakdown,
} from '../types/models';
import { categoryColor, colors, radius, shadows, spacing, fonts } from '../theme/theme';
import { Avatar } from './Avatar';
import { DateTimeField } from './DateTimeField';
import { ValuationBreakdownCard } from './ValuationBreakdownCard';
import { formatDate, formatRange } from '../utils/datetime';

const newIdempotencyKey = () => `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

/** Default service deadline: one week from now, end of day local time so selecting "today" always stays valid. */
const defaultDeadline = () => {
  const d = new Date(Date.now() + 7 * 86400000);
  d.setHours(23, 59, 59, 0);
  return d;
};

const endOfDay = (d: Date) => {
  const next = new Date(d);
  next.setHours(23, 59, 59, 0);
  return next;
};

interface DetailModalProps {
  listing: SkillListing | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

const ListingDetailContent: React.FC<{
  listing: SkillListing;
  onClose: () => void;
  onSuccess: (message: string) => void;
}> = ({ listing, onClose, onSuccess }) => {
  const {
    currentUser,
    users,
    categories,
    slots,
    getListingValuation,
    bookLiveSession,
    createServiceRequest,
    fetchProviderSlots,
    fetchProviderReviews,
    getPriceEstimate,
  } = useApp();

  const insets = useSafeAreaInsets();
  const [selectedSlotId, setSelectedSlotId] = useState<string>('');
  const [taskNotes, setTaskNotes] = useState('');
  const [deadline, setDeadline] = useState(defaultDeadline);
  const [error, setError] = useState<string | null>(null);
  const [slotsLoading, setSlotsLoading] = useState(
    () => listing.exchange_type === 'LIVE' && listing.user_id !== currentUser?._id
  );
  const [reviewsData, setReviewsData] = useState<ProviderReviewsData | null>(null);
  const [reviewsLoading, setReviewsLoading] = useState(true);
  const [reviewsError, setReviewsError] = useState<string | null>(null);
  const [showAllReviews, setShowAllReviews] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [estimate, setEstimate] = useState<{ slotId: string; breakdown: ValuationBreakdown } | null>(null);
  // One key per time the modal opens: a double tap or retry re-sends the SAME key, so the
  // server returns the first booking instead of creating (and charging for) a second one.
  const [idempotencyKey] = useState(newIdempotencyKey);

  useEffect(() => {
    let cancelled = false;
    fetchProviderReviews(listing.user_id).then((res) => {
      if (cancelled) return;
      setReviewsLoading(false);
      if (res.ok) setReviewsData(res.data);
      else setReviewsError(res.error);
    });

    if (listing.exchange_type === 'LIVE' && listing.user_id !== currentUser?._id) {
      fetchProviderSlots(listing.user_id).then((res) => {
        if (cancelled) return;
        setSlotsLoading(false);
        if (!res.ok) setError(res.error ?? 'Could not load time slots.');
      });
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listing._id]);

  // Selected slot length decides the price, so ask the server for the exact amount.
  useEffect(() => {
    if (!selectedSlotId) return;
    const slot = slots.find((s) => s._id === selectedSlotId);
    if (!slot) return;
    let cancelled = false;
    getPriceEstimate(listing._id, slotDurationMinutes(slot)).then((b) => {
      if (!cancelled && b) setEstimate({ slotId: selectedSlotId, breakdown: b });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listing._id, selectedSlotId]);

  const provider = users.find((u) => u._id === listing.user_id);
  const category = categories.find((c) => c._id === listing.category_id);
  const activeEstimate = estimate?.slotId === selectedSlotId ? estimate.breakdown : null;
  const breakdown = activeEstimate ?? getListingValuation(listing);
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
        : await createServiceRequest(listing._id, taskNotes, deadline.toISOString(), idempotencyKey);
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
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}
      >
        <View style={styles.sheet}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[
              styles.sheetContent,
              { paddingBottom: Math.max(insets.bottom, spacing.lg) },
            ]}
          >
            {/* Design D: the listing's category colour as a band, with the title printed large. */}
            <View style={[styles.detailBand, { backgroundColor: categoryColor(category?.name) }]}>
              <View style={styles.bandHandle} />
              <View style={styles.detailTopRow}>
                <View style={styles.bandLetter}>
                  <Text style={styles.bandLetterText}>
                    {(category?.name ?? '?').charAt(0).toUpperCase()}
                  </Text>
                </View>
                <Text style={styles.badge}>
                  {category?.name} · {listing.tier_level}
                </Text>
              </View>
              <Text style={styles.detailTitle}>{listing.title}</Text>
              <View style={styles.providerRow}>
                <Avatar uri={provider?.avatar_url} name={provider?.username} size={36} />
                <View style={styles.providerInfo}>
                  <Text style={styles.bandProviderName}>@{provider?.username ?? 'provider'}</Text>
                  <Text style={styles.bandMeta}>
                    ★ {provider?.reputation_score.toFixed(1) ?? '4.0'} ({provider?.reputation_factor ?? 1}x)
                    {reviewsData ? ` · ${reviewsData.total_ratings} review${reviewsData.total_ratings === 1 ? '' : 's'}` : ''}
                  </Text>
                </View>
              </View>
            </View>

            {/* What kind of exchange this is, said plainly: the app's two main features. */}
            <View
              style={[
                styles.typeStrip,
                listing.exchange_type === 'LIVE' ? styles.typeStripLive : styles.typeStripService,
              ]}
            >
              <Ionicons
                name={listing.exchange_type === 'LIVE' ? 'videocam-outline' : 'document-text-outline'}
                size={20}
                color={listing.exchange_type === 'LIVE' ? colors.ink : colors.onInk}
              />
              <Text
                style={[
                  styles.typeStripText,
                  listing.exchange_type !== 'LIVE' && { color: colors.onInk },
                ]}
              >
                {listing.exchange_type === 'LIVE' ? (
                  <>
                    <Text style={styles.typeStripBold}>Live session. </Text>
                    You meet online at the time you pick. Your credits stay on hold until the
                    session is confirmed.
                  </>
                ) : (
                  <>
                    <Text style={styles.typeStripBold}>Service task. </Text>
                    Describe the job and set a deadline. Your credits stay on hold until you
                    accept the delivery.
                  </>
                )}
              </Text>
            </View>

            <Text style={styles.body}>{listing.description}</Text>

            <ValuationBreakdownCard
              breakdown={breakdown}
              title={activeEstimate ? 'Exact price for the selected slot' : undefined}
            />

            {!isOwn && listing.exchange_type === 'LIVE' && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Pick a time</Text>
                {slotsLoading ? (
                  <Text style={styles.emptyText}>Loading time slots...</Text>
                ) : openSlots.length === 0 ? (
                  <Text style={styles.emptyText}>No open slots published by this provider.</Text>
                ) : (
                  openSlots.map((slot) => {
                    const active = selectedSlotId === slot._id;
                    const label = formatRange(slot.start_time, slot.end_time);
                    return (
                      <Pressable
                        key={slot._id}
                        style={[styles.slotChip, active && styles.slotChipActive]}
                        onPress={() => setSelectedSlotId(slot._id)}
                      >
                        <Text style={[styles.slotText, active && styles.slotTextActive]}>{label}</Text>
                        {active && <Ionicons name="checkmark-circle" size={18} color={colors.live} />}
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
                <DateTimeField
                  label="Target deadline"
                  mode="date"
                  value={deadline}
                  onChange={(d) => setDeadline(endOfDay(d))}
                  minimumDate={new Date()}
                />
              </View>
            )}

            <View style={styles.section}>
              <View style={styles.reviewsHeader}>
                <Text style={styles.sectionTitle}>
                  Provider Reviews{reviewsData ? ` (${reviewsData.total_ratings})` : ''}
                </Text>
                {reviewsData && reviewsData.total_ratings > 0 && (
                  <Text style={styles.ratingPill}>★ {provider?.reputation_score.toFixed(1) ?? '4.0'}</Text>
                )}
              </View>

              {reviewsLoading ? (
                <Text style={styles.mutedText}>Loading reviews...</Text>
              ) : reviewsError ? (
                <Text style={styles.mutedText}>{reviewsError}</Text>
              ) : !reviewsData || reviewsData.total_ratings === 0 ? (
                <Text style={styles.mutedText}>No reviews yet for @{provider?.username ?? 'this provider'}.</Text>
              ) : (
                <>
                  <View style={styles.distCard}>
                    {([5, 4, 3, 2, 1] as const).map((star) => {
                      const count = reviewsData.distribution[star] ?? 0;
                      const pct = reviewsData.total_ratings
                        ? Math.round((count / reviewsData.total_ratings) * 100)
                        : 0;
                      return (
                        <View key={star} style={styles.distRow}>
                          <Text style={styles.distLabel}>{star}★</Text>
                          <View style={styles.distTrack}>
                            <View style={[styles.distFill, { width: `${pct}%` }]} />
                          </View>
                          <Text style={styles.distCount}>{count}</Text>
                        </View>
                      );
                    })}
                  </View>

                  {(showAllReviews ? reviewsData.reviews : reviewsData.reviews.slice(0, 3)).map((rev) => (
                    <View key={rev._id} style={styles.reviewCard}>
                      <View style={styles.reviewTop}>
                        <View style={styles.reviewAuthor}>
                          <Avatar uri={rev.rater?.avatar_url} name={rev.rater?.username ?? 'peer'} size={24} />
                          <Text style={styles.reviewUser}>@{rev.rater?.username ?? 'peer'}</Text>
                          <Text style={styles.reviewType}>{rev.exchange_type}</Text>
                        </View>
                        <View style={styles.reviewScoreRow}>
                          <Ionicons name="star" size={13} color={colors.warning} />
                          <Text style={styles.reviewScore}>{rev.score}</Text>
                        </View>
                      </View>
                      {rev.feedback ? (
                        <Text style={styles.reviewFeedback}>{rev.feedback}</Text>
                      ) : (
                        <Text style={styles.reviewMuted}>No written comment.</Text>
                      )}
                      {rev.tags.length > 0 && (
                        <View style={styles.tagRow}>
                          {rev.tags.map((tag) => (
                            <Text key={tag} style={styles.tagChip}>
                              {tag}
                            </Text>
                          ))}
                        </View>
                      )}
                      <Text style={styles.reviewDate}>{formatDate(rev.created_at)}</Text>
                    </View>
                  ))}

                  {reviewsData.reviews.length > 3 && (
                    <Pressable onPress={() => setShowAllReviews((v) => !v)} style={styles.moreBtn}>
                      <Text style={styles.moreBtnText}>
                        {showAllReviews
                          ? 'Show fewer reviews'
                          : `Show all ${reviewsData.reviews.length} reviews`}
                      </Text>
                    </Pressable>
                  )}
                </>
              )}
            </View>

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
                      : `${listing.exchange_type === 'LIVE' ? 'Book' : 'Request'} · hold ${breakdown.total_credits.toFixed(2)} CR`}
                  </Text>
                </Pressable>
              )}
            </View>
          </ScrollView>
          <Pressable
            style={styles.bandClose}
            onPress={onClose}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <Ionicons name="close" size={20} color={colors.ink} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

export const ListingDetailModal: React.FC<DetailModalProps> = ({
  listing,
  onClose,
  onSuccess,
}) => {
  if (!listing) return null;
  return (
    <ListingDetailContent
      key={listing._id}
      listing={listing}
      onClose={onClose}
      onSuccess={onSuccess}
    />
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
  const insets = useSafeAreaInsets();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState(categories[0]?._id ?? '');
  const activeCategoryId = categories.some((c) => c._id === categoryId)
    ? categoryId
    : (categories[0]?._id ?? '');
  const [exchangeType, setExchangeType] = useState<ExchangeType>('LIVE');
  const [tierLevel, setTierLevel] = useState<SkillTier>('BEGINNER');
  const [error, setError] = useState<string | null>(null);

  const selectedCategory = categories.find((c) => c._id === activeCategoryId) ?? categories[0];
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
      category_id: activeCategoryId,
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
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}
      >
        <View style={styles.sheet}>
          <View style={styles.sheetHandleWrap}>
            <View style={styles.sheetHandle} />
            <Pressable style={styles.closeIconBtn} onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={20} color={colors.textMuted} />
            </Pressable>
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[
              styles.sheetContent,
              { paddingBottom: Math.max(insets.bottom, spacing.lg) },
            ]}
          >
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
                  style={[styles.pill, activeCategoryId === cat._id && styles.pillActive]}
                  onPress={() => setCategoryId(cat._id)}
                >
                  <Text style={[styles.pillText, activeCategoryId === cat._id && styles.pillTextActive]}>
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
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(17, 24, 39, 0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    // Kept below the top of the screen so the close button is never under the status bar
    // or Expo Go's floating tools button.
    maxHeight: '82%',
    width: '100%',
    overflow: 'hidden',
    maxWidth: 520,
    alignSelf: 'center',
    ...shadows.elevated,
  },
  sheetHandleWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 10,
    paddingBottom: 2,
    position: 'relative',
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
  },
  closeIconBtn: {
    position: 'absolute',
    right: 14,
    top: 8,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailTopRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  detailBand: {
    marginHorizontal: -spacing.lg,
    marginTop: -6,
    paddingHorizontal: spacing.lg,
    paddingTop: 10,
    paddingBottom: 18,
    gap: 10,
    borderBottomWidth: 2,
    borderBottomColor: colors.border,
  },
  bandHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.ink,
    opacity: 0.6,
    marginBottom: 14,
  },
  bandLetter: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bandLetterText: { fontFamily: fonts.bodyHeavy, fontSize: 14, color: '#FFFFFF' },
  detailTitle: {
    fontFamily: fonts.display,
    fontSize: 40,
    lineHeight: 40,
    paddingTop: 4,
    color: '#FFFFFF',
    textTransform: 'uppercase',
  },
  bandProviderName: { fontFamily: fonts.bodyBold, fontSize: 15, color: '#FFFFFF' },
  bandMeta: { fontFamily: fonts.bodySemi, fontSize: 13, color: '#FFFFFF' },
  bandClose: {
    position: 'absolute',
    right: 14,
    top: 14,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeStrip: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderWidth: 2,
    borderColor: colors.border,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  typeStripLive: { backgroundColor: colors.live },
  typeStripService: { backgroundColor: colors.ink },
  typeStripText: { flex: 1, fontFamily: fonts.body, fontSize: 14, lineHeight: 19, color: colors.ink },
  typeStripBold: { fontFamily: fonts.bodyHeavy },
  sheetContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: 6,
    paddingBottom: spacing.lg,
    gap: spacing.md,
  },
  badge: { fontFamily: fonts.monoBold, fontSize: 13, color: '#FFFFFF', textTransform: 'uppercase' },
  title: { fontFamily: fonts.bodyHeavy, fontSize: 20, color: colors.text },
  providerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  providerInfo: { flex: 1, gap: 2 },
  providerName: { fontFamily: fonts.bodyBold, fontSize: 14, color: colors.text },
  meta: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.textMuted },
  body: { fontFamily: fonts.body, fontSize: 14, color: colors.text, lineHeight: 20 },
  mutedText: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted },
  reviewsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  ratingPill: { fontFamily: fonts.bodyBold,
    fontSize: 12,
    color: colors.warning,
    backgroundColor: colors.warningSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  distCard: {
    backgroundColor: colors.background,
    borderRadius: radius.sm,
    padding: 10,
    borderWidth: 2,
    borderColor: colors.border,
    gap: 4,
  },
  distRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  distLabel: { fontFamily: fonts.bodyBold, width: 24, fontSize: 11, color: colors.textMuted },
  distTrack: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.border,
    overflow: 'hidden',
  },
  distFill: { height: '100%', backgroundColor: colors.warning, borderRadius: 3 },
  distCount: { fontFamily: fonts.body, width: 20, textAlign: 'right', fontSize: 11, color: colors.textMuted },
  reviewCard: {
    backgroundColor: colors.background,
    borderRadius: radius.sm,
    padding: 10,
    borderWidth: 2,
    borderColor: colors.border,
    gap: 5,
  },
  reviewTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  reviewAuthor: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 },
  reviewUser: { fontFamily: fonts.bodyBold, fontSize: 13, color: colors.text },
  reviewType: { fontFamily: fonts.bodyBold,
    fontSize: 10,
    color: colors.textMuted,
    backgroundColor: colors.surface,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  reviewScoreRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  reviewScore: { fontFamily: fonts.bodyHeavy, fontSize: 12, color: colors.text },
  reviewFeedback: { fontFamily: fonts.body, fontSize: 13, color: colors.text, lineHeight: 18 },
  reviewMuted: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted, fontStyle: 'italic' },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  tagChip: { fontFamily: fonts.bodySemi,
    fontSize: 11,
    color: colors.primary,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  reviewDate: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted },
  moreBtn: { alignSelf: 'flex-start', paddingVertical: 4 },
  moreBtnText: { fontFamily: fonts.bodyBold, fontSize: 12, color: colors.primary },
  section: { gap: spacing.sm },
  sectionTitle: { fontFamily: fonts.monoBold, fontSize: 12, color: colors.text, textTransform: 'uppercase', letterSpacing: 0.4 },
  emptyText: { fontFamily: fonts.body, fontSize: 13, color: colors.warning },
  slotChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  slotChipActive: { backgroundColor: colors.ink },
  slotText: { fontFamily: fonts.monoBold, fontSize: 14, color: colors.text },
  slotTextActive: { color: colors.onInk },
  input: { fontFamily: fonts.body,
    borderWidth: 2,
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
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  pillActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  pillText: { fontFamily: fonts.bodySemi, fontSize: 12, color: colors.textMuted },
  pillTextActive: { color: '#FFFFFF' },
  error: { fontFamily: fonts.bodySemi, color: colors.danger, fontSize: 13 },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  secondaryBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
  },
  secondaryBtnText: { fontFamily: fonts.bodyHeavy, color: colors.text, textTransform: 'uppercase' },
  // Main action as in the mockup: ink, uppercase, hard pink shadow.
  primaryBtn: {
    flex: 2,
    paddingVertical: 15,
    paddingHorizontal: 8,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.ink,
    alignItems: 'center',
    marginRight: 5,
    ...Platform.select({
      web: { boxShadow: `5px 5px 0 ${colors.pink}` },
      ios: {
        shadowColor: colors.pink,
        shadowOffset: { width: 5, height: 5 },
        shadowOpacity: 1,
        shadowRadius: 0,
      },
      default: {},
    }),
  },
  primaryBtnText: {
    fontFamily: fonts.bodyHeavy,
    color: colors.onInk,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    textAlign: 'center',
  },
});
