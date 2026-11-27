import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@chatbotx.io/ui/components/ui/card"
import { getTranslations } from "next-intl/server"

export async function ChatWaitingTimeInfo() {
  const t = await getTranslations("chatSettings")

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t("waitingTime.title")}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="list-decimal space-y-2 ps-5 text-sm">
          <li>{t("waitingTime.start")}</li>
          <li>{t("waitingTime.measure")}</li>
          <li>{t("waitingTime.reset")}</li>
          <li>{t("waitingTime.colors")}</li>
        </ol>
      </CardContent>
    </Card>
  )
}

export async function ChatTimeFormatInfo() {
  const t = await getTranslations("chatSettings")

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t("timeFormat.title")}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="list-disc space-y-2 ps-5 text-sm">
          <li>
            <bdi dir="ltr">0:09</bdi> — {t("timeFormat.underHour")}
          </li>
          <li>
            <bdi dir="ltr">12:04</bdi> — {t("timeFormat.underHour")}
          </li>
          <li>
            <bdi dir="ltr">1:05:20</bdi> — {t("timeFormat.overHour")}
          </li>
          <li>
            <bdi dir="ltr">{t("timeFormat.dayExample")}</bdi> —{" "}
            {t("timeFormat.overDay")}
          </li>
        </ul>
      </CardContent>
    </Card>
  )
}
