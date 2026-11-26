import { Body, Container, Head, Hr, Html, Preview, Section, Text } from 'react-email';
import type { ReactNode } from 'react';
import { colors, fonts } from '../tokens';

/** The shared frame: warm paper background, a white card, the wordmark and a quiet footer. No images. */
export function EmailLayout({ preview, children }: { preview: string; children: ReactNode }) {
  return (
    <Html lang="en">
      <Head />
      <Preview>{preview}</Preview>
      <Body
        style={{
          backgroundColor: colors.bg,
          margin: 0,
          padding: '32px 16px',
          fontFamily: fonts.sans,
          color: colors.text,
        }}
      >
        <Container
          style={{
            maxWidth: 480,
            margin: '0 auto',
            backgroundColor: colors.surface,
            border: `1px solid ${colors.border}`,
            borderRadius: 14,
            padding: 32,
          }}
        >
          <Text
            style={{
              margin: '0 0 24px',
              fontSize: 18,
              fontWeight: 600,
              color: colors.brand600,
              letterSpacing: '-0.01em',
            }}
          >
            Tidewire
            <span style={{ color: colors.accent400 }}>.</span>
          </Text>
          {children}
          <Hr
            style={{
              border: 'none',
              borderTop: `1px solid ${colors.border}`,
              margin: '32px 0 16px',
            }}
          />
          <Section>
            <Text style={{ margin: 0, fontSize: 12, lineHeight: '16px', color: colors.textSubtle }}>
              Tidewire is a non-custodial payments app. We never hold your funds or your keys.
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

export const heading = {
  margin: '0 0 12px',
  fontSize: 22,
  lineHeight: '28px',
  fontWeight: 600,
} as const;
export const paragraph = {
  margin: '0 0 16px',
  fontSize: 14,
  lineHeight: '22px',
  color: colors.text,
} as const;
export const muted = {
  margin: '16px 0 0',
  fontSize: 12,
  lineHeight: '18px',
  color: colors.textMuted,
} as const;
export const button = {
  display: 'inline-block',
  backgroundColor: colors.brand600,
  color: '#FFFFFF',
  borderRadius: 10,
  padding: '12px 20px',
  fontSize: 14,
  fontWeight: 600,
  textDecoration: 'none',
} as const;
export const linkText = {
  margin: '8px 0 0',
  fontSize: 12,
  lineHeight: '18px',
  color: colors.textMuted,
  wordBreak: 'break-all',
  fontFamily: fonts.mono,
} as const;
