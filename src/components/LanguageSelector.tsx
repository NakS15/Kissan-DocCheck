"use client";

import { useLocale, useTranslations } from "next-intl";

export function LanguageSelector() {
  const locale = useLocale();
  const t = useTranslations("common");

  function changeLocale(nextLocale: string) {
    document.cookie = `doccheck-locale=${encodeURIComponent(nextLocale)}; Path=/; Max-Age=31536000; SameSite=Lax`;
    window.location.reload();
  }

  return (
    <label className="language">
      <span className="sr-only">{t("language")}</span>
      <select value={locale} onChange={(event) => changeLocale(event.target.value)} aria-label={t("language")}>
        <option value="en">{t("english")}</option>
        <option value="hi">{t("hindi")}</option>
        <option value="mr">{t("marathi")}</option>
      </select>
    </label>
  );
}
