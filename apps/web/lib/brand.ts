import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * Brand assets and the proof the landing page points at. To swap the hero photo, put the new file in
 * `apps/web/public/img/` and change HERO_IMAGE_FILE: nothing else refers to the file name.
 */

/** The hero photo's file name inside `apps/web/public/img/`. The CSS treatment (blur, overlay) never edits the file. */
export const HERO_IMAGE_FILE = 'vitaly-gariev-BmsI7XzQHkc-unsplash.jpg';
/** The public URL of the hero photo. */
export const HERO_IMAGE = `/img/${HERO_IMAGE_FILE}`;

/** True when the hero photo is on disk, so a missing file shows the plain sea-green hero instead of a broken image. */
export function heroImageAvailable(): boolean {
  // On Vercel the files in `public/` are served from the CDN and are not inside the function's own file system, so
  // looking for the file there would wrongly say it is missing. The photo is committed with the app, so it is there.
  if (process.env.VERCEL) return true;
  try {
    return existsSync(path.join(process.cwd(), 'public', 'img', HERO_IMAGE_FILE));
  } catch {
    return false;
  }
}

/**
 * The public source repository (the address in the README). The landing page and the footer link to it; with an empty value
 * both draw no link.
 */
export const REPO_URL: string = 'https://github.com/Fastlanexbt/Tidewire';

/**
 * The address people write to about a problem. TODO(founder): set the real address (for example the one you will
 * publish) before launch. While it is empty, "Report a problem" opens the instructions at /security#report instead of a
 * mail window, and that page says the address will be published soon.
 */
export const SUPPORT_EMAIL: string = 'ucdynamic4@gmail.com';

/** The router and the settlement token on QIE Mainnet (docs/MAINNET_LIVE_TEST.md, docs/QIE_ECOSYSTEM.md). */
export const MAINNET_ROUTER = '0x30043743De382d54f03eA36236305ca06240F52d';
export const MAINNET_QUSDC = '0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5';

/**
 * The two real payments made on QIE Mainnet (docs/MAINNET_LIVE_TEST.md). The landing page links to these
 * transactions; a test checks that every hash here appears in that document, so none can be invented.
 */
export const LIVE_PAYMENTS = [
  {
    label: 'Invoice, 0.10 USD',
    hash: '0x84b8be774c00c68116977fc808a7f26866d4c92c26ea336eb4da23e045bf53e9',
  },
  {
    label: 'Pay with QIE link, 0.05 USD',
    hash: '0xbb4f45e96938b49431302ab8f5df7c2cd35ad9c240f62e26f2566c83b54eec5a',
  },
] as const;
