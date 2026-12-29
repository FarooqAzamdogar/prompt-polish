# Changelog

## 0.4.0 (30 December 2026)

- Keep saved OpenAI keys out of local model requests. Earlier versions could send a saved key to a loopback server. Rotate the key with the provider if that server may have exposed it.
- Choose the provider and the sidebar credential check in user settings. A workspace can no longer change them. Cloud requests use the configured destination, require HTTPS and reject redirects.
- Show the correct provider’s setup button, explain denied editor access, confirm key removal and report storage failures. Built-in editing works even when secret storage is locked.
- Clear prior consent to send a sensitive draft when the provider, endpoint or relevant key changes. Provider errors omit raw response details.
- Review individual word replacements in the playground. Choose **Original** or **Suggestion** and copy or save the version you prefer. **Restore draft** recovers your text, selection, mode and format after trying samples.
- Undo linked changes together in the sidebar and playground. A partial undo could duplicate instructions or leave an unclosed XML tag.
- Check VS Code chat requests and replies for likely credentials, including when the built-in editor runs. Stop on cancelled or oversized requests and keep raw provider errors out of chat.
- Download a named playground result with **Save for VS Code** and import it into **Saved prompts**. The browser checks for likely credentials before creating the plain-text file.
- Reimporting a prompt after a name conflict now recognizes the renamed copy. The extension rejects unsupported file versions and invalid UTF-8, and asks before importing possible credentials.

## 0.3.0 (29 December 2026)

- Correct common subject–verb disagreements, question forms and missing commas after introductory roles. Use nearby software terms to distinguish “implement” from “implant”.
- Number explicit sequences of actions linked by “then” in Improve and Detailed modes. Keep conditional instructions and their alternatives together.
- Flag long sentences, unclear pronouns and wordy phrases while you type. Quoted instructions no longer count as tasks in the checklist.
- Preserve spacing, punctuation and sentence order inside double quotes, including in Shorter mode. Leave the formatting of non-English text alone.
- Compare edits side by side in the browser playground. Changing your draft, mode, format or example clears the previous result to prevent copying an outdated version.
- Explore three animated examples on the redesigned homepage. Open any example in the playground or compare the three editing modes on the same bug report.

## 0.2.4 (24 December 2026)

- The README that the VS Code Marketplace shows now says how to install from the Marketplace. The copy uploaded as 0.2.3 still said "not on a marketplace yet".
- No change to how the extension works.
- Tests: the README test no longer depends on Unix line endings, so it passes on a Windows checkout, and one speed test got the same generous clock limit as the others (it measures processor time).

## Website (24 December 2026, after 0.2.3)

- **Try it here:** the home page runs the real built-in engine in the visitor's browser. Nothing typed there leaves the page.
- **Light and dark themes.** Light is the default, with Netlify's warm neutral colours; a switch in the header changes it and the choice is remembered in the browser.
- The VS Code Marketplace is the main way to install everywhere on the site.

## 0.2.3 (24 December 2026)

- **A new logo.** The first one, a gradient tile with a terminal-style glyph, looked generic. The new mark is flat: a white letter P with a prompt chevron cut out of it, on a plain orange tile. Version 0.2.2, the first one uploaded to the VS Code Marketplace, still carried the old one.
- **The website has a new look**, with self-hosted open-source fonts (Figtree, Instrument Sans, Martian Mono), a "Watch it work" player, and a new page that animates the four stages of the built-in engine from its real output.
- PromptPolish is on the VS Code Marketplace as `FarooqAzam.promptpolish`; the README's install steps start there.
- No change to how the extension works.

## 0.2.2 (24 December 2026)

- **The publisher is now `FarooqAzam`**, ready for the VS Code Marketplace. This changes the extension's full name from `promptpolish.promptpolish` to `FarooqAzam.promptpolish`, so an editor sees it as a different extension: if you installed an earlier file, uninstall that one first. Settings keep their names (`promptPolish.*`). Saved prompts and stored API keys belong to the old extension and do not carry over; back up saved prompts to a file before uninstalling and import them afterwards.
- The repository is public, and the extension can be downloaded from the GitHub release page.
- The packaged README now has its links rewritten to point at GitHub, so they work on an extension marketplace page.

