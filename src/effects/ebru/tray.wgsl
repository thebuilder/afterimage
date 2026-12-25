// The marbling tray, shared by the marbling pass and the picture: the dark
// size the paint floats on, and the paints themselves.

export fn thash(p: vec2f) -> f32 {
  var q = fract(p * vec2f(123.34, 456.21));
  q += dot(q, q + 45.32);
  return fract(q.x * q.y);
}

export fn tnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(thash(i), thash(i + vec2f(1.0, 0.0)), u.x), mix(thash(i + vec2f(0.0, 1.0)), thash(i + vec2f(1.0, 1.0)), u.x), u.y);
}

/// The first throw of paint, laid before the picture starts: two inks
/// shaken off a horsehair brush until their drops crowd each other into a
/// stone pattern, night blue islands with a paler rim, veined by the size
/// showing between them. The combs drag it along with everything else.
export fn ground(p: vec2f) -> vec3f {
  let warp = vec2f(tnoise(p * 7.0 + 3.0), tnoise(p * 7.0 + 19.0)) - 0.5;
  let q = p * 21.0 + warp * 1.6;
  let id = floor(q);
  var f1 = 9.0;
  var f2 = 9.0;
  var own = vec2f(0.0);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let c = id + vec2f(f32(i), f32(j));
      let h = vec2f(thash(c + 11.0), thash(c + 37.0));
      // Drops differ in size, so big ones shoulder small ones aside.
      let d = length(c + 0.5 + 0.8 * (h - 0.5) - q) - 0.55 * thash(c + 71.0);
      if (d < f1) { f2 = f1; f1 = d; own = c; } else if (d < f2) { f2 = d; }
    }
  }
  let gap = f2 - f1;
  let h = thash(own + 5.0);
  let deep = mix(vec3f(0.034, 0.056, 0.128), vec3f(0.044, 0.092, 0.142), h);
  let ink = mix(deep, vec3f(0.092, 0.120, 0.165), smoothstep(0.30, 0.08, gap) * 0.75);
  let vein = vec3f(0.022, 0.030, 0.052);
  let c = mix(vein, ink, smoothstep(0.030, 0.085, gap));
  return c * (1.35 + 0.75 * tnoise(p * 2.6 + 1.0));
}

/// Six earth and mineral paints, in the order the hand picks them up.
export fn paint(i: f32) -> vec3f {
  let k = i32(i) % 6;
  switch k {
    case 0: { return vec3f(0.93, 0.89, 0.79); }   // cream
    case 1: { return vec3f(0.64, 0.17, 0.14); }   // oxblood
    case 2: { return vec3f(0.85, 0.60, 0.21); }   // ochre
    case 3: { return vec3f(0.16, 0.27, 0.53); }   // indigo
    case 4: { return vec3f(0.17, 0.46, 0.44); }   // verdigris
    default: { return vec3f(0.83, 0.66, 0.55); }  // rose clay
  }
}
