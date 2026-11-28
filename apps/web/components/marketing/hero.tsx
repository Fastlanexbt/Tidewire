import { txUrl } from '@tidewire/chain';
import { QIE_MAINNET_CHAIN_ID } from '@tidewire/config/chains';
import Image from 'next/image';
import type { CSSProperties } from 'react';
import { ButtonLink } from '@/components/ui/button-link';
import { HERO_IMAGE, heroImageAvailable, LIVE_PAYMENTS } from '@/lib/brand';
import { HeroPreview } from './hero-preview';

const step = (i: number) => ({ '--i': i }) as CSSProperties;

/**
 * The landing hero: a full-width dark sea-green section with a decorative photo behind it, a two-line headline, two
 * actions, and the dashboard preview overlapping the bottom edge. The photo is dimmed, blurred and tinted in CSS
 * (landing.css, .tw-hero-photo and .tw-hero-overlay); the file itself is never edited. If the file is missing, only
 * the plain sea-green background is shown.
 */
export function Hero() {
  const photo = heroImageAvailable();
  return (
    <>
      <section id="top" aria-labelledby="hero-title" className="tw-hero">
        {photo ? (
          <>
            <Image
              src={HERO_IMAGE}
              alt=""
              aria-hidden="true"
              fill
              priority
              sizes="100vw"
              quality={72}
              className="tw-hero-photo"
            />
            <div aria-hidden="true" className="tw-hero-overlay" />
          </>
        ) : null}
        <div aria-hidden="true" className="tw-hero-fade" />

        <div className="relative mx-auto max-w-content px-4 pb-48 pt-40 text-center sm:pb-56 lg:px-8 lg:pt-48">
          <p className="tw-rise t-eyebrow text-brand-200" style={step(0)}>
            Borderless payments, built on QIE
          </p>
          <h1 id="hero-title" className="t-hero mt-6 text-brand-50">
            <span className="tw-rise block" style={step(1)}>
              Get paid across borders.
            </span>
            <span className="tw-rise block" style={step(2)}>
              <span className="tw-hero-amber">Pay your team the same day.</span>
            </span>
          </h1>
          <p className="tw-rise t-hero-sub mx-auto mt-8 text-brand-100" style={step(3)}>
            Invoice global clients and pay your team anywhere, in digital dollars on QIE. Payments
            settle in seconds, you see every fee before you confirm, and Tidewire never holds your
            money.
          </p>
          <div
            className="tw-rise mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-3"
            style={step(4)}
          >
            <ButtonLink href="/register" variant="white" size="lg">
              Open your account
            </ButtonLink>
            <a href="#how-it-works" className="tw-arrow-link">
              See how it works <span aria-hidden="true">↓</span>
            </a>
          </div>
        </div>
      </section>

      <div className="relative z-10 mx-auto -mt-36 max-w-[1120px] px-4 sm:-mt-44 lg:px-8">
        <HeroPreview />
        <ProofStrip />
      </div>
    </>
  );
}

/** One line of proof under the preview. The links go to the real transactions recorded in docs/MAINNET_LIVE_TEST.md. */
function ProofStrip() {
  return (
    <p className="t-eyebrow mt-8 flex flex-wrap items-center justify-center gap-x-2 gap-y-2 text-center text-text-muted">
      <span>Live on QIE mainnet</span>
      <span aria-hidden="true">·</span>
      <span>
        {LIVE_PAYMENTS.length} real payments verified
        {': '}
        {LIVE_PAYMENTS.map((payment, index) => {
          const href = txUrl(QIE_MAINNET_CHAIN_ID, payment.hash);
          return (
            <span key={payment.hash}>
              {index > 0 ? ', ' : ''}
              {href ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noreferrer noopener"
                  aria-label={`${payment.label}: view the transaction on the QIE explorer`}
                  className="text-text underline underline-offset-4 hover:text-brand-600"
                >
                  {payment.label}
                </a>
              ) : (
                payment.label
              )}
            </span>
          );
        })}
      </span>
      <span aria-hidden="true">·</span>
      <span>QUSDC settlement</span>
    </p>
  );
}
