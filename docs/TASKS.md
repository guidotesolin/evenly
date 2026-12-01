# Evenly — Task board

> The design and its reasoning live in [ARCHITECTURE.md](./ARCHITECTURE.md). Read it before
> executing any task: the cards here give scope, not the why.

## Workflow

- `main` starts with the skeleton (T0). Every task gets its own branch: `t1-<slug>`, `t2-<slug>`…
  The maintainer creates it, or orders Claude to.
- Each task is executed in an independent session that reads ARCHITECTURE.md and its own card.
  Every card states scope, dependencies and acceptance without relying on any prior conversation.
- Claude does not commit. It proposes the commit message and the ticket description; the
  maintainer reviews and runs it.
- Code is written with ponytail and must pass anti-slop.
- Each feature closes a product version, tagged by the maintainer: T10 is `v1.1.0`, T11 is
  `v1.2.0` (ARCHITECTURE.md § Distribution).

## Board

| ID  | Branch              | Depends on |
| --- | ------------------- | ---------- |
| T0  | `main`              | —          |
| T1  | `t1-schema`         | T0         |
| T2  | `t2-auth-household` | T1         |
| T3  | `t3-design`         | T0         |
| T4  | `t4-fixed`          | T2, T3     |
| T5  | `t5-shared`         | T2, T3     |
| T6  | `t6-shared-fixed`   | T4, T5     |
| T7  | `t7-excel-import`   | T1         |
| T8  | `t7-excel-import`   | T6         |
| T9  | `t7-excel-import`   | T6         |
| T10 | `t10-income`        | T8         |
| T11 | `t11-savings`       | T10        |

T1 and T3 can run in parallel; so can T4, T5 and T7.

---

### T0 — Skeleton ✅ done

Create the Expo app at the repo root with `create-expo-app` (TypeScript template, `expo-router`)
and **TypeScript strict**. Add `expo-dev-client` (Google Sign-In will not run in Expo Go). Set the
Android package to `ar.tesolin.evenly` and the app name to "Evenly". Add ESLint
(`eslint-config-expo`), Prettier, and **anti-slop** through the `install-anti-slop` skill, with
`no-runtime-typeof` set to `allowInTypeGuards`. Scripts: `lint` (`eslint && oxlint`), `typecheck`
(`tsc --noEmit`), `format:check` (`prettier --check .`). Run `supabase init` (the `supabase/`
folder only, no project linking). Add `.env.example` with `EXPO_PUBLIC_SUPABASE_URL`,
`EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `SUPABASE_SERVICE_ROLE_KEY`;
`.gitignore` with `.env*` (except `.env.example`) and **`data/`**. Add `.githooks/pre-commit`
(already in the repo; the README says `git config core.hooksPath .githooks`), a GitHub Actions CI
(install, lint, format check, typecheck on push to `main` and on PRs), an MIT `LICENSE`, and a
README with setup steps (Node version, `npm ci`, `.env`, `npx expo run:android` for a dev build).
**Check every free-tier limit in ARCHITECTURE.md `## Cost`** against the providers' current
pricing pages and update the table with what you found and the date.

_Output_: Expo project, configs, CI workflow, LICENSE, README, updated `## Cost`
_Acceptance_: `npm run lint`, `npm run format:check` and `npm run typecheck` pass; `npx expo
run:android` (or `npx expo export --platform android`) builds; `git status` shows no `.env` or
`data/` file; a staged `.env` is rejected by the pre-commit hook
_Commit_: `chore: scaffold expo app with lint, ci and docs`

#### Where it departed from the plan

- Scaffolded from `create-expo-app` (default template, Expo SDK 58) and stripped of the demo
  screens, iOS and web config (`platforms: ["android"]`). `react-dom` stays: `expo-router` needs it
  as a peer.
- The Supabase CLI is a dev dependency (`npx supabase …`) instead of a global install.
- The template's `AGENTS.md` (Expo guidance: read versioned docs, use `npx expo install`) is kept
  and imported from `CLAUDE.md`.
- `tsconfig.json` excludes `tools/oxlint/anti-slop`: the vendored plugin imports `.ts` paths that
  the app's compiler settings reject; oxlint loads it on its own.

#### Verified on delivery

- `npm run lint`, `npm run format:check`, `npm run typecheck`: exit 0. A probe file confirmed
  anti-slop rules fire (`no-unknown-parameters`, `no-array-filter-map`).
- `npx expo export --platform android` produces the Hermes bundle. `npx expo run:android` was
  **not** run: this machine has no Android SDK / `adb` yet.
- Pre-commit hook in a scratch repo: staging `.env` → rejected (exit 1); `.env.example` alone →
  accepted, gitleaks found no leaks.
- Free-tier limits checked and recorded in ARCHITECTURE.md `## Cost`.

---

### T1 — Database schema, RLS and balances ✅ done

Write the migrations in `supabase/migrations/` for every table, function, trigger and view in
ARCHITECTURE.md `## Data model`: the `profiles` trigger on `auth.users`, `participant_count`, the
`create_household` and `join_household` RPCs, the shared-fixed trigger on `fixed_entries`, the
`household_balances` view (`security_invoker`), and **RLS policies for every table**. Generate
types into `src/lib/database.types.ts` (`supabase gen types typescript --local`). Write
`tools/rls-smoke.ts` (`npm run rls:smoke`) against the local stack (`supabase start`): it creates
three users, puts two in a household, and asserts. Add a CI job that runs `supabase start`,
`supabase db reset` and the smoke.

_Output_: migrations, generated types, `tools/rls-smoke.ts`, CI job
_Acceptance_: `supabase db reset` applies cleanly; `npm run rls:smoke` passes and checks at least:
(1) user A cannot read B's `fixed_*` or `reference_rates`; (2) the third user cannot read the
household's `shared_movements`; (3) A pays 1000 and B pays 400 → balances +300 / −300;
(4) a reimbursement B→A of 300 → both balances 0; (5) a member who joins later does not change
the split of earlier expenses (1000 split by 2, then a third joins, an expense of 900 after the
join splits by 3); (6) giving an amount to a shared fixed entry creates exactly one expense
movement, changing it updates it, setting it to null deletes it; (7) a client cannot insert a
`shared_movements` row with `fixed_entry_id`
_Commit_: `feat(db): add schema, rls policies and balance view`

