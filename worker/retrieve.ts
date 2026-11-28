// Lightweight bilingual keyword retrieval over repository-managed knowledge.
//
// Each record carries English and Spanish keyword phrases. The visitor's
// question (plus the previous question, for follow-ups like "and how much?")
// is normalized (lowercase, no accents) and matched against those phrases on
// word boundaries. Multi-word phrases score higher than single words. Only the
// top few records are sent to the model, never the whole knowledge base.
//
// If retrieval quality becomes a problem, this module is the single place to
// swap in Cloudflare Vectorize + an embeddings model.

import { normalize } from './text';
import type { KnowledgeRecord } from './types';

export interface RetrievalResult {
  records: KnowledgeRecord[];
  /** ids with scores, best first (for tests and debugging; never logged with user text). */
  scored: { id: string; score: number }[];
}

interface Indexed {
  record: KnowledgeRecord;
  phrases: { text: string; weight: number }[];
}

const cache = new WeakMap<KnowledgeRecord[], Indexed[]>();

function index(records: KnowledgeRecord[]): Indexed[] {
  let idx = cache.get(records);
  if (!idx) {
    idx = records.map((record) => ({
      record,
      phrases: record.keywords
        .map((k) => normalize(k))
        .filter(Boolean)
        .map((text) => {
          const words = text.split(' ').length;
          // Two-letter tokens ("ai", "pe", "ia") are noisy, so they weigh less and need a
          // second match to count. Three-letter keywords are usually key acronyms
          // (PEP, EMA, FES, SLP, IEP, DOE) and must match on their own.
          const weight = words > 1 ? 2 + words : text.length <= 2 ? 0.75 : 1.5;
          return { text, weight };
        }),
    }));
    cache.set(records, idx);
  }
  return idx;
}

/** Light plural/suffix folding so "pods" matches "pod" and "becas" matches "beca". */
function variants(word: string): string[] {
  const out = [word];
  if (word.length > 4 && word.endsWith('es')) out.push(word.slice(0, -2));
  if (word.length > 3 && word.endsWith('s')) out.push(word.slice(0, -1));
  return out;
}

function scoreText(haystack: string, haystackWords: Set<string>, phrases: Indexed['phrases']): number {
  let score = 0;
  for (const p of phrases) {
    if (p.text.includes(' ')) {
      if ((' ' + haystack + ' ').includes(' ' + p.text + ' ')) score += p.weight;
    } else if (haystackWords.has(p.text)) {
      score += p.weight;
    }
  }
  return score;
}

export function retrieve(
  records: KnowledgeRecord[],
  question: string,
  previousQuestion = '',
  maxRecords = 3,
): RetrievalResult {
  const q = normalize(question);
  const prev = normalize(previousQuestion);
  const qWords = new Set(q.split(' ').flatMap(variants));
  const prevWords = new Set(prev.split(' ').flatMap(variants));

  const scored = index(records)
    .filter(({ record }) => !record.always)
    .map(({ record, phrases }) => {
      // The current question dominates; the previous one only helps follow-ups.
      const score = scoreText(q, qWords, phrases) + (prev ? 0.35 * scoreText(prev, prevWords, phrases) : 0);
      return { record, score };
    })
    .filter((s) => s.score >= 1)
    .sort((a, b) => b.score - a.score || a.record.id.localeCompare(b.record.id));

  const top = scored.slice(0, maxRecords);
  const always = records.filter((r) => r.always);
  return {
    records: [...always, ...top.map((s) => s.record)],
    scored: scored.map((s) => ({ id: s.record.id, score: Math.round(s.score * 100) / 100 })),
  };
}
