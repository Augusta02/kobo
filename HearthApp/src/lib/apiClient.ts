import { auth } from './firebase';
import { API_BASE_URL } from './config';

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Not signed in');
  }

  async function doFetch(forceRefresh: boolean) {
    const idToken = await user!.getIdToken(forceRefresh);
    return fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  }

  let response = await doFetch(false);

  if (response.status === 401) {
    // Token was likely stale (e.g. the device slept for a long time) —
    // force a real refresh from Firebase and try exactly once more.
    response = await doFetch(true);
  }

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`API error ${response.status}: ${text}`);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

export const api = {
  get: <T>(path: string) => request<T>(path, { method: 'GET' }),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body }),
  delete: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};