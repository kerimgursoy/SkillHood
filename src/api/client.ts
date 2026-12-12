import { auth } from '../config/firebase';

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000/api';

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Send the Firebase ID token as "Authorization: Bearer <token>". Default true. */
  withAuth?: boolean;
}

/**
 * Calls the SkillHood backend. The backend's verifyToken middleware checks the
 * Firebase ID token we attach here, so every protected route knows who is calling.
 */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, withAuth = true } = options;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };

  if (withAuth) {
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new ApiError('You are not signed in.', 401, 'UNAUTHORIZED');
    headers.Authorization = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(
      `Cannot reach the server at ${API_URL}. Is the backend running?`,
      0,
      'NETWORK_ERROR'
    );
  }

  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!res.ok) {
    // Backend errorHandler always answers { error: { code, message } }
    throw new ApiError(
      data?.error?.message ?? `Request failed (${res.status}).`,
      res.status,
      data?.error?.code
    );
  }
  return data as T;
}
