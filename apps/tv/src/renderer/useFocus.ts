import { useLayoutEffect } from 'react';
import { nextFocus } from '@nexus/input';
import type { Direction } from '@nexus/input';

const controlSelector = 'button[data-focus]:not(:disabled)';

function controls() {
  return Array.from(document.querySelectorAll<HTMLButtonElement>(controlSelector))
    .filter(button => button.getClientRects().length > 0);
}

function focus(button: HTMLButtonElement) {
  button.focus({ preventScroll: true });
  button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

export function useRestoreFocus(view: unknown, preferred: string, readiness: string, fallback: string) {
  useLayoutEffect(() => {
    const buttons = controls();
    const target = buttons.find(button => button.dataset.focus === preferred)
      ?? buttons.find(button => button.dataset.focus === fallback)
      ?? buttons[0];
    if (target) focus(target);
    // Only navigation and requested focus changes should reassign focus.
  }, [view, preferred, readiness, fallback]);
}

export function moveFocus(direction: Direction) {
  const buttons = controls();
  const boxes = buttons.map(button => {
    const { top, right, bottom, left } = button.getBoundingClientRect();
    return { id: button.dataset.focus ?? '', top, right, bottom, left };
  });
  const current = boxes[buttons.findIndex(button => button === document.activeElement)];
  if (!current) {
    if (buttons[0]) focus(buttons[0]);
    return;
  }
  const next = nextFocus(current, boxes, direction);
  const target = buttons.find(button => button.dataset.focus === next);
  if (target) focus(target);
}

export function selectFocusedControl(event: KeyboardEvent) {
  // Let the browser activate the focused control for an ordinary Enter.
  if (event.key === 'Enter' && !event.repeat) return;
  event.preventDefault();
  if (event.repeat) return;
  const button = controls().find(control => control === document.activeElement);
  button?.click();
}
