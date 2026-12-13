import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import {
  User as FirebaseUser,
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { auth } from '../config/firebase';
import { ApiError, apiRequest } from '../api/client';
import {
  calculateCreditValuation,
} from '../engine/creditReputation';
import {
  AppNotification,
  AvailabilitySlot,
  ExchangeType,
  LiveSession,
  ProviderReviewsData,
  PublicReview,
  Rating,
  ServiceRequest,
  ServiceStatus,
  SkillCategory,
  SkillListing,
  SkillTier,
  Transaction,
  User,
  ValuationBreakdown,
} from '../types/models';
import { MEETING_URL_HELP, normalizeMeetingUrl } from '../utils/meetingUrl';
import { uriToBase64 } from '../utils/fileUpload';
import { registerForPushTokenAsync, subscribeToPushEvents } from '../utils/pushNotifications';

export interface ActionResult {
  ok: boolean;
  error?: string;
}

export interface CreateListingInput {
  title: string;
  description: string;
  category_id: string;
  exchange_type: ExchangeType;
  tier_level: SkillTier;
}

// Shape of the user object the backend sends back (MongoDB document)
interface ApiUser {
  _id: string;
  firebase_uid: string;
  username: string;
  email: string;
  bio?: string | null;
  avatar_url?: string | null;
  wallet?: { available_balance?: number; escrow_balance?: number; lifetime_earned?: number };
  reputation_score?: number;
  reputation_factor?: number;
  notification_preferences?: { push_enabled?: boolean; email_enabled?: boolean };
  is_active?: boolean;
  created_at?: string;
}

const mapApiUser = (u: ApiUser): User => ({
  _id: String(u._id),
  firebase_uid: u.firebase_uid,
  username: u.username,
  email: u.email,
  bio: u.bio || undefined,
  avatar_url: u.avatar_url || undefined,
  wallet: {
    available_balance: u.wallet?.available_balance ?? 0,
    escrow_balance: u.wallet?.escrow_balance ?? 0,
    lifetime_earned: u.wallet?.lifetime_earned ?? 0,
  },
  reputation_score: u.reputation_score ?? 4.0,
  reputation_factor: u.reputation_factor ?? 1.0,
  notification_preferences: u.notification_preferences
    ? {
        push_enabled: u.notification_preferences.push_enabled ?? true,
        email_enabled: u.notification_preferences.email_enabled ?? true,
      }
    : undefined,
  is_active: u.is_active ?? true,
  created_at: u.created_at ?? new Date().toISOString(),
});

// Backend shapes for marketplace data. populate() turns user_id / category_id into objects.
interface ApiCategory {
  _id: string;
  name: string;
  base_skill_value: number;
  description?: string;
}

interface ApiListing {
  _id: string;
  user_id: ApiUser | string | null;
  category_id: ApiCategory | string | null;
  title: string;
  description: string;
  exchange_type: ExchangeType;
  tier_level: SkillTier;
  is_active: boolean;
  created_at?: string;
  valuation: ValuationBreakdown | null;
}

// populate() gives an object; if the referenced document was deleted it gives null.
const refId = (ref: { _id: string } | string | null | undefined): string =>
  ref == null ? '' : typeof ref === 'string' ? ref : String(ref._id);

const mapApiCategory = (c: ApiCategory): SkillCategory => ({
  _id: String(c._id),
  name: c.name,
  base_skill_value: c.base_skill_value,
  // The backend computes demand per request (inside each listing's valuation),
  // so a category on its own has no fixed demand factor. 1.0 = neutral.
  demand_factor: 1.0,
  description: c.description ?? '',
});

const mapApiListing = (l: ApiListing): SkillListing => ({
  _id: String(l._id),
  user_id: refId(l.user_id),
  category_id: refId(l.category_id),
  title: l.title,
  description: l.description,
  exchange_type: l.exchange_type,
  tier_level: l.tier_level,
  is_active: l.is_active,
  created_at: l.created_at ?? new Date().toISOString(),
});

interface ApiTransaction {
  _id: string;
  sender_id: { _id: string; username?: string } | string | null;
  receiver_id: { _id: string; username?: string } | string | null;
  exchange_type: ExchangeType;
  reference_exchange_id: string;
  amount: number;
  factor_breakdown: ValuationBreakdown;
  idempotency_key: string;
  status: Transaction['status'];
  created_at: string;
}

const mapApiTransaction = (t: ApiTransaction): Transaction => ({
  _id: String(t._id),
  sender_id: refId(t.sender_id),
  receiver_id: refId(t.receiver_id),
  exchange_type: t.exchange_type,
  reference_exchange_id: String(t.reference_exchange_id),
  amount: t.amount,
  factor_breakdown: t.factor_breakdown,
  idempotency_key: t.idempotency_key,
  status: t.status,
  created_at: t.created_at,
});

interface ApiSlot {
  _id: string;
  user_id: string;
  start_time: string;
  end_time: string;
  is_booked: boolean;
}

const mapApiSlot = (s: ApiSlot): AvailabilitySlot => ({
  _id: String(s._id),
  user_id: String(s.user_id),
  start_time: new Date(s.start_time).toISOString(),
  end_time: new Date(s.end_time).toISOString(),
  is_booked: s.is_booked,
});

/** Slot length in minutes, within the backend's 15..480 limit for one session. */
export const slotDurationMinutes = (slot: AvailabilitySlot): number =>
  Math.min(
    480,
    Math.max(15, Math.round((Date.parse(slot.end_time) - Date.parse(slot.start_time)) / 60000))
  );

type ApiPerson =
  | { _id: string; username?: string; avatar_url?: string; reputation_score?: number }
  | string
  | null;

interface ApiLiveSession {
  _id: string;
  skill_id: { _id: string; title?: string } | string | null;
  teacher_id: ApiPerson;
  learner_id: ApiPerson;
  scheduled_start: string;
  duration_minutes: number;
  agreed_credits: number;
  is_confirmed_by_teacher: boolean;
  is_confirmed_by_learner: boolean;
  status: LiveSession['status'];
  meeting_url?: string;
}

interface ApiServiceRequest {
  _id: string;
  skill_id: { _id: string; title?: string } | string | null;
  requester_id: ApiPerson;
  provider_id: ApiPerson;
  description: string;
  deadline?: string | null;
  agreed_credits: number;
  status: ServiceRequest['status'];
  deliverable_notes?: string;
  deliverable_urls?: string[];
}

const skillTitle = (ref: ApiLiveSession['skill_id']): string | undefined =>
  ref && typeof ref === 'object' ? ref.title : undefined;

const mapApiLiveSession = (l: ApiLiveSession): LiveSession => ({
  _id: String(l._id),
  skill_id: refId(l.skill_id),
  teacher_id: refId(l.teacher_id),
  learner_id: refId(l.learner_id),
  scheduled_start: new Date(l.scheduled_start).toISOString(),
  duration_minutes: l.duration_minutes,
  agreed_credits: l.agreed_credits,
  is_confirmed_by_teacher: l.is_confirmed_by_teacher,
  is_confirmed_by_learner: l.is_confirmed_by_learner,
  status: l.status,
  // Old sessions got a made-up link that never worked; show a link only if it is a real Meet/Zoom one.
  meeting_url: l.meeting_url ? (normalizeMeetingUrl(l.meeting_url) ?? '') : '',
  skill_title: skillTitle(l.skill_id),
});

const mapApiServiceRequest = (r: ApiServiceRequest): ServiceRequest => ({
  _id: String(r._id),
  skill_id: refId(r.skill_id),
  requester_id: refId(r.requester_id),
  provider_id: refId(r.provider_id),
  description: r.description,
  deadline: r.deadline ? new Date(r.deadline).toISOString() : '',
  agreed_credits: r.agreed_credits,
  status: r.status,
  deliverable_notes: r.deliverable_notes || undefined,
  deliverable_urls: r.deliverable_urls ?? [],
  skill_title: skillTitle(r.skill_id),
});

/** Collect usernames and avatars that arrive inside populated references. */
const collectPeople = (refs: ApiPerson[], into: Map<string, User>) => {
  for (const ref of refs) {
    if (ref && typeof ref === 'object' && ref.username) {
      into.set(
        String(ref._id),
        mapApiUser({
          _id: ref._id,
          username: ref.username,
          avatar_url: ref.avatar_url,
          firebase_uid: '',
          email: '',
          reputation_score: ref.reputation_score,
        })
      );
    }
  }
};

interface ApiGivenRating {
  _id: string;
  exchange_id: string;
  exchange_type: ExchangeType;
  ratee_id: string;
  score: number;
  feedback?: string;
  created_at: string;
}

interface ApiNotification {
  _id: string;
  title: string;
  message: string;
  type: string;
  is_read: boolean;
  action_url?: string;
  created_at: string;
}

const mapApiNotification = (n: ApiNotification): AppNotification => ({
  _id: String(n._id),
  title: n.title,
  message: n.message,
  type: n.type,
  is_read: n.is_read,
  action_url: n.action_url ?? '',
  created_at: new Date(n.created_at).toISOString(),
});

const LIVE_SYNC_POLL_MS = 4_000;

const WRONG_PASSWORD_CODES = ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found'];

// Turn Firebase error codes into messages a user understands
const authErrorMessage = (err: unknown): string => {
  const code = (err as { code?: string })?.code ?? '';
  if (WRONG_PASSWORD_CODES.includes(code)) return 'Wrong email or password.';
  switch (code) {
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/email-already-in-use':
      return 'This email is already registered. Try signing in.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a few minutes and try again.';
    case 'auth/network-request-failed':
      return 'Cannot reach Firebase. Check your internet connection.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed.';
  }
};

interface AppContextValue {
  currentUser: User | null;
  /** true while the app checks if Firebase remembered a login from last time */
  authLoading: boolean;
  /** true while listings/categories are being loaded from the backend */
  marketplaceLoading: boolean;
  marketplaceError: string | null;
  refreshMarketplace: () => Promise<void>;
  walletLoading: boolean;
  walletError: string | null;
  /** Reload balance + ledger from the backend */
  refreshWallet: () => Promise<void>;
  users: User[];
  categories: SkillCategory[];
  listings: SkillListing[];
  liveSessions: LiveSession[];
  serviceRequests: ServiceRequest[];
  slots: AvailabilitySlot[];
  transactions: Transaction[];
  ratings: Rating[];
  login: (email: string, password: string) => Promise<ActionResult>;
  register: (username: string, email: string, password: string) => Promise<ActionResult>;
  logout: () => Promise<void>;
  getListingValuation: (listing: SkillListing) => ValuationBreakdown;
  createListing: (input: CreateListingInput) => Promise<ActionResult>;
  toggleListingActive: (listingId: string) => Promise<ActionResult>;
  bookLiveSession: (listingId: string, slotId: string, idempotencyKey: string) => Promise<ActionResult>;
  fetchProviderSlots: (providerId: string) => Promise<ActionResult>;
  getPriceEstimate: (listingId: string, durationMinutes: number) => Promise<ValuationBreakdown | null>;
  confirmLiveSession: (sessionId: string) => Promise<ActionResult>;
  cancelLiveSession: (sessionId: string) => Promise<ActionResult>;
  /** Teacher only: save the Google Meet / Zoom link both people will see on the session card */
  setLiveMeetingUrl: (sessionId: string, url: string) => Promise<ActionResult>;
  exchangesLoading: boolean;
  exchangesError: string | null;
  /** Reload my live sessions + service requests (all statuses) from the backend */
  refreshExchanges: () => Promise<void>;
  createServiceRequest: (
    listingId: string,
    description: string,
    deadlineIso: string,
    idempotencyKey: string
  ) => Promise<ActionResult>;
  /** Provider only: move the task one step forward and/or attach a deliverable link + notes */
  updateServiceStatus: (
    requestId: string,
    status?: ServiceStatus,
    deliverableUrl?: string,
    deliverableNotes?: string
  ) => Promise<ActionResult>;
  /** Provider only: upload a deliverable file (PDF, image, zip, doc, etc.) and attach it */
  uploadDeliverableFile: (
    requestId: string,
    uri: string,
    filename: string,
    mimeType: string
  ) => Promise<ActionResult>;
  /** Requester only: approve the work -> server pays the provider from escrow */
  signOffServiceRequest: (requestId: string) => Promise<ActionResult>;
  /** Requester withdraws / provider declines a request that is not accepted yet (refunds escrow) */
  withdrawServiceRequest: (requestId: string) => Promise<ActionResult>;
  /** Either party: freeze the escrow with a reason */
  raiseServiceDispute: (requestId: string, reason: string) => Promise<ActionResult>;

  submitRating: (
    rateeId: string,
    exchangeType: ExchangeType,
    exchangeId: string,
    score: number,
    feedback: string
  ) => Promise<ActionResult>;
  fetchProviderReviews: (
    userId: string
  ) => Promise<{ ok: true; data: ProviderReviewsData } | { ok: false; error: string }>;
  /** Reload my own profile (e.g. reputation after someone rated me) */
  refreshMe: () => Promise<void>;
  addAvailabilitySlot: (startIso: string, endIso: string) => Promise<ActionResult>;
  deleteAvailabilitySlot: (slotId: string) => Promise<ActionResult>;
  scheduleLoading: boolean;
  scheduleError: string | null;
  /** Reload my own upcoming slots (booked + open) from the backend */
  refreshSchedule: () => Promise<void>;
  updateProfile: (username: string, bio: string) => Promise<ActionResult>;
  updateNotificationPreferences: (pushEnabled: boolean) => Promise<ActionResult>;
  uploadAvatar: (uri: string, filename: string, mimeType: string) => Promise<ActionResult>;
  removeAvatar: () => Promise<ActionResult>;
  /** Full archive straight from the backend (GDPR Art. 20 / KVKK) */
  exportUserData: () => Promise<{ ok: true; data: unknown } | { ok: false; error: string }>;
  deleteAccount: () => Promise<ActionResult>;
  /** Newest first (the server sends the latest 50) */
  notifications: AppNotification[];
  unreadCount: number;
  notificationsLoading: boolean;
  notificationsError: string | null;
  refreshNotifications: () => Promise<void>;
  markNotificationRead: (notificationId: string) => Promise<ActionResult>;
  markAllNotificationsRead: () => Promise<ActionResult>;
}


const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [users, setUsers] = useState<User[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [categories, setCategories] = useState<SkillCategory[]>([]);
  // Prices calculated by the backend, keyed by listing _id. These are what the server will charge.
  const [listingValuations, setListingValuations] = useState<Record<string, ValuationBreakdown>>({});
  const [marketplaceLoading, setMarketplaceLoading] = useState(false);
  const [marketplaceError, setMarketplaceError] = useState<string | null>(null);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [walletLoading, setWalletLoading] = useState(false);
  // Each reload gets a number. Only the NEWEST reload may update the screen: if an older
  // request finishes after a newer one, its (outdated) numbers are thrown away.
  const walletRequestSeq = useRef(0);
  const marketplaceRequestSeq = useRef(0);
  const scheduleRequestSeq = useRef(0);
  const exchangesRequestSeq = useRef(0);
  const [exchangesLoading, setExchangesLoading] = useState(false);
  const [exchangesError, setExchangesError] = useState<string | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [listings, setListings] = useState<SkillListing[]>([]);
  const [liveSessions, setLiveSessions] = useState<LiveSession[]>([]);
  const [serviceRequests, setServiceRequests] = useState<ServiceRequest[]>([]);
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [ratings, setRatings] = useState<Rating[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationsError, setNotificationsError] = useState<string | null>(null);
  const notificationsRequestSeq = useRef(0);
  const knownNotificationIdsRef = useRef<Set<string> | null>(null);
  const registeredPushTokenRef = useRef<string | null>(null);

  const currentUser = users.find((u) => u._id === currentUserId) ?? null;

  const [authLoading, setAuthLoading] = useState(true);
  // true while login()/register() run, so the listener below doesn't race with them
  const authBusy = useRef(false);
  const activeFirebaseUidRef = useRef<string | null>(null);

  // Put the real backend user into the local users list; the other screens still read from it.
  const applyBackendUser = (apiUser: ApiUser) => {
    const mapped = mapApiUser(apiUser);
    activeFirebaseUidRef.current = mapped.firebase_uid;
    setUsers((prev) => [
      ...prev.filter(
        (u) => u._id !== mapped._id && u.email.toLowerCase() !== mapped.email.toLowerCase()
      ),
      mapped,
    ]);
    setCurrentUserId(mapped._id);
  };

  const clearUserData = () => {
    activeFirebaseUidRef.current = null;
    knownNotificationIdsRef.current = null;
    setUsers([]);
    setListings([]);
    setListingValuations({});
    setLiveSessions([]);
    setServiceRequests([]);
    setSlots([]);
    setTransactions([]);
    setRatings([]);
    setNotifications([]);
    notificationsRequestSeq.current++; // drop any reload still in flight for the previous user
    setNotificationsError(null);
    setMarketplaceError(null);
    setWalletError(null);
    setScheduleError(null);
    setExchangesError(null);
  };

  // On app start, Firebase tells us if a user is still logged in from last time.
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (authBusy.current) return;
      if (!fbUser) {
        setCurrentUserId(null);
        clearUserData();
        setAuthLoading(false);
        return;
      }
      // If login()/register() already established this exact user's session, avoid a redundant round-trip.
      if (activeFirebaseUidRef.current === fbUser.uid) {
        setAuthLoading(false);
        return;
      }
      try {
        const data = await apiRequest<{ user: ApiUser }>('/auth/refresh-token', { method: 'POST' });
        applyBackendUser(data.user);
      } catch {
        // Token no longer valid, or no profile in MongoDB -> start logged out
        await signOut(auth).catch(() => {});
        setCurrentUserId(null);
        clearUserData();
      } finally {
        setAuthLoading(false);
      }
    });
    return unsubscribe;
  }, []);

  const refreshMarketplace = async (): Promise<void> => {
    const seq = ++marketplaceRequestSeq.current;
    setMarketplaceLoading(true);
    setMarketplaceError(null);
    try {
      const [catData, firstPage, mine] = await Promise.all([
        apiRequest<{ categories: ApiCategory[] }>('/skills/categories', { withAuth: false }),
        apiRequest<{ total: number; listings: ApiListing[] }>('/skills?limit=50&page=1', {
          withAuth: false,
        }),
        // Search only returns ACTIVE listings; /mine also returns my hidden ones for the Profile screen.
        apiRequest<{ listings: ApiListing[] }>('/skills/mine'),
      ]);

      // The backend returns at most 50 listings per page, so keep asking until we have them all.
      const all = [...firstPage.listings];
      for (let page = 2; all.length < firstPage.total && page <= 20; page++) {
        const next = await apiRequest<{ listings: ApiListing[] }>(`/skills?limit=50&page=${page}`, {
          withAuth: false,
        });
        if (next.listings.length === 0) break;
        all.push(...next.listings);
      }

      if (seq !== marketplaceRequestSeq.current) return;

      // Providers arrive inside each listing; add them to `users` so cards can show @username.
      const providers = new Map<string, User>();
      const valuations: Record<string, ValuationBreakdown> = {};
      for (const l of all) {
        if (l.user_id && typeof l.user_id === 'object') {
          const p = l.user_id as ApiUser;
          providers.set(String(p._id), mapApiUser({ ...p, email: p.email ?? '' }));
        }
        if (l.valuation) valuations[String(l._id)] = l.valuation;
      }

      setCategories(catData.categories.map(mapApiCategory));
      // Merge: marketplace listings + my own (hidden ones included). Same _id -> keep one copy.
      const merged = new Map<string, SkillListing>();
      for (const l of all) merged.set(String(l._id), mapApiListing(l));
      for (const l of mine.listings) merged.set(String(l._id), mapApiListing(l));
      setListings([...merged.values()]);
      setListingValuations(valuations);
      setUsers((prev) => {
        const updated = prev.map((u) => {
          const fresh = providers.get(u._id);
          if (!fresh) return u;
          return {
            ...u,
            username: fresh.username,
            avatar_url: fresh.avatar_url,
            reputation_score: fresh.reputation_score,
            reputation_factor: fresh.reputation_factor,
          };
        });
        const known = new Set(prev.map((u) => u._id));
        return [...updated, ...[...providers.values()].filter((p) => !known.has(p._id))];
      });
    } catch (err) {
      if (seq === marketplaceRequestSeq.current) {
        setMarketplaceError(err instanceof Error ? err.message : 'Could not load the marketplace.');
      }
    } finally {
      if (seq === marketplaceRequestSeq.current) setMarketplaceLoading(false);
    }
  };

  const refreshWallet = async (silent = false): Promise<void> => {
    if (!currentUserId) return;
    const seq = ++walletRequestSeq.current;
    if (!silent) setWalletLoading(true);
    setWalletError(null);
    try {
      const [walletData, txData] = await Promise.all([
        apiRequest<{
          wallet: { available_balance: number; escrow_balance: number; lifetime_earned?: number };
        }>('/credits/wallet'),
        apiRequest<{ transactions: ApiTransaction[] }>('/credits/transactions?limit=100'),
      ]);
      if (seq !== walletRequestSeq.current) return; // a newer reload started -> ignore this one

      // Usernames arrive inside each transaction (populate); remember them for the "@a -> @b" line.
      const people = new Map<string, User>();
      for (const t of txData.transactions) {
        for (const ref of [t.sender_id, t.receiver_id]) {
          if (ref && typeof ref === 'object' && ref.username) {
            people.set(String(ref._id), mapApiUser({ _id: ref._id, username: ref.username, firebase_uid: '', email: '' }));
          }
        }
      }

      setUsers((prev) => {
        const known = new Set(prev.map((u) => u._id));
        const updated = prev.map((u) =>
          u._id === currentUserId
            ? {
                ...u,
                wallet: {
                  available_balance: walletData.wallet.available_balance,
                  escrow_balance: walletData.wallet.escrow_balance,
                  lifetime_earned: walletData.wallet.lifetime_earned ?? 0,
                },
              }
            : u
        );
        return [...updated, ...[...people.values()].filter((p) => !known.has(p._id))];
      });
      setTransactions(txData.transactions.map(mapApiTransaction));
    } catch (err) {
      if (seq === walletRequestSeq.current && !silent) {
        setWalletError(err instanceof Error ? err.message : 'Could not load wallet.');
      }
    } finally {
      if (seq === walletRequestSeq.current && !silent) setWalletLoading(false);
    }
  };

  const refreshSchedule = async (): Promise<void> => {
    if (!currentUserId) return;
    const seq = ++scheduleRequestSeq.current;
    setScheduleLoading(true);
    setScheduleError(null);
    try {
      const data = await apiRequest<{ slots: ApiSlot[] }>('/scheduling/availability/me');
      if (seq !== scheduleRequestSeq.current) return;
      const mine = data.slots.map(mapApiSlot);
      // Replace only MY slots; other providers' slots (loaded when booking) stay.
      setSlots((prev) => [...prev.filter((s) => s.user_id !== currentUserId), ...mine]);
    } catch (err) {
      if (seq === scheduleRequestSeq.current) {
        setScheduleError(err instanceof Error ? err.message : 'Could not load your schedule.');
      }
    } finally {
      if (seq === scheduleRequestSeq.current) setScheduleLoading(false);
    }
  };

  const refreshExchanges = async (silent = false): Promise<void> => {
    if (!currentUserId) return;
    const seq = ++exchangesRequestSeq.current;
    if (!silent) setExchangesLoading(true);
    setExchangesError(null);
    try {
      const [liveData, serviceData, givenData] = await Promise.all([
        apiRequest<{ live_sessions: ApiLiveSession[] }>('/liveexchanges'),
        apiRequest<{ service_requests: ApiServiceRequest[] }>('/serviceexchanges'),
        // Which exchanges I already rated -> hides the "Rate" button on those cards
        apiRequest<{ ratings: ApiGivenRating[] }>('/ratings/mine'),
      ]);
      if (seq !== exchangesRequestSeq.current) return;

      const people = new Map<string, User>();
      collectPeople(liveData.live_sessions.flatMap((l) => [l.teacher_id, l.learner_id]), people);
      collectPeople(serviceData.service_requests.flatMap((r) => [r.requester_id, r.provider_id]), people);
      setUsers((prev) => {
        const known = new Set(prev.map((u) => u._id));
        return [...prev, ...[...people.values()].filter((p) => !known.has(p._id))];
      });
      setLiveSessions(liveData.live_sessions.map(mapApiLiveSession));
      setServiceRequests(serviceData.service_requests.map(mapApiServiceRequest));
      setRatings(
        givenData.ratings.map((r) => ({
          _id: String(r._id),
          rater_id: currentUserId,
          ratee_id: String(r.ratee_id),
          exchange_type: r.exchange_type,
          exchange_id: String(r.exchange_id),
          score: r.score,
          decay_weight: 1,
          feedback: r.feedback ?? '',
          created_at: new Date(r.created_at).toISOString(),
        }))
      );
    } catch (err) {
      if (seq === exchangesRequestSeq.current && !silent) {
        setExchangesError(err instanceof Error ? err.message : 'Could not load your exchanges.');
      }
    } finally {
      if (seq === exchangesRequestSeq.current && !silent) setExchangesLoading(false);
    }
  };

  const refreshMe = async (): Promise<void> => {
    if (!currentUserId) return;
    try {
      const data = await apiRequest<{ user: ApiUser }>('/users/me');
      const fresh = mapApiUser(data.user);
      setUsers((prev) => prev.map((u) => (u._id === fresh._id ? { ...u, ...fresh } : u)));
    } catch {
      // Not critical: the old values stay on screen.
    }
  };

  const refreshNotifications = async (silent = false): Promise<void> => {
    if (!currentUserId) return;
    const seq = ++notificationsRequestSeq.current;
    if (!silent) setNotificationsLoading(true);
    try {
      const data = await apiRequest<{ notifications: ApiNotification[] }>('/users/notifications');
      if (seq !== notificationsRequestSeq.current) return;
      const mapped = data.notifications.map(mapApiNotification);
      const nextIds = new Set(mapped.map((n) => n._id));
      const prevIds = knownNotificationIdsRef.current;
      knownNotificationIdsRef.current = nextIds;

      setNotifications(mapped);
      setNotificationsError(null);

      // When the other participant triggers an event (booking, confirmation, payment,
      // cancel, dispute, meeting link), immediately refresh wallet, exchanges, and profile.
      if (prevIds !== null && mapped.some((n) => !prevIds.has(n._id))) {
        void refreshWallet(true);
        void refreshExchanges(true);
        void refreshMe();
      }
    } catch (err) {
      if (seq === notificationsRequestSeq.current && !silent) {
        setNotificationsError(err instanceof Error ? err.message : 'Could not load notifications.');
      }
    } finally {
      if (seq === notificationsRequestSeq.current && !silent) setNotificationsLoading(false);
    }
  };

  // Load real listings, wallet, schedule and exchanges as soon as someone is signed in.
  useEffect(() => {
    if (!currentUserId) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      void refreshMarketplace();
      void refreshWallet();
      void refreshSchedule();
      void refreshExchanges();
      void refreshNotifications();
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUserId]);

  // Keep wallet credits, exchanges, and notifications fresh automatically without manual refresh.
  useEffect(() => {
    if (!currentUserId) return;
    const syncAllSilent = () => {
      void refreshNotifications(true);
      void refreshWallet(true);
      void refreshExchanges(true);
    };

    const timer = setInterval(syncAllSilent, LIVE_SYNC_POLL_MS);

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const onFocus = () => syncAllSilent();
      const onVisibility = () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
          syncAllSilent();
        }
      };
      window.addEventListener('focus', onFocus);
      document.addEventListener('visibilitychange', onVisibility);
      return () => {
        clearInterval(timer);
        window.removeEventListener('focus', onFocus);
        document.removeEventListener('visibilitychange', onVisibility);
      };
    }

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') syncAllSilent();
    });
    return () => {
      clearInterval(timer);
      appStateSub.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUserId]);

  // Register this device's push token (FCM on Android) with the backend whenever signed in,
  // and immediately refresh notifications/exchanges when a foreground push arrives.
  useEffect(() => {
    if (!currentUserId) return;
    let cancelled = false;

    const syncDeviceToken = async () => {
      const token = await registerForPushTokenAsync();
      if (cancelled || !token) return;
      if (registeredPushTokenRef.current === token) return;
      try {
        await apiRequest('/users/me', {
          method: 'PUT',
          body: { fcm_token: token },
        });
        if (!cancelled) registeredPushTokenRef.current = token;
      } catch {
        // Non-critical: in-app notifications still work via polling.
      }
    };

    void syncDeviceToken();

    const unsubscribe = subscribeToPushEvents({
      onReceived: () => {
        void refreshNotifications(true);
        void refreshWallet(true);
        void refreshExchanges(true);
      },
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUserId]);

  const login = async (email: string, password: string): Promise<ActionResult> => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      return { ok: false, error: 'Enter your email and password.' };
    }

    authBusy.current = true;
    try {
      // Step 1: Firebase checks the password and gives this device a signed ID token.
      let freshToken: string;
      try {
        const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
        freshToken = await cred.user.getIdToken(true);
      } catch (err) {
        const code = (err as { code?: string })?.code ?? '';
        if (WRONG_PASSWORD_CODES.includes(code)) {
          // Tell the backend; it locks the account after 5 failed attempts.
          try {
            await apiRequest('/auth/failed-login', {
              method: 'POST',
              body: { email: cleanEmail },
              withAuth: false,
            });
          } catch (apiErr) {
            if (apiErr instanceof ApiError && apiErr.status === 423) {
              return { ok: false, error: 'Too many failed attempts. Account locked for 15 minutes.' };
            }
          }
        }
        return { ok: false, error: authErrorMessage(err) };
      }

      // Step 2: the backend verifies that token and loads the SkillHood profile from MongoDB.
      try {
        const data = await apiRequest<{ user: ApiUser }>('/auth/login', {
          method: 'POST',
          body: {},
          tokenOverride: freshToken,
        });
        applyBackendUser(data.user);
        setAuthLoading(false);
        return { ok: true };
      } catch (err) {
        await signOut(auth).catch(() => {});
        return { ok: false, error: authErrorMessage(err) };
      }
    } finally {
      authBusy.current = false;
    }
  };

  const register = async (
    username: string,
    email: string,
    password: string
  ): Promise<ActionResult> => {
    const cleanUser = username.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (cleanUser.length < 3) return { ok: false, error: 'Username must be at least 3 characters.' };
    if (!cleanEmail.includes('@')) return { ok: false, error: 'Enter a valid email address.' };
    if (password.length < 6) return { ok: false, error: 'Password must be at least 6 characters.' };

    authBusy.current = true;
    let created: FirebaseUser | null = null;
    try {
      // Step 1: create the login in Firebase. Firebase stores the password; our backend never sees it.
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
      created = cred.user;
      const registerToken = await cred.user.getIdToken(true);

      // Step 2: create the matching SkillHood profile (100 starter credits) in MongoDB.
      const regData = await apiRequest<{ user: ApiUser }>('/auth/register', {
        method: 'POST',
        body: { username: cleanUser, email: cleanEmail },
        tokenOverride: registerToken,
      });

      // Step 3: automatically complete the authenticated login session with a fresh ID token
      // so the user lands directly in the app without needing to log out and sign in again.
      let sessionUser = regData.user;
      try {
        const loginToken = await cred.user.getIdToken(true);
        const loginData = await apiRequest<{ user: ApiUser }>('/auth/login', {
          method: 'POST',
          body: {},
          tokenOverride: loginToken,
        });
        sessionUser = loginData.user;
      } catch {
        // Profile was already created; continue with the registered user profile.
      }

      applyBackendUser(sessionUser);
      setAuthLoading(false);
      return { ok: true };
    } catch (err) {
      // If step 2 failed, undo step 1 so the same email can try registering again.
      if (created) {
        await deleteUser(created).catch(() => signOut(auth).catch(() => {}));
      }
      return { ok: false, error: authErrorMessage(err) };
    } finally {
      authBusy.current = false;
    }
  };

  const logout = async (): Promise<void> => {
    const tokenToRemove = registeredPushTokenRef.current;
    registeredPushTokenRef.current = null;
    if (tokenToRemove) {
      try {
        await apiRequest('/users/me', {
          method: 'PUT',
          body: { remove_fcm_token: tokenToRemove },
        });
      } catch {
        // Best-effort token removal before signing out.
      }
    }
    try {
      await apiRequest('/auth/logout', { method: 'POST', body: {} });
    } catch {
      // Even if the backend is unreachable, still sign out on this device.
    }
    await signOut(auth).catch(() => {});
    setCurrentUserId(null);
    clearUserData();
  };

  const getListingValuation = (listing: SkillListing): ValuationBreakdown => {
    // Prefer the backend's price: it includes the tier multiplier and live demand,
    // which the local formula below does not know about.
    const fromServer = listingValuations[listing._id];
    if (fromServer) return fromServer;
    const category = categories.find((c) => c._id === listing.category_id);
    const provider = users.find((u) => u._id === listing.user_id);
    return calculateCreditValuation(
      category?.base_skill_value ?? 1.0,
      category?.demand_factor ?? 1.0,
      provider?.reputation_factor ?? 1.0
    );
  };

  const createListing = async (input: CreateListingInput): Promise<ActionResult> => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    // Same limits as the backend's createListingSchema, checked here too so the user gets
    // instant feedback without a network round-trip.
    if (input.title.trim().length < 4) return { ok: false, error: 'Title must be at least 4 characters.' };
    if (input.description.trim().length < 10) return { ok: false, error: 'Description must be at least 10 characters.' };

    try {
      await apiRequest('/skills', {
        method: 'POST',
        body: {
          title: input.title.trim(),
          description: input.description.trim(),
          category_id: input.category_id,
          exchange_type: input.exchange_type,
          tier_level: input.tier_level,
        },
      });
    } catch (err) {
      return { ok: false, error: authErrorMessage(err) };
    }
    // Reload so the new listing shows up with the backend's price.
    await refreshMarketplace();
    return { ok: true };
  };

  const toggleListingActive = async (listingId: string): Promise<ActionResult> => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    const target = listings.find((l) => l._id === listingId && l.user_id === currentUser._id);
    if (!target) return { ok: false, error: 'Listing not found.' };

    try {
      await apiRequest(`/skills/${listingId}`, {
        method: 'PUT',
        body: { is_active: !target.is_active },
      });
    } catch (err) {
      return { ok: false, error: authErrorMessage(err) };
    }
    // Update this screen right away, then reload so Explore and prices match the server.
    setListings((prev) =>
      prev.map((l) => (l._id === listingId ? { ...l, is_active: !target.is_active } : l))
    );
    refreshMarketplace();
    return { ok: true };
  };

  // Load a provider's open, future slots (needed before booking one of their LIVE listings).
  const fetchProviderSlots = async (providerId: string): Promise<ActionResult> => {
    try {
      const data = await apiRequest<{ slots: ApiSlot[] }>(`/scheduling/availability/${providerId}`, {
        withAuth: false,
      });
      const theirs = data.slots.map(mapApiSlot);
      setSlots((prev) => [...prev.filter((s) => s.user_id !== providerId), ...theirs]);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: authErrorMessage(err) };
    }
  };

  // Exact price from the server for a given length (the card price is for 60 minutes).
  const getPriceEstimate = async (
    listingId: string,
    durationMinutes: number
  ): Promise<ValuationBreakdown | null> => {
    try {
      const data = await apiRequest<{ breakdown: ValuationBreakdown }>('/credits/calculate-estimate', {
        method: 'POST',
        body: { skill_id: listingId, duration_minutes: durationMinutes },
      });
      return data.breakdown;
    } catch {
      return null;
    }
  };

  const bookLiveSession = async (
    listingId: string,
    slotId: string,
    idempotencyKey: string
  ): Promise<ActionResult> => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    const listing = listings.find((l) => l._id === listingId);
    if (!listing) return { ok: false, error: 'Listing not found.' };
    if (listing.user_id === currentUser._id) return { ok: false, error: 'You cannot book your own listing.' };

    const slot = slots.find((s) => s._id === slotId && s.user_id === listing.user_id && !s.is_booked);
    if (!slot) return { ok: false, error: 'Pick an available time slot first.' };

    try {
      await apiRequest('/liveexchanges', {
        method: 'POST',
        body: {
          skill_id: listingId,
          slot_id: slotId,
          scheduled_start: slot.start_time,
          duration_minutes: slotDurationMinutes(slot),
          // Same key on a retry -> server returns the original booking instead of booking twice
          idempotency_key: idempotencyKey,
        },
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // 409 has more than one cause (slot taken, or provider not free for that length),
        // so show the server's own reason instead of guessing, and reload the slots.
        await fetchProviderSlots(listing.user_id);
        return { ok: false, error: err.message };
      }
      return { ok: false, error: authErrorMessage(err) };
    }
    // Credits moved into escrow on the server and the slot is now taken: reload both.
    await Promise.all([refreshWallet(), fetchProviderSlots(listing.user_id), refreshExchanges()]);
    return { ok: true };
  };

  const confirmLiveSession = async (sessionId: string): Promise<ActionResult> => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    try {
      // The server works out whether I'm the teacher or the learner from my token;
      // when the second person confirms, it pays the teacher in the same transaction.
      await apiRequest(`/liveexchanges/${sessionId}/confirm`, { method: 'POST', body: {} });
    } catch (err) {
      await refreshExchanges(); // e.g. 409: already confirmed/cancelled elsewhere -> show real state
      return { ok: false, error: authErrorMessage(err) };
    }
    await Promise.all([refreshExchanges(), refreshWallet()]);
    return { ok: true };
  };

  const cancelLiveSession = async (sessionId: string): Promise<ActionResult> => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    try {
      await apiRequest(`/liveexchanges/${sessionId}/cancel`, { method: 'POST', body: {} });
    } catch (err) {
      await refreshExchanges();
      return { ok: false, error: authErrorMessage(err) };
    }
    // Refund lands in the learner's wallet; the teacher's slot becomes free again.
    await Promise.all([refreshExchanges(), refreshWallet(), refreshSchedule()]);
    return { ok: true };
  };

  const setLiveMeetingUrl = async (sessionId: string, url: string): Promise<ActionResult> => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    const cleaned = normalizeMeetingUrl(url);
    if (!cleaned) return { ok: false, error: MEETING_URL_HELP };
    try {
      await apiRequest(`/liveexchanges/${sessionId}/meeting-url`, {
        method: 'PUT',
        body: { meeting_url: cleaned },
      });
    } catch (err) {
      await refreshExchanges(); // e.g. 409: the session was cancelled meanwhile
      return { ok: false, error: authErrorMessage(err) };
    }
    await refreshExchanges();
    return { ok: true };
  };

  const createServiceRequest = async (
    listingId: string,
    description: string,
    deadlineIso: string,
    idempotencyKey: string
  ): Promise<ActionResult> => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    const listing = listings.find((l) => l._id === listingId);
    if (!listing) return { ok: false, error: 'Listing not found.' };
    if (listing.user_id === currentUser._id) return { ok: false, error: 'You cannot request your own service.' };
    const text = description.trim();
    if (text.length < 10) return { ok: false, error: 'Describe your task in at least 10 characters.' };
    if (text.length > 2000) return { ok: false, error: 'Task description can be at most 2000 characters.' };
    const deadlineMs = Date.parse(deadlineIso);
    if (Number.isNaN(deadlineMs)) return { ok: false, error: 'Pick a valid deadline date.' };
    if (deadlineMs <= Date.now()) return { ok: false, error: 'The deadline must be in the future.' };

    try {
      await apiRequest('/serviceexchanges', {
        method: 'POST',
        body: {
          skill_id: listingId,
          description: text,
          deadline: new Date(deadlineMs).toISOString(),
          duration_minutes: 60,
          idempotency_key: idempotencyKey,
        },
      });
    } catch (err) {
      return { ok: false, error: authErrorMessage(err) };
    }
    await Promise.all([refreshWallet(), refreshExchanges()]);
    return { ok: true };
  };

  const updateServiceStatus = async (
    requestId: string,
    status?: ServiceStatus,
    deliverableUrl?: string,
    deliverableNotes?: string
  ): Promise<ActionResult> => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    const reqItem = serviceRequests.find((r) => r._id === requestId);
    if (!reqItem) return { ok: false, error: 'Service request not found.' };

    const body: Record<string, unknown> = {};
    if (status) body.status = status;
    const url = deliverableUrl?.trim();
    if (url) {
      // The server only accepts full URLs (http/https) and at most 10 of them.
      if (!/^https?:\/\/\S+$/i.test(url)) {
        return { ok: false, error: 'The deliverable link must start with http:// or https://' };
      }
      if (reqItem.deliverable_urls.length >= 10) {
        return { ok: false, error: 'A task can have at most 10 deliverable links.' };
      }
      // The server REPLACES the list, so send the old links plus the new one.
      body.deliverable_urls = [...reqItem.deliverable_urls, url];
    }
    const notes = deliverableNotes?.trim();
    if (notes) {
      if (notes.length > 2000) return { ok: false, error: 'Notes can be at most 2000 characters.' };
      body.deliverable_notes = notes;
    }
    if (Object.keys(body).length === 0) return { ok: false, error: 'Nothing to update.' };

    try {
      await apiRequest(`/serviceexchanges/${requestId}/status`, { method: 'PUT', body });
    } catch (err) {
      await refreshExchanges();
      return { ok: false, error: authErrorMessage(err) };
    }
    await refreshExchanges();
    return { ok: true };
  };

  const uploadDeliverableFile = async (
    requestId: string,
    uri: string,
    filename: string,
    mimeType: string
  ): Promise<ActionResult> => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    try {
      const { base64, size } = await uriToBase64(uri);
      if (size > 8 * 1024 * 1024) {
        return { ok: false, error: 'Deliverable file must be 8 MB or smaller.' };
      }
      await apiRequest(`/uploads/deliverable/${requestId}`, {
        method: 'POST',
        body: {
          filename: filename || 'deliverable',
          mime_type: mimeType || 'application/octet-stream',
          data_base64: base64,
        },
      });
    } catch (err) {
      await refreshExchanges();
      return { ok: false, error: authErrorMessage(err) };
    }
    await refreshExchanges();
    return { ok: true };
  };

  const signOffServiceRequest = async (requestId: string): Promise<ActionResult> => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    try {
      await apiRequest(`/serviceexchanges/${requestId}/sign-off`, { method: 'POST', body: {} });
    } catch (err) {
      await refreshExchanges();
      return { ok: false, error: authErrorMessage(err) };
    }
    // Escrow left my wallet and was paid to the provider.
    await Promise.all([refreshExchanges(), refreshWallet()]);
    return { ok: true };
  };

  const withdrawServiceRequest = async (requestId: string): Promise<ActionResult> => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    try {
      await apiRequest(`/serviceexchanges/${requestId}/cancel`, { method: 'POST', body: {} });
    } catch (err) {
      await refreshExchanges(); // e.g. 409: the provider accepted it a moment ago
      return { ok: false, error: authErrorMessage(err) };
    }
    // The requester's escrow comes back to "available".
    await Promise.all([refreshExchanges(), refreshWallet()]);
    return { ok: true };
  };

  const raiseServiceDispute = async (requestId: string, reason: string): Promise<ActionResult> => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    const text = reason.trim();
    if (text.length < 5) return { ok: false, error: 'Explain the problem in at least 5 characters.' };
    if (text.length > 1000) return { ok: false, error: 'The reason can be at most 1000 characters.' };
    try {
      await apiRequest(`/serviceexchanges/${requestId}/dispute`, { method: 'POST', body: { reason: text } });
    } catch (err) {
      await refreshExchanges();
      return { ok: false, error: authErrorMessage(err) };
    }
    await Promise.all([refreshExchanges(), refreshWallet()]);
    return { ok: true };
  };

  const submitRating = async (
    _rateeId: string,
    exchangeType: ExchangeType,
    exchangeId: string,
    score: number,
    feedback: string
  ): Promise<ActionResult> => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    if (!Number.isInteger(score) || score < 1 || score > 5) {
      return { ok: false, error: 'Choose between 1 and 5 stars.' };
    }
    const text = feedback.trim();
    if (text.length > 1000) return { ok: false, error: 'Feedback can be at most 1000 characters.' };
    try {
      // The server decides WHO is rated (the other participant), checks the exchange is finished
      // and paid, then recalculates that person's aging reputation score.
      await apiRequest('/ratings', {
        method: 'POST',
        body: { exchange_id: exchangeId, exchange_type: exchangeType, rating: score, feedback: text },
      });
    } catch (err) {
      await refreshExchanges(); // e.g. 409: already rated from another device -> hide the button
      if (err instanceof ApiError && err.status === 409) {
        return { ok: false, error: 'You have already rated this exchange.' };
      }
      return { ok: false, error: authErrorMessage(err) };
    }
    // The other person's reputation changed -> reload marketplace (it shows provider ratings).
    await Promise.all([refreshExchanges(), refreshMarketplace()]);
    return { ok: true };
  };

  const fetchProviderReviews = async (
    userId: string
  ): Promise<{ ok: true; data: ProviderReviewsData } | { ok: false; error: string }> => {
    try {
      const data = await apiRequest<{
        total_ratings: number;
        distribution: Record<1 | 2 | 3 | 4 | 5, number>;
        reviews: {
          _id: string;
          score: number;
          tags?: string[];
          feedback?: string;
          exchange_type: ExchangeType;
          created_at: string;
          rater?: { _id: string; username?: string; avatar_url?: string } | null;
        }[];
      }>(`/ratings/user/${userId}`, { withAuth: false });

      const reviews: PublicReview[] = (data.reviews ?? []).map((r) => ({
        _id: String(r._id),
        score: r.score,
        tags: r.tags ?? [],
        feedback: r.feedback ?? '',
        exchange_type: r.exchange_type,
        created_at: new Date(r.created_at).toISOString(),
        rater: r.rater && r.rater.username
          ? {
              _id: String(r.rater._id),
              username: r.rater.username,
              avatar_url: r.rater.avatar_url || undefined,
            }
          : null,
      }));

      return {
        ok: true,
        data: {
          total_ratings: data.total_ratings ?? reviews.length,
          distribution: data.distribution ?? { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
          reviews,
        },
      };
    } catch (err) {
      return { ok: false, error: authErrorMessage(err) };
    }
  };

  const addAvailabilitySlot = async (startIso: string, endIso: string): Promise<ActionResult> => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    const startMs = Date.parse(startIso);
    const endMs = Date.parse(endIso);
    // Quick checks for instant feedback; the server repeats all of them (including overlap,
    // which only the server can check reliably because it sees every saved slot).
    if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
      return { ok: false, error: 'Pick a valid start and end time.' };
    }
    if (endMs <= startMs) return { ok: false, error: 'End time must be later than start time.' };
    if (startMs <= Date.now()) return { ok: false, error: 'The slot must start in the future.' };
    if (endMs - startMs < 15 * 60_000) {
      return { ok: false, error: 'A slot must be at least 15 minutes long (the shortest bookable session).' };
    }

    try {
      await apiRequest('/scheduling/availability', {
        method: 'POST',
        body: { start_time: new Date(startMs).toISOString(), end_time: new Date(endMs).toISOString() },
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        return { ok: false, error: 'This slot overlaps with one of your existing slots.' };
      }
      return { ok: false, error: authErrorMessage(err) };
    }
    await refreshSchedule();
    return { ok: true };
  };

  const deleteAvailabilitySlot = async (slotId: string): Promise<ActionResult> => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    const slot = slots.find((s) => s._id === slotId && s.user_id === currentUser._id);
    if (!slot) return { ok: false, error: 'Slot not found.' };
    if (slot.is_booked) return { ok: false, error: 'Booked slots cannot be deleted.' };

    try {
      await apiRequest(`/scheduling/availability/${slotId}`, { method: 'DELETE' });
    } catch (err) {
      // 409 = someone booked it in the meantime; reload so the screen shows BOOKED.
      if (err instanceof ApiError && err.status === 409) {
        await refreshSchedule();
        return { ok: false, error: 'This slot was just booked, so it can no longer be deleted.' };
      }
      return { ok: false, error: authErrorMessage(err) };
    }
    setSlots((prev) => prev.filter((s) => s._id !== slotId));
    return { ok: true };
  };

  const markNotificationRead = async (notificationId: string): Promise<ActionResult> => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    // Update the screen first so the tap feels instant; undo only this item if the server says no.
    setNotifications((prev) => prev.map((n) => (n._id === notificationId ? { ...n, is_read: true } : n)));
    try {
      await apiRequest(`/users/notifications/${notificationId}/read`, { method: 'PUT', body: {} });
    } catch (err) {
      setNotifications((prev) => prev.map((n) => (n._id === notificationId ? { ...n, is_read: false } : n)));
      return { ok: false, error: authErrorMessage(err) };
    }
    return { ok: true };
  };

  const markAllNotificationsRead = async (): Promise<ActionResult> => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    const markedIds = new Set(notifications.filter((n) => !n.is_read).map((n) => n._id));
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    try {
      await apiRequest('/users/notifications/read-all', { method: 'PUT', body: {} });
    } catch (err) {
      setNotifications((prev) => prev.map((n) => (markedIds.has(n._id) ? { ...n, is_read: false } : n)));
      return { ok: false, error: authErrorMessage(err) };
    }
    return { ok: true };
  };

  const updateProfile = async (username: string, bio: string): Promise<ActionResult> => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    const cleanName = username.trim();
    const cleanBio = bio.trim();
    if (cleanName.length < 3) return { ok: false, error: 'Username must be at least 3 characters.' };
    if (cleanName.length > 40) return { ok: false, error: 'Username can be at most 40 characters.' };
    if (cleanBio.length > 500) return { ok: false, error: 'Bio can be at most 500 characters.' };

    try {
      const data = await apiRequest<{ user: ApiUser }>('/users/me', {
        method: 'PUT',
        body: { username: cleanName, bio: cleanBio },
      });
      const fresh = mapApiUser(data.user);
      setUsers((prev) => prev.map((u) => (u._id === fresh._id ? { ...u, ...fresh } : u)));
      return { ok: true };
    } catch (err) {
      // The database has a unique index on username; a clash comes back as 409 CONFLICT.
      if (err instanceof ApiError && err.status === 409) {
        return { ok: false, error: 'That username is already taken.' };
      }
      return { ok: false, error: authErrorMessage(err) };
    }
  };

  const updateNotificationPreferences = async (pushEnabled: boolean): Promise<ActionResult> => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    try {
      const body: Record<string, unknown> = {
        notification_preferences: { push_enabled: pushEnabled },
      };
      if (pushEnabled) {
        const token = await registerForPushTokenAsync();
        if (token) {
          body.fcm_token = token;
          registeredPushTokenRef.current = token;
        }
      }
      const data = await apiRequest<{ user: ApiUser }>('/users/me', {
        method: 'PUT',
        body,
      });
      const fresh = mapApiUser(data.user);
      setUsers((prev) => prev.map((u) => (u._id === fresh._id ? { ...u, ...fresh } : u)));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: authErrorMessage(err) };
    }
  };

  const uploadAvatar = async (
    uri: string,
    filename: string,
    mimeType: string
  ): Promise<ActionResult> => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    try {
      const { base64, size } = await uriToBase64(uri);
      if (size > 3 * 1024 * 1024) {
        return { ok: false, error: 'Profile picture must be 3 MB or smaller.' };
      }
      const data = await apiRequest<{ user: ApiUser }>('/uploads/avatar', {
        method: 'POST',
        body: {
          filename: filename || 'avatar.jpg',
          mime_type: mimeType || 'image/jpeg',
          data_base64: base64,
        },
      });
      const fresh = mapApiUser(data.user);
      setUsers((prev) => prev.map((u) => (u._id === fresh._id ? { ...u, ...fresh } : u)));
      refreshMarketplace();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: authErrorMessage(err) };
    }
  };

  const removeAvatar = async (): Promise<ActionResult> => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    try {
      const data = await apiRequest<{ user: ApiUser }>('/users/me', {
        method: 'PUT',
        body: { avatar_url: '' },
      });
      const fresh = mapApiUser(data.user);
      setUsers((prev) => prev.map((u) => (u._id === fresh._id ? { ...u, ...fresh } : u)));
      refreshMarketplace();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: authErrorMessage(err) };
    }
  };

  const exportUserData = async (): Promise<
    { ok: true; data: unknown } | { ok: false; error: string }
  > => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    // The server is the only place that has ALL of the user's data (including notifications),
    // and it records every export in the audit log.
    try {
      const data = await apiRequest<unknown>('/users/me/export');
      return { ok: true, data };
    } catch (err) {
      return { ok: false, error: authErrorMessage(err) };
    }
  };

  const deleteAccount = async (): Promise<ActionResult> => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };

    // Backend does the real work in one MongoDB transaction: cancels open sessions and
    // refunds escrow, unlists skills, anonymizes the profile, then disables the Firebase login.
    try {
      await apiRequest('/users/me', { method: 'DELETE' });
    } catch (err) {
      // Nothing was deleted (transaction rolled back) -> keep the user signed in and show why.
      return { ok: false, error: authErrorMessage(err) };
    }

    await signOut(auth).catch(() => {});
    setCurrentUserId(null);
    clearUserData();
    return { ok: true };
  };

  return (
    <AppContext.Provider
      value={{
        currentUser,
        authLoading,
        marketplaceLoading,
        marketplaceError,
        refreshMarketplace,
        walletLoading,
        walletError,
        refreshWallet: () => refreshWallet(false),
        scheduleLoading,
        scheduleError,
        refreshSchedule,
        exchangesLoading,
        exchangesError,
        refreshExchanges: () => refreshExchanges(false),
        users,
        categories,
        listings,
        liveSessions,
        serviceRequests,
        slots,
        transactions,
        ratings,
        login,
        register,
        logout,
        getListingValuation,
        createListing,
        toggleListingActive,
        bookLiveSession,
        fetchProviderSlots,
        getPriceEstimate,
        confirmLiveSession,
        cancelLiveSession,
        setLiveMeetingUrl,
        createServiceRequest,
        updateServiceStatus,
        uploadDeliverableFile,
        signOffServiceRequest,
        raiseServiceDispute,
        withdrawServiceRequest,
        submitRating,
        fetchProviderReviews,
        refreshMe,
        addAvailabilitySlot,
        deleteAvailabilitySlot,
        updateProfile,
        updateNotificationPreferences,
        uploadAvatar,
        removeAvatar,
        exportUserData,
        deleteAccount,
        notifications,
        unreadCount: notifications.filter((n) => !n.is_read).length,
        notificationsLoading,
        notificationsError,
        refreshNotifications: () => refreshNotifications(false),
        markNotificationRead,
        markAllNotificationsRead,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}