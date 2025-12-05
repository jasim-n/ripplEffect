import { useEffect, useRef } from "react";
import FluidSim from "./FluidSim";
import { Canvas } from "@react-three/fiber";

export default function FluidCanvas() {
  const canvasRef = useRef(null);
  const fluidRef = useRef(null);

  // Init fluid
  useEffect(() => {
    const canvas = canvasRef.current;
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const sim = new FluidSim(canvas);
    fluidRef.current = sim;
    sim.start();

    return () => sim.stop();
  }, []);

  // Mouse interaction
  useEffect(() => {
    function onMove(e) {
      if (!fluidRef.current) return;
      fluidRef.current.splatPointer(
        e.clientX,
        window.innerHeight - e.clientY,
        500,
        50,
        [1.0, 1.0, 1.0]
      );
    }

    window.addEventListener("mousemove", onMove);
    return () => window.removeEventListener("mousemove", onMove);
  }, []);

  return (
    <Canvas
      ref={canvasRef}
      style={{
        width: "100vw",
        height: "100vh",
        display: "block",
        background: "black"
      }}
    />
  );
}
