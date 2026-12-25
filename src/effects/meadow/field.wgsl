// Shared by both passes: where each row of grass stands, and the wind.

export const LAYERS: i32 = 6;

/// Row l, back (0) to front (5): ground height, blade height, spacing, width,
/// all in screen heights with y up from the bottom edge. The last row stands
/// right in front of the lens.
export fn row(l: i32) -> vec4f {
  switch l {
    case 0: { return vec4f(0.322, 0.050, 0.0040, 0.0011); }
    case 1: { return vec4f(0.272, 0.100, 0.0056, 0.0015); }
    case 2: { return vec4f(0.200, 0.185, 0.0076, 0.0021); }
    case 3: { return vec4f(0.095, 0.320, 0.0090, 0.0028); }
    case 4: { return vec4f(-0.045, 0.530, 0.0122, 0.0040); }
    default: { return vec4f(-0.230, 0.600, 0.0620, 0.0105); }
  }
}

/// The wind's bend at x: a steady lean, slow swells and gust fronts that roll
/// across the field from left to right.
export fn wind(x: f32, t: f32, l: f32, strength: f32) -> f32 {
  let swell = 0.18 * sin(x * 2.3 - t * 1.1 + l * 0.4) + 0.1 * sin(x * 5.7 - t * 2.3 + l);
  let front = fract((x - t * 0.32) * 0.35);
  let gust = 0.55 * smoothstep(0.0, 0.08, front) * (1.0 - smoothstep(0.08, 0.5, front));
  return strength * (0.12 + swell + gust);
}
