/**
 * The direction. Every element with `data-scene` asks for a form, its
 * `data-stage` says where on the page the form stands. This module turns the
 * scroll position into "between form 7 and form 8, 40 % of the way", and that
 * into one frame for the renderer.
 */
import type { Built, Job, ShapeName } from './shapes';
// Part of this file, so that the first form does not wait for one more request.
import Shapes from './shapes.worker.ts?worker&inline';
import { Renderer, type Frame, type Look } from './renderer';
import { clamp, follow, linear, mix, smooth, turn, type Vec3 } from './maths';

/** The material of the model: white, one grey, one dark, and the red of the logo's dot. */
const PAPER = linear('#e9ebee');
const SILVER = linear('#aeb7c2');
const COAL = linear('#2b2f37');
const RED = linear('#e8173a');
const GROUND: Record<string, Vec3> = { stone: linear('#e3e6ea'), white: linear('#fafbfc'), ink: linear('#14171c') };

interface Style {
  shape: ShapeName;
  colours: Vec3[];
  yaw?: number;
  pitch?: number;
  /** Radians per second. */
  spin?: number;
  /** How much of its stage the form takes up. */
  fill?: number;
  relief?: number;
  /** Distance to the page behind, in units of the form. */
  gap?: number;
  /** Built without a back: it only turns as far as nobody notices. */
  front?: boolean;
}

const on = (shape: ShapeName, more: Partial<Style> = {}): Style => ({ shape, colours: [PAPER, RED, SILVER, COAL], ...more });
const STYLES: Record<string, Style> = {
  lost: { shape: 'lost', colours: [PAPER, RED], yaw: -0.34, pitch: 0.2, fill: 0.88, gap: 0.4 },
  mark: { shape: 'mark', colours: [PAPER, RED], yaw: -0.46, pitch: 0.2, fill: 0.94, gap: 0.3, front: true },
  picture: { shape: 'picture', colours: [PAPER], relief: 0.16, fill: 1, gap: 0.05 },
  browser: on('browser', { yaw: 0.5, pitch: 0.26, fill: 0.86, gap: 0.34 }),
  phone: on('phone', { yaw: -0.55, pitch: 0.16, fill: 0.8, gap: 0.3 }),
  servers: on('servers', { yaw: 0.62, pitch: 0.42, fill: 0.66, gap: 0.9 }),
  agents: on('agents', { spin: 0.22, pitch: 0.2, fill: 0.8, gap: 1.1 }),
  knot: on('knot', { yaw: 0.3, pitch: 0.12, fill: 0.84, gap: 0.6 }),
  stack: { shape: 'stack', colours: Array(6).fill(PAPER), yaw: 0.72, pitch: 0.46, fill: 0.94, gap: 0.5 },
  sea: { shape: 'sea', colours: [PAPER, RED], pitch: 0.18 },
  portrait: { shape: 'picture', colours: [PAPER], relief: 0.2, fill: 1, gap: 0.05 },
  dot: { shape: 'dot', colours: [RED], spin: 0.25, pitch: 0.3, fill: 0.9, gap: 1 },
  letter: { shape: 'letter', colours: [PAPER, RED], yaw: -0.42, pitch: 0.24, fill: 0.9, gap: 0.7 },
};

/** Forms in which something goes on; the shader knows them by their number. */
const WORK = ['servers', 'agents', 'browser', 'phone', 'knot'];

interface Scene {
  element: HTMLElement;
  name: string;
  style: Style;
  layer: number;
  ground: Vec3;
  picture: number;
  aspect: number;
  image: HTMLImageElement | null;
  /** What the image was last told, so that it is only told what is new. */
  sharp: string;
  hole: string;
  colours: Float32Array;
  stage: HTMLElement;
  /** What the form turns into while somebody asks for it. */
  other: Scene | null;
  /** The stretch of the page, seen from the middle of the window, in which the form stands complete. */
  from: number;
  to: number;
}

const TAU = Math.PI * 2;

const pack = (colours: Vec3[]): Float32Array => {
  const out = new Float32Array(18);
  for (let i = 0; i < 6; i++) out.set(colours[Math.min(i, colours.length - 1)], i * 3);
  return out;
};

