// Shared types for the chatbot Worker.

export type Lang = 'en' | 'es';

export interface KnowledgeRecord {
  id: string;
  title: string;
  status: 'owner_confirmed' | 'conditional' | 'external_verification_required' | 'unknown';
  always: boolean;
  keywords: string[];
  content: string;
  last_reviewed: string;
}

export interface TrustedLink {
  url: string;
  label: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

/** Minimal shape of the Workers AI binding used here. */
export interface AiBinding {
  run(model: string, inputs: Record<string, unknown>, options?: Record<string, unknown>): Promise<unknown>;
}

/** Workers Rate Limiting binding. */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  AI: AiBinding;
  ASSETS: AssetsBinding;
  /** Per-visitor limiter (keyed by chat session, or by IP before a session exists). */
  CHAT_RATE_LIMITER?: RateLimiter;
  /** Site-wide limiter: a hard ceiling on model calls per minute, for cost control. */
  CHAT_GLOBAL_LIMITER?: RateLimiter;

  // vars (wrangler.jsonc)
  CHAT_MODEL: string;
  CHAT_ENABLED?: string; // "false" turns the API off (kill switch)
  ALLOWED_ORIGINS?: string; // comma-separated
  TURNSTILE_SITE_KEY?: string; // public
  REQUIRE_TURNSTILE?: string; // "true" = fail closed if secrets are missing

  // secrets (wrangler secret put / .dev.vars)
  TURNSTILE_SECRET_KEY?: string;
  SESSION_SIGNING_KEY?: string;
}
