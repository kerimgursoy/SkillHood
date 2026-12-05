import React, { createContext, useContext, useState } from 'react';
import {
  INITIAL_CATEGORIES,
  INITIAL_LISTINGS,
  INITIAL_LIVE_SESSIONS,
  INITIAL_RATINGS,
  INITIAL_SERVICE_REQUESTS,
  INITIAL_SLOTS,
  INITIAL_TRANSACTIONS,
  INITIAL_USERS,
} from '../data/mockData';
import { calculateCreditValuation } from '../engine/creditReputation';
import {
  AvailabilitySlot,
  ExchangeType,
  LiveSession,
  Rating,
  ServiceRequest,
  SkillCategory,
  SkillListing,
  SkillTier,
  Transaction,
  User,
  ValuationBreakdown,
} from '../types/models';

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

interface AppContextValue {
  currentUser: User | null;
  users: User[];
  categories: SkillCategory[];
  listings: SkillListing[];
  liveSessions: LiveSession[];
  serviceRequests: ServiceRequest[];
  slots: AvailabilitySlot[];
  transactions: Transaction[];
  ratings: Rating[];
  login: (email: string, password: string) => ActionResult;
  register: (username: string, email: string, password: string) => ActionResult;
  logout: () => void;
  getListingValuation: (listing: SkillListing) => ValuationBreakdown;
  createListing: (input: CreateListingInput) => ActionResult;
  bookLiveSession: (listingId: string, slotId: string) => ActionResult;
  createServiceRequest: (listingId: string, description: string, deadline: string) => ActionResult;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [users, setUsers] = useState<User[]>(INITIAL_USERS);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [categories] = useState<SkillCategory[]>(INITIAL_CATEGORIES);
  const [listings, setListings] = useState<SkillListing[]>(INITIAL_LISTINGS);
  const [liveSessions, setLiveSessions] = useState<LiveSession[]>(INITIAL_LIVE_SESSIONS);
  const [serviceRequests, setServiceRequests] = useState<ServiceRequest[]>(INITIAL_SERVICE_REQUESTS);
  const [slots, setSlots] = useState<AvailabilitySlot[]>(INITIAL_SLOTS);
  const [transactions, setTransactions] = useState<Transaction[]>(INITIAL_TRANSACTIONS);
  const [ratings] = useState<Rating[]>(INITIAL_RATINGS);

  const currentUser = users.find((u) => u._id === currentUserId) ?? null;

