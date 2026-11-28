import { BuiltFor, BuiltOnQie } from '@/components/marketing/audience-and-qie';
import { Faq, ClosingCards } from '@/components/marketing/faq-and-closing';
import { FeeStrip, Features } from '@/components/marketing/feature-cards';
import { Hero } from '@/components/marketing/hero';
import { HowItWorks } from '@/components/marketing/how-it-works';
import { Problem, Solution } from '@/components/marketing/problem-solution';
import { SiteFooter } from '@/components/marketing/site-footer';
import { SiteHeader } from '@/components/marketing/site-header';
import { Story } from '@/components/marketing/story';

/**
 * The landing page (DESIGN_SYSTEM §5), in the order of the reskin brief: hero with the dashboard preview, the problem,
 * the solution, how it works (with the flow diagram), the three feature cards, the one-month story, who it is built
 * for, the FAQ and the two closing cards, then the dark footer. Fees and "Built on QIE" stay as slim sections.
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
        <FeeStrip />
        <Story />
        <BuiltFor />
        <BuiltOnQie />
        <Faq />
        <ClosingCards />
      </main>
      <SiteFooter />
    </>
  );
}
