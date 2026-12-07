import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AppHeader } from "@/components/AppHeader";
import { CaseCreateForm } from "@/components/CaseCreateForm";
import { AuthenticationError, requireActor } from "@/lib/auth/requireActor";

export default async function NewCasePage() {
  try {
    const actor = await requireActor();
    if (actor.role === "farmer") redirect("/");
  } catch (error) {
    if (error instanceof AuthenticationError) redirect("/login");
    throw error;
  }
  const t = await getTranslations("caseForm");

  return (
    <main className="page">
      <AppHeader />
      <p><Link href="/">{t("back")}</Link></p>
      <h1>{t("title")}</h1>
      <CaseCreateForm />
    </main>
  );
}