#### Where it departed from the plan

- The equal-split rule lives in `household_participants(household, date)`; `participant_count`
  counts it, and the balance view joins it to find who shares each expense.
- Smokes run on Node 24's built-in type stripping (`node tools/rls-smoke.ts`), not `tsx`: no extra
  dependency. `@types/node` (pinned to 24) is a dev dependency, referenced from the smoke file.
- The shared-fixed trigger fires on insert and on `amount` updates. Deleting an entry (or its
  concept) removes the movement through `on delete cascade` on `fixed_entry_id`, not a delete
  trigger. A movement keeps its first `occurred_on` and description; only the amount follows.
- Extra integrity the plan didn't list: months must be the first of the month, amounts are
  non-negative (movements positive), reimbursements need a `paid_to` other than `paid_by`, and
  `paid_by` / `paid_to` must be active members of the household.
- `npm run db:types` regenerates `src/lib/database.types.ts`; the file is excluded from Prettier.
  CLI v3 makes `--local` the default, so the script omits it.
- Local stack and CI start Supabase without studio, storage, realtime, edge runtime, analytics,
  mailpit and the pooler: only auth, PostgREST and Postgres are needed.

#### Verified on delivery

- `npx supabase db reset` applies the migration cleanly; `npm run rls:smoke` prints `ok 1` … `ok 7`
  for the seven acceptance checks.
- `npm run lint`, `npm run format:check`, `npm run typecheck`: exit 0.
- The CI `db` job was **not** run: nothing was pushed.

---

### T2 — Google sign-in and household ✅ done

Supabase client in `src/lib/supabase.ts` (session persisted with `expo-secure-store` or
AsyncStorage, per Supabase's Expo guide). Google Sign-In with
`@react-native-google-signin/google-signin` and `supabase.auth.signInWithIdToken`. Document in the
README the one-time setup: Google Cloud OAuth clients (Web + Android with the dev and EAS SHA-1s)
and enabling the Google provider in Supabase. Routing: no session → sign-in; session without
household → household setup (create, showing the invite code; or join with a code); otherwise
the two tabs, **Fijos** and **Compartidos**, as empty placeholders. Sign-out lives in a header menu.
Use plain unstyled components; T3 styles them later.

_Output_: auth flow, household setup screen, tab layout, README section
_Acceptance_: on a dev build on a real Android phone, sign in with Google, create a household,
see the code; on a second account, join with that code; both land on the tabs; killing and
reopening the app keeps the session; signing out returns to sign-in
_Commit_: `feat(auth): add google sign-in and household setup`

#### Where it departed from the plan

- Session storage is `expo-secure-store` straight (no AsyncStorage): Android has no value size
  limit, and the app is Android-only. The AES wrapper from Supabase's guide is only needed if iOS
  ever ships (`ponytail:` comment in `src/lib/supabase.ts`).
- The Google Sign-In config plugin is **not** in `app.json`: without Firebase it only edits the
  iOS Info.plist, and with no options it demands `google-services.json`. On Android the module
  autolinks and needs nothing else.
- Routing uses `Stack.Protected` guards in the root layout over an `AuthProvider` (session from
  `onAuthStateChange`, household from `household_members where left_on is null`). The splash
  stays up until both are known. After creating a household, the screen shows the invite code
  with a "Continuar" button before the guard moves to the tabs.
- The header menu is a native `Alert` with "Cerrar sesión" (`ponytail:` comment); T3 picks the
  real menu component. Sign-out also calls `GoogleSignin.signOut()` so the next sign-in shows the
  account picker.
- `supabase/config.toml` enables the Google provider for the local stack, reading the Web client
  ID from `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` at `supabase start` (unset, the stack still starts).
- No smoke: the task is glue around Supabase and the Google SDK, with no pure logic to check.

#### Verified on delivery

- `npm run lint`, `npm run format:check`, `npm run typecheck`: exit 0.
- `npx expo export --platform android` produces the Hermes bundle with the new routes.
- `npx supabase start` with and without `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` set; the auth container
  receives the substituted client ID; `npm run rls:smoke` still prints `ok 1` … `ok 7`.
- On a Redmi Note 15 (dev build over wireless `adb`, local stack reached at the LAN IP): signed in
  with Google, created a household and saw its invite code, landed on the tabs; killing and
  reopening the app kept the session; "Cerrar sesión" returned to sign-in; a second Google
  account joined with the code and landed on the tabs. The database shows both accounts as active
  members of the same household.
- The README's first draft pointed at `~/.android/debug.keystore` for the dev SHA-1; Expo signs
  the dev build with the template's `android/app/debug.keystore`. Fixed during acceptance.

---

### T3 — Design and implement the look ✅ done

**Design and execute.** Using Claude Design (create a Design artifact through the Artifact tool's
quickstart with `intent: "design"`), design these screens for an Android phone, dark and light
mode: sign-in, household setup, **Fijos** (month selector, reference rate, concept rows with
amount / pending / shared with total + my share / read-only paid-by-other, month total ARS + USD),
**Compartidos** (modelled on the Tricount screen described in ARCHITECTURE.md, with header totals,
balance card, list by day, floating add button), add/edit expense form, settle sheet, and
manage-concepts. **Every visible string is written in Spanish in the design.** Stop and get the
maintainer's approval of the design before writing code. Then implement: a theme module (colours,
spacing, typography, dark/light from the system), the base components the design repeats
(screen container, money text, row, button, input, month selector) and apply them to the T2
screens if T2 is done. Record every approved string in ARCHITECTURE.md `### UI copy`, per screen,
and the design artifact's link in `## Design and UI copy`.

