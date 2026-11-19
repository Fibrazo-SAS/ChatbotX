// @vitest-environment node
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const appManifestUrl = new URL("../package.json", import.meta.url)
const businessManifestUrl = new URL(
  "../../../packages/business/package.json",
  import.meta.url,
)
const appRequire = createRequire(appManifestUrl)
const businessRequire = createRequire(businessManifestUrl)
const appDir = path.dirname(fileURLToPath(appManifestUrl))
const businessDir = path.dirname(fileURLToPath(businessManifestUrl))

describe("native canvas externalization", () => {
  it("declares canvas in the app and resolves the same package as business", () => {
    const manifest = appRequire("./package.json")
    expect(manifest.dependencies["@napi-rs/canvas"]).toBeDefined()
    expect(appRequire.resolve("@napi-rs/canvas")).toBe(
      businessRequire.resolve("@napi-rs/canvas"),
    )
  })

  it("passes Next's app-root resolution check for external packages", async () => {
    const { resolveExternal } = appRequire("next/dist/build/handle-externals")
    const result = await resolveExternal(
      appDir,
      true,
      businessDir,
      "@napi-rs/canvas",
      false,
      () => (context: string, request: string) => {
        const requireFromContext = createRequire(
          path.join(context, "package.json"),
        )
        return Promise.resolve([requireFromContext.resolve(request), false])
      },
    )

    expect(result.res).toBe(businessRequire.resolve("@napi-rs/canvas"))
    expect(result.isEsm).toBe(false)
  })

  it("loads the native binding and renders a PNG without a loader", () => {
    const { createCanvas } = appRequire("@napi-rs/canvas")
    const png: Buffer = createCanvas(1, 1).toBuffer("image/png")

    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a")
    expect(png.readUInt32BE(16)).toBe(1)
    expect(png.readUInt32BE(20)).toBe(1)
  })
})
