/**
 * The forms. Each one is a list of blocks in its own small coordinate system
 * (roughly -1 … 1, y up, z towards the viewer). `build` fits a form to the
 * number of blocks available and packs it for the GPU: four floats per block,
 * x, y, z and `slot + size`, where the slot (0–7) picks the colour.
 */

export type ShapeName =
  | 'mark' | 'lost' | 'sea' | 'browser' | 'phone' | 'servers' | 'agents' | 'knot' | 'stack' | 'dot' | 'letter' | 'picture';

export interface Job {
  layer: number;
  shape: ShapeName;
  /** Width divided by height: of the picture, or of the window for the sea. */
  aspect?: number;
}

export interface Built {
  layer: number;
  data: Float32Array;
  /** Half width and half height of the form. */
  half: [number, number];
  /** How many blocks are actually visible. */
  used: number;
}

/** Slot whose colour comes from a picture instead of the palette. */
export const PICTURE_SLOT = 7;

/** x, y, z, size, slot – flat, five numbers per block. */
type Cells = number[];

const hash = (n: number): number => {
  const s = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
};

/* ------------------------------------------------------------------ solids */

/** 0 outside, otherwise slot + 1. */
type Solid = (x: number, y: number, z: number) => number;

interface Volume {
  solid: Solid;
  half: [number, number, number];
  /** Seen from the front only: leave out what faces away. */
  front?: boolean;
}

/** Only the skin of a solid is ever seen, so only the skin gets blocks. */
function skin({ solid, half, front }: Volume, pitch: number): Cells {
  const nx = Math.ceil((half[0] * 2) / pitch);
  const ny = Math.ceil((half[1] * 2) / pitch);
  const nz = Math.max(1, Math.round((half[2] * 2) / pitch));
  const at = (i: number, count: number) => (i - (count - 1) / 2) * pitch;
  const sx = nx + 2;
  const sxy = sx * (ny + 2);
  const grid = new Uint8Array(sxy * (nz + 2));
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++)
        grid[i + 1 + (j + 1) * sx + (k + 1) * sxy] = solid(at(i, nx), at(j, ny), at(k, nz));

  const cells: Cells = [];
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const c = i + 1 + (j + 1) * sx + (k + 1) * sxy;
        const slot = grid[c];
        if (!slot) continue;
        const open =
          !grid[c + 1] || !grid[c - 1] || !grid[c + sx] || !grid[c - sx] || !grid[c + sxy] || (!front && !grid[c - sxy]);
        if (open) cells.push(at(i, nx), at(j, ny), at(k, nz), pitch, slot - 1);
      }
  return cells;
}

/** Finds the finest pitch whose blocks still fit the budget. */
function voxelise(volume: Volume, budget: number, start = 0.04): Cells {
  let pitch = start;
  let best: Cells | null = null;
  for (let round = 0; round < 6; round++) {
    const cells = skin(volume, pitch);
    const count = cells.length / 5;
    if (count <= budget) {
      best = cells;
      if (count > budget * 0.9) break;
    }
    pitch *= Math.min(1.6, Math.max(0.7, Math.sqrt(count / (budget * 0.95))));
  }
  return best ?? skin(volume, pitch * 1.25);
}

const inBox = (x: number, y: number, z: number, cx: number, cy: number, cz: number, hx: number, hy: number, hz: number) =>
  Math.abs(x - cx) <= hx && Math.abs(y - cy) <= hy && Math.abs(z - cz) <= hz;

const inRound = (x: number, y: number, hx: number, hy: number, r: number) => {
  const qx = Math.max(Math.abs(x) - hx + r, 0);
  const qy = Math.max(Math.abs(y) - hy + r, 0);
  return Math.abs(x) <= hx && Math.abs(y) <= hy && qx * qx + qy * qy <= r * r;
};

/* ------------------------------------------------------------------- forms */

/** The logo, straight from its path. Pitches that divide its 6-unit grid keep every edge clean. */
function mark(budget: number): Cells {
  const inside = (x: number, y: number): number => {
    if ((x - 88) ** 2 + (y - 78) ** 2 <= 100) return 2;
    if (y >= 12 && y <= 55 && x >= 6 && x <= 24) return 1;
    if (y >= 12 && y <= 30 && x >= 36 && x <= 90) return 1;
    if (y >= 30 && y <= 55 && x >= 54 && x <= 72) return 1;
    if (y > 55) {
      const d = Math.hypot(x - 39, y - 55);
      if (d <= 33 && d >= 15) return 1;
    }
    return 0;
  };
  for (const unit of [0.75, 1, 1.2, 1.5, 2, 3]) {
    const p = unit / 46;
    const cells = skin(
      { solid: (x, y) => inside(x * 46 + 52, 48 - y * 46), half: [48 / 46, 42 / 46, 9 / 46], front: true },
      p,
    );
    if (cells.length / 5 <= budget) return cells;
  }
  return [];
}

