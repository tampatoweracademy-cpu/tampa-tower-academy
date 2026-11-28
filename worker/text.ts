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
  // Common verbs, nouns and question words parents use (added after "Dan almuerzo?" was answered in English).
  'dan', 'dar', 'dan', 'tengo', 'tenemos', 'hacen', 'hace', 'hacer', 'pueden', 'puede', 'podemos', 'debo',
  'deben', 'necesitan', 'quieren', 'sabe', 'saber', 'trabajan', 'trabajo', 'ensenan', 'ensena', 'cobran',
  'cuestan', 'incluye', 'incluyen', 'abren', 'empiezan', 'empieza', 'comienzan', 'inscribo', 'inscribir',
  'almuerzo', 'comida', 'merienda', 'desayuno', 'agua', 'uniforme', 'horario', 'horarios', 'clase', 'maestro',
  'maestra', 'maestros', 'maestras', 'nino', 'nina', 'ninos', 'ninas', 'hijos', 'hijas', 'padre', 'madre',
  'padres', 'familia', 'familias', 'estudiante', 'estudiantes', 'alumno', 'alumnos', 'grado', 'grados',
  'lectura', 'escritura', 'matematicas', 'ciencias', 'tarea', 'tareas', 'libro', 'libros', 'materiales',
  'precios', 'costo', 'pago', 'pagar', 'gratis', 'cuota', 'matricula', 'dinero', 'ubicacion', 'direccion',
  'dia', 'dias', 'semana', 'semanas', 'manana', 'hoy', 'ano', 'anos', 'cupo', 'cupos', 'grupo', 'grupos',
  'aprendizaje', 'curriculo', 'ensenanza', 'educacion', 'hogar', 'casa', 'en', 'los', 'las', 'unos', 'unas',
  'tambien', 'algo', 'nada', 'mucho', 'poco', 'bien', 'mejor', 'cuanto', 'cuantos', 'cuantas', 'porque',
  'quien', 'aceptan', 'acepta', 'ofrece', 'tienen', 'clases', 'buen', 'bueno', 'buena', 'ustedes',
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
  return detectLanguageDetailed(text, hint).lang;
}

/**
 * Like detectLanguage, but also says whether the text itself decided it.
 * When `confident` is false (no clear English or Spanish signal, e.g. a short
 * question with unlisted words), the model is asked to reply in the visitor's
 * own language instead of trusting the browser hint.
 */
export function detectLanguageDetailed(text: string, hint?: Lang): { lang: Lang; confident: boolean } {
  if (/[¿¡ñÑ]/.test(text)) return { lang: 'es', confident: true };
  const words = normalize(text).split(' ').filter(Boolean);
  let es = 0;
  let en = 0;
  for (const w of words) {
    if (ES_WORDS.has(w)) es++;
    if (EN_WORDS.has(w)) en++;
  }
  // Accented vowels are common in Spanish and rare in English questions.
  if (/[áéíóúÁÉÍÓÚ]/.test(text)) es += 1.5;
  if (es > en) return { lang: 'es', confident: true };
  if (en > es) return { lang: 'en', confident: true };
  return { lang: hint ?? 'en', confident: false };
}
