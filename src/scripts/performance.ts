/** Fills in the measured values. Everything comes from the visitor's own browser. */
const slot = (key: string) => document.querySelector<HTMLElement>(`[data-measure="${key}"]`);
const set = (key: string, value: string) => {
  const element = slot(key);
  if (element) element.textContent = value;
};
const drop = (key: string) => slot(key)?.closest('div')?.remove();
const number = (value: number, digits = 0) =>
  value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });

function weigh(): void {
  const page = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  const files = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
  const total = [...page, ...files].reduce((sum, entry) => sum + entry.encodedBodySize, 0);
  const script = files
    .filter((entry) => new URL(entry.name).pathname.endsWith('.js'))
    .reduce((sum, entry) => sum + entry.encodedBodySize, 0);
  set('total', `${number(total / 1024)} KB`);
  set('script', `${number(script / 1024)} KB`);
}

const kinds = PerformanceObserver.supportedEntryTypes ?? [];

if (kinds.includes('largest-contentful-paint')) {
  new PerformanceObserver((list) => {
    const last = list.getEntries().at(-1);
    if (last) set('paint', `${number(last.startTime / 1000, 2)} s`);
  }).observe({ type: 'largest-contentful-paint', buffered: true });
} else {
  const first = performance.getEntriesByName('first-contentful-paint')[0];
  if (first) set('paint', `${number(first.startTime / 1000, 2)} s`);
  else drop('paint');
}

if (kinds.includes('layout-shift')) {
  let shift = 0;
  set('shift', number(0, 3));
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
      if (!entry.hadRecentInput) shift += entry.value;
    }
    set('shift', number(shift, 3));
  }).observe({ type: 'layout-shift', buffered: true });
} else drop('shift');

document.addEventListener('flut:measure', (event) => {
  const { fps, blocks } = (event as CustomEvent<{ fps: number; blocks: number }>).detail;
  set('rate', `${fps} fps`);
  set('blocks', number(blocks));
});
if (document.documentElement.classList.contains('no-gl')) ['blocks', 'rate'].forEach(drop);

// Weigh when the section comes near; by then nearly everything has arrived.
const section = document.querySelector('#performance');
if (section) {
  new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && weigh(), {
    rootMargin: '40% 0px',
  }).observe(section);
}
