"use client";

import {
  ArrowLeft,
  Camera,
  CameraOff,
  CheckCircle2,
  Keyboard,
  ScanLine,
  Upload,
  XCircle
} from "lucide-react";
import jsQR from "jsqr";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { useOperatorSelection } from "@/features/operator/selection";
import { Alert, Badge, Button, Card, Input, Spinner } from "@/components/ui";

type Mode = "BOARDING" | "DROPOFF";
type CameraState = "idle" | "requesting" | "active" | "denied" | "error";

interface ScanResult {
  kind: "success" | "rejected" | "error";
  title: string;
  message: string;
  ticketCode?: string;
  studentName?: string;
  ticketStatus?: string;
}

const MODE_KEY = "oau-seat-operator-mode";

// Decode a QR code from any canvas source (a video frame or an image) using jsQR.
// This works in every modern browser and, importantly, does not require HTTPS
// when used with a captured photo, so it works on phones over plain Wi-Fi.
function decodeSource(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  maxSide: number
): string | null {
  if (!sourceWidth || !sourceHeight) return null;
  const scale = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, width, height);
  const image = ctx.getImageData(0, 0, width, height);
  const found = jsQR(image.data, width, height, { inversionAttempts: "attemptBoth" });
  return found?.data ?? null;
}

export default function ScanPage() {
  const { selection, ready } = useOperatorSelection();
  const [mode, setMode] = useState<Mode>("BOARDING");
  const [cameraState, setCameraState] = useState<CameraState>("idle");
  const [cameraError, setCameraError] = useState("");
  const [result, setResult] = useState<ScanResult | null>(null);
  const [validating, setValidating] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [manual, setManual] = useState("");
  const [showManual, setShowManual] = useState(false);
  const [secureContext, setSecureContext] = useState(true);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectorRef = useRef<any>(null);
  const scanningRef = useRef(false);
  const validatingRef = useRef(false);
  const resultRef = useRef<ScanResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });

  useEffect(() => {
    resultRef.current = result;
  }, [result]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setSecureContext(window.isSecureContext);
      const saved = window.localStorage.getItem(MODE_KEY);
      if (saved === "BOARDING" || saved === "DROPOFF") setMode(saved);
    }
  }, []);

  function changeMode(next: Mode) {
    setMode(next);
    setResult(null);
    if (typeof window !== "undefined") window.localStorage.setItem(MODE_KEY, next);
  }

  const validate = useCallback(
    async (code: string) => {
      if (!selection) return;
      if (validatingRef.current || resultRef.current) return;
      validatingRef.current = true;
      setValidating(true);
      try {
        const body = { qrToken: code, vehicleId: selection.vehicleId, stationId: selection.stationId };
        const res =
          mode === "BOARDING" ? await api.validations.boarding(body) : await api.validations.dropoff(body);
        setResult({
          kind: "success",
          title: res.result.message,
          message:
            mode === "BOARDING"
              ? "Boarding recorded. Student may take their seat."
              : "Drop-off recorded. Trip completed.",
          ticketCode: res.result.ticketCode,
          studentName: res.result.studentName,
          ticketStatus: res.result.ticketStatus
        });
      } catch (err) {
        if (err instanceof ApiError) {
          if (err.code === "TICKET_REJECTED" || err.status === 404 || err.status === 409) {
            const details = err.details as { ticketCode?: string; ticketStatus?: string } | undefined;
            setResult({
              kind: "rejected",
              title: "NOT ACCEPTED",
              message: err.message,
              ticketCode: details?.ticketCode,
              ticketStatus: details?.ticketStatus
            });
          } else {
            setResult({ kind: "error", title: "SCAN FAILED", message: err.message });
          }
        } else {
          setResult({ kind: "error", title: "SCAN FAILED", message: "Unexpected error. Try again." });
        }
      } finally {
        validatingRef.current = false;
        setValidating(false);
      }
    },
    [mode, selection]
  );

  const onCode = useCallback(
    (code: string) => {
      const now = Date.now();
      if (lastScanRef.current.code === code && now - lastScanRef.current.at < 2500) return;
      lastScanRef.current = { code, at: now };
      void validate(code);
    },
    [validate]
  );

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    detectorRef.current = null;
    setCameraState("idle");
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError("");
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraState("error");
      setCameraError(
        secureContext
          ? "Camera is not available in this browser. Scan a photo or use manual entry."
          : "Live camera needs HTTPS on phones. Use \u201cScan QR from photo\u201d below \u2014 it works over Wi-Fi without HTTPS."
      );
      return;
    }
    setCameraState("requesting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        setCameraState("error");
        return;
      }
      video.srcObject = stream;
      await video.play().catch(() => undefined);

      const BD = (window as any).BarcodeDetector;
      if (BD) {
        try {
          detectorRef.current = new BD({ formats: ["qr_code"] });
        } catch {
          detectorRef.current = null;
        }
      } else {
        detectorRef.current = null;
      }
      setCameraState("active");
    } catch (err: any) {
      if (err?.name === "NotAllowedError" || err?.name === "SecurityError") {
        setCameraState("denied");
        setCameraError("Camera permission was denied. Allow camera access, scan a photo, or use manual entry.");
      } else {
        setCameraState("error");
        setCameraError("Could not start the camera. Scan a photo or use manual entry instead.");
      }
    }
  }, [secureContext]);

  // Live scanning loop. Uses BarcodeDetector when present, otherwise decodes
  // video frames with jsQR (so it also works on iOS Safari over HTTPS).
  useEffect(() => {
    if (cameraState !== "active") return;
    if (result || validating) return;
    const video = videoRef.current;
    if (!video) return;

    const id = setInterval(async () => {
      if (scanningRef.current || validatingRef.current || resultRef.current) return;
      scanningRef.current = true;
      try {
        let code: string | null = null;
        if (detectorRef.current) {
          const codes = await detectorRef.current.detect(video);
          if (codes && codes.length > 0 && codes[0].rawValue) code = String(codes[0].rawValue);
        } else {
          code = decodeSource(video, video.videoWidth, video.videoHeight, 720);
        }
        if (code) onCode(code);
      } catch {
        /* ignore transient detection errors */
      } finally {
        scanningRef.current = false;
      }
    }, 500);
    return () => clearInterval(id);
  }, [cameraState, result, validating, onCode]);

  useEffect(() => {
    return () => {
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const onPhotoSelected = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file) return;
      setPhotoBusy(true);
      const url = URL.createObjectURL(file);
      try {
        const img = new Image();
        img.src = url;
        await new Promise<void>((resolve, reject) => {
          if (img.complete && img.naturalWidth) return resolve();
          img.onload = () => resolve();
          img.onerror = () => reject(new Error("image load failed"));
        });
        const code = decodeSource(img, img.naturalWidth, img.naturalHeight, 1400);
        if (code) {
          onCode(code);
        } else {
          setResult({
            kind: "error",
            title: "NO QR FOUND",
            message:
              "We couldn't read a QR code from that photo. Move closer, keep the code in focus, and fill most of the frame."
          });
        }
      } catch {
        setResult({
          kind: "error",
          title: "PHOTO FAILED",
          message: "That image could not be read. Please try again."
        });
      } finally {
        URL.revokeObjectURL(url);
        setPhotoBusy(false);
      }
    },
    [onCode]
  );

  function scanNext() {
    setResult(null);
    setManual("");
    lastScanRef.current = { code: "", at: 0 };
  }

  if (!ready) {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  }

  if (!selection) {
    return (
      <div className="space-y-4">
        <Link href="/operator" className="inline-flex items-center gap-1 text-sm text-ink-muted">
          <ArrowLeft className="h-4 w-4" /> Operator home
        </Link>
        <Alert tone="warn" title="No bus or station selected">
          Choose your bus and station on the operator home screen before scanning.
        </Alert>
        <Link href="/operator">
          <Button fullWidth size="lg">
            Select bus and station
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Link href="/operator" className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-surface-secondary">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div>
            <h1 className="text-xl font-bold tracking-tight">Scanner</h1>
            <p className="text-xs text-ink-muted">
              {selection.vehicleLabel} · {selection.stationName}
            </p>
          </div>
        </div>
        <Badge tone={cameraState === "active" ? "neutral" : "warn"}>
          {cameraState === "active" ? "Live camera" : "Photo / Manual"}
        </Badge>
      </div>

      {/* Mode toggle */}
      <div className="grid grid-cols-2 gap-2 rounded-xl bg-surface-secondary p-1">
        <button
          onClick={() => changeMode("BOARDING")}
          className={`h-10 rounded-lg text-sm font-semibold transition-colors ${
            mode === "BOARDING" ? "bg-ink text-white" : "text-ink-muted hover:text-ink"
          }`}
        >
          Boarding
        </button>
        <button
          onClick={() => changeMode("DROPOFF")}
          className={`h-10 rounded-lg text-sm font-semibold transition-colors ${
            mode === "DROPOFF" ? "bg-ink text-white" : "text-ink-muted hover:text-ink"
          }`}
        >
          Drop-off
        </button>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={onPhotoSelected}
      />

      {result ? (
        <ResultScreen result={result} onScanNext={scanNext} />
      ) : (
        <>
          <Card className="overflow-hidden">
            <div className="relative aspect-square w-full bg-ink">
              <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
              {/* Frame overlay */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="relative h-3/5 w-3/5">
                  <span className="absolute left-0 top-0 h-7 w-7 rounded-tl-lg border-l-2 border-t-2 border-white" />
                  <span className="absolute right-0 top-0 h-7 w-7 rounded-tr-lg border-r-2 border-t-2 border-white" />
                  <span className="absolute bottom-0 left-0 h-7 w-7 rounded-bl-lg border-b-2 border-l-2 border-white" />
                  <span className="absolute bottom-0 right-0 h-7 w-7 rounded-br-lg border-b-2 border-r-2 border-white" />
                </div>
              </div>
              {cameraState !== "active" && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-ink px-6 text-center text-white">
                  {cameraState === "requesting" ? (
                    <Spinner className="h-6 w-6 text-white" />
                  ) : cameraState === "denied" || cameraState === "error" ? (
                    <CameraOff className="h-8 w-8 text-white/70" />
                  ) : (
                    <Camera className="h-8 w-8 text-white/70" />
                  )}
                  <p className="max-w-[17rem] text-sm text-white/80">
                    {cameraError ||
                      (cameraState === "requesting"
                        ? "Starting camera…"
                        : "Scan the student’s ticket QR with the live camera or a photo.")}
                  </p>
                  {cameraState !== "requesting" && (
                    <div className="flex flex-col items-center gap-2">
                      <Button variant="secondary" size="sm" onClick={startCamera}>
                        <Camera className="h-4 w-4" /> Start camera
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="!text-white/80 hover:!bg-white/10"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <Upload className="h-4 w-4" /> Scan QR from photo
                      </Button>
                      {!secureContext && (
                        <p className="max-w-[17rem] text-[11px] text-white/50">
                          Live camera needs HTTPS on phones. The photo option works over Wi-Fi.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
              {cameraState === "active" && (
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-center bg-gradient-to-t from-black/70 to-transparent p-3">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-white">
                    <ScanLine className="h-3.5 w-3.5" /> Align the QR inside the frame…
                  </span>
                </div>
              )}
            </div>
          </Card>

          {validating || photoBusy ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-line bg-white py-3 text-sm text-ink-muted">
              <Spinner /> {photoBusy ? "Reading photo…" : "Validating ticket…"}
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => fileInputRef.current?.click()} loading={photoBusy}>
              <Upload className="h-4 w-4" /> Scan photo
            </Button>
            {cameraState === "active" ? (
              <Button variant="secondary" onClick={stopCamera}>
                <CameraOff className="h-4 w-4" /> Stop camera
              </Button>
            ) : (
              <Button variant="secondary" onClick={startCamera} loading={cameraState === "requesting"}>
                <Camera className="h-4 w-4" /> Live camera
              </Button>
            )}
          </div>

          <div className="rounded-2xl border border-line bg-white">
            <button
              onClick={() => setShowManual((s) => !s)}
              className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium"
            >
              <span className="flex items-center gap-2">
                <Keyboard className="h-4 w-4" /> Manual ticket entry
              </span>
              <span className="text-xs text-ink-muted">{showManual ? "Hide" : "Show"}</span>
            </button>
            {showManual && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (manual.trim()) void validate(manual.trim());
                }}
                className="space-y-2 border-t border-line p-3"
              >
                <Input
                  name="manualCode"
                  placeholder="Ticket code or QR token"
                  value={manual}
                  onChange={(e) => setManual(e.target.value)}
                  autoComplete="off"
                />
                <Button type="submit" fullWidth loading={validating} disabled={!manual.trim()}>
                  Validate manually
                </Button>
                <p className="text-[11px] text-ink-muted">
                  Use this if the camera or photo scan is unavailable. Validation is still performed by the server.
                </p>
              </form>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function ResultScreen({ result, onScanNext }: { result: ScanResult; onScanNext: () => void }) {
  const bg =
    result.kind === "success" ? "bg-success" : result.kind === "rejected" ? "bg-danger" : "bg-ink";
  return (
    <div className={`animate-slide-up rounded-2xl ${bg} p-6 text-white`}>
      <div className="flex flex-col items-center text-center">
        {result.kind === "success" ? (
          <CheckCircle2 className="h-14 w-14" />
        ) : (
          <XCircle className="h-14 w-14" />
        )}
        <h2 className="mt-3 text-2xl font-bold tracking-tight">{result.title}</h2>
        <p className="mt-1 max-w-xs text-sm text-white/85">{result.message}</p>

        <div className="mt-5 w-full space-y-1.5 rounded-xl bg-white/10 p-3 text-left text-sm">
          {result.studentName && (
            <div className="flex justify-between gap-3">
              <span className="text-white/70">Student</span>
              <span className="font-semibold">{result.studentName}</span>
            </div>
          )}
          {result.ticketCode && (
            <div className="flex justify-between gap-3">
              <span className="text-white/70">Ticket</span>
              <span className="font-mono text-xs">{result.ticketCode}</span>
            </div>
          )}
          {result.ticketStatus && (
            <div className="flex justify-between gap-3">
              <span className="text-white/70">Status</span>
              <span className="font-semibold">{result.ticketStatus.replace("_", " ")}</span>
            </div>
          )}
        </div>

        <div className="mt-5 grid w-full grid-cols-1 gap-2">
          <Button variant="secondary" fullWidth onClick={onScanNext}>
            Scan next ticket
          </Button>
        </div>
      </div>
    </div>
  );
}
