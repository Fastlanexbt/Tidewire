import { describe, expect, it } from 'vitest';
import {
  loginCodeHtml,
  loginCodeMessage,
  loginCodeSubject,
  loginCodeText,
} from './templates/login-code';
import { sendLoginCodeEmail } from './send';
import { memoryTransport } from './transport';

describe('the sign-in code email', () => {
  it('has the real code in the subject: "Your Tidewire code: 482913"', () => {
    expect(loginCodeSubject('482913')).toBe('Your Tidewire code: 482913');
  });

  it('the plain-text part is short: the code, the lifetime, the "ignore this" line', () => {
    expect(loginCodeText('482913')).toBe(
      [
        'Your Tidewire code is 482913',
        '',
        'It expires in 10 minutes.',
        '',
        "If you didn't request this, ignore this email.",
        '',
      ].join('\n'),
    );
  });

  it('the HTML part is minimal: the code in large text, one line of lifetime, one line for someone who did not ask', () => {
    const html = loginCodeHtml('482913');
    expect(html).toContain('482913');
    expect(html).toMatch(/font-size:36px[^>]*>482913</);
    expect(html).toContain('It expires in 10 minutes.');
    expect(html).toContain("If you didn't request this, ignore this email.");
    expect(html.split('<p ').length - 1).toBe(4); // the intro, the code, the lifetime, the "ignore" line: nothing else
  });

  it('has NO links, NO images and no marketing text (what mail providers trust)', () => {
    const { html, text } = loginCodeMessage('a@example.test', '482913');
    for (const part of [html, text]) {
      expect(part).not.toMatch(/https?:\/\//i);
      expect(part).not.toMatch(/mailto:/i);
    }
    expect(html).not.toMatch(/<a[\s>]/i);
    expect(html).not.toMatch(/<img/i);
    expect(html).not.toMatch(/<link|<script|<style/i);
    expect(html).not.toMatch(/unsubscribe|offer|discount|free|win/i);
  });

  it('escapes the code (it is always six digits, but the template does not trust that)', () => {
    expect(loginCodeHtml('<b>"1"</b>')).toContain('&lt;b&gt;&quot;1&quot;&lt;/b&gt;');
  });

  it('is sent through the transport to the address, once', async () => {
    const transport = memoryTransport();
    const message = await sendLoginCodeEmail(transport, 'person@example.test', { code: '031415' });
    expect(transport.sent).toHaveLength(1);
    expect(transport.sent[0]).toEqual(message);
    expect(message.to).toBe('person@example.test');
    expect(message.subject).toBe('Your Tidewire code: 031415');
    expect(message.text).toContain('031415');
  });
});
