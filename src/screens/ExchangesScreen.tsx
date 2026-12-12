import React, { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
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
import { RatingModal, RatingTarget } from '../components/RatingModal';
import { LiveSession, ServiceRequest, ServiceStatus } from '../types/models';
import { colors, radius, spacing } from '../theme/theme';

type TabMode = 'LIVE' | 'SERVICE';

export const ExchangesScreen: React.FC = () => {
  const {
    currentUser,
    users,
    listings,
    liveSessions,
    serviceRequests,
    ratings,
    confirmLiveSession,
    cancelLiveSession,
    updateServiceStatus,
    signOffServiceRequest,
    exchangesLoading,
    exchangesError,
    refreshExchanges,
  } = useApp();
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  // Reload every time the tab is opened: the other person may have confirmed meanwhile.
  useFocusEffect(
    useCallback(() => {
      refreshExchanges();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
  );

  const runAction = async (id: string, action: () => Promise<{ ok: boolean; error?: string }>, okMsg: string) => {
    if (busyId) return;
    setError(null);
    setBusyId(id);
    const res = await action();
    setBusyId(null);
    if (res.ok) showToast(okMsg);
    else setError(res.error ?? 'Something went wrong.');
  };

  const [tab, setTab] = useState<TabMode>('LIVE');
  const [deliverableUrl, setDeliverableUrl] = useState('');
  const [deliverableNotes, setDeliverableNotes] = useState('');
  const [activeEditId, setActiveEditId] = useState<string | null>(null);
  const [ratingTarget, setRatingTarget] = useState<RatingTarget | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setBanner(msg);
    setTimeout(() => setBanner((cur) => (cur === msg ? null : cur)), 4000);
  };

  const hasRatedExchange = (exchangeId: string) =>
    ratings.some((r) => r.rater_id === currentUser?._id && r.exchange_id === exchangeId);

  const getUserName = (userId: string) =>
    users.find((u) => u._id === userId)?.username ?? 'peer';

  const getListingTitle = (skillId: string, sentTitle?: string) =>
    sentTitle ?? listings.find((l) => l._id === skillId)?.title ?? 'Skill Exchange';

  const renderLiveItem = ({ item }: { item: LiveSession }) => {
    const isTeacher = item.teacher_id === currentUser?._id;
    const counterpartyId = isTeacher ? item.learner_id : item.teacher_id;
    const rated = hasRatedExchange(item._id);
    const iConfirmed = isTeacher ? item.is_confirmed_by_teacher : item.is_confirmed_by_learner;
    const busy = busyId === item._id;
    // Same rules as the server: confirm only after the start time, cancel only before it.
    const started = Date.parse(item.scheduled_start) <= Date.now();

    return (
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.statusTag}>{item.status}</Text>
          <Text style={styles.credits}>{item.agreed_credits.toFixed(2)} CR</Text>
        </View>

        <Text style={styles.title}>{getListingTitle(item.skill_id, item.skill_title)}</Text>
        <Text style={styles.meta}>
          Teacher: @{getUserName(item.teacher_id)} • Learner: @{getUserName(item.learner_id)}
        </Text>
        <Text style={styles.meta}>
          {item.scheduled_start.slice(0, 16).replace('T', ' ')} UTC • {item.duration_minutes} min
        </Text>

        <View style={styles.confirmRow}>
          <Text style={[styles.chip, item.is_confirmed_by_teacher && styles.chipDone]}>
            Teacher: {item.is_confirmed_by_teacher ? 'Confirmed' : 'Pending'}
          </Text>
          <Text style={[styles.chip, item.is_confirmed_by_learner && styles.chipDone]}>
            Learner: {item.is_confirmed_by_learner ? 'Confirmed' : 'Pending'}
          </Text>
        </View>

        {item.status === 'SCHEDULED' && (
          <View style={styles.actions}>
            {!started ? (
              <Text style={styles.meta}>
                Confirm Completion becomes available when the session starts.
              </Text>
            ) : iConfirmed ? (
              <Text style={styles.meta}>
                You confirmed. Waiting for @{getUserName(counterpartyId)} to confirm before credits are released.
              </Text>
            ) : (
              <Pressable
                style={styles.primaryBtn}
                disabled={busy}
                onPress={() =>
                  runAction(item._id, () => confirmLiveSession(item._id), 'Your confirmation was recorded.')
                }
              >
                <Text style={styles.primaryBtnText}>{busy ? 'Saving...' : 'Confirm Completion'}</Text>
              </Pressable>
            )}

            {!started && (
            <Pressable
              style={styles.dangerBtn}
              disabled={busy}
              onPress={() => {
                // Two taps, because cancelling cannot be undone.
                if (confirmCancelId !== item._id) {
                  setConfirmCancelId(item._id);
                  return;
                }
                setConfirmCancelId(null);
                runAction(item._id, () => cancelLiveSession(item._id), 'Session cancelled and escrow refunded.');
              }}
            >
              <Text style={styles.dangerBtnText}>
                {confirmCancelId === item._id ? 'Tap again to cancel' : 'Cancel'}
              </Text>
            </Pressable>
            )}
          </View>
        )}

        {item.status === 'COMPLETED' && !rated && (
          <Pressable
            style={styles.rateBtn}
            onPress={() =>
              setRatingTarget({
                rateeId: counterpartyId,
                rateeName: getUserName(counterpartyId),
                exchangeType: 'LIVE',
                exchangeId: item._id,
                title: getListingTitle(item.skill_id, item.skill_title),
              })
            }
          >
            <Ionicons name="star-outline" size={16} color={colors.warning} />
            <Text style={styles.rateBtnText}>Leave Aging Reputation Rating</Text>
          </Pressable>
        )}
      </View>
    );
  };

  const renderServiceItem = ({ item }: { item: ServiceRequest }) => {
    const counterpartyId =
      item.requester_id === currentUser?._id ? item.provider_id : item.requester_id;
    const rated = hasRatedExchange(item._id);
    const isEditing = activeEditId === item._id;

    const advanceStatus = (nextStatus: ServiceStatus) => {
      const res = updateServiceStatus(item._id, nextStatus, deliverableUrl, deliverableNotes);
      if (res.ok) {
        setDeliverableUrl('');
        setDeliverableNotes('');
        setActiveEditId(null);
        showToast(`Task status updated to ${nextStatus}.`);
      } else {
        setError(res.error ?? 'Could not update the task.');
      }
    };

    return (
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.statusTag}>{item.status}</Text>
          <Text style={styles.credits}>{item.agreed_credits.toFixed(2)} CR</Text>
        </View>

        <Text style={styles.title}>{getListingTitle(item.skill_id, item.skill_title)}</Text>
        <Text style={styles.meta}>
          Requester: @{getUserName(item.requester_id)} • Provider: @{getUserName(item.provider_id)}
        </Text>
        <Text style={styles.body}>{item.description}</Text>

        {item.deliverable_notes && (
          <Text style={styles.note}>Notes: {item.deliverable_notes}</Text>
        )}
        {item.deliverable_urls.map((url) => (
          <Text key={url} style={styles.url}>
            Deliverable: {url}
          </Text>
        ))}

        {item.status !== 'COMPLETED' && (
          <>
            <Pressable
              style={styles.linkBtn}
              onPress={() => setActiveEditId(isEditing ? null : item._id)}
            >
              <Text style={styles.linkBtnText}>
                {isEditing ? 'Hide Deliverable Form' : 'Attach Deliverable / Update State'}
              </Text>
            </Pressable>

            {isEditing && (
              <View style={styles.editBox}>
                <TextInput
                  style={styles.input}
                  placeholder="Deliverable URL (e.g. https://storage.skillhood.app/file.zip)"
                  value={deliverableUrl}
                  onChangeText={setDeliverableUrl}
                />
                <TextInput
                  style={styles.input}
                  placeholder="Progress or handoff note"
                  value={deliverableNotes}
                  onChangeText={setDeliverableNotes}
                />
                <View style={styles.actions}>
                  {item.status === 'REQUESTED' && (
                    <Pressable style={styles.secondaryBtn} onPress={() => advanceStatus('ACCEPTED')}>
                      <Text style={styles.secondaryBtnText}>Accept</Text>
                    </Pressable>
                  )}
                  <Pressable style={styles.secondaryBtn} onPress={() => advanceStatus('IN_PROGRESS')}>
                    <Text style={styles.secondaryBtnText}>In Progress</Text>
                  </Pressable>
                  <Pressable
                    style={styles.dangerBtn}
                    onPress={() => advanceStatus('DISPUTED')}
                  >
                    <Text style={styles.dangerBtnText}>Dispute</Text>
                  </Pressable>
                </View>
              </View>
            )}

            <Pressable
              style={styles.primaryBtn}
              onPress={() => {
                const res = signOffServiceRequest(item._id);
                if (res.ok) showToast('Task signed off and escrow credits transferred.');
                else setError(res.error ?? 'Could not sign off the task.');
              }}
            >
              <Text style={styles.primaryBtnText}>Approve & Release Escrow</Text>
            </Pressable>
          </>
        )}

        {item.status === 'COMPLETED' && !rated && (
          <Pressable
            style={styles.rateBtn}
            onPress={() =>
              setRatingTarget({
                rateeId: counterpartyId,
                rateeName: getUserName(counterpartyId),
                exchangeType: 'SERVICE',
                exchangeId: item._id,
                title: getListingTitle(item.skill_id, item.skill_title),
              })
            }
          >
            <Ionicons name="star-outline" size={16} color={colors.warning} />
            <Text style={styles.rateBtnText}>Leave Aging Reputation Rating</Text>
          </Pressable>
        )}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      {banner && (
        <View style={styles.banner}>
          <Ionicons name="checkmark-circle" size={18} color={colors.success} />
          <Text style={styles.bannerText}>{banner}</Text>
        </View>
      )}
      {(error || exchangesError) && (
        <Pressable style={styles.errorBanner} onPress={() => setError(null)}>
          <Text style={styles.errorBannerText}>{error ?? exchangesError}</Text>
        </Pressable>
      )}

      <View style={styles.segmentRow}>
        <Pressable
          style={[styles.segment, tab === 'LIVE' && styles.segmentActive]}
          onPress={() => setTab('LIVE')}
        >
          <Text style={[styles.segmentText, tab === 'LIVE' && styles.segmentTextActive]}>
            Live Sessions ({liveSessions.length})
          </Text>
        </Pressable>
        <Pressable
          style={[styles.segment, tab === 'SERVICE' && styles.segmentActive]}
          onPress={() => setTab('SERVICE')}
        >
          <Text style={[styles.segmentText, tab === 'SERVICE' && styles.segmentTextActive]}>
            Service Tasks ({serviceRequests.length})
          </Text>
        </Pressable>
      </View>

      {tab === 'LIVE' ? (
        <FlatList
          data={liveSessions}
          keyExtractor={(item) => item._id}
          renderItem={renderLiveItem}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={exchangesLoading} onRefresh={refreshExchanges} />}
          ListEmptyComponent={<Text style={styles.empty}>No live sessions yet.</Text>}
        />
      ) : (
        <FlatList
          data={serviceRequests}
          keyExtractor={(item) => item._id}
          renderItem={renderServiceItem}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={exchangesLoading} onRefresh={refreshExchanges} />}
          ListEmptyComponent={<Text style={styles.empty}>No service requests yet.</Text>}
        />
      )}

      <RatingModal
        target={ratingTarget}
        onClose={() => setRatingTarget(null)}
        onSuccess={showToast}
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
  errorBanner: { backgroundColor: '#FEE2E2', paddingHorizontal: spacing.md, paddingVertical: 10 },
  errorBannerText: { color: colors.danger, fontSize: 13, fontWeight: '600' },
  segmentRow: {
    flexDirection: 'row',
    padding: spacing.md,
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  segment: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.background,
    alignItems: 'center',
  },
  segmentActive: { backgroundColor: colors.primary },
  segmentText: { fontSize: 13, fontWeight: '700', color: colors.textMuted },
  segmentTextActive: { color: '#FFFFFF' },
  list: { padding: spacing.md, gap: 12 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  statusTag: { fontSize: 12, fontWeight: '800', color: colors.primary },
  credits: { fontSize: 15, fontWeight: '800', color: colors.text },
  title: { fontSize: 16, fontWeight: '700', color: colors.text },
  meta: { fontSize: 12, color: colors.textMuted },
  body: { fontSize: 13, color: colors.text, lineHeight: 19 },
  note: { fontSize: 12, color: colors.secondary, fontWeight: '600' },
  url: { fontSize: 12, color: colors.primary },
  confirmRow: { flexDirection: 'row', gap: 8, marginTop: 2 },
  chip: {
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
    backgroundColor: colors.background,
    color: colors.textMuted,
  },
  chipDone: { backgroundColor: '#DCFCE7', color: '#166534' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  primaryBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: radius.sm,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  secondaryBtn: {
    backgroundColor: colors.primarySoft,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    alignItems: 'center',
  },
  secondaryBtnText: { color: colors.primary, fontWeight: '700', fontSize: 12 },
  dangerBtn: {
    backgroundColor: '#FEE2E2',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    alignItems: 'center',
  },
  dangerBtnText: { color: colors.danger, fontWeight: '700', fontSize: 12 },
  linkBtn: { alignSelf: 'flex-start', paddingVertical: 4 },
  linkBtnText: { fontSize: 12, fontWeight: '700', color: colors.secondary },
  editBox: { gap: 8, padding: 10, backgroundColor: colors.background, borderRadius: radius.sm },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: 10,
    fontSize: 13,
    backgroundColor: colors.surface,
    color: colors.text,
  },
  rateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: '#FDE68A',
    backgroundColor: '#FFFBEB',
    marginTop: 4,
  },
  rateBtnText: { fontSize: 13, fontWeight: '700', color: colors.warning },
  empty: { textAlign: 'center', color: colors.textMuted, marginTop: 40 },
});