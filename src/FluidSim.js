// FluidSim.js
export default class FluidSim {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext("webgl2");

    if (!this.gl) {
      alert("WebGL2 not supported");
      return;
    }

    this.lastTime = performance.now();
    this.pointerDown = false;

    this.initGL();
  }

  initGL() {
    const gl = this.gl;

    // Create simple shader program
    const vertexShader = this.createShader(
      gl.VERTEX_SHADER,
      `
        precision highp float;
        attribute vec2 aPosition;
        void main() {
          gl_Position = vec4(aPosition, 0.0, 1.0);
        }
      `
    );

    const fragmentShader = this.createShader(
      gl.FRAGMENT_SHADER,
      `
        precision highp float;
        uniform vec3 uColor;
        void main() {
          gl_FragColor = vec4(uColor, 1.0);
        }
      `
    );

    this.program = this.createProgram(vertexShader, fragmentShader);

    this.colorLocation = gl.getUniformLocation(this.program, "uColor");

    // Square
    const positions = new Float32Array([
      -1, -1,
      1, -1,
      -1,  1,
      1,   1,
    ]);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW);

    const positionLocation = gl.getAttribLocation(this.program, "aPosition");

    gl.vertexAttribPointer(
      positionLocation,
      2,
      gl.FLOAT,
      false,
      0,
      0
    );
    gl.enableVertexAttribArray(positionLocation);

    gl.useProgram(this.program);
  }

  createShader(type, source) {
    const gl = this.gl;
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    return shader;
  }

  createProgram(vs, fs) {
    const gl = this.gl;
    const program = gl.createProgram();

    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    return program;
  }

  // ----------- Splat -------------
  splatPointer(x, y, force, radius, color) {
    const gl = this.gl;
    gl.useProgram(this.program);

    gl.uniform3f(this.colorLocation, color[0], color[1], color[2]);
  }

  // ----------- Render Loop ------------
  start() {
    const loop = () => {
      this.render();
      this.frame = requestAnimationFrame(loop);
    };
    loop();
  }

  stop() {
    cancelAnimationFrame(this.frame);
  }

  render() {
    const gl = this.gl;

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);

    gl.clearColor(0.0, 0.0, 0.0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(this.program);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