/**
 * The sea. Rows run away from the viewer; the blocks grow with the distance,
 * so that they stay about equally large on the screen. The waves are added in
 * the shader. A small ball swims on it: the dot of the logo.
 */
function sea(budget: number, narrow: boolean, aspect: number): Cells {
  const cells: Cells = [];
  const radius = narrow ? 0.095 : 0.14;
  const ballSize = radius * 0.16;
  const ball = skin(
    { solid: (x, y, z) => (x * x + y * y + z * z <= radius * radius ? 2 : 0), half: [radius, radius, radius] },
    ballSize,
  );
  cells.push(...ball);
  const count = budget - cells.length / 5;
  // Half the width the camera sees per unit of distance, and a bit more for the edges.
  const reach = Math.tan((15 * Math.PI) / 180) * aspect * 1.3;
  const columns = Math.round(Math.sqrt(count * reach * 3));
  const rows = Math.floor(count / columns);
  let z = 1.5;
  for (let r = 0; r < rows; r++) {
    const spread = reach * (3.73 - z);
    const step = (spread * 2) / columns;
    for (let c = 0; c < columns; c++) {
      cells.push(-spread + (c + 0.5) * step, 0, z, Math.min(0.24, step), 0);
    }
    z -= step * 1.04;
  }
  return cells;
}

/** 404, with the dot of the logo for the zero and fours cut like its letters. */
function lost(): Volume {
  const solid: Solid = (x, y, z) => {
    if (x * x + y * y + z * z <= 0.43 * 0.43) return 2;
    if (Math.abs(z) > 0.17) return 0;
    const u = Math.abs(x) - 1.02;
    if (Math.abs(u) > 0.43 || Math.abs(y) > 0.62) return 0;
    const side = Math.sign(x) * u;
    if (side > 0.15) return 1; // the stem
    if (side < -0.15) return y > -0.28 ? 1 : 0;
    return y > -0.28 && y < 0 ? 1 : 0; // the bar
  };
  return { solid, half: [1.45, 0.62, 0.43] };
}

function browser(): Volume {
  const solid: Solid = (x, y, z) => {
    if (!inRound(x, y, 1, 0.68, 0.06)) return 0;
    // the window itself
    if (z <= 0) return 1;
    // title bar with three buttons
    if (y > 0.52) {
      if (z > 0.07) {
        for (const bx of [-0.88, -0.77, -0.66]) if (Math.hypot(x - bx, y - 0.6) < 0.036) return z <= 0.12 ? 4 : 0;
        return inBox(x, y, z, 0.12, 0.6, 0.09, 0.52, 0.036, 0.03) ? 3 : 0;
      }
      return 1;
    }
    // a page: headline, text, button, picture, three cards
    if (inBox(x, y, z, -0.47, 0.3, 0.06, 0.4, 0.075, 0.07)) return 3;
    if (inBox(x, y, z, -0.55, 0.13, 0.06, 0.32, 0.035, 0.04)) return 3;
    if (inBox(x, y, z, -0.7, -0.03, 0.09, 0.17, 0.06, 0.1)) return 2;
    if (inBox(x, y, z, 0.47, 0.17, 0.09, 0.4, 0.26, 0.1)) return 4;
    for (const cx of [-0.6, 0, 0.6]) if (inBox(x, y, z, cx, -0.4, 0.06, 0.27, 0.16, 0.07)) return 3;
    return 0;
  };
  return { solid, half: [1, 0.68, 0.2] };
}

function phone(): Volume {
  const solid: Solid = (x, y, z) => {
    if (!inRound(x, y, 0.52, 1, 0.13)) return 0;
    if (z <= 0) return 1;
    const rim = !inRound(x, y, 0.47, 0.95, 0.09);
    if (rim) return z <= 0.045 ? 1 : 0;
    if (inBox(x, y, z, 0, 0.86, 0.03, 0.13, 0.03, 0.04)) return 4;
    if (inBox(x, y, z, 0, 0.5, 0.07, 0.38, 0.22, 0.08)) return 4;
    if (inBox(x, y, z, -0.2, 0.08, 0.05, 0.18, 0.13, 0.06)) return 3;
    if (inBox(x, y, z, 0.2, 0.08, 0.05, 0.18, 0.13, 0.06)) return 3;
    for (const cy of [-0.2, -0.38, -0.56]) if (inBox(x, y, z, 0, cy, 0.04, 0.38, 0.06, 0.05)) return 3;
    if (inBox(x, y, z, 0, -0.82, 0.05, 0.16, 0.055, 0.08)) return 2;
    return 0;
  };
  return { solid, half: [0.52, 1, 0.18] };
}

