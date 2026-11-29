import { describe, expect, it } from 'vitest';
import { placeMenu } from '@/components/ui/popover';

/**
 * Where the shared header menu (account, wallet, organization) goes. The overlay itself (portal, focus trap, Escape, outside tap)
 * is checked in a real browser; this is its geometry: 8px under the trigger and right-aligned from 768px, a full-width sheet
 * with 16px margins under the header below that, and never taller than the room it has.
 */

const trigger = { top: 12, bottom: 52, left: 1180, right: 1240 };

describe('desktop and tablet: a popover under the trigger', () => {
  it('opens 8px below the trigger, aligned to its right edge, 320px wide', () => {
    const p = placeMenu({
      trigger,
      headerBottom: 64,
      viewport: { width: 1280, height: 800 },
      align: 'right',
    });
    expect(p.mobile).toBe(false);
    expect(p.style).toMatchObject({ position: 'fixed', top: 60, width: 320, left: 1240 - 320 });
  });

  it('with align left, its left edge is the trigger’s left edge', () => {
    const p = placeMenu({
      trigger: { ...trigger, left: 300, right: 360 },
      headerBottom: 64,
      viewport: { width: 1280, height: 800 },
      align: 'left',
    });
    expect(p.style.left).toBe(300);
  });

  it('is kept inside the screen on both sides', () => {
    const nearLeft = placeMenu({
      trigger: { top: 12, bottom: 52, left: 20, right: 80 },
      headerBottom: 64,
      viewport: { width: 1280, height: 800 },
      align: 'right',
    });
    expect(nearLeft.style.left).toBeGreaterThanOrEqual(8);
    const nearRight = placeMenu({
      trigger: { top: 12, bottom: 52, left: 1200, right: 1275 },
      headerBottom: 64,
      viewport: { width: 1280, height: 800 },
      align: 'left',
    });
    expect(
      (nearRight.style.left as number) + (nearRight.style.width as number),
    ).toBeLessThanOrEqual(1280 - 8);
  });

  it('is between 280 and 320px wide, and never wider than the screen allows', () => {
    const p = placeMenu({
      trigger: { top: 12, bottom: 52, left: 600, right: 700 },
      headerBottom: 64,
      viewport: { width: 768, height: 1024 },
      align: 'right',
    });
    expect(p.mobile).toBe(false);
    expect(p.style.width).toBe(320);
    expect(p.style.minWidth).toBe(280);
  });

  it('scrolls inside when the screen is short: its height is capped to the room below it', () => {
    const p = placeMenu({
      trigger,
      headerBottom: 64,
      viewport: { width: 1280, height: 400 },
      align: 'right',
    });
    expect(p.style.maxHeight).toBe(400 - 60 - 16);
    const tiny = placeMenu({
      trigger,
      headerBottom: 64,
      viewport: { width: 1280, height: 120 },
      align: 'right',
    });
    expect(tiny.style.maxHeight).toBe(160);
  });
});

describe('below 768px: a sheet under the header', () => {
  it('is full width with 16px side margins, directly under the header', () => {
    const p = placeMenu({
      trigger,
      headerBottom: 64,
      viewport: { width: 375, height: 667 },
      align: 'right',
    });
    expect(p.mobile).toBe(true);
    expect(p.style).toMatchObject({
      position: 'fixed',
      top: 64,
      left: 16,
      right: 16,
      maxHeight: 667 - 64 - 16,
    });
    expect(p.style.width).toBeUndefined();
  });

  it('works at 320px', () => {
    const p = placeMenu({
      trigger: { top: 10, bottom: 54, left: 240, right: 304 },
      headerBottom: 64,
      viewport: { width: 320, height: 568 },
      align: 'right',
    });
    expect(p.mobile).toBe(true);
    expect(p.style).toMatchObject({ left: 16, right: 16, top: 64 });
  });

  it('with no header, it sits 8px under the trigger', () => {
    const p = placeMenu({
      trigger,
      headerBottom: null,
      viewport: { width: 375, height: 667 },
      align: 'right',
    });
    expect(p.style.top).toBe(60);
  });

  it('767px is a sheet and 768px is a popover', () => {
    const at = (width: number) =>
      placeMenu({ trigger, headerBottom: 64, viewport: { width, height: 800 }, align: 'right' })
        .mobile;
    expect(at(767)).toBe(true);
    expect(at(768)).toBe(false);
  });
});