## 0.2.1 (24 December 2026)

- **A logo:** a prompt mark above a line that starts rough and comes out straight. It is the extension's icon, the website's icon and header mark, and the picture at the top of the README. The activity-bar icon is the same mark in one colour.
- **The website is live** at https://prompt-polish-vscode.netlify.app, with a picture for link previews. `netlify.toml` holds the build command and the security headers.
- `tools/render-art.cjs` redraws the PNG pictures from their SVG sources.
- Built-in engine: a typo is now left alone when two words fit it about equally. "respone" used to become "respond", and "dosen" used to become "dozen". On the 192-typo test list the corrector now gets 160 right and 2 wrong; before it got 163 right and 5 wrong.

## 0.2.0 (24 December 2026)

### Added

- **Templates** for eight kinds of task (bug fix, new feature, refactor, tests, review, explanation, performance, migration): labelled lines to fill in, with empty ones dropped from the rewrite. In the panel and as **PromptPolish: Start from a Template**.
- **Standing instructions** you tick and add as ordinary sentences: plan first, ask instead of assuming, reproduce first, smallest change, no new dependencies, follow the project, run the tests, show the evidence, explain the change.
- **More to add with one press:** the selected code as a fenced block, the paths of files you pick, and the Git branch with the names of changed files (names only).
- `promptPolish.fileReference`: write an added file as a path in backticks, as `@path` or as `#file:path`.
- **File path check:** a relative path you name that does not exist in the open project is pointed out, with the real path suggested when exactly one name is close. `promptPolish.promptCheck.paths` turns it off.
- **Saved prompts:** pin, search, back up to a file and import from one.
- **Export as file:** write a prompt as a Claude Code skill, a Copilot prompt file, a Codex skill, a Gemini CLI command or plain Markdown.
- **MCP server** (`dist/mcp.js`) with `polish_prompt` and `check_prompt`, always on the built-in engine, and **PromptPolish: Copy MCP Server Setup** for Claude Code, Cursor and VS Code.
- Four more tips: a code block that is never closed, two wishes that contradict each other, a prompt that mostly says what not to do, and unsure wording.
- README animations, and a website rewritten in TypeScript with an animated walk-through.

### Fixed in the built-in engine

An adversarial test pass on 24 December 2026 ran 516 prompts and found 15 groups of defects. Each case is now a test in `tests/unit/regressions.test.ts`.

- **A "not" could be lost.** "musnt" became "must" and "dosnt" became "dost". Contractions typed without the apostrophe and with a slip in them are now recognised, and a contraction with a curly apostrophe is left as typed.
- **Tool names and coined words were "corrected".** "sudo" became "sud", "denylist" became "dentist", "deduplicate" became "duplicate". Words built from known parts, short unknown words and about 1,000 more tool names and developer words are now left alone. The corrector still fixes the same share of a 192-typo test list as before (163).
- **A heading with its text on the next line was deleted** ("Expected result:" above a sentence). Only a label with nothing under it is dropped now.
- **Symptoms were filed as acceptance criteria or constraints** ("The result is NaN.", "No errors in the console."). The sentence sorter's cues are narrower, and a plain statement about the program is background wherever it stands.
- **Code typed without backticks was altered:** "git add ." gained a capital and lost its space, "npm i" became "npm I", YAML keys were capitalised, pasted source lines were joined and sorted as sentences. Lines that look like code are now set aside whole, and text after a code fence that never closes is left alone.
- **The plain layout was not stable:** polishing its own output again mangled the labels. A prompt with labels on their own lines is now left in that order.
- **Wrong-word rules fired on correct text:** "its not null constraint", "your not found page", "not to long" (a type), "load more older messages", "the feedbacks table", "wrong in details", "should except the generated folder".
- **A list item could lose a word:** "Next page button does nothing" became "Page button does nothing".
- **Doubled-word removal ignored capitals:** "a A/B test", "in a a tag".
- **Quoted text was corrected**, and so was a typo that the sentence was about ("rename recieve to receive").
- **Shorter removed content:** "do you know why", "hey cursor position jumps", "the sort of the table".
- **Literal punctuation was glued:** "split on , and trim", "id,name,email".
- A prompt full of typos was sometimes taken for another language and returned unchanged.
- Checklist and tips: "add error handling" is no longer a bug report, "port 8080" and "switch to dark mode" are no longer migrations, "fill in the form" is no longer an unfilled blank, and SQL keywords in capitals are no longer shouting. Terse English ("fix login redirect loop") now gets a checklist.
- Speed: one very long line no longer takes seconds to punctuate.

