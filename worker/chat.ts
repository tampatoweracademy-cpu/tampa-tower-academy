// /api/chat, /api/chat/session and /api/chat/config handlers.
import { CONTACT_URL, KNOWLEDGE, KB_VERSION, SYSTEM_PROMPT_TEMPLATE, TRUSTED_LINKS } from './generated/content';
import { containsSensitiveData, isExfiltrationAttempt, leaksPrompt, misstatesScholarshipRelationship, sanitizeOutput } from './guard';
import { CANNED, ERRORS } from './messages';
import { buildModelMessages, PROMPT_CANARY } from './prompt';
import { retrieve } from './retrieve';
import { createSession, turnstileEnabled, turnstileMisconfigured, verifySession, verifyTurnstile } from './session';
import { detectLanguage, detectLanguageDetailed } from './text';
import type { ChatMessage, Env, Lang } from './types';
import { LIMITS, readBody, validateChatPayload } from './validate';

export const AI_TIMEOUT_MS = 20_000;

/** Wording the assistant is meant to repeat (approved answers, fixed replies); never a "leak". */
const PUBLIC_TEXT = [
  ...KNOWLEDGE.map((r) => r.content),
  ...Object.values(CANNED).flatMap((m) => [m.en, m.es]),
].join('\n');
export const MAX_OUTPUT_TOKENS = 350;

const SECURITY_HEADERS: Record<string, string> = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
};

export function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...SECURITY_HEADERS, ...extra } });
}

function errorResponse(code: keyof typeof ERRORS, status: number, lang: Lang = 'en', extra: Record<string, string> = {}): Response {
  return json({ error: code, message: ERRORS[code][lang] }, status, extra);
}

/** Same-origin check. Browsers send Origin on POST; requests from other sites are rejected. */
export function originAllowed(request: Request, env: Env): boolean {
  const origin = request.headers.get('origin');
  const self = new URL(request.url).origin;
  if (!origin) {
    // Non-browser clients omit Origin. Sec-Fetch-Site, when present, must not be cross-site.
    const site = request.headers.get('sec-fetch-site');
    return !site || site === 'same-origin' || site === 'none';
  }
  if (origin === self) return true;
  const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return allowed.includes(origin);
}

function clientIp(request: Request): string {
  return request.headers.get('cf-connecting-ip') ?? 'unknown';
}

function requireJson(request: Request): boolean {
  const ct = (request.headers.get('content-type') ?? '').toLowerCase();
  return ct === 'application/json' || ct.startsWith('application/json;');
}

/** Pulls the text out of the various response shapes Workers AI text models return. */
export function extractText(result: unknown): string {
  if (typeof result === 'string') return result;
  if (result && typeof result === 'object') {
    const r = result as Record<string, unknown>;
    if (typeof r.response === 'string') return r.response;
    if (r.response && typeof r.response === 'object') return JSON.stringify(r.response);
    const choices = r.choices as { message?: { content?: unknown } }[] | undefined;
    const c = choices?.[0]?.message?.content;
    if (typeof c === 'string') return c;
  }
  return '';
}

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    t = setTimeout(() => reject(new Error('timeout')), ms);
  });
  try {
    return await Promise.race([p, timeout]);
  } finally {
    if (t !== undefined) clearTimeout(t);
  }
}

// ---- GET /api/chat/config -----------------------------------------------------

export function handleConfig(env: Env): Response {
  const enabled = env.CHAT_ENABLED !== 'false' && !turnstileMisconfigured(env);
  return json(
    {
      enabled,
      turnstileSiteKey: turnstileEnabled(env) ? env.TURNSTILE_SITE_KEY : null,
      limits: { maxUserChars: LIMITS.maxUserChars, maxMessages: LIMITS.maxMessages },
      contactUrl: CONTACT_URL,
    },
    200,
    { 'cache-control': 'public, max-age=300' },
  );
}

// ---- POST /api/chat/session ---------------------------------------------------

export async function handleSession(request: Request, env: Env, fetcher: typeof fetch = fetch): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { allow: 'POST' });
  if (!originAllowed(request, env)) return json({ error: 'forbidden' }, 403);
  if (!requireJson(request)) return json({ error: 'unsupported_media_type' }, 415);
  if (!turnstileEnabled(env)) return json({ error: 'not_configured' }, 404);

  if (env.CHAT_RATE_LIMITER) {
    const { success } = await env.CHAT_RATE_LIMITER.limit({ key: `session:${clientIp(request)}` });
    if (!success) return errorResponse('rate_limited', 429, 'en', { 'retry-after': '60' });
  }

  const body = await readBody(request);
  if (!body.ok) return json({ error: body.error }, body.status);
  let token: unknown;
  try {
    const data = JSON.parse(body.text) as Record<string, unknown>;
    if (!data || typeof data !== 'object' || Object.keys(data).some((k) => k !== 'turnstileToken')) {
      return json({ error: 'invalid_payload' }, 400);
    }
    token = data.turnstileToken;
  } catch {
    return json({ error: 'invalid_json' }, 400);
  }
  if (typeof token !== 'string') return json({ error: 'invalid_payload' }, 400);

  const ok = await verifyTurnstile(env.TURNSTILE_SECRET_KEY!, token, request.headers.get('cf-connecting-ip'), fetcher);
  if (!ok) return errorResponse('session', 401);
  const session = await createSession(env.SESSION_SIGNING_KEY!);
  return json({ session: session.token, expiresAt: session.expiresAt });
}

