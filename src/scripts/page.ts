/** Page behaviour that has nothing to do with 3D. */
const root = document.documentElement;

/**
 * Groups in which one mark moves from entry to entry instead of every entry
 * having its own: the dot in the navigation, the plate below the project
 * names, the line below the load test. Styles get place and size of the entry.
 */
const groups = new Map<Element, () => void>();
function glide(group: HTMLElement, entries: HTMLElement[], chosen: () => HTMLElement | undefined): void {
  const mark = group.querySelector<HTMLElement>('[data-glide-mark]');
  if (!mark) return;
  let pointed: HTMLElement | undefined;
  const place = (instant = false) => {
    const entry = pointed ?? chosen();
    // The first time, and when the page changes size, the mark is simply there.
    const jump = instant || !mark.classList.contains('is-placed');
    if (entry && entry.offsetWidth) {
      if (jump) mark.style.transitionProperty = 'scale';
      const box = entry.getBoundingClientRect();
      const base = group.getBoundingClientRect();
      mark.style.setProperty('--glide-x', `${box.left - base.left}px`);
      mark.style.setProperty('--glide-y', `${box.top - base.top}px`);
      mark.style.setProperty('--glide-w', `${box.width}px`);
      mark.style.setProperty('--glide-h', `${box.height}px`);
      if (jump) {
        void mark.offsetWidth;
        mark.style.transitionProperty = '';
      }
    }
    mark.classList.toggle('is-placed', !!entry);
  };
  if (group.matches('nav')) {
    for (const entry of entries) {
      entry.addEventListener('pointerenter', (event) => {
        if (event.pointerType !== 'mouse') return;
        pointed = entry;
        place();
      });
    }
    group.addEventListener('pointerleave', () => {
      pointed = undefined;
      place();
    });
  }
  group.addEventListener('change', () => place());
  group.addEventListener('reset', () => setTimeout(place));
  const resized = new ResizeObserver(() => place(true));
  [group, ...entries].forEach((element) => resized.observe(element));
  groups.set(group, place);
}

document.querySelectorAll<HTMLElement>('[data-glide]').forEach((group) => {
  if (group.matches('nav')) {
    glide(group, [...group.querySelectorAll('a')], () => group.querySelector<HTMLElement>('[aria-current]') ?? undefined);
  } else {
    glide(group, [...group.querySelectorAll('label')], () => group.querySelector('input:checked')?.closest('label') ?? undefined);
  }
});

/* The header takes the colours of the ground it stands on and makes room while reading down. */
const bar = document.querySelector<HTMLElement>('[data-bar]');
const grounds = [...document.querySelectorAll<HTMLElement>('[data-ground]')];
if (bar && grounds.length) {
  const tint = document.querySelector('meta[name="theme-color"]');
  const colours: Record<string, string> = {};
  const colour = (ground: string) => (colours[ground] ??= getComputedStyle(root).getPropertyValue(`--${ground}`).trim());
  const links = [...document.querySelectorAll<HTMLAnchorElement>('[data-bar] nav a, [data-menu] nav a')];
  const nav = bar.querySelector('nav');
  let here: string | undefined;
  let lastY = window.scrollY;
  let queued = false;
  const update = () => {
    queued = false;
    const y = window.scrollY;
    const under = (line: number) => grounds.findLast((section) => section.getBoundingClientRect().top <= line);
    const ground = under(bar.offsetHeight / 2)?.dataset.ground ?? 'stone';
    if (!bar.classList.contains(`g-${ground}`)) {
      bar.classList.remove('g-stone', 'g-white', 'g-ink');
      bar.classList.add(`g-${ground}`);
    }
    // The browser's own frame takes part: its bar on phones, and what shows when pulling past the end.
    const middle = under(window.innerHeight / 2)?.dataset.ground ?? 'stone';
    if (root.dataset.now !== middle) {
      root.dataset.now = middle;
      root.style.setProperty('--now', colour(middle));
    }
    if (tint && tint.getAttribute('content') !== colour(ground)) tint.setAttribute('content', colour(ground));
    bar.classList.toggle('is-on', y > 8);
    if (Math.abs(y - lastY) > 6 || y <= 60) {
      bar.classList.toggle('is-away', y > lastY && y > 60);
      lastY = y;
    }
    const current = under(window.innerHeight * 0.4)?.id;
    if (current === here) return;
    here = current;
    for (const link of links) {
      if (current && link.hash === `#${current}`) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
    if (nav) groups.get(nav)?.();
  };
  window.addEventListener('scroll', () => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(update);
    }
  }, { passive: true });
  update();
}

/* Phone menu: choosing a place closes it. */
const menu = document.querySelector<HTMLElement>('[data-menu]');
menu?.addEventListener('click', (event) => {
  if ((event.target as Element).closest('a')) menu.hidePopover();
});

/* Motion switch. */
const switches = document.querySelectorAll<HTMLButtonElement>('[data-motion-toggle]');
const label = () => {
  const reduced = root.dataset.motion !== 'full';
  switches.forEach((button) => (button.textContent = reduced ? 'Bewegung einschalten' : 'Bewegung reduzieren'));
};
switches.forEach((button) =>
  button.addEventListener('click', () => {
    const next = root.dataset.motion === 'full' ? 'reduced' : 'full';
    root.dataset.motion = next;
    try {
      localStorage.setItem('motion', next);
    } catch {
      /* private mode */
    }
    label();
    document.dispatchEvent(new CustomEvent('motionchange'));
  }),
);
label();

/* Copy the address. */
document.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach((button) => {
  const text = button.querySelector<HTMLElement>('span > span') ?? button;
  const before = text.textContent!;
  let wanted = before;
  let back = 0;
  // The old words leave at the top, the new ones come up from below.
  const say = async (words: string) => {
    if (wanted === words) return;
    wanted = words;
    const moving = root.dataset.motion === 'full';
    if (moving) await text.animate({ translate: '0 -115%' }, { duration: 90, easing: 'ease-in' }).finished;
    text.textContent = wanted;
    if (moving) text.animate({ translate: ['0 115%', '0 0'] }, { duration: 380, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
  };
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copy!);
      document.dispatchEvent(new CustomEvent('page:copied'));
      say('Adresse kopiert');
    } catch {
      say(button.dataset.copy!);
    }
    clearTimeout(back);
    back = window.setTimeout(() => say(before), 2600);
  });
});

/* Stack: which project uses what. */
const stack = document.querySelector<HTMLElement>('[data-stack]');
stack?.addEventListener('change', (event) => {
  const id = (event.target as HTMLInputElement).value;
  stack.toggleAttribute('data-picked', id !== '');
  const layers = [...stack.querySelectorAll<HTMLElement>('[data-layer]')].map((row) => {
    let used = 0;
    row.querySelectorAll<HTMLElement>('[data-in]').forEach((item) => {
      const hit = id !== '' && item.dataset.in!.split(' ').includes(id);
      item.classList.toggle('is-used', hit);
      if (hit) used = 1;
    });
    return used;
  });
  document.dispatchEvent(new CustomEvent('stack:pick', { detail: layers }));
});
