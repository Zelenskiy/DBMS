/**
 * Підтримка сенсорних екранів.
 *
 * Довге натискання пальцем відкриває контекстне меню: на iOS браузер сам не надсилає подію
 * contextmenu, тож ми генеруємо її, і всі наявні обробники правої кнопки працюють без змін.
 */
const HOLD_MS = 550;
const MOVE_TOLERANCE = 10;

export const isCoarsePointer = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

export const isNarrowScreen = () => typeof window !== 'undefined' && window.innerWidth < 768;

export function installLongPress(root: Document = document) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let start: { x: number; y: number; target: EventTarget | null } | null = null;
  let nativeFired = false;
  let suppressClick = false;

  const cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    start = null;
  };

  root.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType !== 'touch') return;
      cancel();
      nativeFired = false;
      start = { x: e.clientX, y: e.clientY, target: e.target };
      timer = setTimeout(() => {
        if (!start || nativeFired) return;
        const el = start.target as Element | null;
        el?.dispatchEvent(
          new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: start.x, clientY: start.y, button: 2 }),
        );
        suppressClick = true;
        cancel();
      }, HOLD_MS);
    },
    { passive: true },
  );
  root.addEventListener(
    'pointermove',
    (e) => {
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > MOVE_TOLERANCE) cancel();
    },
    { passive: true },
  );
  root.addEventListener('pointerup', cancel, { passive: true });
  root.addEventListener('pointercancel', cancel, { passive: true });
  root.addEventListener(
    'contextmenu',
    (e) => {
      if (e.isTrusted) {
        nativeFired = true;
        if (suppressClick) e.preventDefault();
      }
    },
    true,
  );
  // після довгого натискання не виконуємо звичайний «клік»
  root.addEventListener(
    'click',
    (e) => {
      if (suppressClick) {
        suppressClick = false;
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
}
