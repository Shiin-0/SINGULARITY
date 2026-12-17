#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSourceTex;
uniform vec2 uTexelSize;
uniform int uMode; // 0 = bright pass, 1 = horizontal blur, 2 = vertical blur

void main() {
  if (uMode == 0) {
    vec3 col = texture(uSourceTex, vUv).rgb;
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float soft = clamp(lum - 0.85, 0.0, 2.0) / max(lum, 0.001);
    fragColor = vec4(col * soft, 1.0);
    return;
  }

  vec2 dir = uMode == 1 ? vec2(uTexelSize.x, 0.0) : vec2(0.0, uTexelSize.y);
  const float weights[5] = float[](0.227027, 0.1945946, 0.1216216, 0.054054, 0.016216);

  vec3 result = texture(uSourceTex, vUv).rgb * weights[0];
  for (int i = 1; i < 5; i++) {
    vec2 off = dir * float(i) * 1.45;
    result += texture(uSourceTex, vUv + off).rgb * weights[i];
    result += texture(uSourceTex, vUv - off).rgb * weights[i];
  }

  fragColor = vec4(result, 1.0);
}
