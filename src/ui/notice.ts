import type { UiMotion } from './motion.ts';

/** One quiet line at the top for load errors and warnings; fades after a while or on click. */
export function createNotice(root: HTMLElement, motion: UiMotion): { show(text: string): void; dispose(): void } {
  root.classList.add('notice', 'surface');
  root.setAttribute('role', 'status');
  const message = document.createElement('span');
  message.className = 'notice-text';
  root.replaceChildren(message);
  let timer = 0;
  const hide = () => {
    root.classList.remove('is-open');
    root.setAttribute('aria-hidden', 'true');
  };
  hide();
  root.addEventListener('click', hide);
  return {
    show(text) {
      root.removeAttribute('aria-hidden');
      if (message.textContent !== text) {
        const update = () => (message.textContent = text);
        if (root.classList.contains('is-open')) motion.swap(message, update);
        else update();
      }
      root.title = text;
      root.classList.add('is-open');
      clearTimeout(timer);
      timer = window.setTimeout(hide, 8000);
    },
    dispose() {
      clearTimeout(timer);
      root.removeEventListener('click', hide);
    },
  };
}
