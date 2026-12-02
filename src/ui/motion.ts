/** Content changes are immediate. Inert copies supply the outgoing pixels during a swap. */
export function createUiMotion(reducedMotion: MediaQueryList) {
  const tokens = getComputedStyle(document.documentElement);
  const ease = tokens.getPropertyValue('--motion-ease').trim();
  const out = tokens.getPropertyValue('--motion-out').trim();
  const duration = Number.parseFloat(tokens.getPropertyValue('--motion-move'));
  const ignite = Number.parseFloat(tokens.getPropertyValue('--motion-ignite'));
  const timing = { duration, easing: ease, fill: 'both' } satisfies KeyframeAnimationOptions;
  const animations = new Map<Animation, () => void>();
  const fades = new WeakMap<HTMLElement, Animation>();
  const sizes = new WeakMap<HTMLElement, Animation>();

  function cancel(animation: Animation) {
    const cleanup = animations.get(animation);
    animations.delete(animation);
    animation.onfinish = null;
    animation.cancel();
    cleanup?.();
  }

  function play(
    element: HTMLElement,
    frames: Keyframe[],
    options: KeyframeAnimationOptions,
    cleanup: () => void = () => {},
  ): Animation | undefined {
    if (reducedMotion.matches || !element.animate) return;
    const animation = element.animate(frames, options);
    animations.set(animation, cleanup);
    animation.onfinish = () => cancel(animation);
    return animation;
  }

  function finishAll() {
    for (const animation of animations.keys()) cancel(animation);
  }

  const onPreference = () => {
    if (reducedMotion.matches) finishAll();
  };
  reducedMotion.addEventListener('change', onPreference);

  function resize(live: HTMLElement, update: () => void) {
    const before = live.offsetHeight;
    const previous = sizes.get(live);
    if (previous) cancel(previous);
    update();
    const after = live.offsetHeight;
    if (before === after) return;
    const effect = play(live, [{ height: `${before}px` }, { height: `${after}px` }], timing, () => sizes.delete(live));
    if (effect) sizes.set(live, effect);
  }

  function swap(live: HTMLElement, update: () => void, size = false) {
    const parent = live.parentElement;
    const before = live.offsetHeight;
    const style = getComputedStyle(live);
    if (!parent || !before || style.visibility === 'hidden' || reducedMotion.matches || !live.animate) {
      update();
      return;
    }
    const opacity = style.opacity;
    const copy = live.cloneNode(true) as HTMLElement;
    copy.classList.add('motion-copy');
    copy.inert = true;
    copy.setAttribute('aria-hidden', 'true');
    copy.removeAttribute('id');
    copy.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
    const scroll = parent.scrollTop;
    const top = live.offsetTop;
    Object.assign(copy.style, {
      top: `${top}px`, left: `${live.offsetLeft}px`,
      width: `${live.offsetWidth}px`, height: `${before}px`,
    });

    // Preserve any in-flight row arrival in the outgoing copy.
    const originals = live.querySelectorAll<HTMLElement>('*');
    const descendants = new Set(live.getAnimations({ subtree: true }).map((effect) => (effect.effect as KeyframeEffect | null)?.target));
    const copies = copy.querySelectorAll<HTMLElement>('*');
    for (let i = 0; i < originals.length; i++) {
      const original = originals[i]!;
      if (descendants.has(original)) {
        const frame = getComputedStyle(original);
        copies[i]!.style.opacity = frame.opacity;
        copies[i]!.style.transform = frame.transform;
      }
    }
    parent.append(copy);
    for (let i = 0; i < originals.length; i++) copies[i]!.scrollTop = originals[i]!.scrollTop;

    const previous = fades.get(live);
    if (previous) cancel(previous);
    if (size) resize(live, update);
    else update();
    copy.style.top = `${top + parent.scrollTop - scroll}px`;
    const fade = play(live, [{ opacity: 0 }, { opacity: 1 }], timing, () => fades.delete(live));
    if (fade) fades.set(live, fade);
    play(copy, [{ opacity }, { opacity: 0 }], timing, () => copy.remove());
  }

  return {
    swap,
    resize,
    play,
    cancel,
    out,
    ignite,
    dispose() {
      reducedMotion.removeEventListener('change', onPreference);
      finishAll();
    },
  };
}

export type UiMotion = ReturnType<typeof createUiMotion>;
