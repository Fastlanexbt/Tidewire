import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DesignShowcase } from '@/components/design/showcase';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Design showcase', robots: { index: false } };

/** Dev-only: renders every component state. In production this route does not exist (404). */
export default function DesignPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <DesignShowcase />;
}
