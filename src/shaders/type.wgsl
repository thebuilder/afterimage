// A small typeface drawn as strokes: an engineer's round-cornered capitals
// and figures, cap height 1, baseline at 0, left edge at 0. Every glyph is a
// handful of lines and arcs, so it stays sharp at any size and any weight:
// `glyph` returns the distance to the strokes' centre line.
// Codes: 0 to 9 are the figures, 10 to 35 the letters A to Z, 36 a slash,
// 37 a full stop, 38 plus, 39 minus, anything else a space.

fn line(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let pa = p - a;
  let ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}

/// Part of a circle, from angle a, turning s radians anticlockwise.
fn arc(p: vec2f, c: vec2f, r: f32, a: f32, s: f32) -> f32 {
  let q = p - c;
  let th = atan2(q.y, q.x) - a;
  let t = th - 6.2831853 * floor(th / 6.2831853);
  if (t < s) { return abs(length(q) - r); }
  return min(length(q - r * vec2f(cos(a), sin(a))), length(q - r * vec2f(cos(a + s), sin(a + s))));
}

fn stem(p: vec2f, x: f32) -> f32 { return line(p, vec2f(x, 0.0), vec2f(x, 1.0)); }
fn bar(p: vec2f, y: f32, a: f32, b: f32) -> f32 { return line(p, vec2f(a, y), vec2f(b, y)); }
fn bowl(p: vec2f, r: f32) -> f32 {
  let q = p - vec2f(r, clamp(p.y, r, 1.0 - r));
  return abs(length(q) - r);
}

/// How far to move on after a glyph, letter space included.
export fn advance(c: i32) -> f32 {
  switch c {
    case 1: { return 0.50; }
    case 18: { return 0.24; }
    case 14, 15, 21: { return 0.70; }
    case 19: { return 0.62; }
    case 22: { return 0.96; }
    case 32: { return 1.16; }
    case 10, 31, 33, 34, 29: { return 0.86; }
    case 36: { return 0.66; }
    case 37: { return 0.24; }
    default: {
      if (c < 0 || c > 39) { return 0.46; }
      return 0.80;
    }
  }
}