_Output_: approved design artifact, theme, base components, filled `### UI copy`
_Acceptance_: the maintainer approved the design in this session; `### UI copy` lists all strings
for every screen; a dev build shows the base components in both system themes; lint, format and
typecheck pass
_Commit_: `feat(ui): add design system and base components`

#### Where it departed from the plan

- Two screens the card did not list were designed because T4 needs them: the Fijos amount sheet
  and the "group created" state of household setup.
- The maintainer asked for an optional **emoji per fixed concept** during review. It is in the
  design and the copy; the `fixed_concepts.emoji` migration moved to T4, which owns concepts.
- `Card` joined the base components: the design repeats it (household, totals, rate).
- Tabs are label-only: the design draws icons, but no icon library is installed (`ponytail:` in
  `src/app/(tabs)/_layout.tsx`).
- No `money:smoke`: `src/lib/money.ts` is two `Intl.NumberFormat` calls and a null guard; its
  output (`$ 1.495.000`, `US$ 1.031,03`) was checked in Node. T4's `fixed:smoke` will exercise it.
- The Fijos tab shows a preview of `MonthSelector`, `Row` and `Money` until T4 replaces it, so
  the components can be checked on a dev build.

#### What ran

- `npm run lint`, `npm run format:check`, `npm run typecheck`: exit 0.
- `npx expo export --platform android`: Hermes bundle built.
- On the Redmi Note 15 (dev build, Metro reload): sign-in, tabs and the Fijos preview checked by
  the maintainer in light and dark system themes.

---

### T4 — Fixed screen ✅ done

Build the **Fijos** tab as specified in ARCHITECTURE.md `## Screens` (3) and the T3 design, using
the T3 components and copy: month selector (default current month), reference rate for the month
(upsert into `reference_rates`), one row per active concept plus archived concepts with an entry
that month, tap a row to enter or clear the amount (upsert into `fixed_entries`), month total in
ARS and USD (no USD when the month has no rate), count of pending rows. **A new month shows the
concepts with empty amounts and no hint of last month's values.** Manage concepts: add, rename,
archive, and an optional emoji per concept (migration adding `fixed_concepts.emoji`, see
ARCHITECTURE.md § Design and UI copy). Sorted by name. Shared concepts and the read-only rows are T6, not this task: here
`is_shared` is ignored. Put the month-total and USD calculation in a pure function with a smoke
(`npm run fixed:smoke`).

_Output_: Fijos screen, concept management, `tools/fixed-smoke.ts`
_Acceptance_: `npm run fixed:smoke` passes (total ignores pending rows; USD = ARS / rate with 2
decimals; no rate → no USD); on the phone: enter a rate and three amounts, leave one pending, the
total and the pending count are right; go to next month → same concepts, all empty; archive a
concept → it disappears from future months but stays in months that have an entry
_Commit_: `feat(fixed): add monthly fixed costs screen`

#### Where it departed from the plan

- `src/lib/fixed.ts` holds the pure pieces (`summarizeMonth`, `parseWholeNumber`, `monthKey`,
  `monthLabel`). The USD estimate stays in T3's `formatUsd`; `fixed:smoke` checks both.
  `tsconfig.json` gains `allowImportingTsExtensions` so smokes can import `src/` with `.ts` paths
  under Node's type stripping.
- `Sheet` (bottom sheet on a native `Modal`) joined the base components: amount, rate and rename
  use it, and T5's settle sheet can too.
- "Dejar pendiente" upserts `amount = null` instead of deleting the entry; both read as pending.
  An archived concept stays in every month where it has an entry, pending included, so an
  amount cleared by mistake can be entered again.
- Amounts and the rate take whole pesos in `es-AR` style: dots group thousands, a typed comma
  is ignored and pasted cents are dropped (`$1.757.740,51` is 1757740, not ×100 or rounded up). Both inputs group thousands while typing
  (`groupThousands`, from the phone check: 100000 and 1000000 looked alike).
- An `ARS | USD` switch in the rate card shows rows and total as USD estimates (asked during the
  phone check; display only, not remembered). Every USD value carries `≈` (`formatUsd`). `Money` takes an optional `usdRate`.
