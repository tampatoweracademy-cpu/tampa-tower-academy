import { vi } from 'vitest';
import worker from '../worker/index';
import type { Env, RateLimiter } from '../worker/types';

export const ORIGIN = 'https://www.tampatower.org';

export function allowLimiter(): RateLimiter & { limit: ReturnType<typeof vi.fn> } {
  return { limit: vi.fn(async () => ({ success: true })) };
}

export function denyLimiter(): RateLimiter & { limit: ReturnType<typeof vi.fn> } {
  return { limit: vi.fn(async () => ({ success: false })) };
}

export function makeEnv(overrides: Partial<Env> = {}, reply: unknown = { response: 'Hello from the model.' }) {
  const run = vi.fn(async () => reply);
  const env: Env = {
    AI: { run },
    ASSETS: { fetch: vi.fn(async () => new Response('<html>asset</html>', { headers: { 'content-type': 'text/html' } })) },
    CHAT_RATE_LIMITER: allowLimiter(),
    CHAT_GLOBAL_LIMITER: allowLimiter(),
    CHAT_MODEL: '@cf/meta/llama-4-scout-17b-16e-instruct',
    CHAT_ENABLED: 'true',
    ALLOWED_ORIGINS: 'https://www.tampatower.org,https://tampatower.org',
    TURNSTILE_SITE_KEY: '',
    REQUIRE_TURNSTILE: 'false',
    ...overrides,
  };
  return { env, run };
}

export function chatRequest(
  body: unknown,
  init: { method?: string; headers?: Record<string, string>; raw?: string; path?: string } = {},
): Request {
  const method = init.method ?? 'POST';
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    origin: ORIGIN,
    'cf-connecting-ip': '203.0.113.7',
    ...init.headers,
  };
  const hasBody = method !== 'GET' && method !== 'HEAD';
  return new Request(`${ORIGIN}${init.path ?? '/api/chat'}`, {
    method,
    headers,
    body: hasBody ? (init.raw ?? JSON.stringify(body)) : undefined,
  });
}

export function ask(text: string, extra: Record<string, unknown> = {}) {
  return { messages: [{ role: 'user', content: text }], ...extra };
}

export async function call(env: Env, req: Request) {
  const res = await worker.fetch(req, env);
  const text = await res.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { res, data, text };
}

/** Extracts the messages array the Worker sent to Workers AI on its first call. */
export function sentMessages(run: ReturnType<typeof vi.fn>): { role: string; content: string }[] {
  const call0 = run.mock.calls[0] as unknown as [string, { messages: { role: string; content: string }[] }];
  return call0[1].messages;
}
