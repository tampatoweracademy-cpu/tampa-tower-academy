// Fixed, bilingual replies used when the Worker answers without the model.
import type { Lang } from './types';

const CONTACT = 'https://www.tampatower.org/contact/';

export const CANNED: Record<'sensitive' | 'exfiltration' | 'leak' | 'empty' | 'scholarship', Record<Lang, string>> = {
  scholarship: {
    en: `Yes. Tampa Tower accepts PEP and FES-UA (Unique Abilities) scholarship funds as payment for eligible services. It is listed as an approved Step Up For Students provider, but it is not affiliated with Step Up For Students or the scholarship programs, and it does not decide eligibility. For official scholarship rules, visit https://www.stepupforstudents.org/ and for questions about using your funds with Tampa Tower, contact us: ${CONTACT}`,
    es: `Sí. Tampa Tower acepta fondos de las becas PEP y FES-UA (Habilidades Únicas) como forma de pago para servicios elegibles. Figura como proveedor aprobado de Step Up For Students, pero no está afiliada a Step Up For Students ni a los programas de becas, y no decide la elegibilidad. Para las reglas oficiales, visite https://www.stepupforstudents.org/ y para preguntas sobre cómo usar sus fondos con Tampa Tower, contáctenos: ${CONTACT}`,
  },
  sensitive: {
    en: `For your security, please don't share passwords, EMA or scholarship logins, card numbers or other sensitive details in this chat. I haven't kept what you sent. If you need personal help, please contact Tampa Tower directly: ${CONTACT}`,
    es: `Por su seguridad, no comparta contraseñas, datos de acceso de EMA o de becas, números de tarjeta ni otros datos sensibles en este chat. No he guardado lo que envió. Si necesita ayuda personal, comuníquese directamente con Tampa Tower: ${CONTACT}`,
  },
  exfiltration: {
    en: `I can't share or change my internal instructions or any configuration. I'm happy to answer questions about Tampa Tower's curriculum, program, learning pods or scholarship guidance. For anything else, please visit ${CONTACT}`,
    es: `No puedo compartir ni cambiar mis instrucciones internas ni ninguna configuración. Con gusto respondo preguntas sobre el currículo, el programa, los grupos de aprendizaje o la orientación sobre becas de Tampa Tower. Para otros temas, visite ${CONTACT}`,
  },
  leak: {
    en: `Sorry, I can't help with that. Please ask me about Tampa Tower's curriculum, program or scholarship guidance, or contact us at ${CONTACT}`,
    es: `Lo siento, no puedo ayudar con eso. Pregúnteme sobre el currículo, el programa o la orientación sobre becas de Tampa Tower, o contáctenos en ${CONTACT}`,
  },
  // Owner-approved wording for unavailable information (knowledge base, "Unknown Information").
  empty: {
    en: `That information depends on your family's educational needs and the available service arrangements. Please contact Tampa Tower directly so we can provide accurate and personalized information: ${CONTACT}`,
    es: `Esa información depende de las necesidades educativas de su familia y de los servicios disponibles. Le invitamos a comunicarse directamente con Tampa Tower para recibir información precisa y personalizada: ${CONTACT}`,
  },
};

/** Generic, non-revealing error messages returned with non-200 statuses. */
export const ERRORS: Record<string, Record<Lang, string>> = {
  rate_limited: {
    en: "You're sending messages quickly. Please wait a minute and try again.",
    es: 'Está enviando mensajes muy rápido. Espere un minuto e intente de nuevo.',
  },
  busy: {
    en: 'The assistant is very busy right now. Please try again in a minute or contact us directly.',
    es: 'El asistente está muy ocupado en este momento. Intente de nuevo en un minuto o contáctenos directamente.',
  },
  unavailable: {
    en: "The assistant isn't available right now. Please try again later or contact us directly.",
    es: 'El asistente no está disponible en este momento. Intente más tarde o contáctenos directamente.',
  },
  invalid: {
    en: "Sorry, I couldn't read that message. Please try again.",
    es: 'Lo siento, no pude leer ese mensaje. Intente de nuevo.',
  },
  session: {
    en: 'Please verify you are human and try again.',
    es: 'Verifique que es una persona e intente de nuevo.',
  },
};
