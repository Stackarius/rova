"use client";

import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";

class LandingSceneErrorBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function FallbackBus() {
  return (
    <group>
      <mesh position={[0, 0.15, 0]} castShadow>
        <boxGeometry args={[3.6, 1.15, 1.45]} />
        <meshStandardMaterial color="#eeeeea" roughness={0.45} />
      </mesh>
      <mesh position={[-0.25, 0.82, 0]} castShadow>
        <boxGeometry args={[2.25, 0.78, 1.32]} />
        <meshStandardMaterial color="#222222" roughness={0.35} />
      </mesh>
      {[-1.15, 1.15].map((x) =>
        [-0.72, 0.72].map((z) => (
          <mesh key={`${x}-${z}`} position={[x, -0.48, z]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.34, 0.34, 0.18, 18]} />
            <meshStandardMaterial color="#080808" />
          </mesh>
        ))
      )}
    </group>
  );
}

function GLTBBus() {
  const gltf = useGLTF("/models/electric-bus.glb");
  const scene = useMemo(() => gltf.scene.clone(true), [gltf.scene]);
  useEffect(() => {
    scene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
  }, [scene]);
  return <primitive object={scene} scale={1.45} />;
}

function SceneFallback() {
  return (
    <div className="flex h-full items-center justify-center px-8">
      <div className="relative h-28 w-full max-w-[390px] rounded-[28px] bg-[#e7e7e2] shadow-[0_24px_30px_rgba(0,0,0,0.24)]">
        <div className="absolute left-[18%] right-[12%] top-4 h-12 rounded-xl bg-[#242222]" />
        <div className="absolute bottom-3 left-[18%] h-7 w-7 rounded-full border-[7px] border-[#111111] bg-[#555555]" />
        <div className="absolute bottom-3 right-[18%] h-7 w-7 rounded-full border-[7px] border-[#111111] bg-[#555555]" />
      </div>
    </div>
  );
}

