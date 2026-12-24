/**
 * The Archive wall's shaders, WebGL2, in three steps: the light every picture
 * throws, added up in a buffer a few hundred pixels wide; the wall that catches
 * it, one draw at full size; and the tiles.
 */

/** `project` in space.ts, for the vertices. Keep the two in step. */
const SPACE = /* glsl */ `#version 300 es
precision highp float;
uniform vec2 uView;
uniform vec4 uSpace;  // eye, wrap, roll, back
uniform vec3 uLook;   // eye x, eye y, lean
out float vRoll;
vec4 place(vec3 p) {
  float a = p.x / uSpace.y;
  float r = uSpace.y - p.z;
  vec3 q = vec3(r * sin(a), p.y, uSpace.y - r * cos(a));
  float b = clamp(q.y / uSpace.z, -1.5, 1.5);
  vRoll = b;
  float t = uSpace.z + q.z;
  q.yz = vec2(t * sin(b), t * cos(b) - uSpace.z);
  float c = cos(uLook.z), n = sin(uLook.z);
  q.yz = vec2(q.y * c - q.z * n, q.y * n + q.z * c);
  float w = max(0.05, (uSpace.x + uSpace.w - q.z) / uSpace.x);
  return vec4((uLook.xy * w + q.xy - uLook.xy) / (uView * 0.5), 0.0, w);
}
`

/**
 * Which part of the picture a tile shows, from -1..1 across it. The pictures
 * leave their left side quiet for a title, so the crop keeps to the right; a
 * frame taken off the screen itself is cropped from the middle.
 */
const CROP = /* glsl */ `uniform float uBias;
vec2 crop(vec2 at) {
  return (at * uCover) * 0.5 + 0.5 + vec2((1.0 - uCover.x) * 0.5 * uBias, 0.0);
}`

export const GLOW_VERT = /* glsl */ `${SPACE}
in vec2 aAt;
uniform vec3 uTile;
uniform vec2 uHalf;
uniform vec2 uReach;
uniform float uWall;
out vec2 vLocal;
void main() {
  vLocal = (aAt * 2.0 - 1.0) * (uHalf + uReach);
  gl_Position = place(vec3(uTile.xy + vLocal, uWall));
}`

/**
 * The light one picture throws on the wall behind it. The wall is fluted, so
 * what matters is how much reaches a surface leaning left and one leaning
 * right: one buffer for each, and the wall blends between them along a rib.
 */
