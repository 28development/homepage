/** Starts the 3D world if the browser has a real graphics card for it; otherwise the page stays as printed. */
import { Stage } from './stage';

const root = document.documentElement;
let canvas = document.querySelector<HTMLCanvasElement>('[data-flut]');
let stage: Stage | null = null;
/** How often the world was built anew after the system had taken the graphics card away. */
let returns = 0;

/** What the page is doing right now, for whoever wants to show it. */
const report = (detail: { fps: number; blocks: number; calls: number }) =>
  document.dispatchEvent(new CustomEvent('flut:measure', { detail }));

const print = () => {
  root.classList.remove('gl');
  root.classList.add('no-gl');
};

function start(): void {
  if (!canvas) return;
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    powerPreference: 'high-performance',
    failIfMajorPerformanceCaveat: true,
  });
  if (!gl) return print();
  const fail = (error: unknown) => {
    console.error(error);
    stage = null;
    print();
  };
  try {
    root.classList.remove('no-gl');
    stage = new Stage(canvas, gl);
    stage.onfail = fail;
    stage.onmeasure = report;
    stage.onlost = again;
    beat();
  } catch (error) {
    fail(error);
  }
}

/**
 * Phones take the graphics card away from pages in the background. The printed
 * page steps in, and once somebody is looking again the world is built anew.
 */
function again(): void {
  stage?.stop();
  stage = null;
  print();
  if (++returns > 4) return;
  const retry = () => {
    if (document.hidden) return void document.addEventListener('visibilitychange', retry, { once: true });
    const fresh = canvas!.cloneNode() as HTMLCanvasElement;
    canvas!.replaceWith(fresh);
    canvas = fresh;
    start();
  };
  setTimeout(retry, 500);
}

/* Single frames are only reported while the place that draws them is in view. */
const place = document.querySelector('[data-beat]')?.closest('section');
let watched = false;
function beat(): void {
  if (!stage) return;
  stage.onframe = watched
    ? (interval, cpu, gpu) => document.dispatchEvent(new CustomEvent('flut:frame', { detail: { interval, cpu, gpu } }))
    : null;
}
if (place) {
  const load = place.querySelector<HTMLFormElement>('[data-load]');
  load?.addEventListener('change', (event) => {
    stage?.load(Number((event.target as HTMLInputElement).value));
    stage?.strike(place.querySelector('#sea-stage') ?? place);
  });
  new IntersectionObserver(([entry]) => {
    watched = entry.isIntersecting;
    // The load test ends with the section, wherever the visitor goes from here.
    if (!watched && load) {
      load.reset();
      stage?.load(1);
    }
    beat();
  }).observe(place);
}

/* The stack: a project or a row under the pointer pulls out the plates it belongs to. */
const rows = [...document.querySelectorAll<HTMLElement>('[data-stack] [data-layer]')];
let picked: number[] = rows.map(() => 0);
document.addEventListener('stack:pick', (event) => stage?.mark((picked = (event as CustomEvent<number[]>).detail)));
rows.forEach((row, index) => {
  row.addEventListener('pointerenter', () => stage?.mark(rows.map((_, i) => (i === index ? 1 : 0))));
  row.addEventListener('pointerleave', () => stage?.mark(picked));
});

/* Reaching for the mail turns the ball in the contact section into a letter, and so does taking the address along. */
const reasons = new Set<string>();
const letter = (reason: string, on: boolean) => {
  if (on) reasons.add(reason);
  else reasons.delete(reason);
  stage?.change(reasons.size > 0);
};
let posted = 0;
const post = () => {
  letter('sent', true);
  clearTimeout(posted);
  posted = window.setTimeout(() => letter('sent', false), 3200);
};
document.addEventListener('page:copied', post);
document.querySelectorAll<HTMLElement>('[data-letter]').forEach((button) => {
  button.addEventListener('pointerenter', (event) => event.pointerType === 'mouse' && letter('hand', true));
  button.addEventListener('pointerleave', () => letter('hand', false));
  button.addEventListener('focus', () => button.matches(':focus-visible') && letter('focus', true));
  button.addEventListener('blur', () => letter('focus', false));
  button.addEventListener('click', post);
});

/* The main buttons and the form next to them belong together: reaching for one stirs the other. */
document.querySelectorAll<HTMLElement>('[data-stir]').forEach((button) =>
  button.addEventListener('pointerenter', (event) => {
    const form = document.querySelector(button.dataset.stir!);
    if (form && event.pointerType === 'mouse') stage?.strike(form, 0.4);
  }),
);

start();
