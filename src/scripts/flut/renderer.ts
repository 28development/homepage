/**
 * Draws all blocks with WebGL2: one instanced call for the shadow map, one for
 * the shadow on the page, one for the blocks. Positions live in a texture and
 * every movement is worked out on the graphics card, so a frame costs the
 * main thread next to nothing.
 */
import { FRAGMENT, VERTEX, WALL_FRAGMENT, WALL_VERTEX } from './shaders';
import { camera, lightView, type Quat, type Vec3 } from './maths';

export interface Look {
  layer: number;
  turn: Quat;
  /** Pixels per unit of the form. */
  scale: number;
  /** Six colours, linear, one after the other. */
  colours: Float32Array;
  /** Layer in the picture texture, or -1. */
  picture: number;
  aspect: number;
  relief: number;
  sea: boolean;
  lifted: boolean;
  /** What goes on in the form: see WORK in the stage; 0 nothing. */
  atWork: number;
}

export interface Frame {
  from: Look;
  to: Look;
  t: number;
  anchor: Vec3;
  /** Radius around the anchor in which shadows are worked out. */
  radius: number;
  ground: Vec3;
  /** Shadows between the blocks, 0–1. */
  shade: number;
  /** Shadow on the page, 0–1, and how far behind the anchor the page lies. */
  dark: number;
  wall: number;
  lift: Float32Array;
  time: number;
  idle: number;
  wild: number;
  pointer: [number, number, number, number];
  pulse: [number, number, number, number];
  /** 1: pictures show their plain colours, without light. */
  plain: number;
  /** Direction towards the lamp, length 1. */
  sun: Vec3;
  /** Where the sea has to end, in clip space; below -1 it may fill the window. */
  floor: number;
}

const PICTURE = { width: 192, height: 192 };

type Program = { id: WebGLProgram; check: () => void; at: (name: string) => WebGLUniformLocation | null };

export class Renderer {
  readonly blocks: number;
  /** Draw calls of the last frame. */
  calls = 0;
  shadows = true;
  /** Load test: each block is drawn as split × split slimmer ones. */
  split = 1;
  /** Set while somebody wants to know how long the graphics card works on a frame. */
  probing = false;
  /** That time in milliseconds, or null where the browser does not tell. */
  gpu: number | null = null;

  private gl: WebGL2RenderingContext;
  private row: number;
  private main: Program;
  private depth: Program;
  private wall: Program;
  private shapes: WebGLTexture;
  private pictures: WebGLTexture;
  private map: WebGLTexture;
  private target: WebGLFramebuffer;
  private mapSize: number;
  private view = new Float32Array(16);
  private light = new Float32Array(16);
  private distance = 1;
  private scratch = document.createElement('canvas');
  private clock: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private query: WebGLQuery | null = null;
  private asked = false;

