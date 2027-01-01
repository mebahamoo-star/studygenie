import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Loader2, X, ZoomIn } from "lucide-react";

export interface CroppedAvatarResult {
  blob: Blob;
  dataUrl: string;
}

export interface AvatarCropModalProps {
  isOpen: boolean;
  imageSrc: string | null;
  isRtl?: boolean;
  isProcessing?: boolean;
  onApply: (result: CroppedAvatarResult) => void | Promise<void>;
  onClose: () => void;
}

export function AvatarCropModal({
  isOpen,
  imageSrc,
  isRtl = false,
  isProcessing = false,
  onApply,
  onClose,
}: AvatarCropModalProps) {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageObjRef = useRef<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState<number>(1.15);

  useEffect(() => {
    if (!isOpen || !imageSrc) return;
    setZoom(1.15);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      imageObjRef.current = img;
      drawCanvas(img, 1.15);
    };
    img.src = imageSrc;
  }, [isOpen, imageSrc]);

  useEffect(() => {
    if (isOpen && imageObjRef.current) {
      drawCanvas(imageObjRef.current, zoom);
    }
  }, [zoom, isOpen]);

  const drawCanvas = (img: HTMLImageElement, scale: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const size = 512;
    canvas.width = size;
    canvas.height = size;

    ctx.clearRect(0, 0, size, size);

    const minDim = Math.min(img.width, img.height);
    const cropSize = minDim / scale;
    const sx = (img.width - cropSize) / 2;
    const sy = (img.height - cropSize) / 2;

    ctx.save();
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();

    ctx.drawImage(img, sx, sy, cropSize, cropSize, 0, 0, size, size);
    ctx.restore();
  };

  if (!isOpen || !imageSrc) return null;

  const handleConfirm = () => {
    const canvas = canvasRef.current;
    if (!canvas || isProcessing) return;

    const exportCanvas = document.createElement("canvas");
    exportCanvas.width = 512;
    exportCanvas.height = 512;
    const exportCtx = exportCanvas.getContext("2d");
    if (exportCtx && imageObjRef.current) {
      const img = imageObjRef.current;
      const minDim = Math.min(img.width, img.height);
      const cropSize = minDim / zoom;
      const sx = (img.width - cropSize) / 2;
      const sy = (img.height - cropSize) / 2;
      exportCtx.drawImage(img, sx, sy, cropSize, cropSize, 0, 0, 512, 512);
    }

    const dataUrl = exportCanvas.toDataURL("image/jpeg", 0.85);
    if (typeof exportCanvas.toBlob === "function") {
      exportCanvas.toBlob(
        (blob) => {
          if (blob) {
            void onApply({ blob, dataUrl });
          } else {
            const fallbackBlob = dataUrlToBlob(dataUrl);
            void onApply({ blob: fallbackBlob, dataUrl });
          }
        },
        "image/jpeg",
        0.85,
      );
    } else {
      void onApply({ blob: dataUrlToBlob(dataUrl), dataUrl });
    }
  };

  return (
    <div
      dir={isRtl ? "rtl" : "ltr"}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      onClick={() => {
        if (!isProcessing) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("profile.cropModalTitle")}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-[16px] border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t("profile.cropModalTitle")}
          </h3>
          <button
            type="button"
            disabled={isProcessing}
            onClick={onClose}
            aria-label={t("page.close")}
            className="rounded-[8px] p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 disabled:opacity-50 dark:hover:bg-slate-800 dark:hover:text-slate-300"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="my-5 flex flex-col items-center gap-4">
          <div className="rounded-full border-4 border-indigo-50 p-1 shadow-sm dark:border-indigo-950">
            <canvas
              ref={canvasRef}
              width={512}
              height={512}
              className="h-44 w-44 rounded-full bg-slate-100 dark:bg-slate-800"
            />
          </div>

          <div className="flex w-full items-center gap-3 px-2">
            <ZoomIn className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <input
              type="range"
              min={1}
              max={2.5}
              step={0.05}
              value={zoom}
              disabled={isProcessing}
              onChange={(e) => setZoom(parseFloat(e.target.value))}
              aria-label={t("profile.cropZoom")}
              className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-indigo-600 dark:bg-slate-700"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2.5">
          <button
            type="button"
            disabled={isProcessing}
            onClick={onClose}
            className="rounded-[12px] border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {t("page.cancel")}
          </button>
          <button
            type="button"
            disabled={isProcessing}
            onClick={handleConfirm}
            className="inline-flex items-center gap-1.5 rounded-[12px] bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 disabled:opacity-60"
          >
            {isProcessing ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Check className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{isProcessing ? t("page.saving") : t("profile.applyCrop")}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64 = ""] = dataUrl.split(",");
  const mimeMatch = /data:([^;]+);/.exec(header || "");
  const mime = mimeMatch ? mimeMatch[1] : "image/jpeg";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}
