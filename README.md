<div align="center">

<img src="media/logo.svg" width="96" height="96" alt="PromptPolish logo: a white letter P with a prompt mark cut out of it, on an orange tile">

# PromptPolish

**A prompt improver for AI coding agents, inside VS Code and Cursor.**

Correct the English in your prompt and organize the steps before you send it to
Claude Code, Codex, GitHub Copilot Chat, Cursor or Gemini CLI.<br>
The built-in editor runs offline. It needs no account or API key.

[VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=FarooqAzam.promptpolish) · [Try it in your browser](https://prompt-polish-vscode.netlify.app/#try-title) · [Website](https://prompt-polish-vscode.netlify.app) · [Install](#install) · [Quick start](#quick-start) · [How it works](#how-it-works) · [Features](#features) · [Privacy](#how-your-text-is-protected) · [FAQ](#faq)

<img src="docs/assets/demo.svg" width="900" alt="Animation: a rough prompt with typos is typed into PromptPolish. The file path is locked, six misspelled or shortened words are marked, and the improved prompt appears grouped under Context, Goal, Constraints and Expected result, with a list of what changed and the Copy, Replace selection and Send to terminal buttons.">

<sub>The text in this animation is the real output of the built-in engine for that prompt. A test fails if it ever stops matching.</sub>

</div>

## Why

A small wording change can turn a request into a different task. PromptPolish highlights its edits so you can check the meaning before sending.

PromptPolish sits between your first draft and the agent:

- **It corrects English.** Fix common spelling, agreement and punctuation errors, including “the tests is failing” and “how does it works”.
- **It organizes the request.** Your sentences are grouped under goal, context, requirements, constraints and expected result.
- **It protects technical text.** Detected code, paths, URLs, identifiers and error messages stay intact. Check the changes for anything the rules missed.
- **It tells you what is missing.** A checklist and tips point out a missing error message, a file path that does not exist, or a rule that contradicts another.
- **You stay in control.** You read the result, edit it, and send it yourself. PromptPolish never submits anything.

It is one open-source extension (MIT) for VS Code and Cursor. The default is a built-in engine that runs on your computer with fixed rules: no AI model, no key, no cost. If you want a model to reword the prompt, you can switch to your own Anthropic or OpenAI key, a local model, or the models built into your editor.

> **Status: version 0.3.0.** [Download the 0.3.0 VSIX from GitHub](https://github.com/FarooqAzamdogar/prompt-polish/releases/tag/v0.3.0). The Marketplace may show an earlier version. Tested in VS Code 1.151.1 on Windows. See [tested compatibility](#tested-compatibility) for other editors, operating systems and providers.

## How it works

<div align="center">
<img src="docs/assets/flow.svg" width="900" alt="Animation of the five steps: you type a rough prompt; code and paths are locked; typos and wrong words are fixed; sentences are grouped under clear labels; you review the result and send it yourself. It runs on your computer with fixed rules: no API key, no account, nothing sent.">
</div>

1. **You type** a rough prompt in the PromptPolish panel, or select it in any editor.
2. **Technical text is locked.** Code blocks, inline code, paths, URLs, identifiers, flags, quoted errors and stack traces are swapped for placeholders, so no rule can touch them. Lines that look like code typed without backticks are set aside whole.
3. **The editor checks the prose.** It looks for misspellings, subject–verb disagreements and common errors in questions, articles and punctuation.
4. **Improve and Detailed organize the request.** They group related sentences and can turn a chain of commands joined by “then” into numbered steps.
5. **You review.** You see the result, a list of what changed, a word diff, and warnings if anything looks off. Then you choose Copy, Replace selection or Send to terminal.

## Before and after

You type:

```text
i recieved an eror after runing the migraton, definately a porblem with the databse
```

PromptPolish (Fix only) returns:

```text
I received an error after running the migration, definitely a problem with the database.
```

For an explicit sequence such as `review the patch then add tests then run the build`, Improve produces the following list.

```text
Steps:
1. Review the patch.
2. Add tests.
3. Run the build.
```

These examples show which parts of a prompt the engine leaves alone.

| You type | You get | Why |
|---|---|---|
| `in src/componets/UserCard.tsx the getUsrName funtion returns undefined` | `In src/componets/UserCard.tsx the getUsrName function returns undefined.` | The misspelled-looking path and name may be the real ones in your project |
| `you musnt push to main` | `You mustn't push to main.` | A "not" is never dropped |
| `restart it with sudo, then rerank the evals` | `Restart it with sudo, then rerank the evals.` | Tool names and coined words are not "corrected" |
| `the toast says "pls wait, ur file is uploading"` | `The toast says "pls wait, ur file is uploading"` | Quoted text is someone else's wording |
| `git add . and commit` | `git add . and commit.` | A lone full stop can be an argument |

All 30 test prompts with the built-in engine's output are in [evals/results](evals/results/2026-12-23-built-in-engine-30.md). The same prompts rewritten by a model are in [the LLM results](evals/results/2026-12-22-claude-opus-subagents-30.md).

## Install

**VS Code.** Open the Extensions view, search for **PromptPolish**, and choose **Install**. Or from a terminal:

```bash
code --install-extension FarooqAzam.promptpolish
```

It is on the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=FarooqAzam.promptpolish).

**Install from a file in VS Code or Cursor.** Use the `.vsix` file for the latest GitHub release. Cursor requires this method because PromptPolish is not on Open VSX.

1. Download the `.vsix` file from the [latest release](https://github.com/FarooqAzamdogar/prompt-polish/releases/latest), or [build it from source](#package-a-vsix).
2. Open the Command Palette (`Ctrl+Shift+P`, or `Cmd+Shift+P` on macOS), run **Extensions: Install from VSIX...**, and choose the file.

   To install version 0.3.0 from the terminal, run this command in the folder containing the file.

   ```bash
   code --install-extension promptpolish-0.3.0.vsix
   ```

It needs VS Code 1.100 or later, or an editor built on that version or later.

## Quick start

1. Open the **PromptPolish** view from the activity bar.
2. Type or paste a rough prompt into **Your prompt** and choose **Improve prompt** (`Ctrl+Enter`, or `Cmd+Enter` on macOS).
3. Read the result, edit it if you like, then choose **Copy**, **Replace selection** or **Send to terminal**.

Or select a prompt in any editor and press `Ctrl+Alt+P` (`Cmd+Alt+P` on macOS). Only the selected text is used.

## Features

| | What you get |
|---|---|
| **Fix** | English spelling, articles, subject–verb agreement, question forms, contractions, capitalization and punctuation |
| **Organize** | Three modes (Fix only, Improve, Detailed) and three layouts (plain labels, Markdown headings, XML tags) |
| **Check** | A per-task checklist with a score, tips before you send, and a check for missing files |
| **Start faster** | Templates for eight kinds of task, and standing instructions such as "make a plan first" |
| **Add context** | One press adds the open file's path, its errors, the selected code, picked files, or the Git branch and changed files |
| **Reuse** | Saved prompts with blanks, pins, backup and import; export a prompt as a command file for Claude Code, Copilot, Codex or Gemini CLI |
| **Connect** | A chat tool in VS Code, and an MCP server so Claude Code, Cursor and other MCP clients can call the engine |
| **Private** | The default engine sends nothing. No telemetry, no account, no server |

<details>
<summary><strong>The built-in engine (default, no AI)</strong></summary>

Nothing to set up. The panel shows **Built-in rules · no AI, nothing sent** next to each result.

What it does:

- **Corrects English spelling** with a noisy-channel corrector: a list of 82,000 English words ordered by how common they are, about 1,400 programming words and tool names, and a typo model that knows the QWERTY keyboard, swapped letters and doubled letters. It changes a word only when one correction clearly beats the others.
- **Leaves names alone.** A word built from known parts ("denylist", "rerank", "datetime"), a short unknown word ("tty", "sse"), a word with capitals inside it, and a word you typed the same unusual way twice are taken as meant.
- **Fixes mechanics:** missing apostrophes ("dont", "musnt"), chat shorthand ("pls", "u"), capital letters, spacing around punctuation, a missing full stop or question mark, and plural endings ("crashs").
- **Fixes common wrong words that are spelled correctly,** from about 100 fixed patterns: "your a" → "you're a", "its not" → "it's not", "their is" → "there is", "more then 5" → "more than 5", "should of worked" → "should have worked", "a error" → "an error". Each pattern fires only where the other reading is practically never meant, so "one to many", "its own state", "its not null constraint" and "an SQL query" are left alone.
- **Checks grammar in context.** “Why does the app crashes” becomes “Why does the app crash?” and “Tell me how can I fix it” becomes “Tell me how I can fix it.” A role such as “As an English editor” gets a comma before a direct instruction.
- **Preserves the order of instructions.** Improve can number three or more explicit actions joined by “then”. Detailed can do the same for two. Conditions and alternatives such as “If it fails … Otherwise …” stay together. Fix only keeps your original structure.
- **Leaves code alone.** Code, paths, URLs, identifiers and your protected terms are locked. Whole lines that look like code typed without backticks (a shell command, a few lines of source, YAML, SQL, a table) are returned exactly as typed, and the change list says how many.
- **Leaves quoted text alone.** Words inside double quotes are what something else says, so they are not corrected.

What it cannot do, because it does not understand the text:

- Notice a wrong word outside its fixed patterns. "Your code is their" stays as typed.
- Infer the intended meaning of a run-on sentence or reliably split it without explicit cues.
- Decide what an unclear pronoun means. Writing tips can suggest a clarification.
- Correct languages other than English. Text in another language is detected and returned word for word. A prompt that mixes languages is also left alone.
- Always tell a typo from a name. "handlr" becomes "handle", not "handler". Every correction is listed under **What changed**, so read that list.

For rewording, choose an LLM provider (below). The word list comes from the SymSpell project (MIT License), and the wrong-word patterns follow ideas from open-source checkers; see [data/NOTICE.md](data/NOTICE.md).

</details>

<details>
<summary><strong>The panel: result, change list, diff, undo, history</strong></summary>

After a rewrite the panel shows:

- the improved prompt, which you can edit,
- **What changed**, a short list,
- **Review before sending**, local warnings such as a number or a "not" that seems to have gone missing,
- a word diff with a count of words removed and added. Each change has an **Undo** button that puts your original wording back for that change only; **Restore rewrite** brings the full rewrite back,
- **Rewrite again** buttons: **Shorter** removes filler words and swaps wordy phrases such as "in order to" for "to"; **More detail** uses the Detailed layout; **Plainer** is offered with an LLM provider,
- **Open questions**, when an LLM rewrite ends with questions for you: type an answer and choose **Rewrite with my answers**,
- **History**, the last 10 rewrites of this session. It is held in memory only and cleared when the window closes.

Then choose one of:

| Action | What it does |
|---|---|
| **Copy** | Copies the improved prompt to the clipboard |
| **Replace selection** | Replaces the text you selected, as a single edit that Undo reverses. It writes only to the original file and range, and only if that text has not changed since |
| **Send to terminal** | You pick the terminal and confirm. A single-line prompt is typed at the cursor without pressing Enter. A prompt with several lines is copied to the clipboard instead, because a terminal treats each line break as Enter. PromptPolish never submits anything |
| **Open comparison** | Opens the original and the improved prompt side by side in the editor's diff view |
| **Save** | Keeps the prompt under a name you choose |
| **Export as file…** | Writes the prompt as a reusable command file (see below) |

**Stop** cancels a running request. **Clear** empties the panel.

</details>

<details>
<summary><strong>Tips, checklist and the file path check</strong></summary>

These run on your computer as you type. Nothing is sent.

- **Writing tips.** The editor flags sentences of 35 words or more, unclear opening references such as “update them”, and wordy phrases such as “due to the fact that”. It also checks for missing details, conflicting instructions, repeated sentences, unfilled blanks and unclosed code blocks. Suggestions leave your draft unchanged.
- **Prompt checklist.** PromptPolish guesses the kind of task from cue words (bug fix, new feature, refactor, tests, performance, migration, review, explanation) and lists what an agent usually needs for it, marking each item **Has** or **Missing**. **Add missing fields** puts a labelled line such as `Expected result:` into your prompt for each missing item. Lines you leave empty are dropped from the rewrite. The score gives more weight to important details. Use it as a reminder and skip irrelevant items.
- **File path check.** When a project is open, PromptPolish looks up the relative paths you name, such as `src/componets/UserCard.tsx`. If one does not exist it says so, and suggests the real path when exactly one name in that folder is close: "Did you mean `src/components/UserCard.tsx`?" It never changes the path for you. Only paths you typed are looked up, and only whether they exist. Turn it off with `promptPolish.promptCheck.paths`.

</details>

<details>
<summary><strong>Templates and standing instructions</strong></summary>

- **Template…** starts the prompt from labelled lines for one kind of task: bug fix, new feature, refactor, tests, review, explanation, performance or migration. A bug template asks for the file, what happens now, the expected result, steps to reproduce, what must not change and how to check. Fill in what you know; empty lines are dropped. If the box already has text, it is kept and only the missing lines are added. Also available as **PromptPolish: Start from a Template**.
- **Instruction…** adds standing instructions you tick, as ordinary sentences you can edit: make a plan first, ask instead of assuming, reproduce first, keep the change small, no new dependencies, follow the project's conventions, run the tests, show the commands and their output, explain the change. Nothing is added unless you choose it.

The template lines and instructions follow what the agent vendors' own guides ask for: name the file, describe the symptom, say what done looks like, give a check to run.

</details>

<details>
<summary><strong>Add context with one press</strong></summary>

Each button adds text to **Your prompt**, where you can see and edit it, and only when you press it:

| Button | Adds |
|---|---|
| **Open file's path** | The path of the file open in the editor, relative to the project. Outside a project, the file name alone |
| **Its errors** | The errors and warnings the editor already shows for that file, as a fenced list |
| **Selected code** | The code you selected, as a fenced block with the file and line range. A selection over 8,000 characters is refused, never cut short |
| **Files…** | The paths of files you pick. Their contents are not read |
| **Git changes** | The branch name and the names of files with uncommitted changes. Names only: no contents and no diff |

`promptPolish.fileReference` sets how a file is written: `` `src/app.ts` `` (default), `@src/app.ts` (the mention style of Claude Code, Codex, Cursor and Gemini CLI) or `#file:src/app.ts` (Copilot Chat in VS Code).

</details>

<details>
<summary><strong>Saved prompts and command files</strong></summary>

- **Save** keeps a prompt under a name. Choosing it under **Saved prompts** loads it into **Your prompt**. A blank written as `{{name}}` is asked for when you load it. Up to 50 are kept on this computer until you delete them.
- **Pin** keeps a saved prompt at the top. A search box appears once the list is long.
- **Back up to a file…** writes all saved prompts to a JSON file you choose, and **Import from a file…** adds the prompts of such a file. Importing never changes or removes what is already saved.
- **Export as file…** writes a prompt as a reusable command for a coding agent. You choose the kind and the name, and confirm before anything is written; an existing file is replaced only if you say so.

| Kind | File | Run it as |
|---|---|---|
| Claude Code skill | `.claude/skills/<name>/SKILL.md` | `/<name>` |
| Copilot prompt file | `.github/prompts/<name>.prompt.md` | `/<name>` in Copilot Chat. A blank `{{file}}` becomes `${input:file}` |
| Codex skill | `.agents/skills/<name>/SKILL.md` | `$<name>` |
| Gemini CLI command | `.gemini/commands/<name>.toml` | `/<name>` |
| Markdown file | wherever you choose | |

The formats are the ones each tool documented on 23 December 2026. The exported files have not been run in those tools.

</details>

<details>
<summary><strong>MCP server: use PromptPolish from Claude Code, Cursor and other agents</strong></summary>

The extension ships a Model Context Protocol server, `dist/mcp.js`, with two tools:

- `polish_prompt` rewrites a prompt (mode `fix`, `improve` or `detailed`; layout `plain`, `markdown` or `xml`).
- `check_prompt` returns the task guess, the checklist and the tips.

It always uses the built-in engine: no model, no key, no network request, whatever provider the editor is set to. It needs Node.js on your `PATH`.

Run **PromptPolish: Copy MCP Server Setup**, pick your tool, and paste:

- **Claude Code:** a `claude mcp add promptpolish -- node "<path>"` command for your terminal.
- **Cursor:** JSON for `.cursor/mcp.json`.
- **VS Code:** JSON for `.vscode/mcp.json`.

The path contains the extension's version, so copy the setup again after you update PromptPolish.

The server is checked against the official MCP client library (`npm run test:mcp`). It has not been connected to Claude Code or Cursor themselves.

</details>

<details>
<summary><strong>From chat in VS Code</strong></summary>

PromptPolish registers a language model tool named `polish_prompt`. In VS Code's chat, ask the agent to polish a prompt, or reference the tool as `#polishPrompt`. The editor asks you to confirm before the tool runs. The tool uses the provider configured for PromptPolish.

The original plan was an `@polish` chat participant. Microsoft has deprecated chat participants, so this release ships the tool instead. See [docs/compatibility.md](docs/compatibility.md).

</details>

### Modes

Set the mode in the panel or with `promptPolish.mode`.

| Mode | What it changes |
|---|---|
| **Fix only** | Spelling, grammar, capitalization and punctuation. Wording, order and structure stay as they were |
| **Improve** (default) | Fixes the text, then organizes it: goal, context, requirements, constraints, and the expected result when you stated one. A one-line request stays short |
| **Detailed** | Like Improve, with numbered steps and an acceptance checklist built only from what you asked for |

The rewrite stays in the language and script you wrote in. Roman Urdu stays in Latin letters.

### Layout

The **Layout** box (or `promptPolish.outputFormat`) sets how the labelled parts are written in Improve and Detailed mode. The words inside are the same in each; Fix only adds no labels.

| Layout | A section looks like | When to pick it |
|---|---|---|
| **Plain labels** (default) | `Context:` | Reads well everywhere |
| **Markdown headings** | `## Context` | OpenAI's prompt guide recommends Markdown headings to mark sections |
| **XML tags** | `<context>` … `</context>` | Anthropic's prompt guide recommends XML tags to separate the parts of a prompt |

A prompt that is already laid out, by you or by PromptPolish, is left in that order when you improve it again.

## Use an LLM instead (optional)

<details>
<summary>Providers, keys, cost and local models</summary>

Set `promptPolish.provider` to one of the choices below. If the provider you chose has no key yet, the panel shows a setup card.

| Provider | What you need | How to set it up |
|---|---|---|
| Anthropic | An API key from the Claude Console | Run **PromptPolish: Set or Replace API Key** and choose Anthropic |
| OpenAI | An API key from the OpenAI platform | Run **PromptPolish: Set or Replace API Key** and choose OpenAI |
| Local model (Ollama, LM Studio) | A model server running on this computer. No API key | Set `promptPolish.openai.baseUrl` to its address, for example `http://localhost:11434/v1`, and `promptPolish.openai.model` to a model it has |
| Editor language model | An editor that offers models to extensions, for example VS Code with GitHub Copilot | Set `promptPolish.provider` to `vscode-lm`. The editor asks for your consent on first use |

Keys are stored in your editor's secret storage. They are never written to settings or logs. **PromptPolish: Remove API Key** deletes one.

**Cost.** Your provider bills you for each rewrite at its normal rates. PromptPolish adds no charge and has no account of its own. After each rewrite the panel shows the tokens the provider reported and, where a price is known, an estimated cost. Built-in prices cover current Anthropic models only (list prices as of 3 November 2026); for anything else, set `promptPolish.pricing.inputPerMillion` and `promptPolish.pricing.outputPerMillion`. The figure is an estimate, not your bill.

**Local models.** When the OpenAI base URL points at `localhost` or `127.0.0.1`, no key is needed and your prompt does not leave your computer. The model must support structured (JSON schema) output. This path is tested against a stand-in server only, not against a real Ollama or LM Studio install.

**Cheaper model for small jobs.** `promptPolish.anthropic.modelByMode` and `promptPolish.openai.modelByMode` name a different model per mode. For example `{ "fix": "claude-haiku-5-5" }` sends Fix only requests to a small model and everything else to your main model.

**Which provider is used.** The default, `offline`, is the built-in engine. With `promptPolish.provider` set to `auto`, PromptPolish uses the Anthropic key if one is set, otherwise the OpenAI key, otherwise a local model server, otherwise the editor's models, otherwise the built-in engine. If you choose a provider explicitly, only that provider is ever used. PromptPolish never switches provider or model after a failure.

**Secret check.** If the prompt looks like it contains a password, API key or token, and it is about to go to an LLM provider, PromptPolish holds it and asks: **Remove them and send**, **Send anyway**, or **Cancel**. Nothing is sent until you choose. It is a pattern match: it can miss a secret in a format it does not know.

**Send the open file's name and language** is a checkbox, off by default. When on, the file name (not its folder or contents) and its language go with the prompt, so an LLM rewrite can name the file when you write "this file".

</details>

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `promptPolish.mode` | `improve` | `fix`, `improve` or `detailed` |
| `promptPolish.outputFormat` | `plain` | `plain`, `markdown` or `xml`: how section labels are written |
| `promptPolish.fileReference` | `plain` | `plain`, `at` or `hash`: how a file is written when you add it to a prompt |
| `promptPolish.provider` | `offline` | `offline` (built-in engine, no AI), `auto`, `anthropic`, `openai` or `vscode-lm` |
| `promptPolish.promptCheck.enabled` | `true` | Show local tips and the checklist while you type |
| `promptPolish.promptCheck.paths` | `true` | Check that the file paths you name exist in the open project |
| `promptPolish.protectedTerms` | empty | Words or phrases the rewrite must never change, such as product names. Exact and case-sensitive |
| `promptPolish.history.enabled` | `true` | Keep the last 10 rewrites of the session in memory |
| `promptPolish.secretCheck.enabled` | `true` | Hold a prompt that looks like it contains a secret before it goes to an LLM provider |
| `promptPolish.anthropic.model` | `claude-opus-5-5` | Anthropic model ID |
| `promptPolish.anthropic.effort` | `low` | `low`, `medium`, `high`, or `default` to leave it out of the request |
| `promptPolish.openai.model` | `gpt-5` | OpenAI model ID. It must support structured output |
| `promptPolish.openai.baseUrl` | empty | Optional OpenAI-compatible endpoint. A `localhost` address needs no key |
| `promptPolish.anthropic.modelByMode`, `promptPolish.openai.modelByMode` | empty | A different model for some modes |
| `promptPolish.customInstructions` | empty | Your own standing instructions for every LLM rewrite. User settings only |
| `promptPolish.context.activeFile` | `false` | Send the open file's name and language with the prompt to an LLM. User settings only |
| `promptPolish.pricing.inputPerMillion`, `promptPolish.pricing.outputPerMillion` | `0` | Your model's price in US dollars per million tokens, for the cost estimate |
| `promptPolish.vscodeLm.family` | empty | Model family to request from the editor |

## How your text is protected

1. **By default nothing is sent.** The built-in engine runs on your computer. If you choose an LLM provider, PromptPolish sends the prompt and its rewriting instructions to that one provider, plus the open file's name and language only if you switched that on. It collects no other context and sends no telemetry. It has no server.
2. **It reads only what you point at.** The selection you run it on, and what an Add button names when you press it. The path check looks up whether the paths you typed exist, and lists a folder on the way to such a path to suggest a name. It never scans the project.
3. **Technical text is swapped for placeholders.** Code blocks, inline code, URLs, paths, file names, dotfiles, command flags with their values, identifiers, quoted errors, pasted stack traces, numbers with units, and any terms you list in `promptPolish.protectedTerms` are replaced by tokens. Afterwards PromptPolish checks that every token is present the right number of times and swaps the text back. If any token is missing, changed or repeated, the whole rewrite is rejected and your text is left as it was.
4. **A reply must match a strict format.** Anything malformed, cut off, empty or oversized is rejected, not shown as a result.
5. **Errors never lose your text.** Missing key, rejected key, rate limit, network failure, timeout, refusal and cancellation each show a message with a next step. Your prompt, and the last accepted result, stay in the panel.

Detection of technical text is pattern-based and cannot recognise everything. An error message without quotes, or an identifier inside a sentence that looks like an ordinary word, is protected only by the corrector's caution.

**What is stored.** Nothing, unless you press **Save**, **Back up to a file…** or **Export as file…**. A saved prompt is written as plain text to your editor's own storage for this extension on this computer. A backup or exported file is written where you choose. If the text looks like it contains a password, key or token, PromptPolish asks before saving or exporting it. Session history stays in memory only.

PromptPolish also compares the words of your prompt and the rewrite on your machine. It warns when words of yours have no counterpart in the rewrite, and, for English prompts, when a sentence of the rewrite is made mostly of words you did not use. These warnings are hints: a clean result does not prove the meaning survived. Read the result before you send it.

Your provider's own data retention and pricing policies apply to what you send to it. PromptPolish makes no claims on their behalf. See [SECURITY.md](SECURITY.md).

## Tested compatibility

| What | Version | Result |
|---|---|---|
| Unit tests | | 1,507 pass on Windows 11 |
| VS Code, Windows 11 | 1.151.1 | 44 of 44 extension-host tests pass |
| Built-in engine, 30-prompt corpus | | 30 of 30 accepted, 30 of 30 pass the automatic checks |
| MCP server | official MCP client library 1.32.3 | Passes: connect, list tools, call both tools, errors |
| VS Code Marketplace | 0.2.2, 0.2.3 | 0.2.2 installed by name into a clean profile on 24 December 2026; 0.2.3 downloaded from the Marketplace and its code found identical to the GitHub release |
| Cursor | none | Not run. Cursor was not installed on the build machine |
| macOS, Linux | none | Not run |
| Anthropic API, OpenAI API | none | Not run. No API key was available |
| Editor language models | none | Not run. Needs a signed-in Copilot session |
| Claude Code, Cursor as MCP clients | none | Not run |
| Exported command files in their tools | none | Not run |

The panel has been driven through its test interface, and the two animations above were rendered in Chrome. Nobody has yet clicked through the panel by hand in this build.

On 24 December 2026 an adversarial test pass ran 516 prompts through the engine and found 15 groups of defects, including dropped negations and tool names being "corrected". They are fixed, and each case is now a test in [tests/unit/regressions.test.ts](tests/unit/regressions.test.ts). The engine's false-fix rate on real users' prompts is still unknown: every test sentence was written for the tests.

Details and sources are in [docs/compatibility.md](docs/compatibility.md) and [docs/requirements-matrix.md](docs/requirements-matrix.md).

## FAQ

**Does it work without an API key?** Yes. The default built-in engine needs no key, no account and no network connection.

**How does the built-in editor work?** It uses a word list and English grammar rules to suggest corrections and organize requests. It cannot infer what you meant by an ambiguous phrase.

**Will it change my code or file paths?** PromptPolish protects the technical text it recognizes. Use backticks around unusual names and review the result before sending.

**Does it send my prompt anywhere?** Not with the default engine. If you choose an LLM provider, the prompt goes to that provider only.

**Which agents does it work with?** Any agent you can paste a prompt into, including Claude Code, Codex, Copilot Chat, Cursor and Gemini CLI. PromptPolish does not talk to them; you send the prompt yourself.

**Does it work in languages other than English?** The built-in engine corrects English only and returns other languages unchanged. An LLM provider rewrites in the language you wrote in.

## Develop

You need Node.js 20 or later.

```bash
npm install
npm run lint:setup         # once: installs the linter into tools/lint
npm run mcp:setup          # once: installs the MCP client library into tools/mcp-check
npm run check              # type-check, lint, unit tests, build
npm run test:integration   # downloads VS Code and runs the extension-host tests
npm run test:mcp           # runs dist/mcp.js against the official MCP client library
npm run verify             # all of the above, then builds the .vsix
npm run site               # builds the website into website/dist
node tools/render-art.cjs  # redraws the PNG icon and link-preview picture from their SVG sources (needs Chrome)
```

**The website** is live at https://prompt-polish-vscode.netlify.app. [netlify.toml](netlify.toml) holds its build command and security headers, so Netlify can also build it straight from this repository; that uses Netlify's build minutes, not GitHub Actions.

The linter (ESLint with typescript-eslint) and the MCP client library each have their own `package.json` under `tools/`, so the extension itself depends on neither. The linter needs the TypeScript 5 compiler API, and the extension compiles with TypeScript 7.

Every test runs on your own machine; none of them needs GitHub. The workflow in `.github/workflows/ci.yml` runs the same steps but only starts when you trigger it by hand from the Actions tab, so pushing code uses no GitHub Actions minutes.

To test against an editor you already have installed, set `VSCODE_EXECUTABLE` to its path. The tests use a throwaway profile and a throwaway project, so your own settings, keys and files are not touched.

**Run in a development window.** Open this folder in VS Code and press `F5` (the **Run PromptPolish** launch configuration). Run `npm run watch` in a terminal to rebuild on save, then use **Developer: Reload Window** in the second window.

**Evaluate the rewriting policy.** The corpus is in `evals/corpus.ts`.

```bash
npm run eval -- offline my-label                       # the built-in engine on the corpus, no network
npm run eval -- emit evals/requests                    # write the exact LLM requests, no network
npm run eval -- score evals/replies my-label           # score saved model replies
PROMPTPOLISH_EVAL_CONSENT=yes ANTHROPIC_API_KEY=... npm run eval -- live my-label   # 60 paid requests
```

### Package a .vsix

```bash
npm install
npm run package
```

This writes `promptpolish-0.3.0.vsix` in the project folder. List what is inside it with `npx vsce ls`.

## Project layout

```text
src/extension.ts     activation and wiring
src/core/            rewriting policy, protected spans, fidelity checks, diff, checklist, templates,
                     saved prompts, path check, export formats (no editor imports)
src/offline/         the built-in engine: speller, wrong-word patterns, mechanics, code-line shield, sentence layout
src/mcp/             the MCP server for the built-in engine
src/validation/      strict reply schema and streaming decoder
src/providers/       built-in, Anthropic, OpenAI and editor-model adapters behind one interface
src/editor/          selection snapshot, terminal guard, comparison view
src/webview/         sidebar view and its message protocol
src/chat/            the polish_prompt chat tool
src/commands/        API key commands
media/               sidebar script and styles, the logo, and the icons made from it
tests/               unit and extension-host tests
evals/               corpus, runner and results
tools/               lint setup and the MCP check, each with its own dependencies
website/             product and documentation site (TypeScript)
docs/                compatibility, requirements matrix, README animations
```

To add a provider, implement the `Provider` interface in `src/core/types.ts` and add it to `src/providers/select.ts`.

## License

MIT. See [LICENSE](LICENSE).

<sub>Keywords: prompt improver, prompt enhancer, prompt optimizer, prompt engineering, VS Code extension, Cursor extension, Claude Code, Codex, GitHub Copilot Chat, Gemini CLI, MCP server, offline spell check for prompts.</sub>
