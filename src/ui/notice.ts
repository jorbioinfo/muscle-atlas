/** One quiet line at the top for load errors and warnings; fades after a while or on click. */
export function createNotice(root: HTMLElement): { show(text: string): void; dispose(): void } {
  root.classList.add('notice', 'surface');
  root.setAttribute('role', 'status');
  let timer = 0;
  const hide = () => root.classList.remove('is-open');
  root.addEventListener('click', hide);
  return {
    show(text) {
      root.textContent = text;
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