export interface Pulse {
  fps: number;
  blocks: number;
  calls: number;
}

export class Stage {
  /** Called about once a second with what was measured. */
  onmeasure: ((pulse: Pulse) => void) | null = null;
  /** Called for every frame while set: time since the last one, and the time it took the processor and the graphics card. */
  onframe: ((interval: number, cpu: number, gpu: number | null) => void) | null = null;

  /** Called when the graphics card cannot do it after all. */
  onfail: ((error: unknown) => void) | null = null;

  /** Called when the system takes the graphics card away, as phones do with pages in the background. */
  onlost: (() => void) | null = null;

  private ending = new AbortController();
  private watcher: ResizeObserver | null = null;
  private opening = false;
  private scenes: Scene[] = [];
  private half: [number, number][] = [];
  private ready: boolean[] = [];
  private pictureReady: boolean[] = [];
  private renderer: Renderer;
  private worker: Worker;
  private budget: number;

  private width = 1;
  private height = 1;
  private narrow = false;
  private ratio: number;
  private aspect = 0;

  /** Where we are between the forms: 7.4 is on the way from form 7 to form 8. */
  private place = 0;
  private intro = 0;
  private running = false;
  private last = 0;
  private time = 0;
  private awake = 1;
  private touched = 0;
  private scrolled = 0;
  private mouse = { x: 0, y: 0, tx: 0, ty: 0, force: 0, moved: -1e9 };
  private pulse = { x: 0, y: 0, age: 9, force: 1 };
  /** The forms have weight: scrolling tips them over a little, and they swing back. */
  private lean = { x: 0, v: 0, scroll: 0 };
  /** What the canvas shows when it shows something that does not move: nothing at all, or a finished picture. */
  private shown = '';
  /** How far the picture under the pointer has opened. */
  private hole = 0;
  /**
   * A form taken by the hand: how far it is turned out of its pose, how fast it
   * still turns, and where it comes to rest.
   */
  private grip = { held: false, id: -1, x: 0, y: 0, reach: 1, at: 0, yaw: 0, pitch: 0, vyaw: 0, vpitch: 0, home: 0 };
  /** Where a press began, to tell a click from a drag. */
  private press = { id: -1, x: 0, y: 0 };
  /** How far the form has become its other one, and whether it should. */
  private changed = 0;
  private asked = false;
  private lift = new Float32Array(6);
  private glow = new Float32Array(6);
  private marked = new Float32Array(6);
  private deltas: number[] = [];
  private measured = 0;
  private view = 1;
  private slow = 0;

  constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.canvas = canvas;
    // Phones, upright or lying down; a low laptop window is no phone.
    const small = Math.min(window.innerWidth, window.innerHeight * 1.6) < 700;
    const row = small ? 76 : 104;
    this.budget = row * row;
    this.ratio = Math.min(window.devicePixelRatio || 1, 2);

    const layers = new Map<string, number>();
    let pictures = 0;
    const make = (element: HTMLElement, name: string | undefined): Scene | null => {
      const style = name && STYLES[name];
      if (!style) return null;
      const image = element.querySelector<HTMLImageElement>('img[data-sharp]');
      const key = name + (image ? pictures : '');
      if (!layers.has(key)) layers.set(key, layers.size);
      const ground = element.closest<HTMLElement>('[data-ground]')?.dataset.ground ?? 'ink';
      return {
        element,
        name,
        style,
        layer: layers.get(key)!,
        ground: GROUND[ground],
        picture: image ? pictures++ : -1,
        aspect: name === 'portrait' ? 0.8 : 1.6,
        image,
        sharp: '',
        hole: '',
        colours: pack(style.colours),
        stage: element,
        other: null,
        from: 0,
        to: 0,
      };
    };
    document.querySelectorAll<HTMLElement>('[data-scene]').forEach((element) => {
      const scene = make(element, element.dataset.scene);
      if (!scene) return;
      scene.other = make(element, element.dataset.other);
      this.scenes.push(scene);
    });

    this.renderer = new Renderer(gl, row, layers.size, pictures, small ? 1024 : 2048);
    this.worker = new Shapes();
    this.worker.addEventListener('message', (event: MessageEvent<Built>) => this.receive(event.data));

