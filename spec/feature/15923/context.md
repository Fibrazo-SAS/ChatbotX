# Context: Contact panel and Servicios balance (#15923)

## Summary

R1 (collapsible Contacto) and R2 (Estado ONU) were already in the working tree
when R4 started. R4 fixes the Servicios card reporting no cutoff date and no
remaining time for an active client. The cause was upstream: Sysbrazo stopped
including `balance` in the `botmaker/client` payload, while ChatbotX still reads
`balance.dateToExpire` and `balance.timeRemainingLabel`.

R3 (Autodiagnóstico run action) remains open on the authorization decision and is
not part of this iteration.

## R4: what changed and why

Sysbrazo renders its Estado de Cuenta card from `creditInfo`, built in
`ClientController::editInstallation`. That controller calls
`Client::getInternetBalanceInfo()`, which reads
`sysbrazo.internet_balances.expiration_date` of the selected installation and
formats the remaining time with `RemainingBalanceTimeFormatter`.

`BotmakerClientProfileBuilder::build` — shared by the `by-document` and `by-gaiia`
endpoints — did not include that value. `Client::getInternetBalanceInfo()` already
returns everything ChatbotX needs, so the fix is one key in the shared builder.

ChatbotX needed no rendering change: the panel already reads
`balance.timeRemainingLabel` and `balance.dateToExpire`, formats the cutoff as
`YYYY/MM/DD HH:mm`, and falls back to `Sin dato` only when the payload has no
value.

The remaining-time label is shown as Sysbrazo calculates it, including hour and
minute units. ChatbotX does not recalculate it from the cutoff, which avoids
drift between the two products. The Sysbrazo card rounds its visible cutoff up to
the next half hour; the bot payload keeps the exact timestamp, so the panel shows
`13:00` where the card shows `1:00 pm` for the same instant.

## Files changed

### Sysbrazo

- `app/Services/Botmaker/BotmakerClientProfileBuilder.php`: new `balance` key from
  `$client->getInternetBalanceInfo()`. `country` joins the existing `loadMissing`
  list because that method reads the country time zone.
- `tests/Feature/Api/ClientsTest.php`: the `by-document` success test creates an
  `InternetBalance` 55 days ahead and asserts `valueRemaining`,
  `timeRemainingLabel` and the `d-m-y H:i:s` shape of `dateToExpire`.

### ChatbotX

- `apps/builder/__tests__/sysbrazo-services-balance.test.tsx` (new): mocked
  upstream through the real document and Gaiia lookups, the Zod schema and
  `ServicesBlock`. Covers the 55-day example, a 7-day installation balance, hour
  and minute labels, a missing balance with an ACTIVE status, a balance without
  expiration date, and the suspended branch.
- `docs/context/feature/contact-sysbrazo-panel.md`: data source and display rules.
- `spec/feature/15923/{spec,plan,task}.md`: R4 requirement, plan and checklist.

No database change, migration, contract rename or i18n key was added.

## Verification

| Gate | Command | Result |
| --- | --- | --- |
| Sysbrazo syntax | `docker exec sysbrazo-app php -l` on both files | no syntax errors |
| Sysbrazo formatting | `vendor/bin/pint --test` on both files | pass |
| Builder focused tests | `vitest run __tests__/sysbrazo-services-balance.test.tsx` | 8/8 |
| Builder related tests | the new file plus ONU, identification panel, query, schema and format suites | 81/81 |
| Builder full suite | `pnpm --filter builder test` | 397 files, 2604 tests |
| Builder types | `pnpm --filter builder check-types` | pass |
| Builder formatting | `ultracite check` on the new test | clean |
| i18n | `pnpm --filter builder lint` | no missing or invalid keys |
| Coverage | `vitest run --coverage` | 25.12% lines, 17.89% functions, below the 80% preset threshold |

The coverage failure is structural: the preset includes all of
`apps/builder/src` (pages, routers, middlewares) and CI runs `turbo run test`
without `--coverage`, so this workspace has never met the global threshold. R4
adds no production lines to the builder, and the new test exercises an already
imported component, so the numbers cannot regress from this change. The threshold
was not bypassed with `VITEST_SKIP_COVERAGE_THRESHOLDS`.

Not run: the Sysbrazo Pest case in `ClientsTest.php`. That suite runs inside
`sysbrazo-app` against the shared `qgisdb` database with `DatabaseTransactions`
and `QUEUE_CONNECTION=sync`, so client factories can execute observers and
dispatched jobs against real integrations. Running it needs explicit approval for
that target.

## Local data check

Read-only query against the local `qgisdb` for document `350349712` (client
84091) returns `dateToExpire: "03-07-26 16:28:28"` and `timeRemainingLabel:
"0 días"` with `internet_status: ACTIVE`. The local row is expired, unlike the
reporting environment's 2027 cutoff, but it confirms the method produces the
fields the panel was missing. With the payload fix the panel shows `0 días` and
`2026/07/03 16:28` instead of `Sin dato`.

## How to test

Automated:

```bash
pnpm --filter builder exec vitest run __tests__/sysbrazo-services-balance.test.tsx
pnpm --filter builder check-types
```

Sysbrazo, after approving the DB target:

```bash
docker exec sysbrazo-app vendor/bin/pest tests/Feature/Api/ClientsTest.php \
  --filter="returns client data with internet status by gaiia"
```

Manual QA, after deploying Sysbrazo with the restored field:

1. Open a conversation whose contact resolves to a client with
   `sysbrazo.internet_balances.expiration_date` in the future.
2. Confirm Servicios shows the same cutoff instant as the Estado de Cuenta card
   and the same remaining-time label.
3. Confirm the ONU/CPE and Autodiagnóstico sections behave as before.
4. Open a client without an internet balance row. Servicios must show `Sin dato`
   for both fields, never an invented cutoff.

Logs: `api.client.get_client_by_document_id.response` in Sysbrazo includes the
response body, so the `balance` key can be confirmed in a deployed environment.

## Next steps

- Resolve R3 (Autodiagnóstico authorization) before closing the ticket.
- Deploy the Sysbrazo change before expecting the panel to show cutoff data.
- Decide whether the panel should round the cutoff to the half hour like the
  backoffice card. Not changed here to keep one timestamp contract.