function servers(): Volume {
  const solid: Solid = (x, y, z) => {
    for (let unit = 0; unit < 4; unit++) {
      const cy = 0.72 - unit * 0.48;
      if (Math.abs(y - cy) > 0.19) continue;
      if (!inBox(x, y, z, 0, cy, 0, 0.86, 0.19, 0.6)) return 0;
      if (z > 0.52) {
        // front panel: a light and slots, one unit is busy
        if (inBox(x, y, z, -0.68, cy, 0.6, 0.07, 0.07, 0.1)) return unit === 1 ? 2 : 4;
        if (Math.abs(y - cy) < 0.1 && x > -0.45 && x < 0.72 && Math.floor((x + 2) / 0.09) % 2 === 0) return 0;
      }
      return 1;
    }
    return inBox(x, y, z, 0.6, 0, -0.35, 0.07, 0.8, 0.07) || inBox(x, y, z, -0.6, 0, -0.35, 0.07, 0.8, 0.07) ? 3 : 0;
  };
  return { solid, half: [0.86, 0.92, 0.62] };
}

function agents(): Volume {
  const nodes: [number, number, number][] = [];
  // points spread evenly over a sphere
  for (let i = 0; i < 9; i++) {
    const y = 1 - (2 * (i + 0.5)) / 9;
    const r = Math.sqrt(1 - y * y);
    const a = i * 2.39996;
    nodes.push([Math.cos(a) * r * 0.8, y * 0.8, Math.sin(a) * r * 0.8]);
  }
  const solid: Solid = (x, y, z) => {
    if (x * x + y * y + z * z < 0.075) return 2;
    for (const [i, [nx, ny, nz]] of nodes.entries()) {
      const s = i % 3 === 0 ? 0.17 : 0.125;
      if (inBox(x, y, z, nx, ny, nz, s, s, s)) return 1;
      const along = Math.max(0, Math.min(1, (x * nx + y * ny + z * nz) / 0.64));
      const dx = x - nx * along;
      const dy = y - ny * along;
      const dz = z - nz * along;
      if (dx * dx + dy * dy + dz * dz < 0.0011) return 3;
    }
    return 0;
  };
  return { solid, half: [1, 1, 1] };
}

function knot(): Volume {
  // Marks the cells near the curve once, instead of asking the curve for every cell.
  const res = 96;
  const field = new Uint8Array(res ** 3);
  const radius = 0.125;
  const steps = 420;
  const reach = Math.ceil((radius / 2) * res);
  for (let s = 0; s < steps; s++) {
    const t = (s / steps) * Math.PI * 2;
    const r = 0.52 + 0.24 * Math.cos(3 * t);
    const p = [r * Math.cos(2 * t), r * Math.sin(2 * t), 0.3 * Math.sin(3 * t)];
    const c = p.map((v) => Math.round((v * 0.5 + 0.5) * res));
    const slot = Math.floor((s / steps) * 24) % 24 === 2 ? 2 : 1;
    for (let k = -reach; k <= reach; k++)
      for (let j = -reach; j <= reach; j++)
        for (let i = -reach; i <= reach; i++) {
          if (i * i + j * j + k * k > reach * reach) continue;
          const x = c[0] + i;
          const y = c[1] + j;
          const z = c[2] + k;
          if (x < 0 || y < 0 || z < 0 || x >= res || y >= res || z >= res) continue;
          const at = x + y * res + z * res * res;
          if (!field[at]) field[at] = slot;
        }
  }
  const solid: Solid = (x, y, z) => {
    const i = Math.floor((x * 0.5 + 0.5) * res);
    const j = Math.floor((y * 0.5 + 0.5) * res);
    const k = Math.floor((z * 0.5 + 0.5) * res);
    return i < 0 || j < 0 || k < 0 || i >= res || j >= res || k >= res ? 0 : field[i + j * res + k * res * res];
  };
  return { solid, half: [0.98, 0.98, 0.5] };
}

