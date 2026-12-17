#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTime;
uniform vec3 uCamPos;
uniform mat4 uInvViewProj;
uniform vec2 uJitter;

uniform float uMass;
uniform float uSpin;
uniform float uIscoRadius;
uniform vec3 uDiskColor;
uniform float uDopplerStrength;
uniform float uJetIntensity;
uniform int uStepCount;

uniform float uAudioBass;
uniform float uAudioMid;
uniform float uAudioHigh;

const float PI = 3.14159265359;

// Interleaved Gradient Noise (IGN) for jittered raymarching
float ign(vec2 p) {
  vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
  return fract(magic.z * fract(dot(p, magic.xy)));
}

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);

  float n000 = hash13(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash13(i + vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);

  float nxy0 = mix(nx00, nx10, f.y);
  float nxy1 = mix(nx01, nx11, f.y);

  return mix(nxy0, nxy1, f.z);
}

float fbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise3(p);
    p = p * 2.05 + vec3(13.7, 7.3, 19.1);
    a *= 0.5;
  }
  return v;
}

// Background starfield & galactic nebula (evaluated at lensed ray direction -> Einstein ring!)
vec3 sampleStarfield(vec3 dir) {
  vec3 d = normalize(dir);

  // Subtle galactic band
  float band = exp(-abs(d.y * 2.6 + d.x * 0.45) * 3.2);
  float nebNoise = fbm(d * 4.5 + vec3(1.2, -0.5, 2.8));
  float dust = fbm(d * 9.0 + vec3(4.1, 2.2, -1.7));
  vec3 nebula = mix(vec3(0.02, 0.04, 0.09), vec3(0.18, 0.10, 0.24), nebNoise);
  nebula = mix(nebula, vec3(0.28, 0.18, 0.12), smoothstep(0.5, 0.85, dust) * 0.5);
  vec3 col = nebula * band * (0.55 + 0.35 * uAudioHigh);

  // Multi-layer crisp stars
  for (int layer = 0; layer < 2; layer++) {
    float scale = layer == 0 ? 115.0 : 210.0;
    vec3 cell = floor(d * scale);
    vec3 f = fract(d * scale) - 0.5;
    float rnd = hash13(cell + float(layer) * 71.3);
    if (rnd > 0.965) {
      vec3 jitterOffset = vec3(
        hash13(cell + 1.1),
        hash13(cell + 2.3),
        hash13(cell + 3.7)
      ) - 0.5;
      float dist = length(f - jitterOffset * 0.55);
      float star = smoothstep(0.24, 0.0, dist);
      float temp = hash13(cell + 9.4);
      vec3 starCol = mix(vec3(1.0, 0.72, 0.52), vec3(0.68, 0.84, 1.0), temp);
      float twinkle = 0.85 + 0.35 * sin(uTime * 3.0 + rnd * 60.0) * (0.3 + uAudioHigh);
      col += starCol * star * star * (layer == 0 ? 2.4 : 1.5) * twinkle;
    }
  }

  return col;
}

// Relativistic Doppler beaming color shift
vec3 applyDopplerShift(vec3 baseColor, float doppler, float strength) {
  float d = mix(1.0, doppler, strength);
  float beaming = pow(clamp(d, 0.22, 2.8), 3.1);

  // Blue shift when approaching (d > 1), red shift when receding (d < 1)
  vec3 blueTint = vec3(0.62, 0.84, 1.35);
  vec3 redTint = vec3(1.35, 0.42, 0.18);
  vec3 shifted = d >= 1.0
    ? mix(baseColor, baseColor * blueTint, clamp((d - 1.0) * 0.85, 0.0, 1.0))
    : mix(baseColor, baseColor * redTint, clamp((1.0 - d) * 1.15, 0.0, 1.0));

  return shifted * beaming;
}

