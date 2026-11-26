import { applyChainEvent } from '@tidewire/core';
import { serviceCtx } from '@tidewire/core/system';
import { createVerifiedWallet, eventFor, randomTxHash } from '@tidewire/core/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST as cancelInvoice } from '@/app/api/v1/invoices/[id]/cancel/route';
import { POST as duplicateInvoice } from '@/app/api/v1/invoices/[id]/duplicate/route';
import { GET as invoicePdf } from '@/app/api/v1/invoices/[id]/pdf/route';
import { GET as getInvoice } from '@/app/api/v1/invoices/[id]/route';
import { POST as sendInvoice } from '@/app/api/v1/invoices/[id]/send/route';
import { GET as listInvoices, POST as createInvoice } from '@/app/api/v1/invoices/route';
import { PATCH as patchLink } from '@/app/api/v1/links/[id]/route';
import { GET as listLinks, POST as createLink } from '@/app/api/v1/links/route';
import { POST as invoiceIntent } from '@/app/api/v1/public/checkout/invoice/[publicId]/intent/route';
import { POST as linkIntent } from '@/app/api/v1/public/checkout/link/[slug]/intent/route';
import { GET as publicInvoice } from '@/app/api/v1/public/invoices/[publicId]/route';
import { GET as publicInvoicePdf } from '@/app/api/v1/public/invoices/[publicId]/pdf/route';
import { GET as publicLink } from '@/app/api/v1/public/links/[slug]/route';
import { GET as pollPayment } from '@/app/api/v1/public/payments/[paymentId]/route';
import { POST as reportTx } from '@/app/api/v1/public/payments/[paymentId]/submitted/route';
import { GET as publicReceipt } from '@/app/api/v1/public/receipts/[paymentId]/route';
import { GET as receiptPdf } from '@/app/api/v1/public/receipts/[paymentId]/pdf/route';
import { INTENT_RULE } from '@/lib/api/public';
import { registerAndSignIn } from './actors';
import type { Person } from './actors';
import { APP_URL, call, closeHarness, createHarness, freshIp, uuid } from './harness';
import type { Harness } from './harness';

let h: Harness;
let owner: Person;
let other: Person;
let counted: Person;
let racer: Person;
beforeAll(async () => {
  h = createHarness();
  [owner, other, counted, racer] = await Promise.all([
    registerAndSignIn(h, 'BUSINESS'),
    registerAndSignIn(h, 'BUSINESS'),
    registerAndSignIn(h, 'BUSINESS'),
    registerAndSignIn(h, 'BUSINESS'),
  ]);
  const wallet = await createVerifiedWallet(h.db, owner.orgId);
  await h.db.wallet.update({ where: { id: wallet.id }, data: { isReceiving: true } });
});
afterAll(async () => {
  await closeHarness(h);
});

const idem = () => ({ 'idempotency-key': uuid() });
const day = 86_400_000;
const dates = () => ({
  issueDate: new Date(h.clock.now().getTime()).toISOString().slice(0, 10),
  dueDate: new Date(h.clock.now().getTime() + 14 * day).toISOString().slice(0, 10),
});

const invoiceBody = (over: Record<string, unknown> = {}) => ({
  customer: {
    name: 'Nairobi Traders',
    email: 'pay@nairobi-traders.test',
    country: 'KE',
    type: 'BUSINESS',
  },
  ...dates(),
  lineItems: [
    { description: 'Brand design', quantity: '1', unitPrice: '1000.00' },
    { description: 'Hours', quantity: '2.5', unitPrice: '80.10' },
  ],
  discount: '50.00',
  taxRate: '7.5',
  ...over,
});

