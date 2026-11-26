import { Button, Section, Text } from 'react-email';
import { EmailLayout, button, heading, linkText, muted, paragraph } from './layout';

export interface InvoiceEmailProps {
  customerName: string;
  organizationName: string;
  invoiceNumber: string;
  /** For example "1,250.00 USD". */
  amountDisplay: string;
  /** For example "9 Dec 2026". */
  dueDate: string;
  /** The public payment page (`{APP_URL}/i/{publicId}`). */
  payUrl: string;
  /** What the sender wrote in the dialog, if anything. */
  message?: string;
}

export const invoiceSubject = (
  props: Pick<InvoiceEmailProps, 'organizationName' | 'invoiceNumber'>,
) => `Invoice ${props.invoiceNumber} from ${props.organizationName}`;

export function InvoiceEmail(props: InvoiceEmailProps) {
  return (
    <EmailLayout preview={`${props.organizationName} sent you invoice ${props.invoiceNumber}`}>
      <Text style={heading}>
        Invoice {props.invoiceNumber} from {props.organizationName}
      </Text>
      <Text style={paragraph}>Hi {props.customerName},</Text>
      {props.message ? <Text style={paragraph}>{props.message}</Text> : null}
      <Text style={paragraph}>
        {props.organizationName} sent you an invoice for <strong>{props.amountDisplay}</strong>, due
        on {props.dueDate}. You can pay it in digital dollars (QUSDC) from your own wallet.
      </Text>
      <Section style={{ margin: '24px 0' }}>
        <Button href={props.payUrl} style={button}>
          View and pay invoice
        </Button>
      </Section>
      <Text style={muted}>If the button does not work, paste this link into your browser:</Text>
      <Text style={linkText}>{props.payUrl}</Text>
      <Text style={muted}>
        Payments are sent directly from your wallet to {props.organizationName}. Tidewire never
        holds the money.
      </Text>
    </EmailLayout>
  );
}
