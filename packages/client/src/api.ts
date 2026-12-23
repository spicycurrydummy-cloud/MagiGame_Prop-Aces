import type { Health, JoinResult, PortalMe, Records } from '@prop-aces/shared';

async function request<T>(method: string, path: string, body?: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('サーバにつながりません。少し待ってからもう一度ためしてください');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? `エラーが起きました (${res.status})`);
  return data as T;
}

export const api = {
  health: () => request<Health>('GET', '/api/health'),
  /** ゲームラボ（ポータル）で入っている人なら、その名前 */
  portalMe: () => request<PortalMe>('GET', '/api/portal/me'),
  records: () => request<Records>('GET', '/api/records'),
  createRoom: (name: string) => request<JoinResult>('POST', '/api/rooms', { name }),
  joinRoom: (code: string, name: string) => request<JoinResult>('POST', `/api/rooms/${encodeURIComponent(code)}/join`, { name }),
};
