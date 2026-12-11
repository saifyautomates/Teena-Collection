"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Flashlight,
  RefreshCw,
  Scan,
} from "lucide-react";
import { useAdminStore } from "@/lib/admin-store";
import { Modal } from "@/components/admin/ui/Overlays";

interface DetectedBarcode {
  rawValue?: string;
}

interface BarcodeDetectorInstance {
  detect: (source: HTMLVideoElement) => Promise<DetectedBarcode[]>;
}

interface BarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): BarcodeDetectorInstance;
}

export interface POSCameraScannerProps {
  open: boolean;
  onClose: () => void;
  onScan: (code: string) => void;
}

export function POSCameraScanner({ open, onClose, onScan }: POSCameraScannerProps) {
  const { db } = useAdminStore();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const onScanRef = useRef(onScan);
  const cameraSessionIdRef = useRef(0);
  const mountedRef = useRef(true);

  const [manualCode, setManualCode] = useState("");
  const [statusMessage, setStatusMessage] = useState<string>("Initializing camera…");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastDetected, setLastDetected] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const zxingControlsRef = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const stopMediaTracks = useCallback(() => {
    cameraSessionIdRef.current += 1;
    if (zxingControlsRef.current) {
      try {
        zxingControlsRef.current.stop();
      } catch {
        // ignore
      }
      zxingControlsRef.current = null;
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      streamRef.current = null;
    }
    setTorchSupported(false);
    setTorchOn(false);
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const stopCamera = useCallback(() => {
    stopMediaTracks();
    setCameraReady(false);
  }, [stopMediaTracks]);

  const playScanBeep = useCallback(() => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(1250, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.09);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.09);
    } catch {
      // ignore audio errors
    }
  }, []);

  const emitScan = useCallback((rawCode: string) => {
    const clean = String(rawCode || "").trim();
    if (!clean) return;
    const now = Date.now();
    if (lastScanRef.current.code === clean && now - lastScanRef.current.at < 1500) {
      return;
    }
    lastScanRef.current = { code: clean, at: now };
    setLastDetected(clean);
    playScanBeep();
    onScanRef.current(clean);
  }, [playScanBeep]);

  const toggleTorch = useCallback(async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  }, [torchOn]);

  const startCamera = useCallback(async () => {
    stopCamera();
    const sessionId = ++cameraSessionIdRef.current;
    setErrorMessage(null);
    setLastDetected(null);
    setStatusMessage("Requesting camera access…");

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setErrorMessage("Camera streaming is unavailable in this browser. Use manual barcode entry below.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" } },
      });

      if (!mountedRef.current || cameraSessionIdRef.current !== sessionId) {
        for (const track of stream.getTracks()) {
          try {
            track.stop();
          } catch {
            // ignore
          }
        }
        return;
      }

      streamRef.current = stream;
      const videoTrack = stream.getVideoTracks()[0];
      const caps = videoTrack?.getCapabilities?.() as { torch?: boolean } | undefined;
      setTorchSupported(Boolean(caps?.torch));

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }

      if (!mountedRef.current || cameraSessionIdRef.current !== sessionId) {
        stopMediaTracks();
        return;
      }

      setCameraReady(true);

      const DetectorCtor = (
        window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }
      ).BarcodeDetector;

      if (!DetectorCtor) {
        try {
          const { BrowserMultiFormatReader } = await import("@zxing/browser");
          if (!mountedRef.current || cameraSessionIdRef.current !== sessionId || !videoRef.current) {
            return;
          }
          const reader = new BrowserMultiFormatReader();
          setStatusMessage("ZXing scanner active — point camera at barcode…");
          const controls = await reader.decodeFromStream(
            stream,
            videoRef.current,
            (result) => {
              if (!mountedRef.current || cameraSessionIdRef.current !== sessionId) return;
              const text = result?.getText?.();
              if (text) emitScan(text);
            },
          );
          zxingControlsRef.current = controls;
          return;
        } catch {
          setStatusMessage(
            "Camera active. Enter barcode manually below if auto-detect is unavailable.",
          );
          return;
        }
      }

      const detector = new DetectorCtor({
        formats: ["code_128", "ean_13", "ean_8", "upc_a", "qr_code"],
      });
      setStatusMessage("Point camera at garment barcode tag…");

      timerRef.current = setInterval(async () => {
        if (
          !mountedRef.current ||
          cameraSessionIdRef.current !== sessionId ||
          !videoRef.current ||
          videoRef.current.readyState < 2
        ) {
          return;
        }
        try {
          const hits = await detector.detect(videoRef.current);
          if (!mountedRef.current || cameraSessionIdRef.current !== sessionId) {
            return;
          }
          const first = hits.find((h) => Boolean(h.rawValue?.trim()));
          if (first?.rawValue) {
            emitScan(first.rawValue);
          }
        } catch {
          // ignore transient frame read errors
        }
      }, 350);
    } catch (err) {
      if (!mountedRef.current || cameraSessionIdRef.current !== sessionId) {
        return;
      }
      const msg =
        err instanceof Error && err.name === "NotAllowedError"
          ? "Camera permission denied. Allow camera access or enter a barcode manually below."
          : "No active camera detected. Enter or test a barcode manually below.";
      setErrorMessage(msg);
    }
  }, [emitScan, stopCamera, stopMediaTracks]);

  useEffect(() => {
    let cancelled = false;
    if (!open) {
      queueMicrotask(() => {
        if (!cancelled) stopMediaTracks();
      });
      return () => {
        cancelled = true;
      };
    }
    const t = setTimeout(() => {
      if (!cancelled) {
        void startCamera();
      }
    }, 20);
    return () => {
      cancelled = true;
      clearTimeout(t);
      stopMediaTracks();
    };
  }, [open, startCamera, stopMediaTracks]);

  const isCameraActive = open && cameraReady;

  const sampleBarcodes = (db?.products || [])
    .filter((p) => p.isActive)
    .slice(0, 4)
    .map((p) => ({
      label: `${p.sku} (${p.name.split(" ").slice(0, 2).join(" ")})`,
      code: p.barcode || p.sku,
    }));

  return (
    <Modal
      open={open}
      onClose={() => {
        stopCamera();
        onClose();
      }}
      maxWidthClass="max-w-lg"
      zIndexClass="z-[150]"
      title={
        <span className="flex items-center gap-2">
          <Camera className="size-4 text-primary" />
          <span>Camera Barcode Scanner</span>
        </span>
      }
      subtitle="Web BarcodeDetector + manual barcode entry fallback"
    >
      <div className="space-y-4">
        {/* Camera Viewport */}
        <div className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-zinc-950 flex items-center justify-center shadow-[var(--shadow-card)]">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className={`size-full object-cover ${isCameraActive ? "opacity-100" : "opacity-25"}`}
          />

          {isCameraActive && !errorMessage && (
            <>
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-8">
                <div className="relative h-2/3 w-4/5 rounded-2xl border-2 border-primary/40 ring-1 ring-primary/30 shadow-[0_0_0_9999px_rgba(9,8,13,0.52)]">
                  <div className="absolute inset-x-3 top-1/2 h-0.5 -translate-y-1/2 bg-rose-500/90 animate-pulse" />
                </div>
              </div>
              {torchSupported && (
                <button
                  type="button"
                  onClick={() => void toggleTorch()}
                  aria-label="Toggle Flashlight"
                  className={`absolute top-3 right-3 inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-bold shadow-md transition cursor-pointer ${
                    torchOn
                      ? "bg-amber-400 text-stone-950"
                      : "bg-black/65 text-white hover:bg-black/80"
                  }`}
                >
                  <Flashlight className="size-3.5" />
                  <span>{torchOn ? "Flash On" : "Flash"}</span>
                </button>
              )}
            </>
          )}

          {errorMessage && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-card/95 p-5 text-center gap-2.5">
              <div className="flex size-11 items-center justify-center rounded-full bg-amber-500/12 border border-amber-500/25 text-amber-600 dark:text-amber-400">
                <AlertCircle className="size-6" />
              </div>
              <p className="max-w-xs text-xs font-semibold text-foreground">{errorMessage}</p>
              <button
                type="button"
                onClick={() => void startCamera()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3.5 py-1.5 text-xs font-bold text-foreground hover:bg-[var(--surface-hover)] transition cursor-pointer"
              >
                <RefreshCw className="size-3.5" />
                <span>Retry Camera</span>
              </button>
            </div>
          )}

          {lastDetected && (
            <div className="absolute bottom-3 inset-x-3 flex items-center justify-between rounded-xl bg-emerald-600/95 px-3.5 py-2 text-xs font-bold text-white shadow-lg">
              <span className="flex items-center gap-1.5 truncate">
                <CheckCircle2 className="size-4 shrink-0" />
                Scanned: <span className="font-mono tabular-nums">{lastDetected}</span>
              </span>
              <span className="rounded bg-white/20 px-2 py-0.5 text-[10px] uppercase">
                Sent to POS
              </span>
            </div>
          )}
        </div>

        {!errorMessage && (
          <p className="text-[11px] font-medium text-muted-foreground">{statusMessage}</p>
        )}

        {/* Manual Barcode / Test Input Fallback */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!manualCode.trim()) return;
            emitScan(manualCode.trim());
            setManualCode("");
          }}
          className="flex items-center gap-2"
        >
          <div className="relative flex-1">
            <Scan className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-primary" />
            <input
              type="text"
              aria-label="Enter barcode or SKU manually"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Enter barcode or SKU manually (e.g. 8904100101011)…"
              className="w-full rounded-xl border border-[var(--input)] bg-[var(--surface-subtle)] pl-9 pr-3 py-2 text-xs font-semibold text-foreground placeholder:text-muted-foreground outline-none focus:bg-card focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
          </div>
          <button
            type="submit"
            disabled={!manualCode.trim()}
            className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground shadow-xs hover:bg-[var(--primary-hover)] disabled:opacity-50 transition cursor-pointer"
          >
            Scan Code
          </button>
        </form>

        {/* Quick Catalog Test Barcodes */}
        {sampleBarcodes.length > 0 && (
          <div className="rounded-xl border border-border bg-[var(--surface-subtle)] p-3">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Quick Test Catalog Barcodes
            </p>
            <div className="flex flex-wrap gap-1.5">
              {sampleBarcodes.map((sample) => (
                <button
                  key={sample.code}
                  type="button"
                  onClick={() => emitScan(sample.code)}
                  className="rounded-lg border border-[var(--border-strong)] bg-card px-2.5 py-1 text-[11px] font-semibold text-foreground hover:border-primary hover:bg-[var(--surface-hover)] hover:text-primary transition cursor-pointer"
                >
                  {sample.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
