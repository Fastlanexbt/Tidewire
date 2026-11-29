import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * There is ONE menu overlay (components/ui/popover.tsx). This scans the web app's source so a second, inline-rendered menu
 * cannot creep back in: a menu or popover must be a <Popover>, and nothing else may portal, mark itself as a popup trigger
 * or manage `aria-expanded` by hand.
 */

const ROOT = path.resolve(__dirname, '..');
const POPOVER = path.join('components', 'ui', 'popover.tsx');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (name === 'node_modules' || name === '.next' || name === 'test') return [];
    return statSync(full).isDirectory() ? sourceFiles(full) : /\.tsx$/.test(name) ? [full] : [];
  });
}

const files = [
  ...sourceFiles(path.join(ROOT, 'app')),
  ...sourceFiles(path.join(ROOT, 'components')),
].map((full) => ({ rel: path.relative(ROOT, full), text: readFileSync(full, 'utf8') }));
const usersOf = (needle: RegExp) => files.filter((f) => needle.test(f.text)).map((f) => f.rel);

describe('one shared menu overlay', () => {
  it('only the Popover manages aria-expanded or portals to <body>', () => {
    expect(usersOf(/aria-expanded=/)).toEqual([POPOVER]);
    expect(usersOf(/createPortal\(/)).toEqual([POPOVER]);
  });

  it('every other popup trigger opens a modal sheet (a <dialog> Drawer), never an inline panel', () => {
    // These three buttons open the native-<dialog> Drawer (top layer, focus trapped by the browser); they are not menus.
    const sheetTriggers = [
      path.join('components', 'app', 'app-shell.tsx'), // the phone tab bar's "More" sheet
      path.join('components', 'home', 'add-cash.tsx'),
      path.join('components', 'home', 'hero-balance.tsx'), // the "Assets" sheet
    ].sort();
    const popups = usersOf(/aria-haspopup=/).filter((f) => f !== POPOVER);
    expect(popups.sort()).toEqual(sheetTriggers);
    for (const rel of sheetTriggers) {
      expect(files.find((f) => f.rel === rel)?.text, rel).toMatch(/<Drawer\b|<Dialog\b/);
    }
  });

  it('the account menu, the wallet chip, the organization switcher and the site hamburger all use <Popover>', () => {
    const users = usersOf(/<Popover\b/).sort();
    expect(users).toEqual(
      [
        path.join('components', 'app', 'org-switcher.tsx'),
        path.join('components', 'app', 'user-menu.tsx'),
        path.join('components', 'app', 'wallet-chip.tsx'),
        path.join('components', 'marketing', 'site-nav.tsx'),
      ].sort(),
    );
  });

  it('no component positions its own dropdown panel under a trigger', () => {
    expect(usersOf(/top-full|bottom-full/)).toEqual([]);
    expect(usersOf(/role="menu"|role="listbox"/)).toEqual([]);
  });
});
