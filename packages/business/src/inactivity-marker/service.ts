import { type DatabaseClient, db } from "@chatbotx.io/database/client"
import {
  type InactivityMarkerSettings,
  inactivityMarkerSettingsSchema,
} from "@chatbotx.io/database/partials"
import { inactivityMarkerModel } from "@chatbotx.io/database/schema"
import { BaseService } from "../base.service"

class InactivityMarkerService extends BaseService {
  async list({
    workspaceId,
    tx = db,
  }: {
    workspaceId: string
    tx?: DatabaseClient
  }): Promise<InactivityMarkerSettings[]> {
    return await tx.query.inactivityMarkerModel.findMany({
      where: { workspaceId },
      columns: {
        countryCode: true,
        mode: true,
        graySeconds: true,
        greenSeconds: true,
        yellowSeconds: true,
        redSeconds: true,
      },
      orderBy: { countryCode: "asc" },
    })
  }

  async save({
    workspaceId,
    settings,
    tx = db,
  }: {
    workspaceId: string
    settings: InactivityMarkerSettings
    tx?: DatabaseClient
  }): Promise<InactivityMarkerSettings> {
    const parsed = inactivityMarkerSettingsSchema.parse(settings)
    // One atomic upsert: concurrent saves cannot create duplicate country rows.
    const [saved] = await tx
      .insert(inactivityMarkerModel)
      .values({ workspaceId, ...parsed })
      .onConflictDoUpdate({
        target: [
          inactivityMarkerModel.workspaceId,
          inactivityMarkerModel.countryCode,
        ],
        set: parsed,
      })
      .returning({
        countryCode: inactivityMarkerModel.countryCode,
        mode: inactivityMarkerModel.mode,
        graySeconds: inactivityMarkerModel.graySeconds,
        greenSeconds: inactivityMarkerModel.greenSeconds,
        yellowSeconds: inactivityMarkerModel.yellowSeconds,
        redSeconds: inactivityMarkerModel.redSeconds,
      })
    if (!saved) {
      throw new Error("Inactivity marker was not persisted")
    }
    return saved
  }
}

export const inactivityMarkerService = new InactivityMarkerService()
