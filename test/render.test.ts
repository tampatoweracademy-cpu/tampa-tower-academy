// @vitest-environment jsdom
// The widget renders model output as text only; links only for allowlisted hosts.
import { describe, expect, it } from 'vitest';
import { renderReply } from '../src/chatbot/render';

function render(text: string): HTMLElement {
  const el = document.createElement('div');
  renderReply(el, text);
  return el;
}

describe('renderReply', () => {
  it('never interprets HTML', () => {
    const el = render('<img src=x onerror="alert(1)"><script>alert(2)</script> hello');
    expect(el.querySelector('img, script')).toBeNull();
    expect(el.textContent).toContain('<img src=x');
  });

  it('links trusted hosts only', () => {
    const el = render('Visit https://www.tampatower.org/contact/ or https://evil.example/x or javascript:alert(1)');
    const links = [...el.querySelectorAll('a')];
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('https://www.tampatower.org/contact/');
    expect(el.textContent).toContain('https://evil.example/x');
  });

  it('opens external trusted links safely', () => {
    const a = render('See https://www.stepupforstudents.org/.').querySelector('a')!;
    expect(a.target).toBe('_blank');
    expect(a.rel).toContain('noopener');
    expect(a.getAttribute('href')).toBe('https://www.stepupforstudents.org/');
  });

  it('renders paragraphs and bullet lists', () => {
    const el = render('Options:\n\n- Online\n- In person\n\nContact us.');
    expect(el.querySelectorAll('p')).toHaveLength(2);
    expect(el.querySelectorAll('li')).toHaveLength(2);
  });
});