void main() {
  // Sub-pixel Halton jitter in NDC
  vec2 jitteredUv = vUv + uJitter / uResolution;
  vec2 ndc = jitteredUv * 2.0 - 1.0;

  vec4 nearPoint = uInvViewProj * vec4(ndc, -1.0, 1.0);
  vec4 farPoint = uInvViewProj * vec4(ndc, 1.0, 1.0);
  vec3 rayOrigin = uCamPos;
  vec3 rayDir = normalize(farPoint.xyz / farPoint.w - nearPoint.xyz / nearPoint.w);

  // Schwarzschild & Kerr scales
  float rs = 2.0 * uMass;
  float rHorizon = uMass * (1.0 + sqrt(max(0.001, 1.0 - uSpin * uSpin * 0.96)));
  float rInner = max(rHorizon * 1.18, uIscoRadius * uMass * 0.55);
  float rOuter = 10.5 * uMass;

  vec3 pos = rayOrigin;
  vec3 vel = rayDir;

  // Angular momentum vector for gravitational bending
  vec3 L = cross(pos, vel);
  float L2 = dot(L, L);

  vec3 accumColor = vec3(0.0);
  float transmittance = 1.0;
  bool captured = false;

  float dither = ign(gl_FragCoord.xy + fract(uTime * 17.3) * 100.0);
  float firstHitDist = 100.0;

  for (int i = 0; i < 160; i++) {
    if (i >= uStepCount) break;

    float r = length(pos);
    if (r < rHorizon) {
      captured = true;
      firstHitDist = min(firstHitDist, length(pos - rayOrigin));
      break;
    }
    if (r > 36.0 && dot(pos, vel) > 0.0) {
      break;
    }

    // Adaptive step size: finer near photon sphere & equatorial disk
    float h = max(0.035, (r - rHorizon) * 0.14);
    float diskProximity = abs(pos.y) / max(1.0, r * 0.18);
    h = min(h, mix(0.06, 0.45, clamp(diskProximity, 0.0, 1.0)));
    if (i == 0) {
      h *= (0.45 + 0.55 * dither);
    }

    // Relativistic geodesic acceleration: -1.5 * rs * L^2 / r^5 * pos + Kerr frame dragging
    float invR = 1.0 / max(r, 0.001);
    float invR2 = invR * invR;
    float invR5 = invR2 * invR2 * invR;
    vec3 gravAccel = -1.5 * rs * L2 * invR5 * pos;

    // Kerr frame-dragging swirl around Y-axis
    vec3 spinAxis = vec3(0.0, 1.0, 0.0);
    vec3 drag = cross(spinAxis, pos) * (uSpin * rs * rs * 0.42 * invR2 * invR2);
    vel = normalize(vel + (gravAccel + drag) * h);

    vec3 nextPos = pos + vel * h;

    // Volumetric accretion disk sampling
    float rCyl = length(nextPos.xz);
    float diskThickness = (0.14 + 0.055 * rCyl) * (1.0 + 0.18 * uAudioBass);
    if (rCyl > rInner && rCyl < rOuter && abs(nextPos.y) < diskThickness * 2.2) {
      float verticalFalloff = exp(-pow(nextPos.y / diskThickness, 2.0));
      float radialFade = smoothstep(rInner, rInner + 0.45 * uMass, rCyl) *
                         (1.0 - smoothstep(rOuter * 0.58, rOuter, rCyl));

      float angle = atan(nextPos.z, nextPos.x);
      float keplerSpeed = 2.6 * sqrt(uMass / max(rCyl, 0.5));
      float flowAngle = angle - uTime * keplerSpeed * sign(uSpin + 0.0001);

      vec3 sampleCoord = vec3(
        cos(flowAngle) * rCyl * 0.85,
        nextPos.y * 2.8,
        sin(flowAngle) * rCyl * 0.85
      );
      float turb = fbm(sampleCoord * (1.4 + uAudioBass * 0.45) + vec3(0.0, uTime * 0.35, 0.0));
      float rings = 0.65 + 0.35 * sin(rCyl * 5.2 - turb * 3.5 - uTime * 1.4);
      float density = verticalFalloff * radialFade * smoothstep(0.18, 0.88, turb) * rings;

      if (density > 0.002) {
        firstHitDist = min(firstHitDist, length(nextPos - rayOrigin));

        // Keplerian tangent velocity for Relativistic Beaming
        vec3 tangent = normalize(vec3(-nextPos.z, 0.0, nextPos.x)) * sign(uSpin + 0.0001);
        float betaMag = clamp(sqrt(0.45 * rs / max(rCyl, rHorizon * 1.1)), 0.0, 0.68);
        vec3 beta = tangent * betaMag;
        float gamma = inversesqrt(max(0.05, 1.0 - dot(beta, beta)));
        float doppler = 1.0 / (gamma * (1.0 - dot(beta, -vel)));

        // Radial temperature gradient (hotter near ISCO)
        float heat = pow(clamp(rInner / max(rCyl, rInner), 0.1, 1.0), 0.75);
        vec3 localColor = mix(uDiskColor * vec3(1.15, 0.62, 0.35), uDiskColor * 1.65, heat);
        localColor = applyDopplerShift(localColor, doppler, uDopplerStrength);

        float emission = density * (2.8 + 1.8 * uAudioBass) * h * 2.4;
        accumColor += transmittance * localColor * emission;
        transmittance *= exp(-density * h * 1.65);
        if (transmittance < 0.015) break;
      }
    }

    // Relativistic Polar Plasma Jets
    if (uJetIntensity > 0.01 && r > rHorizon * 1.25 && r < 22.0) {
      float absY = abs(nextPos.y);
      float coneRadius = 0.28 + pow(absY, 0.72) * 0.24;
      float rXZ = length(nextPos.xz);
      if (rXZ < coneRadius * 1.8 && absY > rHorizon * 0.9) {
        float jetMask = exp(-pow(rXZ / coneRadius, 2.2));
        float axialFade = smoothstep(rHorizon, rHorizon * 2.5, absY) *
                          exp(-absY * 0.12);
        float helixAngle = atan(nextPos.z, nextPos.x) + absY * 1.8 - uTime * 3.8 * sign(nextPos.y);
        float jetNoise = fbm(vec3(cos(helixAngle), absY * 0.55 - uTime * 2.6, sin(helixAngle)) * 2.0);
        float jetDensity = jetMask * axialFade * smoothstep(0.25, 0.85, jetNoise);

        if (jetDensity > 0.002) {
          float pulse = 1.0 + uAudioMid * 1.6;
          vec3 jetColor = mix(vec3(0.32, 0.62, 1.35), vec3(0.82, 0.92, 1.5), jetNoise);
          accumColor += transmittance * jetColor * jetDensity * uJetIntensity * pulse * h * 1.35;
        }
      }
    }

    pos = nextPos;
    L = cross(pos, vel);
    L2 = dot(L, L);
  }

  // Photon ring subtle glow near capture boundary
  if (!captured && transmittance > 0.01) {
    vec3 bg = sampleStarfield(vel);
    accumColor += transmittance * bg;
  }

  fragColor = vec4(accumColor, clamp(firstHitDist / 40.0, 0.0, 1.0));
}
