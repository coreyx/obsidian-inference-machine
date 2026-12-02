# Walkthrough: OKF fields on new notes, opt-in, globally and per template

**Add OKF fields** makes each new note follow the [Open Knowledge Format](https://okf.md/spec/). It's off by default and can be set globally and per template. With it on, the note gets:
- `type`
- a one-line `description`, written by the model in a separate request
- `created`, with the time the note was written
- `generated`
- `resource`

They're written in the order the vault's migrated notes use. With it off, the output is byte-for-byte as before.

The decisions (Q75 to Q87) and the task list are in [`implementation_plan.md`](./implementation_plan.md). The product is described in [`product.md`](../obsidian-inference-machine/product.md).

## What Was Implemented

### 1. Settings and state (TASK-1 to TASK-3)
- **`core/schema.ts`, `core/defaults.ts`:**
  - `GlobalSettings` gains `okfFields` (default `false`), an optional `okfType` and `suggestedTypes` (`[]`).
  - `Template` gains an optional `okfFields` and `okfType`.
  - `TemplateChoices` gains `okfType`.
- **`core/data-validation.ts`:**
  - `fillGlobal`, `checkTemplate` and `fillUiState` read the new fields.
  - Types are trimmed, and an empty type means unset.
  - Duplicate suggested types (ignoring case) are dropped, and a problem is reported for entries that aren't text.
- **`core/ui-state.ts`:**
  - New `CHOICE_FIELDS` list.
  - `hasChoices` counts a remembered type.
  - `pruneChoices` forgets every field of a deleted template, the type included.
  - `changedChoiceFields` reports `okfType` when the template's type or OKF switch changed.

### 2. Core rules (TASK-4 to TASK-8)
- **`core/okf.ts`** (new), with pure helpers:
  - **Source type:** `sourceType` and `typeName`. Text, numbers and a list with a single item count. `New`, empty values and longer lists count as no type.
  - **Resource:** `okfResource`, the source's `resource`, else a web `source`.
  - **Timestamps:** `localDateTime` and `offsetDateTime`.
  - **Suggestions:** `rankTypes`.
  - **Key order:** `applyOkfFields`.
  - **YAML:** `yamlScalar` and `okfFrontmatter`. With OKF fields on, the frontmatter is written one key at a time:
    - `description` is plain when YAML allows it, and JSON-quoted otherwise.
    - `generated.at` is always quoted.
    - `created` is written plain.
- **`core/description-request.ts`** (new): the request, its rules, and `parseDescription`.
  - **Rules for the line:** at most 25 words, no "This note…" or "A summary of…" opening, no "my", "our" or "the user's", and no remarks that the content is empty or a placeholder.
  - **A rejected line is left out, never trimmed.**
  - **Change during TASK-16:** a line that is a Markdown heading is also rejected. The end-to-end mock server replied to everything with a summary starting `## Summary`, which showed the gap.
- **`core/resolve.ts`:** `RunConfig.okf` is `{ enabled, type?, keepSourceType }`.
  - `enabled` comes from the template, then the global setting.
  - `type` comes from the popup, then the template, then the global default.
- **`core/output.ts`:** `assembleNote` takes an optional `okf`.
  - Without it, the code path is unchanged.
  - With it:
    - A source `status: draft` is skipped (Q87).
    - Carried and template keys keep their positions with the OKF values: a `description` the source had is replaced in place, and the template's `created` stays where it is.
- **`core/compose.ts`:** exposes the rendered `body` and the template's own `description`, and builds the OKF fields when the note is assembled.

### 3. Run (TASK-9)
- **`run/run-controller.ts`:**
  - **No type, no requests:** with OKF fields on and no type, the run fails before sending anything, naming the template (Q77).
  - **Description request:** when the template sets no `description`, the request is sent after the main one, with the new note's name and body, and tracked as `description`.
    - With OKF fields off, the request doesn't exist and reports no status, so existing progress expectations are unchanged.
    - A failure or rejected line becomes a preview warning.

### 4. Vault and UI (TASK-10 to TASK-14)
- **`obsidian/type-index.ts`** (new): `vaultTypeCounts` reads every note's `type` from the metadata cache each time a suggestion list opens.
- **`ui/type-suggest.ts`** (new): `TypeSuggest` suggests the vault's types and the suggested types, filtered as you type.
- **`ui/settings-tab.ts`:** a new **OKF fields** group with:
  - **Add OKF fields**.
  - **Default type**, with suggestions.
  - **Suggested types**, a text area taking one type per line or comma-separated types.
- **`ui/template-editor.ts`:** an **OKF fields** section with **Inherit / On / Off**, and an **OKF type** field shown while OKF fields apply.
- **`ui/derive-modal.ts`:**
  - **Type row:** shown under **Output location** when OKF fields apply. It's filled with the type in use, a change is remembered per template, and emptying the field goes back to the template's type.
  - **Keep the source's type:** a one-run choice, shown only when the source has a real type. It's reset when the source note changes.
  - **No type:** **Run** and Mod+Enter stay disabled, including for a submenu run that would otherwise start at once.
  - **Use template settings:** also forgets the type.
  - **Progress list:** shows **Description** when OKF fields are on.
- **`eslint.config.mts`:** `OKF` and `Open Knowledge Format` were added to the sentence-case rule's brand names. Otherwise the rule wants "Okf fields". This was a small change outside the plan.

### 5. Documentation (TASK-17)
- **`README.md`:**
  - A new **OKF fields** section covering each key, where it goes, the popup's **Type** row, and suggestions.
  - A bullet under **What a template sets**.
  - A line under **Network use and privacy** about the extra request.

## Verification & Test Results

### Automated Tests
I ran `npm test` (Vitest with the coverage thresholds): **28 files, 455 tests passed**. Line coverage is 100% for `okf.ts`, `description-request.ts`, `compose.ts`, `output.ts` and `type-index.ts`. Overall line coverage is 99.39%.
- **`okf.ts`:**
  - `sourceType` and `okfResource`.
  - Timestamps at negative, positive and zero offsets.
  - `rankTypes` merging, sorting and filtering.
  - Each placement rule in `applyOkfFields`.
  - `yamlScalar` writing plain or quoted, checked by parsing the result back.
  - The vault example's exact frontmatter.

  **Passed.**
- **`description-request.ts`:** each rejection rule, removing a label, list marker or wrapping quotes, and the 25-word limit. **Passed.**
- **`assembleNote`:**
  - With OKF fields on, a synthetic clipping produces the vault example's frontmatter and References section exactly.
  - Only the source's `status: draft` is dropped.
  - With OKF fields off, the output is unchanged.

  **Passed.**
- **`composeNote`:**
  - The template's type, the source's type when kept (never `New`), and the template's own `description` and `resource`.
  - No OKF fields when they're off or there's no type.

  **Passed.**
- **Resolution, loading and remembered choices:**
  - Template Off beats global On.
  - The type layers apply in order.
  - The new fields load, round-trip without a rewrite, and are pruned with their template.

  **Passed.**
- **Run controller:**
  - No requests without a type.
  - The kept source type.
  - The description request after the main one, with the note's name and body.
  - A failed or rejected description gives a warning.
  - No description request when OKF fields are off or the template writes its own.

  **Passed.**
- **End to end** (new `test/e2e/specs/okf.e2e.ts`, in real Obsidian, latest and earliest supported):
  1. **OKF on:** a synthetic web clipping gives a summary with keys in the order `type, created, generated, title, source, resource, author, published, description, tags`. `generated.at` is quoted and matches `created` plus an offset. The source's `status: draft` and type are gone, and the References link is unchanged.
  2. **OKF off and template Off:** the note is identical with OKF fields off globally and with the template set to Off while the global setting is On.
  3. **The source's type:** a `type: New` source offers no choice. A `Webpage Clipping` source offers it, keeping it writes that type, and the next popup is back to the template's type.
  4. **No type:** **Run** is disabled with the "Choose a type" message. Typing shows the vault's `Webpage Clipping` and the suggested `Video Summary`, and picking one enables **Run**.

  **Passed.**
  - **First try:** the fourth scenario failed with an invalid selector in the test itself (a text selector after a descendant combinator), not a plugin bug.
  - **Fix:** I rewrote the selector and it passed.

### Regression Testing
- **End to end:** the full suite ran in real Obsidian, and **all 21 spec files passed**. That covers the latest and earliest desktop Obsidian and mobile emulation. It includes the existing popup, selection, trigger and remembering scenarios, which run with OKF fields off, the default.
- **Lint and build:** `eslint .` and the production build pass. The one remaining lint warning, about `fetch` in `transport.ts`, was already there.
- **Two commit slips, both fixed by a follow-up commit rather than a rewrite:**
  - **TASK-6:** committed with one failing assertion, because a pipe hid the test run's exit code. The test expected the OKF switch's layer to be `default`, but every install has the global setting. Fixed by 6b322eb.
  - **TASK-8:** committed with a lint error, an unneeded type assertion in a test. Fixed by a7a5b9f.

## Manual Verification

The automated tests use a mock model. These steps cover a real model's description, your own vault's types, and the vault's audit. Steps 4 to 6 are also covered by the end-to-end tests in `test/e2e/specs/okf.e2e.ts`. Step 4 was added after the wrap-up.

1. **Turn it on:** in **Settings → Inference Machine → OKF fields**, turn on **Add OKF fields**. Paste your vault's type names into **Suggested types**, one per line.
2. **Run on a web clipping:**
   - Open a web clipping (`type: Webpage Clipping`, `source: https://…`) and open the popup.
   - Pick your summary template and type `Webp` in **Type**. Expect `Webpage Summary` among the suggestions. Pick it.
   - Run. In the preview, expect:
     - `type: Webpage Summary` first.
     - `created` with today's date and the run's time.
     - `generated` with `by: tool:inference-machine` and a quoted `at` with your offset.
     - `resource` right after `source`.
     - A one-line `description` that starts with a verb and is about the summary.
     - The clipping's other keys, without `status: draft`.
     - **References** at the end.
3. **Vault audit:** save the note, then ask the obsidian-okf session to run `okfmeta audit` on it. Expect no fixes.
4. **Remembered type:** reopen the popup on another clipping. Expect **Type** to show `Webpage Summary`, and **Use template settings** to forget it.
5. **Template Off:** in the template's editor, set **OKF fields** to **Off** and run again. Expect the frontmatter as it was before this feature, with the clipping's `type` and `status` copied.
6. **No type:** on a note with `type: New`, with a template that has no type and no **Default type** set, expect no **Keep the source's type** choice, and **Run** disabled until you enter a type.
7. **Description from your model:** with a reasoning model or a small local one, run a few notes. If a description is left out, expect the preview's warnings to say why.

## Follow-ups
- **The next specs:** `spec/source-provenance-properties` (the source note and its commit as properties), then `spec/edit-existing-notes`. Their decisions, Q88 to Q98, are settled.
- **Other OKF rules:** the `index.md`/`log.md` reserved names and `# Citations` were left out on purpose (Q84).
- **The description request isn't size-checked against the context window.** It sends the new note, which is normally far shorter than the source. A very long template output on a small local model could exceed it.
- **The vocabulary file:** if the obsidian-okf tools ever export the type vocabulary as a file in the vault, **Suggested types** could read it instead of a pasted list (Q85 C).
