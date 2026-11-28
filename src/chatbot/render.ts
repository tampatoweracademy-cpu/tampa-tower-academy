// Safe rendering of assistant replies. Never uses innerHTML: text is placed with
// textContent, and only links to allowlisted hosts become <a> elements.

const ALLOWED_HOSTS = new Set([
  'www.tampatower.org',
  'tampatower.org',
  'forms.gle',
  'www.stepupforstudents.org',
  'stepupforstudents.org',
  'ema.stepupforstudents.org',
  'www.fldoe.org',
  'www.cpalms.org',
  'www.floridastudents.org',
  'flhef.org',
  'www.jw.org',
  'wol.jw.org',
]);

const URL_RE = /https:\/\/[^\s<>"'()]+/g;

function appendInline(parent: HTMLElement, text: string): void {
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const raw = m[0];
    const url = raw.replace(/[.,;:!?]+$/, '');
    const start = m.index ?? 0;
    if (start > last) parent.append(text.slice(last, start));
    let host = '';
    try {
      host = new URL(url).hostname;
    } catch {
      /* not a URL */
    }
    if (ALLOWED_HOSTS.has(host)) {
      const a = document.createElement('a');
      a.href = url;
      a.textContent = url.replace(/^https:\/\//, '').replace(/\/$/, '');
      if (host !== location.hostname) {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      }
      parent.append(a);
    } else {
      parent.append(url);
    }
    parent.append(raw.slice(url.length));
    last = start + raw.length;
  }
  if (last < text.length) parent.append(text.slice(last));
}

/** Renders plain text with paragraphs and "- " bullet lists. */
export function renderReply(container: HTMLElement, text: string): void {
  container.replaceChildren();
  const blocks = text.split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim());
    if (lines.length === 0) continue;
    const isList = lines.every((l) => /^\s*(?:[-•]|\d+[.)])\s+/.test(l));
    if (isList) {
      const ul = document.createElement('ul');
      for (const l of lines) {
        const li = document.createElement('li');
        appendInline(li, l.replace(/^\s*(?:[-•]|\d+[.)])\s+/, ''));
        ul.append(li);
      }
      container.append(ul);
    } else {
      const p = document.createElement('p');
      lines.forEach((l, i) => {
        if (i > 0) p.append(document.createElement('br'));
        appendInline(p, l);
      });
      container.append(p);
    }
  }
}
