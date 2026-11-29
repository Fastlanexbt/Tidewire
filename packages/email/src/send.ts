import { render } from '@react-email/render';
import type { ReactElement } from 'react';
import { loginCodeMessage } from './templates/login-code';
import { InvoiceEmail, invoiceSubject } from './templates/invoice';
import type { InvoiceEmailProps } from './templates/invoice';
import { Invitation, invitationSubject } from './templates/invitation';
import type { InvitationProps } from './templates/invitation';
import { ResetPassword, resetPasswordSubject } from './templates/reset-password';
import type { ResetPasswordProps } from './templates/reset-password';
import { TestEmail, testEmailSubject } from './templates/test-email';
import type { TestEmailProps } from './templates/test-email';
import { VerifyEmail, verifyEmailSubject } from './templates/verify-email';
import type { VerifyEmailProps } from './templates/verify-email';
import type { EmailMessage, EmailTransport } from './transport';

/** Renders a template to HTML and a plain-text alternative. */
export async function renderEmail(element: ReactElement): Promise<{ html: string; text: string }> {
  const [html, text] = await Promise.all([render(element), render(element, { plainText: true })]);
  return { html, text };
}

async function deliver(
  transport: EmailTransport,
  to: string,
  subject: string,
  element: ReactElement,
): Promise<EmailMessage> {
  const message: EmailMessage = { to, subject, ...(await renderEmail(element)) };
  await transport.send(message);
  return message;
}

/** The six-digit sign-in code (see templates/login-code.ts): subject "Your Tidewire code: 482913", no link, no image. */
export async function sendLoginCodeEmail(
  transport: EmailTransport,
  to: string,
  props: { code: string },
): Promise<EmailMessage> {
  const message = loginCodeMessage(to, props.code);
  await transport.send(message);
  return message;
}

export const sendVerifyEmail = (transport: EmailTransport, to: string, props: VerifyEmailProps) =>
  deliver(transport, to, verifyEmailSubject, VerifyEmail(props));

export const sendResetPasswordEmail = (
  transport: EmailTransport,
  to: string,
  props: ResetPasswordProps,
) => deliver(transport, to, resetPasswordSubject, ResetPassword(props));

/** The deployment check: sent by the admin-only test route to the admin's own address. No token, no link. */
export const sendTestEmail = (transport: EmailTransport, to: string, props: TestEmailProps) =>
  deliver(transport, to, testEmailSubject, TestEmail(props));

/** Placeholder until team invitations exist (post-hackathon). */
export const sendInvitationEmail = (
  transport: EmailTransport,
  to: string,
  props: InvitationProps,
) => deliver(transport, to, invitationSubject(props.organizationName), Invitation(props));

/** The invoice email: a link to the public payment page, never the invoice contents or a wallet address. */
export const sendInvoiceEmail = (transport: EmailTransport, to: string, props: InvoiceEmailProps) =>
  deliver(transport, to, invoiceSubject(props), InvoiceEmail(props));
