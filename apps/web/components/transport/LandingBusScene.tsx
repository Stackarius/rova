"use client";

import { Component, Suspense, useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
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
        <meshStandardMaterial color="#FFFFFF" roughness={0.45} />
      </mesh>
      <mesh position={[-0.25, 0.82, 0]} castShadow>
        <boxGeometry args={[2.25, 0.78, 1.32]} />
        <meshStandardMaterial color="#0F172A" roughness={0.35} />
      </mesh>
      {[-1.15, 1.15].map((x) =>
        [-0.72, 0.72].map((z) => (
          <mesh key={`${x}-${z}`} position={[x, -0.48, z]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.34, 0.34, 0.18, 18]} />
            <meshStandardMaterial color="#1E293B" />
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
        const name = `${mesh.name} ${(mesh.material as THREE.MeshStandardMaterial)?.name ?? ""}`.toLowerCase();
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        materials.forEach((material) => {
          if (!(material instanceof THREE.MeshStandardMaterial)) return;
          const nextMaterial = material.clone();
          const isWindow = name.includes("window") || name.includes("glass") || name.includes("screen");
          const isAccent =
            name.includes("blue") ||
            name.includes("electric") ||
            name.includes("stripe") ||
            name.includes("accent");

          if (isWindow) {
            nextMaterial.color.set("#0F172A");
            nextMaterial.roughness = 0.18;
            nextMaterial.metalness = 0.12;
          } else if (isAccent) {
            nextMaterial.color.set("#2563EB");
            nextMaterial.roughness = 0.32;
          } else {
            const hsl = { h: 0, s: 0, l: 0 };
            nextMaterial.color.getHSL(hsl);
            if (hsl.l > 0.18 && hsl.s < 0.35) {
              nextMaterial.color.set("#F8FAFC");
            }
            nextMaterial.roughness = 0.28;
            nextMaterial.metalness = 0.08;
          }
          mesh.material = Array.isArray(mesh.material)
            ? materials.map((item, index) => (item === material ? nextMaterial : item))
            : nextMaterial;
        });
      }
    });
  }, [scene]);
  return <primitive object={scene} scale={1} />;
}

function SceneFallback() {
  return (
    <div className="flex h-full items-center justify-center px-8">
      <div className="relative h-28 w-full max-w-[390px] rounded-[28px] bg-[#e7e7e2] shadow-[0_24px_30px_rgba(0,0,0,0.24)]">
        <div className="absolute left-[18%] right-[12%] top-4 h-12 rounded-xl bg-[#242222]" />
        <div className="absolute bottom-3 left-[18%] h-7 w-7 rounded-full border-[7px] border-ink bg-slate-500" />
        <div className="absolute bottom-3 right-[18%] h-7 w-7 rounded-full border-[7px] border-ink bg-slate-500" />
      </div>
    </div>
  );
}

function RollingBus({ visibleRef }: { visibleRef: MutableRefObject<boolean> }) {
  const group = useRef<THREE.Group>(null);
  const reducedMotion = useRef(false);

  useEffect(() => {
    reducedMotion.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  useFrame((state, delta) => {
    if (!group.current) return;
    const targetX = visibleRef.current ? 0 : -10;
    const speed = reducedMotion.current ? 1 : 1 - Math.exp(-delta * 3.2);
    group.current.position.x = THREE.MathUtils.lerp(group.current.position.x, targetX, speed);
    if (visibleRef.current && !reducedMotion.current) {
      group.current.position.y = Math.sin(state.clock.elapsedTime * 0.8) * 0.025;
    }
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

function RouteStage() {
  const curve = useMemo(
    () =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-5.2, -0.55, 1.5),
        new THREE.Vector3(-3.2, -0.55, -0.2),
        new THREE.Vector3(-0.6, -0.55, -1.15),
        new THREE.Vector3(2.4, -0.55, -0.45),
        new THREE.Vector3(5.1, -0.55, 1.1)
      ]),
    []
  );
  const geometry = useMemo(() => new THREE.TubeGeometry(curve, 48, 0.55, 20, false), [curve]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <group>
      <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.58, 0]}>
        <circleGeometry args={[6.6, 64]} />
        <meshStandardMaterial color="#2563EB" transparent opacity={0.08} roughness={1} />
      </mesh>
      <mesh geometry={geometry} receiveShadow>
        <meshStandardMaterial color="#2563EB" roughness={0.72} metalness={0.04} />
      </mesh>
      {[
        [-4.7, 0.8],
        [0.2, -1.05],
        [4.4, 0.9]
      ].map(([x, z], index) => (
        <group key={index} position={[x, -0.48, z]}>
          <mesh>
            <cylinderGeometry args={[0.28, 0.28, 0.06, 24]} />
            <meshStandardMaterial color="#60A5FA" emissive="#2563EB" emissiveIntensity={0.25} />
          </mesh>
          <mesh position={[0, 0.04, 0]}>
            <cylinderGeometry args={[0.1, 0.1, 0.08, 24]} />
            <meshStandardMaterial color="#FFFFFF" />
          </mesh>
        </group>
      ))}
    </group>
  );
}

export function LandingBusScene() {
  const [webgl, setWebgl] = useState(true);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const visibleRef = useRef(false);
  const [visible, setVisible] = useState(false);
  const [activated, setActivated] = useState(false);

  useEffect(() => {
    const element = wrapperRef.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        const inView = entry.isIntersecting && entry.intersectionRatio >= 0.12;
        visibleRef.current = inView;
        setVisible(inView);
        if (inView) setActivated(true);
      },
      { threshold: [0.12, 0.35, 0.7], rootMargin: "80px 0px 80px 0px" }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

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
      <div ref={wrapperRef} className="h-[300px] w-full sm:h-[360px]">
        <SceneFallback />
      </div>
    );
  }

  return (
    <div ref={wrapperRef} className="h-full w-full" aria-hidden={!visible}>
      {activated ? (
        <LandingSceneErrorBoundary fallback={<SceneFallback />}>
          {/* The WebGL context stays mounted, but no frame is drawn while the
              scene is offscreen - and the bus model is only fetched once the
              scene has actually been seen. */}
          <Canvas
            camera={{ position: [7.2, 4.3, 9.2], fov: 35 }}
            onCreated={({ camera }) => camera.lookAt(0, 0.4, 0)}
            dpr={[1, 1.5]}
            frameloop={visible ? "always" : "demand"}
            gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
          >
            <ambientLight intensity={1.8} />
            <hemisphereLight intensity={1.1} color="#FFFFFF" groundColor="#2563EB" />
            <directionalLight position={[5, 8, 6]} intensity={3} castShadow />
            <directionalLight position={[-6, 3, -4]} intensity={1.1} color="#60A5FA" />
            <RouteStage />
            <RollingBus visibleRef={visibleRef} />
          </Canvas>
        </LandingSceneErrorBoundary>
      ) : (
        <SceneFallback />
      )}
    </div>
  );
}