// ---- POST /api/chat -----------------------------------------------------------

export async function handleChat(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { allow: 'POST' });
  if (env.CHAT_ENABLED === 'false') return errorResponse('unavailable', 503);
  if (turnstileMisconfigured(env)) return errorResponse('unavailable', 503);
  if (!originAllowed(request, env)) return json({ error: 'forbidden' }, 403);
  if (!requireJson(request)) return json({ error: 'unsupported_media_type' }, 415);

  const body = await readBody(request);
  if (!body.ok) return json({ error: body.error, message: ERRORS.invalid.en }, body.status);
  const parsed = validateChatPayload(body.text);
  if (!parsed.ok) return json({ error: parsed.error, message: ERRORS.invalid.en }, parsed.status);
  const { messages, session } = parsed.value;

  const question = messages[messages.length - 1].content;
  // `lang` is the best guess (used for fixed replies); when the question itself gave no clear
  // signal, the model is told to mirror the visitor's language, and `lang` is re-read from its reply.
  const detected = detectLanguageDetailed(question, parsed.value.lang);
  let lang: Lang = detected.lang;

  // Human verification (Turnstile session) when configured.
  let limiterKey = `ip:${clientIp(request)}`;
  if (turnstileEnabled(env)) {
    const sessionId = session ? await verifySession(env.SESSION_SIGNING_KEY!, session) : null;
    if (!sessionId) return errorResponse('session', 401, lang);
    limiterKey = `s:${sessionId}`;
  }

  // Rate limits: per visitor, then a global ceiling that caps model spend.
  if (env.CHAT_RATE_LIMITER) {
    const { success } = await env.CHAT_RATE_LIMITER.limit({ key: limiterKey });
    if (!success) return errorResponse('rate_limited', 429, lang, { 'retry-after': '60' });
  }

  // Deterministic guardrails (no model call, no cost).
  if (containsSensitiveData(question)) {
    return json({ reply: CANNED.sensitive[lang], lang, redact: true });
  }
  if (isExfiltrationAttempt(question)) {
    return json({ reply: CANNED.exfiltration[lang], lang });
  }

  if (env.CHAT_GLOBAL_LIMITER) {
    const { success } = await env.CHAT_GLOBAL_LIMITER.limit({ key: 'global' });
    if (!success) return errorResponse('busy', 503, lang, { 'retry-after': '60' });
  }

  // Never forward earlier messages that contained sensitive data.
  const history: ChatMessage[] = messages
    .slice(-LIMITS.modelHistory)
    .filter((m, i, arr) => i === arr.length - 1 || !containsSensitiveData(m.content));
  // Chat models expect the conversation (after the system message) to start with a user turn.
  while (history.length > 1 && history[0].role !== 'user') history.shift();
  const previousQuestion = [...messages].reverse().find((m, i) => i > 0 && m.role === 'user')?.content ?? '';
  const { records } = retrieve(KNOWLEDGE, question, previousQuestion);

  let text: string;
  try {
    const result = await withTimeout(
      env.AI.run(env.CHAT_MODEL, {
        messages: buildModelMessages(records, detected.confident ? lang : 'auto', history),
        max_tokens: MAX_OUTPUT_TOKENS,
        temperature: 0.2,
      }),
      AI_TIMEOUT_MS,
    );
    text = extractText(result);
    if (!detected.confident) lang = detectLanguage(text, lang);
  } catch (err) {
    // Log only the failure type, never conversation content.
    console.error('chat: model call failed', { kb: KB_VERSION, error: err instanceof Error ? err.message.slice(0, 120) : 'unknown' });
    return errorResponse('unavailable', 502, lang);
  }

  if (leaksPrompt(text, PROMPT_CANARY, SYSTEM_PROMPT_TEMPLATE, PUBLIC_TEXT)) {
    return json({ reply: CANNED.leak[lang], lang });
  }
  const reply = sanitizeOutput(text, TRUSTED_LINKS, CONTACT_URL);
  // Tampa Tower only accepts scholarship funds as payment; never let a reply call it affiliated.
  if (misstatesScholarshipRelationship(reply)) {
    return json({ reply: CANNED.scholarship[lang], lang });
  }
  return json({ reply: reply || CANNED.empty[lang], lang });
}
