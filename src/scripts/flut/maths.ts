/** The little bit of maths the renderer needs. Matrices are column-major, quaternions x, y, z, w. */

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];

export const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => t * t * (3 - 2 * t);
/** Share of the way to go in this frame, independent of the frame rate. */
export const follow = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Turned around the upright axis first, then tipped towards the viewer. */
export function turn(yaw: number, pitch: number): Quat {
  const sy = Math.sin(yaw / 2);
  const cy = Math.cos(yaw / 2);
  const sx = Math.sin(pitch / 2);
  const cx = Math.cos(pitch / 2);
  return [sx * cy, cx * sy, sx * sy, cx * cy];
}

/** Camera in front of the page: at depth 0 one unit is exactly one CSS pixel. */
export function camera(width: number, height: number, distance: number): Float32Array<ArrayBuffer> {
  const near = distance * 0.12;
  const far = distance * 5;
  const range = 1 / (near - far);
  const out = new Float32Array(16);
  out[0] = (2 * distance) / width;
  out[5] = (2 * distance) / height;
  out[10] = (far + near) * range;
  out[11] = -1;
  out[14] = 2 * far * near * range - (far + near) * range * distance;
  out[15] = distance;
  return out;
}

/** Orthographic view from the light onto a ball around `centre`. */
export function lightView(towards: Vec3, centre: Vec3, radius: number, out: Float32Array): Float32Array {
  const [lx, ly, lz] = towards;
  const flat = Math.hypot(lz, lx);
  const x: Vec3 = [lz / flat, 0, -lx / flat];
  const y: Vec3 = [ly * x[2], lz * x[0] - lx * x[2], -ly * x[0]];
  const depth = radius * 1.8;
  const rows: [Vec3, number][] = [
    [x, radius],
    [y, radius],
    [[-lx, -ly, -lz], depth],
  ];
  rows.forEach(([axis, size], row) => {
    out[row] = axis[0] / size;
    out[row + 4] = axis[1] / size;
    out[row + 8] = axis[2] / size;
    out[row + 12] = -(axis[0] * centre[0] + axis[1] * centre[1] + axis[2] * centre[2]) / size;
    out[row * 4 + 3] = 0;
  });
  out[15] = 1;
  return out;
}

/** Hex colour to linear light. */
export function linear(hex: string): Vec3 {
  const value = parseInt(hex.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255].map((c) => Math.pow(c / 255, 2.2)) as Vec3;
}
