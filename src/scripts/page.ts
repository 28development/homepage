/** Page behaviour that has nothing to do with 3D. */
const root = document.documentElement;

/* The header takes the colours of the ground it stands on and makes room while reading down. */
const bar = document.querySelector<HTMLElement>('[data-bar]');
const grounds = [...document.querySelectorAll<HTMLElement>('[data-ground]')];
if (bar && grounds.length) {
  const tint = document.querySelector('meta[name="theme-color"]');
  const colour = (ground: string) => getComputedStyle(root).getPropertyValue(`--${ground}`).trim();
  const links = [...bar.querySelectorAll<HTMLAnchorElement>('nav a')];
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
    for (const link of links) {
      if (current && link.hash === `#${current}`) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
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
  const text = button.querySelector('span') ?? button;
  const before = text.textContent;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copy!);
      text.textContent = 'Adresse kopiert';
    } catch {
      text.textContent = button.dataset.copy!;
    }
    setTimeout(() => (text.textContent = before), 2600);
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
