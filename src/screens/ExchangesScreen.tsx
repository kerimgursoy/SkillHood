import React, { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  Linking,
  Pressable,
  RefreshControl,
  SectionList,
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
    raiseServiceDispute,
    withdrawServiceRequest,
    transactions,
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
  const [disputeOpenId, setDisputeOpenId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState('');
  const [confirmWithdrawId, setConfirmWithdrawId] = useState<string | null>(null);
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

  const openLink = async (url: string) => {
    // Only open web links; the server already validates that deliverables are http(s) URLs.
    if (!/^https?:\/\//i.test(url)) return;
    try {
      await Linking.openURL(url);
    } catch {
      setError('Could not open this link.');
    }
  };

  // A service is "settled" when its escrow transaction was paid out. Status COMPLETED alone is not
  // enough: the provider can mark a task delivered before the requester approves it.
  const isSettled = (exchangeId: string) =>
    transactions.some((t) => t.reference_exchange_id === exchangeId && t.status === 'COMPLETED');

  const NEXT_STEP: Partial<Record<ServiceStatus, { to: ServiceStatus; label: string }>> = {
    REQUESTED: { to: 'ACCEPTED', label: 'Accept Task' },
    ACCEPTED: { to: 'IN_PROGRESS', label: 'Start Work' },
    IN_PROGRESS: { to: 'COMPLETED', label: 'Mark Delivered' },
  };

  // Two groups so finished exchanges stay easy to find instead of mixing with open ones.
  function toSections<T>(active: T[], closed: T[]) {
    return [
      ...(active.length ? [{ title: `Active (${active.length})`, data: active }] : []),
      ...(closed.length ? [{ title: `Completed & closed (${closed.length})`, data: closed }] : []),
    ];
  }
  const renderSectionHeader = ({ section }: { section: { title: string } }) => (
    <Text style={styles.sectionHeader}>{section.title}</Text>
  );

  const renderServiceItem = ({ item }: { item: ServiceRequest }) => {
    const isProvider = item.provider_id === currentUser?._id;
    const counterpartyId = isProvider ? item.requester_id : item.provider_id;
    const rated = hasRatedExchange(item._id);
    const settled = isSettled(item._id);
    const disputed = item.status === 'DISPUTED';
    const cancelled = item.status === 'CANCELLED';
    const isEditing = activeEditId === item._id;
    const busy = busyId === item._id;
    const next = NEXT_STEP[item.status];

    const saveDeliverable = (status?: ServiceStatus) =>
      runAction(
        item._id,
        async () => {
          const res = await updateServiceStatus(item._id, status, deliverableUrl, deliverableNotes);
          if (res.ok) {
            setDeliverableUrl('');
            setDeliverableNotes('');
            setActiveEditId(null);
          }
          return res;
        },
        status ? `Task moved to ${status}.` : 'Deliverable saved.'
      );

    // Plain-language status for each side
    const statusHint = cancelled
      ? 'Cancelled before it was accepted. Escrowed credits were refunded to the requester.'
      : disputed
      ? 'Disputed: credits are frozen until the dispute is resolved.'
      : settled
        ? 'Approved and paid.'
        : isProvider
          ? {
              REQUESTED: 'New request: accept it to begin.',
              ACCEPTED: 'Accepted: start work when you are ready.',
              IN_PROGRESS: 'In progress: attach your deliverable and mark it delivered.',
              COMPLETED: `Delivered: waiting for @${getUserName(counterpartyId)} to approve and release payment.`,
              DISPUTED: '',
              CANCELLED: '',
            }[item.status]
          : {
              REQUESTED: `Waiting for @${getUserName(counterpartyId)} to accept.`,
              ACCEPTED: 'Accepted by the provider.',
              IN_PROGRESS: 'Work in progress. You can approve as soon as you are satisfied.',
              COMPLETED: 'Delivered: review it, then approve to release payment.',
              DISPUTED: '',
              CANCELLED: '',
            }[item.status];

    return (
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.statusTag}>{settled ? 'PAID' : item.status}</Text>
          <Text style={styles.credits}>{item.agreed_credits.toFixed(2)} CR</Text>
        </View>

        <Text style={styles.title}>{getListingTitle(item.skill_id, item.skill_title)}</Text>
        <Text style={styles.meta}>
          Requester: @{getUserName(item.requester_id)} • Provider: @{getUserName(item.provider_id)}
          {item.deadline ? ` • Due ${item.deadline.slice(0, 10)}` : ''}
        </Text>
        <Text style={styles.body}>{item.description}</Text>
        <Text style={styles.meta}>{statusHint}</Text>

        {item.deliverable_notes && <Text style={styles.note}>Notes: {item.deliverable_notes}</Text>}
        {item.deliverable_urls.map((url) => (
          // Pressable + Linking: plain <Text> only displays the address, it can't be opened.
          <Pressable key={url} onPress={() => openLink(url)}>
            <Text style={styles.url}>Deliverable: {url}</Text>
          </Pressable>
        ))}

        {/* ---- Provider controls ---- */}
        {isProvider && !disputed && !settled && (
          <View style={styles.actions}>
            {next && (
              <Pressable style={styles.primaryBtn} disabled={busy} onPress={() => saveDeliverable(next.to)}>
                <Text style={styles.primaryBtnText}>{busy ? 'Saving...' : next.label}</Text>
              </Pressable>
            )}
            {(item.status === 'IN_PROGRESS' || item.status === 'COMPLETED') && (
              <Pressable style={styles.linkBtn} onPress={() => setActiveEditId(isEditing ? null : item._id)}>
                <Text style={styles.linkBtnText}>{isEditing ? 'Hide Deliverable Form' : 'Attach Deliverable'}</Text>
              </Pressable>
            )}
          </View>
        )}
        {isProvider && isEditing && !disputed && !settled && (
          <View style={styles.editBox}>
            <TextInput
              style={styles.input}
              placeholder="Deliverable link (https://...)"
              autoCapitalize="none"
              value={deliverableUrl}
              onChangeText={setDeliverableUrl}
            />
            <TextInput
              style={styles.input}
              placeholder="Progress or handoff note"
              value={deliverableNotes}
              onChangeText={setDeliverableNotes}
            />
            <Pressable style={styles.secondaryBtn} disabled={busy} onPress={() => saveDeliverable()}>
              <Text style={styles.secondaryBtnText}>Save Deliverable</Text>
            </Pressable>
          </View>
        )}

        {/* ---- Withdraw (requester) / Decline (provider): only before acceptance ---- */}
        {item.status === 'REQUESTED' && (
          <Pressable
            style={styles.dangerBtn}
            disabled={busy}
            onPress={() => {
              // Two taps, because it cannot be undone.
              if (confirmWithdrawId !== item._id) {
                setConfirmWithdrawId(item._id);
                return;
              }
              setConfirmWithdrawId(null);
              runAction(
                item._id,
                () => withdrawServiceRequest(item._id),
                isProvider ? 'Request declined. The requester was refunded.' : 'Request withdrawn. Credits refunded.'
              );
            }}
          >
            <Text style={styles.dangerBtnText}>
              {confirmWithdrawId === item._id
                ? 'Tap again to confirm'
                : isProvider
                  ? 'Decline Request'
                  : 'Withdraw Request'}
            </Text>
          </Pressable>
        )}

        {/* ---- Requester controls ---- */}
        {!isProvider && !disputed && !settled && (item.status === 'IN_PROGRESS' || item.status === 'COMPLETED') && (
          <Pressable
            style={styles.primaryBtn}
            disabled={busy}
            onPress={() =>
              runAction(item._id, () => signOffServiceRequest(item._id), 'Approved. Credits paid to the provider.')
            }
          >
            <Text style={styles.primaryBtnText}>{busy ? 'Releasing...' : 'Approve & Release Escrow'}</Text>
          </Pressable>
        )}

        {/* ---- Dispute (either side, while money is still in escrow) ---- */}
        {!disputed && !settled && !cancelled && (
          disputeOpenId === item._id ? (
            <View style={styles.editBox}>
              <TextInput
                style={styles.input}
                placeholder="What went wrong? (at least 5 characters)"
                value={disputeReason}
                onChangeText={setDisputeReason}
              />
              <View style={styles.actions}>
                <Pressable style={styles.secondaryBtn} onPress={() => setDisputeOpenId(null)}>
                  <Text style={styles.secondaryBtnText}>Back</Text>
                </Pressable>
                <Pressable
                  style={styles.dangerBtn}
                  disabled={busy}
                  onPress={() =>
                    runAction(
                      item._id,
                      async () => {
                        const res = await raiseServiceDispute(item._id, disputeReason);
                        if (res.ok) {
                          setDisputeReason('');
                          setDisputeOpenId(null);
                        }
                        return res;
                      },
                      'Dispute opened. Credits are frozen.'
                    )
                  }
                >
                  <Text style={styles.dangerBtnText}>Open Dispute</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <Pressable style={styles.linkBtn} onPress={() => setDisputeOpenId(item._id)}>
              <Text style={[styles.linkBtnText, { color: colors.danger }]}>Report a problem</Text>
            </Pressable>
          )
        )}

        {settled && !rated && (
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
        <SectionList
          sections={toSections(
            liveSessions.filter((l) => l.status === 'SCHEDULED'),
            liveSessions.filter((l) => l.status !== 'SCHEDULED')
          )}
          keyExtractor={(item) => item._id}
          renderItem={renderLiveItem}
          renderSectionHeader={renderSectionHeader}
          stickySectionHeadersEnabled={false}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={exchangesLoading} onRefresh={refreshExchanges} />}
          ListEmptyComponent={<Text style={styles.empty}>No live sessions yet.</Text>}
        />
      ) : (
        <SectionList
          sections={toSections(
            serviceRequests.filter(
              (r) => !isSettled(r._id) && r.status !== 'DISPUTED' && r.status !== 'CANCELLED'
            ),
            serviceRequests.filter(
              (r) => isSettled(r._id) || r.status === 'DISPUTED' || r.status === 'CANCELLED'
            )
          )}
          keyExtractor={(item) => item._id}
          renderItem={renderServiceItem}
          renderSectionHeader={renderSectionHeader}
          stickySectionHeadersEnabled={false}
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
  url: { fontSize: 12, color: colors.primary, textDecorationLine: 'underline' },
  sectionHeader: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textMuted,
    textTransform: 'uppercase',
    marginTop: spacing.sm,
  },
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