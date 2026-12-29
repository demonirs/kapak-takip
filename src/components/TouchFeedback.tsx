import { useEffect } from 'react';
import './TouchFeedback.css';

const TARGET = 'button, a[href], [role="button"], input[type="submit"], input[type="button"]';

export default function TouchFeedback() {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const timers = new Set<number>();
    const pressed = new Set<HTMLElement>();

    const clearPressed = () => {
      pressed.forEach(element => element.classList.remove('kavis-touch-pressed'));
      pressed.clear();
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || !event.isPrimary) return;
      const origin = event.target;
      if (!(origin instanceof Element)) return;
      const target = origin.closest<HTMLElement>(TARGET);
      if (!target || target.matches(':disabled, [aria-disabled="true"]')) return;
      if (target.closest('[inert]')) return;

      clearPressed();
      target.classList.add('kavis-touch-pressed');
      pressed.add(target);

      const flash = document.createElement('span');
      flash.className = 'kavis-touch-flash';
      flash.setAttribute('aria-hidden', 'true');
      flash.style.left = `${event.clientX}px`;
      flash.style.top = `${event.clientY}px`;
      document.body.appendChild(flash);

      const timer = window.setTimeout(() => {
        flash.remove();
        timers.delete(timer);
      }, 560);
      timers.add(timer);
    };

    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', clearPressed, { passive: true });
    window.addEventListener('pointercancel', clearPressed, { passive: true });
    window.addEventListener('blur', clearPressed);

    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', clearPressed);
      window.removeEventListener('pointercancel', clearPressed);
      window.removeEventListener('blur', clearPressed);
      clearPressed();
      timers.forEach(timer => window.clearTimeout(timer));
      document.querySelectorAll('.kavis-touch-flash').forEach(element => element.remove());
    };
  }, []);

  return null;
}
