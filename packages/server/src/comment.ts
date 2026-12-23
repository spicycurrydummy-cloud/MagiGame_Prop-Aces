import type { ResultView } from '@prop-aces/shared';
import type { ChatJsonText } from './llm/ollama.ts';
import { PRIORITY, type LlmQueue } from './llm/queue.ts';

// 結果の画面の「司令部からのひとこと」。LLM が止まっている・おそいときは、用意した文から出す。

const FALLBACK = [
  '全機、よく帰ってきた。機体をみがいて、次の出撃にそなえよ。',
  '空はひろいが、弾はよく当たる。次はもう少し後ろを見て飛ぶように。',
  'みごとな空中戦だった。整備班が「機体をもっと大事に」と泣いている。',
  '報告は聞いた。まずは、あたたかいお茶を飲みたまえ。',
  '失速も実力のうちだ。……いや、やはり速さには気をつけよう。',
];

export type Commenter = (result: ResultView) => Promise<string>;

export function fallbackComment(random: () => number = Math.random): string {
  return FALLBACK[Math.floor(random() * FALLBACK.length)]!;
}

export function createCommenter(deps: { queue: LlmQueue; llm: ChatJsonText; timeoutMs?: number }): Commenter {
  const timeoutMs = deps.timeoutMs ?? 5000;
  return async (result) => {
    const top = [...result.rows].sort((a, b) => b.score - a.score).slice(0, 4);
    const lines = top.map((r) => `${r.name}: ${r.score}点、撃墜${r.kills}、落とされた${r.deaths}、地上の的${r.ground}、失速${r.stalls}回`);
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      const text = await deps.queue.enqueue(PRIORITY.now, () =>
        deps.llm(
          [
            { role: 'system', content: 'あなたはプロペラ戦闘機の基地の司令官です。空中戦の結果を見て、パイロットたちに、少しとぼけた味のあるひとことを日本語で 1〜2 文（60 字以内）で言います。' },
            { role: 'user', content: `結果:\n${lines.join('\n')}\n\nJSON で {"comment": "..."} と答えてください。` },
          ],
          { type: 'object', properties: { comment: { type: 'string' } }, required: ['comment'] },
          { numPredict: 120, temperature: 0.9, signal },
        ),
      );
      const comment = (JSON.parse(text) as { comment?: unknown }).comment;
      if (typeof comment === 'string' && comment.trim()) return comment.trim().slice(0, 120);
    } catch {
      // おそい・止まっている → 用意した文
    }
    return fallbackComment();
  };
}
