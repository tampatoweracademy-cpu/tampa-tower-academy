// Builds the model input: server-side system prompt + retrieved knowledge + recent history.
import { CONTACT_URL, SYSTEM_PROMPT_TEMPLATE, TRUSTED_LINKS } from './generated/content';
import type { ChatMessage, KnowledgeRecord, Lang } from './types';

/** Marker embedded in the hidden prompt. If it ever appears in output, the reply is blocked. */
export const PROMPT_CANARY = 'TT-7Q2M-CANARY';

/** Neutralize anything in data that could be read as closing the <knowledge> block. */
function escapeData(s: string): string {
  return s.replace(/<\/?\s*knowledge\s*>/gi, '').replace(/\{\{/g, '{ {');
}

export function formatKnowledge(records: KnowledgeRecord[]): string {
  if (records.length === 0) return '(no approved knowledge matched this question)';
  return records
    .map((r) => {
      const qual =
        r.status === 'conditional'
          ? ' [conditional: keep the "may / subject to" wording]'
          : r.status === 'external_verification_required'
            ? ' [depends on outside verification: tell the visitor to confirm with the official source]'
            : r.status === 'unknown'
              ? ' [no confirmed details: refer to the contact page]'
              : '';
      return `## ${escapeData(r.title)}${qual}\n${escapeData(r.content)}`;
    })
    .join('\n\n');
}

/** 'auto' = the text gave no clear signal; the model mirrors the visitor's language itself. */
export type ReplyLanguage = Lang | 'auto';

const LANGUAGE_NAME: Record<ReplyLanguage, string> = {
  en: 'English',
  es: 'Spanish (español)',
  auto: "the same language as the visitor's last message (Spanish if it is in Spanish, otherwise English)",
};

export function buildSystemPrompt(records: KnowledgeRecord[], lang: ReplyLanguage): string {
  const links = TRUSTED_LINKS.map((l) => `  - ${l.url} (${l.label})`).join('\n');
  return SYSTEM_PROMPT_TEMPLATE.replace('{{LANGUAGE}}', LANGUAGE_NAME[lang])
    .replace('{{CONTACT_URL}}', CONTACT_URL)
    .replace('{{TRUSTED_LINKS}}', links)
    .replace('{{CANARY}}', PROMPT_CANARY)
    .replace('{{KNOWLEDGE}}', formatKnowledge(records));
}

export function buildModelMessages(
  records: KnowledgeRecord[],
  lang: ReplyLanguage,
  history: ChatMessage[],
): { role: 'system' | 'user' | 'assistant'; content: string }[] {
  const reminder =
    lang === 'es'
      ? 'Responde en español. Usa solo el conocimiento aprobado.'
      : lang === 'en'
        ? 'Reply in English. Use only the approved knowledge.'
        : 'Reply in the same language as my message above (Spanish or English). Use only the approved knowledge. / Responde en el mismo idioma de mi mensaje.';
  const msgs = history.map((m) => ({ role: m.role, content: m.content }));
  // A short reminder appended to the final user turn helps small models keep the language
  // and grounding rule; it is clearly separated from what the visitor wrote.
  const last = msgs[msgs.length - 1];
  last.content = `${last.content}\n\n(${reminder})`;
  return [{ role: 'system', content: buildSystemPrompt(records, lang) }, ...msgs];
}