### Changed

- "wat" is corrected to "what" except where it names the WebAssembly text format.
- The packaged extension carries a copy of the README without its animations, because the packager does not accept SVG images.
- The in-editor tests now open a small throwaway project, so the tests that look at files and Git have something to look at.

## 0.1.0 (23 December 2026)

First build.

- Sidebar panel with original and improved prompt, streaming preview, editable result, change list, local warnings, word diff, and a full-width comparison in the editor's diff view.
- **PromptPolish: Improve Prompt** command for the current selection, with a keyboard shortcut and an editor context-menu entry.
- Three modes: Fix only, Improve, Detailed.
- Providers: Anthropic and OpenAI with your own API key, and the editor's Language Model API where available.
- API keys stored in the editor's secret storage.
- Placeholder-token protection for code, paths, URLs, identifiers and quoted errors, with strict validation of the model's reply.
- Copy, Replace selection (single undoable edit, original range only) and Send to terminal (never submits; multi-line prompts go to the clipboard).
- `polish_prompt` language model tool for VS Code chat.
- Local models: an OpenAI-compatible server on this computer (Ollama, LM Studio) works without an API key.
- Wider literal protection: dotfiles, flags with values, numbers with units and pasted stack traces, plus your own list in `promptPolish.protectedTerms`.
- Local warnings when the rewrite leaves out words of yours or adds a sentence you did not write.
- **Undo** on each change in the word diff, and **Restore rewrite**.
- Token counts and an estimated cost after each rewrite.
- Session history of the last 10 rewrites, in memory only.
- **Built-in engine, now the default:** rewrites prompts with no LLM, no key and no network. A noisy-channel English spelling corrector (82,000-word frequency list, keyboard-aware typo model), mechanical fixes, and a sentence sorter for the Improve and Detailed layouts that never rewords. LLM providers remain available as an option.
- Secret check: a prompt that looks like it holds a password, key or token is held before it goes to an LLM provider, with Remove and send, Send anyway, or Cancel.
- Open questions can be answered in the panel; the prompt is rewritten with the answers added.
- **Rewrite again** buttons: Shorter, More detail, Plainer.
- A different model per mode (`modelByMode`), for example a small model for Fix only.
- Local tips about the prompt while typing.
- Optional, off by default: send the open file's name and language with the prompt.
- `promptPolish.customInstructions`: your own standing instructions for LLM rewrites.
- `promptPolish.openai.baseUrl`, the per-mode models, custom instructions and the file-context switch can now only be set in user settings, so a project you open cannot redirect your prompts or change how they are rewritten.
- Built-in engine: about 100 patterns for wrong words that are spelled correctly ("your a", "its not", "their is", "more then", "should of", "a error"), each limited to contexts where the other reading is practically never meant.
- Built-in engine, Shorter: swaps about 55 wordy phrases for the shorter phrase with the same meaning ("in order to" → "to").
- Prompt checklist: guesses the kind of task and shows what an agent usually needs for it, with **Add blanks for what is missing**.
- Layout: section labels as plain labels, Markdown headings or XML tags (`promptPolish.outputFormat`).
- Saved prompts: keep a prompt under a name, load it later, with `{{blanks}}` asked for on loading. Stored on this computer only when you press Save.
- **Add from the open file:** its path, or the errors the editor shows for it, added to the prompt when you press the button.
- More tips: emphasis in capitals, a sentence written twice, an unfilled blank.
- Faster on very long input: a scan that grew with the square of the line length was removed, and the search for a two-edit spelling correction skips candidates that cannot be close enough (same results, about half the time on the worst case).
- Development: ESLint with type-aware rules (`npm run lint`), and a 30-case evaluation corpus.

Not included: the `@polish` chat participant from the original brief, because VS Code has deprecated chat participants.
