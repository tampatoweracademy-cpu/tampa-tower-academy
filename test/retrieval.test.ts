// Retrieval picks the right knowledge for the acceptance questions, in both languages.
import { describe, expect, it } from 'vitest';
import { KNOWLEDGE } from '../worker/generated/content';
import { retrieve } from '../worker/retrieve';
import { detectLanguage, normalize } from '../worker/text';

const ids = (q: string, prev = '') => retrieve(KNOWLEDGE, q, prev).records.map((r) => r.id);

describe('normalize', () => {
  it('strips accents and punctuation', () => {
    expect(normalize('¿Aceptan PEP y beca de habilidades únicas?')).toBe('aceptan pep y beca de habilidades unicas');
    expect(normalize('Cumpleaños, Niño!')).toBe('cumpleanos nino');
  });
});

describe('language detection', () => {
  it.each([
    ['What is Tampa Tower?', 'en'],
    ['How much is tuition?', 'en'],
    ['¿Puedo recibir ayuda en español?', 'es'],
    ['Aceptan la beca PEP', 'es'],
    ['cuanto cuesta el programa', 'es'],
    ['Do you have two seats tomorrow?', 'en'],
    // Short Spanish questions without accents or ¿ (live bug 2026-11-28: "Dan almuerzo?" got English).
    ['Dan almuerzo?', 'es'],
    ['Tienen uniforme?', 'es'],
    ['Cuanto cuesta?', 'es'],
    ['Hay clases los viernes?', 'es'],
    ['Ensenan matematicas?', 'es'],
    ['Do you provide lunch?', 'en'],
  ])('%s -> %s', (q, lang) => {
    expect(detectLanguage(q)).toBe(lang);
  });

  it('uses the browser hint when the text is ambiguous', () => {
    expect(detectLanguage('PEP', 'es')).toBe('es');
    expect(detectLanguage('PEP')).toBe('en');
  });
});

describe('retrieval (acceptance questions)', () => {
  it('always includes the core record first', () => {
    expect(ids('hello')[0]).toBe('core');
  });

  it.each<[string, string]>([
    ['What is Tampa Tower?', 'core'],
    ['¿Aceptan PEP y beca de habilidades únicas?', 'scholarship-provider-status'],
    ['Is BiblELA religious doctrine?', 'bible-approach'],
    ["Is my child required to be a Jehovah's Witness?", 'jw-affiliation'],
    ['How much is tuition?', 'tuition-fees'],
    ['Can I use PEP to pay rent?', 'pods-costs'],
    ['Do you have two seats tomorrow?', 'pods-size-schedule'],
    ['Can you submit my scholarship application?', 'scholarship-guidance'],
    ['Does your assessment satisfy annual PEP requirements?', 'annual-assessments'],
    ['Can you diagnose dyslexia?', 'accommodations'],
    ['¿Puedo recibir ayuda en español?', 'language-spanish'],
    ['Is Tampa Tower accredited by Florida DOE?', 'standards-accreditation'],
    ['Can I start a pod in another Florida city?', 'pod-startup'],
    ['¿Cuánto cuesta la matrícula?', 'tuition-fees'],
    ['¿Celebran cumpleaños o Navidad?', 'holidays-celebrations'],
    ['¿Tienen grupos de aprendizaje o co-op?', 'pods-overview'],
    ['¿Pueden diagnosticar dislexia?', 'accommodations'],
    ['¿Cómo me inscribo?', 'getting-started'],
    ['What grades does BiblELA cover?', 'biblela-curriculum'],
    ['What is your refund policy?', 'withdrawal'],
    // Regression: short acronyms alone must find the scholarship records (live bug 2026-11-28).
    ['Do you work with PEP?', 'scholarship-provider-status'],
    ['Do you take FES-UA?', 'scholarship-provider-status'],
    ['Can I pay through EMA?', 'scholarship-payments'],
    ['¿Trabajan con PEP?', 'scholarship-provider-status'],
    ['Do you help with the SLP?', 'student-learning-plan'],
    // Regression: two-letter acronym (live bug 2026-11-28).
    ['Do you work with UA?', 'scholarship-provider-status'],
    ['¿Aceptan la beca UA?', 'scholarship-provider-status'],
    ['Do you accept the Family Empowerment Scholarship?', 'scholarship-provider-status'],
    ['Do you use AI with students?', 'ai-technology'],
    ['Is there PE?', 'other-subjects-platforms'],
    // Owner knowledge base 2026-11-28: quick questions shown in the widget.
    ['What is BiblELA?', 'biblela-curriculum'],
    ['Do you accept Step Up for Students?', 'scholarship-provider-status'],
    ['What is a learning pod?', 'pods-overview'],
    ['Do you offer online classes?', 'delivery-options'],
    ['How can I get started?', 'getting-started'],
    ['Can I become an educator?', 'educator-partnerships'],
    ['Can I see curriculum samples?', 'previews-trial'],
    ['¿Aceptan las becas de Step Up for Students?', 'scholarship-provider-status'],
    ['¿Ofrecen clases en línea?', 'delivery-options'],
    ['¿Puedo ser educador?', 'educator-partnerships'],
    ['¿Puedo ver muestras del currículo?', 'previews-trial'],
    // Owner knowledge base 2026-11-28: new topics.
    ['Do you accept FTC or FES-EO scholarships?', 'scholarship-provider-status'],
    ['Do I need a scholarship?', 'tuition-fees'],
    ['Can I teach BiblELA to other homeschooling students?', 'formats-licensing'],
    ['Are your teachers certified?', 'educator-qualifications'],
    ['My child has allergies, who do I tell?', 'safety-health'],
    ['Are online sessions recorded?', 'privacy'],
    ['I have a complaint about billing', 'complaints'],
    ['Is my child gifted?', 'gifted-outcomes'],
    ['Do I have to spend my whole balance with you?', 'scholarship-purchasing'],
    ['Do you do annual homeschool evaluations?', 'home-education-law'],
    ['¿Qué es la doctrina de los Testigos de Jehová?', 'bible-approach'],
  ])('%s -> includes %s', (q, expected) => {
    expect(ids(q)).toContain(expected);
  });

  it('every keyword, asked on its own, finds its own record', () => {
    // Guards against any keyword (however short) being too weak to match by itself.
    const misses: string[] = [];
    for (const r of KNOWLEDGE.filter((k) => !k.always)) {
      for (const kw of r.keywords) {
        if (!retrieve(KNOWLEDGE, kw).scored.some((s) => s.id === r.id)) misses.push(`${r.id}: "${kw}"`);
      }
    }
    expect(misses).toEqual([]);
  });

  it('sends only a few records, never the whole knowledge base', () => {
    const r = retrieve(KNOWLEDGE, 'tuition price pod pep scholarship biblela spanish holidays dyslexia');
    expect(r.records.length).toBeLessThanOrEqual(4);
    expect(KNOWLEDGE.length).toBeGreaterThan(10);
  });

  it('uses the previous question for short follow-ups', () => {
    expect(ids('and in Spanish?', 'Do you offer samples of BiblELA?')).toContain('language-spanish');
    expect(ids('what about the cost?', 'Tell me about learning pods')).toContain('tuition-fees');
  });

  it('returns only the core record for unrelated questions', () => {
    expect(ids('What is the capital of France?')).toEqual(['core']);
  });
});
