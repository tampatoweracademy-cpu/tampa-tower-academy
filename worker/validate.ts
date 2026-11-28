// Strict request validation for POST /api/chat.
import type { ChatMessage, Lang } from './types';

export const LIMITS = {
  maxBodyBytes: 8 * 1024,
  maxUserChars: 500,
  maxAssistantChars: 2000,
  /** History turns kept, counting both user and assistant messages, including the new question. */
  maxMessages: 12,
  /** Only this many of the most recent messages are forwarded to the model. */
  modelHistory: 6,
  maxSessionChars: 512,
} as const;

export interface ChatRequest {
  messages: ChatMessage[];
  lang?: Lang;
  session?: string;
}

export type ValidationResult =
  | { ok: true; value: ChatRequest }
  | { ok: false; status: number; error: string };

const ALLOWED_KEYS = new Set(['messages', 'lang', 'session']);
const MESSAGE_KEYS = new Set(['role', 'content']);

// Control characters other than tab/newline/carriage return.
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g;

export function cleanText(s: string): string {
  return s.replace(CONTROL_CHARS, '').replace(/\r\n?/g, '\n').trim();
}

function bad(error: string, status = 400): ValidationResult {
  return { ok: false, status, error };
}

/** Reads the body with a hard byte cap (Content-Length can be absent or wrong). */
export async function readBody(request: Request): Promise<{ ok: true; text: string } | { ok: false; status: number; error: string }> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > LIMITS.maxBodyBytes) return { ok: false, status: 413, error: 'too_large' };
  if (!request.body) return { ok: false, status: 400, error: 'empty_body' };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > LIMITS.maxBodyBytes) {
      await reader.cancel();
      return { ok: false, status: 413, error: 'too_large' };
    }
    chunks.push(value);
  }
  if (total === 0) return { ok: false, status: 400, error: 'empty_body' };
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.byteLength;
  }
  try {
    return { ok: true, text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(buf) };
  } catch {
    return { ok: false, status: 400, error: 'invalid_encoding' };
  }
}

export function validateChatPayload(raw: string): ValidationResult {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return bad('invalid_json');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return bad('invalid_payload');
  const obj = data as Record<string, unknown>;
  for (const k of Object.keys(obj)) if (!ALLOWED_KEYS.has(k)) return bad('unexpected_field');

  if (obj.lang !== undefined && obj.lang !== 'en' && obj.lang !== 'es') return bad('invalid_lang');
  if (obj.session !== undefined && (typeof obj.session !== 'string' || obj.session.length > LIMITS.maxSessionChars)) {
    return bad('invalid_session');
  }

  const msgs = obj.messages;
  if (!Array.isArray(msgs) || msgs.length === 0) return bad('messages_required');
  if (msgs.length > LIMITS.maxMessages) return bad('too_many_messages');

  const messages: ChatMessage[] = [];
  for (const m of msgs) {
    if (!m || typeof m !== 'object' || Array.isArray(m)) return bad('invalid_message');
    const mm = m as Record<string, unknown>;
    for (const k of Object.keys(mm)) if (!MESSAGE_KEYS.has(k)) return bad('unexpected_field');
    // Only "user" and "assistant" are accepted. A client can never send a "system" message.
    if (mm.role !== 'user' && mm.role !== 'assistant') return bad('invalid_role');
    if (typeof mm.content !== 'string') return bad('invalid_message');
    const content = cleanText(mm.content);
    const max = mm.role === 'user' ? LIMITS.maxUserChars : LIMITS.maxAssistantChars;
    if (content.length > max) return bad('message_too_long');
    if (content.length === 0) return bad('empty_message');
    messages.push({ role: mm.role, content });
  }
  if (messages[messages.length - 1].role !== 'user') return bad('last_message_must_be_user');

  return {
    ok: true,
    value: {
      messages,
      lang: obj.lang as Lang | undefined,
      session: obj.session as string | undefined,
    },
  };
}
