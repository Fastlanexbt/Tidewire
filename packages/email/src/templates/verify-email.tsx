import { Button, Section, Text } from 'react-email';
import { EmailLayout, button, heading, linkText, muted, paragraph } from './layout';

export interface VerifyEmailProps {
  name: string;
  url: string;
}

export const verifyEmailSubject = 'Verify your email address';

export function VerifyEmail({ name, url }: VerifyEmailProps) {
  return (
    <EmailLayout preview="Confirm your email to finish setting up your Tidewire account">
      <Text style={heading}>Verify your email</Text>
      <Text style={paragraph}>
        Hi {name}, confirm this is your email address to finish creating your Tidewire account.
      </Text>
      <Section style={{ margin: '24px 0' }}>
        <Button href={url} style={button}>
          Verify email
        </Button>
      </Section>
      <Text style={muted}>If the button does not work, paste this link into your browser:</Text>
      <Text style={linkText}>{url}</Text>
      <Text style={muted}>
        If you did not create a Tidewire account, you can ignore this email.
      </Text>
    </EmailLayout>
  );
}