function RollingBus() {
  const group = useRef<THREE.Group>(null);
  const reducedMotion = useRef(false);

  useEffect(() => {
    reducedMotion.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  useFrame((state, delta) => {
    if (!group.current) return;
    const pageHeight = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const progress = Math.min(1, Math.max(0, window.scrollY / pageHeight));
    const targetY = reducedMotion.current ? -0.15 : -0.15 + progress * Math.PI * 1.25;
    const targetZ = reducedMotion.current ? 0 : Math.sin(progress * Math.PI) * 0.12;
    const targetX = reducedMotion.current ? -0.08 : -0.08 + Math.sin(progress * Math.PI) * 0.08;

    group.current.rotation.y = THREE.MathUtils.lerp(
      group.current.rotation.y,
      targetY,
      1 - Math.exp(-delta * 3)
    );
    group.current.rotation.z = THREE.MathUtils.lerp(
      group.current.rotation.z,
      targetZ,
      1 - Math.exp(-delta * 3)
    );
    group.current.rotation.x = THREE.MathUtils.lerp(
      group.current.rotation.x,
      targetX,
      1 - Math.exp(-delta * 3)
    );
    group.current.position.y =
      reducedMotion.current ? 0 : Math.sin(state.clock.elapsedTime * 0.8) * 0.035;
  });

  return (
    <group ref={group} rotation={[0, -0.15, 0]}>
      <Suspense fallback={<FallbackBus />}>
        <LandingSceneErrorBoundary fallback={<FallbackBus />}>
          <GLTBBus />
        </LandingSceneErrorBoundary>
      </Suspense>
    </group>
  );
}

export function LandingBusScene() {
  const [webgl, setWebgl] = useState(true);

  useEffect(() => {
    try {
      const canvas = document.createElement("canvas");
      setWebgl(
        Boolean(
          window.WebGLRenderingContext &&
            (canvas.getContext("webgl") || canvas.getContext("experimental-webgl"))
        )
      );
    } catch {
      setWebgl(false);
    }
  }, []);

  if (!webgl) {
    return (
      <div className="h-[300px] w-full sm:h-[360px]">
        <SceneFallback />
      </div>
    );
  }

  return (
    <div className="h-[300px] w-full sm:h-[360px]">
      <LandingSceneErrorBoundary fallback={<SceneFallback />}>
        <Canvas
          camera={{ position: [5.8, 3.2, 7.2], fov: 38 }}
          dpr={[1, 1.5]}
          gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
        >
          <ambientLight intensity={2} />
          <directionalLight position={[5, 8, 6]} intensity={2.5} />
          <RollingBus />
        </Canvas>
      </LandingSceneErrorBoundary>
    </div>
  );
}

function TravelBus({ progress }: { progress: number }) {
  const group = useRef<THREE.Group>(null);
  useFrame((state, delta) => {
    if (!group.current) return;
    const targetY = -0.55 + progress * Math.PI * 0.9;
    const targetZ = Math.sin(progress * Math.PI) * 0.16;
    group.current.rotation.y = THREE.MathUtils.lerp(
      group.current.rotation.y,
      targetY,
      1 - Math.exp(-delta * 5)
    );
    group.current.rotation.z = THREE.MathUtils.lerp(
      group.current.rotation.z,
      targetZ,
      1 - Math.exp(-delta * 5)
    );
    group.current.position.y =
      Math.sin(state.clock.elapsedTime * 2.2) * 0.025 + Math.sin(progress * Math.PI) * 0.08;
  });
  return (
    <group ref={group} scale={0.82}>
      <Suspense fallback={<FallbackBus />}>
        <LandingSceneErrorBoundary fallback={<FallbackBus />}>
          <GLTBBus />
        </LandingSceneErrorBoundary>
      </Suspense>
    </group>
  );
}

export function ScrollTravelBus() {
  const [travel, setTravel] = useState({
    active: false,
    progress: 0,
    left: 0,
    top: 0,
    width: 180,
    height: 130
  });

  useEffect(() => {
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const hero = document.getElementById("hero");
        const challenge = document.getElementById("challenge");
        const tickets = document.getElementById("tickets");
        if (!hero || !challenge || !tickets) return;
        const travelStart = hero.offsetTop + hero.offsetHeight * 0.18;
        const travelEnd = tickets.offsetTop + tickets.offsetHeight * 0.7;
        if (window.scrollY < travelStart || window.scrollY > travelEnd) {
          setTravel((current) =>
            current.active || current.progress !== 0
              ? { active: false, progress: 0, left: 0, top: 0, width: 180, height: 130 }
              : current
          );
          return;
        }
        const progress = Math.min(
          1,
          Math.max(0, (window.scrollY - travelStart) / Math.max(1, travelEnd - travelStart))
        );
        const challengeProgress = 0.42;
        const routeProgress =
          progress < challengeProgress
            ? progress / challengeProgress
            : (progress - challengeProgress) / (1 - challengeProgress);
        const phase = progress < challengeProgress ? 0 : 1;
        const startLeft = window.innerWidth * (phase === 0 ? 0.68 : 0.72);
        const endLeft = window.innerWidth * (phase === 0 ? 0.72 : 0.22);
        const startTop = window.innerHeight * (phase === 0 ? 0.68 : 0.38);
        const endTop = window.innerHeight * (phase === 0 ? 0.38 : 0.68);
        const arc = Math.sin(routeProgress * Math.PI) * -70;
        const left = startLeft + (endLeft - startLeft) * routeProgress;
        const top = startTop + (endTop - startTop) * routeProgress + arc;
        const width = 220 - progress * 70;
        const height = 160 - progress * 50;
        setTravel({ active: true, progress, left, top, width, height });
      });
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  if (!travel.active) return null;

  return (
    <div
      className="pointer-events-none fixed z-[45]"
      style={{
        left: `${travel.left}px`,
        top: `${travel.top}px`,
        width: `${travel.width}px`,
        height: `${travel.height}px`,
        transform: "translate(-50%, -50%)",
        filter: "drop-shadow(0 18px 14px rgba(0,0,0,0.32))"
      }}
      aria-hidden
    >
      <Canvas
        camera={{ position: [5.8, 3.2, 7.2], fov: 38 }}
        dpr={[1, 1.35]}
        gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      >
        <ambientLight intensity={2} />
        <directionalLight position={[5, 8, 6]} intensity={2.5} />
        <TravelBus progress={travel.progress} />
      </Canvas>
    </div>
  );
}
