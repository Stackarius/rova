"use client";

import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import type { Deployment, StationDemand, Vehicle } from "@/lib/types";

export type { TransportSceneProps };

interface TransportSceneProps {
  stations: StationDemand[];
  vehicles: Vehicle[];
  deployments: Deployment[];
  selectedStationId?: string;
  onSelectStation?: (station: StationDemand) => void;
  coordinatorMode?: boolean;
  onSelectVehicle?: (vehicle: Vehicle) => void;
}

interface Point3 {
  x: number;
  y: number;
  z: number;
}

const STATION_POINTS: Record<string, Point3> = {
  "Campus Gate": { x: -5.4, y: 0, z: -2.8 },
  "SUB Hub": { x: -0.8, y: 0, z: -4.2 },
  "Academic Area": { x: 4.8, y: 0, z: -1.6 },
  "Angola Hall": { x: -3.2, y: 0, z: 3.7 }
};

function pointForStation(station: StationDemand, index: number): Point3 {
  return (
    STATION_POINTS[station.stationName] ?? {
      x: Math.cos((index / Math.max(1, index + 1)) * Math.PI * 2) * 4.5,
      y: 0,
      z: Math.sin((index / Math.max(1, index + 1)) * Math.PI * 2) * 3.2
    }
  );
}

function supportsWebGL() {
  if (typeof document === "undefined") return true;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext("webgl") || canvas.getContext("experimental-webgl"))
    );
  } catch {
    return false;
  }
}

class SceneErrorBoundary extends Component<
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

function CampusMap({
  stations,
  vehicles,
  deployments,
  selectedStationId,
  onSelectStation,
  onSelectVehicle,
  coordinatorMode
}: TransportSceneProps) {
  const pointMap = useMemo(() => {
    const map = new Map<string, Point3>();
    stations.forEach((station, index) => {
      map.set(station.stationId, pointForStation(station, index));
    });
    return map;
  }, [stations]);

  return (
    <>
      <color attach="background" args={["#F8FAFC"]} />
      <fog attach="fog" args={["#F8FAFC", 10, 18]} />
      <ambientLight intensity={1.7} />
      <directionalLight position={[5, 8, 4]} intensity={2.2} />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.06, 0]} receiveShadow>
        <circleGeometry args={[7.8, 64]} />
        <meshStandardMaterial color="#EFF6FF" roughness={1} />
      </mesh>

      {stations.map((station, index) => {
        const point = pointForStation(station, index);
        const next = stations[(index + 1) % stations.length];
        if (!next) return null;
        const nextPoint = pointForStation(next, (index + 1) % stations.length);
        const distance = Math.hypot(nextPoint.x - point.x, nextPoint.z - point.z);
        const angle = Math.atan2(nextPoint.z - point.z, nextPoint.x - point.x);
        const midpoint = new THREE.Vector3(
          (point.x + nextPoint.x) / 2,
          0.01,
          (point.z + nextPoint.z) / 2
        );
        return (
          <mesh
            key={`route-${station.stationId}`}
            position={midpoint}
            rotation={[0, -angle, 0]}
            onClick={(event) => {
              event.stopPropagation();
              onSelectStation?.(station);
            }}
          >
            <boxGeometry args={[distance, 0.025, 0.11]} />
            <meshStandardMaterial color="#BFDBFE" />
          </mesh>
        );
      })}

      {stations.map((station, index) => (
        <StationMarker
          key={station.stationId}
          station={station}
          point={pointForStation(station, index)}
          selected={selectedStationId === station.stationId}
          onSelect={onSelectStation}
        />
      ))}

      {vehicles.map((vehicle, index) => {
        const deployment = deployments.find(
          (item) => item.vehicleId === vehicle.id && item.status !== "COMPLETED"
        );
        const targetId = deployment?.toStationId;
        const targetStation =
          stations.find((station) => station.stationId === targetId) ??
          stations[index % Math.max(1, stations.length)];
        const currentStation =
          stations.find((station) => station.stationId === vehicle.currentStationId) ??
          stations[index % Math.max(1, stations.length)];
        if (!currentStation) return null;
        return (
          <BusController
            key={vehicle.id}
            vehicle={vehicle}
            deployment={deployment}
            from={pointMap.get(currentStation.stationId) ?? pointForStation(currentStation, index)}
            to={
              targetStation
                ? pointMap.get(targetStation.stationId) ??
                  pointForStation(targetStation, stations.indexOf(targetStation))
                : pointMap.get(currentStation.stationId) ??
                  pointForStation(currentStation, index)
            }
            index={index}
            onSelect={onSelectVehicle}
            coordinatorMode={coordinatorMode}
          />
        );
      })}
    </>
  );
}

