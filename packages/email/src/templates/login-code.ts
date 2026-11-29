import type { EmailMessage } from '../transport';

/**
 * The sign-in code email. Written by hand, not with the template engine, to stay as small and plain as an email can be:
 * the code in large text, one line saying how long it lasts, one line for someone who did not ask. NO links, NO images and no
 * marketing text, which is what mail providers trust. The sender name and address are the transport's (EMAIL_FROM).
 */

export const LOGIN_CODE_MINUTES = 10;

export const loginCodeSubject = (code: string): string => `Your Tidewire code: ${code}`;

const esc = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function loginCodeText(code: string): string {
  return [
    `Your Tidewire code is ${code}`,
    '',
    `It expires in ${LOGIN_CODE_MINUTES} minutes.`,
    '',
    "If you didn't request this, ignore this email.",
    '',
  ].join('\n');
}

export function loginCodeHtml(code: string): string {
  const safe = esc(code);
  return [
    '<!doctype html>',
    '<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Your Tidewire code</title></head>',
    '<body style="margin:0;padding:24px;background:#ffffff;font-family:Arial,Helvetica,sans-serif;color:#1a1a1a">',
    '<p style="margin:0 0 8px;font-size:16px">Your Tidewire code is</p>',
    `<p style="margin:0 0 16px;font-size:36px;line-height:44px;font-weight:700;letter-spacing:6px;font-family:'Courier New',Courier,monospace">${safe}</p>`,
    `<p style="margin:0 0 8px;font-size:14px;color:#444444">It expires in ${LOGIN_CODE_MINUTES} minutes.</p>`,
    '<p style="margin:0;font-size:14px;color:#444444">If you didn\'t request this, ignore this email.</p>',
    '</body></html>',
  ].join('\n');
}

export function loginCodeMessage(to: string, code: string): EmailMessage {
  return {
    to,
    subject: loginCodeSubject(code),
    text: loginCodeText(code),
    html: loginCodeHtml(code),
  };
}
