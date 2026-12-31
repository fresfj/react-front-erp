import { describe, expect, it } from 'vitest';

import { resolveHideOnScroll } from './hide-on-scroll';

describe('resolveHideOnScroll', () => {
  it('keeps top chrome visible at rest', () => {
    expect(
      resolveHideOnScroll({
        mode: 'top',
        scrollY: 0,
        previousY: 0,
        currentlyVisible: true,
        threshold: 8,
      })
    ).toBe(true);
  });

  it('hides top chrome after scrolling past the threshold', () => {
    expect(
      resolveHideOnScroll({
        mode: 'top',
        scrollY: 24,
        previousY: 0,
        currentlyVisible: true,
        threshold: 8,
      })
    ).toBe(false);
  });

  it('shows top chrome only when back near zero', () => {
    expect(
      resolveHideOnScroll({
        mode: 'top',
        scrollY: 4,
        previousY: 40,
        currentlyVisible: false,
        threshold: 8,
      })
    ).toBe(true);
  });

  it('keeps top chrome hidden when scrolling up but not to the top', () => {
    expect(
      resolveHideOnScroll({
        mode: 'top',
        scrollY: 20,
        previousY: 40,
        currentlyVisible: false,
        threshold: 8,
      })
    ).toBe(false);
  });

  it('keeps top chrome visible while the keyboard is open', () => {
    expect(
      resolveHideOnScroll({
        mode: 'top',
        scrollY: 80,
        previousY: 40,
        currentlyVisible: false,
        threshold: 8,
        keyboardOpen: true,
      })
    ).toBe(true);
  });

  it('hides direction chrome when scrolling down past the threshold', () => {
    expect(
      resolveHideOnScroll({
        mode: 'direction',
        scrollY: 40,
        previousY: 16,
        currentlyVisible: true,
        threshold: 8,
      })
    ).toBe(false);
  });

  it('shows direction chrome when scrolling up past the threshold', () => {
    expect(
      resolveHideOnScroll({
        mode: 'direction',
        scrollY: 20,
        previousY: 40,
        currentlyVisible: false,
        threshold: 8,
      })
    ).toBe(true);
  });

  it('keeps the previous direction state when the delta is small', () => {
    expect(
      resolveHideOnScroll({
        mode: 'direction',
        scrollY: 22,
        previousY: 20,
        currentlyVisible: false,
        threshold: 8,
      })
    ).toBe(false);
  });

  it('shows direction chrome when settling at rest after a rubber-band bounce', () => {
    expect(
      resolveHideOnScroll({
        mode: 'direction',
        scrollY: 0,
        previousY: -24,
        currentlyVisible: false,
        threshold: 8,
      })
    ).toBe(true);
  });
});