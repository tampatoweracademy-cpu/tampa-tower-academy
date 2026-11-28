// Text helpers: normalization and English/Spanish detection.
import type { Lang } from './types';

/** Lowercase, strip accents, replace punctuation with spaces, collapse whitespace. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .replace(/ñ/g, 'n')
    .trim()
    .replace(/\s+/g, ' ');
}

const ES_WORDS = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'de', 'del', 'que', 'y', 'en', 'es', 'por', 'para', 'con', 'como',
  'mi', 'mis', 'su', 'sus', 'hijo', 'hija', 'hijos', 'puedo', 'pueden', 'tienen', 'tiene', 'hay', 'cuanto',
  'cuesta', 'donde', 'cuando', 'quien', 'quienes', 'aceptan', 'beca', 'becas', 'ayuda', 'gracias', 'hola',
  'buenos', 'buenas', 'dias', 'tardes', 'estoy', 'soy', 'necesito', 'quiero', 'sobre', 'pero', 'tambien',
  'escuela', 'clases', 'espanol', 'ingles', 'si', 'no', 'muy', 'esta', 'este', 'son', 'ustedes', 'usted',
  'nosotros', 'informacion', 'precio', 'cual', 'cuales', 'ofrecen', 'programa', 'habilidades', 'unicas',
]);
const EN_WORDS = new Set([
  'the', 'a', 'an', 'of', 'and', 'in', 'is', 'are', 'for', 'with', 'how', 'what', 'my', 'your', 'you', 'can',
  'do', 'does', 'i', 'we', 'our', 'child', 'kids', 'son', 'daughter', 'much', 'where', 'when', 'who', 'accept',
  'scholarship', 'help', 'thanks', 'thank', 'hello', 'hi', 'need', 'want', 'about', 'but', 'also', 'school',
  'classes', 'spanish', 'english', 'yes', 'this', 'that', 'it', 'to', 'have', 'there', 'price', 'which', 'offer',
  'program', 'please', 'tell', 'me', 'is', 'be', 'will', 'would', 'should', 'any',
]);

/**
 * Decide the reply language from the visitor's text. Spanish punctuation
 * (¿ ¡) and ñ are strong signals; otherwise count common function words.
 * Falls back to the hint (browser language), then English.
 */
export function detectLanguage(text: string, hint?: Lang): Lang {
  if (/[¿¡ñÑ]/.test(text)) return 'es';
  const words = normalize(text).split(' ').filter(Boolean);
  let es = 0;
  let en = 0;
  for (const w of words) {
    if (ES_WORDS.has(w)) es++;
    if (EN_WORDS.has(w)) en++;
  }
  // Accented vowels are common in Spanish and rare in English questions.
  if (/[áéíóúÁÉÍÓÚ]/.test(text)) es += 1.5;
  if (es > en) return 'es';
  if (en > es) return 'en';
  return hint ?? 'en';
}
