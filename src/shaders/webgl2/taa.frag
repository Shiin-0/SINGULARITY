#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uCurrentTex;
uniform sampler2D uHistoryTex;
uniform vec2 uResolution;
uniform mat4 uInvViewProj;
uniform mat4 uPrevViewProj;
uniform float uBlendFactor;
uniform int uTaaEnabled;

vec3 rgbToYCoCg(vec3 c) {
  float y = dot(c, vec3(0.25, 0.5, 0.25));
  float co = dot(c, vec3(0.5, 0.0, -0.5));
  float cg = dot(c, vec3(-0.25, 0.5, -0.25));
  return vec3(y, co, cg);
}

vec3 yCoCgToRgb(vec3 c) {
  float y = c.x;
  float co = c.y;
  float cg = c.z;
  return vec3(y + co - cg, y + cg, y - co - cg);
}

void main() {
  vec4 currentSample = texture(uCurrentTex, vUv);
  if (uTaaEnabled == 0) {
    fragColor = vec4(currentSample.rgb, 1.0);
    return;
  }

  // Reproject screen UV using approximate hit depth
  float depthNorm = currentSample.a;
  vec2 ndc = vUv * 2.0 - 1.0;
  vec4 worldPos = uInvViewProj * vec4(ndc, mix(-0.8, 0.995, depthNorm), 1.0);
  worldPos /= worldPos.w;

  vec4 prevClip = uPrevViewProj * worldPos;
  vec2 prevUv = (prevClip.xy / prevClip.w) * 0.5 + 0.5;

  if (prevUv.x < 0.0 || prevUv.x > 1.0 || prevUv.y < 0.0 || prevUv.y > 1.0) {
    fragColor = vec4(currentSample.rgb, 1.0);
    return;
  }

  // 3x3 YCoCg neighborhood clamping to prevent ghosting
  vec2 texel = 1.0 / uResolution;
  vec3 minYCoCg = vec3(1e9);
  vec3 maxYCoCg = vec3(-1e9);

  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec3 s = texture(uCurrentTex, vUv + vec2(float(x), float(y)) * texel).rgb;
      vec3 ycc = rgbToYCoCg(s);
      minYCoCg = min(minYCoCg, ycc);
      maxYCoCg = max(maxYCoCg, ycc);
    }
  }

  vec3 historyRgb = texture(uHistoryTex, prevUv).rgb;
  vec3 historyYcc = clamp(rgbToYCoCg(historyRgb), minYCoCg, maxYCoCg);
  vec3 clampedHistory = yCoCgToRgb(historyYcc);

  float velocity = length(prevUv - vUv) * 35.0;
  float dynamicBlend = clamp(uBlendFactor - velocity * 0.25, 0.55, 0.95);
  vec3 resolved = mix(currentSample.rgb, clampedHistory, dynamicBlend);

  fragColor = vec4(max(resolved, vec3(0.0)), 1.0);
}
