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
import {
  AvailabilitySlot,
  LiveSession,
  Rating,
  ServiceRequest,
  SkillCategory,
  SkillListing,
  Transaction,
  User,
} from '../types/models';

interface ActionResult {
  ok: boolean;
  error?: string;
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
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [users, setUsers] = useState<User[]>(INITIAL_USERS);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [categories] = useState<SkillCategory[]>(INITIAL_CATEGORIES);
  const [listings] = useState<SkillListing[]>(INITIAL_LISTINGS);
  const [liveSessions] = useState<LiveSession[]>(INITIAL_LIVE_SESSIONS);
  const [serviceRequests] = useState<ServiceRequest[]>(INITIAL_SERVICE_REQUESTS);
  const [slots] = useState<AvailabilitySlot[]>(INITIAL_SLOTS);
  const [transactions] = useState<Transaction[]>(INITIAL_TRANSACTIONS);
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
      wallet: { available_balance: 100.0, escrow_balance: 0 }, // Rapor: 100 kredi başlangıç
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