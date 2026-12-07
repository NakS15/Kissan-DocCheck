"use client";

import { useState, useSyncExternalStore } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { useTranslations } from "next-intl";

const subscribeToHydration = () => () => {};
const clientHydrated = () => true;
const serverHydrated = () => false;

export function LoginForm() {
  const t = useTranslations("login");
  const common = useTranslations("common");
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const hydrated = useSyncExternalStore(subscribeToHydration, clientHydrated, serverHydrated);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setFailed(false);

    const form = new FormData(event.currentTarget);
    try {
      const result = await signIn("credentials", {
        email: form.get("email"),
        password: form.get("password"),
        redirect: false,
        redirectTo: "/",
      });
      if (result?.error) setFailed(true);
      else {
        router.replace("/");
        router.refresh();
      }
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="card stack" method="post" onSubmit={submit}>
      <label className="field">
        <span>{t("email")}</span>
        <input type="email" name="email" autoComplete="username" required maxLength={254} />
      </label>
      <label className="field">
        <span>{t("password")}</span>
        <input type="password" name="password" autoComplete="current-password" required maxLength={256} />
      </label>
      {failed && <p className="error" role="alert">{t("failed")}</p>}
      <button type="submit" disabled={!hydrated || pending}>{pending ? common("loading") : t("submit")}</button>
    </form>
  );
}
