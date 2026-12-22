/** Starts the 3D world if the browser has a real graphics card for it; otherwise the page stays as printed. */
import { Stage } from './stage';

const root = document.documentElement;
const canvas = document.querySelector<HTMLCanvasElement>('[data-flut]');

/** What the page is doing right now, for whoever wants to show it. */
const report = (detail: { fps: number; blocks: number; calls: number }) =>
  document.dispatchEvent(new CustomEvent('flut:measure', { detail }));

function start(): void {
  if (!canvas) return;
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    powerPreference: 'high-performance',
    failIfMajorPerformanceCaveat: true,
  });
  if (!gl) return void root.classList.add('no-gl');
  const fail = (error: unknown) => {
    console.error(error);
    root.classList.remove('gl');
    root.classList.add('no-gl');
  };
  try {
    const stage = new Stage(canvas, gl);
    stage.onfail = fail;
    stage.onmeasure = report;
    plates(stage);
    beat(stage);
    // The address went into the clipboard: the ball in the contact section confirms it.
    document.addEventListener('page:copied', () => {
      const ball = document.querySelector('#end-stage');
      if (ball) stage.strike(ball);
    });
  } catch (error) {
    fail(error);
  }
}

/** Single frames are only reported while the place that draws them is in view. */
function beat(stage: Stage): void {
  const place = document.querySelector('[data-beat]')?.closest('section');
  if (!place) return;
  // The load test ends with the section, wherever the visitor goes from here.
  const load = place.querySelector<HTMLFormElement>('[data-load]');
  load?.addEventListener('change', (event) => {
    stage.load(Number((event.target as HTMLInputElement).value));
    stage.strike(place.querySelector('#sea-stage') ?? place);
  });
  new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting && load) {
      load.reset();
      stage.load(1);
    }
    stage.onframe = entry.isIntersecting
      ? (interval, cpu, gpu) =>
          document.dispatchEvent(new CustomEvent('flut:frame', { detail: { interval, cpu, gpu } }))
      : null;
  }).observe(place);
}

/** The stack: a project or a row under the pointer pulls out the plates it belongs to. */
function plates(stage: Stage): void {
  const section = document.querySelector<HTMLElement>('[data-stack]');
  if (!section) return;
  const rows = [...section.querySelectorAll<HTMLElement>('[data-layer]')];
  let picked: number[] = rows.map(() => 0);
  document.addEventListener('stack:pick', (event) => stage.mark((picked = (event as CustomEvent<number[]>).detail)));
  rows.forEach((row, index) => {
    row.addEventListener('pointerenter', () => stage.mark(rows.map((_, i) => (i === index ? 1 : 0))));
    row.addEventListener('pointerleave', () => stage.mark(picked));
  });
}

start();