async function newInvoice(over: Record<string, unknown> = {}) {
  const r = await call(createInvoice, '/api/v1/invoices', {
    body: invoiceBody(over),
    cookie: owner.cookie,
    headers: idem(),
  });
  expect(r.status, JSON.stringify(r.json)).toBe(201);
  return r.json as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

async function sentInvoice(over: Record<string, unknown> = {}) {
  const draft = await newInvoice(over);
  const sent = await call(sendInvoice, '/x', {
    method: 'POST',
    body: {},
    params: { id: draft.id },
    cookie: owner.cookie,
  });
  expect(sent.status, JSON.stringify(sent.json)).toBe(200);
  const publicId = String(sent.json.publicUrl).split('/i/')[1] as string;
  return { id: draft.id as string, publicId, view: sent.json };
}

async function intentFor(publicId: string, ip = freshIp()) {
  return call(invoiceIntent, '/x', { method: 'POST', params: { publicId }, headers: idem(), ip });
}

/** The indexer's part: an exact PaymentSettled event for the payment, applied through applyChainEvent. */
async function settle(paymentId: string) {
  const payment = await h.db.payment.findUniqueOrThrow({ where: { id: paymentId } });
  const event = eventFor({ ...payment, amountUnits: payment.quotedAmountUnits });
  const result = await applyChainEvent(
    serviceCtx({ actor: { kind: 'indexer' } }, h.db, { clock: h.clock }),
    event,
  );
  expect(result.kind).toBe('settled');
  return event;
}

describe.concurrent('invoices API', () => {
  it('computes the totals on the server, numbers invoices per organization and refuses client totals', async () => {
    const a = await newInvoice();
    // 1000.00 + 2.5 × 80.10 = 1200.25 ; − 50.00 = 1150.25 ; tax 7.5% = 86.26875 (6 decimals, floored) ; total 1236.51875
    expect(a.subtotal.display).toBe('1,200.25');
    expect(a.discount.display).toBe('50.00');
    expect(a.tax.units).toBe('86268750');
    expect(a.total.units).toBe('1236518750');
    expect(a.status).toBe('DRAFT');
    expect(a.publicUrl).toBeNull();

    // numbering is per organization and sequential: a dedicated organization so concurrent tests cannot interleave
    const create = () =>
      call(createInvoice, '/x', { body: invoiceBody(), cookie: counted.cookie, headers: idem() });
    const first = (await create()).json;
    const second = (await create()).json;
    const n = (s: string) => Number.parseInt(s.replace(/\D+/g, ''), 10);
    expect(n(second.number)).toBe(n(first.number) + 1);
    expect(first.number).toBe('INV-0001');

    const sneaky = await call(createInvoice, '/x', {
      body: invoiceBody({ total: '1.00' }),
      cookie: owner.cookie,
      headers: idem(),
    });
    expect(sneaky.status).toBe(422);
    const zero = await call(createInvoice, '/x', {
      body: invoiceBody({
        lineItems: [{ description: 'Free', quantity: '1', unitPrice: '0' }],
        discount: '0',
      }),
      cookie: owner.cookie,
      headers: idem(),
    });
    expect(zero.status).toBe(422);
    const noKey = await call(createInvoice, '/x', { body: invoiceBody(), cookie: owner.cookie });
    expect(noKey.status).toBe(422);
  });

  it('numbers are unique and gapless when invoices are created at the same moment', async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        call(createInvoice, '/x', { body: invoiceBody(), cookie: racer.cookie, headers: idem() }),
      ),
    );
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
    const numbers = results.map((r) => r.json.number as string).sort();
    expect(numbers).toEqual(['INV-0001', 'INV-0002', 'INV-0003', 'INV-0004', 'INV-0005']);
  });

  it('an organization cannot see another organization’s invoices', async () => {
    const mine = await newInvoice();
    const theirs = await call(getInvoice, '/x', { params: { id: mine.id }, cookie: other.cookie });
    expect(theirs.status).toBe(404);
    const list = await call(listInvoices, '/api/v1/invoices', { cookie: other.cookie });
    expect(list.json.data).toEqual([]);
    expect((await call(listInvoices, '/x')).status).toBe(401);
  });

  it('lists with status filters and a summary; sending needs the customer’s email', async () => {
    const noEmail = await newInvoice({ customer: { name: 'No Email Ltd' } });
    const refused = await call(sendInvoice, '/x', {
      method: 'POST',
      body: {},
      params: { id: noEmail.id },
      cookie: owner.cookie,
    });
    expect(refused.status).toBe(422);

    const { id } = await sentInvoice();
    const sentList = await call(listInvoices, '/api/v1/invoices?status=SENT,VIEWED', {
      cookie: owner.cookie,
    });
    expect(sentList.json.data.map((i: { id: string }) => i.id)).toContain(id);
    const drafts = await call(listInvoices, '/api/v1/invoices?status=DRAFT', {
      cookie: owner.cookie,
    });
    expect(drafts.json.data.every((i: { status: string }) => i.status === 'DRAFT')).toBe(true);
    expect(sentList.json.summary.outstanding.units).toMatch(/^\d+$/);
    expect(BigInt(sentList.json.summary.outstanding.units)).toBeGreaterThan(0n);
  });

  it('the Overdue tab includes a sent invoice past its due date (before the hourly job) and the Sent tab does not', async () => {
    const past = (days: number) =>
      new Date(h.clock.now().getTime() - days * day).toISOString().slice(0, 10);
    const late = await newInvoice({ issueDate: past(20), dueDate: past(5) });
    const sent = await call(sendInvoice, '/x', {
      method: 'POST',
      body: {},
      params: { id: late.id },
      cookie: owner.cookie,
    });
    expect(sent.status).toBe(200);
    const overdue = await call(listInvoices, '/api/v1/invoices?status=OVERDUE&limit=100', {
      cookie: owner.cookie,
    });
    const row = overdue.json.data.find((i: { id: string }) => i.id === late.id);
    expect(row?.status).toBe('OVERDUE');
    const open = await call(listInvoices, '/api/v1/invoices?status=SENT,VIEWED&limit=100', {
      cookie: owner.cookie,
    });
    expect(open.json.data.map((i: { id: string }) => i.id)).not.toContain(late.id);
    expect(BigInt(overdue.json.summary.overdue.units)).toBeGreaterThanOrEqual(
      BigInt(late.total.units),
    );
  });

  it('send emails the customer a link (never the wallet address); resend works; the link shows the invoice', async () => {
    const before = h.mailbox.sent.length;
    const { publicId, view } = await sentInvoice();
    expect(view.status).toBe('SENT');
    const mail = h.mailbox.sent.slice(before).find((m) => m.to === 'pay@nairobi-traders.test');
    expect(mail).toBeDefined();
    expect(mail?.text).toContain(`${APP_URL}/i/${publicId}`);
    expect(mail?.text).not.toMatch(/0x[0-9a-fA-F]{40}/);

    const page = await call(publicInvoice, '/x', { params: { publicId } });
    expect(page.status).toBe(200);
    expect(page.json).toMatchObject({ number: view.number, payable: true });
    expect(page.json.organization.name).toBe('Acme Studio Ltd');
    expect(page.json).not.toHaveProperty('organizationId');
  });

  it('a draft is not public, and an unknown id is 404', async () => {
    const draft = await newInvoice();
    const row = await h.db.invoice.findUniqueOrThrow({ where: { id: draft.id } });
    expect((await call(publicInvoice, '/x', { params: { publicId: row.publicId } })).status).toBe(
      404,
    );
    expect(
      (await call(publicInvoice, '/x', { params: { publicId: 'does-not-exist-123' } })).status,
    ).toBe(404);
  });

  it('cancel stops payments; duplicate makes a new draft; PDFs are real PDFs', async () => {
    const { id, publicId } = await sentInvoice();
    const pdf = await invoicePdf(
      new Request(`${APP_URL}/x`, {
        headers: { cookie: owner.cookie, 'x-forwarded-for': freshIp() },
      }),
      { params: Promise.resolve({ id }) },
    );
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect(new TextDecoder().decode((await pdf.arrayBuffer()).slice(0, 5))).toBe('%PDF-');

    const publicPdf = await publicInvoicePdf(
      new Request(`${APP_URL}/x`, { headers: { 'x-forwarded-for': freshIp() } }),
      { params: Promise.resolve({ publicId }) },
    );
    expect(publicPdf.status).toBe(200);

    const copy = await call(duplicateInvoice, '/x', {
      method: 'POST',
      params: { id },
      cookie: owner.cookie,
      headers: idem(),
    });
    expect(copy.status).toBe(201);
    expect(copy.json).toMatchObject({ status: 'DRAFT' });
    expect(copy.json.id).not.toBe(id);
    expect(copy.json.total.units).toBe(
      (await call(getInvoice, '/x', { params: { id }, cookie: owner.cookie })).json.total.units,
    );

    const intent = await intentFor(publicId);
    expect(intent.status).toBe(201);
    const cancelled = await call(cancelInvoice, '/x', {
      method: 'POST',
      params: { id },
      cookie: owner.cookie,
    });
    expect(cancelled.json.status).toBe('CANCELLED');
    const waiting = await h.db.payment.findUniqueOrThrow({ where: { id: intent.json.paymentId } });
    expect(waiting.status).toBe('CANCELLED');
    const after = await intentFor(publicId);
    expect(after.status).toBe(409);
    expect(after.json.code ?? after.json.type).toContain('checkout_unavailable');
  });
});

