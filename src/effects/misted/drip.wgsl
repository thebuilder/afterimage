// The running drops, worked out from time alone. The step pass clears their
// trails and the present pass draws their heads, so both must agree.

fn hash11(n: f32) -> f32 {
  return fract(sin(n * 127.1) * 43758.5453);
}

/// How many lanes the window has for drops to run in.
export fn dripCount(aspect: f32) -> f32 { return max(7.0, floor(15.0 * aspect)); }

/// The drop in lane `c`: where its head is in uv, its radius, and 1 while it
/// runs. Each run is a new drop with its own size, speed and path.
export fn dripAt(c: f32, n: f32, t: f32, drips: f32) -> vec4f {
  let own = hash11(c * 1.7 + 3.0);
  let every = 9.0 + 13.0 * hash11(c * 2.9 + 5.0);
  let k = t / every + own;
  let run = floor(k);
  let h = hash11(run * 3.7 + c * 11.3);
  if (h > 0.46 * drips || c < 0.0 || c >= n) { return vec4f(0.0); }
  let h2 = hash11(run * 7.1 + c * 5.9);
  let h3 = hash11(run * 1.9 + c * 17.7);
  let u = fract(k);
  // It hangs, lets go, catches on something, and goes again.
  let fall = u * 1.35 + 0.045 * sin(u * 21.0 + h2 * 20.0) + 0.020 * sin(u * 47.0 + h * 40.0);
  let start = -0.05 + 0.55 * h2 * h2;
  let y = start + fall;
  let x = (c + 0.5 + 0.30 * (h3 - 0.5)) / n + (0.0065 * sin(y * 13.0 + h * 50.0) + 0.0028 * sin(y * 37.0 + h2 * 30.0));
  return vec4f(x, y, 0.0055 + 0.0062 * h3, 1.0);
}
