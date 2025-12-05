export const simulationVertexShader = `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const simulationFragmentShader = `
uniform sampler2D textureA;
uniform vec2 mouse;
uniform vec2 resolution;
uniform float time;
uniform int frame;
uniform float mouseSpeed; // Mouse speed uniform
varying vec2 vUv;

const float delta = 1.4;

void main() {
  vec2 uv = vUv;
  if (frame == 0) {
    gl_FragColor = vec4(0.0);
    return;
  }

  vec4 data = texture2D(textureA, uv);
  float pressure = data.x;
  float pVel = data.y;

  vec2 texelSize = 1.0 / resolution;
  float p_right = texture2D(textureA, uv + vec2(texelSize.x, 0.0)).x;
  float p_left = texture2D(textureA, uv + vec2(-texelSize.x, 0.0)).x;
  float p_up = texture2D(textureA, uv + vec2(0.0, texelSize.y)).x;
  float p_down = texture2D(textureA, uv + vec2(0.0, -texelSize.y)).x;

  if (uv.x <= texelSize.x) p_left = p_right;
  if (uv.x >= 1.0 - texelSize.x) p_right = p_left;
  if (uv.y <= texelSize.y) p_down = p_up;
  if (uv.y >= 1.0 - texelSize.y) p_up = p_down;

  // Enhanced wave equation matching ShaderToy
  pVel += delta * (-2.0 * pressure + p_right + p_left) / 4.0;
  pVel += delta * (-2.0 * pressure + p_up + p_down) / 4.0;

  pressure += delta * pVel;

  pVel -= 0.005 * delta * pressure;

  pVel *= 1.0 - 0.002 * delta;
  pressure *= 0.999;

  vec2 mouseUV = mouse / resolution;
  if(mouse.x > 0.0) {
    float dist = distance(uv, mouseUV);
    
    // Tie wave radius and intensity to mouse speed
    // Speed ranges from 0 to ~1, map to radius 0.005 to 0.015
    float baseRadius = 0.005;
    float maxRadius = 0.015;
    float waveRadius = baseRadius + (maxRadius - baseRadius) * clamp(mouseSpeed, 0.0, 1.0);
    
    // Intensity also tied to speed
    float baseIntensity = 1.0;
    float maxIntensity = 3.0;
    float waveIntensity = baseIntensity + (maxIntensity - baseIntensity) * clamp(mouseSpeed, 0.0, 1.0);
    
    if(dist <= waveRadius) {
      pressure += waveIntensity * (1.0 - dist / waveRadius);
    }
  }

  gl_FragColor = vec4(pressure, pVel, (p_right - p_left) / 2.0, (p_up - p_down) / 2.0);
}
`;

export const renderVertexShader = `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const renderFragmentShader = `
uniform sampler2D textureA;
uniform sampler2D textureB;
varying vec2 vUv;

void main() {
  vec4 data = texture2D(textureA, vUv);

  vec2 distortion = 0.3 * data.zw;
  vec4 bgColor = texture2D(textureB, vUv + distortion);

  // Get pressure value for gradient effect
  float pressure = abs(data.x);
  
  // Create gradient based on pressure intensity
  float intensity = pressure * 2.0;
  
  // Sample the background color at this position (without distortion for base color)
  vec3 baseBgColor = texture2D(textureB, vUv).rgb;
  
  // Create brighter, more vibrant version of the background color
  // Increase saturation and brightness
  float brightness = 1.5; // Make it brighter
  float saturation = 1.3; // Increase saturation
  
  // Convert to HSV-like manipulation for better color enhancement
  float maxChannel = max(max(baseBgColor.r, baseBgColor.g), baseBgColor.b);
  float minChannel = min(min(baseBgColor.r, baseBgColor.g), baseBgColor.b);
  float delta = maxChannel - minChannel;
  
  vec3 brightColor;
  if (delta < 0.001) {
    // Grayscale - just brighten
    brightColor = baseBgColor * brightness;
  } else {
    // Enhance saturation and brightness
    vec3 enhanced = baseBgColor * brightness;
    float avg = (enhanced.r + enhanced.g + enhanced.b) / 3.0;
    brightColor = mix(vec3(avg), enhanced, saturation);
  }
  
  // Clamp to prevent oversaturation
  brightColor = clamp(brightColor, 0.0, 1.0);
  
  // Create gradient that transitions from background to bright color based on intensity
  float alpha = smoothstep(0.0, 1.0, intensity) * 0.7;
  vec3 finalColor = mix(bgColor.rgb, brightColor, intensity);
  
  gl_FragColor = vec4(finalColor, alpha);
}
`;
