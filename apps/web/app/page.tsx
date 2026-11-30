import { BuiltFor, BuiltOnQie } from '@/components/marketing/audience-and-qie';
import { Control } from '@/components/marketing/control';
import { Faq, ClosingCards } from '@/components/marketing/faq-and-closing';
import { FeeStrip, Features } from '@/components/marketing/feature-cards';
import { Hero } from '@/components/marketing/hero';
import { HowItWorks } from '@/components/marketing/how-it-works';
import { Individual } from '@/components/marketing/individual';
import { Problem, Solution } from '@/components/marketing/problem-solution';
import { SiteFooter } from '@/components/marketing/site-footer';
import { SiteHeader } from '@/components/marketing/site-header';

/**
 * The landing page (DESIGN_SYSTEM §5): a payments app built on QIE. Hero with the dashboard preview, the problem, the
 * solution, how it works in three steps (with the flow diagram), the feature cards, the Individual account, what you control
 * (keys and fees) with the published fees, who the Business account is for, the live proof on QIE Mainnet, the FAQ and the two
 * closing cards, then the dark footer. Every claim is checked against what the app does (landing-reskin.test.tsx).
 * Server-rendered; the only client code is the nav pill and the scroll-reveal wrapper. No wallet code.
 */
export default function LandingPage() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <Hero />
        <Problem />
        <Solution />
        <HowItWorks />
        <Features />
        <Individual />
        <Control />
        <FeeStrip />
        <BuiltFor />
        <BuiltOnQie />
        <Faq />
        <ClosingCards />
      </main>
      <SiteFooter />
    </>
  );
}
