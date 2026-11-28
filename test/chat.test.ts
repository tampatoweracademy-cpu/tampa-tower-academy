// End-to-end handler behavior with Workers AI mocked: English, Spanish,
// scholarship grounding, rate limits, model failure, Turnstile sessions.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleSession } from '../worker/chat';
import { createSession, verifySession } from '../worker/session';
import { allowLimiter, ask, call, chatRequest, denyLimiter, makeEnv, sentMessages } from './helpers';

afterEach(() => vi.useRealTimers());

describe('English and Spanish', () => {
  it('answers in English with an English instruction and grounded knowledge', async () => {
    const { env, run } = makeEnv({}, { response: 'Tampa Tower is a curriculum and educational service provider, not a private school.' });
    const { res, data } = await call(env, chatRequest(ask('What is Tampa Tower?')));
    expect(res.status).toBe(200);
    expect(data.lang).toBe('en');
    expect(data.reply).toMatch(/not a private school/);
    const [model, input] = run.mock.calls[0] as any;
    expect(model).toBe('@cf/meta/llama-4-scout-17b-16e-instruct');
    expect(input.max_tokens).toBeLessThanOrEqual(400);
    const system = sentMessages(run)[0].content;
    expect(system).toMatch(/Reply in English/);
    expect(system).toMatch(/NOT a private school/);
  });

  it('answers in Spanish when the visitor writes in Spanish, even with an English browser', async () => {
    const { env, run } = makeEnv({}, { response: 'Sí, puede haber apoyo en español.' });
    const { data } = await call(env, chatRequest(ask('¿Puedo recibir ayuda en español?', { lang: 'en' })));
    expect(data.lang).toBe('es');
    const msgs = sentMessages(run);
    expect(msgs[0].content).toMatch(/Reply in Spanish/);
    expect(msgs[0].content).toMatch(/English is the primary language of instruction/);
    expect(msgs[msgs.length - 1].content).toMatch(/Responde en español/);
  });

  it('answers a short Spanish question in Spanish even with an English browser ("Dan almuerzo?")', async () => {
    const { env, run } = makeEnv({}, { response: 'Las familias generalmente proporcionan comidas, meriendas y agua.' });
    const { data } = await call(env, chatRequest(ask('Dan almuerzo?', { lang: 'en' })));
    expect(data.lang).toBe('es');
    expect(sentMessages(run)[0].content).toMatch(/Reply in Spanish/);
  });

  it('when the language is unclear, tells the model to mirror the visitor and reports the reply language', async () => {
    const { env, run } = makeEnv({}, { response: 'Sí, Tampa Tower acepta fondos de PEP como forma de pago.' });
    const { data } = await call(env, chatRequest(ask('PEP?', { lang: 'en' })));
    const msgs = sentMessages(run);
    expect(msgs[0].content).toMatch(/Reply in the same language as the visitor's last message/);
    expect(msgs[msgs.length - 1].content).toMatch(/Reply in the same language as my message above/);
    expect(data.lang).toBe('es');
  });

  it('accepts the OpenAI-style response shape some models return', async () => {
    const { env } = makeEnv({}, { choices: [{ message: { content: 'Hello!' } }] });
    const { data } = await call(env, chatRequest(ask('hi there')));
    expect(data.reply).toBe('Hello!');
  });

  it('falls back to the contact message when the model returns nothing', async () => {
    const { env } = makeEnv({}, { response: '   ' });
    const { data } = await call(env, chatRequest(ask('What is Tampa Tower?')));
    expect(data.reply).toMatch(/https:\/\/www\.tampatower\.org\/contact\//);
  });
});

describe('scholarship questions are grounded in qualified knowledge', () => {
  it.each([
    ['¿Aceptan PEP y beca de habilidades únicas?', /does not administer scholarships/],
    ['Can I use PEP to pay rent?', /no assumption that shared operating costs such as rent qualify/],
    ['Can you submit my scholarship application?', /submit their own applications/],
    ['Does your assessment satisfy annual PEP requirements?', /do not necessarily satisfy/],
  ])('%s', async (q, mustBeInContext) => {
    const { env, run } = makeEnv();
    await call(env, chatRequest(ask(q)));
    const system = sentMessages(run)[0].content;
    expect(system).toMatch(mustBeInContext);
    expect(system).toContain('https://www.stepupforstudents.org/');
  });

  it.each([
    ['Tampa Tower states that it is affiliated with FES-UA.', 'en', 'Do you work with UA?'],
    ['Tampa Tower has a relationship with FES-UA, but I do not have details.', 'en', 'Do you work with UA?'],
    ['We are partnered with Step Up For Students.', 'en', 'Do you work with Step Up?'],
    ['Tampa Tower está afiliada a la beca PEP.', 'es', '¿Trabajan con PEP?'],
  ])('replaces an "affiliated" scholarship reply with the accepts-as-payment answer: %s', async (bad, lang, q) => {
    const { env } = makeEnv({}, { response: bad });
    const { data } = await call(env, chatRequest(ask(q)));
    expect(data.lang).toBe(lang);
    expect(data.reply).toMatch(lang === 'en' ? /accepts PEP and FES-UA .* as payment/ : /acepta fondos de las becas PEP y FES-UA/);
    expect(data.reply).toMatch(lang === 'en' ? /not affiliated/ : /no está afiliada/);
  });

  it('keeps correct scholarship replies untouched', async () => {
    const good = 'Yes, Tampa Tower accepts FES-UA scholarship funds as payment for eligible services. It is not affiliated with Step Up For Students.';
    const { env } = makeEnv({}, { response: good });
    const { data } = await call(env, chatRequest(ask('Do you work with UA?')));
    expect(data.reply).toBe(good);
  });

  it('the scholarship records and prompt describe funds as accepted payment, never affiliation', async () => {
    const { env, run } = makeEnv();
    await call(env, chatRequest(ask('Do you work with UA?')));
    const system = sentMessages(run)[0].content;
    expect(system).toMatch(/accepts PEP .* and FES-UA .* as a form of payment/);
    expect(system).toMatch(/Never say Tampa Tower is affiliated, partnered, associated/);
  });

  it('sends only the retrieved records, not the whole knowledge base', async () => {
    const { env, run } = makeEnv();
    await call(env, chatRequest(ask('How much is tuition?')));
    const system = sentMessages(run)[0].content;
    expect((system.match(/^## /gm) ?? []).length).toBeLessThanOrEqual(4);
    expect(system).not.toMatch(/Behavior and discipline/);
  });

  it('limits history forwarded to the model', async () => {
    const { env, run } = makeEnv();
    const messages = Array.from({ length: 11 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}` }));
    await call(env, chatRequest({ messages }));
    const sent = sentMessages(run);
    // At most 6 history messages, and the first one after the system prompt is from the user.
    expect(sent.length).toBeLessThanOrEqual(1 + 6);
    expect(sent[1].role).toBe('user');
    expect(sent[sent.length - 1].content).toMatch(/^m10/);
  });
});

describe('abuse protection and failures', () => {
  it('returns 429 when the visitor is rate limited, without calling the model', async () => {
    const { env, run } = makeEnv({ CHAT_RATE_LIMITER: denyLimiter() });
    const { res, data } = await call(env, chatRequest(ask('What is Tampa Tower?')));
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('60');
    expect(data.message).toMatch(/wait a minute/);
    expect(run).not.toHaveBeenCalled();
  });

  it('keys the per-visitor limit by IP when there is no session', async () => {
    const limiter = allowLimiter();
    const { env } = makeEnv({ CHAT_RATE_LIMITER: limiter });
    await call(env, chatRequest(ask('hello')));
    expect(limiter.limit).toHaveBeenCalledWith({ key: 'ip:203.0.113.7' });
  });

  it('returns 503 when the global cost ceiling is reached', async () => {
    const { env, run } = makeEnv({ CHAT_GLOBAL_LIMITER: denyLimiter() });
    const { res } = await call(env, chatRequest(ask('What is Tampa Tower?')));
    expect(res.status).toBe(503);
    expect(run).not.toHaveBeenCalled();
  });

  it('returns a generic 502 when the model throws, without leaking details', async () => {
    const { env } = makeEnv();
    (env.AI.run as any).mockRejectedValueOnce(new Error('AiError: 3036: account daily limit exceeded (internal id 98765)'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { res, text } = await call(env, chatRequest(ask('What is Tampa Tower?')));
    expect(res.status).toBe(502);
    expect(text).not.toMatch(/3036|98765|AiError/);
    // The log records the failure but never the visitor's question.
    expect(JSON.stringify(spy.mock.calls)).not.toContain('What is Tampa Tower?');
    spy.mockRestore();
  });

  it('times out a hung model call', async () => {
    vi.useFakeTimers();
    const { env } = makeEnv();
    (env.AI.run as any).mockImplementationOnce(() => new Promise(() => {}));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const pending = call(env, chatRequest(ask('What is Tampa Tower?')));
    await vi.advanceTimersByTimeAsync(21_000);
    const { res } = await pending;
    expect(res.status).toBe(502);
    spy.mockRestore();
  });

  it('kill switch: CHAT_ENABLED=false returns 503', async () => {
    const { env, run } = makeEnv({ CHAT_ENABLED: 'false' });
    const { res } = await call(env, chatRequest(ask('hello')));
    expect(res.status).toBe(503);
    expect(run).not.toHaveBeenCalled();
  });

  it('fails closed when Turnstile is required but secrets are missing', async () => {
    const { env, run } = makeEnv({ REQUIRE_TURNSTILE: 'true', TURNSTILE_SITE_KEY: 'site' });
    const { res } = await call(env, chatRequest(ask('hello')));
    expect(res.status).toBe(503);
    expect(run).not.toHaveBeenCalled();
  });
});

describe('Turnstile sessions', () => {
  const secrets = { TURNSTILE_SITE_KEY: '1x00000000000000000000AA', TURNSTILE_SECRET_KEY: 'test-secret', SESSION_SIGNING_KEY: 'k'.repeat(32) };

  it('config exposes only the public site key', async () => {
    const { env } = makeEnv(secrets);
    const { data, text } = await call(env, chatRequest(null, { method: 'GET', path: '/api/chat/config' }));
    expect(data.turnstileSiteKey).toBe(secrets.TURNSTILE_SITE_KEY);
    expect(text).not.toContain('test-secret');
    expect(text).not.toContain(secrets.SESSION_SIGNING_KEY);
  });

  it('requires a valid session when Turnstile is configured', async () => {
    const { env, run } = makeEnv(secrets);
    const none = await call(env, chatRequest(ask('hello')));
    expect(none.res.status).toBe(401);
    const forged = await call(env, chatRequest(ask('hello', { session: 'abcdefghijklmnopqrstuv.9999999999.AAAA' })));
    expect(forged.res.status).toBe(401);
    expect(run).not.toHaveBeenCalled();

    const { token } = await createSession(secrets.SESSION_SIGNING_KEY);
    const limiter = allowLimiter();
    env.CHAT_RATE_LIMITER = limiter;
    const ok = await call(env, chatRequest(ask('hello', { session: token })));
    expect(ok.res.status).toBe(200);
    expect(limiter.limit.mock.calls[0][0].key).toMatch(/^s:/);
  });

  it('rejects expired and tampered sessions', async () => {
    const key = secrets.SESSION_SIGNING_KEY;
    const { token } = await createSession(key, 1_000);
    expect(await verifySession(key, token, 1_000)).toBeTruthy();
    expect(await verifySession(key, token, 1_000 + 31 * 60)).toBeNull();
    expect(await verifySession('other-key', token, 1_000)).toBeNull();
    const [id, , sig] = token.split('.');
    expect(await verifySession(key, `${id}.${1_000 + 29 * 60}.${sig}`, 1_000)).toBeNull();
  });

  it('issues a session only after siteverify succeeds', async () => {
    const { env } = makeEnv(secrets);
    const good = vi.fn(async () => new Response(JSON.stringify({ success: true })));
    const bad = vi.fn(async () => new Response(JSON.stringify({ success: false, 'error-codes': ['invalid-input-response'] })));
    const req = () => chatRequest({ turnstileToken: 'tok' }, { path: '/api/chat/session' });

    const ok = await handleSession(req(), env, good as unknown as typeof fetch);
    const okData: any = await ok.json();
    expect(ok.status).toBe(200);
    expect(await verifySession(secrets.SESSION_SIGNING_KEY, okData.session)).toBeTruthy();
    const sent = JSON.parse((good.mock.calls[0] as any)[1].body);
    expect(sent).toMatchObject({ secret: 'test-secret', response: 'tok', remoteip: '203.0.113.7' });

    expect((await handleSession(req(), env, bad as unknown as typeof fetch)).status).toBe(401);
  });
});
