/** GLSL ES 3.00. `VERTEX` is compiled twice: for the picture and, with SHADOW set, for the shadow map. */

export const VERTEX = (shadow: boolean) => /* glsl */ `#version 300 es
${shadow ? '#define SHADOW' : ''}
precision highp float;
precision highp int;
precision highp sampler2DArray;

layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;

uniform sampler2DArray uShapes;
uniform sampler2DArray uPictures;
uniform mat4 uView;          // world (CSS pixels) to clip space
uniform int uRow;            // blocks per texture row
uniform float uCount;
uniform int uSplit;          // load test: every block comes as split x split slimmer ones
uniform ivec2 uLayer;        // the form we come from, the form we go to
uniform float uT;            // progress between them
uniform vec4 uTurnA, uTurnB; // their rotations
uniform vec2 uScale;         // their sizes in pixels per unit
uniform vec3 uAnchor;        // their shared place
uniform vec4 uPicture;       // picture layer and aspect for A, then for B; layer < 0: none
uniform vec2 uRelief;
uniform vec3 uSea;           // is A the sea, is B the sea, how far right the ball swims
uniform float uFloor;        // where the sea's section ends, in clip space
uniform vec3 uColourA[6], uColourB[6];
uniform float uLift[6];
uniform vec2 uLifted;        // is A the stack, is B the stack
uniform ivec2 uAtWork;       // what goes on in A and in B: 1 servers, 2 agents, 3 browser, 4 phone, 5 knot, 0 nothing
uniform float uTime, uIdle, uWild;
uniform vec4 uPointer;       // x, y, radius, strength
uniform vec4 uPulse;         // x, y, radius, strength

#ifndef SHADOW
flat out vec4 vTurn;
flat out vec3 vNormal;
out vec3 vLocal;
out vec3 vWorld;
out vec3 vColour;
out float vPicture;
#endif

vec3 turn(vec4 q, vec3 v) {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}
vec4 combine(vec4 a, vec4 b) {
  return vec4(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz));
}
float hash(float n) {
  return fract(sin(n * 127.1) * 43758.5453);
}
float wave(vec2 p) {
  float t = uTime;
  return 0.105 * sin(p.x * 1.7 + t * 0.9 + p.y * 0.9)
       + 0.075 * sin(p.y * 2.6 - t * 1.25 + p.x * 0.6)
       + 0.040 * sin((p.x + p.y) * 5.1 + t * 1.7)
       + 0.022 * sin((p.x * 1.3 - p.y) * 9.0 - t * 2.1);
}

/** The servers take turns: the busy unit slides out a little and its light is on. */
void serve(int slot, inout vec3 position, inout vec3 colour, vec3 colours[6]) {
  if (slot == 2) return; // the posts
  float unit = floor((0.96 - position.y) / 0.48);
  float turnOf = uTime * 0.45;
  float now = floor(turnOf);
  float change = smoothstep(0.78, 1.0, turnOf - now);
  // 1, 3, 0, 2 and again
  float busy = mod(now * 2.0 + 1.0 + step(2.0, mod(now, 4.0)) * 3.0, 4.0);
  float next = mod((now + 1.0) * 2.0 + 1.0 + step(2.0, mod(now + 1.0, 4.0)) * 3.0, 4.0);
  float on = (unit == busy ? 1.0 - change : 0.0) + (unit == next ? change : 0.0);
  position.z += on * 0.11;
  if (slot != 0) colour = mix(colours[3], colours[1], on);
}

/** The agents talk: messages run along the arms, out and back. */
void talk(int slot, vec3 position, inout float size, inout vec3 colour, vec3 colours[6]) {
  if (slot != 2) return;
  float far = length(position);
  float arm = floor((1.0 - position.y / far) * 4.5);
  float way = fract(uTime * 0.36 + hash(arm + 3.0));
  if (mod(arm, 2.0) > 0.5) way = 1.0 - way;
  float message = exp(-pow((far - mix(0.2, 0.75, way)) / 0.05, 2.0));
  colour = mix(colour, colours[1], message);
  size *= 1.0 + message * 0.9;
}

/** Pages build themselves up: what stands out of the window sinks flush and rises again, from the top left. */
void build(int slot, float top, inout vec3 position) {
  if (slot == 0 || position.y > top || position.z <= 0.0) return;
  float now = fract(uTime / 8.0) * 8.0;
  float turnOf = 1.0 + (top - position.y) * 0.95 + (position.x + 1.0) * 0.22;
  float up = 1.0 - smoothstep(0.0, 0.7, now) * (1.0 - smoothstep(turnOf, turnOf + 0.6, now));
  position.z *= up;
}

/** A red stretch runs along the knot. The place on the curve follows from the position. */
void run(vec3 position, inout vec3 colour, vec3 colours[6]) {
  float t = atan(position.y, position.x) * 0.5;
  float around = atan(position.z / 0.3, (length(position.xy) - 0.52) / 0.24);
  if (cos(3.0 * t - around) < 0.0) t += 3.14159265;
  float way = fract(t / 6.2831853 - uTime * 0.075);
  colour = mix(colours[0], colours[1], smoothstep(0.0, 0.008, way) * (1.0 - smoothstep(0.055, 0.063, way)));
}

/** Puts one block of one form in place and says which colour it has. */
void place(vec4 cell, vec2 inner, float sea, float lifted, vec4 rotation, float scale, vec2 picture, float relief, vec3 colours[6], int atWork,
           out vec3 position, out float size, out vec3 colour, out float painted) {
  int slot = int(cell.w);
  size = fract(cell.w);
  position = cell.xyz;
  position.xz += inner * size;
  painted = 0.0;
  if (slot == 7 && picture.x < 0.0) {
    colour = colours[0]; // not loaded yet: plain material
  } else if (slot == 7) {
    vec2 uv = vec2(position.x / picture.y, -position.y) * 0.5 + 0.5;
    colour = textureLod(uPictures, vec3(uv, picture.x), 0.0).rgb;
    painted = 1.0;
    position.z += dot(colour, vec3(0.3, 0.55, 0.15)) * relief;
  } else {
    colour = colours[min(slot, 5)];
    position.x += lifted * uLift[min(slot, 5)];
  }
  if (sea > 0.5) {
    if (slot == 1) {
      vec2 spot = vec2(uSea.z, 0.35);
      position.x += spot.x;
      position.z += spot.y;
      position.y += wave(spot) + 0.1;
    } else {
      float h = wave(position.xz);
      position.y += h;
      colour = mix(colour * vec3(0.2, 0.24, 0.31), colour * 1.12, smoothstep(-0.2, 0.17, h));
    }
  }
  if (atWork == 1) serve(slot, position, colour, colours);
  if (atWork == 2) talk(slot, position, size, colour, colours);
  if (atWork == 3) build(slot, 0.52, position);
  if (atWork == 4) build(slot, 0.78, position);
  if (atWork == 5) run(position, colour, colours);
  position = turn(rotation, position) * scale;
  size *= scale;
}

void main() {
  int parts = uSplit * uSplit;
  int block = gl_InstanceID / parts;
  int part = gl_InstanceID % parts;
  vec2 inner = (vec2(part % uSplit, part / uSplit) + 0.5) / float(uSplit) - 0.5;
  float id = float(block) + float(part) * 0.0137;
  ivec2 at = ivec2(block % uRow, block / uRow);
  vec3 random = vec3(hash(id + 0.5), hash(id + 19.3), hash(id + 71.7));

  // Every block sets off at its own moment: a wave runs through the form.
  float delay = id / uCount * 0.62 + random.x * 0.13;
  float t = clamp(uT * 1.9 - delay * 1.2, 0.0, 1.0);
  t = t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
  float air = 4.0 * t * (1.0 - t);

  vec3 pA, pB, cA, cB;
  float sA, sB, paintA, paintB;
  place(texelFetch(uShapes, ivec3(at, uLayer.x), 0), inner, uSea.x, uLifted.x, uTurnA, uScale.x, uPicture.xy, uRelief.x, uColourA, uAtWork.x, pA, sA, cA, paintA);
  place(texelFetch(uShapes, ivec3(at, uLayer.y), 0), inner, uSea.y, uLifted.y, uTurnB, uScale.y, uPicture.zw, uRelief.y, uColourB, uAtWork.y, pB, sB, cB, paintB);

  vec3 p = mix(pA, pB, t);
  float size = mix(sA, sB, t);
  float reach = mix(uScale.x, uScale.y, t);

  // In the air: swirl, and come towards the viewer.
  vec3 axis = normalize(random - 0.5);
  vec3 swirl = vec3(sin(p.y * 0.009 + random.y * 5.0), cos(p.x * 0.007 + random.z * 5.0), 0.6 + random.x);
  p += air * uWild * reach * 0.34 * (swirl * vec3(0.8, 0.9, 1.0) + axis * 0.5);
  size *= 1.0 + air * uWild * 0.35;

  vec3 world = uAnchor + p;

  // At rest: a slow swell through the surface.
  world.z += sin(world.x * 0.011 + world.y * 0.007 - uTime * 1.5) * uIdle * size * 0.55;

  // The pointer parts the blocks like a hand in water; a click sends a ring through them.
  // Pictures stay in one piece, there the blocks only rise.
  float painted = mix(paintA, paintB, t);
  vec2 away = world.xy - uPointer.xy;
  float near = exp(-dot(away, away) / (uPointer.z * uPointer.z)) * uPointer.w;
  world.xy += normalize(away + 0.001) * near * uPointer.z * 0.42 * (1.0 - painted);
  world.z += near * uPointer.z * mix(0.25 + random.x * 0.7, random.x * random.x * 0.9, painted);
  float ring = exp(-pow((length(world.xy - uPulse.xy) - uPulse.z) / 70.0, 2.0)) * uPulse.w;
  world.z += ring * 130.0;

  // The sea ends with its section; blocks below that only show once they take off.
#ifndef SHADOW
  float swims = max(uSea.x * (1.0 - t), uSea.y * t);
  vec4 seen = uView * vec4(world, 1.0);
  if (seen.y < uFloor * seen.w) size *= 1.0 - smoothstep(0.7, 1.0, swims);
#endif

  float angle = air * uWild * (1.5 + random.y * 5.0) + near * 2.4 * (random.z - 0.3) * (1.0 - painted) + ring * 1.2;
  vec4 rest = normalize(mix(uTurnA, dot(uTurnA, uTurnB) < 0.0 ? -uTurnB : uTurnB, t));
  vec4 rotation = combine(vec4(axis * sin(angle * 0.5), cos(angle * 0.5)), rest);

  world += turn(rotation, aPosition * size * vec3(1.0 / float(uSplit), 1.0, 1.0 / float(uSplit)));
  gl_Position = uView * vec4(world, 1.0);

#ifndef SHADOW
  vTurn = rotation;
  vNormal = aNormal;
  vLocal = aPosition * 2.0;
  vWorld = world;
  vPicture = painted;
  // No two blocks come out of the mould quite alike.
  vColour = mix(cA, cB, t) * mix(0.95 + 0.07 * random.y, 1.0, vPicture);
  // A block lifted out of a picture is a block again and takes the light.
  vPicture *= 1.0 - 0.75 * smoothstep(0.02, 0.4, near);
#endif
}`;

