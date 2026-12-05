import { RefObject, useEffect, useState } from 'react';

interface UseDrawerScrollLockOptions {
  isOpen: boolean;
  isRendered?: boolean;
  backdropRef?: RefObject<HTMLElement | null>;
  onEscape?: () => void;
  disableEscape?: boolean;
}

/**
 * Manages mount + enter/exit CSS transition states for right-side slide-over drawers.
 * Guarantees a smooth slide-in on open (via double rAF) and a smooth slide-out on close
 * before unmounting.
 */
export function useDrawerTransition(isOpen: boolean, durationMs = 300) {
  const [shouldRender, setShouldRender] = useState<boolean>(isOpen);
  const [isVisible, setIsVisible] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          setIsVisible(true);
        });
      });
      return () => {
        cancelAnimationFrame(raf1);
        if (raf2) cancelAnimationFrame(raf2);
      };
    }

    setIsVisible(false);
    const timer = window.setTimeout(() => {
      setShouldRender(false);
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [isOpen, durationMs]);

  return { shouldRender, isVisible };
}

/**
 * Locks root <html> and <body> scrolling while a right-side drawer is open
 * (overriding global `html { overflow-y: scroll }` rules), blocks wheel/touch
 * scroll chaining on the dimmed backdrop, and handles Escape to close.
 */
export function useDrawerScrollLock({
  isOpen,
  isRendered = isOpen,
  backdropRef,
  onEscape,
  disableEscape = false,
}: UseDrawerScrollLockOptions) {
  // Lock html + body scroll
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    const html = document.documentElement;
    const body = document.body;

    const prevHtmlOverflow = html.style.getPropertyValue('overflow');
    const prevHtmlOverflowPriority = html.style.getPropertyPriority('overflow');
    const prevHtmlOverflowY = html.style.getPropertyValue('overflow-y');
    const prevHtmlOverflowYPriority = html.style.getPropertyPriority('overflow-y');
    const prevHtmlOverscroll = html.style.getPropertyValue('overscroll-behavior');
    const prevBodyOverflow = body.style.getPropertyValue('overflow');
    const prevBodyOverflowY = body.style.getPropertyValue('overflow-y');
    const prevBodyOverscroll = body.style.getPropertyValue('overscroll-behavior');

    html.style.setProperty('overflow', 'hidden', 'important');
    html.style.setProperty('overflow-y', 'hidden', 'important');
    html.style.setProperty('overscroll-behavior', 'none');
    body.style.setProperty('overflow', 'hidden', 'important');
    body.style.setProperty('overflow-y', 'hidden', 'important');
    body.style.setProperty('overscroll-behavior', 'none');

    return () => {
      if (prevHtmlOverflow) {
        html.style.setProperty('overflow', prevHtmlOverflow, prevHtmlOverflowPriority);
      } else {
        html.style.removeProperty('overflow');
      }
      if (prevHtmlOverflowY) {
        html.style.setProperty('overflow-y', prevHtmlOverflowY, prevHtmlOverflowYPriority);
      } else {
        html.style.removeProperty('overflow-y');
      }
      if (prevHtmlOverscroll) {
        html.style.setProperty('overscroll-behavior', prevHtmlOverscroll);
      } else {
        html.style.removeProperty('overscroll-behavior');
      }
      if (prevBodyOverflow) {
        body.style.setProperty('overflow', prevBodyOverflow);
      } else {
        body.style.removeProperty('overflow');
      }
      if (prevBodyOverflowY) {
        body.style.setProperty('overflow-y', prevBodyOverflowY);
      } else {
        body.style.removeProperty('overflow-y');
      }
      if (prevBodyOverscroll) {
        body.style.setProperty('overscroll-behavior', prevBodyOverscroll);
      } else {
        body.style.removeProperty('overscroll-behavior');
      }
    };
  }, [isOpen]);

  // Block wheel and touchmove on dimmed backdrop
  useEffect(() => {
    if (!isOpen || !isRendered) return;
    const el = backdropRef?.current;
    if (!el) return;

    const blockScroll = (e: Event) => {
      e.preventDefault();
    };
    el.addEventListener('wheel', blockScroll, { passive: false });
    el.addEventListener('touchmove', blockScroll, { passive: false });
    return () => {
      el.removeEventListener('wheel', blockScroll);
      el.removeEventListener('touchmove', blockScroll);
    };
  }, [isOpen, isRendered, backdropRef]);

  // Close on Escape
  useEffect(() => {
    if (!isOpen || !onEscape || disableEscape) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onEscape();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onEscape, disableEscape]);
}
