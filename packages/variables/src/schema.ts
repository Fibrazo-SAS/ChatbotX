import type { CustomFieldType } from "@chatbotx.io/database/partials"
import type {
  ContactInboxModel,
  ContactModel,
  ConversationModel,
  WorkspaceModel,
} from "@chatbotx.io/database/types"

export type ContactCustomFieldValue = {
  key: string
  type: CustomFieldType
  value: string
  description: string
}

export type BotFieldValue = {
  type: CustomFieldType
  value: string | null
}

export type ContactVariableContext = {
  contact: ContactModel
  contactInbox: ContactInboxModel | null
  conversation?: ConversationModel | null
  appointmentId?: string
  workspace: WorkspaceModel | null
}

export type ReplaceVariableProps = ContactVariableContext & {
  customFieldsMap: Map<string, ContactCustomFieldValue>
  /**
   * Workspace-level Account Fields (Bot Fields), keyed by id — matches the
   * `bot_field:<id>` reference token (see `@chatbotx.io/flow-config`'s
   * `parseFieldReference`). Optional so the many test fixtures and call
   * sites built before Account Fields existed keep type-checking; a missing
   * map simply means no `bot_field:` tokens resolve, same as an empty one.
   * `contactVariableService.getAll` always populates it in production.
   */
  botFieldsMap?: Map<string, BotFieldValue>
  /**
   * The same Account Fields keyed by name, so a `{{name}}` placeholder can
   * resolve a global variable directly by its name (no `bot_field:<id>` token
   * needed). Custom fields always win on a name collision: the name-keyed
   * resolver is ordered after the custom-field resolver, so a contact field
   * and a global variable sharing a name resolve to the contact field.
   */
  botFieldsByNameMap?: Map<string, BotFieldValue>
  /**
   * The same map keyed by trimmed lowercase name. Global variable names are
   * stored uppercase, so this is what lets `{{configuracion}}` keep resolving
   * after the uppercase convention was introduced. Optional for the same
   * reason as `botFieldsMap`.
   */
  botFieldsByNameLowerMap?: Map<string, BotFieldValue>
}
