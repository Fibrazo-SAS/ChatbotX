# Global variables (Variables globales)

Workspace-wide values available to flows, triggers, messages and JavaScript.
Stored in the `BotField` table — the UI calls them **Variables globales**; older
code and docs may still say "Account Fields" or "bot field".

## Name rules

- **Always uppercase.** The name is stored uppercase (`CONFIGURACION`), enforced
  by a database CHECK constraint (`BotField_name_uppercase_check`) and by
  `normalizeGlobalVariableName` on every write path.
- **Unique per workspace.** One name, one variable, regardless of type: the
  unique index `BotField_workspaceId_name_key` prevents `CONFIGURACION` from
  existing twice as `shortText` and `json`.
- **No overlap with contact fields.** A global variable may not use the name of
  a `CustomField` in the same workspace, and vice versa. Compared
  case-insensitively and enforced in `BotFieldService.assertGlobalNameAvailable`
  and `CustomFieldService.assertNoGlobalVariableClash`. The database cannot
  enforce a cross-table rule without a trigger, so the service is the guard.
- Uppercase also makes a global structurally unable to shadow a system field:
  `first_name`, `email`, `phone`, … are lowercase by definition.

Legacy rows created before this convention are renamed to uppercase by the
`20261111205120_global_variables_json_uppercase` migration. References keep
working: lookups and message rendering match names case-insensitively, and
flows reference globals by the `bot_field:<id>` token.

## Types

Standard field types plus **`json`**, available for both global variables and
contact fields (`customFieldType` enum).

JSON values:

- Must parse; blank means "unset", same as `number`.
- Are stored canonically (`JSON.stringify(JSON.parse(value))`), so equality
  filters on the stored text stay predictable.
- Are capped at 64 KB (`CUSTOM_FIELD_JSON_MAX_BYTES`), measured in UTF-8 bytes.
- Rejections are explicit: the error names the parser problem or the byte
  overage instead of a generic failure.

## Using a global variable

In message text and templates, by name (case-insensitive):

```
Hola, {{CONFIGURACION}}
```

In an Execute JavaScript step, by name — the value arrives typed, so a `json`
variable is a real object:

```js
const { saludo, limite } = {{CONFIGURACION}};
return activo ? `${saludo}: ${limite}` : "no disponible";
```

The step's variable picker inserts the **name** for a global variable
(`{{CONFIGURACION}}`). A legacy row still in lowercase keeps inserting
`{{bot_field:<id>}}` until the rename migration runs, and pre-existing
`{{bot_field:<id>}}` tokens in saved flows keep resolving.

Resolution order is custom/synthetic fields first, then globals by name. Since
new collisions are prevented at write time, a name match is unambiguous;
legacy data keeps its historical precedence.
