import { Section, Text } from 'react-email';
import { EmailLayout, heading, muted, paragraph } from './layout';

export interface TestEmailProps {
  /** Which transport sent it (resend in production). */
  transport: string;
  /** The public address the app believes it has: the links in real emails are built from it. */
  appUrl: string;
  sentAt: string;
}

export const testEmailSubject = 'Tidewire test email';

/** Sent by the admin-only test route after a deployment, to the admin's own address. Contains no token and no link. */
export function TestEmail({ transport, appUrl, sentAt }: TestEmailProps) {
  return (
    <EmailLayout preview="Your Tidewire email delivery works">
      <Text style={heading}>Email delivery works</Text>
      <Text style={paragraph}>
        This is a test email from your Tidewire deployment. If you can read it, verification and
        password-reset emails can reach people too.
      </Text>
      <Section style={{ margin: '16px 0' }}>
        <Text style={muted}>Transport: {transport}</Text>
        <Text style={muted}>App address: {appUrl}</Text>
        <Text style={muted}>Sent at: {sentAt}</Text>
      </Section>
    </EmailLayout>
  );
}
