# Panel de contacto Sysbrazo (ticket #15467)

Panel que se muestra en la conversación del inbox (contacts) cuando el
contacto tiene el campo personalizado `document_id`: muestra identidad,
contacto con validaciones, servicios (9 variantes de estado), estado ONU/CPE
y link "Ir a Sysbrazo".

- SDD: `spec/feature/15467/`
- Tickets relacionados (fuera de este panel): Autodiagnóstico y Tickets
  (#15466), Notas (#15465), Multimedia (#15468).
- Fase 2 (fuera de v1): captura manual del documento por el asesor.

## Contexto confirmado de 24 horas

El `document_id` es el punto de entrada, no una autorización permanente del
contacto. Cuando el flujo lo guarda y el lookup de Sysbrazo confirma el cliente,
ChatbotX persiste un `ConversationSysbrazoClientContext` para **esa
conversación**, con `documentId`, `sysbrazoClientId`, `activatedAt` y
`expiresAt`.

- El contexto vence 24 h después de la confirmación.
- Cada mensaje entrante del cliente lo renueva 24 h desde ese mensaje.
- Mientras esté activo, el panel resuelve el cliente con el documento del
  contexto; no vuelve a pedir el documento al cliente aunque se cierre y abra
  el panel.
- Si vence por inactividad, el estado es `expired` y un nuevo flujo de
  documento debe confirmar otro contexto. Nunca se reutiliza una conversación
  anterior ni se infiere un contexto desde el historial del contacto.
- Sin contexto activo, la **card de cliente** responde `expired`/`missing` y no
  resuelve identidad ni servicios. Si el flujo guarda el campo mientras el chat
  está abierto, `contactCustomFieldChanged` actualiza la UI sin recargar la
  página.
- Los bloques de soporte (Tickets, Notas, Autodiagnóstico, Multimedia y reenvío
  de validación) resuelven el cliente desde el **contexto confirmado de la
  conversación**, no desde el `document_id` del contacto. Cada llamada envía
  `expectedIdentityVersion`; si el contexto cambió o venció responde conflicto
  y la UI descarta el resultado.
- Si una identificación nueva no encuentra al cliente, el contexto anterior se
  conserva: el panel sigue mostrando al cliente previo y el error se ancla al
  campo consultado (`Número de documento` o Gaiia ID). Es la regla de
  "Consultar otro cliente" (#15956).

## Identidad, versión y concurrencia

- `identityVersion` (UUID) se renueva en cada activación confirmada y **no**
  cambia con la renovación de 24 h. Permite distinguir A→B→A y descartar
  respuestas tardías de un cliente reemplazado.
- `ConversationSysbrazoIdentificationIntent` guarda una intención durable por
  conversación. `reserveIdentification` rota el token y borra el contexto
  anterior en la misma transacción; `completeIdentification` solo activa si el
  token sigue vigente y lo consume al completar. El endpoint de confirmación
  reserva **después** de que el lookup encontró y validó al cliente, de modo que
  un documento o Gaiia inexistente no borra la identidad vigente.
- `withIdentityLock` (Redis, clave por workspace/conversación) serializa
  reservas, confirmaciones y escrituras del panel. No se mantiene durante HTTP
  externo: el efecto remoto no es atómico con la base.
- La renovación por mensaje ocurre solo para un mensaje entrante **nuevo** del
  contacto; salientes, duplicados e históricos no la extienden.

Implementación: `ConversationSysbrazoClientContext` y
`ConversationSysbrazoIdentificationIntent` en
`packages/database/src/schema/sysbrazo-client-multimedia.ts`, activación y
reservas en `sysbrazoClientMultimediaService`, renovación en `refreshContext`
desde `received-message.ts`, y lectura del panel en
`getSysbrazoClientForConversation`.

## Origen de datos y credenciales

- **Endpoint de datos del cliente:** `GET {base}/api/botmaker/client/by-document?document_id={doc}&botmaker=1`
  (payload completo: identidad, contacto, validaciones, balance, TV boxes,
  instalaciones, addons).
- **Endpoint de ONU/CPE:** `GET {base}/api/krill/cpe-onu-status/{clientId}` —
  el mismo que consume el `CpeTechnicalStatus` de Sysbrazo. `?force=1` salta
  la cache de 1 h (botón "Refrescar" del panel). `404`/`500` → "Sin
  información" (normalizado a null).
- **Cabeceras (Authorization):** se leen **solo del paso `callApi` del flujo
  publicado** (fuente única de credenciales — no viven en `.env` ni en
  código). Implementación: `get-sysbrazo-client.query.ts`
  (`findSysbrazoCallApiConfig`, scan recursivo de `data.details.steps`).

## Variable global fija `SYSBRAZO_CLIENT_API_URL`

La URL base sale de **una variable global con nombre FIJO**; el **valor
cambia por entorno**:

```
SYSBRAZO_CLIENT_API_URL =
  {{LOCAL_URL}}/api/botmaker/client/by-document?document_id={{document_id}}&botmaker=1
```

- `{{LOCAL_URL}}` → otra variable global (por entorno: dev/prod/ngrok local;
  un script puede actualizarla solo cuando cambia el túnel).
- `{{document_id}}` → el documento del contacto.
- El panel resuelve los tokens **encadenados** (variables dentro de
  variables). Si el valor es solo la base (`https://...`), completa el path.
- **Fallback:** si la variable no tiene valor, el panel usa la URL del nodo
  `callApi` del flujo. Si quedan tokens sin resolver, error claro.
- **Creación automática (no manual):**
  - Workspaces nuevos: `WorkspaceService.ensureSysbrazoClientApiUrlVariable`
    inserta la fila (idempotente `ON CONFLICT DO NOTHING` — nunca pisa una
    existente ni su valor).
  - Workspaces existentes: migración
    `drizzle/20261020000000_seed_sysbrazo_client_api_url_variable` la
    backfillea al desplegar.
  - Lo único manual es **ponerle el valor** en "Variables globales".

> ⚠️ El flujo (worker) resuelve variables en **una sola pasada**: el nodo
> `callApi` del flujo debe usar la URL "aplanada" (`{{LOCAL_URL}}/api/...`),
> no `{{SYSBRAZO_CLIENT_API_URL}}` anidada.

## Contrato (schema zod real)

`apps/builder/src/features/contacts/schema/sysbrazo-client.ts` — camelCase
real de Sysbrazo: `primary_phone`, `primary_phone_validated`, `alt_phone*`,
`balance` (`dateToExpire` en formato `d-m-y H:i:s`), `tv_boxes` (serial,
model, status), `installation_status`, `addon_subscriptions` (estado y saldo
propios). La ONU (`sysbrazoOnuStatusSchema`) viaja por su propio endpoint:
`state` (up/down/los), `registrationStates`, potencias con `status`,
`uptime`, `olt`, `board`, `port`, `connectedDevices`, `lastDownTime`.

- Teléfonos formato 3-3-4; documento con separador de miles y short-code
  (CC/CE/TI/PA…); iniciales del avatar derivadas de `full_name`.
- "Última sesión" = `last_interaction` de ChatbotX (no de Sysbrazo).

## Identificación por país (#15956)

El formulario manual recibe el país ISO resuelto del contacto (código guardado
o prefijo telefónico). Para `AR` muestra DNI, CUIT, CUIL y Pasaporte; para los
demás países conserva los tipos anteriores. DNI acepta el formato numérico
existente; CUIT/CUIL pueden ingresarse con guiones (por ejemplo
`20-12345678-3`), que se eliminan antes del lookup. La normalización especial
solo se aplica a esos tres tipos argentinos.

El Gaiia ID conserva el contrato común: solo dígitos y lookup por el endpoint
verificado existente. El tipo de documento sigue siendo una clasificación de
validación en ChatbotX; el endpoint de Sysbrazo recibe el número normalizado.

## Bloque Servicios — 9 variantes

| # | Estado | Cómo se muestra |
|---|--------|-----------------|
| 1 | Salida | Sub-header SALIDA + píldora A DESINSTALAR + "Retiro de equipos pendiente" |
| 2 | TV Box perdido | Píldora PERDIDO + "Equipo no recuperado" |
| 3 | Suspendido con TV Box | ✕ SUSPENDIDO + grilla hace X / DESDE + boxes |
| 4/5 | Addon suspendido/por vencer | Fila de addon con saldo propio |
| 6 | Por vencer | ✓ ACTIVO + tiempo restante ámbar |
| 7/8 | Activos | ✓ ACTIVO + TIEMPO RESTANTE / FECHA DE CORTE |
| 9 | Instalación en curso | Píldora A DESIGNAR CUADRILLA |
| — | Lead | LEAD · PENDIENTE VALIDACIÓN · Sin servicio contratado |

Helpers: `apps/builder/src/features/contacts/sysbrazo-panel/format.ts`
(`resolveInternetServiceState`, `resolveAddonState`, `formatIsoDisplay`,
`daysSince`, etc.).

### Fecha de corte y tiempo restante

El origen es `sysbrazo.internet_balances.expiration_date` de la instalación
seleccionada. En Sysbrazo, `Client::getInternetBalanceInfo()` devuelve
`dateToExpire` (`d-m-y H:i:s`) y `timeRemainingLabel`; el mismo método alimenta
la card Estado de Cuenta en `ClientController::editInstallation`.
`BotmakerClientProfileBuilder` debe incluir ese resultado como `balance` en
los lookups por documento y Gaiia. Omitirlo no rompe el schema tolerante de
ChatbotX: el servicio puede aparecer Activo y ambos campos quedan «Sin dato».

Servicios muestra la fecha recibida con formato `YYYY/MM/DD HH:mm` y conserva
el tiempo restante calculado por Sysbrazo, incluidos días, horas y minutos. Ese
texto llega en español desde Sysbrazo y se muestra tal cual; no se vuelve a
traducir en el builder.
No deriva una fecha desde el estado Activo. Si falta el balance o su fecha,
mantiene «Sin dato» para la fecha de corte. La card de Sysbrazo redondea su
fecha visible hacia la siguiente media hora; el panel conserva la precisión
del contrato actual, sin cambiar esa regla.

Prueba de consumo:
`apps/builder/__tests__/sysbrazo-services-balance.test.tsx` recorre lookup,
schema y Servicios con respuestas simuladas; no consulta APIs ni bases reales.

## ONU/CPE

`onu-block.tsx`: sección «Estado ONU» (#15923) ubicada entre Autodiagnóstico
y Tickets, colapsable como el resto vía `PanelSection`. Carga asíncrona
(segunda llamada al endpoint Krill) con skeleton propio; botón de refresco
icon-only en la cabecera → `force=1`. El estado UP/DOWN/LOS es una etiqueta
en la cabecera (UP en verde), no un banner en el cuerpo; grilla de tres
columnas con las métricas centradas (RX Power (DN), RX Power (UP), TX Power
(UP), Uptime, OLT, Puerto, Board, Equipos conectados) y las tres potencias en
verde; con la ONU caída, tags de `registrationStates` y diagnóstico offline
(OLT/Puerto/Board/Última caída).

## UI del panel

- Identidad siempre visible; Contacto desplegado por defecto; Servicios y
  ONU contraídos con transición suave (recipe Base UI en `globals.css`,
  scoped `.sysbrazo-panel`).
- Estados de carga/error/no-registrado con skeletons en los 4 idiomas
  (`sysbrazoPanel` en `apps/builder/messages/*.json`).
- Debajo del panel Sysbrazo, `ContactInboxPanel`
  (`apps/builder/src/features/contacts/contact-inbox-panel.tsx`) apila el
  «Contacto» nativo (campos y custom fields), Notas y el acordeón de
  Cupones/Citas/Tags/Secuencias. Desde #15923 el bloque «Contacto» también es
  un `AccordionItem` —abierto por defecto, con chevron— y no un `<h3>` fijo.

## Realtime

`customFieldChanged` (business → `broadcastToWorkspaceParty`) →
`contactCustomFieldChanged` (partykit) → `ChatRealtime` → store →
`ContactInboxPanel` re-consulta el contacto → el panel aparece/actualiza sin
F5. Detalles: `packages/partysocket-config/src/schemas.ts`,
`packages/business/src/contact-custom-field/service.ts`.

## Deploy / operación

1. `db:migrate` crea la variable para workspaces existentes (idempotente).
2. En cada entorno: poner el **valor** de `SYSBRAZO_CLIENT_API_URL` (o de la
   variable que referencie, p.ej. `LOCAL_URL`) en "Variables globales".
3. El flujo publicado debe tener el paso `callApi` con la URL aplanada y la
   cabecera `Authorization` de Sysbrazo.
4. Cambio de entorno = cambiar el valor de la variable, nada más.

## Verificación

- Tests: `contacts/__tests__/get-sysbrazo-client.query.test.ts` (URL fija +
  anidados + fallbacks + ONU), `sysbrazo-panel/__tests__/format.test.ts`,
  `contacts/__tests__/sysbrazo-config.test.ts` (92/92 builder).
- Business: 1621/1621 (incluye workspace create → variable automática).
- Sysbrazo: `tests/Unit/KrillControllerPowerStatusTest.php` (14/14).
