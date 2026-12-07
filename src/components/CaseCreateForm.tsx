"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

export function CaseCreateForm() {
  const t = useTranslations("caseForm");
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setFailed(false);
    const form = new FormData(event.currentTarget);

    try {
      const response = await fetch("/api/cases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: form.get("displayName"),
          village: form.get("village"),
          season: form.get("season"),
          seasonYear: Number(form.get("seasonYear")),
          consent: form.get("consent") === "on",
        }),
      });
      if (!response.ok) {
        setFailed(true);
        return;
      }
      const payload: unknown = await response.json();
      if (
        typeof payload === "object" &&
        payload !== null &&
        "case" in payload &&
        typeof payload.case === "object" &&
        payload.case !== null &&
        "id" in payload.case &&
        typeof payload.case.id === "string"
      ) {
        router.push(`/cases/${encodeURIComponent(payload.case.id)}`);
        return;
      }
      setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="card stack" onSubmit={submit}>
      <label className="field">
        <span>{t("farmerName")}</span>
        <input name="displayName" required maxLength={300} autoComplete="off" />
      </label>
      <label className="field">
        <span>{t("village")}</span>
        <input name="village" required maxLength={150} autoComplete="off" />
      </label>
      <label className="field">
        <span>{t("season")}</span>
        <select name="season" defaultValue="KHARIF">
          <option value="KHARIF">{t("kharif")}</option>
          <option value="RABI">{t("rabi")}</option>
          <option value="SUMMER">{t("summer")}</option>
        </select>
      </label>
      <label className="field">
        <span>{t("year")}</span>
        <input name="seasonYear" type="number" min="2016" max="2100" defaultValue={new Date().getFullYear()} required />
      </label>
      <label className="consent">
        <input type="checkbox" name="consent" required />
        <span>{t("consent")}</span>
      </label>
      {failed && <p className="error" role="alert">{t("failed")}</p>}
      <button type="submit" disabled={pending}>{t("submit")}</button>
    </form>
  );
}
