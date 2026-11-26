import { Document, Page, renderToBuffer, StyleSheet, Text, View } from '@react-pdf/renderer';
import type { InvoicePaperData, ReceiptView } from '@/lib/api';
import { formatDateTimeUtc, formatDateUtc, shortAddress } from '@/lib/format';
import { PAPER, RECEIPT } from '@/lib/paper-layout';

/**
 * The invoice and the receipt as PDF. Built from the SAME data and wording as the on-screen paper
 * (lib/paper-layout.ts), with the standard Helvetica face (no font download at render time).
 */

const s = StyleSheet.create({
  page: { padding: 40, fontSize: 10, fontFamily: 'Helvetica', color: '#1C1A17' },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  h1: { fontSize: 22, fontFamily: 'Helvetica-Bold', marginBottom: 2 },
  muted: { color: '#6B665E' },
  label: { fontSize: 8, color: '#6B665E', textTransform: 'uppercase', marginBottom: 2 },
  block: { marginTop: 18 },
  head: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#D3CEC4',
    paddingBottom: 4,
    marginTop: 22,
    color: '#6B665E',
    fontSize: 8,
  },
  line: {
    flexDirection: 'row',
    paddingVertical: 5,
    borderBottomWidth: 0.5,
    borderBottomColor: '#E6E2DA',
  },
  cDesc: { flex: 5 },
  cQty: { flex: 1, textAlign: 'right' },
  cUnit: { flex: 2, textAlign: 'right' },
  cAmt: { flex: 2, textAlign: 'right' },
  totals: { marginTop: 12, alignSelf: 'flex-end', width: '45%' },
  total: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 },
  bold: { fontFamily: 'Helvetica-Bold' },
  due: { fontSize: 13, fontFamily: 'Helvetica-Bold', marginTop: 4 },
  foot: { marginTop: 28, fontSize: 8, color: '#6B665E' },
  stamp: { fontSize: 9, color: '#17664C', fontFamily: 'Helvetica-Bold', marginTop: 6 },
  mono: { fontFamily: 'Courier', fontSize: 8 },
});

const usd = (display: string) => `${display} ${PAPER.currency}`;

export function InvoiceDocument({ paper }: { paper: InvoicePaperData }) {
  return (
    <Document title={`${PAPER.title} ${paper.number}`} author={paper.organizationName}>
      <Page size="A4" style={s.page}>
        <View style={s.row}>
          <View>
            <Text style={s.h1}>{PAPER.title}</Text>
            <Text style={s.muted}>{paper.number}</Text>
          </View>
          <View>
            <Text style={s.bold}>{paper.organizationName}</Text>
          </View>
        </View>

        <View style={[s.row, s.block]}>
          <View>
            <Text style={s.label}>{PAPER.billedTo}</Text>
            <Text style={s.bold}>{paper.customer.name}</Text>
            {paper.customer.email ? <Text>{paper.customer.email}</Text> : null}
            {paper.customer.addressLine ? <Text>{paper.customer.addressLine}</Text> : null}
            {paper.customer.taxId ? <Text>Tax ID {paper.customer.taxId}</Text> : null}
          </View>
          <View>
            <Text style={s.label}>{PAPER.issued}</Text>
            <Text>{formatDateUtc(paper.issueDate)}</Text>
            <Text style={[s.label, { marginTop: 6 }]}>{PAPER.due}</Text>
            <Text>{formatDateUtc(paper.dueDate)}</Text>
          </View>
        </View>

        <View style={s.head}>
          <Text style={s.cDesc}>{PAPER.columns.description}</Text>
          <Text style={s.cQty}>{PAPER.columns.quantity}</Text>
          <Text style={s.cUnit}>{PAPER.columns.unitPrice}</Text>
          <Text style={s.cAmt}>{PAPER.columns.amount}</Text>
        </View>
        {paper.lines.map((line, i) => (
          <View key={i} style={s.line} wrap={false}>
            <Text style={s.cDesc}>{line.description}</Text>
            <Text style={s.cQty}>{line.quantity}</Text>
            <Text style={s.cUnit}>{line.unitPrice.display}</Text>
            <Text style={s.cAmt}>{line.amount.display}</Text>
          </View>
        ))}

        <View style={s.totals}>
          <View style={s.total}>
            <Text>{PAPER.totals.subtotal}</Text>
            <Text>{paper.subtotal.display}</Text>
          </View>
          {paper.discount.units !== '0' ? (
            <View style={s.total}>
              <Text>{PAPER.totals.discount}</Text>
              <Text>-{paper.discount.display}</Text>
            </View>
          ) : null}
          {paper.tax.units !== '0' ? (
            <View style={s.total}>
              <Text>{PAPER.totals.tax(paper.taxRate)}</Text>
              <Text>{paper.tax.display}</Text>
            </View>
          ) : null}
          <View style={[s.total, s.bold]}>
            <Text>{PAPER.totals.total}</Text>
            <Text>{usd(paper.total.display)}</Text>
          </View>
          {paper.paid.units !== '0' ? (
            <View style={s.total}>
              <Text>{PAPER.totals.paid}</Text>
              <Text>{paper.paid.display}</Text>
            </View>
          ) : null}
          <View style={[s.total, s.due]}>
            <Text>{PAPER.totals.due}</Text>
            <Text>{usd(paper.amountDue.display)}</Text>
          </View>
        </View>

        {paper.notes ? (
          <View style={s.block}>
            <Text style={s.label}>{PAPER.notes}</Text>
            <Text>{paper.notes}</Text>
          </View>
        ) : null}
        <Text style={s.foot}>{paper.footer ?? PAPER.payNote}</Text>
      </Page>
    </Document>
  );
}