export const GLOW_FRAG = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uPicture;
uniform vec2 uHalf;     // half the picture, px
uniform vec2 uCover;    // crop of the picture that fills the tile
uniform vec3 uAccent;
uniform float uLoaded;
uniform float uShow;
uniform float uBright;
uniform vec2 uReach;
uniform float uGap;     // picture to wall, px
in vec2 vLocal;
in float vRoll;
${CROP}
layout(location = 0) out vec4 left;
layout(location = 1) out vec4 right;
vec3 tap(vec2 at) {
  vec2 uv = crop(at / uHalf);
  vec3 c = textureLod(uPicture, vec2(uv.x, 1.0 - uv.y), 5.0).rgb;
  return c * c;
}
void main() {
  vec2 away = vLocal - clamp(vLocal, -uHalf, uHalf);
  vec2 s = uHalf * 0.34;
  vec2 lit = clamp(vLocal, -uHalf * 0.86, uHalf * 0.86);
  vec3 light = (tap(lit) * 2.0 + tap(lit + vec2(s.x, 0.0)) + tap(lit - vec2(s.x, 0.0))
    + tap(lit + vec2(0.0, s.y)) + tap(lit - vec2(0.0, s.y))) / 6.0;
  light = mix(uAccent * uAccent * 0.1, light, uLoaded);
  // A pale picture should colour the wall, not bleach it: the names are read on it.
  float luma = dot(light, vec3(0.3, 0.6, 0.1));
  light = max(mix(vec3(luma), light, 2.3), 0.0) / (0.35 + 1.6 * luma);

  float d = length(away) / uGap;
  vec2 rim = clamp(1.0 - abs(away) / uReach, 0.0, 1.0);
  light *= smoothstep(0.0, 0.7, rim.x * rim.y) / (1.0 + d * d * 0.55) * uShow * uBright;
  vec3 l = normalize(vec3(-away, uGap));
  left = vec4(light * max(dot(l, vec3(-0.755, 0.0, 0.656)), 0.0), 1.0);
  right = vec4(light * max(dot(l, vec3(0.755, 0.0, 0.656)), 0.0), 1.0);
}`

export const WALL_VERT = /* glsl */ `${SPACE}
in vec2 aAt;
uniform vec2 uExtent;   // half the wall, px
uniform float uWall;
out float vX;
void main() {
  vec2 p = (aAt * 2.0 - 1.0) * uExtent;
  vX = p.x;
  gl_Position = place(vec3(p, uWall));
}`

/** The fluted wall. Light catches one flank of every rib and leaves the other dark. */
export const WALL_FRAG = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uLeft;
uniform sampler2D uRight;
uniform vec2 uPixels;
uniform float uRib;     // rib width, px
in float vX;
in float vRoll;
out vec4 frag;
float dusk() { return 1.0 - smoothstep(0.4, 0.88, abs(vRoll)); }
float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec2 uv = gl_FragCoord.xy / uPixels;
  vec3 a = texture(uLeft, uv).rgb;
  vec3 b = texture(uRight, uv).rgb;
  float phase = vX / uRib;
  float t = fract(phase) * 2.0 - 1.0;
  float soft = clamp(fwidth(phase) * 2.2, 0.0, 1.0);
  vec3 ribs = mix(a, b, t * 0.5 + 0.5) * (1.0 - 0.82 * smoothstep(0.7, 1.0, abs(t)));
  // A little light of the room's own, so the wall goes on where no tile hangs.
  vec3 room = vec3(0.021, 0.022, 0.026) * mix((1.0 - 0.82 * smoothstep(0.7, 1.0, abs(t))) * (0.7 + 0.3 * t), 0.6, soft);
  vec3 c = (mix(ribs, (a + b) * 0.36, soft) * 0.2 + room * 0.55) * dusk();
  c = sqrt(c) + (grain(gl_FragCoord.xy) - 0.5) / 180.0;
  frag = vec4(max(c, vec3(5.0 / 255.0)), 1.0);
}`

export const TILE_VERT = /* glsl */ `${SPACE}
in vec2 aAt;
uniform vec3 uTile;
uniform vec2 uHalf;
uniform vec2 uTip;      // the tile tipping under the pointer
uniform float uLabel;   // height of the line of type
uniform float uLand;    // 1 on the wall, 0 still filling the screen
uniform vec4 uFrom;     // that screen: its middle and half its size, -1..1
out vec2 vLocal;
void main() {
  // The quad covers the picture and the type below it, plus a pixel of edge.
  vec2 lo = vec2(-uHalf.x - 2.0, -uHalf.y - uLabel);
  vec2 hi = uHalf + 2.0;
  vLocal = mix(lo, hi, aAt);
  float z = dot(vLocal, uTip);
  vec2 unbent = vec2(uSpace.y / (uSpace.y - uTile.z), uSpace.z / (uSpace.z + uTile.z));
  gl_Position = place(vec3(uTile.xy + vLocal * unbent, uTile.z + z));
  if (uLand < 1.0) {
    vec2 screen = uFrom.xy + vLocal / uHalf * uFrom.zw;
    gl_Position = vec4(mix(screen, gl_Position.xy / gl_Position.w, uLand), 0.0, 1.0);
  }
}`