  constructor(gl: WebGL2RenderingContext, row: number, layers: number, pictures: number, mapSize: number) {
    this.gl = gl;
    this.row = row;
    this.blocks = row * row;
    this.mapSize = mapSize;
    this.clock = gl.getExtension('EXT_disjoint_timer_query_webgl2');

    this.main = this.program(VERTEX(false), FRAGMENT);
    this.depth = this.program(VERTEX(true), '#version 300 es\nprecision lowp float;\nvoid main() {}');
    this.wall = this.program(WALL_VERTEX, WALL_FRAGMENT);

    this.cube();

    const texture = (kind: number, unit: number) => {
      const id = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(kind, id);
      gl.texParameteri(kind, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(kind, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(kind, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      return id;
    };
    this.shapes = texture(gl.TEXTURE_2D_ARRAY, 0);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA32F, row, row, layers);
    this.pictures = texture(gl.TEXTURE_2D_ARRAY, 1);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.SRGB8_ALPHA8, PICTURE.width, PICTURE.height, Math.max(1, pictures));
    this.scratch.width = PICTURE.width;
    this.scratch.height = PICTURE.height;

    this.map = texture(gl.TEXTURE_2D, 2);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, mapSize, mapSize);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    this.target = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.map, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    gl.enable(gl.CULL_FACE);
    gl.clearColor(0, 0, 0, 0);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /**
   * Whether the driver has finished translating the shaders. It does that on
   * its own threads, but any question about the result makes the page wait for
   * it, so this only asks once the answer is there.
   */
  compiled(): boolean {
    const { gl } = this;
    const programs = [this.main, this.depth, this.wall];
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    if (parallel && programs.some(({ id }) => !gl.getProgramParameter(id, parallel.COMPLETION_STATUS_KHR))) return false;
    programs.forEach((program) => program.check());
    return true;
  }

  resize(width: number, height: number, ratio: number): void {
    const canvas = this.gl.canvas as HTMLCanvasElement;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    this.distance = height / 2 / Math.tan((15 * Math.PI) / 180);
    this.view = camera(width, height, this.distance);
  }

  setShape(layer: number, data: Float32Array): void {
    const { gl, row } = this;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.shapes);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, row, row, 1, gl.RGBA, gl.FLOAT, data);
  }

  setPicture(layer: number, image: HTMLImageElement): void {
    const { gl, scratch } = this;
    const context = scratch.getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, PICTURE.width, PICTURE.height);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.pictures);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, PICTURE.width, PICTURE.height, 1, gl.RGBA, gl.UNSIGNED_BYTE, scratch);
  }

  /** An empty picture, for when no form is in the window. */
  clear(): void {
    this.gl.clear(this.gl.COLOR_BUFFER_BIT | this.gl.DEPTH_BUFFER_BIT);
  }

  draw(frame: Frame): void {
    const { gl } = this;
    const canvas = gl.canvas as HTMLCanvasElement;
    const shade = this.shadows ? frame.shade : 0;
    this.calls = 0;
    const timed = this.ask();
    lightView(frame.sun, frame.anchor, frame.radius, this.light);

    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    if (shade > 0.01) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
      gl.viewport(0, 0, this.mapSize, this.mapSize);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.depth.id);
      this.blockUniforms(this.depth, frame, this.light);
      this.drawBlocks();
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    if (shade * frame.dark > 0.01) {
      const { id, at } = this.wall;
      gl.useProgram(id);
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      gl.uniformMatrix4fv(at('uView'), false, this.view);
      gl.uniform4f(at('uWall'), frame.anchor[0], frame.anchor[1], frame.radius * 1.5, frame.anchor[2] - frame.wall);
      gl.uniform1f(at('uDark'), frame.dark * shade);
      this.lightUniforms(this.wall, shade);
      gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_BYTE, 0);
      this.calls++;
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    const { id, at } = this.main;
    gl.useProgram(id);
    this.blockUniforms(this.main, frame, this.view);
    this.lightUniforms(this.main, shade);
    gl.uniform3fv(at('uToLight'), frame.sun);
    gl.uniform3fv(at('uGround'), frame.ground);
    gl.uniform3f(at('uEye'), 0, 0, this.distance);
    gl.uniform1f(at('uTrue'), frame.plain);
    this.drawBlocks();
    if (timed) gl.endQuery(this.clock!.TIME_ELAPSED_EXT);
  }

  /** Reads the last timing if it has arrived, then starts the next. One at a time, so nothing ever waits for it. */
  private ask(): boolean {
    const { gl, clock } = this;
    if (!clock) return false;
    if (this.asked) {
      if (!gl.getQueryParameter(this.query!, gl.QUERY_RESULT_AVAILABLE)) return false;
      this.asked = false;
      const time = gl.getQueryParameter(this.query!, gl.QUERY_RESULT) / 1e6;
      if (!gl.getParameter(clock.GPU_DISJOINT_EXT) && time > 0 && time < 200) {
        this.gpu = this.gpu === null ? time : this.gpu + (time - this.gpu) * 0.15;
      }
    }
    if (!this.probing) return false;
    this.query ??= gl.createQuery();
    gl.beginQuery(clock.TIME_ELAPSED_EXT, this.query!);
    return (this.asked = true);
  }

  private drawBlocks(): void {
    this.gl.drawElementsInstanced(this.gl.TRIANGLES, 36, this.gl.UNSIGNED_BYTE, 0, this.blocks * this.split ** 2);
    this.calls++;
  }

  private lightUniforms({ at }: Program, shade: number): void {
    this.gl.uniformMatrix4fv(at('uLight'), false, this.light);
    this.gl.uniform1i(at('uShadow'), 2);
    this.gl.uniform1f(at('uShade'), shade);
  }

  private blockUniforms({ at }: Program, frame: Frame, view: Float32Array): void {
    const { gl } = this;
    const { canvas } = gl;
    const { from, to } = frame;
    gl.uniform1i(at('uShapes'), 0);
    gl.uniform1i(at('uPictures'), 1);
    gl.uniformMatrix4fv(at('uView'), false, view);
    gl.uniform1i(at('uRow'), this.row);
    gl.uniform1f(at('uCount'), this.blocks);
    gl.uniform1i(at('uSplit'), this.split);
    gl.uniform1f(at('uFloor'), frame.floor);
    gl.uniform2i(at('uLayer'), from.layer, to.layer);
    gl.uniform1f(at('uT'), frame.t);
    gl.uniform4fv(at('uTurnA'), from.turn);
    gl.uniform4fv(at('uTurnB'), to.turn);
    gl.uniform2f(at('uScale'), from.scale, to.scale);
    gl.uniform3fv(at('uAnchor'), frame.anchor);
    gl.uniform4f(at('uPicture'), from.picture, from.aspect, to.picture, to.aspect);
    gl.uniform2f(at('uRelief'), from.relief, to.relief);
    gl.uniform3f(at('uSea'), from.sea ? 1 : 0, to.sea ? 1 : 0, Math.min(0.34, (canvas.width / canvas.height) * 0.36));
    gl.uniform2f(at('uLifted'), from.lifted ? 1 : 0, to.lifted ? 1 : 0);
    gl.uniform2i(at('uAtWork'), from.atWork, to.atWork);
    gl.uniform3fv(at('uColourA[0]'), from.colours);
    gl.uniform3fv(at('uColourB[0]'), to.colours);
    gl.uniform1fv(at('uLift[0]'), frame.lift);
    gl.uniform1f(at('uTime'), frame.time);
    gl.uniform1f(at('uIdle'), frame.idle);
    gl.uniform1f(at('uWild'), frame.wild);
    gl.uniform4fv(at('uPointer'), frame.pointer);
    gl.uniform4fv(at('uPulse'), frame.pulse);
  }

  /** One cube of size 1. Its front face comes first and doubles as the plane for the page's shadow. */
  private cube(): void {
    const { gl } = this;
    const faces: [Vec3, Vec3, Vec3][] = [
      [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
      [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
      [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
      [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
      [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
      [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    ];
    const vertices: number[] = [];
    const indices: number[] = [];
    faces.forEach(([n, u, v], face) => {
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        for (let k = 0; k < 3; k++) vertices.push((n[k] + u[k] * a + v[k] * b) / 2);
        vertices.push(...n);
      }
      indices.push(...[0, 1, 2, 0, 2, 3].map((i) => face * 4 + i));
    });
    gl.bindVertexArray(gl.createVertexArray());
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(indices), gl.STATIC_DRAW);
    for (const index of [0, 1]) {
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index, 3, gl.FLOAT, false, 24, index * 12);
    }
  }

  private program(vertex: string, fragment: string): Program {
    const { gl } = this;
    const id = gl.createProgram()!;
    const parts = ([[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const).map(([kind, source]) => {
      const shader = gl.createShader(kind)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(id, shader);
      return shader;
    });
    gl.linkProgram(id);
    const known = new Map<string, WebGLUniformLocation | null>();
    return {
      id,
      check: () => {
        if (gl.getProgramParameter(id, gl.LINK_STATUS)) return;
        const log = parts.map((shader) => gl.getShaderInfoLog(shader)).join('\n');
        throw new Error(`Shader: ${log || gl.getProgramInfoLog(id)}`);
      },
      at: (name) => {
        if (!known.has(name)) known.set(name, gl.getUniformLocation(id, name));
        return known.get(name)!;
      },
    };
  }
}
