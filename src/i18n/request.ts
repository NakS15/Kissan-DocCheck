import { getRequestConfig } from "next-intl/server";
import { cookies } from "next/headers";

const supportedLocales = ["en", "hi", "mr"] as const;
type Locale = (typeof supportedLocales)[number];

export default getRequestConfig(async () => {
  const cookieStore = await cookies();
  const candidate = cookieStore.get("doccheck-locale")?.value;
  const locale: Locale = supportedLocales.includes(candidate as Locale) ? (candidate as Locale) : "en";

  return {
    locale,
    messages: (await import(`../../messages/${locale}.json`)).default,
  };
});
