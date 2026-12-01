# PA2 (Patrimônio a Dois): agent guide

Local-first personal finance app (monthly cash flow, investments, net worth) for a couple.
It replaces the Google Sheets workbook `Contas.xlsx`. No backend: all data lives in the
device's IndexedDB, and the two devices sync by exchanging a JSON backup file (Google Drive).

UI text is Brazilian Portuguese. Code, comments, docs and commits are English.

## Quick reference

| Task | Command |
|---|---|
| Install | `npm install` |
| Dev server | `npm run dev` (http://localhost:5173) |
| Tests | `npm test` (Vitest, `src/utils/calculations.test.ts`) |
| Type check | `npx tsc --noEmit` |
| PWA build | `npm run build` (output `dist/`, with service worker) |
| Single-file build | `npm run build:html` (output `dist-html/index.html`, runs from `file://`, no service worker) |
| Re-migrate the workbook | `python scripts/migrate_xlsx_to_json.py Contas.xlsx contas_db.json migration_report.md` (needs `openpyxl`) |

Definition of done for any change: `npx tsc --noEmit` clean, `npm test` green, `npm run build` succeeds.

## Stack

React 18, TypeScript (strict), Vite 5, Tailwind 3, Dexie 4 (IndexedDB) with `dexie-react-hooks`,
Recharts 2, lucide-react, vite-plugin-pwa, vite-plugin-singlefile, Vitest 2.
Target `ES2020` (no `Array.prototype.at`, use `slice(-1)[0]`).

## Layout

```
Contas.xlsx                      source workbook (input of the migration only)
contas_db.json                   migrated data (schema v2); git-ignored, imported once per device
migration_report.md              totals recalculated vs cached in the sheet, with causes (git-ignored)
scripts/migrate_xlsx_to_json.py  workbook -> contas_db.json
src/types/finance.ts             data model (single source of truth for shapes)
src/utils/calculations.ts        all business rules (pure functions, unit tested)
src/utils/quotes.ts              Yahoo ticker price fetch/parse (pure, unit tested)
src/utils/db.ts                  Dexie schema, export/import (sync), backup timestamps
src/App.tsx                      header (year/month selects, Novo mês, Backup), tabs, update handler
src/components/MonthlyFlowView   "Fluxo Mensal": inflows/outflows, due list, vínculos
src/components/PatrimonyView     "Patrimônio": rates, investments, debts, assets, receivables
src/components/DashboardView     "Dashboard": charts over months
src/components/RecurrencesView   "Recorrências": recurring bills/incomes
src/theme.ts                    theme preference, `dark` class, `theme-color`, `useResolvedTheme`
src/components/SyncModal         "Backup e sincronização": export/import JSON
src/components/VinculosEditor    shared editor for links (vínculos)
src/components/ErrorBoundary     fallback UI instead of a blank screen
src/components/WelcomeView       first run (empty DB): "Importar backup" or "Começar do zero"
.gitignore                       excludes node_modules, builds and all personal data files
vite.config.ts                   PWA build; vite.single.config.ts: single-file build
```

## Architecture

```mermaid
flowchart LR
  X[Contas.xlsx] -->|migrate_xlsx_to_json.py| J[contas_db.json]
  J -->|user imports on first run| D[(IndexedDB via Dexie<br/>months, recorrencias)]
  D -->|useLiveQuery| A[App.tsx]
  A --> F[Fluxo Mensal]
  A --> P[Patrimônio]
  A --> G[Dashboard]
  A --> R[Recorrências]
  A --> S[Backup modal]
  S -->|export JSON| Drive[(Google Drive file)]
  Drive -->|import JSON, merge by updatedAt| S
  P -->|USD/BTC| CB[api.coinbase.com]
```

Writes: views call `onUpdate(updater)`; `App.tsx` runs the updater inside a Dexie `rw` transaction
on the month read fresh from the DB by id. Never write a month object captured from props
(two quick taps would overwrite each other). Flow items are always changed through
`upsertFlowItem` / `removeFlowItem` because they apply the vínculo side effects.

## Data model (`src/types/finance.ts`)

- `MonthRecord` (`id` = `YYYY-MM`, `label` = `Nov 26`, `updatedAt` ISO): `rates`, `saidas`, `entradas`,
  `investimentos`, `emprestados`, `dividas`, `bensDireitos`. One record per month; balances are snapshots.
- `CashFlowItem`: `kind` (`saida`/`entrada`), `tipo` (shown as "Categoria"), `descricao`, `valor` (always positive),
  `pago`, optional `parcelaAtual/parcelaTotal`, `recorrenciaId`, `diaVencimento`, `vinculos`, `valorSugerido`
  (last known value, hint for variable bills; `valor = 0` means "no value yet").
- `Recorrencia`: template for new months. `valorFixo: number | null` (null = variable), `diaVencimento`,
  `mesInicial` + `parcelaTotal` for installments, `vinculos`, `ativo`, `updatedAt`.
- `InvestmentItem`: `valorBrl` (manual value), optional `ticker` + `quantidade` + `moeda` (auto-priced),
  `vencimento` (ISO, liquidity date), `liquidezDias` (used when no `vencimento`), `contaNoSaldo`,
  `vestingEm` (ISO vesting date for RSU tranches; overrides `contaNoSaldo`).
- `ExchangeRates`: `usdBrl`, `btcBrl`, `precos: Record<ticker, price in own currency>` (e.g. ABC, XYZ).
- `DebtItem` (`categoria`: Cartão/Financiamento/Empréstimo), `AssetItem`, `ReceivableItem`: `descricao` + `valor`.
  `AssetItem.categoria` is `Conta` (bank balance, e.g. "Saldo Contas") or `Bem` (missing = `Bem`). `Conta` items count in the
  liquidity ladder at 0 days and in `totalContas`; they stay inside `totalBensDireitos`, so net worth is unchanged.
- `BackupPayload`: `schemaVersion` (2), `exportedAt`, `deviceTag`, `months`, `recorrencias`.

## Theme and colours

- Light, dark and automatic (system) themes. Preference in localStorage `pa2:theme` (absent = system), cycled by the header button;
  `src/theme.ts` toggles the `dark` class on `<html>` and updates `theme-color`; an inline script in `index.html` avoids a flash.
- Components never use raw palette classes. They use semantic Tailwind tokens backed by CSS variables in `src/index.css`:
  `surface/panel/raised/line/fg/muted/subtle` for neutrals, `accent` for buttons and focus, `pos` (blue, income/gain),
  `neg` (orange, expense/debt), `warn` (yellow, attention). Recharts colours live in `PALETTES` in `DashboardView.tsx`.
- The palette is colour-blind safe (Okabe-Ito): the owner has red-green, brown-green, pink-white and purple-blue confusion.
  Never use red, green, pink, brown or purple. Meaning must also be carried by a sign, icon, label or line style
  (e.g. the semaforo shows "saudável/atenção/crítico", dashed lines for secondary series).
- After editing `tailwind.config.js` restart `npm run dev`; Tailwind does not reload it.

## Business rules (`src/utils/calculations.ts`)

All totals are computed from items at read time; nothing aggregated is stored. Money is rounded to cents
(`round2`) at every sum to avoid float drift.

| Concept | Rule |
|---|---|
| Patrimônio líquido (`saldoProjetado`) | vested investments + bens & direitos + a receber − dívidas |
| Patrimônio potencial | patrimônio líquido + unvested investments |
| Vested | `vestingEm <= month end` if set, else `contaNoSaldo !== false` |
| Investment value | BTC: `quantidade × btcBrl`; ticker with price: `quantidade × precos[ticker] × (USD ? usdBrl : 1)`; else `valorBrl` |
| Liquidity | days from the **month end** to `vencimento` (stable history), else `liquidezDias` |
| Liquidity ladder | cumulative sum of vested investments plus `Conta` assets (0 days) with liquidity ≤ 0, 7, 30, 365, 730, 1095, 1825, 3650, 7300 days |
| Comprometimento | total outflows ÷ total inflows × 100 (all items, paid or not) |
| Comprometimento previsto | same, using `valor || valorSugerido` for items without a value; shown when `contasSemValor > 0` |
| Semáforo | ≤ 70 % green, ≤ 90 % yellow, else red (`SEMAFORO`) |
| Installment number | `monthsBetween(mesInicial, month) + 1`; recurrence inactive outside `1..parcelaTotal` |
| Due list | unpaid outflows with `diaVencimento`, overdue or due within 7 days of today; day clamped to month end |
| Gastos por tipo | sum of outflows per `tipo` (dashboard shows top 6 + "Outros"; legend click isolates one) |

### New month (`generateNextMonth`)

- Inflows/outflows come **only** from active recurrences (one-off items are not copied), unpaid.
- Fixed recurrences get `valorFixo`; variable ones get `valor = 0` and `valorSugerido` from the matching item
  of the source month (`recorrenciaId`, or same kind + tipo + description prefix).
- Investments, debts, assets, receivables and rates carry over (new ids). Auto-priced investments get
  `valorBrl` refreshed from the source month rates.
- The header asks for confirmation when the current month still has unpaid outflows or items without value.

### New recurrence on existing months (`applyRecurrenceToMonths`)

Saving a **new** recurrence also adds it to months that already exist: same year as the month selected in the app, from the
"Mês da parcela 1" month (or the selected month when there are no installments) onwards, only where the recurrence is active
and no equivalent item exists (`matchesRecurrence`). Existing items are never modified. Editing a recurrence does not touch
any month. Each recurrence row has an "Aplicar a <mês>" button (`addRecurrenceToMonth`) that adds it to the selected month only,
without duplicating; it reports when the item already exists or the recurrence is inactive in that month.

### Vínculos (links)

A flow item can carry `vinculos: { alvo, nome, operacao }[]`. While the item is **paid**, its value is added to
or subtracted from the balance item with that name in the same month (`dividas`, `bensDireitos`, `emprestados`
by `descricao`; `investimentos` by `nome`). `upsertFlowItem` reverts the previous version's effect and applies the
new one, so unpay, value edits, target changes and deletion stay consistent. Auto-priced investments are not valid
targets (`vinculoTargets`). Examples: installment of an asset bought in installments = −Dívida X, +Bem X; loan received = −A receber X;
contribution/withdrawal = ±Investimento. Long mortgages should NOT be linked: installments are mostly interest, so
the debt balance is updated manually from the bank statement.

## Persistence and sync (`src/utils/db.ts`)

- Dexie DB `ContasPatrimonioDB`, tables `months` (key `id`) and `recorrencias` (key `id`).
- No data is bundled. With an empty `months` table the app shows `WelcomeView`: import a backup JSON (mode
  `replace`, e.g. `contas_db.json` from Google Drive) or create an empty current month (`createEmptyMonth`).
- **Version rule:** v8 is the first version with real user data. Any future Dexie version MUST migrate data in place
  and NEVER clear tables (earlier versions cleared and reseeded test data). Bumping the version while another tab or
  an open IndexedDB connection exists blocks the upgrade ("Carregando base local..." forever).
- Export: JSON (`BackupPayload` v2) via download or Web Share API; records `contas:lastExportAt` in localStorage.
  The header shows "Sem backup" / "Backup há N dias" after 7 days.
- Import: rejects `schemaVersion < 2`. Mode `merge` = last-write-wins per month and per recurrence by `updatedAt`;
  a conflict is reported when both the local and the incoming month changed since the last import on this device
  (`contas:lastSyncAt`). Mode `replace` asks for confirmation and replaces everything.
- `navigator.storage.persist()` is requested on startup; the backup modal shows the result and the origin.

### Cloud sync (`src/sync/`, UI in `SyncSettings`)

Optional end-to-end encrypted sync between the two devices through Supabase. The manual JSON backup remains.

- Supabase table `pa2_sync`, primary key `(owner, id)`: `owner` (uuid, defaults to `auth.uid()`), `id` (`YYYY-MM` per
  month, plus the fixed id `recorrencias`), `payload` (encrypted text), `version` (integer), `device`, `updated_at`.
  RLS is on with four policies (select/insert/update/delete) all requiring `owner = auth.uid()`; `anon` has no grants,
  `authenticated` has select/insert/update/delete. Sign-ups are disabled in the Supabase project.
- One shared Supabase account for the couple (e-mail + password, entered in the app). The publishable key is public by
  design; protection comes from RLS plus encryption. The secret key must never be used in the app (the form rejects `sb_secret_`).
- Encryption: AES-GCM key derived with PBKDF2 from a shared passphrase (salt = account user id, so both devices derive the
  same key). The key is a non-extractable `CryptoKey` kept in the Dexie table `syncMeta`; the passphrase and passwords are
  never persisted. Losing the passphrase makes the cloud copy unreadable.
- Config (`url`, publishable key, e-mail) lives in localStorage; the Supabase session persists under `pa2-auth`.
- Push is per month with compare-and-set on `version` (`insert`, or `update ... where version = expected`); a lost race
  re-pulls and retries.
- Triggers: 2 s debounce after any Dexie change, window focus, `online`, visibility change and app startup (`startSync()`).
- Merge: months are last-write-wins by `updatedAt`, except that a local month with no items always loses to a cloud
  month that has data ("Começar do zero" stamps a fresh `updatedAt` and would otherwise wipe the real month). Local
  edits that were never uploaded and lost are reported as conflicts (warning in `SyncSettings`). Recurrences are merged per item (newest `updatedAt` wins). Deleting a recurrence writes a tombstone (`excluidaEm`, `ativo: false`) instead of removing the row, because the merge is a union and another device would otherwise bring it back; every reader must ignore tombstones (`isActiveIn`, the Recorrências list).
- Dexie v9 only adds the `syncMeta` table. `disableSync()` signs out, clears config and `syncMeta`, and keeps local data.
- Header indicator next to "Backup": spinner (syncing), check (idle), `CloudOff` (offline), alert (error). The stale-backup
  badge is hidden while status is idle.

## Migration (`scripts/migrate_xlsx_to_json.py`)

The workbook changed layout over time; the parser finds blocks by the row-1 headers, never by fixed columns.

| Layout | Sheets | Blocks |
|---|---|---|
| A:T | Jul 23 to Out 23 | no `Tipo`, no `Pago` on inflows |
| A:U | Nov 23 to Jun 24 | `Pago` on inflows |
| A:X | Jul 24 onwards | `Tipo` columns, `Liquidez dias`, rates block (USD/BRL, BTC/BRL, stock tickers) |

What it extracts: cached cell values (`data_only`), `Pago`, installments from descriptions (`16/420`, ignoring dates
like `11/11`), due day from dates in descriptions, ticker/quantity from formulas (`=100*B$33*B$31`,
`GOOGLEFINANCE("ABC")*1.5*B31`; missing prices are backed out from the cached value), `DATE(...)` liquidity
formulas into `vencimento`, RSU tranches named by date into `RSU MM/YYYY` with `vestingEm`, unvested lines detected by name ("Não Concedida").
Personal rules (investment renames, vínculos per category, extra category rules, personal-loan debts) are read from
the git-ignored `scripts/migration_config.local.json` (format in `scripts/migration_config.example.json`). The "Invest." line inside Bens & Direitos is dropped (it
duplicated the investments). Recurrences are derived from items present in ≥ 3 of the last 4 months (plus
installments); the last month's items get `recorrenciaId`.

`migration_report.md` lists every difference between recalculated and sheet totals. Known sheet bugs it documents:
outflow sums that skip rows (`B2:B23` with items below), investment sums skipping row 2, the balance formula
subtracting investments twice (Set 26 to Dez 26), Jul 23 counting investments twice, missing totals (Nov 25), and
balances that counted unvested RSU (Jul 24 to Dez 25). The app's numbers are the corrected ones.

## UI behavior worth knowing

- Header: year + month selects (month list filtered by year; changing year keeps the month if it exists, else the
  year's last month), "Novo mês", "Backup" with the stale-backup badge.
- Fluxo Mensal: summary cards, Vencimentos card (tap = mark paid), items grouped by Categoria, tap row = toggle paid,
  tap value = edit, "usar" applies `valorSugerido`, "Tornar recorrente", vínculos editor (chain icon).
- Patrimônio: rates (USD/BTC refresh from Coinbase; ticker prices refresh from Yahoo in the APK, manual elsewhere), "Novo ticker", investments with previous
  value and variation, liquidity, "não vested" badge, warning when a ticker has no price; debts, assets and
  receivables with previous value and variation.
- Card bills are entered as one total per card (no CSV import, by user decision).

## External services

| Service | Use | Notes |
|---|---|---|
| `api.coinbase.com/v2/exchange-rates?currency=USD|BTC` | USD→BRL, BTC→BRL | No key, CORS `*`. Rounded to 4 decimals. |
| AwesomeAPI | not used | Returns HTTP 429 `QuotaExceeded` without an API key. |
| Yahoo `query1.finance.yahoo.com/v8/finance/chart/<T>` | ticker prices (`meta.regularMarketPrice`), APK only | Unofficial, no key, no CORS header: browsers block it, so the button fetches tickers only when `Capacitor.isNativePlatform()`. Prices are saved in `month.rates.precos` and reach the browser through cloud sync. A failing ticker keeps its previous price. Tickers must be Yahoo symbols in the instrument's own currency. |

## Distribution status

No hosting, by design. Options and their state:

1. **Single HTML file** (`npm run build:html`): verified on macOS (WKWebView) from `file://`, data persisted across
   reloads. Android Chrome behavior (opening local HTML, origin stability of IndexedDB) is untested.
2. **Android APK with Capacitor 8** (CI in place). `capacitor.config.ts` (appId `io.github.andersoncustodio.pa2`,
   `webDir: dist`, `CapacitorHttp` enabled so `fetch` uses native HTTP). `npm run build:android` builds the web app in
   mode `capacitor` (no service worker, see `vite.config.ts`) and runs `cap sync android`. The native project lives in
   `android/` (generated by `cap add android`; `assets/public` is git-ignored and recreated by the sync).
   - `android/app/build.gradle` reads `VERSION_CODE`/`VERSION_NAME` and the signing config from env vars
     (`ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`).
   - `.github/workflows/android.yml`: on push to `main` (or manual run) it runs the tests, builds, signs with the
     keystore from repository secrets (`ANDROID_KEYSTORE_BASE64` + the three values above), verifies the signature
     and publishes a GitHub Release `v1.0.<run>` with `pa2-1.0.<run>.apk`. `versionCode` = run number.
   - The keystore and its password are kept outside the repo by the owner. Never replace them: an APK signed with
     another key cannot update the installed app, and uninstalling wipes the app's IndexedDB.
   - Stock quotes: `src/utils/quotes.ts` (`fetchTickerPrices`) runs through `CapacitorHttp` in the native app only.

Privacy: builds contain no personal data (verified by searching the bundles). The repository must not contain it
either: `Contas.xlsx`, `contas_db.json`, `contas_db_*.json` and `migration_report.md` are git-ignored. Keep the repo
private anyway. A CI build (e.g. GitHub Actions on a private repo) needs a fixed signing keystore stored in secrets.

## Known gaps and ideas

- `diaVencimento` is editable only on recurrences, not on one-off items.
- PNG icons have transparent corners (may look off as maskable icons).
- Ideas not implemented: budget per Categoria, net-worth variation split into contributions vs returns.
- Cloud sync: months merge per whole month (not per item) and there is no Realtime push; devices converge on the next trigger.

## Conventions

- Keep business rules in `calculations.ts` as pure functions with tests; views stay thin.
- Comments only for non-obvious WHY. No emojis in code or docs.
- Tests use only synthetic data. After changing the migration, re-run it locally and read `migration_report.md`:
  it is the validation against the workbook.