    this.resize();
    this.order(this.scenes.filter((scene) => scene.name === 'mark' || scene.name === 'sea'));
    this.order(this.scenes.filter((scene) => scene.name !== 'mark' && scene.name !== 'sea'));
    this.order(this.scenes.flatMap((scene) => scene.other ?? []));

    for (const { image, picture } of this.scenes) {
      if (!image) continue;
      const take = () => {
        this.renderer.setPicture(picture, image);
        this.pictureReady[picture] = true;
        this.wake();
      };
      if (image.complete && image.naturalWidth) take();
      else image.addEventListener('load', take, { once: true });
    }

    this.listen();
  }

  private canvas: HTMLCanvasElement;

  private get still(): boolean {
    return document.documentElement.dataset.motion !== 'full';
  }

  /* -------------------------------------------------------------- forms */

  private order(scenes: Scene[]): void {
    const asked = new Set<number>();
    const jobs: Job[] = [];
    for (const scene of scenes) {
      if (asked.has(scene.layer)) continue;
      asked.add(scene.layer);
      jobs.push({
        layer: scene.layer,
        shape: scene.style.shape,
        aspect: scene.name === 'sea' ? this.width / this.height : scene.aspect,
      });
    }
    if (jobs.length) this.worker.postMessage({ jobs, budget: this.budget, narrow: this.narrow });
  }

  private receive(built: Built): void {
    this.renderer.setShape(built.layer, built.data);
    this.half[built.layer] = built.half;
    const first = !this.ready.some(Boolean);
    this.ready[built.layer] = true;
    // The opening needs the sea too, where there is one.
    const other = this.scenes.find((scene) => scene.name === 'sea') ?? this.scenes[0];
    if (!this.running && !this.last && this.ready[other.layer]) this.open();
    else if (!first) this.wake();
  }

  /** Curtain up, as soon as the shaders are there too. At the top of the page the mark rises out of the sea. */
  private open(): void {
    if (this.opening) return;
    this.opening = true;
    const begin = () => {
      try {
        if (this.renderer.compiled()) this.begin();
        else setTimeout(begin, 24);
      } catch (error) {
        this.onfail?.(error);
      }
    };
    begin();
  }

  private begin(): void {
    document.documentElement.classList.add('gl');
    this.lean.scroll = window.scrollY;
    this.report(0);
    this.measure();
    this.place = this.wanted();
    if (!this.still && this.place < 0.5) {
      this.intro = 0.999;
      this.place = this.intro;
    }
    this.wake();
  }

  /* ------------------------------------------------------------- layout */

  private resize(): void {
    this.width = this.canvas.clientWidth || window.innerWidth;
    this.height = this.canvas.clientHeight || window.innerHeight;
    this.narrow = this.width <= 760;
    this.renderer.resize(this.width, this.height, this.ratio);
    const aspect = this.width / this.height;
    if (this.aspect && Math.abs(aspect / this.aspect - 1) > 0.12) {
      this.order(this.scenes.filter((scene) => scene.name === 'sea'));
      this.aspect = aspect;
    }
    this.aspect ||= aspect;
    this.measure();
  }

  private measure(): void {
    const scroll = window.scrollY;
    const view = (this.view = window.innerHeight);
    let previous = -Infinity;
    for (const scene of this.scenes) {
      const inline = scene.element.querySelector<HTMLElement>('[data-stage-inline]');
      scene.stage =
        inline && inline.clientHeight > 0
          ? inline
          : (document.querySelector<HTMLElement>(scene.element.dataset.stage ?? '') ?? scene.element);
      const box = scene.element.getBoundingClientRect();
      const top = box.top + scroll;
      const margin = Math.min(view * 0.28, box.height * 0.32);
      // A change never takes longer than three quarters of a window.
      scene.from = Math.max(top + margin, previous);
      scene.to = Math.max(top + box.height - margin, scene.from);
      previous = scene.to;
    }
    if (this.scenes[0]) this.scenes[0].from = -Infinity;
  }

  /** The place the scroll position asks for. */
  private wanted(): number {
    const { scenes, view } = this;
    const middle = window.scrollY + view / 2;
    for (let i = 0; i < scenes.length; i++) {
      if (middle <= scenes[i].to || i === scenes.length - 1) return i;
      const next = scenes[i + 1];
      if (middle < next.from) {
        const start = Math.max(scenes[i].to, next.from - view * 0.75);
        return i + clamp((middle - start) / Math.max(1, next.from - start));
      }
    }
    return 0;
  }

  /* -------------------------------------------------------------- input */

  private listen(): void {
    const { signal } = this.ending;
    window.addEventListener('scroll', () => {
      this.scrolled = performance.now();
      this.wake();
    }, { passive: true, signal });
    window.addEventListener('resize', () => {
      this.shown = '';
      this.resize();
      this.wake();
    }, { signal });
    this.watcher = new ResizeObserver(() => {
      this.measure();
      this.wake();
    });
    this.watcher.observe(document.body);
    window.addEventListener('pointermove', (event) => {
      this.drag(event);
      if (event.pointerType === 'touch') return;
      this.mouse.tx = event.clientX - this.width / 2;
      this.mouse.ty = this.height / 2 - event.clientY;
      this.mouse.moved = performance.now();
      this.wake();
    }, { passive: true, signal });
    window.addEventListener('pointerdown', (event) => {
      const target = event.target as Element;
      if (event.button || !event.isPrimary || target.closest?.('a, button, input, label')) return;
      this.press = { id: event.pointerId, x: event.clientX, y: event.clientY };
      const handle = target.closest?.<HTMLElement>('[data-turn]');
      if (!handle) return;
      Object.assign(this.grip, { held: true, id: event.pointerId, x: event.clientX, y: event.clientY, reach: handle.clientWidth, at: event.timeStamp, vyaw: 0, vpitch: 0 });
      handle.setPointerCapture(event.pointerId);
      document.documentElement.classList.add('is-turning');
      this.wake();
    }, { passive: true, signal });
    const release = (event: PointerEvent) => {
      const { grip, press } = this;
      if (grip.held && event.pointerId === grip.id) {
        grip.held = false;
        document.documentElement.classList.remove('is-turning');
        // Held still before letting go: no swing left.
        if (event.timeStamp - grip.at > 90) grip.vyaw = grip.vpitch = 0;
        grip.home = grip.yaw + grip.vyaw * 0.35;
        this.wake();
      }
      // A press that went nowhere was a click: a ring runs through the blocks.
      const click = event.type === 'pointerup' && event.pointerId === press.id && Math.hypot(event.clientX - press.x, event.clientY - press.y) < 6;
      press.id = -1;
      if (!click || this.still) return;
      this.pulse = { x: event.clientX - this.width / 2, y: this.height / 2 - event.clientY, age: 0, force: 1 };
      this.wake();
    };
    window.addEventListener('pointerup', release, { passive: true, signal });
    window.addEventListener('pointercancel', release, { passive: true, signal });
    document.addEventListener('motionchange', () => this.wake(), { signal });
    this.canvas.addEventListener('webglcontextlost', () => this.onlost?.(), { signal });
  }

  /** The form follows the hand, one full width for half a turn. */
  private drag(event: PointerEvent): void {
    const { grip } = this;
    if (!grip.held || event.pointerId !== grip.id) return;
    const angle = Math.PI / Math.max(220, grip.reach);
    const yaw = (event.clientX - grip.x) * angle;
    const pitch = (event.clientY - grip.y) * angle * 0.7;
    const dt = Math.max(1, event.timeStamp - grip.at) / 1000;
    grip.yaw += yaw;
    grip.pitch = clamp(grip.pitch + pitch, -0.9, 0.9);
    grip.vyaw = clamp(mix(grip.vyaw, yaw / dt, 0.4), -14, 14);
    grip.vpitch = clamp(mix(grip.vpitch, pitch / dt, 0.4), -6, 6);
    grip.x = event.clientX;
    grip.y = event.clientY;
    grip.at = event.timeStamp;
    this.wake();
  }

  /** Lets go of everything, so that a new stage can take over. */
  stop(): void {
    this.running = false;
    document.documentElement.classList.remove('is-turning');
    this.ending.abort();
    this.watcher?.disconnect();
    this.worker.terminate();
  }

  /** Load test: draws every block as split × split slimmer ones. */
  load(split: number): void {
    if (this.renderer.split === split) return;
    this.renderer.split = split;
    this.deltas = [];
    this.slow = 0;
    this.shown = '';
    this.report(0);
    this.wake();
  }

  /** Sends a ring through the blocks, starting in the middle of an element. */
  strike(element: Element, force = 1): void {
    if (this.still) return;
    const box = element.getBoundingClientRect();
    this.pulse = { x: box.left + box.width / 2 - this.width / 2, y: this.height / 2 - box.top - box.height / 2, age: 0, force };
    this.wake();
  }

  /** Asks a form to be its other one for a while. */
  change(other: boolean): void {
    this.asked = other;
    this.wake();
  }

  /** Marks plates of the stack, 0–1 each. */
  mark(plates: number[]): void {
    this.marked.set(plates);
    this.wake();
  }

  /* --------------------------------------------------------------- loop */

  private wake(): void {
    this.touched = performance.now();
    if (this.running || !document.documentElement.classList.contains('gl')) return;
    this.running = true;
    this.last = 0;
    requestAnimationFrame(this.tick);
  }

  private tick = (now: number): void => {
    if (!this.running) return;
    // While a form only breathes, screens with 120 pictures a second get every other one.
    const calm = !this.onframe && !this.intro && Number.isInteger(this.place) && now - this.touched > 1200;
    if (calm && now - this.last < 9.5) return void requestAnimationFrame(this.tick);
    const begun = performance.now();
    const raw = this.last ? now - this.last : 16.7;
    this.last = now;
    const dt = Math.min(raw, 50) / 1000;
    const still = this.still;
    this.watch(raw, now);

    // Nobody is moving anything: come to rest and stop drawing.
    const resting = now - this.touched > 12000;
    this.awake = clamp(this.awake + (resting ? -dt : dt * 3));
    this.time += dt * smooth(this.awake);

    const wanted = this.wanted();
    // Only a form that has arrived turns into its other one, and it turns back before it leaves.
    const other = this.asked && Number.isInteger(this.place) && Math.abs(wanted - this.place) < 0.02 && this.scenes[this.place].other;
    this.changed = still ? (other ? 1 : 0) : clamp(this.changed + (other ? dt / 0.95 : -dt / 0.8));
    if (still) {
      const place = Math.round(wanted);
      if (place !== this.place) this.grip.yaw = this.grip.pitch = 0;
      this.place = place;
      this.intro = 0;
    } else if (this.intro > 0) {
      this.intro = Math.max(0, this.intro - dt / 1.9);
      this.place = this.intro;
      if (wanted > 0.5) this.intro = 0;
    } else if (!this.changed) {
      // Standing still halfway looks unfinished, so the nearer form wins.
      const target = now - this.scrolled > 160 ? Math.round(wanted) : wanted;
      const gap = target - this.place;
      this.place += gap * follow(Math.abs(gap) > 1.4 ? 7 : 4.4, dt);
      if (Math.abs(gap) < 0.002) this.place = target;
    }

    this.hand(dt, now, still);
    this.weigh(dt, still);
    this.swing(dt, still);
    this.renderer.probing = this.onframe !== null;
    this.draw(still);
    if (raw < 250) this.onframe?.(raw, performance.now() - begun, this.renderer.gpu);

    // With no form in the window there is nothing to do until somebody scrolls. Out of sight, nothing has to turn back.
    if (this.shown === 'nothing') this.changed = 0;
    const idle = this.shown === 'nothing' && this.place === Math.round(wanted) && now - this.scrolled > 400;
    const settled = still || idle || (this.awake === 0 && Number.isInteger(this.place));
    if (settled) this.running = false;
    else requestAnimationFrame(this.tick);
  };

  private weigh(dt: number, still: boolean): void {
    const { lean } = this;
    const speed = dt > 0 ? (window.scrollY - lean.scroll) / dt : 0;
    lean.scroll = window.scrollY;
    const pull = still || this.intro > 0 ? 0 : clamp(speed / 6500, -0.3, 0.3);
    lean.v += ((pull - lean.x) * 110 - lean.v * 11) * dt;
    lean.x += lean.v * dt;
    if (still) lean.x = lean.v = 0;
  }

  /** Let go, a form turns on for a moment and swings back into its pose. */
  private swing(dt: number, still: boolean): void {
    const { grip } = this;
    const { style } = this.scenes[Math.min(this.scenes.length - 1, Math.round(this.place))];
    if (style.front) {
      grip.yaw = clamp(grip.yaw, -2, 2);
      grip.home = 0;
    } else if (!style.spin) grip.home = Math.round(grip.home / TAU) * TAU;
    if (grip.held || still) return;
    grip.vyaw += ((grip.home - grip.yaw) * 9 - grip.vyaw * 4.6) * dt;
    grip.vpitch += (-grip.pitch * 9 - grip.vpitch * 4.6) * dt;
    grip.yaw += grip.vyaw * dt;
    grip.pitch += grip.vpitch * dt;
  }

  private hand(dt: number, now: number, still: boolean): void {
    const { mouse, pulse } = this;
    const k = follow(9, dt);
    mouse.x += (mouse.tx - mouse.x) * k;
    mouse.y += (mouse.ty - mouse.y) * k;
    const force = !still && !this.grip.held && now - mouse.moved < 900 ? 1 : 0;
    mouse.force += (force - mouse.force) * follow(force ? 6 : 2.2, dt);
    pulse.age += dt;
    for (let i = 0; i < 6; i++) {
      this.glow[i] += (this.marked[i] - this.glow[i]) * (still ? 1 : follow(8, dt));
    }
    // Plates move apart around their middle, so the marked ones never reach the list next to them.
    const middle = this.glow.reduce((sum, value) => sum + value, 0) / 6;
    for (let i = 0; i < 6; i++) this.lift[i] = (this.glow[i] - middle) * 0.34;
  }

  private look(scene: Scene, stage: DOMRect): Look {
    const { style, layer } = scene;
    const [hx, hy] = this.half[layer] ?? [1, 1];
    const sea = scene.name === 'sea';
    const scale = sea
      ? this.height / 2
      : Math.min(stage.width / 2 / hx, stage.height / 2 / hy) * (style.fill ?? 1);
    const still = this.still;
    const flat = style.shape === 'picture';
    const sway = still || flat || sea ? 0 : 1;
    const turned = flat || sea ? { yaw: 0, pitch: 0 } : this.grip;
    let pose = (style.yaw ?? 0) + turned.yaw;
    // Towards the missing back it gets harder and harder.
    if (style.front && Math.abs(pose) > 0.95) pose = Math.sign(pose) * (0.95 + 0.4 * Math.tanh((Math.abs(pose) - 0.95) / 0.4));
    const yaw =
      pose +
      (style.spin ?? 0) * (still ? 1.4 : this.time) +
      sway * ((this.mouse.x / this.width) * 0.5 + Math.sin(this.time * 0.5) * 0.05);
    const pitch = (style.pitch ?? 0) + turned.pitch - sway * ((this.mouse.y / this.height) * 0.3 + this.lean.x);
    return {
      layer,
      turn: turn(yaw, pitch),
      scale,
      colours: scene.colours,
      picture: this.pictureReady[scene.picture] ? scene.picture : -1,
      aspect: scene.aspect,
      relief: (style.relief ?? 0) * (still ? 0 : 1),
      sea,
      lifted: scene.name === 'stack',
      atWork: WORK.indexOf(scene.name) + 1,
    };
  }

  private draw(still: boolean): void {
    const { scenes } = this;
    const available = (index: number) => {
      for (let i = index; i >= 0; i--) if (this.ready[scenes[i].layer]) return i;
      return 0;
    };
    const low = Math.min(scenes.length - 1, Math.floor(this.place));
    const high = Math.min(scenes.length - 1, low + 1);
    let t = this.place - low;
    const a = scenes[available(low)];
    const other = t === 0 && this.changed > 0 && a.other && this.ready[a.other.layer] ? a.other : null;
    // In the opening the other end is the sea, or the form itself beside the window.
    const b = other ?? (this.intro > 0 ? (scenes.find((scene) => scene.name === 'sea') ?? a) : scenes[available(high)]);
    const boxA = a.stage.getBoundingClientRect();
    const boxB = other ? boxA : this.intro > 0 ? this.wings(boxA, b.name === 'sea') : b.stage.getBoundingClientRect();
    if (t === 0 && this.away(a, boxA)) {
      if (this.shown !== 'nothing') this.renderer.clear();
      this.shown = 'nothing';
      return;
    }
    if (other) t = this.changed;
    const from = this.look(a, boxA);
    const to = this.look(b, boxB);

    // Plates that are marked turn dark.
    for (const scene of [a, b]) {
      if (scene.name !== 'stack') continue;
      for (let i = 0; i < 6; i++)
        for (let c = 0; c < 3; c++) scene.colours[i * 3 + c] = mix(i % 2 ? SILVER[c] : PAPER[c], COAL[c], this.glow[i]);
    }

    const e = smooth(t);
    const seaA = from.sea ? 1 - e : 0;
    const seaB = to.sea ? e : 0;
    const sea = seaA + seaB;
    const x = mix(boxA.left + boxA.width / 2, boxB.left + boxB.width / 2, e) - this.width / 2;
    const y = this.height / 2 - mix(boxA.top + boxA.height / 2, boxB.top + boxB.height / 2, e) - sea * this.height * (this.narrow ? 0.39 : 0.3);
    const scale = mix(from.scale, to.scale, e);
    const half = Math.max(
      mix(this.half[a.layer]?.[0] ?? 1, this.half[b.layer]?.[0] ?? 1, e),
      mix(this.half[a.layer]?.[1] ?? 1, this.half[b.layer]?.[1] ?? 1, e),
    );

    // Pictures: once every block has landed, the real image comes through.
    for (const scene of scenes) {
      if (!scene.image) continue;
      const distance = Math.abs(this.place - scenes.indexOf(scene));
      const sharp = still ? 1 : smooth(clamp((0.1 - distance) / 0.07));
      const value = sharp.toFixed(3);
      if (scene.sharp !== value) scene.image.style.setProperty('--sharp', (scene.sharp = value));
    }
    const open = this.part(t < 0.5 ? a : b, t < 0.5 ? boxA : boxB, Math.min(t, 1 - t), still);
    const nearPicture = Math.max(from.picture >= 0 ? 1 - t * 8 : 0, to.picture >= 0 ? 1 - (1 - t) * 8 : 0);
    const plain = clamp(nearPicture);
    from.relief *= clamp(t * 6);
    to.relief *= clamp((1 - t) * 6);

    const frame: Frame = {
      from,
      to,
      t,
      anchor: [x, y, 0],
      radius: scale * half * 1.55 + 4 * t * (1 - t) * scale * 0.5,
      ground: e < 0.5 ? a.ground : b.ground,
      shade: 1 - sea,
      dark: 0.2 * (1 - sea),
      wall: scale * mix(a.style.gap ?? 0.4, b.style.gap ?? 0.4, e),
      lift: this.lift,
      time: this.time,
      idle: still ? 0 : (1 - plain) * (1 - sea),
      wild: still ? 0 : 1,
      pointer: [this.mouse.x, this.mouse.y, Math.min(this.width, 1500) * 0.085, mix(this.mouse.force, open, plain)],
      pulse: [this.pulse.x, this.pulse.y, this.pulse.age * 1100, still ? 0 : this.pulse.force * Math.exp(-this.pulse.age * 2.1) * (1 - plain)],
      plain,
      sun: this.sun(x, y, still),
      floor: this.intro > 0 || !sea ? -9 : 1 - (2 * this.shore((seaA ? a : b).stage)) / this.height,
    };
    // A finished picture stays as it is until the page, the lamp or the pointer moves.
    const shown =
      plain === 1 && t === 0 && open === 0 && from.picture >= 0
        ? [low, x.toFixed(1), y.toFixed(1), scale.toFixed(1), ...frame.sun.map((v) => v.toFixed(3))].join()
        : '';
    if (shown && shown === this.shown) return;
    this.shown = shown;
    this.renderer.draw(frame);
  }

  /** Where the ground of the sea's section ends on screen; a few pixels early, so that no block stands across the edge. */
  private shore(stage: HTMLElement): number {
    return (stage.closest('section') ?? stage).getBoundingClientRect().bottom - 12;
  }

  /** Whether a form at rest, its shadow included, lies outside the window. */
  private away(scene: Scene, box: DOMRect): boolean {
    const room = scene.name === 'sea' ? 0 : box.height * 0.45;
    return box.bottom + room < 0 || box.top - room > this.height;
  }

  /**
   * One lamp hangs up on the left and belongs to the room, not to the form:
   * a form that scrolls past below it changes its shadow, and the pointer
   * swings it a little.
   */
  private sun(x: number, y: number, still: boolean): Vec3 {
    const swing = still ? 0 : 1;
    const v: Vec3 = [
      -0.5 - clamp(x / this.width, -0.5, 0.5) * 0.24 + swing * (this.mouse.x / this.width) * 0.6,
      0.78 - clamp(y / this.height, -0.8, 0.8) * 0.5 + swing * (this.mouse.y / this.height) * 0.3,
      0.95,
    ];
    const length = Math.hypot(...v);
    return [v[0] / length, v[1] / length, v[2] / length];
  }

  /** The pointer over a finished project picture: the image gives way to the blocks beneath it. Returns how far. */
  private part(scene: Scene, box: DOMRect, travel: number, still: boolean): number {
    const { image } = scene;
    const x = this.mouse.x + this.width / 2;
    const y = this.height / 2 - this.mouse.y;
    const inside =
      scene.name === 'picture' && !still && travel < 0.02 && this.mouse.force > 0.05 &&
      x > box.left && x < box.right && y > box.top && y < box.bottom;
    this.hole += ((inside ? this.mouse.force : 0) - this.hole) * 0.16;
    if (this.hole < 0.004) this.hole = 0;
    if (image) {
      const hole = this.hole.toFixed(3);
      if (scene.hole !== hole) image.style.setProperty('--hole', (scene.hole = hole));
      if (this.hole > 0) {
        image.style.setProperty('--hole-x', `${(x - box.left).toFixed(1)}px`);
        image.style.setProperty('--hole-y', `${(y - box.top).toFixed(1)}px`);
      }
    }
    return this.hole;
  }

  /** Where the sea waits in the opening: beside the window, level with the mark, so that the blocks fly in clear of the text. */
  private wings(mark: DOMRect, sea: boolean) {
    if (!sea) return new DOMRect(this.width * 1.25, mark.top, mark.width, mark.height);
    const drop = this.height * (this.narrow ? 0.39 : 0.3);
    const y = mark.top + mark.height / 2 - drop - this.height / 2;
    return new DOMRect(this.width * (this.narrow ? 1.7 : 1.45), y, this.width, this.height);
  }

  /* ----------------------------------------------------------- measuring */

  /** `fps` 0: not known yet. */
  private report(fps: number): void {
    this.onmeasure?.({ fps, blocks: this.budget, calls: this.renderer.calls });
  }

  private watch(delta: number, now: number): void {
    if (delta < 250) this.deltas.push(delta);
    if (this.deltas.length > 90) this.deltas.shift();
    if (now - this.measured < 1000 || this.deltas.length < 45) return;
    this.measured = now;
    const sorted = [...this.deltas].sort((p, q) => p - q);
    const median = sorted[sorted.length >> 1];
    this.report(Math.round(1000 / median));
    // Under test it is meant to get slow.
    if (this.renderer.split > 1) return;

    // Too slow for this device: fewer pixels first, then no shadows.
    this.slow = median > 22 ? this.slow + 1 : 0;
    if (this.slow >= 2) {
      this.slow = 0;
      this.deltas = [];
      if (this.ratio > 1) {
        this.ratio = Math.max(1, this.ratio - 0.5);
        this.renderer.resize(this.width, this.height, this.ratio);
      } else this.renderer.shadows = false;
    }
  }
}
