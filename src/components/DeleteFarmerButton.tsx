"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

export function DeleteFarmerButton({ farmerId }: { farmerId: string }) {
  const t = useTranslations("caseDetail");
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const router = useRouter();

  async function remove() {
    if (!window.confirm(t("deleteConfirm"))) return;
    setPending(true);
    setFailed(false);
    try {
      const response = await fetch(`/api/farmers/${encodeURIComponent(farmerId)}`, { method: "DELETE" });
      if (!response.ok) {
        setFailed(true);
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <button type="button" className="danger" onClick={remove} disabled={pending}>
        {t("delete")}
      </button>
      {failed && <p className="error" role="alert">{t("deleteFailed")}</p>}
    </div>
  );
}