function StationMarker({
  station,
  point,
  selected,
  onSelect
}: {
  station: StationDemand;
  point: Point3;
  selected: boolean;
  onSelect?: (station: StationDemand) => void;
}) {
  const demand =
    station.queueSize >= 25 ? "high" : station.queueSize >= 10 ? "moderate" : "low";
  const color = demand === "high" ? "#0F172A" : demand === "moderate" ? "#2563EB" : "#60A5FA";

  return (
    <group
      position={[point.x, 0.12, point.z]}
      onClick={(event) => {
        event.stopPropagation();
        onSelect?.(station);
      }}
    >
      <mesh position={[0, 0.22, 0]} castShadow>
        <cylinderGeometry args={[0.45, 0.58, 0.44, 24]} />
        <meshStandardMaterial color={selected ? "#2563EB" : color} roughness={0.65} />
      </mesh>
      <mesh position={[0, 0.49, 0]}>
        <cylinderGeometry args={[0.52, 0.52, 0.025, 24]} />
        <meshStandardMaterial color="#ffffff" />
      </mesh>
      <QueueVisualization queueSize={station.queueSize} />
    </group>
  );
}

function QueueVisualization({ queueSize }: { queueSize: number }) {
  const count = Math.min(8, Math.max(0, Math.ceil(queueSize / 6)));
  return (
    <group>
      {Array.from({ length: count }).map((_, index) => {
        const row = Math.floor(index / 4);
        const column = index % 4;
        return (
          <mesh
            key={index}
            position={[0.75 + column * 0.22, 0.13 + row * 0.18, -0.25 + row * 0.08]}
            castShadow
          >
            <sphereGeometry args={[0.08, 8, 8]} />
            <meshStandardMaterial color="#2563EB" />
          </mesh>
        );
      })}
    </group>
  );
}

function BusController({
  vehicle,
  deployment,
  from,
  to,
  index,
  onSelect,
  coordinatorMode
}: {
  vehicle: Vehicle;
  deployment?: Deployment;
  from: Point3;
  to: Point3;
  index: number;
  onSelect?: (vehicle: Vehicle) => void;
  coordinatorMode?: boolean;
}) {
  const group = useRef<THREE.Group>(null);
  const progress = useRef((hashString(vehicle.id) % 100) / 100);
  const direction = useRef(new THREE.Vector3());
  const moving =
    Boolean(deployment) ||
    vehicle.status === "IN_TRANSIT" ||
    vehicle.status === "BOARDING" ||
    vehicle.status === "TEMPORARILY_DEPLOYED";

  useFrame((state, delta) => {
    if (!group.current) return;
    const start = new THREE.Vector3(from.x, 0.34, from.z);
    const end = new THREE.Vector3(to.x, 0.34, to.z);
    let target = start;

    if (moving) {
      const speed = 0.035 + (coordinatorMode ? 0.008 : 0);
      progress.current = (progress.current + delta * speed) % 1;
      const eased = easeInOutCubic(progress.current);
      target = start.lerp(end, eased);
      direction.current.copy(end).sub(start).normalize();
    }

    const next = group.current.position;
    next.lerp(target, 1 - Math.exp(-delta * 5));
    if (direction.current.lengthSq() > 0.001) {
      const yaw = Math.atan2(direction.current.x, direction.current.z);
      group.current.rotation.y = lerpAngle(group.current.rotation.y, yaw, 1 - Math.exp(-delta * 7));
    }

    if (vehicle.status === "BOARDING") {
      group.current.position.y = 0.34 + Math.sin(state.clock.elapsedTime * 2) * 0.012;
    }
  });

  return (
    <group
      ref={group}
      position={[from.x, 0.34, from.z]}
      scale={0.72}
      onClick={(event) => {
        event.stopPropagation();
        onSelect?.(vehicle);
      }}
    >
      <Suspense fallback={<FallbackBus />}>
        <GLTBBus />
      </Suspense>
      {vehicle.status === "BOARDING" && (
        <mesh position={[0, 1.05, 0]}>
          <sphereGeometry args={[0.09, 10, 10]} />
          <meshStandardMaterial color="#059669" />
        </mesh>
      )}
    </group>
  );
}

function hashString(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index++) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}

function easeInOutCubic(value: number) {
  return value < 0.5 ? 4 * value * value * value : 1 - Math.pow(-2 * value + 2, 3) / 2;
}

function lerpAngle(from: number, to: number, amount: number) {
  let difference = (to - from + Math.PI) % (Math.PI * 2) - Math.PI;
  if (difference < -Math.PI) difference += Math.PI * 2;
  return from + difference * amount;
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
  return <primitive object={scene} />;
}

function FallbackBus() {
  return (
    <group>
      <mesh position={[0, 0.22, 0]} castShadow>
        <boxGeometry args={[1.15, 0.48, 0.58]} />
        <meshStandardMaterial color="#0F172A" roughness={0.55} />
      </mesh>
      <mesh position={[0, 0.58, 0]}>
        <boxGeometry args={[0.78, 0.28, 0.54]} />
        <meshStandardMaterial color="#dcdcd7" roughness={0.4} />
      </mesh>
      {[-0.38, 0.38].map((x) =>
        [-0.31, 0.31].map((z) => (
          <mesh key={`${x}-${z}`} position={[x, 0.02, z]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.11, 0.11, 0.07, 12]} />
            <meshStandardMaterial color="#080808" />
          </mesh>
        ))
      )}
    </group>
  );
}

