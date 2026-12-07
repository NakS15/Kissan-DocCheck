import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { auth } from "@/auth";
import { LoginForm } from "@/components/LoginForm";
import { LanguageSelector } from "@/components/LanguageSelector";

export default async function LoginPage() {
  const session = await auth();
  if (session?.user?.id) redirect("/");
  const t = await getTranslations("login");
  const common = await getTranslations("common");
  const home = await getTranslations("home");
  const detail = await getTranslations("caseDetail");

  return (
    <main className="page">
      <header className="topbar">
        <span className="brand"><span className="brand-mark" aria-hidden="true">D</span>{common("brand")}</span>
        <LanguageSelector />
      </header>
      <div className="login-layout">
        <section className="login-intro">
          <span className="eyebrow">{t("workspace")}</span>
          <h1>{home("subtitle")}</h1>
          <p>{t("intro")}</p>
          <p className="login-disclaimer">{detail("disclaimer")}</p>
        </section>
        <section className="login-panel">
          <span className="eyebrow">{t("workspace")}</span>
          <h2>{t("title")}</h2>
          <p className="muted">{t("accountNote")}</p>
          <LoginForm />
        </section>
      </div>
    </main>
  );
}