export fn glyph(p: vec2f, c: i32) -> f32 {
  switch c {
    case 0: { return bowl(p, 0.28); }
    case 1: { return min(stem(p, 0.27), line(p, vec2f(0.27, 1.0), vec2f(0.05, 0.80))); }
    case 2: { return min(min(arc(p, vec2f(0.28, 0.72), 0.28, -0.62, 3.6), line(p, vec2f(0.508, 0.557), vec2f(0.0, 0.0))), bar(p, 0.0, 0.0, 0.56)); }
    case 3: { return min(arc(p, vec2f(0.27, 0.765), 0.235, -1.571, 4.2), arc(p, vec2f(0.27, 0.27), 0.27, -2.65, 4.22)); }
    case 4: { return min(min(stem(p, 0.42), line(p, vec2f(0.42, 1.0), vec2f(0.0, 0.27))), bar(p, 0.27, 0.0, 0.58)); }
    case 5: { return min(min(bar(p, 1.0, 0.09, 0.50), line(p, vec2f(0.09, 1.0), vec2f(0.055, 0.54))), arc(p, vec2f(0.265, 0.31), 0.31, -2.6, 4.88)); }
    case 6: { return min(abs(length(p - vec2f(0.28, 0.29)) - 0.28), line(p, vec2f(0.035, 0.43), vec2f(0.36, 1.0))); }
    case 7: { return min(bar(p, 1.0, 0.0, 0.54), line(p, vec2f(0.54, 1.0), vec2f(0.17, 0.0))); }
    case 8: { return min(abs(length(p - vec2f(0.28, 0.765)) - 0.232), abs(length(p - vec2f(0.28, 0.27)) - 0.268)); }
    case 9: { return min(abs(length(p - vec2f(0.28, 0.71)) - 0.28), line(p, vec2f(0.525, 0.57), vec2f(0.20, 0.0))); }
    case 10: { return min(min(line(p, vec2f(0.0, 0.0), vec2f(0.34, 1.0)), line(p, vec2f(0.34, 1.0), vec2f(0.68, 0.0))), bar(p, 0.32, 0.11, 0.57)); }
    case 11: {
      let bowls = min(arc(p, vec2f(0.28, 0.765), 0.235, -1.571, 3.1416), arc(p, vec2f(0.30, 0.265), 0.265, -1.571, 3.1416));
      return min(min(bowls, stem(p, 0.0)), min(bar(p, 1.0, 0.0, 0.28), min(bar(p, 0.53, 0.0, 0.30), bar(p, 0.0, 0.0, 0.30))));
    }
    case 12: { return min(min(arc(p, vec2f(0.30, 0.70), 0.30, 0.30, 2.84), arc(p, vec2f(0.30, 0.30), 0.30, 3.1416, 2.84)), line(p, vec2f(0.0, 0.30), vec2f(0.0, 0.70))); }
    case 13: {
      let round = min(min(arc(p, vec2f(0.25, 0.67), 0.33, 0.0, 1.571), arc(p, vec2f(0.25, 0.33), 0.33, -1.571, 1.571)), line(p, vec2f(0.58, 0.33), vec2f(0.58, 0.67)));
      return min(min(round, stem(p, 0.0)), min(bar(p, 1.0, 0.0, 0.25), bar(p, 0.0, 0.0, 0.25)));
    }
    case 14: { return min(min(stem(p, 0.0), bar(p, 1.0, 0.0, 0.48)), min(bar(p, 0.52, 0.0, 0.42), bar(p, 0.0, 0.0, 0.48))); }
    case 15: { return min(min(stem(p, 0.0), bar(p, 1.0, 0.0, 0.48)), bar(p, 0.52, 0.0, 0.42)); }
    case 16: {
      let c2 = min(min(arc(p, vec2f(0.30, 0.70), 0.30, 0.30, 2.84), arc(p, vec2f(0.30, 0.30), 0.30, 3.1416, 3.1416)), line(p, vec2f(0.0, 0.30), vec2f(0.0, 0.70)));
      return min(c2, min(line(p, vec2f(0.60, 0.30), vec2f(0.60, 0.48)), bar(p, 0.48, 0.34, 0.60)));
    }
    case 17: { return min(min(stem(p, 0.0), stem(p, 0.58)), bar(p, 0.52, 0.0, 0.58)); }
    case 18: { return stem(p, 0.02); }
    case 19: { return min(line(p, vec2f(0.40, 0.22), vec2f(0.40, 1.0)), arc(p, vec2f(0.20, 0.21), 0.20, 3.1416, 3.1416)); }
    case 20: { return min(stem(p, 0.0), min(line(p, vec2f(0.0, 0.36), vec2f(0.52, 1.0)), line(p, vec2f(0.17, 0.57), vec2f(0.56, 0.0)))); }
    case 21: { return min(stem(p, 0.0), bar(p, 0.0, 0.0, 0.46)); }
    case 22: { return min(min(stem(p, 0.0), stem(p, 0.72)), min(line(p, vec2f(0.0, 1.0), vec2f(0.36, 0.36)), line(p, vec2f(0.36, 0.36), vec2f(0.72, 1.0)))); }
    case 23: { return min(min(stem(p, 0.0), stem(p, 0.58)), line(p, vec2f(0.0, 1.0), vec2f(0.58, 0.0))); }
    case 24: { return bowl(p, 0.31); }
    case 25: { return min(min(stem(p, 0.0), arc(p, vec2f(0.28, 0.74), 0.26, -1.571, 3.1416)), min(bar(p, 1.0, 0.0, 0.28), bar(p, 0.48, 0.0, 0.28))); }
    case 26: { return min(bowl(p, 0.31), line(p, vec2f(0.38, 0.20), vec2f(0.64, -0.05))); }
    case 27: {
      let pp = min(min(stem(p, 0.0), arc(p, vec2f(0.28, 0.74), 0.26, -1.571, 3.1416)), min(bar(p, 1.0, 0.0, 0.28), bar(p, 0.48, 0.0, 0.28)));
      return min(pp, line(p, vec2f(0.27, 0.48), vec2f(0.56, 0.0)));
    }
    case 28: { return min(arc(p, vec2f(0.28, 0.755), 0.245, 0.45, 4.262), arc(p, vec2f(0.28, 0.255), 0.255, -2.70, 4.271)); }
    case 29: { return min(stem(p, 0.33), bar(p, 1.0, 0.0, 0.66)); }
    case 30: { return min(min(line(p, vec2f(0.0, 0.29), vec2f(0.0, 1.0)), line(p, vec2f(0.58, 0.29), vec2f(0.58, 1.0))), arc(p, vec2f(0.29, 0.29), 0.29, 3.1416, 3.1416)); }
    case 31: { return min(line(p, vec2f(0.0, 1.0), vec2f(0.33, 0.0)), line(p, vec2f(0.33, 0.0), vec2f(0.66, 1.0))); }
    case 32: { return min(min(line(p, vec2f(0.0, 1.0), vec2f(0.24, 0.0)), line(p, vec2f(0.24, 0.0), vec2f(0.48, 1.0))), min(line(p, vec2f(0.48, 1.0), vec2f(0.72, 0.0)), line(p, vec2f(0.72, 0.0), vec2f(0.96, 1.0)))); }
    case 33: { return min(line(p, vec2f(0.0, 0.0), vec2f(0.62, 1.0)), line(p, vec2f(0.0, 1.0), vec2f(0.62, 0.0))); }
    case 34: { return min(line(p, vec2f(0.33, 0.0), vec2f(0.33, 0.46)), min(line(p, vec2f(0.33, 0.46), vec2f(0.0, 1.0)), line(p, vec2f(0.33, 0.46), vec2f(0.66, 1.0)))); }
    case 35: { return min(min(bar(p, 1.0, 0.0, 0.56), bar(p, 0.0, 0.0, 0.56)), line(p, vec2f(0.56, 1.0), vec2f(0.0, 0.0))); }
    case 36: { return line(p, vec2f(0.0, -0.06), vec2f(0.44, 1.06)); }
    case 37: { return length(p - vec2f(0.03, 0.02)); }
    case 38: { return min(bar(p, 0.5, 0.06, 0.56), line(p, vec2f(0.31, 0.25), vec2f(0.31, 0.75))); }
    case 39: { return bar(p, 0.5, 0.06, 0.56); }
    default: { return 1e3; }
  }
}