export function ReceiptDocument({ receipt }: { receipt: ReceiptView }) {
  const incoming = receipt.direction === 'IN';
  return (
    <Document title={`${RECEIPT.title} ${receipt.paymentId}`} author={receipt.organizationName}>
      <Page size="A4" style={s.page}>
        <Text style={s.h1}>{RECEIPT.title}</Text>
        <Text style={s.stamp}>{RECEIPT.verified}</Text>

        <View style={[s.row, s.block]}>
          <View>
            <Text style={s.label}>{RECEIPT.from}</Text>
            <Text style={s.bold}>
              {incoming
                ? (receipt.counterparty ??
                  (receipt.payerAddress ? shortAddress(receipt.payerAddress) : 'The payer'))
                : receipt.organizationName}
            </Text>
          </View>
          <View>
            <Text style={s.label}>{RECEIPT.to}</Text>
            <Text style={s.bold}>
              {incoming ? receipt.organizationName : (receipt.counterparty ?? 'The recipient')}
            </Text>
          </View>
        </View>

        <View style={s.block}>
          <Text style={s.label}>{RECEIPT.date}</Text>
          <Text>{formatDateTimeUtc(receipt.completedAt)}</Text>
        </View>
        {receipt.reference ? (
          <View style={s.block}>
            <Text style={s.label}>{RECEIPT.reference}</Text>
            <Text>{receipt.reference}</Text>
          </View>
        ) : null}

        <View style={s.totals}>
          <View style={s.total}>
            <Text>{RECEIPT.amount}</Text>
            <Text>{usd(receipt.amount.display)}</Text>
          </View>
          <View style={s.total}>
            <Text>{RECEIPT.fee}</Text>
            <Text>{usd(receipt.fee.display)}</Text>
          </View>
          <View style={[s.total, s.bold]}>
            <Text>{incoming ? RECEIPT.net : 'Total paid'}</Text>
            <Text>{usd(receipt.net.display)}</Text>
          </View>
        </View>

        <View style={s.block}>
          <Text style={s.label}>{RECEIPT.txId}</Text>
          <Text style={s.mono}>{receipt.txHash}</Text>
        </View>
        <Text style={s.foot}>
          Tidewire is non-custodial software. Payments move directly between wallets on QIE
          Blockchain.
        </Text>
      </Page>
    </Document>
  );
}

export async function renderInvoicePdf(paper: InvoicePaperData): Promise<Uint8Array> {
  return renderToBuffer(<InvoiceDocument paper={paper} />);
}

export async function renderReceiptPdf(receipt: ReceiptView): Promise<Uint8Array> {
  return renderToBuffer(<ReceiptDocument receipt={receipt} />);
}

/** A PDF response with a plain file name and no caching of someone's invoice by a shared proxy. */
export function pdfResponse(bytes: Uint8Array, filename: string): Response {
  const safe = filename.replace(/[^A-Za-z0-9._-]/g, '_');
  return new Response(bytes as BodyInit, {
    status: 200,
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${safe}"`,
      'cache-control': 'private, no-store',
    },
  });
}
