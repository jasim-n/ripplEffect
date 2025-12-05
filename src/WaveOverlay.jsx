import { useEffect, useRef } from "react";
import * as THREE from "three";
import {
  simulationVertexShader,
  simulationFragmentShader,
  renderVertexShader,
  renderFragmentShader,
} from "./shader.js";

export default function WaveOverlay() {
  const containerRef = useRef(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    const simScene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    
    // Style the canvas for overlay
    renderer.domElement.style.position = "absolute";
    renderer.domElement.style.top = "0";
    renderer.domElement.style.left = "0";
    renderer.domElement.style.zIndex = "1";
    renderer.domElement.style.pointerEvents = "none";
    renderer.domElement.style.mixBlendMode = "screen";
    
    container.appendChild(renderer.domElement);

    const mouse = new THREE.Vector2();
    let frame = 0;
    let mouseSpeed = 0.0; // Track mouse speed
    let lastMouseX = 0;
    let lastMouseY = 0;
    let lastTime = performance.now();

    const width = window.innerWidth * window.devicePixelRatio;
    const height = window.innerHeight * window.devicePixelRatio;
    const options = {
      format: THREE.RGBAFormat,
      type: THREE.FloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      stencilBuffer: false,
      depthBuffer: false,
    };

    let rtA = new THREE.WebGLRenderTarget(width, height, options);
    let rtB = new THREE.WebGLRenderTarget(width, height, options);

    const simMaterial = new THREE.ShaderMaterial({
      uniforms: {
        textureA: { value: null },
        mouse: { value: mouse },
        resolution: { value: new THREE.Vector2(width, height) },
        time: { value: 0 },
        frame: { value: 0 },
        mouseSpeed: { value: 0.0 }, // Add mouse speed uniform
      },
      vertexShader: simulationVertexShader,
      fragmentShader: simulationFragmentShader,
    });

    const renderMaterial = new THREE.ShaderMaterial({
      uniforms: {
        textureA: { value: null },
        textureB: { value: null },
      },
      vertexShader: renderVertexShader,
      fragmentShader: renderFragmentShader,
      transparent: true,
    });

    const plane = new THREE.PlaneGeometry(2, 2);
    const simQuad = new THREE.Mesh(plane, simMaterial);
    const renderQuad = new THREE.Mesh(plane, renderMaterial);

    simScene.add(simQuad);
    scene.add(renderQuad);

    // Create a simple gradient or solid color background for the overlay
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { alpha: true });

    // Transparent background for overlay effect
    ctx.clearRect(0, 0, width, height);
    
    // Optional: Add a subtle gradient or color
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, "rgba(180, 69, 5, 0.1)");
    gradient.addColorStop(1, "rgba(72, 13, 128, 0.1)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);

    const textTexture = new THREE.CanvasTexture(canvas);
    textTexture.minFilter = THREE.LinearFilter;
    textTexture.magFilter = THREE.LinearFilter;
    textTexture.format = THREE.RGBAFormat;

    const handleResize = () => {
      const newWidth = window.innerWidth * window.devicePixelRatio;
      const newHeight = window.innerHeight * window.devicePixelRatio;

      renderer.setSize(window.innerWidth, window.innerHeight);
      rtA.setSize(newWidth, newHeight);
      rtB.setSize(newWidth, newHeight);
      simMaterial.uniforms.resolution.value.set(newWidth, newHeight);

      canvas.width = newWidth;
      canvas.height = newHeight;
      ctx.clearRect(0, 0, newWidth, newHeight);
      // Re-apply gradient
      const gradient = ctx.createLinearGradient(0, 0, newWidth, newHeight);
      gradient.addColorStop(0, "rgba(180, 69, 5, 0.1)");
      gradient.addColorStop(1, "rgba(72, 13, 128, 0.1)");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, newWidth, newHeight);

      textTexture.needsUpdate = true;
    };

    window.addEventListener("resize", handleResize);

    const handleMouseMove = (e) => {
      const currentTime = performance.now();
      const deltaTime = (currentTime - lastTime) / 1000.0; // Convert to seconds
      
      const newX = e.clientX * window.devicePixelRatio;
      const newY = (window.innerHeight - e.clientY) * window.devicePixelRatio;
      
      if (deltaTime > 0 && lastMouseX !== 0 && lastMouseY !== 0) {
        // Calculate mouse speed (pixels per second)
        const dx = newX - lastMouseX;
        const dy = newY - lastMouseY;
        const distance = Math.sqrt(dx * dx + dy * dy);
        const speed = distance / deltaTime;
        
        // Normalize speed (adjust these values based on your needs)
        // Max speed of ~1000 pixels/second maps to 1.0
        mouseSpeed = Math.min(speed / 1000.0, 1.0);
      }
      
      mouse.x = newX;
      mouse.y = newY;
      lastMouseX = newX;
      lastMouseY = newY;
      lastTime = currentTime;
    };

    const handleMouseLeave = () => {
      mouse.set(0, 0);
      mouseSpeed = 0.0;
      lastMouseX = 0;
      lastMouseY = 0;
    };

    // Use window events for overlay
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseleave", handleMouseLeave);

    let animationFrameId;
    const animate = () => {
      simMaterial.uniforms.frame.value = frame++;
      simMaterial.uniforms.time.value = performance.now() / 1000;
      simMaterial.uniforms.mouseSpeed.value = mouseSpeed; // Update mouse speed uniform
      
      // Decay mouse speed even when not moving
      mouseSpeed *= 0.98;

      simMaterial.uniforms.textureA.value = rtA.texture;
      renderer.setRenderTarget(rtB);
      renderer.render(simScene, camera);

      renderMaterial.uniforms.textureA.value = rtB.texture;
      renderMaterial.uniforms.textureB.value = textTexture;
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);

      const temp = rtA;
      rtA = rtB;
      rtB = temp;

      animationFrameId = requestAnimationFrame(animate);
    };

    animate();

    // Cleanup
    return () => {
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseleave", handleMouseLeave);
      
      cancelAnimationFrame(animationFrameId);
      
      // Clean up Three.js resources
      renderer.dispose();
      rtA.dispose();
      rtB.dispose();
      simMaterial.dispose();
      renderMaterial.dispose();
      plane.dispose();
      textTexture.dispose();
      
      if (container && renderer.domElement.parentNode) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div ref={containerRef} style={{ position: "absolute", inset: 0, pointerEvents: "none" }} />;
}

