"use client";

/* eslint-disable @next/next/no-img-element -- Local Blob previews and private image URLs must bypass Next's image optimizer. */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FormEvent, PointerEvent } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import type { DocumentType } from "@/lib/schemas/documents";
import { enqueueUpload, listQueuedUploads, syncQueuedUploads } from "@/lib/uploadQueue";

type MaskRect = { x: number; y: number; width: number; height: number };
type PointerMode = {
  kind: "draw" | "move" | "resize";
  startX: number;
  startY: number;
  initial: MaskRect | null;
};

const DOCUMENT_OPTIONS: { value: DocumentType; label: string }[] = [
  { value: "AADHAAR_MASKED", label: "aadhaar" },
  { value: "BANK_PASSBOOK", label: "bank" },
  { value: "LAND_RECORD_7_12", label: "land" },
  { value: "PMFBY_POLICY_RECEIPT", label: "policy" },
  { value: "SOWING_DECLARATION", label: "sowing" },
];

function subscribeToConnection(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

function getConnectionState(): boolean {
  return navigator.onLine;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

async function compressAndMask(file: File, mask: MaskRect | null): Promise<Blob> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = objectUrl;
    await image.decode();

    const scale = Math.min(1, 1800 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas processing is not available.");

    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    if (mask) {
      context.fillStyle = "#000";
      context.fillRect(
        mask.x * canvas.width,
        mask.y * canvas.height,
        mask.width * canvas.width,
        mask.height * canvas.height,
      );
    }

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("JPEG compression failed."));
      }, "image/jpeg", 0.82);
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function DocumentUpload({ caseId }: { caseId: string }) {
  const router = useRouter();
  const t = useTranslations("upload");
  const common = useTranslations("common");
  const frameRef = useRef<HTMLDivElement>(null);
  const pointerMode = useRef<PointerMode | null>(null);
  const [documentType, setDocumentType] = useState<DocumentType>("AADHAAR_MASKED");
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [mask, setMask] = useState<MaskRect | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [queuedCount, setQueuedCount] = useState(0);
  const online = useSyncExternalStore(subscribeToConnection, getConnectionState, () => true);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const refreshQueue = useCallback(async () => {
    try {
      setQueuedCount((await listQueuedUploads()).length);
    } catch (error) {
      console.error("Could not read the offline upload queue.", error);
      setMessage(t("failed"));
    }
  }, [t]);

  useEffect(() => {
    if (navigator.onLine) {
      void syncQueuedUploads()
        .then(async (uploaded) => {
          if (uploaded > 0) {
            setMessage(t("uploaded"));
            router.refresh();
          }
          await refreshQueue();
        })
        .catch((error: unknown) => {
          console.error("Queued document upload failed.", error);
          setMessage(t("failed"));
          void refreshQueue();
        });
    } else {
      void listQueuedUploads()
        .then((queued) => setQueuedCount(queued.length))
        .catch((error: unknown) => {
          console.error("Could not read the offline upload queue.", error);
          setMessage(t("failed"));
        });
    }
    const onOnline = () => {
      void syncQueuedUploads()
        .then(async (uploaded) => {
          if (uploaded > 0) {
            setMessage(t("uploaded"));
            router.refresh();
          }
          await refreshQueue();
        })
        .catch((error: unknown) => {
          console.error("Queued document upload failed.", error);
          setMessage(t("failed"));
          void refreshQueue();
        });
    };

    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [refreshQueue, router, t]);

  function pointFromEvent(event: PointerEvent): { x: number; y: number } {
    const bounds = frameRef.current?.getBoundingClientRect();
    if (!bounds || bounds.width === 0 || bounds.height === 0) return { x: 0, y: 0 };
    return {
      x: clamp((event.clientX - bounds.left) / bounds.width, 0, 1),
      y: clamp((event.clientY - bounds.top) / bounds.height, 0, 1),
    };
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (documentType !== "AADHAAR_MASKED") return;
    const target = event.target as HTMLElement;
    const point = pointFromEvent(event);
    const kind = target.closest("[data-mask-handle]")
      ? "resize"
      : target.closest("[data-mask-box]")
        ? "move"
        : "draw";
    pointerMode.current = {
      kind,
      startX: point.x,
      startY: point.y,
      initial: mask ? { ...mask } : null,
    };
    frameRef.current?.setPointerCapture(event.pointerId);
    if (kind === "draw") setMask({ x: point.x, y: point.y, width: 0, height: 0 });
    event.preventDefault();
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const mode = pointerMode.current;
    if (!mode) return;
    const point = pointFromEvent(event);

    if (mode.kind === "draw") {
      setMask({
        x: Math.min(mode.startX, point.x),
        y: Math.min(mode.startY, point.y),
        width: Math.abs(point.x - mode.startX),
        height: Math.abs(point.y - mode.startY),
      });
      return;
    }

    if (!mode.initial) return;
    if (mode.kind === "move") {
      const x = clamp(mode.initial.x + point.x - mode.startX, 0, 1 - mode.initial.width);
      const y = clamp(mode.initial.y + point.y - mode.startY, 0, 1 - mode.initial.height);
      setMask({ ...mode.initial, x, y });
      return;
    }

    setMask({
      ...mode.initial,
      width: clamp(point.x - mode.initial.x, 0.02, 1 - mode.initial.x),
      height: clamp(point.y - mode.initial.y, 0.02, 1 - mode.initial.y),
    });
  }

  function finishPointer() {
    if (mask && (mask.width < 0.015 || mask.height < 0.015)) setMask(null);
    pointerMode.current = null;
  }

  function chooseFile(nextFile: File | undefined) {
    setFile(nextFile ?? null);
    setMask(null);
    setMessage("");
    setPreviewUrl(nextFile ? URL.createObjectURL(nextFile) : "");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return;
    if (documentType === "AADHAAR_MASKED" && (!mask || mask.width < 0.015 || mask.height < 0.015)) {
      setMessage(t("maskRequired"));
      return;
    }

    setPending(true);
    setMessage("");
    try {
      const compressed = await compressAndMask(file, documentType === "AADHAAR_MASKED" ? mask : null);
      if (!online) {
        await enqueueUpload(caseId, documentType, compressed);
        setMessage(t("queued"));
        chooseFile(undefined);
        await refreshQueue();
        return;
      }

      const form = new FormData();
      form.append("type", documentType);
      form.append("file", compressed, "masked-document.jpg");
      let response: Response;
      try {
        response = await fetch(`/api/cases/${encodeURIComponent(caseId)}/documents`, {
          method: "POST",
          body: form,
        });
      } catch {
        await enqueueUpload(caseId, documentType, compressed);
        setMessage(t("queued"));
        chooseFile(undefined);
        await refreshQueue();
        return;
      }

      if (!response.ok) {
        setMessage(t("failed"));
        return;
      }
      setMessage(t("uploaded"));
      chooseFile(undefined);
      router.refresh();
    } catch (error) {
      console.error("Document image processing or upload failed.", error);
      setMessage(t("compressFailed"));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="card stack" onSubmit={submit}>
      <h2>{t("title")}</h2>
      <label className="field">
        <span>{t("type")}</span>
        <select
          value={documentType}
          onChange={(event) => {
            const selected = DOCUMENT_OPTIONS.find((option) => option.value === event.target.value);
            if (!selected) return;
            setDocumentType(selected.value);
            setMask(null);
          }}
        >
          {DOCUMENT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>{t(option.label)}</option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>{t("file")}</span>
        <input
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(event) => chooseFile(event.target.files?.[0])}
          required={!file}
        />
      </label>
      {previewUrl && (
        <>
          {documentType === "AADHAAR_MASKED" && <p className="muted">{t("maskInstruction")}</p>}
          <div
            ref={frameRef}
            className="mask-frame"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={finishPointer}
            onPointerCancel={finishPointer}
          >
            <img src={previewUrl} alt="" />
            {documentType === "AADHAAR_MASKED" && mask && (
              <div
                className="mask-box"
                data-mask-box
                role="img"
                aria-label={t("maskRequired")}
                style={{
                  left: `${mask.x * 100}%`,
                  top: `${mask.y * 100}%`,
                  width: `${mask.width * 100}%`,
                  height: `${mask.height * 100}%`,
                }}
              >
                <span className="mask-handle" data-mask-handle />
              </div>
            )}
          </div>
        </>
      )}
      {queuedCount > 0 && <p className="muted">{t("queueCount")}: {queuedCount}</p>}
      {!online && <p className="muted">{t("offline")}</p>}
      {message && <p className={message === t("failed") ? "error" : "muted"} role="status">{message}</p>}
      <button type="submit" disabled={pending || !file}>{pending ? common("loading") : t("submit")}</button>
    </form>
  );
}