export const TILE_FRAG = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uPicture;
uniform vec2 uHalf;
uniform vec2 uCover;
uniform vec3 uAccent;
uniform float uLoaded;
uniform float uShow;
uniform float uBright;
in float vRoll;
out vec4 frag;
${CROP}
// Rows going over the horizon lose the light.
float dusk() { return 1.0 - smoothstep(0.4, 0.88, abs(vRoll)); }
uniform sampler2D uType;
uniform vec4 uTypeAt;   // this tile's cell in the sheet of type
uniform vec2 uTip;
uniform float uLabel;
uniform float uRing;
uniform float uFloor;   // where the page's own caption starts, up from the bottom
uniform float uLand;    // 0 is the bare picture, 1 a tile with everything on it
in vec2 vLocal;
float box(vec2 p, vec2 h, float r) {
  vec2 q = abs(p) - h + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
void main() {
  float light = mix(1.0, dusk(), uLand);
  float worn = smoothstep(0.75, 1.0, uLand);
  float d = box(vLocal, uHalf, 5.0 * uLand);
  float px = max(fwidth(d), 1e-4);
  float face = clamp(0.5 - d / px, 0.0, 1.0);

  vec2 uv = crop(vLocal / uHalf);
  vec3 pic = texture(uPicture, vec2(uv.x, 1.0 - uv.y), -0.6).rgb;
  vec3 c = mix(uAccent * 0.1 + 0.02, pic, uLoaded);
  // A cut glass edge: it catches the light along the top, and more when the tile tips.
  float edge = 1.0 - smoothstep(0.0, 1.6, -d);
  c += edge * (0.10 + 0.16 * clamp(vLocal.y / uHalf.y, 0.0, 1.0)) * worn;
  float sheen = dot(vLocal / uHalf, vec2(0.5, 0.8)) + dot(uTip, vec2(9.0, -9.0));
  c += 0.10 * exp(-pow((sheen - 0.55) * 2.6, 2.0)) * smoothstep(0.0, 0.05, length(uTip)) * worn;
  c *= mix(1.0, uBright, uLand) * light;

  float ringD = abs(d - 0.2) - 0.8;
  float ring = uRing * clamp(0.5 - ringD / px, 0.0, 1.0);
  c = mix(c, vec3(0.95), ring);
  float a = max(face, ring);
  // The slab under the glass: a few pixels of side, seen from a little above.
  float side = clamp(0.5 - box(vLocal + vec2(0.0, 3.5), uHalf, 5.0) / px, 0.0, 1.0) * (1.0 - a) * worn;
  float lip = 1.0 - smoothstep(0.0, 1.2, -vLocal.y - uHalf.y);
  c = c * a + (mix(uAccent * 0.1, pic, uLoaded) * 0.3 + 0.03 + 0.10 * lip) * light * uBright * side;
  a += side;
  c /= max(a, 1e-3);

  // The name, a line under the picture.
  float below = (-uHalf.y - vLocal.y) / uLabel;
  if (below > 0.0) {
    vec2 at = vec2((vLocal.x + uHalf.x) / (uHalf.x * 2.0), below);
    if (at.x > 0.0 && at.x < 1.0 && below < 1.0) {
      vec4 type = texture(uType, uTypeAt.xy + at * uTypeAt.zw, -0.5);
      // Names step aside for the caption instead of ghosting through it.
      light *= worn * smoothstep(uFloor, uFloor * 1.35, gl_FragCoord.y);
      float ta = type.a * light;
      // The tile stands in its own light, so the wall is darker right below it.
      float shade = 0.55 * smoothstep(1.0, 0.0, below) * smoothstep(0.0, 0.06, at.x) * smoothstep(1.0, 0.94, at.x) * light;
      vec3 under = type.rgb / max(type.a, 1e-3) * ta;
      float ua = ta + shade * (1.0 - ta);
      c = c * a + under * (1.0 - a);
      a = a + ua * (1.0 - a);
      c /= max(a, 1e-3);
    }
  }
  // Gone before it turns edge on, rather than a black slab over the row in front.
  a *= mix(1.0, uShow * (1.0 - smoothstep(0.74, 0.9, abs(vRoll))), uLand);
  frag = vec4(c * a, a);
}`