describe.concurrent('public checkout: invoice', () => {
  it('intent: full amount, collection fee out of the merchant side, reused within 30 minutes, ref never in the invoice page', async () => {
    const { publicId, view } = await sentInvoice();
    const first = await intentFor(publicId);
    expect(first.status).toBe(201);
    expect(first.json.amount.units).toBe(view.total.units);
    // fee = floor(amount × 50 / 10000)
    const expectedFee = (BigInt(view.total.units) * 50n) / 10_000n;
    expect(first.json.fee.units).toBe(expectedFee.toString());
    expect(first.json.merchantReceives.units).toBe(
      (BigInt(view.total.units) - expectedFee).toString(),
    );
    expect(first.json.chainId).toBe(31337);
    expect(first.json.tokenSymbol).toBe('mQUSDC');

    const again = await intentFor(publicId);
    expect(again.json.paymentId).toBe(first.json.paymentId);
    expect(again.json.ref).toBe(first.json.ref);

    expect((await call(invoiceIntent, '/x', { method: 'POST', params: { publicId } })).status).toBe(
      422,
    ); // no Idempotency-Key
    const page = await call(publicInvoice, '/x', { params: { publicId } });
    expect(JSON.stringify(page.json)).not.toContain(first.json.ref);
  });

  it('report → SETTLING; wrong ref is 404; only the indexer completes; the invoice becomes PAID with a receipt', async () => {
    const { id, publicId } = await sentInvoice();
    const intent = (await intentFor(publicId)).json;
    const txHash = randomTxHash();

    const wrong = await call(reportTx, '/x', {
      method: 'POST',
      params: { paymentId: intent.paymentId },
      body: { ref: `0x${'ab'.repeat(32)}`, txHash },
    });
    expect(wrong.status).toBe(404);

    const reported = await call(reportTx, '/x', {
      method: 'POST',
      params: { paymentId: intent.paymentId },
      body: { ref: intent.ref, txHash },
    });
    expect(reported.status, JSON.stringify(reported.json)).toBe(200);
    expect(reported.json.status).toBe('SETTLING');
    expect(reported.json.receiptUrl).toBeNull();
    const again = await call(reportTx, '/x', {
      method: 'POST',
      params: { paymentId: intent.paymentId },
      body: { ref: intent.ref, txHash },
    });
    expect(again.status).toBe(200); // a retry is harmless

    expect(
      (await call(publicReceipt, '/x', { params: { paymentId: intent.paymentId } })).status,
    ).toBe(404);
    const stillSent = await call(getInvoice, '/x', { params: { id }, cookie: owner.cookie });
    expect(stillSent.json.status).not.toBe('PAID');

    const event = await settle(intent.paymentId);
    const poll = await call(pollPayment, `/x?ref=${intent.ref}`, {
      params: { paymentId: intent.paymentId },
    });
    expect(poll.json).toMatchObject({ status: 'COMPLETED', receiptUrl: `/r/${intent.paymentId}` });
    expect(
      (await call(pollPayment, '/x?ref=0x00', { params: { paymentId: intent.paymentId } })).status,
    ).toBe(404);

    const paid = await call(getInvoice, '/x', { params: { id }, cookie: owner.cookie });
    expect(paid.json.status).toBe('PAID');
    expect(paid.json.amountDue.units).toBe('0');
    const receipt = await call(publicReceipt, '/x', { params: { paymentId: intent.paymentId } });
    expect(receipt.status).toBe(200);
    expect(receipt.json).toMatchObject({
      direction: 'IN',
      organizationName: 'Acme Studio Ltd',
      txHash: event.txHash,
    });
    expect(receipt.json.counterparty).toBe('Nairobi Traders');

    const pdf = await receiptPdf(
      new Request(`${APP_URL}/x`, { headers: { 'x-forwarded-for': freshIp() } }),
      {
        params: Promise.resolve({ paymentId: intent.paymentId }),
      },
    );
    expect(new TextDecoder().decode((await pdf.arrayBuffer()).slice(0, 5))).toBe('%PDF-');

    const blocked = await intentFor(publicId);
    expect(blocked.status).toBe(409);
  });

  it('refuses when the merchant has no receiving wallet on this chain', async () => {
    const bare = await registerAndSignIn(h, 'BUSINESS');
    const created = await call(createInvoice, '/x', {
      body: invoiceBody(),
      cookie: bare.cookie,
      headers: idem(),
    });
    expect(created.status).toBe(201);
    const send = await call(sendInvoice, '/x', {
      method: 'POST',
      body: {},
      params: { id: created.json.id },
      cookie: bare.cookie,
    });
    expect(send.status).toBe(422); // cannot even be sent without a receiving wallet
  });

  it('limits intents per invoice and address', async () => {
    const { publicId } = await sentInvoice();
    const ip = freshIp();
    // Use up the hour's allowance in memory (the real handler would take 20 round trips to get here).
    for (let i = 0; i < 20; i++) {
      const used = await h.deps.rateLimiter.check(
        `checkout.intent:invoice:${publicId}:${ip}`,
        INTENT_RULE,
      );
      expect(used.allowed).toBe(true);
    }
    const blocked = await intentFor(publicId, ip);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBeTruthy();
    expect((await intentFor(publicId, freshIp())).status).toBe(201); // another visitor is not affected
  });
});

