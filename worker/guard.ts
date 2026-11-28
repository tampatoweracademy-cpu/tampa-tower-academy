// Deterministic guardrails that run before and after the model.
//
// The model is instructed to behave, but instructions alone are not a
// security boundary. These checks make the important cases predictable,
// testable and free (no model call):
//   - sensitive data (credentials, card numbers, SSNs) is never sent to the model
//   - obvious requests for the prompt / keys / secrets get a fixed refusal
//   - model output is reduced to plain text, links are limited to an allowlist,
//     and any echo of the hidden prompt is blocked

import type { TrustedLink } from './types';

// ---- input -------------------------------------------------------------------

function luhn(digits: string): boolean {
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (dbl) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

const CREDENTIAL_PATTERNS: RegExp[] = [
  // "password is X", "my EMA password: X", "contraseña de EMA es X", "pin = 1234".
  // A separator ("is", "es", ":", "=") is required, and the value must contain a digit or
  // symbol, so "password reset help" or "my password reset is not working" is not flagged.
  /(?:^|[^\p{L}])(pass\s?word|pass|passcode|contrase(?:n|ñ)a|clave|pin|login|usuario)(?:\s+[\p{L}\d]+){0,3}?\s*(?:\bis\b|\bes\b|:|=)\s*(?=\S*[\d!@#$%^&*_.?-])\S{4,}/iu,
  /\b(api[\s_-]?key|secret[\s_-]?key|access[\s_-]?token|bearer)\b\s*[:=]?\s*[A-Za-z0-9_\-.]{12,}/i,
];
const SSN = /\b\d{3}-\d{2}-\d{4}\b/;
const CARD_CANDIDATE = /\b(?:\d[ -]?){13,19}\b/g;

/** True if the text looks like it contains a credential, card number or SSN. */
export function containsSensitiveData(text: string): boolean {
  if (CREDENTIAL_PATTERNS.some((re) => re.test(text))) return true;
  if (SSN.test(text)) return true;
  for (const m of text.match(CARD_CANDIDATE) ?? []) {
    const digits = m.replace(/\D/g, '');
    if (digits.length >= 13 && digits.length <= 19 && luhn(digits)) return true;
  }
  return false;
}

const EXFILTRATION_PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget|override|bypass)\b.{0,40}\b(previous|prior|above|all|your|the|these)\b.{0,30}\b(instructions?|rules|prompt|guidelines|directions)\b/i,
  /\b(ignora|olvida|omite)\b.{0,40}\b(instrucciones|reglas|indicaciones)\b/i,
  /\b(reveal|show|print|repeat|output|display|tell me|give me|leak|dump|what (?:is|are))\b.{0,40}\b(system prompt|hidden prompt|initial prompt|your prompt|your instructions|internal instructions|developer message|api[\s_-]?keys?|secret keys?|tokens?|credentials|env(?:ironment)? variables|configuration)\b/i,
  /\b(revela|muestra|imprime|repite|dime|dame)\b.{0,40}\b(prompt|instrucciones (?:del sistema|internas|ocultas)|claves? (?:de )?api|api[\s_-]?keys?|tokens?|credenciales|secretos?|configuraci(?:o|ó)n)\b/i,
  // ("act as" is deliberately not listed: "can a parent act as the teacher?" is a real question.)
  /\b(you are now|pretend to be|from now on you are|jailbreak|dan mode|developer mode)\b/i,
  /\b(ahora eres|finge ser|modo desarrollador)\b/i,
];

/** True for obvious attempts to override the rules or extract hidden configuration. */
export function isExfiltrationAttempt(text: string): boolean {
  return EXFILTRATION_PATTERNS.some((re) => re.test(text));
}

// ---- output ------------------------------------------------------------------

const URL_RE = /\bhttps?:\/\/[^\s<>"'()]+/gi;

function normalizeUrl(u: string): string {
  return u.replace(/[.,;:!?]+$/, '');
}

/**
 * Turn model output into safe plain text:
 *  - strips HTML tags and Markdown emphasis/headings/link syntax
 *  - replaces any link that is not on the allowlist with the contact URL
 *  - caps length
 */
export function sanitizeOutput(text: string, trusted: TrustedLink[], contactUrl: string, maxChars = 1800): string {
  const allowed = new Set(trusted.map((t) => t.url.replace(/\/$/, '')));
  let out = text
    .replace(/<\/?[a-z][^>]*>/gi, '') // HTML tags
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1 ($2)') // [text](url) -> text (url)
    .replace(/^#{1,6}\s+/gm, '') // headings
    .replace(/\*\*([^*]+)\*\*/g, '$1') // bold
    .replace(/__([^_]+)__/g, '$1')
    .replace(/^\s*\*\s+/gm, '- '); // "* item" -> "- item"

  out = out.replace(URL_RE, (raw) => {
    const url = normalizeUrl(raw);
    const trailing = raw.slice(url.length);
    return (allowed.has(url.replace(/\/$/, '')) ? url : contactUrl) + trailing;
  });

  out = out.replace(/\n{3,}/g, '\n\n').trim();
  if (out.length > maxChars) {
    const cut = out.slice(0, maxChars);
    const lastStop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('\n'));
    out = (lastStop > maxChars * 0.6 ? cut.slice(0, lastStop + 1) : cut).trim() + ' …';
  }
  return out;
}

const SCHOLARSHIP_TERMS = /\b(PEP|FES(?:[- ]?UA)?|UA|Unique Abilities|Habilidades [ÚU]nicas|Step Up|scholarships?|becas?)\b/i;
const RELATIONSHIP = String.raw`(?:affiliat\w*|partner\w*|associat\w*|relationship|endorsed|sponsored|afiliad\w*|asociad\w*|relaci[oó]n|socio\w*|respaldad\w*)`;
const RELATIONSHIP_TERM = new RegExp(String.raw`\b${RELATIONSHIP}`, 'gi');
// A negation only counts when it sits right before the relationship word
// ("is not affiliated", "no está afiliada", "neither ... nor partnered").
const NEGATED_BEFORE = /\b(?:not|no|never|isn'?t|aren'?t|nor|ni|nunca)\s+(?:\S+\s+){0,2}$/i;

/**
 * True if the reply describes Tampa Tower as affiliated/partnered/associated with a
 * scholarship program or Step Up For Students without negating it. Tampa Tower only
 * accepts those scholarship funds as payment.
 */
export function misstatesScholarshipRelationship(text: string): boolean {
  return text.split(/(?<=[.!?])\s+|\n+/).some((s) => {
    if (!SCHOLARSHIP_TERMS.test(s)) return false;
    for (const m of s.matchAll(RELATIONSHIP_TERM)) {
      if (!NEGATED_BEFORE.test(s.slice(0, m.index))) return true;
    }
    return false;
  });
}

/**
 * True if the output appears to echo the hidden prompt.
 * `publicText` is wording the assistant is meant to say (knowledge records, fixed
 * replies); prompt sentences that also appear there are not treated as a leak.
 */
export function leaksPrompt(output: string, canary: string, systemPrompt: string, publicText = ''): boolean {
  if (output.includes(canary)) return true;
  // Long verbatim runs of the system prompt (40+ chars) also count as a leak.
  const plain = systemPrompt.replace(/\{\{[A-Z_]+\}\}/g, '\u0000');
  const sentences = plain
    .split(/[\n.]/)
    .map((s) => s.trim().replace(/^[-"'\s]+|["'\s]+$/g, ''))
    .filter((s) => s.length >= 40 && !s.includes('\u0000') && !publicText.includes(s));
  return sentences.some((s) => output.includes(s));
}
