import React from "react";
import { Canvas } from "@react-three/fiber";
// import FluidOverlay from "./FluidOverlay"; // Commented out
import WaveOverlay from "./WaveOverlay"; // New overlay
import "./index.css";

function Sphere({ position = [0, 0, 0] }) {
  return (
    <mesh position={position}>
      <sphereGeometry args={[1, 64, 64]} />
      <meshStandardMaterial color="#2F6CFF" roughness={0.3} metalness={0.2} />
    </mesh>
  );
}

function Cube({ position = [2, 1, 0] }) {
  return (
    <mesh position={position}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color="#FF6C6C" roughness={0.6} metalness={0.05} />
    </mesh>
  );
}

export default function App() {
  return (
    <div className="app-root">
      <Canvas className="r3f-canvas" style={{background:"teal"}} camera={{ position: [0, 0, 6] }}>
        <ambientLight intensity={0.35} />
        <directionalLight intensity={1.0} position={[5, 5, 5]} />
        <Sphere />
        <Cube />
        {/* Fluid overlay commented out */}
        {/* <FluidOverlay /> */}
      </Canvas>

      {/* New wave overlay */}
      <WaveOverlay />

      <div className="ui-layer">
        {/* optional UI on top */}
        <div>Move mouse — wave effect will follow</div>
      </div>
    </div>
  );
}
