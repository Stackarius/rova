"use client";

import { ImagePlus, Link2, Share2, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import type { QueueHistoryEntry, QueueLive, QueueMe } from "@/lib/types";
import { useEscapeKey } from "@/hooks/use-escape-key";

const CARD_W = 1080;
const CARD_H = 1350;
const FONT = `Inter, ui-sans-serif, system-ui, "Segoe UI", sans-serif`;

// Queue "nature": a readable character of the line, never colour alone.
export function queueNature(input: { queueSize: number; activity: string; confidence: string }) {
  const { queueSize, activity } = input;
  if (queueSize >= 40) return { label: "Critical crowd", tone: "critical" as const };
  if (queueSize >= 25) {
    return { label: activity === "SHRINKING" ? "Draining fast" : "Heavy line", tone: "critical" as const };
  }
  if (activity === "GROWING") return { label: "Building up", tone: "building" as const };
  if (activity === "SHRINKING") return { label: "Draining", tone: "draining" as const };
  if (queueSize >= 10) return { label: "Steady line", tone: "building" as const };
  return {
    label: input.confidence === "LOW" ? "Quiet, unverified" : "Calm & steady",
    tone: "calm" as const
  };
}

interface CardData {
  stationName: string;
  minutes: number;
  position?: number;
  queueSize: number;
  nature: string;
  active: boolean;
  date?: Date;
}

export function QueueCardSheet({
  open,
  onClose,
  stationName,
  live,
  me,
  history,
  queueUrl
}: {
  open: boolean;
  onClose: () => void;
  stationName: string;
  live: QueueLive | null;
  me: QueueMe | null;
  history?: QueueHistoryEntry | null;
  queueUrl?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [photo, setPhoto] = useState<HTMLImageElement | null>(null);
  const [photoName, setPhotoName] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [message, setMessage] = useState("");

  useEscapeKey(onClose);

  // The wrapped minutes are a client-side, per-session count.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const active = Boolean(me?.active);
  const ended = !active && history ? history : null;
  const minutes = active && me?.joinedAt
    ? Math.max(0, Math.floor((now - new Date(me.joinedAt).getTime()) / 60000))
    : ended
      ? Math.max(0, Math.floor((new Date(ended.endedAt).getTime() - new Date(ended.joinedAt).getTime()) / 60000))
      : 0;
  const queueSize = active ? live?.estimatedQueueSize ?? 0 : ended?.queueSize ?? 0;
  const position = active ? me?.estimatedPosition : ended?.position;
  const nature = queueNature({
    queueSize,
    activity: active ? live?.activity ?? "STABLE" : "STABLE",
    confidence: active ? live?.confidence ?? "LOW" : "MEDIUM"
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    drawCard(ctx, {
      stationName,
      minutes,
      position,
      queueSize,
      nature: nature.label,
      active: active || Boolean(ended),
      date: ended ? new Date(ended.endedAt) : undefined
    }, photo);
  }, [stationName, minutes, active, ended, position, queueSize, nature.label, photo]);

  function onPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        setPhoto(img);
        setPhotoName(file.name);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    event.target.value = "";
  }

  async function exportCard() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) {
      setMessage("Could not render the card.");
      return;
    }
    const file = new File([blob], `rova-queue-${Date.now()}.png`, { type: "image/png" });
    const shareData = { files: [file], title: "Bus Station Queue" };
    const share = navigator as unknown as {
      canShare?: (data: { files: File[]; title?: string }) => boolean;
      share?: (data: { files: File[]; title?: string }) => Promise<void>;
    };
    if (share.canShare?.(shareData) && share.share) {
      try {
        await share.share(shareData);
        setMessage("Shared.");
        return;
      } catch {
        // fall through to a download
      }
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    URL.revokeObjectURL(url);
    setMessage("Card downloaded - post it anywhere.");
  }

  async function copyLink() {
    if (!queueUrl) return;
    try {
      await navigator.clipboard.writeText(queueUrl);
      setMessage("Queue link copied.");
    } catch {
      setMessage(queueUrl);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#202923]/50 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Share your queue card"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-white px-5 pb-[calc(var(--safe-bottom)+20px)] pt-3 sm:rounded-[28px] sm:pb-5">
        <div className="mx-auto h-1 w-10 rounded-full bg-[#CBD5E1]" />
        <div className="mt-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#176B52]">Session reward</p>
            <h2 className="mt-1 text-xl font-bold tracking-[-0.03em] text-[#202923]">Your queue card</h2>
            <p className="mt-1 text-xs leading-relaxed text-[#647067]">
              {active
                ? `${minutes} min in line at ${stationName} · ${nature.label}. Share the moment.`
                : ended
                  ? `${minutes} min in line at ${stationName} · ${nature.label}. Share the recap.`
                  : `The queue at ${stationName} · ${nature.label}.`}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#E9EDE5] text-[#647067]">
            <X className="h-4 w-4" />
          </button>
        </div>
        <canvas
          ref={canvasRef}
          width={CARD_W}
          height={CARD_H}
          aria-label="Preview of your shareable queue card"
          className="mx-auto mt-4 w-full max-w-[300px] rounded-[14px] border border-[#D9E3D8]"
        />
        <div className="mt-4 grid grid-cols-2 gap-2">
          <label className="flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full border border-[#D9E3D8] text-xs font-bold text-[#176B52]">
            <ImagePlus className="h-4 w-4" /> {photo ? "Change photo" : "Add photo"}
            <input type="file" accept="image/*" className="hidden" onChange={onPhoto} />
          </label>
          <button
            type="button"
            onClick={exportCard}
            className="flex h-11 items-center justify-center gap-2 rounded-full bg-[#176B52] text-xs font-bold text-white"
          >
            <Share2 className="h-4 w-4" /> Share card
          </button>
        </div>
        {queueUrl && (
          <button
            type="button"
            onClick={copyLink}
            className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-full border border-[#D9E3D8] text-xs font-bold text-[#176B52]"
          >
            <Link2 className="h-4 w-4" /> Copy queue link
          </button>
        )}
        {photo && (
          <button
            type="button"
            onClick={() => {
              setPhoto(null);
              setPhotoName("");
            }}
            className="mt-2 flex items-center gap-1 text-[10px] text-[#647067]"
          >
            <Trash2 className="h-3 w-3" /> Remove {photoName}
          </button>
        )}
        {message && <p className="mt-2 text-[10px] text-[#647067]">{message}</p>}
      </div>
    </div>
  );
}

function drawCard(ctx: CanvasRenderingContext2D, data: CardData, photo: HTMLImageElement | null) {
  const W = CARD_W;
  const H = CARD_H;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#176B52";
  ctx.fillRect(0, 0, W, H);

  // Restrained lime accents.
  ctx.save();
  ctx.strokeStyle = "rgba(184,217,107,0.22)";
  ctx.lineWidth = 38;
  ctx.beginPath();
  ctx.arc(W + 30, 20, 250, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.05)";
  ctx.beginPath();
  ctx.arc(-40, H - 60, 220, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#B8D96B";
  ctx.font = `700 34px ${FONT}`;
  ctx.fillText("ROVA", 72, 118);
  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.font = `600 24px ${FONT}`;
  const kicker = "BUS STATION QUEUE";
  ctx.fillText(kicker, W - 72 - ctx.measureText(kicker).width, 114);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = `700 64px ${FONT}`;
  ctx.fillText(fit(ctx, data.stationName, W - 144), 72, 262);

  const mins = String(Math.min(999, data.minutes)).padStart(2, "0");
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `700 240px ${FONT}`;
  ctx.fillText(mins, 64, 540);

  ctx.fillStyle = "#B8D96B";
  ctx.font = `600 32px ${FONT}`;
  ctx.fillText(data.active ? "MINUTES IN LINE" : "JOIN A QUEUE TO START", 84, 596);

  let x = 72;
  const chipY = 648;
  if (data.active && data.position) {
    x = drawChip(ctx, `Position #${data.position} of ~${data.queueSize}`, x, chipY) + 16;
  } else {
    x = drawChip(ctx, `~${data.queueSize} waiting`, x, chipY) + 16;
  }
  drawChip(ctx, data.nature, x, chipY);

  const px = 72;
  const py = 740;
  const pw = W - 144;
  const ph = 450;
  if (photo) {
    drawCover(ctx, photo, px, py, pw, ph, 30);
    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.lineWidth = 3;
    roundRect(ctx, px, py, pw, ph, 30);
    ctx.stroke();
  } else {
    roundRect(ctx, px, py, pw, ph, 30);
    ctx.fillStyle = "#125640";
    ctx.fill();
    ctx.fillStyle = "rgba(184,217,107,0.55)";
    ctx.font = `600 30px ${FONT}`;
    const hint = "Add a photo to make it yours";
    ctx.fillText(hint, px + (pw - ctx.measureText(hint).width) / 2, py + ph / 2 + 10);
  }

  ctx.fillStyle = "rgba(255,255,255,0.45)";
  ctx.font = `500 26px ${FONT}`;
  ctx.fillText("rova · campus mobility", 72, H - 64);
  const date = (data.date ?? new Date()).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });
  ctx.fillText(date, W - 72 - ctx.measureText(date).width, H - 64);
}

function drawChip(ctx: CanvasRenderingContext2D, text: string, x: number, y: number): number {
  ctx.font = `600 30px ${FONT}`;
  const padding = 22;
  const w = ctx.measureText(text).width + padding * 2;
  const h = 58;
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = "rgba(255,255,255,0.10)";
  ctx.fill();
  ctx.fillStyle = "#E4EFD0";
  ctx.fillText(text, x + padding, y + 39);
  return x + w;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
) {
  const scale = Math.max(w / img.width, h / img.height);
  const sw = w / scale;
  const sh = h / scale;
  const sx = (img.width - sw) / 2;
  const sy = (img.height - sh) / 2;
  ctx.save();
  roundRect(ctx, x, y, w, h, radius);
  ctx.clip();
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  ctx.restore();
}

function fit(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(cut + "…").width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return cut + "…";
}
