struct Uniforms {
  invViewProj: mat4x4<f32>,
  camPos: vec3<f32>,
  time: f32,
  resolution: vec2<f32>,
  mass: f32,
  spin: f32,
  iscoRadius: f32,
  dopplerStrength: f32,
  jetIntensity: f32,
  audioBass: f32,
  diskColor: vec3<f32>,
  stepCount: u32,
};

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var outTex: texture_storage_2d<rgba8unorm, write>;

fn hash13(p3_in: vec3<f32>) -> f32 {
  var p3 = fract(p3_in * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

fn noise3(p: vec3<f32>) -> f32 {
  let i = floor(p);
  var f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  let n00 = mix(hash13(i), hash13(i + vec3<f32>(1.0, 0.0, 0.0)), f.x);
  let n10 = mix(hash13(i + vec3<f32>(0.0, 1.0, 0.0)), hash13(i + vec3<f32>(1.0, 1.0, 0.0)), f.x);
  let n01 = mix(hash13(i + vec3<f32>(0.0, 0.0, 1.0)), hash13(i + vec3<f32>(1.0, 0.0, 1.0)), f.x);
  let n11 = mix(hash13(i + vec3<f32>(0.0, 1.0, 1.0)), hash13(i + vec3<f32>(1.0, 1.0, 1.0)), f.x);
  return mix(mix(n00, n10, f.y), mix(n01, n11, f.y), f.z);
}

fn acesFilmic(x: vec3<f32>) -> vec3<f32> {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3<f32>(0.0), vec3<f32>(1.0));
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let dims = vec2<u32>(u32(u.resolution.x), u32(u.resolution.y));
  if (gid.x >= dims.x || gid.y >= dims.y) {
    return;
  }

  let uv = (vec2<f32>(gid.xy) + 0.5) / u.resolution;
  let ndc = vec2<f32>(uv.x * 2.0 - 1.0, (1.0 - uv.y) * 2.0 - 1.0);

  let nearP = u.invViewProj * vec4<f32>(ndc, -1.0, 1.0);
  let farP = u.invViewProj * vec4<f32>(ndc, 1.0, 1.0);
  var pos = u.camPos;
  var vel = normalize(farP.xyz / farP.w - nearP.xyz / nearP.w);

  let rs = 2.0 * u.mass;
  let rHorizon = u.mass * (1.0 + sqrt(max(0.001, 1.0 - u.spin * u.spin * 0.96)));
  let rInner = max(rHorizon * 1.18, u.iscoRadius * u.mass * 0.55);
  let rOuter = 10.5 * u.mass;

  var L = cross(pos, vel);
  var L2 = dot(L, L);
  var accum = vec3<f32>(0.0);
  var trans = 1.0;
  var captured = false;

  for (var i: u32 = 0u; i < u.stepCount; i = i + 1u) {
    let r = length(pos);
    if (r < rHorizon) {
      captured = true;
      break;
    }
    if (r > 36.0 && dot(pos, vel) > 0.0) {
      break;
    }

    let h = max(0.04, (r - rHorizon) * 0.14);
    let invR = 1.0 / max(r, 0.001);
    let invR2 = invR * invR;
    let invR5 = invR2 * invR2 * invR;
    let grav = -1.5 * rs * L2 * invR5 * pos;
    let drag = cross(vec3<f32>(0.0, 1.0, 0.0), pos) * (u.spin * rs * rs * 0.42 * invR2 * invR2);
    vel = normalize(vel + (grav + drag) * h);
    let nextPos = pos + vel * h;

    let rCyl = length(nextPos.xz);
    let diskThick = (0.14 + 0.055 * rCyl) * (1.0 + 0.18 * u.audioBass);
    if (rCyl > rInner && rCyl < rOuter && abs(nextPos.y) < diskThick * 2.2) {
      let vFall = exp(-pow(nextPos.y / diskThick, 2.0));
      let rFade = smoothstep(rInner, rInner + 0.45 * u.mass, rCyl) *
                  (1.0 - smoothstep(rOuter * 0.58, rOuter, rCyl));
      let angle = atan2(nextPos.z, nextPos.x) - u.time * 2.2 * sqrt(u.mass / max(rCyl, 0.5));
      let turb = noise3(vec3<f32>(cos(angle) * rCyl, nextPos.y * 2.5, sin(angle) * rCyl) * 1.5);
      let density = vFall * rFade * smoothstep(0.2, 0.85, turb);

      if (density > 0.002) {
        let tangent = normalize(vec3<f32>(-nextPos.z, 0.0, nextPos.x));
        let beta = tangent * clamp(sqrt(0.45 * rs / max(rCyl, rHorizon * 1.1)), 0.0, 0.68);
        let gamma = inverseSqrt(max(0.05, 1.0 - dot(beta, beta)));
        let doppler = mix(1.0, 1.0 / (gamma * (1.0 - dot(beta, -vel))), u.dopplerStrength);
        let col = u.diskColor * pow(clamp(doppler, 0.25, 2.6), 3.0);
        accum += trans * col * density * (2.8 + 1.6 * u.audioBass) * h * 2.2;
        trans *= exp(-density * h * 1.6);
        if (trans < 0.02) { break; }
      }
    }

    pos = nextPos;
    L = cross(pos, vel);
    L2 = dot(L, L);
  }

  if (!captured && trans > 0.01) {
    let cell = floor(vel * 140.0);
    let rnd = hash13(cell);
    if (rnd > 0.972) {
      accum += trans * vec3<f32>(0.85, 0.9, 1.0) * 1.4;
    }
  }

  let mapped = pow(acesFilmic(accum * 1.1), vec3<f32>(1.0 / 2.2));
  textureStore(outTex, vec2<i32>(gid.xy), vec4<f32>(mapped, 1.0));
}
