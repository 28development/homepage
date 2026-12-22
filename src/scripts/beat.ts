/**
 * The pulse of the 3D view: one column per frame, one cell per millisecond.
 * Bright cells are time spent working, dim ones are what was left until the
 * next frame. Red marks a frame that was really missed; browsers with coarse
 * clocks waver by a few milliseconds without that. Pointing at the graph holds
 * it and reads out the frame under the pointer.
 */
const BUDGET = 1000 / 60;
const TALL = 24;

export function beat(report: (work: number, budget: number) => void): void {
  const canvas = document.querySelector<HTMLCanvasElement>('[data-beat] canvas');
  const context = canvas?.getContext('2d');
  if (!canvas || !context) return;

  const past: [number, number][] = [];
  let cell = 4;
  let columns = 0;
  let held = false;

  const column = (x: number, [interval, work]: [number, number], marked = false) => {
    const gap = Math.max(1, Math.round(cell / 4));
    const spent = Math.max(1, Math.round(work));
    const missed = interval > BUDGET * 1.45;
    const total = Math.min(TALL, Math.max(1, Math.round(interval)));
    context.clearRect(x, 0, cell, canvas.height);
    for (let i = 0; i < total; i++) {
      context.fillStyle = missed && i > BUDGET ? '#e8173a' : i < spent ? '#f3f5f7' : marked ? '#8b95a3' : '#3d4550';
      context.fillRect(x, canvas.height - (i + 1) * cell + gap, cell - gap, cell - gap);
    }
  };

  const redraw = () => {
    context.clearRect(0, 0, canvas.width, canvas.height);
    past.forEach((frame, i) => column((columns - past.length + i) * cell, frame));
  };

  // Cells sit on whole device pixels, so the canvas takes the size that fits them.
  new ResizeObserver(([{ contentRect }]) => {
    const ratio = window.devicePixelRatio || 1;
    cell = Math.max(3, Math.round(4 * ratio));
    columns = Math.floor((contentRect.width * ratio) / cell);
    canvas.width = columns * cell;
    canvas.height = TALL * cell;
    canvas.style.width = `${canvas.width / ratio}px`;
    canvas.style.height = `${canvas.height / ratio}px`;
    past.splice(0, Math.max(0, past.length - columns));
    redraw();
  }).observe(canvas.parentElement!);

  const note = document.querySelector<HTMLElement>('[data-beat-note]');
  const usual = note?.textContent ?? '';
  const ms = (value: number) => `${value.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ms`;
  canvas.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || !note) return;
    held = true;
    const at = Math.floor((event.offsetX / canvas.clientWidth) * columns);
    const frame = past[at - columns + past.length];
    redraw();
    if (frame) column(at * cell, frame, true);
    note.textContent = frame ? `${ms(frame[1])} gerechnet, nächstes Bild nach ${ms(frame[0])}` : usual;
  });
  canvas.addEventListener('pointerleave', () => {
    held = false;
    if (note) note.textContent = usual;
    redraw();
  });

  let sum = 0;
  let count = 0;
  document.addEventListener('flut:frame', (event) => {
    const { interval, cpu, gpu } = (event as CustomEvent<{ interval: number; cpu: number; gpu: number | null }>).detail;
    const work = cpu + (gpu ?? 0);
    const frame: [number, number] = [interval, work];
    if (!held) past.push(frame);
    if (past.length > columns) past.shift();
    if (columns > 0 && !held) {
      // Everything moves on by one column; only the newest has to be drawn.
      context.globalCompositeOperation = 'copy';
      context.drawImage(canvas, -cell, 0);
      context.globalCompositeOperation = 'source-over';
      column((columns - 1) * cell, frame);
    }
    sum += work;
    if (++count === 45) {
      report(sum / count, BUDGET);
      sum = count = 0;
    }
  });
}
