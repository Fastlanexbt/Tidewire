export const PACKAGE_NAME = '@tidewire/db';

// Money conversion and tenant isolation. The raw (unscoped) client lives in '@tidewire/db/system'.
export * from './money';
export * from './tenant';

// Prisma namespace, enums and model types. The PrismaClient CLASS is deliberately not exported here:
// application code gets a tenant-scoped client from forOrg(), or a context's `db`.
export { Prisma } from '@prisma/client';
export type { PrismaClient } from '@prisma/client';
export {
  AccountType,
  ApprovalDecision,
  BatchStatus,
  CounterpartyType,
  EventSource,
  FundingMethod,
  InvoiceStatus,
  KybStatus,
  OrgRole,
  OrgStatus,
  PaymentDirection,
  PaymentKind,
  PaymentLinkStatus,
  PaymentStatus,
  PayoutMethod,
  PlatformRole,
  Side,
  WalletKind,
} from '@prisma/client';
export type {
  Approval,
  AuditLog,
  Batch,
  ChainCursor,
  ChainEvent,
  Customer,
  IdempotencyKey,
  Invitation,
  Invoice,
  InvoiceLineItem,
  LedgerAccount,
  LedgerEntry,
  LedgerTransaction,
  Membership,
  Notification,
  Organization,
  Payment,
  PaymentEvent,
  PaymentLink,
  Recipient,
  Session,
  UnmatchedIncoming,
  User,
  Wallet,
  WalletChallenge,
} from '@prisma/client';

import type { Prisma, PrismaClient } from '@prisma/client';

/** The root client or an interactive-transaction client: what services accept as `db`. */
export type DbClient = PrismaClient | Prisma.TransactionClient;
