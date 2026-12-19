export interface MeUser {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  providers: string[];
}

export type AuthState =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | { status: 'signed-in'; user: MeUser }
  | { status: 'unavailable' };

/** Gọi GET /api/me. Mọi lỗi (mạng, 404, JSON sai) coi là API chưa sẵn sàng. */
export async function fetchMe(fetchImpl: typeof fetch = fetch): Promise<AuthState> {
  try {
    const res = await fetchImpl('/api/me', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (!res.ok) return { status: 'unavailable' };
    const type = res.headers.get('content-type') ?? '';
    if (!type.includes('json')) return { status: 'unavailable' };
    const body = (await res.json()) as { user?: MeUser | null };
    if (body && body.user && typeof body.user.id === 'string') return { status: 'signed-in', user: body.user };
    if (body && body.user === null) return { status: 'anonymous' };
    return { status: 'unavailable' };
  } catch {
    return { status: 'unavailable' };
  }
}

export async function logout(fetchImpl: typeof fetch = fetch): Promise<boolean> {
  try {
    const res = await fetchImpl('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    return res.ok;
  } catch {
    return false;
  }
}
