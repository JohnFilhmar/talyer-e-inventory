import { useEffect, type RefObject } from 'react';

/**
 * Call `onOutside` when the user presses anywhere outside `ref`'s element,
 * while `active` is true. Listens on pointerdown rather than click, so a menu
 * closes before a click on whatever sits behind it lands.
 *
 * @param ref - The element that counts as inside, such as a menu and its input.
 * @param active - Listen only while this is true, e.g. while the menu is open.
 * @param onOutside - Runs on each press outside; usually closes the menu.
 */
export function useClickOutside(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  onOutside: () => void
): void {
  useEffect(() => {
    if (!active) return;

    const onPointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) onOutside();
    };

    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [ref, active, onOutside]);
}
