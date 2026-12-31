import { tokens } from '@erp/design-tokens';
import { useCallback, useEffect, useRef, useState } from 'react';

import { resolveHideOnScroll, type HideOnScrollMode } from '@/lib/hide-on-scroll';

export function useHideOnScroll(mode: HideOnScrollMode, keyboardOpen = false) {
  const [visible, setVisible] = useState(true);
  const previousY = useRef(0);
  const lastY = useRef(0);
  const visibleRef = useRef(true);
  const rebaseNext = useRef(false);

  const apply = useCallback(
    (scrollY: number) => {
      if (rebaseNext.current) {
        rebaseNext.current = false;
        previousY.current = scrollY;
        lastY.current = scrollY;
        return;
      }

      const next = resolveHideOnScroll({
        currentlyVisible: visibleRef.current,
        keyboardOpen,
        mode,
        previousY: previousY.current,
        scrollY,
        threshold: tokens.spacing.unit,
      });
      previousY.current = scrollY;
      lastY.current = scrollY;
      if (next !== visibleRef.current) {
        visibleRef.current = next;
        setVisible(next);
      }
    },
    [keyboardOpen, mode]
  );

  const onScrollY = useCallback(
    (scrollY: number) => {
      apply(scrollY);
    },
    [apply]
  );

  const forceVisible = useCallback(() => {
    rebaseNext.current = true;
    visibleRef.current = true;
    setVisible(true);
  }, []);

  useEffect(() => {
    if (rebaseNext.current) {
      return;
    }
    apply(lastY.current);
  }, [apply, keyboardOpen]);

  return { forceVisible, onScrollY, visible };
}