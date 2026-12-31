export type HideOnScrollMode = 'top' | 'direction';

export type HideOnScrollInput = {
  mode: HideOnScrollMode;
  scrollY: number;
  previousY: number;
  currentlyVisible: boolean;
  threshold: number;
  keyboardOpen?: boolean;
};

export function resolveHideOnScroll(input: HideOnScrollInput): boolean {
  if (input.keyboardOpen) return true;

  if (input.mode === 'top') {
    return input.scrollY <= input.threshold;
  }

  if (input.scrollY <= input.threshold) {
    return true;
  }

  const delta = input.scrollY - input.previousY;
  if (delta > input.threshold) return false;
  if (delta < -input.threshold) return true;
  return input.currentlyVisible;
}