function TwoDMap({
  stations,
  vehicles,
  deployments,
  selectedStationId,
  onSelectStation,
  onSelectVehicle
}: TransportSceneProps) {
  return (
    <div className="relative h-full min-h-[260px] overflow-hidden rounded-xl bg-primary-soft">
      <div className="absolute inset-5 rounded-full border border-dashed border-primary-light/50" />
      <div className="absolute left-1/2 top-1/2 h-px w-[82%] -translate-x-1/2 -translate-y-1/2 rotate-12 bg-primary-light/40" />
      <div className="absolute left-1/2 top-1/2 h-px w-[72%] -translate-x-1/2 -translate-y-1/2 -rotate-[32deg] bg-primary-light/40" />
      {stations.slice(0, 4).map((station, index) => {
        const positions = [
          "left-[15%] top-[26%]",
          "left-[48%] top-[13%]",
          "right-[14%] top-[38%]",
          "left-[28%] bottom-[16%]"
        ];
        return (
          <button
            key={station.stationId}
            onClick={() => onSelectStation?.(station)}
            className={`absolute ${positions[index]} -translate-x-1/2 -translate-y-1/2`}
          >
            <span
              className={[
                "mx-auto flex h-9 w-9 items-center justify-center rounded-full border-4 border-white text-[10px] font-bold text-white shadow",
                selectedStationId === station.stationId
                  ? "bg-primary"
                  : station.queueSize >= 25
                    ? "bg-ink"
                    : "bg-[#77776f]"
              ].join(" ")}
            >
              {station.queueSize}
            </span>
            <span className="mt-1 block whitespace-nowrap rounded-full bg-white/95 px-2 py-1 text-[9px] font-semibold shadow">
              {station.stationName}
            </span>
          </button>
        );
      })}
      {vehicles.slice(0, 5).map((vehicle, index) => (
        <button
          key={vehicle.id}
          onClick={() => onSelectVehicle?.(vehicle)}
          className="absolute bottom-[14%] flex h-8 w-11 items-center justify-center rounded-md border-2 border-white bg-ink text-[8px] font-bold text-white shadow"
          style={{ left: `${18 + ((index * 17) % 66)}%` }}
          aria-label={`Select bus ${vehicle.registrationNumber}`}
        >
          BUS
        </button>
      ))}
      {deployments.length > 0 && (
        <span className="absolute right-3 top-3 rounded-full bg-white px-2.5 py-1 text-[9px] font-bold uppercase text-ink-muted shadow">
          {deployments.length} transfer{deployments.length === 1 ? "" : "s"}
        </span>
      )}
    </div>
  );
}

export function TransportScene(props: TransportSceneProps) {
  const [webgl, setWebgl] = useState(true);
  const [resetKey, setResetKey] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [activated, setActivated] = useState(false);

  useEffect(() => {
    setWebgl(supportsWebGL());
  }, []);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        const inView = entry.isIntersecting && entry.intersectionRatio >= 0.1;
        setVisible(inView);
        if (inView) setActivated(true);
      },
      { threshold: [0.1, 0.4] }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const fallback = <TwoDMap {...props} />;

  return (
    <div ref={containerRef} className="relative h-[300px] overflow-hidden rounded-xl sm:h-[360px] lg:h-[420px]">
      {webgl && activated ? (
        <SceneErrorBoundary fallback={fallback}>
          <Suspense fallback={fallback}>
            <Canvas
              key={resetKey}
              camera={{ position: [8.5, 8.5, 9.5], fov: 38 }}
              dpr={[1, 1.5]}
              frameloop={visible ? "always" : "demand"}
              gl={{ antialias: true, powerPreference: "high-performance" }}
              onCreated={({ gl }) => {
                gl.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
              }}
            >
              <CampusMap {...props} />
              <OrbitControls
                makeDefault
                enablePan
                enableZoom
                minDistance={7}
                maxDistance={16}
                maxPolarAngle={Math.PI / 2.05}
              />
            </Canvas>
          </Suspense>
        </SceneErrorBoundary>
      ) : (
        fallback
      )}
      <button
        type="button"
        onClick={() => setResetKey((value) => value + 1)}
        className="absolute right-3 top-3 z-10 rounded-full border border-line bg-white px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-ink shadow"
      >
        Reset view
      </button>
      {props.coordinatorMode && (
        <span className="absolute left-3 top-3 z-10 rounded-full bg-ink px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-white">
          Live operations
        </span>
      )}
    </div>
  );
}
