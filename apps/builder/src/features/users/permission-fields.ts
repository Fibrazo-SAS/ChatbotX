/**
 * Permission fields rendered by the /admin/users editors (dialog and detail
 * page). Kept in one place so both stay in sync — adding a key here flows to
 * every editor automatically.
 */
export const PERMISSION_FIELDS = [
  "analytics",
  "flows",
  "contacts",
  "onlyAssignedContacts",
  "emailAndPhone",
  "broadcast",
  "ecommerce",
  // Variables globales (#15466): ver / gestionar, explícitos y separados.
  "viewBotFields",
  "manageBotFields",
  // Respuestas rápidas (#15858): gestionar las creadas por otros.
  "manageSavedReplies",
] as const

/**
 * Sysbrazo client-panel permissions (#15466/#15468): notes, multimedia and
 * the network auto-diagnostic, all shown in the contact panel. Editable,
 * super admin only.
 */
export const SYSBRAZO_PANEL_PERMISSION_FIELDS = [
  // Permiso operativo del panel Sysbrazo: ejecutar autodiagnósticos.
  "runAutodiagnostic",
  "viewClientNotes",
  "viewClientMultimedia",
  "manageClientMultimedia",
  "viewDeletedClientMultimedia",
  "permanentlyDeleteClientMultimedia",
] as const