/** Six plates, one per layer of the stack. The slot is the layer, so each can be coloured and lifted by itself. */
function stack(): Volume {
  const solid: Solid = (x, y, z) => {
    for (let layer = 0; layer < 6; layer++) {
      const top = 0.86 - layer * 0.33;
      if (y > top + 0.05 || y < top - 0.06) continue;
      if (!inRound(x, z, 0.8, 0.8, 0.08)) return 0;
      if (y <= top) return layer + 1;
      // what lies on the plate
      const u = Math.floor((x + 0.8) / 0.4);
      const v = Math.floor((z + 0.8) / 0.4);
      const inner = Math.abs(((x + 0.8) % 0.4) - 0.2) < 0.13 && Math.abs(((z + 0.8) % 0.4) - 0.2) < 0.13;
      return inner && hash(u * 7 + v * 13 + layer * 31) > 0.42 ? layer + 1 : 0;
    }
    return 0;
  };
  return { solid, half: [0.8, 0.94, 0.8] };
}

const dot = (): Volume => ({
  solid: (x, y, z) => (x * x + y * y + z * z <= 1 ? 1 : 0),
  half: [1, 1, 1],
});

/** A letter, sealed with the dot of the logo. */
function letter(): Volume {
  const solid: Solid = (x, y, z) => {
    if (x * x + (y + 0.08) ** 2 + (z - 0.06) ** 2 <= 0.22 * 0.22) return 2;
    if (Math.abs(x) > 1 || Math.abs(y) > 0.66 || z < -0.12) return 0;
    if (y > -0.1 + Math.abs(x) * 0.76) return z <= 0.09 ? 1 : 0; // the flap
    const seam = Math.abs(y + 0.66 - (1 - Math.abs(x)) * 0.6) < 0.028;
    return z <= (seam ? -0.05 : 0.02) ? 1 : 0;
  };
  return { solid, half: [1, 0.66, 0.3] };
}

/** A picture: one block per pixel, front faces exactly on z = 0. */
function picture(budget: number, aspect: number): Cells {
  const columns = Math.floor(Math.sqrt(budget * aspect));
  const rows = Math.floor(budget / columns);
  const size = (2 * aspect) / columns;
  const tall = 2 / rows;
  const cells: Cells = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < columns; c++)
      cells.push(-aspect + (c + 0.5) * size, 1 - (r + 0.5) * tall, -size / 2, Math.max(size, tall), PICTURE_SLOT);
  return cells;
}

/* ----------------------------------------------------------------- packing */

export function build(job: Job, budget: number, narrow: boolean): Built {
  let cells: Cells;
  let half: [number, number] = [1, 1];
  const fill = (volume: Volume, start?: number) => {
    half = [volume.half[0], volume.half[1]];
    return voxelise(volume, budget, start);
  };
  switch (job.shape) {
    case 'mark': cells = mark(budget); half = [1, 38 / 46]; break;
    case 'sea': cells = sea(budget, narrow, job.aspect ?? 1.6); break;
    case 'lost': cells = fill(lost()); break;
    case 'browser': cells = fill(browser()); break;
    case 'phone': cells = fill(phone()); break;
    case 'servers': cells = fill(servers()); break;
    case 'agents': cells = fill(agents()); half = [1.05, 1.05]; break;
    case 'knot': cells = fill(knot()); break;
    case 'stack': cells = fill(stack(), 0.05); half = [1.13, 1.2]; break;
    case 'dot': cells = fill(dot()); break;
    case 'letter': cells = fill(letter()); break;
    case 'picture': cells = picture(budget, job.aspect ?? 1.6); half = [job.aspect ?? 1.6, 1]; break;
  }

  // Blocks keep their number from form to form. Ordering every form from left to
  // right with some disorder makes them travel as a stream instead of a cloud.
  const count = cells.length / 5;
  const order = Array.from({ length: count }, (_, i) => i);
  const key = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    key[i] = cells[i * 5] / half[0] + (cells[i * 5 + 1] / half[1]) * 0.25 + (hash(i) - 0.5) * 0.5;
  }
  order.sort((a, b) => key[a] - key[b]);

  // If a form needs fewer blocks than there are, the spare ones hide inside their neighbour.
  const data = new Float32Array(budget * 4);
  let previous = -1;
  for (let i = 0; i < budget; i++) {
    const at = Math.min(count - 1, Math.floor((i * count) / budget));
    const c = order[at] * 5;
    data[i * 4] = cells[c];
    data[i * 4 + 1] = cells[c + 1];
    data[i * 4 + 2] = cells[c + 2];
    data[i * 4 + 3] = cells[c + 4] + (at === previous ? 0 : Math.min(0.999, cells[c + 3]));
    previous = at;
  }
  return { layer: job.layer, data, half, used: Math.min(count, budget) };
}
