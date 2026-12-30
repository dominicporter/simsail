import type { Keyboard } from './input';

/** Screens where the on-screen controls and compact layout are used. */
const TOUCH_QUERY = '(pointer: coarse), (max-width: 760px)';

/**
 * On-screen buttons for touch screens. Every element with data-key acts as
 * that key: held while the finger is down, so hold-to-trim and tap-to-toggle
 * work exactly as on the keyboard.
 */
export function setUpTouchControls(keys: Keyboard, root: HTMLElement = document.body): void {
  const media = window.matchMedia(TOUCH_QUERY);
  const apply = () => root.classList.toggle('touch-ui', media.matches);
  apply();
  media.addEventListener('change', apply);

  root.querySelectorAll<HTMLElement>('[data-key]').forEach((button) => {
    const code = button.dataset.key!;
    const release = () => {
      keys.virtualUp(code);
      button.classList.remove('down');
    };
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      keys.virtualDown(code);
      button.classList.add('down');
    });
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('lostpointercapture', release);
    button.addEventListener('contextmenu', (e) => e.preventDefault());
  });

  const menuButton = document.getElementById('menu-toggle');
  menuButton?.addEventListener('click', () => {
    const open = root.classList.toggle('menu-open');
    menuButton.setAttribute('aria-expanded', String(open));
    menuButton.textContent = open ? '✕' : '☰';
  });
}

export function isTouchLayout(): boolean {
  return window.matchMedia(TOUCH_QUERY).matches;
}
