# Release notes

## 0.6.0 (2026-12-01)

New notes can now carry the frontmatter the [Open Knowledge Format](https://okf.md/spec/) asks for. To update now, run **BRAT: Plugins: Check for updates to all beta plugins and UPDATE** from the command palette.

### OKF fields, when you want them

Turn on **Add OKF fields** in **Settings → Inference Machine → OKF fields**, or for a single template in its editor. It's off by default, and with it off your notes are written exactly as before. With it on, each new note starts with:

- `type`: the template's **OKF type**, or the **Default type** from the settings.
- `created`: the date and time the note was written.
- `generated`: `by: tool:inference-machine`, and the same time with your time zone's offset.

It also gets a `resource` with the web address the note is about, right after `source`, and a one-line `description` of the new note. The model writes the description in a short extra request after the main one. If the answer isn't a usable one-liner, the note gets no description and the preview says why.

The source's `type`, `description` and `created` aren't copied into the new note, and neither is `status: draft`.

### Choosing the type

With OKF fields on, the popup has a **Type** row:

- It suggests the types your notes already use, plus any you list under **Suggested types** in the settings. You can also type a new one.
- A type you enter is remembered for that template. **Use template settings** forgets it.
- If the source note has a type of its own, **Keep the source's type** uses it for that one run.
- `type: New` counts as no type. **Run** stays disabled until the note has a type.

## 0.5.0 (2026-11-26)

You can now run a template on just part of a note. To update now, run **BRAT: Plugins: Check for updates to all beta plugins and UPDATE** from the command palette.

### Right-click selected text

Select text in a note and right-click it:

- **Derive from selection** opens the popup on just that text. Next to the source note it says **Selection only**, with a word count. Pick the template, engine and location as usual, or click **Use whole note** to go back to the whole note.
- **Derive selection with** lists your templates. Pick one and it runs straight away, with that template's remembered engine and location. You still get the preview, unless the template skips it.

**Inference Machine: Derive from selection** in the command palette does the same as the first item. It's only offered while text is selected, so you can give it a hotkey.

### What the engine sees

The engine gets the selected text instead of the whole note, and AI tagging describes the selection too. Your templates work on a selection as they are. The built-in templates also send the note's filename and frontmatter as context. The new note still gets the source note's properties and tags, links back to it, and is matched by triggers as before. Only images at the start of the selection are carried over.

### Worth knowing

- A new `{{selection}}` variable holds the selected text. A template that uses it keeps the whole note in `{{content}}` and `{{body}}`, so it can use both, as in "Explain {{selection}} in the context of {{content}}".
- The result is always a new note. The source note isn't changed.
- Selections are offered in Live Preview and Source mode, not in Reading view.

## 0.4.0 (2026-11-25)

The popup now remembers your choices as you make them, separately for each template. To update now, run **BRAT: Plugins: Check for updates to all beta plugins and UPDATE** from the command palette.

### Choices that stick, per template

Pick a template, an engine or an output location in the popup and it's saved straight away, even if you close the popup without running. The last template you chose is remembered for the whole vault. The engine and location are remembered for each template separately, so sending **Comprehensive summary** to LM Studio and a `Summaries` folder doesn't change where **Action items** goes. They come back however the template is picked: from the dropdown, from a **Derive with** command, or from a trigger. Template commands and triggers still choose the template first.

### Going back to the template's settings

When a template has a remembered engine or location, the popup shows **Use template settings**. Click it to forget both and use the template's own settings again. Changing a template's engine or location in its settings also resets what the popup remembered for it, so the new setting takes effect.

### Worth knowing

- Deleting a template or an engine forgets anything remembered for it. A template whose remembered engine is gone uses the default engine.
- Before, the last location chosen in the popup applied to every template. That single location is gone, so after updating, each template starts from its own location until you change it in the popup.

## 0.3.0 (2026-11-24)

New notes can now go in a folder inside the source note's folder. To update now, run **BRAT: Plugins: Check for updates to all beta plugins and UPDATE** from the command palette.

### A folder next to the source

**Output location** has a third choice, **Next to the source note, in a specified folder**. Give it a folder such as `AI/Summaries`, and a note made from `Reading/dune-notes.md` is saved in `Reading/AI/Summaries/`, while one made from `Meetings/standup.md` goes to `Meetings/AI/Summaries/`. Missing folders are created, as before. It's available in the output defaults, in each template and in the popup, which shows where the note will go as you type.

### Worth knowing

- Leave the folder empty and the note is saved next to the source note.
- A folder that leads out of the source note's folder, such as `../Elsewhere`, isn't allowed. The popup says so and keeps **Run** disabled, so nothing is sent.
- Version 0.2.0 and earlier don't know this choice. If you go back to an older version after using it, or import a template that uses it into one, the output location falls back to the default.

## 0.2.0 (2026-10-22)

New notes now carry over the source note's leading images and its properties. To update now, run **BRAT: Plugins: Check for updates to all beta plugins and UPDATE** from the command palette.

### Leading images come along

If the source note starts with an image, such as a cover, a banner or a photo under its title, the new note starts with it too. An image counts as leading when only headings, blank lines or other images come before it. The image stays where it is in your vault, and the new note embeds it with a link written for the new note's folder, so it still shows wherever the note is saved. A size like `|300` or a caption is kept, and an image the model already included isn't added twice.

### Properties come along

The source note's properties are copied into the new note. A template's own properties still come first, so a built-in's `created` date is always the day you ran it. Tags are merged as before, and `aliases` and `cssclasses` aren't copied, so the new note doesn't show up under the source's names or take on its styling. Change that list under **Properties not to copy**.

### Your choice, per template

Both are on by default, under **Carry over from the source** in the plugin's settings, and each template can turn either one on or off. The built-ins start with sensible choices: Action items doesn't carry images, Flashcards carries neither, and the Recipe card, Book reference and Movie reference examples carry their photo, cover or poster but keep their own properties. Built-ins you haven't edited update themselves. Re-import the examples to get their new settings.

### Worth knowing

- Your own templates carry images and properties too, unless you turn the settings off.
- A copied property can make the new note match the same property trigger as its source. For example, a summary of a `type: book` note also gets `type: book`. Add `type` to **Properties not to copy** if you'd rather it didn't.

## 0.1.1 (2026-10-21)

A small fix to how new notes are laid out. To update now, run **BRAT: Plugins: Check for updates to all beta plugins and UPDATE** from the command palette.

### A blank line after every heading

Every heading in a new note is now followed by a blank line, whichever template or model wrote it, the `# References` heading included. Before, some notes had text, lists and the link back to the source directly under their headings.

The built-in templates' prompts now show the same layout. If you haven't edited a built-in template, it updates itself. If you imported the Recipe card, Book reference or Movie reference example, import it again to get the new layout in the template, though notes it creates get the blank lines either way.

### Install steps

The README's BRAT steps now match BRAT 2.2.0.

## 0.1.0 (2026-10-19)

The first release of Inference Machine: derive a new note from an existing one with an AI model, the way Web Clipper turns a web page into a note. Install it with [BRAT](https://github.com/TfTHacker/obsidian42-brat) using `coreyx/obsidian-inference-machine`; the [README](README.md#installation) has the steps. It needs Obsidian 1.13.4 or later, and works on desktop and mobile.

### Turn any note into a new one

Open a note, click the sparkles icon in the ribbon or run **Inference Machine: Open**, pick a template and click **Run**. The output streams in, then a preview shows exactly the note that will be created, which you can edit before saving. Nothing is written until you click **Save**, and the source note is never changed. The new note goes in a folder you choose or next to the source, with a link back to it.

### Set up a model once

Add an engine for Anthropic, OpenAI, Google Gemini or any OpenAI-compatible server, and use it with every template. **Detect LM Studio** finds a local LM Studio server and sets the engine up for you, with or without a token. API keys are kept in Obsidian's secret storage, never in the plugin's settings or your notes.

### Templates

Five built-in templates cover the common jobs: Comprehensive summary, Key points / TL;DR, Action items, Flashcards and Literature note. Write your own with Web Clipper's variables, filters and inline prompts, or import the Recipe card, Book reference and Movie reference examples. Each template can have its own command and hotkey, and template triggers preselect the right template for a note by its tags, folder, properties, title or contents.

### Tags you can trust

The source note's tags carry over, each tag appears only once however it's spelled, and invalid tags are fixed or left out. Optional AI tagging suggests tags that reuse the ones already in your vault.

### Local and reasoning models

Reasoning models work: their `<think>` working never reaches your note, and an answer cut short by the output limit is explained. For LM Studio, the long-note warning uses the context length the model is actually loaded with, and an engine can load the model at its own context window before each run.

### Known limits

- Inference Machine isn't in the Community Plugins directory yet, so install it with BRAT or by hand.
- API keys stay on the device they were entered on, so add them again on each device.
- A local model runs much more slowly if it and its context don't fit in GPU memory. Use a smaller context window if runs are slow.