- Emoji and name are edited together in one sheet, `Editar concepto` (new copy, replacing the
  design's `Renombrar concepto`), opened from the circle or the pencil. Saving on Guardar, not
  on blur, means leaving the screen never drops an edit. No single-grapheme check on the emoji
  (`ponytail:` in `src/app/concepts.tsx`); `fixed_concepts.emoji` rejects `''`.
- Rename, archive, back, month arrows and the menu share `IconButton` (Unicode glyphs ✎ ⊖ ← ‹ ›
  ⋮, like the label-only tabs). The back button on Conceptos is a custom `headerLeft`: the
  native one can't carry the `Volver` label.
- Changing month keeps the previous month on screen, dimmed and read-only, until the new one
  arrives; late responses for another month are dropped. Pull to refresh reloads the month and
  is the retry after a failed load. Writes ignore a second tap while one is in flight.
- The "Compartido" switch, its note and the amount sheet's shared hint are left for T6.

#### What ran

- `npx supabase db reset` applies both migrations; `npm run db:types` regenerated the types.
- `npm run fixed:smoke`: `ok fixed`. `npm run rls:smoke`: `ok 1` … `ok 7`.
- Code review (high) found 10 issues; all applied. Re-ran the smokes, lint, format, typecheck,
  the Android export, and the throwaway DB script for the new archived filter (a pending entry
  keeps an archived concept in its month only).
- A throwaway script against the local stack (deleted after) ran the screen's exact queries:
  four amounts entered and one left pending read back right; upserting the rate twice keeps one
  row; the next month lists the same concepts with no amounts and no rate; archiving a concept
  with an amount keeps it in that month only, archiving a pending one hides it everywhere.
- `npm run lint`, `npm run format:check`, `npm run typecheck`: exit 0.
- `npx expo export --platform android`: Hermes bundle built.
- Phone acceptance by the maintainer on the Redmi: rate, amounts with pending ones, next month,
  archive; the sheets sit right above the keyboard. The thousands grouping, the `ARS | USD`
  switch, `≈` on USD, capitalized months, no cents and the empty-rate label came from that check.
- `db reset` wiped the T2 account and household on the local stack; new migrations go through
  `npx supabase migration up`, which keeps the data.

---

### T5 — Shared screen ✅ done

Build the **Compartidos** tab as specified in ARCHITECTURE.md `## Screens` (4), `### Balances`
and `### Settling`, with the T3 design and copy: month selector, header with "my expenses" (sum of
my shares) and "total expenses" for the month, balance card from `household_balances`, list
grouped by day (expenses show "paid by X", reimbursements "transferred by X"), add/edit/delete
expense form (description, amount, date default today, paid by default me), and **Settle**:
prefilled with the full pending amount, editable, creates a `reimbursement` from debtor to
creditor. Movements with `fixed_entry_id` open as read-only with a note that they are edited from
Fijos (they won't exist until T6).

_Output_: Compartidos screen, expense form, settle flow
_Acceptance_: with both phones: A adds an expense of 20.000, B sees it and the balance "B owes
10.000"; B settles 4.000 → balance 6.000; B settles the rest → 0 and a reimbursement row appears
under today; editing and deleting a manual expense updates both phones' balance after refresh
_Commit_: `feat(shared): add shared expenses screen with settle`

#### Where it departed from the plan

- "Mis gastos" needs each expense's share by date. A migration adds `my_share(shared_movements)`,
  a PostgREST computed field over `household_participants` / `participant_count`, so the split
  rule stays in SQL only. Applied with `npx supabase migration up` (no reset).
- `Fecha` (`DaySelector`) is the design's button: it opens Android's calendar dialog through
  `@react-native-community/datetimepicker` (`DateTimePickerAndroid.open`), Expo's recommended
  picker. Its config plugin joined `app.json`. **Native dependency: the dev build must be rebuilt**
  (`npm run android`). The first delivery shipped a ‹ › day stepper to avoid the rebuild; the
  maintainer asked for the calendar during phone acceptance.
- Settle works out the counterpart with `settleWith` (`src/lib/shared.ts`): the other active
  member furthest the other way, exact for two members; a third needs the picker from
  ARCHITECTURE.md § Settling (`ponytail:` comment).
- Names are the first word of the Google display name (`Pagó Ana`). `fetchMembers` lives in
  `src/lib/auth.tsx` next to the membership read, shared by the screen and the form.
- The expense form is its own route (`src/app/expense.tsx`, like the design), settle is a `Sheet`
  on the tab. Tapping a reimbursement offers to delete it (new copy `¿Eliminar este
reembolso?`): a wrong settle can be undone; editing one isn't in scope.
- A derived movement opens the form read-only with `Viene de Fijos: se edita desde ahí.` (new
  copy; the card asked for a note without a string).
- `es-AR` dates come out of ICU as `lunes, 2 de noviembre`; `dayLabel` drops the comma to match
  the approved copy.
- `shared:smoke` is not added to CI, like `fixed:smoke`: CI only runs `rls:smoke`.

#### What ran

- `npx supabase migration up` applied `20261106000000_movement_share.sql`; `npm run db:types`
  regenerated the types (`my_share` appears as a computed field).
- `npm run shared:smoke`: `ok shared`. `npm run fixed:smoke`: `ok fixed`. `npm run rls:smoke`:
  `ok 1` … `ok 7`.
- A throwaway script against the local stack (deleted after) ran the screen's exact queries with
  two users: A adds 20.000 → B sees balance −10.000 and "Mis gastos" 10.000; B settles 4.000 →
  6.000; B settles 6.000 → 0, two reimbursements today; B edits A's expense to 30.000 → A's
  balance 5.000; B deletes it → −10.000 and empty totals.
- `npm run lint`, `npm run format:check`, `npm run typecheck`: exit 0.
- `npx expo export --platform android`: Hermes bundle built.
- Code review (high) found 9 issues; all applied: no expense on a day with zero participants
  (it credited the payer with nobody owing it), writes use `.select('id')` so a write RLS
  filters to zero rows is reported instead of closing as saved, the form avoids the keyboard,
  the split hint ignores answers for a day already stepped past, edit fields stay locked until
  the stored values load, only active members can be picked as payer (RLS), the form reads the
  members the tab just fetched (`cachedMembers`, `ponytail:` in `src/lib/auth.tsx`), first names
  trim whitespace, and `settleWith` is deterministic at a zero balance. Re-ran the smokes, lint,
  format, typecheck, the Android export, and a throwaway script confirming a write to a deleted
  movement returns no error and zero rows, and `participant_count` before the household is 0.
- Found during phone acceptance: on household setup the keyboard covered the join code field.
  The screen now scrolls inside a `KeyboardAvoidingView`, like the expense form.
- Asked during phone acceptance: no movement dated after today. The calendar's `maximumDate` is
  today (expense form and settle sheet); disabled `IconButton`s now dim. App-only on purpose: a
  database check would break the shared-fixed trigger, which dates next month's entries ahead.
- After the calendar: lint, format, typecheck, `shared:smoke`, the Android export and
  `npx expo-doctor` (20/20) pass. Not yet seen on the phone: it needs the rebuilt dev build.
- Phone acceptance by the maintainer on the Redmi, with the dev build rebuilt for the calendar:
  expense of 20.000 → the other account owes 10.000; settle 4.000 → 6.000; settle the rest → a
  mano with the reimbursements under today; edit and delete updated both accounts' balance after
  refresh. Keyboard on household setup and the calendar came from that check.
- Also from that check: the tab buttons' ripple spread as a large circle past the small labels
  (expo-router hardcodes a borderless ripple). `tabBarButton` is now a plain `Pressable` whose
  ripple fills the tab. Lint and typecheck pass; not yet seen on the phone.

---

### T6 — Shared fixed costs ✅ done

Connect both screens as specified in ARCHITECTURE.md `### Shared fixed costs`: in concept
management, a "shared" toggle (with the note that it applies only from now on); shared rows show
total and my share (`amount / participant_count`), and the month total adds only my share;
read-only rows for shared fixed costs paid by other members, read from `shared_movements`, with
their share added to the total. The derived expense appears on Compartidos ("Luz, paid by
member A") through the T1 trigger — no extra writes from the app.

_Output_: changes to Fijos and concept management
_Acceptance_: on two phones: A marks "Luz" as shared and enters 26.000 → A's Fijos shows
26.000 / my share 13.000 and the total adds 13.000; Compartidos on both phones shows "Luz, pagado
por A" 26.000 and the balance moves by 13.000; B's Fijos shows a read-only Luz row with
their 13.000 in their total; A changes it to 30.000 → all three places update; A clears the
amount → the movement disappears
_Commit_: `feat(fixed): split shared fixed costs into the household`

#### Where it departed from the plan

- No migration and no new writes: the T1 trigger already did the work. Fijos reads one more
  query, the month's derived `shared_movements` with `my_share` (T5's computed field), and
  `monthRows` (`src/lib/fixed.ts`) builds the rows from it, so the split rule stays in SQL.
- An entry of mine shows as split only when the trigger derived a movement from it, not from the
  concept's current `is_shared`: an amount entered before the toggle stays whole, one entered
  after it is split, matching "only from now on" both ways. The amount sheet's subtitle
  (`· Compartido`) and hint do follow the current flag, since they describe the next save.
- The sheet hint divides by today's active members (`ponytail:` in `src/app/(tabs)/index.tsx`);
  the saved row shows the movement's own share. They differ only in a month someone joined or
  left.
- Read-only rows are named by the movement's `description` (the concept name when the amount was
  saved); a later rename on the payer's phone doesn't reach them, like on Compartidos.
- The `Compartido` switch sits on each Conceptos row with its caption above it; the note joins
  the emoji note under the list. The switch saves on toggle, with no confirm.

#### What ran

- `npm run fixed:smoke`: `ok fixed` (new cases: a shared row with its movement, a shared one
  entered before the toggle, a read-only row, the total adding only shares).
- A throwaway script against the local stack (deleted after) ran the screen's exact queries with
  two users: A marks Luz shared and enters 26.000 → A's Fijos 26.000 / share 13.000, total
  13.000; B's Fijos a read-only Luz with 13.000 in B's total, B's Compartidos `Luz` paid by
  A, balance ±13.000, and B can't read A's concepts; 30.000 → 15.000 everywhere;
  cleared → pending for A, gone for B and from Compartidos; unshared and re-entered →
  whole again.
- `npm run lint`, `npm run format:check`, `npm run typecheck`: exit 0.
- `npx expo export --platform android`: Hermes bundle built.
- Asked during phone acceptance: the amount sheet has the `Compartido` switch too (it saves the
  concept at once, the sheet stays open), and the other member's shared concepts with no amount
  yet show as pending read-only rows (`Paga {name}`) in their Fijos and pending count. Migration
  `20261109000000_pending_shared_concepts.sql` adds `pending_shared_concepts(month)` (`security
definer`, returns only name and owner of the household's shared concepts still pending);
  `ponytail:` there for past months. Applied with `npx supabase migration up`; `db:types`
  regenerated. `rls:smoke` gains (8): a member sees the other's pending shared concepts and none
  of the private ones, the owner and an outsider see nothing, an amount takes it off the list.
- Code review (high) found 6 issues; 4 applied: the switch's accessibility label names the
  concept (`Compartido: {name}`, new copy), the switch flips at once instead of snapping back
  until the reload, the shared hint hides for 0, and `fetchMonth` takes the month's `Date`.
  Skipped: refetching members on each focus (one small query). Left as a known rare case, by
  the maintainer's call: after a concept is unshared, editing an amount that was already shared
  doesn't touch its movement (the T1 trigger returns early), so that row shows the new total
  with the old share and Compartidos keeps the old amount. Re-ran `fixed:smoke`, lint, format and
  typecheck.
- Phone acceptance on two phones: confirmed by the maintainer on 2026-11-09, with both phones on the production build.

---

### T7 — Spreadsheet import ✅ done

`tools/excel-import.ts` (`npm run import -- --email <email> --pesos data/pesos.csv --dollars
data/dolares.csv`) as specified in ARCHITECTURE.md `## Spreadsheet import`: parse both CSVs with
Zod at the boundary, map columns to months starting August 2025, skip `Total`, skip `-` / empty
cells, round amounts, upsert concepts (not shared), entries and rates with the service role key.
Idempotent. Parsing and month mapping live in pure functions covered by `npm run import:smoke`,
with a tiny fixture inline in the smoke (no real data in the repo). **`data/` stays gitignored.**
Document in the README how to export each sheet as CSV.

_Output_: `tools/excel-import.ts`, `tools/import-smoke.ts`, README section
_Acceptance_: `npm run import:smoke` passes (header "agosto … agosto" maps to 2025-08 … 2026-08;
`$1,757,740.11` → 1757740; `-` → no entry; `Valor dolar` → rate); against the local stack, a
real import creates 14 concepts and 15 months of entries and rates for the user, and running it
twice leaves the same row counts; `git status` shows nothing under `data/`
_Commit_: `feat(import): import fixed cost history from spreadsheet`

_Status_: `import:smoke` passes. Real import against the local stack, after wiping the account's
test concepts and rates: 14 concepts, 216 entries (31 of them 0 = not paid), 16 rates, no derived
movements; a second run printed and left the same counts. The sheet now runs to November 2026, so
16 months, not 15; November's empty cells stay pending.
_Departures_: `zod` added as a dev dependency (it was only transitive). The header row is the first
whose second cell is `agosto` (title rows above it are skipped); month columns end at the first
non-month header, and a month out of order fails instead of shifting amounts. Concepts are
matched to existing ones by exact name, so concepts created in the app are reused; a match with a
**shared** concept stops the run before writing, since the trigger would turn every past month
into a Compartidos expense. `Valor dolar`
is read from whichever sheet has it, and only that row of the dollars sheet is parsed (its other
rows are formulas that export as `#VALUE!`); rates are not rounded. Empty or `-` cells before the
current month import as 0 (not paid, shown as `-` on Fijos), so past months don't read as pending.

---

### T8 — Release: APK and OTA updates ✅ done

Add `eas.json` with a `preview` profile (`buildType: apk`, channel `preview`) and configure
`expo-updates`. Create the hosted Supabase project, run the migrations against it, and point the
preview build's env at it (EAS environment variables, never committed). Register the EAS
keystore's SHA-1 on the Google Android OAuth client. Build, install on both phones, run the
import (T7) for the first user against production. Document in the README: building, installing,
publishing an update (`eas update --branch preview`), and when a new APK is needed instead.

_Output_: `eas.json`, updates config, README distribution section
_Acceptance_: both phones install the APK and sign in; a visible JS-only change published with
`eas update --branch preview` reaches both phones after reopening the app, without reinstalling;
the first user's Fijos shows the imported history; lint, format and typecheck pass
_Commit_: `chore(release): add eas build and update for android`

Done on `t7-excel-import` (2026-11-09). Hosted project `evenly` (São Paulo), migrations applied with
`supabase db push --remote` (CLI v3 targets the local stack by default). EAS project
`@gtesolin/evenly`; the `preview` environment holds the three `EXPO_PUBLIC_*` values (the key is the
new `sb_publishable_…`). Departures: the EAS keystore's SHA-1 went on a **second** Android OAuth
client, since a client holds one fingerprint; `updates.url` was written by hand instead of
`update:configure`; the OTA check is a real change, the menu's `Versión 1.0.0 · {update id}`. Also
the app icon ("Mitades", `assets/images/`, accent `#2F55D4` for adaptive icon and splash). The
preview APK and the dev build share the package, so a phone holds one at a time.

Measured on production (read-only `supabase db query --remote`): two members in one
household; the first has 14 concepts (2 archived) with entries and a reference rate for every month from
2025-08 to 2026-10 (16 months with November). Both phones signed in and received the OTA. After the
review, EAS manages the Android `versionCode` (`appVersionSource: remote`, `autoIncrement`).

---

### T9 — Menu, theme, household, unarchive and history ✅ done

Done ahead of T8, on `t7-excel-import`. The `⋮` menu becomes a sheet: Grupo familiar (members and
the invite code, shared through Android's share sheet), Tema (Sistema / Claro / Oscuro, through
`Appearance.setColorScheme`, kept in SecureStore), Cerrar sesión and the app version. Conceptos
lists archived concepts with `Desarchivar`. The menu also opens `Evolución de fijos`: every
month's total, a bar per month, the USD estimate and the current month marked `En curso`. A
migration stops a 0 on a shared concept from creating a $0 Compartidos expense (`rls:smoke` case
6). Copy in ARCHITECTURE.md § UI copy.

**Migration to apply**: `npx supabase migration up` (local) and, at T8, against production.

_Output_: `src/app/members.tsx`, `src/app/history.tsx`, menu in `src/app/(tabs)/_layout.tsx`,
theme choice in `src/theme.ts`, `SubScreenHeader` and `InviteCode` in `src/components/ui.tsx`,
`supabase/migrations/20261110000000_zero_amount_no_movement.sql`
_Acceptance_: `npm run fixed:smoke` covers `monthlyTotals`; on the phone the menu opens as a sheet,
the theme switches and survives a restart, the invite code shares, an archived concept comes back,
and Evolución's totals match each month's Fijos footer; lint, format and typecheck pass
_Commit_: `feat(menu): add household, theme, unarchive and history screens`

---

### T10 — Income (v1.1.0) ✅ done

A third tab, **Ingresos**, replacing the "Ingresos" spreadsheet (Google Sheets, outside the repo:
one row per month with `Total ARS`, `Total USD`, and rows of `Concepto`, `USD`, `Precio USD`).
Decided with the maintainer (2026-11-09):

- **Local only**: incomes never reach Supabase; they live in `expo-secure-store` on the phone
  (ARCHITECTURE.md § Income). Private by construction, lost on uninstall unless exported.
- One income = concept, whole amount, currency (`ARS` | `USD`), per month. Dollars convert with
  the month's reference rate from Fijos, not the sheet's per-row `Precio USD`.
- `ARS | USD` display switch as in Fijos. Menu switch **Mostrar dólares** (per phone, default on)
  hides every dollar figure in the app.
- **Importar** picks a file on the phone (an export, or the sheet's rows saved as text);
  **Exportar** writes `ingresos.txt` and shares it, to move to another phone. Native modules
  (`expo-file-system`, `expo-sharing`), so T10 ships as a new APK, `version` 1.1.0.

_Output_: `src/app/(tabs)/income.tsx`, `src/lib/income.ts` (+ `tools/income-smoke.ts`,
`npm run income:smoke`), `src/lib/show-usd.ts`, `CurrencySwitch`, `RateCard` and `TotalFooter`
in `ui.tsx`, USD hidden in Fijos and Evolución when switched off, `app.json` `version` 1.1.0;
`app.config.ts` gives the dev build its own package (`ar.tesolin.evenly.dev`)
_Acceptance_: incomes in ARS and USD per month survive an app restart; the total adds dollars at
the month's rate and shows them apart (`sin convertir`) without one; importing the sheet's file
twice leaves no duplicates; Exportar → Importar round-trips; with Mostrar dólares off no USD appears in
Fijos, Evolución or Ingresos; `income:smoke`, lint, format check and typecheck pass
_Commit_: `feat(income): add local income tab`

#### Where it departed from the plan

- `Importar` / `Exportar` sit under the list, next to the local-storage notice, instead of in the
  header: two text buttons plus the menu didn't fit beside the title.
- Adding an income is a plain button under the list, not a floating one: the footer total already
  takes the bottom.
- The currency is a `En dólares` switch in the sheet (like `Compartido`), not an `ARS | USD`
  segment.
- Import by pasting text was replaced, after trying it on the phone, by picking a file: a pasted
  "Filas" field wasn't understandable. That brought native modules and the `version` bump.
- The rate card shows only once the month has incomes (on an empty month it read as a field to
  fill).
- The dev build got its own package so it installs next to the production APK (ARCHITECTURE.md
  § Distribution).
- Review fixes: a write guard against double taps, no alert when the rate can't be read offline,
  and the rate card and total footer moved to `ui.tsx` (`RateCard`, `TotalFooter`), shared with
  Fijos.

#### Verified on delivery

- `npm run income:smoke` (made-up amounts in the sheet's real shape: merged months, a peso-only
  row, US separators, `$ -`, a BOM, a CSV refused, a tab inside a concept, stored-item checks,
  a peso row inside a merged month failing, bad cells, export
  round-trip, totals with and without a rate), `npm run
fixed:smoke`, `npm run lint`, `npm run format:check`, `npm run typecheck`: pass.
  `npx expo export --platform android` bundles.
- On the Redmi (Evenly Dev, rebuilt with the new native modules): the maintainer confirmed the
  acceptance on 2026-11-10, importing the real sheet as `ingresos.txt` (20 incomes).

### T11 — Savings (v1.2.0) ✅ done

A fourth tab, **Ahorros**, replacing CoinMarketCap's portfolio tracker (7 portfolios summed into
one total, balances only) and adding what it can't hold: pesos and cash dollars. Decided with the
maintainer (2026-11-30):

- **Local only**, like Ingresos: `expo-secure-store`, never Supabase. Each phone holds its owner's
  savings; there is no couple total.
- **Wallets** (`carteras`: Nexo, Binance, Colchón…), each with **balances**: an asset and an
  amount, edited in place. Accumulation only: no transactions, cost basis or profit/loss.
- An asset is `ARS`, `USD` or a crypto coin. Crypto amounts keep decimals (`0,01657 BTC`).
- **Prices**: CoinGecko's public API, no key (`/simple/price` in USD; `/search` to pick a coin),
  fetched when the tab gets focus and when the app comes back from the background. The last
  prices are stored with their time; offline, or on a failed fetch, the tab shows them and says
  how old they are. Pesos convert with the current
  month's reference rate from Fijos; without one they show apart (`sin convertir`), as in Ingresos.
- **Overview**: the total of all wallets, one row per wallet with its total and share, and the
  split by asset. Tapping a wallet opens its balances.
- **`ARS | USD` switch** as in Fijos and Ingresos: total, wallets and chart show in the chosen
  currency. It is always there: the menu's **Mostrar dólares** doesn't apply to Ahorros, where
  dollars and crypto are the point.
- **Daily chart**: the total is stored once per day the tab opens with fresh prices (the day's
  last value wins) and drawn as one column per day with plain `View`s, like Evolución's bars,
  scaled from the lowest day rather than from zero (the total moves well under 1% a day). A day
  the tab wasn't opened leaves a gap. No chart library, so T11 has no native change and ships
  over the air (`app.json` `version` stays 1.1.0). Rejected: a curve, which needs
  `react-native-svg` and a new APK.
- **Exportar / Importar** as in Ingresos (`ahorros.txt`), wallets and daily totals included.
- Glossary: `Ahorros` → `savings`, `cartera` → `wallet`, `saldo` → `balance`.

_Output_: `src/app/(tabs)/savings.tsx`, `src/app/wallet.tsx`, `src/lib/savings.ts` (+
`tools/savings-smoke.ts`, `npm run savings:smoke`), the tab in `src/app/(tabs)/_layout.tsx`,
ARCHITECTURE.md § Savings, § Screens and § UI copy
_Acceptance_: wallets with pesos, dollars and crypto survive an app restart; the total equals the
sum of the wallets at the fetched prices and the month's rate; in airplane mode the tab shows the
last prices and their age instead of failing; without a rate pesos show apart, not as zero;
opening the tab on two days leaves two columns, twice on one day leaves one; Exportar → Importar
round-trips; nothing is written to Supabase; `savings:smoke`, lint, format check and typecheck
pass
_Commit_: `feat(savings): add local savings tab`

#### Where it departed from the plan

- `src/lib/savings-store.ts` was added: the storage and the CoinGecko requests are shared by the
  tab and the wallet screen, so they couldn't live inside one screen as Ingresos' do.
- Wallets are identified by their name (unique ignoring case, whitespace collapsed) and hold one
  balance per asset, so nothing has an id. The route carries the wallet's position, not its name:
  expo-router 58 decodes a param twice, so `50%50` arrived as `50P` and the wallet was
  unreachable.
- The total is a card at the top, not a footer (`TotalFooter` says `Total del mes`), and the
  switch starts on `USD`.
- The amount field takes no thousands dots (`1.500` can't be told from one and a half); the
  amount as understood shows under it. Amounts are above zero and at most `1e15`.
- Ahorros doesn't wait for the month's rate: wallets show at once and the pesos say
  `sin convertir` until it arrives (Ingresos holds everything back until it settles, which
  offline took 7 seconds or more).
- Prices are fetched at most once a minute for the same coins, answered or not, and again when
  the app comes back from the background (a resume fires no focus event). A refused request
  reads like an offline one, so the line says the prices couldn't be updated and from when they
  are.
- The day's total is stored only when nothing was left out (pesos without a rate, a coin without
  a price): a partial total would read as a drop. It is filed under the clock at the moment of
  writing, and zero is a real total.
- The wallet screen shows what a coin is worth from the stored prices; only the tab fetches.
- Added: editing a wallet's name and its optional emoji (shown in the list's circle, with the
  initial as fallback, and next to the title; it goes through Exportar / Importar as a fifth
  `Emoji` column, and a file without it still imports). A wallet type with subtotals (crypto,
  bank, cash) was left out for now.
- Added: renaming a wallet, `Segmented` in `ui.tsx` (the menu's Tema choice, now shared with the
  balance sheet's `Pesos | Dólares | Cripto`), and `Sheet` scrolling when it is taller than the
  room above the keyboard (the coin search didn't fit with it open).
- With Mostrar dólares off, the hint under a missing rate says to turn it on: Fijos only shows
  its rate card with it on.
- `package-lock.json` now says `1.2.0` like `package.json` (the maintainer's bump).
- Added after trying it on the phone: an eye in the header of Ahorros and of each wallet that
  hides every amount (`••••`); per phone and kept across restarts. It doesn't touch the other
  tabs (Fijos, Compartidos and Ingresos still show everything).
- Added after trying it on the phone: coins show their logo (the eight quick picks carry theirs,
  a search result brings its own, any other held coin is asked for once and kept), pesos and
  dollars a 🇦🇷 and a 💵, and the placeholders lost their `Ej.:` in Ahorros (Fijos, Ingresos and
  Compartidos still have it).
- Added after trying it on the phone: when choosing a coin, the seven held in CoinMarketCap
  (`USDT`, `USDC`, `BTC`, `ETH`, `BNB`, `NEXO`, `ADA`) and `XAUT` are offered as buttons, narrowed as you
  type; `Buscar` still finds any other (`SUGGESTED_COINS` and `suggestCoins` in `savings.ts`).
- With four tabs `Compartidos` was cut off: the tab labels are 12 sp (`type.caption`), and the
  label is centred in the tap area (the navigator pins it to the top of the tab, so the ripple
  showed it off-centre).

#### Review fixes

A max-effort review (six independent angles, each finding verified, then a sweep) found 26
defects; all were fixed:

- The day was cached per mount by React Compiler and never advanced; it is now read on focus, on
  return from the background and, for the stored total, at the moment of writing.
- A coin called `constructor` made the total `NaN`, which was stored as `null` and locked the
  savings for good (an overflow did the same). Prices are looked up by own key, nothing
  non-finite is valued, every write is checked with `isSavings`, and `Importar` can replace
  unreadable data.
- Prices, the day and the rate refresh on return from the background; the 10-second timeout
  covers the answer's body; the once-a-minute limit counts refused requests; `offline` is cleared
  when the prices are fresh; a partial answer keeps the other coins' last price.
- Wallet rows and the split by asset no longer read `US$ 0` / `0 %` for what can't be valued;
  small shares read `< 1 %`, small dollar values show cents, and small amounts show every digit.
- Importar refuses an empty file, says what it would erase, is strict about numbers and days,
  runs in linear time, and singular counts read `1 cartera`. Exportar works with only daily
  totals. A wallet called `Cartera` or `Día` no longer reads as a header, and names that differ
  only in whitespace no longer collapse into one on re-import.
- One write queue for every screen; a stale search answer can't land in a reopened sheet; the
  wallet screen no longer flashes on rename; editing a balance keeps its place; a wallet that no
  longer exists says so; the stale-prices time is 24-hour; failures from the coin search are in
  Spanish.

#### What ran

- `npm run savings:smoke` (made-up amounts: totals with and without a rate, an unpriced coin, an
  asset named like an `Object` member, an overflow, the sum of the wallets, the split by asset,
  two days and twice on one day, zero totals, chart gaps and scale, amounts as typed and back
  into the field down to `1e-25`, export round-trip with an empty wallet, tiny amounts, CRLF and
  wallets named like the headers, files with nothing in them, bad numbers and dates naming the
  line, stored-value and CoinGecko-answer checks), `npm run income:smoke`,
  `npm run fixed:smoke`, `npm run shared:smoke`, `npm run lint`, `npm run format:check`,
  `npm run typecheck`: pass. `npx expo export --platform android` bundles, and the React
  Compiler compiles the new screens, the hook and `ui.tsx` without bailing out.
- CoinGecko without a key answered `/simple/price` and `/search` on 2026-11-30 (curl).
- On the Redmi (Evenly Dev): the maintainer tried the tab as the changes landed, from the first
  build to the last (2026-11-30 and 2026-12-01), and on 2026-12-01 found it in order. What it
  caught is under "Added after trying it on the phone": the cut-off `Compartidos` and its
  off-centre ripple, the coin quick picks, the logos, the `Ej.:` placeholders, the emoji and the
  eye. The checks by item (airplane mode, two days, Exportar → Importar) were not reported one by
  one.
- Not reported either way: `Sheet` scrolling in the menu, rate and concept sheets, and returning
  to Ahorros from the background; nothing was reported wrong.

---

## Backlog

Things found while executing the board and deliberately left. Each one says why it was left and
who it belongs to. Shortcuts inside code are `ponytail:` comments instead.

| ID  | What                                                         | Why it was left                                                                                                                                                                                                                                                                                                                 | Belongs to |
| --- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| B1  | ~~Import the second member's fixed-cost spreadsheet~~        | ✅ done 2026-11-09: one sheet per month (June–November 2026), es-AR amounts, no `Valor dolar`, so not T7's script; a one-off SQL insert against production. 9 concepts, 53 entries, totals as paid (not halved); the shared `Flow` left without history                                                                         | —          |
| B2  | ~~Import this month's shared expenses once the app is live~~ | ✅ done 2026-11-09: November's Tricount (6 expenses) loaded by one-off SQL against production; Alquiler and its reimbursement deleted (settled outside the app); Flow + Cel entered through the second member's shared fixed concept; both members' `joined_on` moved to 2026-11-01 so earlier-dated expenses have participants | —          |
