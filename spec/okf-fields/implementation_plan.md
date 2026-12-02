---
status: approved
---

# Add OKF fields to new notes, opt-in, globally and per template

An opt-in **Add OKF fields** setting makes each new note follow the [Open Knowledge Format](https://okf.md/spec/) (OKF, v0.3), which requires one non-empty `type` on every note. With it on, the note gets:

- `type`: the template's type.
- `description`: a one-line description of the new note, written by the model.
- `resource`: the web address the note is about.
- `generated`: who wrote the note and when.
- `created`: the moment the note was written.

The setting is off by default and can be set globally and per template. With it off, the output is exactly what it is today. The type field suggests the types already used in the vault.

**Related documents**
- [Product](../obsidian-inference-machine/product.md)

## User Review Required

> [!IMPORTANT]
> **With OKF fields on, some carried properties are replaced or dropped.** The source note's `type`, `description`, `created`, `generated` and `resource` are never copied as they are:
> - The plugin writes its own `type`, `description`, `created` and `generated`.
> - `resource` gets the same web address, worked out from the source.
> - A `status` that is exactly `draft` isn't copied (Q87).
> - Everything else is carried as today.

> [!IMPORTANT]
> **With OKF fields on, every run sends one more request.** It's a short request after the main one, asking the model for the `description` (Q80). It sends the new note's body, not the source. Its progress shows in the popup as **Description**. A failure doesn't fail the run: the key is left out, and the preview's warnings say why.

> [!NOTE]
> **Key order with OKF fields on.** OKF doesn't care about key order, but the vault's migrated notes use this one:
> - `type` is always first.
> - `description` takes the place of a carried `description` key, or goes right after `type`.
> - `created` stays where the template puts it. If the template has none, it's added after `type`, or after `description` when that's there.
> - `generated` goes right after `created`.
> - `resource` goes right after `source`, or after `generated` when there's no `source`.
> - `tags` stay last, as today.

> [!NOTE]
> **Exact YAML for two keys.** With OKF fields on, the frontmatter is written one key at a time, so the plugin controls two values exactly:
> - `generated.at` is always written in double quotes, so it stays text.
> - `description` is written plain when YAML allows it, and in JSON-style double quotes otherwise. It's never folded across lines.
>
> With OKF fields off, the frontmatter is written in one piece, as today, so the output is byte-for-byte unchanged.

> [!NOTE]
> **What the template sets still counts:**
> - A template property named `description` that renders non-empty is kept, and no description request is sent.
> - A template property named `type` is replaced by the OKF type.
> - A template's `created` keeps its place, but its value becomes the run's full local date and time (Q83).
> - A `resource` the template sets is kept.

## Open Questions

None at this time. The decisions behind this plan are Q75 to Q87, all as recommended (with the revised recommendations for Q76, Q79 and Q83):

- **Opt-in (Q75 A):** a global **Add OKF fields** setting, off by default. A template can be set to **Inherit**, **On** or **Off**.
- **The source's type (Q76 B, Q86 A):** the popup offers **Keep the source's type (X)** as an explicit choice for one run, never selected by default and never remembered.
  - It's offered only when the source has a real type: a non-empty text or number, or a list with a single item.
  - `New`, the vault's "not typed yet" placeholder, counts as no type and is never written.
- **No type (Q77 A):** with OKF fields on and no type, the popup asks for one, and **Run** stays disabled until it's filled. A selection-submenu run that would start straight away waits in the popup instead.
- **Default type (Q78 A):** an optional **Default type** in settings, empty to start, used by templates that don't set their own.
- **Suggestions (Q79 A, revised):** the type fields suggest the `type` values already used in the vault, plus an optional **Suggested types** list in settings. They filter as you type, with the most-used first. Any value can be typed, with no warning.
- **Description (Q80 A):** a separate short request after the main one.
- **Built-in templates (Q81 A):** none get a default type.
- **Popup (Q82 A):** a **Type** field when OKF fields are on for the template. A changed type is remembered per template, like engine and location. **Use template settings** clears it, and changing the template's type in the editor resets it.
- **Timestamps (Q83 A, revised):** `created` and `generated.at` are the moment the run started. `created` is written as a full local date and time, `2026-11-30T09:15:00`, and `generated.at` adds the offset, `"2026-11-30T09:15:00-08:00"`.
- **Scope (Q84 A):** other OKF rules, such as reserved file names and `# Citations`, are out of scope. The **References** heading and its link stay as they are, because the vault's tools recognize the plugin's notes by them.
- **The vocabulary (Q85 A):** the vault's 27 type names don't ship in the plugin. The user can paste them into **Suggested types**.
- **`status: draft` (Q87 A):** isn't copied with OKF fields on.

Three smaller rules, decided here:
- **Description rules:** a `description` that breaks the rules is left out, never trimmed. That covers more than 25 words, starting with "This note/page/article" or "A summary of", using "my", "our" or "the user's", or remarking on empty or placeholder content.
- **`generated.by`:** always `tool:inference-machine`, with no version.
- **`resource`:** the source's `resource`, else its `source` when that's an `http(s)` address. It's left out otherwise, and read from the source even when copying the source's frontmatter is off.

## Proposed Changes

### Settings and state

#### [MODIFY] `src/core/schema.ts`
- [x] **TASK-1:** Add the OKF fields to the data model:
  - `GlobalSettings`:
    - `okfFields: boolean`: the global switch.
    - `okfType?: string`: the default type.
    - `suggestedTypes: string[]`.
  - `Template`:
    - `okfFields?: boolean`: undefined means inherit.
    - `okfType?: string`.
  - `TemplateChoices`: `okfType?: string`.
  - Document each field with its Q-id.

#### [MODIFY] `src/core/defaults.ts`, `src/core/data-validation.ts`
- [x] **TASK-2:** Defaults and loading:
  - **Defaults:** `okfFields: false` and `suggestedTypes: []` in `RunDefaults`, `DEFAULTS` and `defaultGlobalSettings()`.
  - **`fillGlobal`:**
    - Reads `okfFields`, which must be a boolean.
    - Reads `okfType`, trimmed. An empty value is dropped.
    - Reads `suggestedTypes`, a list of non-empty trimmed strings with duplicates removed. A problem message names any entry that was left out, as `excludedProperties` does.
  - **`checkTemplate`:** reads `okfFields`, which is added to `OPTIONAL_BOOLEAN_FIELDS`, and `okfType`, a trimmed string where empty means unset. Import and export pick both up through `checkTemplate`.
  - **`fillUiState`:** reads `templateChoices[id].okfType` when it's a non-empty string.

#### [MODIFY] `src/core/ui-state.ts`
- [x] **TASK-3:** Remembered type, under Q61 and Q62:
  - `changedChoiceFields` also reports `okfType` when the template's `okfType` or `okfFields` changed.
  - `hasChoices` counts a remembered `okfType`.
  - The field type used by `forgetChoices` and `rememberChoice` includes `okfType`.

### Core rules

#### [NEW] `src/core/okf.ts`
- [x] **TASK-4:** Pure helpers for OKF fields, each with TSDoc:
  - `PLACEHOLDER_TYPE = 'New'`.
  - `sourceType(properties)`: the source's real type, or undefined (Q76, Q86).
    - A text or number value counts.
    - A list with a single item counts as that item.
    - Empty values, other lists, other kinds of value, and `New` (in any case) count as no type.
    - Keys are matched case-insensitively.
  - `okfResource(properties)`: the source's `resource`, else its `source` when that's an `http(s)` address, else undefined.
  - `localDateTime(now)` gives `YYYY-MM-DDTHH:mm:ss`, and `offsetDateTime(now)` gives the same followed by `±HH:MM`, both from the local time zone.
  - `rankTypes(counts, suggested, query)`:
    - Merges the vault's type counts with the suggested types, dropping `New`, empty values and case-insensitive duplicates. The vault's spelling wins over a suggested one.
    - Sorts by count, highest first, then by name.
    - Keeps the names that contain `query`, ignoring case.
  - `applyOkfFields(frontmatter, fields)`: returns the ordered list of keys and values with the OKF keys in place, following the order rules in the notes above.
    - `fields` is `{ type, description?, created, generatedAt, resource? }`.
    - It drops a carried `status: draft`.
    - It never writes an empty `description`.
  - `yamlScalar(text)`: writes a string plain when that's safe in YAML. Otherwise, and for anything that would read as a boolean, a number, null or a date, it uses `JSON.stringify`.
    - Plain means it starts with a letter or digit, is one line, has no `: ` and no ` #`, and doesn't end with `:` or a space.
  - `okfFrontmatter(entries, stringify)`: writes the frontmatter key by key with the given `stringifyYaml`.
    - `description` goes through `yamlScalar`.
    - `generated` is written as two indented lines, `by: tool:inference-machine` and `at: "<offset time>"`.
    - Writing key by key means no long value is folded.

#### [NEW] `src/core/description-request.ts`
- [x] **TASK-5:** The description request (Q80):
  - `buildDescriptionRequest({ title, body })`: the system prompt states the rules.
    - One line of at most 25 words, describing the text given.
    - Start with what the content does ("Explains…", "Compares…").
    - Never "This note/page/article…" or "A summary of…".
    - No "my", "our" or "the user's".
    - No remarks that the content is empty or a placeholder.
    - No quotes around it.
  - `parseDescription(raw)`:
    - Cleans the answer: removes reasoning with `stripReasoning`, takes the first non-empty line, and removes a leading `Description:` label, wrapping quotes and trailing whitespace.
    - Returns the line, or undefined when it breaks a rule. That covers more than 25 words, a forbidden opening, a forbidden pronoun, or an empty or placeholder remark.
  - `requestDescription(complete, request)`: returns `{ description?, notice? }`. The notice explains a left-out description.

#### [MODIFY] `src/core/resolve.ts`
- [x] **TASK-6:** Resolve OKF settings for a run:
  - `PopupOverrides` gains `okfType?: string` and `keepSourceType?: boolean`.
  - `RunConfig` gains `okf: { enabled: boolean; type?: string; keepSourceType: boolean }`.
    - `enabled` comes from the template, then the global setting, then the default (`false`).
    - `type` comes from the popup, then the template, then the global `okfType`.
  - Each layer is recorded in `sources`, as for other fields.

#### [MODIFY] `src/core/output.ts`
- [x] **TASK-7:** `assembleNote` gains an optional `okf` input (`{ type, description?, created, generatedAt, resource? }`).
  - **Without it:** the code path is unchanged, so the output is byte-for-byte as today.
  - **With it:**
    - The source and AI layers' `type`, `description`, `created`, `generated` and `resource` are skipped.
    - A template `type` is replaced, and a template `created` keeps its position and gets the OKF value.
    - `applyOkfFields` orders the keys, then `okfFrontmatter` writes them.
    - `omitEmptyProperties` still applies to the other keys.

#### [MODIFY] `src/core/compose.ts`
- [x] **TASK-8:** OKF fields in the composed note:
  - `ComposedNote` exposes the rendered `body`, for the description request, and whether the template set a non-empty `description` property.
  - `AssembleExtras` gains `description?`.
  - When `config.okf.enabled`, `composeNote` builds the `okf` input:
    - `type` is `sourceType(note.properties)` when `keepSourceType` is set, else `config.okf.type`.
    - `created` is `localDateTime(now)` and `generatedAt` is `offsetDateTime(now)`.
    - `resource` is `okfResource(note.properties)`.
    - `description` is the template's own value, else the extra.

### Run

#### [MODIFY] `src/run/run-controller.ts`
- [x] **TASK-9:** Running with OKF fields:
  - Right after the engine check, a run with `config.okf.enabled` and no type fails before any request is sent, with a message saying which template needs a type. This backs up the popup's check (Q77).
  - `RequestName` gains `'description'`.
  - After `composeNote`, when OKF fields are on and the template sets no `description`, `requestDescription` is sent with the composed body, tracked as `description`.
    - A failure or a rejected line adds a notice and leaves the key out.
    - Otherwise the status is `skipped`.
  - `composed.assemble({ link, images, description })`.

### Vault and UI

#### [NEW] `src/obsidian/type-index.ts`
- [x] **TASK-10:** `vaultTypeCounts(app)`:
  - Counts the `type` value in each Markdown file's cached frontmatter (`metadataCache.getFileCache(file)?.frontmatter`) through `sourceType`, so `New`, lists and empty values are left out.
  - Computed when a suggestion list opens; nothing is kept between openings.

#### [NEW] `src/ui/type-suggest.ts`
- [x] **TASK-11:** `TypeSuggest extends AbstractInputSuggest<string>`, modeled on `FolderSuggest`:
  - `getSuggestions(query)` returns `rankTypes(vaultTypeCounts(app), store.data.globalSettings.suggestedTypes, query)`.
  - Picking a value fills the input and fires its change handler. Free text stays allowed.

#### [MODIFY] `src/ui/settings-tab.ts`
- [ ] **TASK-12:** A new **OKF fields** group after **Carry over from the source**:
  - **Add OKF fields**: a toggle for `okfFields`, with the description "Give new notes a type, description, resource and generated fields (Open Knowledge Format)."
  - **Default type**: a text field for `okfType` with `TypeSuggest`, and the description "Used by templates that don't set their own type."
  - **Suggested types**: a text area for `suggestedTypes`, one per line or comma-separated, with the description "Offered in type fields alongside the types your vault already uses."

#### [MODIFY] `src/ui/template-editor.ts`
- [ ] **TASK-13:** OKF fields in the template editor:
  - **OKF fields**: Inherit (On or Off, as inherited), On or Off, using `triState`.
  - **OKF type**: a text field with `TypeSuggest`. Its placeholder shows the inherited default type, or "No default type". It's shown when OKF fields resolve to on for this template.
  - `save()` trims `okfType`, and an empty value means unset. It forgets the remembered `okfType` through `changedChoiceFields` (TASK-3).

#### [MODIFY] `src/ui/derive-modal.ts`
- [ ] **TASK-14:** OKF fields in the popup:
  - **Type row:** when the resolved config has `okf.enabled`, a **Type** row with a text field and `TypeSuggest` is shown under **Output location**.
    - The field starts with the remembered `okfType`, else the template's, else the global default.
    - Typing remembers it per template (Q82).
  - **Keep the source's type:** when `sourceType` finds a real type in the source, a dropdown in the row offers **Use this type** (the default) and **Keep the source's type (X)**.
    - The choice lasts for this popup only and isn't remembered (Q76).
    - It's passed as `keepSourceType`.
  - **No type:** with no type and the source's type not kept, the row shows "Choose a type: OKF fields are on for this template." in the error style, and `updateRunButton` keeps **Run** disabled. A `runNow` open waits for the type (Q77).
  - **Reset:** **Use template settings** also forgets `okfType`, and its description mentions the type.
  - **Progress:** `REQUEST_LABELS` gains `description: 'Description'`, and the progress rows include it.

### Tests and docs

#### [MODIFY] `test/core/*.test.ts`, `test/run/run-controller.test.ts`, `test/obsidian/settings-store.test.ts` and [NEW] `test/core/okf.test.ts`, `test/core/description-request.test.ts`
- [ ] **TASK-15:** Unit tests:
  - **`okf.ts` helpers:**
    - `sourceType`: text, number, single-item list, `New`, empty, multi-item list.
    - `okfResource`: `resource` wins, an `http(s)` `source` is used, a non-web `source` isn't.
    - Timestamps with positive, negative and zero offsets.
    - `rankTypes`: merge, sort, filter, `New` dropped.
    - `applyOkfFields`: each placement rule, `status: draft` dropped, other `status` values kept.
    - `yamlScalar`: plain versus quoted cases.
  - **`description-request.ts`:** each rejection rule, label and quote stripping, and the 25-word limit.
  - **`assembleNote`:**
    - Without `okf`, the output equals today's output for the existing fixtures.
    - With `okf`, it reproduces the vault example's key order and form, using a synthetic web-clipping source.
  - **Resolution:** template Off beats global On, and template On beats global Off. The type layers are popup, template, then global.
  - **Data loading:** the new fields in `fillGlobal`, `checkTemplate`, `fillUiState` and `changedChoiceFields`.
  - **Run controller:**
    - A run with OKF fields on and no type sends nothing.
    - The description request is sent after the main one and skipped when the template sets `description`.
    - A failed description is left out, with a notice.

#### [NEW] `test/e2e/specs/okf.e2e.ts`
- [ ] **TASK-16:** End-to-end scenarios in real Obsidian, using a synthetic web-clipping note (`example.com` addresses) and an engine stub:
  1. **OKF on:** the saved note's frontmatter matches the example's form, with `type` first, `created`, the quoted `generated.at`, `resource` after `source`, `description` and `tags`, and the **References** section unchanged.
  2. **OKF off:** the saved note is identical to one saved without this feature.
  3. **Template Off, global On:** the output is unchanged.
  4. **Keep the source's type:** a source with `type: Webpage Clipping` offers **Keep the source's type**. A source with `type: New` doesn't, and `New` isn't written.
  5. **No type:** with no type set, **Run** is disabled until a type is typed.
  6. **Suggestions:** the type field suggests a type used by another vault note, filtered by the typed text.

#### [MODIFY] `README.md`
- [ ] **TASK-17:** Document **OKF fields**:
  - What each key gets, and where it goes.
  - Opt-in globally and per template.
  - The popup's **Type** row and **Keep the source's type**.
  - The extra description request.
  - **Suggested types**.
  - A link to the OKF spec.

## Verification Plan

### Automated Tests
This project uses Vitest with enforced coverage thresholds, and wdio-obsidian-service end-to-end tests, rather than scratch scripts. The same applied to the previous specs.
1. `npm test`: every unit test in TASK-15 passes, with the coverage thresholds met. The existing `assembleNote`, compose and run-controller tests pass unchanged, which shows the OKF-off output is unchanged.
2. `npm run lint` and `npm run build` pass.
3. The full end-to-end suite passes, including the new `okf.e2e.ts`. That covers desktop on the latest and earliest supported Obsidian, and mobile emulation.

### Manual Verification
1. **OKF on:**
   - In **Settings → Inference Machine → OKF fields**, turn on **Add OKF fields** and paste the vault's type names into **Suggested types**.
   - Open a web clipping (with `type: Webpage Clipping`, `source: https://…` and `created`) and open the popup.
   - Pick a summary template. Expect a **Type** row whose suggestions include `Webpage Summary`.
   - Choose it and run. In the preview, expect:
     - `type: Webpage Summary` first.
     - `created` with today's date and the run's time.
     - `generated` with `by: tool:inference-machine` and a quoted `at` with your offset.
     - `resource` after `source`.
     - A one-line `description` that starts with a verb.
     - The source's other keys.
     - The **References** link at the end.
2. **Vault audit:** save the note, then ask the obsidian-okf session to run `okfmeta audit` on it. Expect no fixes.
3. **Template Off:** in the template editor, set **OKF fields** to **Off** and run again. Expect the same frontmatter as before this feature.
4. **The source's type:**
   - Open a note with `type: New`. Expect no **Keep the source's type** choice.
   - Open the web clipping and choose **Keep the source's type (Webpage Clipping)**. Expect `type: Webpage Clipping`.
   - Reopen the popup. Expect the template's type again.
5. **No type:** with no default type, and a template with no type, open the popup. Expect **Run** disabled until a type is entered.
6. **Description request:** use an engine that is slow to answer and watch the progress rows. Expect **Description** to run after **Main output**.

## Visual design application
Nothing to apply: no `design-system.md` or `art-bible.md` exists for this product. The new rows reuse Obsidian's own `Setting` controls and the `im-invalid` error style.
