import { Button, Section, Text } from 'react-email';
import { EmailLayout, button, heading, linkText, muted, paragraph } from './layout';

export interface InvitationProps {
  inviterName: string;
  organizationName: string;
  role: string;
  url: string;
}

export const invitationSubject = (organizationName: string): string =>
  `You were invited to ${organizationName} on Tidewire`;

/**
 * PLACEHOLDER. Team invitations are post-hackathon (HACKATHON trims: no team invites), so nothing sends this yet.
 * The template exists so the email package is complete and the invitation milestone only has to wire it.
 */
export function Invitation({ inviterName, organizationName, role, url }: InvitationProps) {
  return (
    <EmailLayout preview={`${inviterName} invited you to ${organizationName}`}>
      <Text style={heading}>Join {organizationName}</Text>
      <Text style={paragraph}>
        {inviterName} invited you to {organizationName} on Tidewire as {role}.
      </Text>
      <Section style={{ margin: '24px 0' }}>
        <Button href={url} style={button}>
          Accept invitation
        </Button>
      </Section>
      <Text style={linkText}>{url}</Text>
      <Text style={muted}>This invitation expires in 7 days.</Text>
    </EmailLayout>
  );
}
