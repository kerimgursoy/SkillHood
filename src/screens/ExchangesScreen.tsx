import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ParamListBase, RouteProp, useFocusEffect, useRoute } from '@react-navigation/native';
import {
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { useApp } from '../context/AppContext';
import { RatingModal, RatingTarget } from '../components/RatingModal';
import { StepTrail } from '../components/StepTrail';
import { LiveSession, ServiceRequest, ServiceStatus } from '../types/models';
import { categoryColor, colors, radius, shadows, spacing, fonts } from '../theme/theme';
import { formatDate, formatDateTimeWithZone } from '../utils/datetime';
import { friendlyDeliverableLabel, isUploadedDeliverableUrl, resolveUploadUrl } from '../utils/fileUpload';
import { MEETING_URL_HELP, meetingProviderName } from '../utils/meetingUrl';

type TabMode = 'LIVE' | 'SERVICE';

export const ExchangesScreen: React.FC = () => {
  const {
    currentUser,
    users,
    listings,
    categories,
    liveSessions,
    serviceRequests,
    ratings,
    confirmLiveSession,
    cancelLiveSession,
    setLiveMeetingUrl,
    updateServiceStatus,
    uploadDeliverableFile,
    signOffServiceRequest,
    raiseServiceDispute,
    withdrawServiceRequest,
    transactions,
    exchangesLoading,
    exchangesError,
    refreshExchanges,
    refreshWallet,
  } = useApp();
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  const [nowMs, setNowMs] = useState(() => Date.now());

  // Reload every time the tab is opened: the other person may have confirmed meanwhile.
  useFocusEffect(
    useCallback(() => {
      setNowMs(Date.now());
      refreshExchanges();
      refreshWallet();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
  );

  // Tick every 15s so "Confirm Completion" appears automatically when a session starts.
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);

  const runAction = async (id: string, action: () => Promise<{ ok: boolean; error?: string }>, okMsg: string) => {
    if (busyId) return;
    setError(null);
    setBusyId(id);
    const res = await action();
    setBusyId(null);
    if (res.ok) showToast(okMsg);
    else setError(res.error ?? 'Something went wrong.');
  };

  const route = useRoute<RouteProp<ParamListBase, 'Exchanges'>>();
  const routeTab = (route.params as { tab?: TabMode } | undefined)?.tab;
  const [tab, setTab] = useState<TabMode>(routeTab === 'SERVICE' ? 'SERVICE' : 'LIVE');
  const [syncedRouteTab, setSyncedRouteTab] = useState<TabMode | undefined>(routeTab);
  // A notification can open this screen on a specific tab (Live or Service).
  if (routeTab && routeTab !== syncedRouteTab) {
    setSyncedRouteTab(routeTab);
    setTab(routeTab);
  }
  const [linkEditId, setLinkEditId] = useState<string | null>(null);
  const [linkInput, setLinkInput] = useState('');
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

  // The skill's category gives each exchange its colour and letter (design D).
  const getCategoryName = (skillId: string) => {
    const listing = listings.find((l) => l._id === skillId);
    return categories.find((c) => c._id === listing?.category_id)?.name;
  };
  const renderTitleRow = (skillId: string, sentTitle?: string) => {
    const name = getCategoryName(skillId);
    return (
      <View style={styles.titleRow}>
        <View style={[styles.catDot, { backgroundColor: categoryColor(name) }]}>
          <Text style={styles.catDotText}>{(name ?? '•').charAt(0).toUpperCase()}</Text>
        </View>
        <Text style={[styles.title, styles.titleFlex]}>{getListingTitle(skillId, sentTitle)}</Text>
      </View>
    );
  };

  const renderLiveItem = ({ item }: { item: LiveSession }) => {
    const isTeacher = item.teacher_id === currentUser?._id;
    const counterpartyId = isTeacher ? item.learner_id : item.teacher_id;
    const rated = hasRatedExchange(item._id);
    const iConfirmed = isTeacher ? item.is_confirmed_by_teacher : item.is_confirmed_by_learner;
    const busy = busyId === item._id;
    // Same rules as the server: confirm only after the start time, cancel only before it.
    const started = Date.parse(item.scheduled_start) <= nowMs;

    return (
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.statusTag}>{item.status}</Text>
          <Text style={styles.credits}>{item.agreed_credits.toFixed(2)} CR</Text>
        </View>

        {renderTitleRow(item.skill_id, item.skill_title)}
        <Text style={styles.meta}>
          Teacher: @{getUserName(item.teacher_id)} • Learner: @{getUserName(item.learner_id)}
        </Text>

        <StepTrail
          color={categoryColor(getCategoryName(item.skill_id))}
          steps={[
            { label: 'Booked', detail: `${item.agreed_credits.toFixed(2)} CR held` },
            {
              label: 'Meet',
              detail: `${formatDateTimeWithZone(item.scheduled_start)} · ${item.duration_minutes} min`,
            },
            { label: 'Done', detail: 'both confirm, teacher is paid' },
          ]}
          done={item.status === 'COMPLETED' ? 3 : started ? 2 : 1}
          stoppedLabel={item.status === 'CANCELLED' ? 'Cancelled · credits refunded' : undefined}
        />

        {item.status === 'SCHEDULED' && (
          <View style={styles.meetingBox}>
            {item.meeting_url ? (
              <>
                <View style={styles.meetingHeader}>
                  <Ionicons name="videocam-outline" size={18} color={colors.secondary} />
                  <Text style={styles.meetingTitle}>{meetingProviderName(item.meeting_url)}</Text>
                </View>
                <Pressable style={styles.joinBtn} onPress={() => openLink(item.meeting_url)}>
                  <Ionicons name="videocam" size={16} color={colors.ink} />
                  <Text style={styles.joinBtnText}>Join Meeting</Text>
                </Pressable>
                <Text style={styles.meetingUrl} numberOfLines={1}>
                  {item.meeting_url}
                </Text>
              </>
            ) : (
              <View style={styles.meetingHeader}>
                <Ionicons name="videocam-off-outline" size={18} color={colors.textMuted} />
                <Text style={[styles.meta, styles.flexText]}>
                  {isTeacher
                    ? 'Add a Google Meet or Zoom link so your learner can join.'
                    : `Waiting for @${getUserName(item.teacher_id)} to add the meeting link.`}
                </Text>
              </View>
            )}

            {isTeacher &&
              (linkEditId === item._id ? (
                <View style={styles.editBox}>
                  <TextInput
                    style={styles.input}
                    placeholder="https://meet.google.com/abc-defg-hij"
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    value={linkInput}
                    onChangeText={setLinkInput}
                  />
                  <Text style={styles.meta}>{MEETING_URL_HELP}</Text>
                  <View style={styles.actions}>
                    <Pressable style={styles.secondaryBtn} onPress={() => setLinkEditId(null)}>
                      <Text style={styles.secondaryBtnText}>Cancel</Text>
                    </Pressable>
                    <Pressable
                      style={styles.primaryBtn}
                      disabled={busy}
                      onPress={() =>
                        runAction(
                          item._id,
                          async () => {
                            const res = await setLiveMeetingUrl(item._id, linkInput);
                            if (res.ok) {
                              setLinkEditId(null);
                              setLinkInput('');
                            }
                            return res;
                          },
                          'Meeting link saved. Your learner has been notified.'
                        )
                      }
                    >
                      <Text style={styles.primaryBtnText}>{busy ? 'Saving...' : 'Save Link'}</Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <Pressable
                  style={styles.linkBtn}
                  onPress={() => {
                    setLinkInput(item.meeting_url);
                    setLinkEditId(item._id);
                  }}
                >
                  <Text style={styles.linkBtnText}>{item.meeting_url ? 'Change link' : 'Add meeting link'}</Text>
                </Pressable>
              ))}
          </View>
        )}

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
            <Ionicons name="star-outline" size={16} color={colors.ink} />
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

    const pickAndUploadFile = async () => {
      if (busyId) return;
      const picked = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (picked.canceled || !picked.assets[0]) return;
      const asset = picked.assets[0];
      await runAction(
        item._id,
        () =>
          uploadDeliverableFile(
            item._id,
            asset.uri,
            asset.name,
            asset.mimeType ?? 'application/octet-stream'
          ),
        `Uploaded "${asset.name}".`
      );
    };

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

        {renderTitleRow(item.skill_id, item.skill_title)}
        <Text style={styles.meta}>
          Requester: @{getUserName(item.requester_id)} • Provider: @{getUserName(item.provider_id)}
          {item.deadline ? ` • Due ${formatDate(item.deadline)}` : ''}
        </Text>

        <StepTrail
          color={categoryColor(getCategoryName(item.skill_id))}
          steps={[
            { label: 'Requested', detail: `${item.agreed_credits.toFixed(2)} CR held` },
            { label: 'Accepted' },
            { label: 'In progress' },
            { label: 'Delivered' },
            { label: 'Paid' },
          ]}
          done={
            settled
              ? 5
              : ({ REQUESTED: 1, ACCEPTED: 2, IN_PROGRESS: 3, COMPLETED: 4 } as Record<string, number>)[
                  item.status
                ] ?? 1
          }
          stoppedLabel={
            cancelled ? 'Cancelled · credits refunded' : disputed ? 'Problem reported · on hold' : undefined
          }
        />
        <Text style={styles.body}>{item.description}</Text>
        <Text style={styles.meta}>{statusHint}</Text>

        {item.deliverable_notes && <Text style={styles.note}>Notes: {item.deliverable_notes}</Text>}
        {item.deliverable_urls.map((url) => {
          const isFile = isUploadedDeliverableUrl(url);
          const resolved = resolveUploadUrl(url) ?? url;
          return (
            <Pressable key={url} style={styles.deliverableChip} onPress={() => openLink(resolved)}>
              <Ionicons
                name={isFile ? 'document-attach-outline' : 'link-outline'}
                size={15}
                color={colors.primary}
              />
              <Text style={styles.url} numberOfLines={1}>
                {friendlyDeliverableLabel(url)}
              </Text>
              <Ionicons name="open-outline" size={14} color={colors.textMuted} />
            </Pressable>
          );
        })}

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
            <Pressable style={styles.uploadFileBtn} disabled={busy} onPress={pickAndUploadFile}>
              <Ionicons name="cloud-upload-outline" size={17} color={colors.secondary} />
              <Text style={styles.uploadFileText}>
                {busy ? 'Uploading...' : 'Upload Deliverable File (PDF, image, doc, zip)'}
              </Text>
            </Pressable>
            <TextInput
              style={styles.input}
              placeholder="Or paste deliverable link (https://...)"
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
              <Text style={styles.secondaryBtnText}>Save Link / Note</Text>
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
            <Ionicons name="star-outline" size={16} color={colors.ink} />
            <Text style={styles.rateBtnText}>Leave Aging Reputation Rating</Text>
          </Pressable>
        )}
      </View>
    );
  };

  const liveSections = useMemo(() => {
    const parseTime = (iso?: string) => {
      const ms = iso ? Date.parse(iso) : Number.NaN;
      return Number.isNaN(ms) ? Number.POSITIVE_INFINITY : ms;
    };
    const active = liveSessions
      .filter((l) => l.status === 'SCHEDULED')
      .sort((a, b) => parseTime(a.scheduled_start) - parseTime(b.scheduled_start));
    const closed = liveSessions
      .filter((l) => l.status !== 'SCHEDULED')
      .sort((a, b) => parseTime(b.scheduled_start) - parseTime(a.scheduled_start));
    return toSections(active, closed);
  }, [liveSessions]);

  const serviceSections = useMemo(() => {
    const settledIds = new Set(
      transactions.filter((t) => t.status === 'COMPLETED').map((t) => t.reference_exchange_id)
    );
    const parseDeadlineAsc = (iso?: string) => {
      const ms = iso ? Date.parse(iso) : Number.NaN;
      return Number.isNaN(ms) ? Number.POSITIVE_INFINITY : ms;
    };
    const parseDeadlineDesc = (iso?: string) => {
      const ms = iso ? Date.parse(iso) : Number.NaN;
      return Number.isNaN(ms) ? Number.NEGATIVE_INFINITY : ms;
    };
    const active = serviceRequests
      .filter((r) => !settledIds.has(r._id) && r.status !== 'DISPUTED' && r.status !== 'CANCELLED')
      .sort((a, b) => parseDeadlineAsc(a.deadline) - parseDeadlineAsc(b.deadline));
    const closed = serviceRequests
      .filter((r) => settledIds.has(r._id) || r.status === 'DISPUTED' || r.status === 'CANCELLED')
      .sort((a, b) => parseDeadlineDesc(b.deadline) - parseDeadlineDesc(a.deadline));
    return toSections(active, closed);
  }, [serviceRequests, transactions]);

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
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

      <View style={styles.segmentWrap}>
        <View style={styles.segmentRow}>
          <Pressable
            style={[styles.segment, tab === 'LIVE' && styles.segmentActive]}
            onPress={() => setTab('LIVE')}
          >
            <Text style={[styles.segmentText, tab === 'LIVE' && styles.segmentTextActive]}>
              Live sessions · {liveSessions.length}
            </Text>
          </Pressable>
          <Pressable
            style={[styles.segment, tab === 'SERVICE' && styles.segmentActive]}
            onPress={() => setTab('SERVICE')}
          >
            <Text style={[styles.segmentText, tab === 'SERVICE' && styles.segmentTextActive]}>
              Service tasks · {serviceRequests.length}
            </Text>
          </Pressable>
        </View>
      </View>

      {tab === 'LIVE' ? (
        <SectionList
          sections={liveSections}
          keyExtractor={(item) => item._id}
          renderItem={renderLiveItem}
          renderSectionHeader={renderSectionHeader}
          stickySectionHeadersEnabled={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={exchangesLoading} onRefresh={refreshExchanges} />}
          ListEmptyComponent={<Text style={styles.empty}>No live sessions yet.</Text>}
        />
      ) : (
        <SectionList
          sections={serviceSections}
          keyExtractor={(item) => item._id}
          renderItem={renderServiceItem}
          renderSectionHeader={renderSectionHeader}
          stickySectionHeadersEnabled={false}
          keyboardShouldPersistTaps="handled"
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
    </KeyboardAvoidingView>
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
  errorBanner: { backgroundColor: colors.dangerSoft, paddingHorizontal: spacing.md, paddingVertical: 10 },
  errorBannerText: { fontFamily: fonts.bodySemi, color: colors.danger, fontSize: 13 },
  segmentWrap: {
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    backgroundColor: colors.background,
    borderBottomWidth: 2,
    borderBottomColor: colors.border,
  },
  segmentRow: {
    flexDirection: 'row',
    overflow: 'hidden',
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.border,
    maxWidth: 900,
    width: '100%',
    alignSelf: 'center',
  },
  segment: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
  },
  segmentActive: { backgroundColor: colors.ink },
  segmentText: { fontFamily: fonts.monoBold, fontSize: 12, color: colors.text, textTransform: 'uppercase' },
  segmentTextActive: { color: colors.onInk },
  list: { padding: spacing.md, gap: 16, maxWidth: 900, width: '100%', alignSelf: 'center' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 2,
    padding: spacing.md,
    borderWidth: 2,
    borderColor: colors.border,
    gap: 8,
    ...shadows.card,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  // printed "stamp"
  statusTag: { fontFamily: fonts.monoBold,
    fontSize: 11,
    color: colors.warning,
    borderWidth: 2,
    borderColor: colors.warning,
    paddingHorizontal: 6,
    paddingVertical: 2,
    textTransform: 'uppercase',
    transform: [{ rotate: '-3deg' }],
  },
  credits: { fontFamily: fonts.monoBold, fontSize: 15, color: colors.text },
  title: { fontFamily: fonts.bodyHeavy, fontSize: 18, color: colors.text },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  titleFlex: { flex: 1 },
  catDot: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catDotText: { fontFamily: fonts.bodyHeavy, fontSize: 14, color: '#FFFFFF' },
  meta: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted },
  body: { fontFamily: fonts.body, fontSize: 13, color: colors.text, lineHeight: 19 },
  note: { fontFamily: fonts.bodySemi, fontSize: 12, color: colors.secondary },
  deliverableChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.sm,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  url: { fontFamily: fonts.bodySemi, flex: 1, fontSize: 12, color: colors.primary },
  uploadFileBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  uploadFileText: { fontFamily: fonts.bodyBold, fontSize: 12, color: colors.primary },
  sectionHeader: { fontFamily: fonts.monoBold,
    fontSize: 12,
    color: colors.textMuted,
    textTransform: 'uppercase',
    marginTop: spacing.sm,
  },
  meetingBox: {
    gap: 8,
    padding: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.background,
    borderWidth: 2,
    borderColor: colors.border,
  },
  meetingHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  flexText: { flex: 1 },
  meetingTitle: { fontFamily: fonts.bodyBold, fontSize: 13, color: colors.text },
  meetingUrl: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted },
  joinBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.live,
    borderWidth: 2,
    borderColor: colors.border,
    paddingVertical: 11,
    borderRadius: radius.sm,
  },
  joinBtnText: { fontFamily: fonts.bodyHeavy, color: colors.ink, fontSize: 14, textTransform: 'uppercase' },
  confirmRow: { flexDirection: 'row', gap: 8, marginTop: 2 },
  chip: {
    fontFamily: fonts.monoBold,
    fontSize: 11,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 0,
    backgroundColor: colors.surface,
    color: colors.text,
    textTransform: 'uppercase',
    borderWidth: 1.5,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  chipDone: {
    backgroundColor: colors.live,
    color: colors.ink,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  primaryBtn: {
    backgroundColor: colors.ink,
    borderWidth: 2,
    borderColor: colors.border,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: radius.sm,
    alignItems: 'center',
  },
  primaryBtnText: {
    fontFamily: fonts.bodyHeavy,
    color: colors.onInk,
    fontSize: 13,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  secondaryBtn: {
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.border,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    alignItems: 'center',
  },
  secondaryBtnText: { fontFamily: fonts.monoBold, color: colors.text, fontSize: 12 },
  dangerBtn: {
    borderWidth: 2,
    borderColor: colors.danger,
    backgroundColor: colors.dangerSoft,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    alignItems: 'center',
  },
  dangerBtnText: {
    fontFamily: fonts.bodyHeavy,
    color: colors.danger,
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  linkBtn: { alignSelf: 'flex-start', paddingVertical: 4 },
  linkBtnText: { fontFamily: fonts.bodyBold, fontSize: 12, color: colors.secondary },
  editBox: { gap: 8, padding: 10, backgroundColor: colors.background, borderRadius: radius.sm },
  input: { fontFamily: fonts.body,
    borderWidth: 2,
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
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.pink,
    marginTop: 4,
  },
  rateBtnText: { fontFamily: fonts.monoBold, fontSize: 13, color: colors.ink },
  empty: { textAlign: 'center', color: colors.textMuted, marginTop: 40 },
});
