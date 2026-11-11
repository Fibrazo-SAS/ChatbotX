import { getTranslations } from "next-intl/server"

export default async function AuthAuditForbidden() {
  const t = await getTranslations("auditoria")
  return <main className="p-6 font-semibold text-xl">{t("unauthorized")}</main>
}
