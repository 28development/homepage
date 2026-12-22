/** Fills in the measured values. Everything comes from the visitor's own browser. */
import { beat } from './beat';

const root = document.documentElement;
const section = document.querySelector<HTMLElement>('#performance');
const slot = (key: string) => section?.querySelector<HTMLElement>(`[data-measure="${key}"]`) ?? null;
const row = (key: string) => slot(key)?.closest<HTMLElement>('[data-row]') ?? null;
const drop = (key: string) => row(key)?.remove();
const number = (value: number, digits = 0) =>
  value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/* ------------------------------------------------------------------ dials */

/** A value on its way to where it was measured. Counts up once when the section comes into view. */
interface Dial {
  shown: number;
  target: number;
  text: (value: number) => string;
}
const dials = new Map<string, Dial>();
let seen = false;
let turning = 0;

const print = (key: string, { shown, text }: Dial) => {
  const element = slot(key);
  const next = text(shown);
  if (element && element.textContent !== next) element.textContent = next;
};

function turn(now: number): void {
  const dt = Math.min(0.05, (now - turning) / 1000);
  turning = now;
  let busy = false;
  for (const [key, dial] of dials) {
    const gap = dial.target - dial.shown;
    if (gap === 0) continue;
    if (Math.abs(gap) <= Math.abs(dial.target) * 0.002) dial.shown = dial.target;
    else {
      dial.shown += gap * (1 - Math.exp(-dt * 6));
      busy = true;
    }
    print(key, dial);
  }
  if (busy) requestAnimationFrame(turn);
  else turning = 0;
}

/** `share`: how much of the recommended limit is used up; drawn as the bright part of the rule below. */
function set(key: string, target: number, text: Dial['text'], share?: number): void {
  const dial = dials.get(key) ?? { shown: 0, target, text };
  Object.assign(dial, { target, text });
  dials.set(key, dial);
  if (share !== undefined) {
    const line = row(key);
    line?.style.setProperty('--used', Math.min(1, share).toFixed(4));
    line?.toggleAttribute('data-over', share > 1);
    line?.setAttribute('data-known', '');
  }
  if (!seen || root.dataset.motion !== 'full' || dial.shown === target) {
    dial.shown = target;
    print(key, dial);
  } else if (!turning) {
    turning = performance.now();
    requestAnimationFrame(turn);
  }
}

if (section) {
  // Weigh when the section comes near; by then nearly everything has arrived.
  new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && weigh(), {
    rootMargin: '40% 0px',
  }).observe(section);

  const rows = section.querySelector('[data-rows]');
  const curtain = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      curtain.disconnect();
      seen = true;
      section.setAttribute('data-seen', '');
      if (root.dataset.motion !== 'full') return;
      for (const dial of dials.values()) dial.shown = 0;
      turning = performance.now();
      requestAnimationFrame(turn);
    },
    { threshold: 0.5 },
  );
  if (rows) curtain.observe(rows);
}

/* --------------------------------------------------------------- transfer */

function weigh(): void {
  const page = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  const files = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
  const sum = (entries: PerformanceResourceTiming[]) =>
    entries.reduce((total, entry) => total + entry.encodedBodySize, 0) / 1024;
  set('total', sum([...page, ...files]), (value) => `${number(value)} KB`);
  set('script', sum(files.filter((entry) => new URL(entry.name).pathname.endsWith('.js'))), (value) => number(value));
}

/* ------------------------------------------------------------- web vitals */

const kinds = PerformanceObserver.supportedEntryTypes ?? [];
const seconds = (value: number) => `${number(value, 2)} s`;

if (kinds.includes('largest-contentful-paint')) {
  let known = false;
  const read = (entries: PerformanceEntry[]) => {
    const last = entries.at(-1);
    if (!last) return;
    known = true;
    set('paint', last.startTime / 1000, seconds, last.startTime / 2500);
  };
  const watcher = new PerformanceObserver((list) => read(list.getEntries()));
  watcher.observe({ type: 'largest-contentful-paint', buffered: true });
  // Pictures that only appear while scrolling are not the main content; some browsers count them all the same.
  const stop = () => {
    read(watcher.takeRecords());
    if (!known) return;
    watcher.disconnect();
    for (const kind of ['scroll', 'pointerdown', 'keydown']) window.removeEventListener(kind, stop);
  };
  for (const kind of ['scroll', 'pointerdown', 'keydown']) window.addEventListener(kind, stop, { passive: true });
} else {
  const first = performance.getEntriesByName('first-contentful-paint')[0];
  if (first) set('paint', first.startTime / 1000, seconds, first.startTime / 2500);
  else drop('paint');
}

if (kinds.includes('layout-shift')) {
  let shift = 0;
  const show = () => set('shift', shift, (value) => number(value, 3), shift / 0.1);
  show();
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
      if (!entry.hadRecentInput) shift += entry.value;
    }
    show();
  }).observe({ type: 'layout-shift', buffered: true });
} else drop('shift');

if (kinds.includes('event')) {
  const ask = slot('input');
  if (ask && window.matchMedia('(hover: none)').matches) ask.textContent = 'Zum Messen tippen';
  // The slowest answer to a click, tap or key so far. Browsers only report answers from 16 ms up.
  let worst = 0;
  const quick = () => {
    if (worst > 0) return;
    const element = slot('input');
    if (element) element.textContent = 'unter 16 ms';
    row('input')?.style.setProperty('--used', String(16 / 200));
    row('input')?.setAttribute('data-known', '');
  };
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as (PerformanceEntry & { interactionId?: number })[]) {
      if (entry.interactionId) worst = Math.max(worst, entry.duration);
    }
    if (worst > 0) set('input', worst, (value) => `${number(value)} ms`, worst / 200);
  }).observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
  for (const kind of ['click', 'keyup']) {
    window.addEventListener(kind, () => setTimeout(quick, 400), { passive: true });
  }
} else drop('input');

/* --------------------------------------------------------------------- 3D */

document.addEventListener('flut:measure', (event) => {
  const { fps, blocks } = (event as CustomEvent<{ fps: number; blocks: number }>).detail;
  if (fps) set('rate', fps, (value) => `${number(value)} fps`);
  section?.querySelectorAll<HTMLElement>('[data-blocks]').forEach((option) => {
    const text = number(blocks * Number(option.dataset.blocks));
    if (option.textContent !== text) option.textContent = text;
  });
});

if (root.classList.contains('no-gl')) {
  drop('work');
  section?.querySelector('[data-load]')?.closest('[data-row]')?.remove();
  section?.querySelector('[data-beat]')?.remove();
} else {
  beat((work, budget) => set('work', work, (value) => `${number(value, 1)} ms`, work / budget));
}
