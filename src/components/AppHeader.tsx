import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { LanguageSelector } from "@/components/LanguageSelector";
import { SignOutButton } from "@/components/SignOutButton";

export async function AppHeader() {
  const t = await getTranslations("common");

  return (
    <header className="topbar">
      <Link className="brand" href="/">
        <span className="brand-mark" aria-hidden="true">D</span>
        {t("brand")}
      </Link>
      <div className="row">
        <LanguageSelector />
        <SignOutButton />
      </div>
    </header>
  );
}