  const login = (email: string, password: string): ActionResult => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || password.length < 4) {
      return { ok: false, error: 'Enter a valid email and at least 4 characters.' };
    }
    const found = users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (!found) {
      return { ok: false, error: 'Account not found. Try demo@skillhood.app or Register.' };
    }
    setCurrentUserId(found._id);
    return { ok: true };
  };

  const register = (username: string, email: string, password: string): ActionResult => {
    const cleanUser = username.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (cleanUser.length < 3) return { ok: false, error: 'Username must be at least 3 characters.' };
    if (!cleanEmail.includes('@')) return { ok: false, error: 'Enter a valid email address.' };
    if (password.length < 6) return { ok: false, error: 'Password must be at least 6 characters.' };
    if (users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      return { ok: false, error: 'This email is already registered.' };
    }

    const newUser: User = {
      _id: `u_${Date.now()}`,
      firebase_uid: `fb_${Date.now()}`,
      username: cleanUser,
      email: cleanEmail,
      wallet: { available_balance: 100.0, escrow_balance: 0 },
      reputation_score: 4.0,
      reputation_factor: 1.33,
      is_active: true,
      created_at: new Date().toISOString(),
    };

    setUsers((prev) => [...prev, newUser]);
    setCurrentUserId(newUser._id);
    return { ok: true };
  };

  const logout = () => setCurrentUserId(null);

  const getListingValuation = (listing: SkillListing): ValuationBreakdown => {
    const category = categories.find((c) => c._id === listing.category_id);
    const provider = users.find((u) => u._id === listing.user_id);
    return calculateCreditValuation(
      category?.base_skill_value ?? 1.0,
      category?.demand_factor ?? 1.0,
      provider?.reputation_factor ?? 1.0
    );
  };

  const escrowUserCredits = (userId: string, amount: number) => {
    setUsers((prev) =>
      prev.map((u) =>
        u._id === userId
          ? {
              ...u,
              wallet: {
                available_balance: round2(u.wallet.available_balance - amount),
                escrow_balance: round2(u.wallet.escrow_balance + amount),
              },
            }
          : u
      )
    );
  };

  const createListing = (input: CreateListingInput): ActionResult => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    if (input.title.trim().length < 4) return { ok: false, error: 'Title must be at least 4 characters.' };
    if (input.description.trim().length < 10) return { ok: false, error: 'Description must be at least 10 characters.' };

    const newListing: SkillListing = {
      _id: `l_${Date.now()}`,
      user_id: currentUser._id,
      category_id: input.category_id,
      title: input.title.trim(),
      description: input.description.trim(),
      exchange_type: input.exchange_type,
      tier_level: input.tier_level,
      is_active: true,
      created_at: new Date().toISOString(),
    };

    setListings((prev) => [newListing, ...prev]);
    return { ok: true };
  };

  const bookLiveSession = (listingId: string, slotId: string): ActionResult => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    const listing = listings.find((l) => l._id === listingId);
    if (!listing) return { ok: false, error: 'Listing not found.' };
    if (listing.user_id === currentUser._id) return { ok: false, error: 'You cannot book your own listing.' };

    const slot = slots.find((s) => s._id === slotId && s.user_id === listing.user_id && !s.is_booked);
    if (!slot) return { ok: false, error: 'Selected time slot is no longer available.' };

    const breakdown = getListingValuation(listing);
    if (currentUser.wallet.available_balance < breakdown.total_credits) {
      return { ok: false, error: 'Insufficient available credits for escrow lock.' };
    }

    const durationMinutes = Math.max(
      15,
      Math.round((new Date(slot.end_time).getTime() - new Date(slot.start_time).getTime()) / 60000)
    );
    const sessionId = `ls_${Date.now()}`;

    const newSession: LiveSession = {
      _id: sessionId,
      skill_id: listing._id,
      teacher_id: listing.user_id,
      learner_id: currentUser._id,
      scheduled_start: slot.start_time,
      duration_minutes: durationMinutes,
      agreed_credits: breakdown.total_credits,
      is_confirmed_by_teacher: false,
      is_confirmed_by_learner: false,
      status: 'SCHEDULED',
      meeting_url: `https://meet.skillhood.app/${sessionId}`,
    };

    const newTx: Transaction = {
      _id: `t_${Date.now()}`,
      sender_id: currentUser._id,
      receiver_id: listing.user_id,
      exchange_type: 'LIVE',
      reference_exchange_id: sessionId,
      amount: breakdown.total_credits,
      factor_breakdown: breakdown,
      idempotency_key: `idem_${sessionId}`,
      status: 'ESCROWED',
      created_at: new Date().toISOString(),
    };

    escrowUserCredits(currentUser._id, breakdown.total_credits);
    setSlots((prev) => prev.map((s) => (s._id === slot._id ? { ...s, is_booked: true } : s)));
    setLiveSessions((prev) => [newSession, ...prev]);
    setTransactions((prev) => [newTx, ...prev]);
    return { ok: true };
  };

  const createServiceRequest = (
    listingId: string,
    description: string,
    deadline: string
  ): ActionResult => {
    if (!currentUser) return { ok: false, error: 'You must be signed in.' };
    const listing = listings.find((l) => l._id === listingId);
    if (!listing) return { ok: false, error: 'Listing not found.' };
    if (listing.user_id === currentUser._id) return { ok: false, error: 'You cannot request your own service.' };
    if (description.trim().length < 10) return { ok: false, error: 'Describe your task in at least 10 characters.' };

    const breakdown = getListingValuation(listing);
    if (currentUser.wallet.available_balance < breakdown.total_credits) {
      return { ok: false, error: 'Insufficient available credits for escrow lock.' };
    }

    const requestId = `sr_${Date.now()}`;
    const newReq: ServiceRequest = {
      _id: requestId,
      skill_id: listing._id,
      requester_id: currentUser._id,
      provider_id: listing.user_id,
      description: description.trim(),
      deadline: deadline.trim() || new Date(Date.now() + 7 * 86400000).toISOString(),
      agreed_credits: breakdown.total_credits,
      status: 'REQUESTED',
      deliverable_urls: [],
    };

    const newTx: Transaction = {
      _id: `t_${Date.now()}`,
      sender_id: currentUser._id,
      receiver_id: listing.user_id,
      exchange_type: 'SERVICE',
      reference_exchange_id: requestId,
      amount: breakdown.total_credits,
      factor_breakdown: breakdown,
      idempotency_key: `idem_${requestId}`,
      status: 'ESCROWED',
      created_at: new Date().toISOString(),
    };

    escrowUserCredits(currentUser._id, breakdown.total_credits);
    setServiceRequests((prev) => [newReq, ...prev]);
    setTransactions((prev) => [newTx, ...prev]);
    return { ok: true };
  };

  return (
    <AppContext.Provider
      value={{
        currentUser,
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
        bookLiveSession,
        createServiceRequest,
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