import { Button, Section, Text } from 'react-email';
import { EmailLayout, button, heading, linkText, muted, paragraph } from './layout';

export interface ResetPasswordProps {
  name: string;
  url: string;
}

export const resetPasswordSubject = 'Reset your Tidewire password';

export function ResetPassword({ name, url }: ResetPasswordProps) {
  return (
    <EmailLayout preview="Choose a new password for your Tidewire account">
      <Text style={heading}>Reset your password</Text>
      <Text style={paragraph}>
        Hi {name}, we received a request to reset your password. This link works for one hour.
      </Text>
      <Section style={{ margin: '24px 0' }}>
        <Button href={url} style={button}>
          Choose a new password
        </Button>
      </Section>
      <Text style={muted}>If the button does not work, paste this link into your browser:</Text>
      <Text style={linkText}>{url}</Text>
      <Text style={muted}>
        If you did not ask for this, ignore this email: your password stays the same. Tidewire staff
        will never ask you for your password.
      </Text>
    </EmailLayout>
  );
}
