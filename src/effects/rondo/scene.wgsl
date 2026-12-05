// A round score. Sixteen steps around, eight notes from the inside out, each
// cell a small lamp that is lit or dark. A playhead sweeps the round like
// the hand of a clock, leaving a faint wake, and every lit cell it reaches
// flares white, throws out a ring and settles back to its colour: deep
// blue for the low notes inside, through violet and rose to amber at the
// rim. The room behind takes on a little of whatever has just played.
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  round: vec4f,              // centre x, y, inner radius, outer radius
  play: vec4f,               // playhead in steps, hovered cell (-1 none), pointer presence, _
  wash: vec4f,               // colour of what just played, playhead speed in steps a second
  cells: array<vec4f, 32>,   // lit 0/1, cell = ring * 16 + step
  trigs: array<vec4f, 32>,   // time each cell last sounded
}
@group(0) @binding(0) var<uniform> view: View;

const TAU = 6.2831853;
const STEPS = 16.0;
const RINGS = 8.0;

fn cellOn(i: i32) -> f32 { return view.cells[i / 4][i % 4]; }
fn cellTrig(i: i32) -> f32 { return view.trigs[i / 4][i % 4]; }

fn noteColour(ring: f32) -> vec3f {
  let k = ring / (RINGS - 1.0);
  let a = vec3f(0.16, 0.42, 1.0);
  let b = vec3f(0.55, 0.32, 1.0);
  let c = vec3f(1.0, 0.36, 0.56);
  let d = vec3f(1.0, 0.72, 0.3);
  var col = mix(a, b, smoothstep(0.0, 0.35, k));
  col = mix(col, c, smoothstep(0.3, 0.7, k));
  col = mix(col, d, smoothstep(0.65, 1.0, k));
  return col;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let t = view.time;
  let x = vec2f(uv.x * view.aspect, 1.0 - uv.y);
  let px = 1.0 / view.res.y;
  let c = view.round.xy;
  let r0 = view.round.z;
  let R = view.round.w;
  let dr = (R - r0) / RINGS;
  let d = x - c;
  let r = length(d);
  // Angle as 0..1 clockwise from twelve o'clock.
  let u = fract(atan2(d.x, d.y) / TAU + 1.0);

  // The room: near black, warmed by what just played, lighter round the
  // score.
  var col = vec3f(0.02, 0.022, 0.035);
  col += view.wash.rgb * 0.09 * exp(-r * r / (R * R * 2.0));
  col += vec3f(0.03, 0.035, 0.06) * exp(-r * r / (R * R * 0.8));

  // The playhead's wake: brightest just behind the hand, fading over a
  // quarter turn, only within the score.
  let ph = view.play.x / STEPS;
  let behind = fract(ph - u);
  let inBand = smoothstep(r0 - dr * 0.5, r0, r) * (1.0 - smoothstep(R, R + dr * 0.5, r));
  col += vec3f(0.06, 0.07, 0.12) * exp(-behind * 10.0) * inBand;
  // The hand itself, a hairline.
  let armD = abs(fract(u - ph + 0.5) - 0.5) * TAU * r;
  col += vec3f(0.55, 0.6, 0.75) * (1.0 - smoothstep(0.5 * px, 1.6 * px, armD)) * inBand * 0.5;

  // Guides: faint circles between rings, ticks every four steps outside.
  let ringF = (r - r0) / dr;
  let guide = abs(fract(ringF + 0.5) - 0.5) * dr;
  col += vec3f(0.05, 0.055, 0.08) * (1.0 - smoothstep(0.3 * px, 1.2 * px, guide)) * step(-0.01, ringF) * step(ringF, RINGS + 0.01) * 0.6;
  let tick = abs(fract(u * 4.0 + 0.5) - 0.5) / 4.0 * TAU * r;
  let tickBand = step(R + dr * 0.25, r) * step(r, R + dr * 0.9);
  col += vec3f(0.3, 0.32, 0.4) * (1.0 - smoothstep(0.4 * px, 1.4 * px, tick)) * tickBand;

  // The lamps: this pixel's cell and its neighbours, for glow and rings
  // that spill past the cell.
  let ring = floor(ringF);
  let stp = floor(u * STEPS);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let rk = ring + f32(j);
      if (rk < 0.0 || rk >= RINGS) { continue; }
      let sk = (stp + f32(i) + STEPS) % STEPS;
      let id = i32(rk) * 16 + i32(sk);
      let rc = r0 + (rk + 0.5) * dr;
      let ac = (sk + 0.5) / STEPS * TAU;
      let pc = c + rc * vec2f(sin(ac), cos(ac));
      let dist = length(x - pc);
      let size = min(dr, TAU * rc / STEPS) * 0.34;
      let lit = cellOn(id);
      let age = t - cellTrig(id);
      let flash = select(0.0, exp(-age * 4.0), age >= 0.0);
      let ncol = noteColour(rk);
      let core = 1.0 - smoothstep(size - px, size + px, dist);
      if (i == 0 && j == 0) {
        // A dark lamp: a thin ring, brighter where the hand is over it.
        let hov = select(0.0, view.play.z, f32(id) == view.play.y);
        let rim = 1.0 - smoothstep(0.4 * px, 1.3 * px, abs(dist - size * 0.85));
        col += mix(vec3f(0.09, 0.1, 0.14), ncol * 0.7, hov) * rim * (1.0 - lit) * (1.0 + 2.0 * hov);
        col += ncol * 0.35 * hov * core * (1.0 - lit);
        // A lit lamp: its colour, a hot centre, white when it sounds.
        let body = mix(ncol * 0.85, vec3f(1.0, 0.98, 0.94), flash * 0.85);
        let centre = exp(-dist * dist / (size * size * 0.25));
        col = mix(col, body + ncol * centre * 0.4, core * lit);
        col += vec3f(1.0) * rim * hov * lit * 0.4;
      }
      // Glow, wider and brighter as it sounds.
      let g = size * (1.4 + 2.2 * flash);
      col += ncol * lit * (0.12 + 0.7 * flash) * exp(-dist * dist / (g * g));
      // A ring thrown out as it sounds.
      if (age >= 0.0 && age < 1.0 && lit > 0.5) {
        let rad = size * (1.0 + age * 7.0);
        let w = px * 1.2 + size * 0.15 * age;
        col += ncol * (1.0 - age) * (1.0 - age) * 0.5 * exp(-pow((dist - rad) / w, 2.0));
      }
    }
  }

  // Light trails: each note, as it sounds, draws a comet along its own ring
  // that follows the hand for a moment and fades.
  if (ring >= 0.0 && ring < RINGS) {
    let rc = r0 + (ring + 0.5) * dr;
    let band = exp(-pow((r - rc) / (dr * 0.2), 2.0));
    let ncol = noteColour(ring);
    var trail = 0.0;
    for (var k = 0; k < 5; k++) {
      let sk = (stp - f32(k) + STEPS) % STEPS;
      let id = i32(ring) * 16 + i32(sk);
      let age = t - cellTrig(id);
      if (cellOn(id) < 0.5 || age < 0.0 || age > 1.2) { continue; }
      // How far round from the note's centre this pixel is, in steps.
      let ahead = fract(u - (sk + 0.5) / STEPS + 1.0) * STEPS;
      let head = min(age * view.wash.w, 4.0);
      if (ahead > 0.0 && ahead < head) {
        trail = max(trail, exp(-ahead * 0.7) * exp(-age * 2.2) * smoothstep(head, head - 0.3, ahead));
      }
    }
    col += ncol * (band * 1.5 + 0.25 * exp(-pow((r - rc) / (dr * 0.5), 2.0))) * trail;
  }

  // A hub that beats with the steps.
  let beat = exp(-fract(view.play.x) * 6.0) * select(0.35, 1.0, fract(view.play.x / 4.0) < 0.25);
  let hubR = r0 * 0.28;
  col += vec3f(0.75, 0.8, 1.0) * (1.0 - smoothstep(hubR * 0.35 - px, hubR * 0.35 + px, r)) * (0.25 + 0.6 * beat);
  col += vec3f(0.3, 0.35, 0.6) * beat * 0.12 * exp(-r * r / (r0 * r0 * 0.3));

  // Grain and a soft vignette, then a filmic shoulder for the flares.
  let e = uv * (1.0 - uv);
  col *= mix(0.75, 1.0, pow(clamp(e.x * e.y * 16.0, 0.0, 1.0), 0.3));
  col = col / (1.0 + max(col - vec3f(0.85), vec3f(0.0)));
  col += (hash21(uv * view.res + 3.1) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}