const LIT = /* glsl */ `
uniform mat4 uLight;
uniform highp sampler2DShadow uShadow;
uniform float uShade;

float lit(vec3 world, float spread, float bias) {
  vec3 s = (uLight * vec4(world, 1.0)).xyz * 0.5 + 0.5;
  if (uShade <= 0.0 || any(lessThan(s, vec3(0.0))) || any(greaterThan(s, vec3(1.0)))) return 1.0;
  s.z -= bias;
  float sum = 0.0;
  float seed = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 6.283;
  for (int i = 0; i < TAPS; i++) {
    float a = seed + float(i) * 2.39996;
    float r = sqrt((float(i) + 0.5) / float(TAPS)) * spread;
    sum += texture(uShadow, vec3(s.xy + vec2(cos(a), sin(a)) * r, s.z));
  }
  return sum / float(TAPS);
}`;

export const FRAGMENT = /* glsl */ `#version 300 es
#define TAPS 6
precision highp float;
flat in vec4 vTurn;
flat in vec3 vNormal;
in vec3 vLocal;
in vec3 vWorld;
in vec3 vColour;
in float vPicture;
uniform vec3 uToLight;
uniform vec3 uGround;   // light thrown back by the page's own colour
uniform vec3 uEye;
uniform float uTrue;    // pictures: 1 shows the plain pixel colour
out vec4 colour;
${LIT}
void main() {
  // The edges are not modelled, only shaded as if they were rounded.
  vec3 bend = smoothstep(vec3(0.7), vec3(1.0), abs(vLocal)) * sign(vLocal) * (1.0 - abs(vNormal));
  // On blocks only a few pixels wide the edges would flicker, so they fade there.
  vec3 fine = fwidth(vLocal);
  bend *= 1.0 - smoothstep(0.35, 1.0, max(fine.x, max(fine.y, fine.z)));
  vec3 local = normalize(vNormal + bend * 0.75);
  vec3 n = local + 2.0 * cross(vTurn.xyz, cross(vTurn.xyz, local) + vTurn.w * local);

  float facing = max(dot(n, uToLight), 0.0);
  float shadow = mix(1.0, lit(vWorld, 0.0022, 0.0035), uShade);
  vec3 sky = mix(uGround * 0.8, vec3(1.0, 0.99, 0.96), smoothstep(-1.0, 0.25, n.y));
  vec3 toEye = normalize(uEye - vWorld);
  float shine = pow(max(dot(n, normalize(uToLight + toEye)), 0.0), 22.0) * 0.13;

  vec3 light = vColour * (sky * 0.44 + facing * shadow * 1.02) + shine * shadow;
  light = mix(light, vColour, vPicture * uTrue);
  colour = vec4(pow(clamp(light, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;

/** The shadow the blocks throw onto the page behind them. */
export const WALL_VERTEX = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
uniform mat4 uView;
uniform vec4 uWall; // centre x, y, half size, depth
out vec3 vWorld;
void main() {
  vWorld = vec3(uWall.xy + aPosition.xy * 2.0 * uWall.z, uWall.w);
  gl_Position = uView * vec4(vWorld, 1.0);
}`;

export const WALL_FRAGMENT = /* glsl */ `#version 300 es
#define TAPS 14
precision highp float;
in vec3 vWorld;
uniform float uDark;
out vec4 colour;
${LIT}
void main() {
  float a = (1.0 - lit(vWorld, 0.012, 0.002)) * uDark;
  colour = vec4(0.02 * a, 0.03 * a, 0.05 * a, a);
}`;
