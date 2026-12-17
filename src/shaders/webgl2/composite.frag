#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSceneTex;
uniform sampler2D uBloomTex;
uniform float uBloomStrength;
uniform float uAudioHigh;

vec3 acesFilmic(vec3 x) {
  float a = 2.51;
  float b = 0.03;
  float c = 2.43;
  float d = 0.59;
  float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec3 scene = texture(uSceneTex, vUv).rgb;
  vec3 bloom = texture(uBloomTex, vUv).rgb;

  float bloomGain = uBloomStrength * (1.0 + uAudioHigh * 0.45);
  vec3 hdr = scene + bloom * bloomGain * 0.55;

  // Subtle cinematic vignette
  vec2 centered = vUv - 0.5;
  float vignette = 1.0 - dot(centered, centered) * 0.42;
  hdr *= vignette;

  vec3 mapped = acesFilmic(hdr * 1.12);
  vec3 srgb = pow(mapped, vec3(1.0 / 2.2));
  fragColor = vec4(srgb, 1.0);
}
