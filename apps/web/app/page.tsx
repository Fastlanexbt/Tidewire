import { SiteFooter } from '@/components/marketing/site-footer';
import { SiteHeader } from '@/components/marketing/site-header';
import { BuiltOnQie, ClosingCta, Faq, FeeStrip } from '@/components/marketing/landing-bottom';
import { Features, Hero, HowItWorks } from '@/components/marketing/landing-top';

/** The landing page (DESIGN_SYSTEM §5): all server-rendered, no client JavaScript of its own, no wallet code. */
export default function LandingPage() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <Hero />
        <HowItWorks />
        <Features />
        <FeeStrip />
        <BuiltOnQie />
        <Faq />
        <ClosingCta />
      </main>
      <SiteFooter />
    </>
  );
}
