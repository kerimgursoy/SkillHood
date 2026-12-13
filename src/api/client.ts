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
  /** Optional explicit token (avoids waiting for auth.currentUser right after signup). */
  tokenOverride?: string;
}

/**
 * Calls the SkillHood backend. The backend's verifyToken middleware checks the
 * Firebase ID token we attach here, so every protected route knows who is calling.
 */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, withAuth = true, tokenOverride } = options;

  const send = async (forceRefreshToken: boolean): Promise<Response> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (withAuth) {
      const token =
        !forceRefreshToken && tokenOverride
          ? tokenOverride
          : await auth.currentUser?.getIdToken(forceRefreshToken);
      if (!token) throw new ApiError('You are not signed in.', 401, 'UNAUTHORIZED');
      headers.Authorization = `Bearer ${token}`;
    }

    try {
      return await fetch(`${API_URL}${path}`, {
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
  };

  let res = await send(false);
  // Immediately after registration or token rotation, a cached ID token can be rejected once;
  // force-refreshing the Firebase ID token and retrying once fixes transient 401s seamlessly.
  if (res.status === 401 && withAuth && auth.currentUser) {
    res = await send(true);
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
