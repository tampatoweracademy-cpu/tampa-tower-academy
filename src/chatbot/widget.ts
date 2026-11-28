// Tampa Tower chat widget controller.
// Conversation state lives only in memory: it is never written to
// localStorage, cookies or the server, and disappears when the page closes.

import { browserLang, STRINGS, type Lang } from './i18n';
import { renderReply } from './render';

type Role = 'user' | 'assistant';
interface Msg { role: Role; content: string }
interface Config { enabled: boolean; turnstileSiteKey: string | null; limits: { maxUserChars: number; maxMessages: number }; contactUrl: string }

declare global {
  interface Window {
    turnstile?: {
      render(el: HTMLElement, opts: Record<string, unknown>): string;
      reset(id: string): void;
      remove(id: string): void;
    };
  }
}

const API = '/api/chat';
const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

function $(root: ParentNode, sel: string): HTMLElement {
  const el = root.querySelector(sel);
  if (!el) throw new Error(`chat widget: missing ${sel}`);
  return el as HTMLElement;
}

export function initChatWidget(root: HTMLElement): void {
  const launcher = $(root, '[data-chat-launcher]') as HTMLButtonElement;
  const panel = $(root, '[data-chat-panel]');
  const closeBtn = $(root, '[data-chat-close]') as HTMLButtonElement;
  const clearBtn = $(root, '[data-chat-clear]') as HTMLButtonElement;
  const log = $(root, '[data-chat-log]');
  const status = $(root, '[data-chat-status]');
  const form = $(root, '[data-chat-form]') as HTMLFormElement;
  const input = $(root, '[data-chat-input]') as HTMLTextAreaElement;
  const sendBtn = $(root, '[data-chat-send]') as HTMLButtonElement;
  const counter = $(root, '[data-chat-counter]');
  const tsBox = $(root, '[data-chat-turnstile]');

  let uiLang: Lang = browserLang();
  let t = STRINGS[uiLang];
  let messages: Msg[] = [];
  let config: Config | null = null;
  let busy = false;
  let session: { token: string; expiresAt: number } | null = null;
  let tsWidgetId: string | null = null;
  let tsResolve: ((token: string) => void) | null = null;
  let tsReject: ((e: Error) => void) | null = null;

  // ---- static text ----------------------------------------------------------
  function applyStrings(): void {
    launcher.setAttribute('aria-label', panel.hidden ? t.open : t.close);
    $(root, '[data-chat-title]').textContent = t.title;
    $(root, '[data-chat-subtitle]').textContent = t.subtitle;
    $(root, '[data-chat-welcome]').textContent = t.welcome;
    $(root, '[data-chat-privacy]').textContent = t.privacy;
    const contact = $(root, '[data-chat-contact]') as HTMLAnchorElement;
    contact.textContent = t.contact;
    $(root, '[data-chat-input-label]').textContent = t.inputLabel;
    input.placeholder = t.placeholder;
    $(root, '[data-chat-send-label]').textContent = t.send;
    closeBtn.setAttribute('aria-label', t.close);
    clearBtn.textContent = t.clear;
    renderSuggestions();
    updateCounter();
  }

  // Quick-question buttons under the welcome message; shown only before the first question.
  const suggestions = $(root, '[data-chat-suggestions]');
  function renderSuggestions(): void {
    suggestions.setAttribute('aria-label', t.suggestionsLabel);
    suggestions.replaceChildren(
      ...t.suggestions.map((q) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tt-chip';
        b.textContent = q;
        b.addEventListener('click', () => {
          if (busy) return;
          input.value = q;
          form.requestSubmit();
        });
        return b;
      }),
    );
    suggestions.hidden = messages.length > 0;
  }

  function maxChars(): number {
    return config?.limits.maxUserChars ?? 500;
  }

  function updateCounter(): void {
    const left = maxChars() - input.value.length;
    counter.textContent = t.charsLeft(Math.max(0, left));
    counter.classList.toggle('tt-warn', left < 50);
  }

  function announce(text: string): void {
    status.textContent = '';
    // Re-set on the next frame so screen readers announce repeated messages.
    requestAnimationFrame(() => (status.textContent = text));
  }

  // ---- open / close ---------------------------------------------------------
  function open(): void {
    panel.hidden = false;
    launcher.setAttribute('aria-expanded', 'true');
    launcher.setAttribute('aria-label', t.close);
    root.classList.add('tt-open');
    input.focus();
    void loadConfig();
  }

  function close(): void {
    panel.hidden = true;
    launcher.setAttribute('aria-expanded', 'false');
    launcher.setAttribute('aria-label', t.open);
    root.classList.remove('tt-open');
    launcher.focus();
  }

  async function loadConfig(): Promise<Config | null> {
    if (config) return config;
    try {
      const res = await fetch(`${API}/config`, { headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error(String(res.status));
      config = (await res.json()) as Config;
      input.maxLength = config.limits.maxUserChars;
      updateCounter();
      if (!config.enabled) showError(t.disabled, false);
    } catch {
      config = null;
    }
    return config;
  }

  // ---- messages -------------------------------------------------------------
  function addBubble(role: Role, text: string): HTMLElement {
    const item = document.createElement('div');
    item.className = `tt-msg tt-msg--${role === 'user' ? 'user' : 'bot'}`;
    const who = document.createElement('span');
    who.className = 'tt-sr-only';
    who.textContent = `${role === 'user' ? t.you : t.assistant}: `;
    const body = document.createElement('div');
    body.className = 'tt-msg-body';
    if (role === 'user') body.textContent = text;
    else renderReply(body, text);
    item.append(who, body);
    log.append(item);
    log.scrollTop = log.scrollHeight;
    return item;
  }

  function removeErrors(): void {
    log.querySelectorAll('.tt-msg--error').forEach((el) => el.remove());
  }

  function showError(text: string, canRetry = true): void {
    removeErrors();
    const item = document.createElement('div');
    item.className = 'tt-msg tt-msg--error';
    item.setAttribute('role', 'alert');
    const p = document.createElement('p');
    p.textContent = text;
    item.append(p);
    if (canRetry) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tt-retry';
      btn.textContent = t.retry;
      btn.addEventListener('click', () => {
        item.remove();
        void send();
      });
      item.append(btn);
    }
    log.append(item);
    log.scrollTop = log.scrollHeight;
  }

  function setBusy(b: boolean): void {
    busy = b;
    sendBtn.disabled = b;
    root.classList.toggle('tt-busy', b);
    log.setAttribute('aria-busy', String(b));
    const typing = $(root, '[data-chat-typing]');
    typing.hidden = !b;
    typing.textContent = t.thinking;
    if (b) announce(t.thinking);
  }

  // ---- Turnstile ------------------------------------------------------------
  function loadTurnstileScript(): Promise<void> {
    if (window.turnstile) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = TURNSTILE_SRC;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('turnstile_load'));
      document.head.append(s);
    });
  }

  async function getTurnstileToken(siteKey: string): Promise<string> {
    await loadTurnstileScript();
    const ts = window.turnstile!;
    return new Promise<string>((resolve, reject) => {
      tsResolve = resolve;
      tsReject = reject;
      // Show the box only while a check may need the visitor; hide it again on success.
      tsBox.hidden = false;
      if (tsWidgetId) {
        ts.reset(tsWidgetId);
        return;
      }
      tsWidgetId = ts.render(tsBox, {
        sitekey: siteKey,
        appearance: 'interaction-only',
        size: 'flexible',
        language: uiLang,
        callback: (token: string) => {
          setTimeout(() => (tsBox.hidden = true), 800);
          tsResolve?.(token);
        },
        'error-callback': () => tsReject?.(new Error('turnstile')),
        'expired-callback': () => undefined,
      });
    });
  }

  async function ensureSession(): Promise<boolean> {
    const cfg = await loadConfig();
    if (!cfg?.turnstileSiteKey) return true; // Turnstile not configured
    const now = Math.floor(Date.now() / 1000);
    if (session && session.expiresAt - now > 60) return true;
    announce(t.verifying);
    const token = await getTurnstileToken(cfg.turnstileSiteKey);
    const res = await fetch(`${API}/session`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ turnstileToken: token }),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { session: string; expiresAt: number };
    session = { token: data.session, expiresAt: data.expiresAt };
    return true;
  }

  // ---- send -----------------------------------------------------------------
  async function send(retried = false): Promise<void> {
    if (busy || messages.length === 0) return;
    removeErrors();
    setBusy(true);
    try {
      if (!(await ensureSession())) {
        showError(t.error);
        return;
      }
      const max = config?.limits.maxMessages ?? 12;
      let payload = messages.slice(-max);
      // The server requires the history to start with a user turn after trimming.
      while (payload.length && payload[0].role !== 'user') payload = payload.slice(1);
      const body: Record<string, unknown> = { messages: payload, lang: uiLang };
      if (session) body.session = session.token;

      let res: Response;
      try {
        res = await fetch(API, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify(body),
        });
      } catch {
        showError(t.network);
        return;
      }

      let data: { reply?: string; lang?: Lang; redact?: boolean; message?: string; error?: string } = {};
      try {
        data = await res.json();
      } catch {
        /* non-JSON error page */
      }

      if (res.status === 401 && data.error === 'session' && !retried) {
        session = null;
        setBusy(false);
        await send(true);
        return;
      }
      if (!res.ok || typeof data.reply !== 'string') {
        // Server messages are fixed, generic strings; still rendered as text only.
        showError(typeof data.message === 'string' ? data.message : t.error, res.status !== 400);
        return;
      }

      if (data.redact) {
        // Drop what the visitor typed from memory and from the screen.
        const lastUser = messages.length - 1;
        messages[lastUser] = { role: 'user', content: t.removed };
        const bubbles = log.querySelectorAll('.tt-msg--user .tt-msg-body');
        const lastBubble = bubbles[bubbles.length - 1];
        if (lastBubble) lastBubble.textContent = t.removed;
      }
      if ((data.lang === 'en' || data.lang === 'es') && data.lang !== uiLang) {
        uiLang = data.lang;
        t = STRINGS[uiLang];
        applyStrings();
      }
      messages.push({ role: 'assistant', content: data.reply });
      // The log has role="log", so screen readers announce the new reply themselves.
      addBubble('assistant', data.reply);
      status.textContent = '';
    } catch {
      showError(t.error);
    } finally {
      setBusy(false);
    }
  }

  // ---- events ---------------------------------------------------------------
  launcher.addEventListener('click', () => (panel.hidden ? open() : close()));
  closeBtn.addEventListener('click', close);

  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !panel.hidden) {
      e.preventDefault();
      close();
    }
  });

  clearBtn.addEventListener('click', () => {
    messages = [];
    log.querySelectorAll('.tt-msg:not(.tt-welcome)').forEach((el) => el.remove());
    suggestions.hidden = false;
    input.value = '';
    updateCounter();
    announce(t.cleared);
    input.focus();
  });

  input.addEventListener('input', updateCounter);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (busy) return;
    const text = input.value.trim();
    if (!text || text.length > maxChars()) return;
    if (config && !config.enabled) {
      showError(t.disabled, false);
      return;
    }
    messages.push({ role: 'user', content: text });
    suggestions.hidden = true;
    addBubble('user', text);
    input.value = '';
    updateCounter();
    void send();
  });

  applyStrings();
  root.hidden = false;
}

const root = document.getElementById('tt-chat');
if (root) initChatWidget(root);
