import { config } from './config.ts';

/** ゲームラボ（ポータル）にログイン・ゲスト入場している人 */
export interface PortalUser {
  /** ポータルでのプレイヤー ID。ゲストのままアカウントを作っても変わらない */
  uid: string;
  name: string;
  kind: 'user' | 'guest';
}

/**
 * ブラウザから届いた Cookie の gl_session（ポータルのログイン）を、ポータルに問い合わせる。
 * Cookie はポート違いでも同じホストなら共有されるので、ポータルで入った人ならここに届く。
 * ポータルが止まっている・入っていないときは null（名前を入れて遊ぶ、これまでどおりの流れ）。
 */
export async function portalUser(cookieHeader: string | undefined): Promise<PortalUser | null> {
  const m = /(?:^|;\s*)gl_session=([^;]+)/.exec(cookieHeader ?? '');
  if (!m) return null;
  try {
    const res = await fetch(`${config.portalUrl}/api/internal/session?token=${encodeURIComponent(decodeURIComponent(m[1]!))}`, {
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return null;
    const d = (await res.json()) as Partial<PortalUser>;
    if ((d.kind === 'user' || d.kind === 'guest') && typeof d.uid === 'string' && typeof d.name === 'string') {
      return { uid: d.uid, name: d.name, kind: d.kind };
    }
  } catch {
    // ポータルに届かなくても、ゲームはそのまま遊べる
  }
  return null;
}
