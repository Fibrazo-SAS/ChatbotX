import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { OnuBlock } from "../src/features/contacts/sysbrazo-panel/onu-block"

vi.mock("next-intl", () => ({
  useLocale: () => "es",
  useTranslations: () => (key: string) => key,
}))

const onlineOnu = {
  state: "up",
  lastDownTime: null,
  registrationStates: [],
  rxPower: { value: "-19.03 dBm", status: "ok" as const },
  upstreamPower: { value: "-23.38 dBm", status: "ok" as const },
  txPower: { value: "2.06 dBm", status: "ok" as const },
  uptime: "1h 12m",
  olt: "LAG-OLT01",
  port: 15,
  board: 11,
  connectedDevices: 0,
}

describe("Sysbrazo ONU block (#15923)", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement("div")
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  const renderBlock = async (
    props: Parameters<typeof OnuBlock>[0],
  ): Promise<void> => {
    await act(async () => {
      root.render(<OnuBlock {...props} />)
      await Promise.resolve()
    })
  }

  const text = () => container.textContent ?? ""

  test("muestra el estado como etiqueta en la cabecera, no en el cuerpo", async () => {
    await renderBlock({ onu: onlineOnu, onRefresh: () => undefined })

    expect(text()).toContain("onu.title")
    expect(text()).toContain("onu.stateUp")
    // El banner grande de estado se retiró: nunca aparece el contador duplicado
    // dentro del contenido (el pill vive una sola vez, en la cabecera).
    expect(text().match(/onu\.stateUp/g)).toHaveLength(1)
  })

  test("el refresco icon-only dispara onRefresh", async () => {
    const onRefresh = vi.fn()
    await renderBlock({ onu: onlineOnu, onRefresh })

    const button = container.querySelector(
      'button[aria-label="onu.refresh"]',
    ) as HTMLButtonElement | null
    expect(button).not.toBeNull()

    await act(async () => {
      button?.click()
      await Promise.resolve()
    })
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  test("la grilla es de tres columnas y pinta las potencias en verde", async () => {
    await renderBlock({ onu: onlineOnu })

    const trigger = container.querySelector(
      'button[class*="text-start"]',
    ) as HTMLButtonElement | null
    await act(async () => {
      trigger?.click()
      await Promise.resolve()
    })

    const grid = container.querySelector(".grid.grid-cols-3")
    expect(grid).not.toBeNull()

    for (const label of [
      "onu.rxDown",
      "onu.rxUp",
      "onu.txUp",
      "onu.uptimeLabel",
      "onu.oltLabel",
      "onu.portLabel",
      "onu.boardLabel",
      "onu.connectedDevicesLabel",
    ]) {
      expect(text()).toContain(label)
    }

    for (const value of ["-19.03 dBm", "-23.38 dBm", "2.06 dBm"]) {
      const cell = Array.from(container.querySelectorAll("span")).find(
        (node) => node.textContent === value,
      )
      expect(cell?.className).toContain("text-primary")
    }
    expect(text()).toContain("LAG-OLT01")
  })

  test("con la ONU caída muestra los tags de registro y el diagnóstico offline", async () => {
    await renderBlock({
      onu: {
        ...onlineOnu,
        state: "los",
        registrationStates: ["LOS"],
        lastDownTime: "2026-11-11 21:44:00",
      },
    })

    const trigger = container.querySelector(
      'button[class*="text-start"]',
    ) as HTMLButtonElement | null
    await act(async () => {
      trigger?.click()
      await Promise.resolve()
    })

    expect(text()).toContain("onu.stateLos")
    expect(text()).toContain("LOS")
    expect(text()).toContain("onu.lastDownLabel")
  })

  test("sin datos muestra el mensaje de no informacion", async () => {
    await renderBlock({ onu: null, onRefresh: () => undefined })

    const trigger = container.querySelector(
      'button[class*="text-start"]',
    ) as HTMLButtonElement | null
    await act(async () => {
      trigger?.click()
      await Promise.resolve()
    })

    expect(text()).toContain("onu.stateUnknown")
    expect(text()).toContain("onu.noData")
  })
})