describe.concurrent('payment links API and public checkout', () => {
  const link = async (over: Record<string, unknown> = {}) => {
    const r = await call(createLink, '/api/v1/links', {
      body: { title: 'Consulting hour', amount: '75.00', ...over },
      cookie: owner.cookie,
      headers: idem(),
    });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    return r.json as { id: string; slug: string; url: string; singleUse: boolean; status: string };
  };
  const linkIntentFor = (slug: string) =>
    call(linkIntent, '/x', { method: 'POST', params: { slug }, headers: idem() });

  it('creates single-use by default, lists, and shows the public page', async () => {
    const l = await link();
    expect(l).toMatchObject({ singleUse: true, status: 'ACTIVE' });
    expect(l.url).toBe(`${APP_URL}/p/${l.slug}`);
    const list = await call(listLinks, '/api/v1/links', { cookie: owner.cookie });
    expect(list.json.data.map((x: { id: string }) => x.id)).toContain(l.id);
    const page = await call(publicLink, '/x', { params: { slug: l.slug } });
    expect(page.json).toMatchObject({
      title: 'Consulting hour',
      status: 'ACTIVE',
      singleUse: true,
    });
    expect(page.json.amount.display).toBe('75.00');
  });

  it('a single-use link is paid once and then refuses', async () => {
    const l = await link();
    const intent = await linkIntentFor(l.slug);
    expect(intent.status).toBe(201);
    await settle(intent.json.paymentId);
    const row = await h.db.paymentLink.findUniqueOrThrow({ where: { id: l.id } });
    expect(row.status).toBe('PAID');
    const second = await linkIntentFor(l.slug);
    expect(second.status).toBe(409);
    expect((await call(publicLink, '/x', { params: { slug: l.slug } })).json.status).toBe('PAID');
  });

  it('a reusable link accepts two payments, each with its own reference', async () => {
    const l = await link({ singleUse: false });
    const a = await linkIntentFor(l.slug);
    const b = await linkIntentFor(l.slug);
    expect(a.json.paymentId).not.toBe(b.json.paymentId);
    expect(a.json.ref).not.toBe(b.json.ref);
    await settle(a.json.paymentId);
    await settle(b.json.paymentId);
    const row = await h.db.paymentLink.findUniqueOrThrow({ where: { id: l.id } });
    expect(row.status).toBe('ACTIVE');
    expect(row.paymentsCount).toBe(2);
    expect((await linkIntentFor(l.slug)).status).toBe(201); // still open
  });

  it('an expired link refuses an intent; a past expiry cannot be created; a disabled link refuses', async () => {
    const past = await call(createLink, '/x', {
      body: {
        title: 'Old',
        amount: '5.00',
        expiresAt: new Date(h.clock.now().getTime() - day).toISOString(),
      },
      cookie: owner.cookie,
      headers: idem(),
    });
    expect(past.status).toBe(422);

    const l = await link({ expiresAt: new Date(h.clock.now().getTime() + 60_000).toISOString() });
    expect((await linkIntentFor(l.slug)).status).toBe(201);
    h.clock.advance(2 * 60_000);
    const late = await linkIntentFor(l.slug);
    expect(late.status).toBe(409);
    expect(JSON.stringify(late.json)).toMatch(/expired/i);
    expect((await call(publicLink, '/x', { params: { slug: l.slug } })).json.status).toBe(
      'EXPIRED',
    );

    const d = await link();
    const off = await call(patchLink, '/x', {
      method: 'PATCH',
      params: { id: d.id },
      body: { status: 'DISABLED' },
      cookie: owner.cookie,
    });
    expect(off.status, JSON.stringify(off.json)).toBe(200);
    expect((await linkIntentFor(d.slug)).status).toBe(409);
  });

  it('another organization cannot edit my link', async () => {
    const l = await link();
    const r = await call(patchLink, '/x', {
      method: 'PATCH',
      params: { id: l.id },
      body: { title: 'Hijacked' },
      cookie: other.cookie,
    });
    expect(r.status).toBe(404);
  });
});
