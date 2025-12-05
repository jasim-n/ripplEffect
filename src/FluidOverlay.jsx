// src/FluidOverlay.jsx
import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";

/*
  Lusion-style fluid overlay with enhanced features
  - WebGL2
  - Ping-pong dye & velocity
  - Improved splat shaders with smooth polynomial falloff (inspired by Pavel's WebGL Fluid Simulation)
  - Advect, curl, vorticity confinement
  - Fade/dissipation
  - Mouse smoothing for organic laggy movement
  - Pointer down/up handling and touch support
  - Transparent background with blend modes
  - Single-file
  
  References:
  - https://paveldogreat.github.io/WebGL-Fluid-Simulation/
  - https://github.com/amsXYZ/three-fluid-sim
*/

export default function FluidOverlay() {
  const simRef = useRef(null);

  useEffect(() => {
    // create and size canvas
    const canvas = document.createElement("canvas");
    function resize() {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    }
    resize();
    window.addEventListener("resize", resize);
    canvas.style.position = "absolute";
    canvas.style.top = 0;
    canvas.style.left = 0;
    canvas.style.zIndex = 1; // Put it above the 3D scene but below UI
    canvas.style.pointerEvents = "none";
    canvas.style.mixBlendMode = "screen"; // Lusion-style blending
    document.body.appendChild(canvas);

    const gl = canvas.getContext("webgl2", { alpha: true });
    if (!gl) {
      console.error("WebGL2 not supported");
      return;
    }

    // helpers
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.error("Shader compile error:", gl.getShaderInfoLog(s));
        gl.deleteShader(s);
        return null;
      }
      return s;
    };
    const link = (vsSrc, fsSrc) => {
      const vs = compile(gl.VERTEX_SHADER, vsSrc);
      const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
      if (!vs || !fs) return null;
      const p = gl.createProgram();
      gl.attachShader(p, vs);
      gl.attachShader(p, fs);
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        console.error("Program link error:", gl.getProgramInfoLog(p));
        gl.deleteProgram(p);
        return null;
      }
      return p;
    };

    // quad
    const quadVerts = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
    const quadVBO = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadVBO);
    gl.bufferData(gl.ARRAY_BUFFER, quadVerts, gl.STATIC_DRAW);

    // common vertex shader (WebGL2)
    const vs = `#version 300 es
      in vec2 a_position;
      out vec2 vUv;
      void main() {
        vUv = a_position * 0.5 + 0.5;
        gl_Position = vec4(a_position, 0.0, 1.0);
      }
    `;

    // display shader with better alpha handling for lusion-style effect
    const fsDisplay = `#version 300 es
      precision highp float;
      in vec2 vUv;
      uniform sampler2D uTex;
      out vec4 FragColor;
      void main() {
        vec4 tex = texture(uTex, vUv);
        // Boost alpha and adjust for better visibility
        float alpha = pow(tex.a, 0.7); // Adjust power for more/less opacity
        FragColor = vec4(tex.rgb * alpha, alpha);
      }
    `;

    // splat dye: reads previous dye, adds color blob
    // Improved falloff inspired by Pavel's WebGL Fluid Simulation
    const fsSplatDye = `#version 300 es
      precision highp float;
      in vec2 vUv;
      uniform sampler2D uSource;
      uniform vec2 uPoint; // normalized [0,1]
      uniform float uRadius;
      uniform vec3 uColor;
      out vec4 FragColor;
      void main() {
        vec4 src = texture(uSource, vUv);
        vec2 coord = vUv - uPoint;
        float d = length(coord);
        // Smoother polynomial falloff (inspired by Pavel's implementation)
        float r = d / uRadius;
        float a = 1.0 - smoothstep(0.0, 1.0, r);
        a = pow(a, 1.5); // Additional smoothing
        vec3 added = uColor * a;
        // additive color, alpha proportional to a (keeps compositing sane)
        FragColor = vec4(src.rgb + added, clamp(src.a + a, 0.0, 1.0));
      }
    `;

    // splat velocity: reads previous vel, adds force vector
    // Improved falloff for smoother velocity injection
    const fsSplatVel = `#version 300 es
      precision highp float;
      in vec2 vUv;
      uniform sampler2D uSource;
      uniform vec2 uPoint;
      uniform float uRadius;
      uniform vec2 uForce; // in normalized velocity units
      out vec4 FragColor;
      void main() {
        vec4 src = texture(uSource, vUv);
        vec2 coord = vUv - uPoint;
        float d = length(coord);
        // Smoother polynomial falloff matching dye splat
        float r = d / uRadius;
        float a = 1.0 - smoothstep(0.0, 1.0, r);
        a = pow(a, 1.5);
        vec2 vel = src.xy; // encoded directly (we keep centered near 0.0)
        vel += uForce * a;
        FragColor = vec4(vel, 0.0, 1.0);
      }
    `;

    // advect: sample velocity, backtrace and sample source; source & velocity stored raw (not encoded)
    const fsAdvect = `#version 300 es
      precision highp float;
      in vec2 vUv;
      uniform sampler2D uSource;
      uniform sampler2D uVelocity;
      uniform float uDt;
      uniform float uDissipation;
      out vec4 FragColor;
      void main() {
        vec2 vel = texture(uVelocity, vUv).xy;
        vec2 coord = vUv - uDt * vel;
        // clamp coords to [0,1] to avoid wrapping
        coord = clamp(coord, vec2(0.0), vec2(1.0));
        vec4 src = texture(uSource, coord);
        FragColor = vec4(src.rgb * uDissipation, src.a * uDissipation);
      }
    `;

    // curl: compute scalar curl (z component of curl in 2D)
    const fsCurl = `#version 300 es
      precision highp float;
      in vec2 vUv;
      uniform sampler2D uVelocity;
      uniform vec2 texel;
      out vec4 FragColor;
      void main() {
        float L = texture(uVelocity, vUv - vec2(texel.x,0.0)).y;
        float R = texture(uVelocity, vUv + vec2(texel.x,0.0)).y;
        float B = texture(uVelocity, vUv - vec2(0.0,texel.y)).x;
        float T = texture(uVelocity, vUv + vec2(0.0,texel.y)).x;
        float curl = (R - L) - (T - B);
        FragColor = vec4(curl, 0.0, 0.0, 1.0);
      }
    `;

    // vorticity confinement: apply force perpendicular to curl gradient
    const fsVorticity = `#version 300 es
      precision highp float;
      in vec2 vUv;
      uniform sampler2D uVelocity;
      uniform sampler2D uCurl;
      uniform vec2 texel;
      uniform float uStrength;
      out vec4 FragColor;
      void main() {
        float L = texture(uCurl, vUv - vec2(texel.x,0.0)).x;
        float R = texture(uCurl, vUv + vec2(texel.x,0.0)).x;
        float B = texture(uCurl, vUv - vec2(0.0,texel.y)).x;
        float T = texture(uCurl, vUv + vec2(0.0,texel.y)).x;
        vec2 grad = vec2(abs(R) - abs(L), abs(T) - abs(B));
        float len = length(grad) + 1e-6;
        vec2 N = grad / len;
        float curl = texture(uCurl, vUv).x;
        // perpendicular force
        vec2 f = vec2(N.y, -N.x) * (curl * uStrength);
        vec2 vel = texture(uVelocity, vUv).xy;
        vel += f;
        FragColor = vec4(vel, 0.0, 1.0);
      }
    `;

    // fade multiply shader (disabled - fade removed to keep effects persistent)
    // const fsFade = `#version 300 es
    //   precision highp float;
    //   in vec2 vUv;
    //   uniform sampler2D uSource;
    //   uniform float uFade;
    //   out vec4 FragColor;
    //   void main() {
    //     vec4 s = texture(uSource, vUv);
    //     FragColor = s * uFade;
    //   }
    // `;

    // link programs
    const progDisplay = link(vs, fsDisplay);
    const progSplatDye = link(vs, fsSplatDye);
    const progSplatVel = link(vs, fsSplatVel);
    const progAdvect = link(vs, fsAdvect);
    const progCurl = link(vs, fsCurl);
    const progVorticity = link(vs, fsVorticity);
    // progFade removed - fade pass disabled to keep effects persistent

    if (!progDisplay || !progSplatDye || !progSplatVel || !progAdvect || !progCurl || !progVorticity) {
      console.error("Failed to compile one or more programs.");
      return;
    }

    // create texture + fbo helper
    const createTex = (w, h) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      return t;
    };
    const createFBO = (tex) => {
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (status !== gl.FRAMEBUFFER_COMPLETE) {
        console.error("FBO incomplete", status);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return f;
    };

    const W = canvas.width;
    const H = canvas.height;

    // dye ping-pong
    const dyeTexA = createTex(W, H);
    const dyeTexB = createTex(W, H);
    const fboDyeA = createFBO(dyeTexA);
    const fboDyeB = createFBO(dyeTexB);

    // vel ping-pong
    const velTexA = createTex(W, H);
    const velTexB = createTex(W, H);
    const fboVelA = createFBO(velTexA);
    const fboVelB = createFBO(velTexB);

    // curl temp
    const curlTex = createTex(W, H);
    const fboCurl = createFBO(curlTex);

    // initialize dye to transparent, vel to 0
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboDyeA);
    gl.clearColor(0,0,0,0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboDyeB);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fboVelA);
    gl.clearColor(0.0,0.0,0.0,1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboVelB);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    // state & params (adjusted for lusion-style subtle blob)
    // Tuned based on Pavel's and amsXYZ implementations
    const params = {
      splatRadius: 0.08,      // Slightly larger blob
      splatForce: 80.0,       // Reduced force for smoother movement
      curlStrength: 15.0,     // Reduced for less turbulence
      dissipation: 0.999,     // Minimal fade - effects persist longer
      fade: 1.0,              // No fade - removed fade out
      pressure: 0.8,          // Pressure multiplier (for future use)
      velocityDissipation: 0.995, // Velocity dissipation
      minMovementThreshold: 0.0001, // Minimum movement to trigger splat
    };

    // mouse state (track velocity with smoothing for lusion-style lag)
    // Enhanced with pointer down/up handling inspired by Pavel's implementation
    const mouse = { 
      x: null, y: null, 
      lastX: null, lastY: null, 
      dx: 0, dy: 0,
      targetX: null, targetY: null, // Target position
      smoothX: null, smoothY: null,   // Smoothed position
      isDown: false,                   // Pointer state
      isMoving: false                  // Track if mouse is actually moving
    };

    const updatePointer = (x, y) => {
      const rect = canvas.getBoundingClientRect();
      const mx = x - rect.left;
      const my = y - rect.top;
      
      // Set target position
      mouse.targetX = mx / W;
      mouse.targetY = 1 - my / H; // normalized, flipped
      
      if (mouse.lastX !== null && mouse.lastY !== null) {
        const newDx = (mx - mouse.lastX) / W;
        const newDy = - (my - mouse.lastY) / H; // flip Y
        
        // Check if mouse is actually moving (above threshold)
        const movement = Math.sqrt(newDx * newDx + newDy * newDy);
        mouse.isMoving = movement > params.minMovementThreshold;
        
        if (mouse.isMoving) {
          mouse.dx = newDx;
          mouse.dy = newDy;
        }
      }
      mouse.lastX = mx;
      mouse.lastY = my;
    };

    const pointerMove = (e) => {
      // Only update on actual mouse movement, not hover
      updatePointer(e.clientX, e.clientY);
    };

    const pointerDown = (e) => {
      mouse.isDown = true;
      updatePointer(e.clientX, e.clientY);
    };

    const pointerUp = () => {
      mouse.isDown = false;
    };

    // Add event listeners for better interaction (inspired by Pavel's implementation)
    window.addEventListener("pointermove", pointerMove);
    window.addEventListener("pointerdown", pointerDown);
    window.addEventListener("pointerup", pointerUp);
    // Touch support
    window.addEventListener("touchmove", (e) => {
      if (e.touches.length > 0) {
        e.preventDefault();
        updatePointer(e.touches[0].clientX, e.touches[0].clientY);
      }
    });
    window.addEventListener("touchstart", (e) => {
      if (e.touches.length > 0) {
        e.preventDefault();
        mouse.isDown = true;
        updatePointer(e.touches[0].clientX, e.touches[0].clientY);
      }
    });
    window.addEventListener("touchend", () => {
      mouse.isDown = false;
    });

    // utility to bind quad and position attribute for program
    const bindQuad = (prog) => {
      gl.useProgram(prog);
      const pos = gl.getAttribLocation(prog, "a_position");
      gl.bindBuffer(gl.ARRAY_BUFFER, quadVBO);
      gl.enableVertexAttribArray(pos);
      gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
    };

    // store everything
    simRef.current = {
      gl, canvas, quadVBO, W, H,
      progDisplay, progSplatDye, progSplatVel, progAdvect, progCurl, progVorticity,
      dyeTexA, dyeTexB, fboDyeA, fboDyeB,
      velTexA, velTexB, fboVelA, fboVelB,
      curlTex, fboCurl,
      params, mouse, bindQuad,
    };

    // cleanup on unmount
    return () => {
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", pointerMove);
      window.removeEventListener("pointerdown", pointerDown);
      window.removeEventListener("pointerup", pointerUp);
      document.body.removeChild(canvas);
      // not deleting GL resources here to keep code concise
    };
  }, []);

  useFrame((state, delta) => {
    const s = simRef.current;
    if (!s) return;
    const {
      gl, W, H, bindQuad,
      progDisplay, progSplatDye, progSplatVel, progAdvect, progCurl, progVorticity,
      dyeTexA, dyeTexB, fboDyeA, fboDyeB,
      velTexA, velTexB, fboVelA, fboVelB,
      curlTex, fboCurl,
      params, mouse,
    } = s;

    // ensure viewport
    gl.viewport(0, 0, W, H);

    // Smooth mouse interpolation for lusion-style laggy movement
    if (mouse.targetX !== null && mouse.targetY !== null) {
      const smoothFactor = 0.15; // Adjust for more/less lag (0.1 = more lag, 0.2 = less lag)
      if (mouse.smoothX === null) {
        mouse.smoothX = mouse.targetX;
        mouse.smoothY = mouse.targetY;
      } else {
        mouse.smoothX += (mouse.targetX - mouse.smoothX) * smoothFactor;
        mouse.smoothY += (mouse.targetY - mouse.smoothY) * smoothFactor;
      }
      mouse.x = mouse.smoothX;
      mouse.y = mouse.smoothY;
    }

    // 1) splat dye/velocity via shader (only when mouse is actually moving)
    if (mouse.x !== null && mouse.y !== null && mouse.isMoving) {
      // 1a) dye splat: write to dyeB using dyeA as base
      bindQuad(progSplatDye);
      // uniforms
      gl.uniform2f(gl.getUniformLocation(progSplatDye, "uPoint"), mouse.x, mouse.y);
      gl.uniform1f(gl.getUniformLocation(progSplatDye, "uRadius"), params.splatRadius);
      // color: more subtle, muted colors like lusion.co
      const speed = Math.min(Math.sqrt(mouse.dx * mouse.dx + mouse.dy * mouse.dy) * 150.0, 1.0);
      // Lusion uses more muted blues/cyans
      const colR = 0.3 + 0.2 * speed;
      const colG = 0.5 + 0.3 * speed;
      const colB = 0.8 + 0.2 * speed;
      gl.uniform3f(gl.getUniformLocation(progSplatDye, "uColor"), colR, colG, colB);
      // source texture
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, dyeTexA);
      gl.uniform1i(gl.getUniformLocation(progSplatDye, "uSource"), 0);
      // render to dyeB
      gl.bindFramebuffer(gl.FRAMEBUFFER, fboDyeB);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      // swap dye (dyeB becomes dyeA)
      s.dyeTexA = dyeTexB; s.dyeTexB = dyeTexA;
      s.fboDyeA = fboDyeB; s.fboDyeB = fboDyeA;

      // 1b) splat velocity: write to velB using velA as base
      bindQuad(progSplatVel);
      gl.uniform2f(gl.getUniformLocation(progSplatVel, "uPoint"), mouse.x, mouse.y);
      gl.uniform1f(gl.getUniformLocation(progSplatVel, "uRadius"), params.splatRadius);
      // force scaled by params.splatForce
      gl.uniform2f(gl.getUniformLocation(progSplatVel, "uForce"), mouse.dx * params.splatForce, mouse.dy * params.splatForce);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, velTexA);
      gl.uniform1i(gl.getUniformLocation(progSplatVel, "uSource"), 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fboVelB);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      // swap vel
      s.velTexA = velTexB; s.velTexB = velTexA;
      s.fboVelA = fboVelB; s.fboVelB = fboVelA;
    }

    // 2) compute curl into curlTex
    bindQuad(progCurl);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, s.velTexA);
    gl.uniform1i(gl.getUniformLocation(progCurl, "uVelocity"), 0);
    gl.uniform2f(gl.getUniformLocation(progCurl, "texel"), 1.0 / W, 1.0 / H);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboCurl);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 3) vorticity confinement: velA -> velB
    bindQuad(progVorticity);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, s.velTexA);
    gl.uniform1i(gl.getUniformLocation(progVorticity, "uVelocity"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, curlTex);
    gl.uniform1i(gl.getUniformLocation(progVorticity, "uCurl"), 1);
    gl.uniform2f(gl.getUniformLocation(progVorticity, "texel"), 1.0 / W, 1.0 / H);
    gl.uniform1f(gl.getUniformLocation(progVorticity, "uStrength"), params.curlStrength * delta);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboVelB);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // swap vel
    s.velTexA = velTexB; s.velTexB = velTexA;
    s.fboVelA = fboVelB; s.fboVelB = fboVelA;

    // 4) advect velocity (self-advection): velA -> velB
    bindQuad(progAdvect);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, s.velTexA);
    gl.uniform1i(gl.getUniformLocation(progAdvect, "uSource"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, s.velTexA);
    gl.uniform1i(gl.getUniformLocation(progAdvect, "uVelocity"), 1);
    gl.uniform1f(gl.getUniformLocation(progAdvect, "uDt"), delta);
    gl.uniform1f(gl.getUniformLocation(progAdvect, "uDissipation"), 0.995);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboVelB);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // swap vel
    s.velTexA = velTexB; s.velTexB = velTexA;
    s.fboVelA = fboVelB; s.fboVelB = fboVelA;

    // 5) advect dye: dyeA advected by velA -> dyeB
    bindQuad(progAdvect);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, s.dyeTexA);
    gl.uniform1i(gl.getUniformLocation(progAdvect, "uSource"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, s.velTexA);
    gl.uniform1i(gl.getUniformLocation(progAdvect, "uVelocity"), 1);
    gl.uniform1f(gl.getUniformLocation(progAdvect, "uDt"), delta);
    gl.uniform1f(gl.getUniformLocation(progAdvect, "uDissipation"), params.dissipation);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboDyeB);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // swap dye
    s.dyeTexA = dyeTexB; s.dyeTexB = dyeTexA;
    s.fboDyeA = fboDyeB; s.fboDyeB = fboDyeA;

    // 6) fade dye removed - effects persist without fading out
    // (Fade pass removed to keep effects visible longer)

    // 7) render to screen (dyeA)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    bindQuad(progDisplay);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, s.dyeTexA);
    gl.uniform1i(gl.getUniformLocation(progDisplay, "uTex"), 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Reset movement flag if mouse stops moving
    if (mouse.isMoving) {
      const movement = Math.sqrt(mouse.dx * mouse.dx + mouse.dy * mouse.dy);
      if (movement < params.minMovementThreshold) {
        mouse.isMoving = false;
      }
    }
    
    // decay mouse delta (slower decay for smoother trails)
    mouse.dx *= 0.9;
    mouse.dy *= 0.9;
  });

  return null;
}
