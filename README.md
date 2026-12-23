# PromptPolish

PromptPolish rewrites a rough prompt into a clear one before you send it to an AI coding agent such as Claude Code, Codex, Copilot Chat or Cursor. It fixes spelling and broken sentences and organizes the request, without changing what you asked for. Code, file paths, URLs, identifiers and quoted error messages are kept character for character.

It is one extension for VS Code and Cursor. **It works out of the box with no API key, no account and no network connection:** the default is a built-in engine (a spelling corrector and sentence rules) that runs on your computer and sends nothing anywhere. If you want a model to reword and restructure the prompt, you can switch to your own Anthropic or OpenAI key, a model running on your computer, or the models built into your editor.

> **Status: 0.1.0, not yet published.** It is tested on VS Code 1.151.1 on Windows. It has not yet been run in Cursor. The built-in engine is fully tested; the optional LLM providers have not yet made a request to a real Anthropic or OpenAI account. See [Tested compatibility](#tested-compatibility).

## Before and after

You type:

```text
in src/componets/UserCard.tsx the getUsrName funtion returns undefined wen user.profile is null, also check utils/formater.ts
```

PromptPolish (Fix only, built-in engine) returns:

```text
In src/componets/UserCard.tsx the getUsrName function returns undefined when user.profile is null, also check utils/formater.ts
```

The misspelled-looking path and function name are left alone, because they may be the real names in your project. All 30 test prompts with the built-in engine's output are in [evals/results](evals/results/2026-12-23-built-in-engine-30.md); the same prompts rewritten by a model are in [the LLM results](evals/results/2026-12-22-claude-opus-subagents-30.md).

## Install

PromptPolish is not on a marketplace yet. Install it from a `.vsix` file:

1. Build the file (see [Package a .vsix](#package-a-vsix)) or get `promptpolish-0.1.0.vsix` from whoever built it.
2. In VS Code or Cursor, open the Command Palette (`Ctrl+Shift+P`, or `Cmd+Shift+P` on macOS) and run **Extensions: Install from VSIX...**, then choose the file.

   From a terminal, the VS Code equivalent is:

   ```bash
   code --install-extension promptpolish-0.1.0.vsix
   ```

It needs VS Code 1.100 or later, or an editor built on that version or later.

## The built-in engine (default, no AI)

Nothing to set up. Open the PromptPolish view from the activity bar and use it. The panel shows **Built-in rules · no AI, nothing sent** next to each result.

What it does:

- **Corrects English spelling** with a noisy-channel corrector: a list of 82,000 English words ordered by how common they are, plus about 400 programming words, and a typo model that knows the QWERTY keyboard, swapped letters and doubled letters. It changes a word only when one correction clearly beats the others; an unclear case is left as typed.
- **Fixes mechanics:** missing apostrophes ("dont"), chat shorthand ("pls", "u"), capital letters, spacing around punctuation, a missing full stop or question mark, and plural endings ("crashs").
- **Fixes common wrong words that are spelled correctly,** from about 100 fixed patterns: "your a" → "you're a", "its not" → "it's not", "their is" → "there is", "more then 5" → "more than 5", "should of worked" → "should have worked", "to loose data" → "to lose data", "a error" → "an error", "doesn't works" → "doesn't work". Each pattern fires only where the other reading is practically never meant, so "one to many", "its own state", "an SQL query" and "make it smaller then commit" are left alone. Text inside double quotes is never changed.
- **Groups your sentences** in Improve and Detailed mode under goal, context, requirements or steps, constraints and expected result. It moves whole sentences and never rewords them, so it cannot add a requirement or drop one. Acceptance criteria are listed only if you stated what the result should be.
- **Leaves code alone.** Code, paths, URLs, identifiers and your protected terms are locked exactly as for a model, and the result passes the same checks.

What it cannot do, because it does not understand the text:

- Notice a wrong word outside its fixed patterns. "Your code is their" and "the from is broken" stay as typed: there is no grammar model, only word patterns.
- Repair a sentence that does not make sense, or split a long sentence with no punctuation.
- Ask about something ambiguous, or reword anything.
- Correct languages other than English. Roman Urdu, Urdu, Spanish, French, German and Portuguese text is detected and returned word for word. A prompt that mixes one of them with English is also left alone.
- Tell a repeated typo from a name. A word typed the same unusual way twice is kept, unless the correction is an everyday word.

For those, choose an LLM provider below. The word list comes from the SymSpell project (MIT License), and the wrong-word patterns follow ideas from open-source checkers; see [data/NOTICE.md](data/NOTICE.md).

## Use an LLM instead (optional)

Set `promptPolish.provider` to one of the choices below. If the provider you chose has no key yet, the panel shows a setup card.

| Provider | What you need | How to set it up |
|---|---|---|
| Anthropic | An API key from the Claude Console | Run **PromptPolish: Set or Replace API Key** and choose Anthropic |
| OpenAI | An API key from the OpenAI platform | Run **PromptPolish: Set or Replace API Key** and choose OpenAI |
| Local model (Ollama, LM Studio) | A model server running on this computer. No API key | Set `promptPolish.openai.baseUrl` to its address, for example `http://localhost:11434/v1`, and `promptPolish.openai.model` to a model it has |
| Editor language model | An editor that offers models to extensions, for example VS Code with GitHub Copilot | Set `promptPolish.provider` to `vscode-lm`. The editor asks for your consent on first use |

Keys are stored in your editor's secret storage. They are never written to settings or logs. **PromptPolish: Remove API Key** deletes one.

**Cost.** Your provider bills you for each rewrite at its normal rates. PromptPolish adds no charge and has no account of its own. After each rewrite the panel shows the tokens the provider reported and, where a price is known, an estimated cost. Built-in prices cover current Anthropic models only (list prices as of 3 November 2026); for anything else, set `promptPolish.pricing.inputPerMillion` and `promptPolish.pricing.outputPerMillion`. The figure is an estimate, not your bill. A local model shows tokens and no charge.

**Local models.** When the OpenAI base URL points at `localhost` or `127.0.0.1`, no key is needed and your prompt does not leave your computer. The model must support structured (JSON schema) output. This path is tested against a stand-in server only, not against a real Ollama or LM Studio install.

**Cheaper model for small jobs.** `promptPolish.anthropic.modelByMode` and `promptPolish.openai.modelByMode` name a different model per mode. For example `{ "fix": "claude-haiku-5-5" }` sends Fix only requests to a small model and everything else to your main model.

**Which provider is used.** The default, `offline`, is the built-in engine. With `promptPolish.provider` set to `auto`, PromptPolish uses the Anthropic key if one is set, otherwise the OpenAI key, otherwise a local model server if the OpenAI base URL points at this computer, otherwise the editor's models, otherwise the built-in engine. If you choose a provider explicitly, only that provider is ever used. PromptPolish never switches provider or model after a failure. The panel shows which provider and model produced each result.

## Use it

**From a selection.** Select the rough prompt in any editor and run **PromptPolish: Improve Prompt** (`Ctrl+Alt+P`, or `Cmd+Alt+P` on macOS; also in the editor's right-click menu). Only the selected text is sent.

**From the panel.** Type or paste a prompt into **Your prompt** and choose **Improve prompt** (`Ctrl+Enter` or `Cmd+Enter`). If you run the command with nothing selected, the panel opens for typing; the file is not read.

The improved prompt streams into the **Improved** box. While it streams it is marked as an unverified preview and the action buttons stay off. When the reply is complete, PromptPolish validates it and then shows:

- the improved prompt, which you can edit,
- **What changed**, the model's own short description,
- **Review before sending**, local warnings such as a number or a "not" that seems to have gone missing,
- a word diff with a locally measured count of words removed and added. Each change in the diff has an **Undo** button that puts your original wording back for that change only; **Restore rewrite** brings the full rewrite back,
- the tokens used and an estimated cost, when the provider reports them,
- **Rewrite again** buttons, **Shorter**, **More detail** and **Plainer**, which redo the rewrite from your original prompt with that one adjustment (the built-in engine offers the first two: Shorter removes filler words and swaps wordy phrases such as "in order to" for "to"; More detail uses the Detailed layout),
- **Open questions**, when an LLM rewrite ends with questions for you: type an answer under any of them and choose **Rewrite with my answers**. Your answers are added to the end of your prompt, where you can see them, and it is rewritten again,
- **History**, the last 10 rewrites of this session, which you can reopen. History is held in memory only, is never written to disk, and is cleared when the window closes. Turn it off with `promptPolish.history.enabled`.

Before you send anything, the panel also helps on its own, on your computer:

- **Tips before you send** appear under your prompt as you type, for example when it says something is broken but not what happens, refers to an earlier conversation the agent cannot see, shouts a rule in capitals, repeats a sentence, or still holds an unfilled blank such as `{{file}}`. English prompts only, except the blank tip. Turn them off with `promptPolish.promptCheck.enabled`.
- **Prompt checklist.** PromptPolish guesses the kind of task from cue words (bug fix, new feature, refactor, tests, performance, migration, review, explanation) and lists what an agent usually needs for it, marking each item **Has** or **Missing**. For a bug: where it is, what happens now, what should happen, and when it happens. **Add blanks for what is missing** puts a labelled line such as `Expected result:` into your prompt for each missing item; fill in the ones you want, and any you leave empty are dropped from the rewrite. The number shown is the share of the list that is present, not a grade of the prompt, and the guess can be wrong. The items follow what the agent vendors' own guides ask for (name the file, describe the symptom, say what done looks like).
- **Add from the open file.** Two buttons add to your prompt, only when you press them: **Its path** (relative to the project; outside a project, the file name alone) and **Its errors**, the errors and warnings the editor already shows for that file, as a fenced list that a rewrite keeps character for character. The file's contents are not read.
- **Secret check.** If the prompt looks like it contains a password, API key or token, and it is about to go to an LLM provider, PromptPolish holds it and asks: **Remove them and send** (each one is replaced by `[REDACTED]`), **Send anyway**, or **Cancel**. Nothing is sent until you choose. It is a pattern match: it can miss a secret in a format it does not know. The built-in engine and local models are not asked, because they send nothing off your computer.
- **Send the open file's name and language** is a checkbox, off by default. When on, the file name (not its folder or contents) and its language go with the prompt, so an LLM rewrite can name the file when you write "this file". The panel shows exactly what is sent.

Then choose one of:

| Action | What it does |
|---|---|
| **Copy** | Copies the improved prompt to the clipboard. |
| **Replace selection** | Replaces the text you selected, as a single edit that Undo reverses. It writes only to the original file and range, and only if that text has not changed since. Otherwise nothing is replaced and you are told why. Not available for prompts typed in the panel. |
| **Send to terminal** | You pick the terminal and confirm. A single-line prompt is typed at the cursor without pressing Enter. A prompt with several lines is copied to the clipboard instead, for you to paste, because a terminal treats each line break as Enter. PromptPolish never submits anything. |
| **Open comparison** | Opens the original and the improved prompt side by side in the editor's diff view. |
| **Save** | Keeps the improved prompt (or, before a rewrite, your prompt as typed) under a name you choose. Saved prompts are listed under **Saved prompts**; choosing one loads it into **Your prompt**. A blank written as `{{name}}` is asked for when you load it. Up to 50 are kept, on this computer, until you delete them. |

**Stop** cancels a running request. **Clear** empties the panel.

### Modes

Set the mode in the panel or with `promptPolish.mode`.

| Mode | What it changes |
|---|---|
| **Fix only** | Spelling, grammar, capitalization and punctuation. Wording, order and structure stay as they were. |
| **Improve** (default) | Fixes the text, then organizes it: goal, context, requirements, constraints, and the expected result when you stated one. A one-line request stays short. Anything ambiguous is listed as an open question at the end. |
| **Detailed** | Like Improve, with numbered steps and an acceptance checklist built only from what you asked for. |

The rewrite stays in the language and script you wrote in. Roman Urdu stays in Latin letters.

### Layout

The **Layout** box (or `promptPolish.outputFormat`) sets how the labelled parts are written in Improve and Detailed mode. The words inside are the same in each; Fix only adds no labels.

| Layout | A section looks like | When to pick it |
|---|---|---|
| **Plain labels** (default) | `Context:` | Reads well everywhere |
| **Markdown headings** | `## Context` | OpenAI's prompt guide recommends Markdown headings to mark sections |
| **XML tags** | `<context>` … `</context>` | Anthropic's prompt guide recommends XML tags to separate the parts of a prompt |

### From chat (VS Code)

PromptPolish registers a language model tool named `polish_prompt`. In VS Code's chat, ask the agent to polish a prompt, or reference the tool as `#polishPrompt`. The editor asks you to confirm before the tool runs. The tool uses the provider configured for PromptPolish.

The original plan was an `@polish` chat participant. Microsoft has deprecated chat participants, so this release ships the tool instead. See [docs/compatibility.md](docs/compatibility.md).

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `promptPolish.mode` | `improve` | `fix`, `improve` or `detailed` |
| `promptPolish.outputFormat` | `plain` | `plain`, `markdown` or `xml`: how section labels are written in Improve and Detailed mode |
| `promptPolish.provider` | `offline` | `offline` (built-in engine, no AI), `auto`, `anthropic`, `openai` or `vscode-lm` |
| `promptPolish.anthropic.model` | `claude-opus-5-5` | Anthropic model ID |
| `promptPolish.anthropic.effort` | `low` | `low`, `medium`, `high`, or `default` to leave it out of the request for older models that reject it |
| `promptPolish.openai.model` | `gpt-5` | OpenAI model ID. It must support structured output. Check it against the models your account offers |
| `promptPolish.openai.baseUrl` | empty | Optional OpenAI-compatible endpoint. Your prompt is sent to this address. A `localhost` address needs no key |
| `promptPolish.anthropic.modelByMode`, `promptPolish.openai.modelByMode` | empty | A different model for some modes, for example `{ "fix": "claude-haiku-5-5" }` |
| `promptPolish.customInstructions` | empty | Your own standing instructions for every LLM rewrite, for example "Write for Claude Code. Keep prompts under 120 words." They cannot switch off the checks that protect code and meaning. User settings only |
| `promptPolish.context.activeFile` | `false` | Send the open file's name and language with the prompt. User settings only |
| `promptPolish.secretCheck.enabled` | `true` | Hold a prompt that looks like it contains a secret before it goes to an LLM provider |
| `promptPolish.promptCheck.enabled` | `true` | Show local tips and the checklist for your prompt while you type |
| `promptPolish.protectedTerms` | empty | Words or phrases the rewrite must never change, such as product names. Exact and case-sensitive |
| `promptPolish.history.enabled` | `true` | Keep the last 10 rewrites of the session in memory |
| `promptPolish.pricing.inputPerMillion`, `promptPolish.pricing.outputPerMillion` | `0` | Your model's price in US dollars per million tokens, for the cost estimate |
| `promptPolish.vscodeLm.family` | empty | Model family to request from the editor, or empty for the first one offered |

## How your text is protected

1. **By default nothing is sent.** The built-in engine runs on your computer. If you choose an LLM provider, PromptPolish sends the selected or typed prompt and its rewriting instructions to that one provider, plus the open file's name and language only if you switched that on. It does not read your workspace, collect other context, or send telemetry. It has no server.
2. **Technical text is swapped for placeholders before sending.** Code blocks, inline code, URLs, paths, file names, dotfiles, command flags with their values, identifiers, quoted errors, pasted stack traces, numbers with units, and any terms you list in `promptPolish.protectedTerms` are replaced by tokens when PromptPolish detects them. The model is shown what each token stands for, so the provider still receives that text, but the model can only write the token. Afterwards PromptPolish checks that every token is present the right number of times and swaps the text back. If any token is missing, changed or repeated, the whole rewrite is rejected and your text is left as it was.
3. **The reply must match a strict format.** Anything malformed, cut off, empty or oversized is rejected, not shown as a result.
4. **Errors never lose your text.** Missing key, rejected key, rate limit, network failure, timeout, refusal and cancellation each show a message with a next step. Your prompt, and the last accepted result, stay in the panel.

Detection of technical text is pattern-based and cannot recognise everything. An error message without quotes or a stack trace under it, or a command without backticks, is protected only by the instructions given to the model.

**What is stored.** Nothing, unless you press **Save**. A saved prompt is written as plain text to your editor's own storage for this extension on this computer; it is not synced and not sent anywhere. If the text looks like it contains a password, key or token, PromptPolish asks before saving it. Delete a saved prompt from the list at any time. Session history stays in memory only.

PromptPolish also compares the words of your prompt and the rewrite on your machine. It warns when words of yours have no counterpart in the rewrite, and, for English prompts, when a sentence of the rewrite is made mostly of words you did not use. These warnings are hints: a clean result does not prove the meaning survived, and a warning does not prove it changed. Read the result, and the warnings, before you send it.

Your provider's own data retention and pricing policies apply to what you send. PromptPolish makes no claims on their behalf. See [SECURITY.md](SECURITY.md).

## Tested compatibility

| Host | Version | Result |
|---|---|---|
| VS Code, Windows 11 | 1.151.1 | 34 of 34 extension-host tests pass |
| Cursor | none | Not run. Cursor was not installed on the build machine |
| Anthropic API | none | Not run. No API key was available |
| OpenAI API | none | Not run. No API key was available |
| Editor language models | none | Not run. Needs a signed-in Copilot session |

Details and sources are in [docs/compatibility.md](docs/compatibility.md) and [docs/requirements-matrix.md](docs/requirements-matrix.md).

## Develop

You need Node.js 20 or later.

```bash
npm install
npm run lint:setup         # once: installs the linter into tools/lint
npm run check              # type-check, lint, unit tests, build
npm run test:integration   # downloads VS Code and runs the extension-host tests
npm run verify             # all of the above, then builds the .vsix
```

The linter (ESLint with typescript-eslint) has its own `package.json` in `tools/lint`. It needs the TypeScript 5 compiler API, and the extension compiles with TypeScript 7, which does not provide one, so the two cannot share an install. Run it alone with `npm run lint`.

Every test runs on your own machine; none of them needs GitHub. The workflow in `.github/workflows/ci.yml` runs the same steps but only starts when you trigger it by hand from the Actions tab, so pushing code uses no GitHub Actions minutes.

To test against an editor you already have installed, set `VSCODE_EXECUTABLE` to its path. The tests use a throwaway profile, so your own settings and keys are not touched.

**Run in a development window.** Open this folder in VS Code and press `F5` (the **Run PromptPolish** launch configuration). A second window opens with the extension loaded. Run `npm run watch` in a terminal to rebuild on save, then use **Developer: Reload Window** in the second window.

**Evaluate the rewriting policy.** The corpus is in `evals/corpus.ts`.

```bash
npm run eval -- emit evals/requests                    # write the exact requests, no network
npm run eval -- score evals/replies my-label           # score saved model replies
PROMPTPOLISH_EVAL_CONSENT=yes ANTHROPIC_API_KEY=... npm run eval -- live my-label   # 60 paid requests
```

### Package a .vsix

```bash
npm install
npm run package
```

This writes `promptpolish-0.1.0.vsix` in the project folder. List what is inside it with `npx vsce ls`.

## Project layout

```text
src/extension.ts     activation and wiring
src/core/            rewriting policy, protected spans, fidelity checks, diff, checklist, saved prompts (no editor imports)
src/offline/         the built-in engine: speller, wrong-word patterns, mechanics, sentence layout
src/validation/      strict reply schema and streaming decoder
src/providers/       Anthropic, OpenAI and editor-model adapters behind one interface
src/editor/          selection snapshot, terminal guard, comparison view
src/webview/         sidebar view and its message protocol
src/chat/            the polish_prompt tool
src/commands/        API key commands
media/               sidebar script, styles and icon
tests/               unit and extension-host tests
evals/               corpus, runner and results
tools/lint/          ESLint configuration and its own dependencies
website/             product and documentation site
docs/                compatibility, architecture, requirements matrix
```

To add a provider, implement the `Provider` interface in `src/core/types.ts` and add it to `src/providers/select.ts`.

## License

MIT. See [LICENSE](LICENSE).
