"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

type TimerResponse = {
  occurredAt: string | null;
  remainingMs: number | null;
  hours: number;
  helpline: string;
};

function isTimerResponse(value: unknown): value is TimerResponse {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (typeof record.occurredAt === "string" || record.occurredAt === null) &&
    (typeof record.remainingMs === "number" || record.remainingMs === null) &&
    typeof record.hours === "number" &&
    typeof record.helpline === "string";
}

function localInputValue(occurredAt: string | null): string {
  if (!occurredAt) return "";
  const date = new Date(occurredAt);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function LossReportTimer({
  caseId,
  initialOccurredAt,
  onChanged,
}: {
  caseId: string;
  initialOccurredAt: string | null;
  onChanged: () => void;
}) {
  const t = useTranslations("checks");
  const [timer, setTimer] = useState<TimerResponse | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<"timerFailed" | "timerInvalid" | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [occurredAtInput, setOccurredAtInput] = useState("");
  const [remainingMs, setRemainingMs] = useState<number | null>(null);
  const snapshot = useRef<{ remainingMs: number; receivedAt: number } | null>(null);
  const previousOccurredAt = useRef<string | null>(initialOccurredAt);
  const inputInitialized = useRef(false);
  const saving = useRef(false);
  const requestGeneration = useRef(0);

  const applyTimer = useCallback((body: TimerResponse) => {
    if (!inputInitialized.current || previousOccurredAt.current !== body.occurredAt) {
      if (previousOccurredAt.current !== body.occurredAt) onChanged();
      previousOccurredAt.current = body.occurredAt;
      setOccurredAtInput(localInputValue(body.occurredAt));
      inputInitialized.current = true;
    }
    setTimer(body);
    setLoaded(true);
    if (body.remainingMs !== null) {
      snapshot.current = { remainingMs: body.remainingMs, receivedAt: performance.now() };
      setRemainingMs(body.remainingMs);
    } else {
      snapshot.current = null;
      setRemainingMs(null);
    }
  }, [onChanged]);

  const refresh = useCallback(async () => {
    if (saving.current) return;
    const generation = requestGeneration.current;
    try {
      const response = await fetch(`/api/cases/${encodeURIComponent(caseId)}/loss-report`, {
        cache: "no-store",
      });
      if (generation !== requestGeneration.current || saving.current) return;
      if (!response.ok) {
        setError("timerFailed");
        return;
      }
      const body: unknown = await response.json();
      if (generation !== requestGeneration.current || saving.current) return;
      if (!isTimerResponse(body)) {
        setError("timerFailed");
        return;
      }
      applyTimer(body);
      setError(null);
    } catch {
      if (generation === requestGeneration.current && !saving.current) setError("timerFailed");
    }
  }, [applyTimer, caseId]);

  useEffect(() => {
    const initialFetch = window.setTimeout(() => void refresh(), 0);
    const poll = window.setInterval(() => void refresh(), 30_000);
    const ticker = window.setInterval(() => {
      const current = snapshot.current;
      if (current) {
        setRemainingMs(Math.max(0, current.remainingMs - (performance.now() - current.receivedAt)));
      }
    }, 1_000);
    return () => {
      window.clearTimeout(initialFetch);
      window.clearInterval(poll);
      window.clearInterval(ticker);
    };
  }, [refresh]);

  async function saveEventTime(clear = false) {
    const date = clear ? null : new Date(occurredAtInput);
    if (!clear && (!occurredAtInput || !date || !Number.isFinite(date.getTime()) || date.getTime() > Date.now())) {
      setError("timerInvalid");
      return;
    }
    if (saving.current) return;
    saving.current = true;
    requestGeneration.current += 1;
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/cases/${encodeURIComponent(caseId)}/loss-report`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ occurredAt: date?.toISOString() ?? null }),
      });
      if (!response.ok) {
        setError(response.status === 400 ? "timerInvalid" : "timerFailed");
        return;
      }
      const body: unknown = await response.json();
      if (!isTimerResponse(body)) {
        setError("timerFailed");
        return;
      }
      applyTimer(body);
    } catch {
      setError("timerFailed");
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  const active = Boolean(timer?.occurredAt);
  const totalMinutes = remainingMs === null ? null : Math.floor(remainingMs / 60_000);
  const hoursLeft = totalMinutes === null ? 0 : Math.floor(totalMinutes / 60);
  const minutesLeft = totalMinutes === null ? 0 : totalMinutes % 60;

  return (
    <section className="loss-report-timer">
      <h3>{t("timerTitle")}</h3>
      {!loaded ? (
        <p className="muted">{t("timerLoading")}</p>
      ) : active ? (
        remainingMs !== null && remainingMs > 0 ? (
          <p role="status">{t("timerRemaining", { hours: hoursLeft, minutes: minutesLeft })}</p>
        ) : (
          <p className="error" role="status">{t("timerExpired", { helpline: timer?.helpline ?? "14447" })}</p>
        )
      ) : (
        <p className="muted">{t("timerNotStarted")}</p>
      )}
      <label htmlFor="loss-occurred-at">{t("eventTimeLabel")}</label>
      <input id="loss-occurred-at" type="datetime-local" value={occurredAtInput}
        onChange={(event) => setOccurredAtInput(event.target.value)} disabled={!loaded || pending} />
      <p className="muted">{t("eventTimeHelp")}</p>
      <button type="button" onClick={() => void saveEventTime()} disabled={!loaded || pending}>
        {pending ? t("timerStarting") : t("startTimer")}
      </button>
      {active && <button type="button" className="button-secondary" onClick={() => void saveEventTime(true)} disabled={pending}>
        {t("clearEventTime")}
      </button>}
      <p className="muted">{t("timerDisclaimer", { hours: timer?.hours ?? 72 })}</p>
      {error && <p className="error" role="alert">{t(error)}</p>}
    </section>
  );
}
