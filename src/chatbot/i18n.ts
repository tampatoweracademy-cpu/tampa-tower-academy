// UI strings for the chat widget (English / Spanish).
export type Lang = 'en' | 'es';

export const STRINGS = {
  en: {
    open: 'Open the Tampa Tower assistant',
    close: 'Close the assistant',
    title: 'Tampa Tower Assistant',
    subtitle: 'Answers in English or Spanish',
    welcome:
      "Hi! I can answer general questions about Tampa Tower's curriculum, program, learning pods and scholarship guidance. Please don't share personal or sensitive information here.",
    inputLabel: 'Your question',
    placeholder: 'Type your question…',
    send: 'Send',
    clear: 'Clear chat',
    cleared: 'Chat cleared.',
    thinking: 'The assistant is typing…',
    retry: 'Try again',
    error: 'Something went wrong. Please try again, or contact us directly.',
    network: "I couldn't reach the assistant. Check your connection and try again.",
    disabled: "The assistant isn't available right now. Please contact us directly.",
    verifying: 'Checking that you are human…',
    privacy:
      'AI answers can be wrong; confirm details with our team. Chats are not saved and disappear when you close this page.',
    contact: 'Contact Tampa Tower',
    you: 'You',
    assistant: 'Assistant',
    charsLeft: (n: number) => `${n} characters left`,
    removed: '[removed for your security]',
  },
  es: {
    open: 'Abrir el asistente de Tampa Tower',
    close: 'Cerrar el asistente',
    title: 'Asistente de Tampa Tower',
    subtitle: 'Responde en inglés o español',
    welcome:
      '¡Hola! Puedo responder preguntas generales sobre el currículo, el programa, los grupos de aprendizaje y la orientación sobre becas de Tampa Tower. Por favor, no comparta información personal o sensible aquí.',
    inputLabel: 'Su pregunta',
    placeholder: 'Escriba su pregunta…',
    send: 'Enviar',
    clear: 'Borrar chat',
    cleared: 'Chat borrado.',
    thinking: 'El asistente está escribiendo…',
    retry: 'Intentar de nuevo',
    error: 'Algo salió mal. Intente de nuevo o contáctenos directamente.',
    network: 'No pude comunicarme con el asistente. Revise su conexión e intente de nuevo.',
    disabled: 'El asistente no está disponible en este momento. Contáctenos directamente.',
    verifying: 'Verificando que es una persona…',
    privacy:
      'Las respuestas de IA pueden contener errores; confirme los detalles con nuestro equipo. Los chats no se guardan y desaparecen al cerrar esta página.',
    contact: 'Contactar a Tampa Tower',
    you: 'Usted',
    assistant: 'Asistente',
    charsLeft: (n: number) => `Quedan ${n} caracteres`,
    removed: '[eliminado por su seguridad]',
  },
} as const;

export function browserLang(): Lang {
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language];
  return langs.some((l) => l?.toLowerCase().startsWith('es')) &&
    !langs[0]?.toLowerCase().startsWith('en')
    ? 'es'
    : 'en';
}
