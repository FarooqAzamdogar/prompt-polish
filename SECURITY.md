# Security and privacy

## What leaves your machine

With the default setting, the built-in engine, PromptPolish makes no network request at all: the prompt is processed on your computer with a bundled word list.

**VS Code chat is a separate data boundary.** Chat already has whatever you submitted there. The `#polishPrompt` tool returns results to that chat even with the built-in editor. It checks inputs before selecting a provider and checks the rewrite, change notes and warnings before returning a result. Suspected credentials stop the tool even if you enabled automatic approval or disabled the sidebar warning. Pattern checks can miss secrets. Use the local sidebar for private work.

If you choose an LLM provider, PromptPolish makes one kind of network request: when you ask for a rewrite, it sends the prompt you selected or typed, together with its rewriting instructions, to that provider. If you switched on `promptPolish.context.activeFile`, the name and language of the open file go with it; the file's folder and contents never do. If you wrote `promptPolish.customInstructions`, they are part of the rewriting instructions.

- **Anthropic or OpenAI:** the request goes from the extension host directly to the provider's API (or to the address in `promptPolish.openai.baseUrl`, if you set one), authenticated with your key.
- **Editor language model:** the request goes through your editor's Language Model API, under the terms of whoever provides those models.

Technical text is replaced by placeholder tokens in the prompt, but the request also carries the list of what each token stands for, so the provider receives that text too. The placeholders protect the text from being altered. They do not hide it.

PromptPolish has no server, account system, telemetry or analytics. It does not index your workspace or read terminal output. You choose the file to import and any context to add to a prompt.

What your provider does with the request, including how long it keeps it and what it charges, is governed by your agreement with that provider.

## What is stored

| Data | Where | Notes |
|---|---|---|
| API keys | The editor's SecretStorage | Entered through a masked input box. Never written to settings, logs, or the webview |
| Mode, provider and model choices | Editor settings | No secrets |
| Drafts and session history | Memory | Held while the panel is open |
| Playground review and draft recovery | Browser tab memory | Trying samples keeps one earlier draft, selection, mode and format until you restore or clear it or leave the page |
| Saved or imported prompts | The editor's storage for this extension, as plain text | Up to 50 prompts of at most 20,000 UTF-16 code units each. Remove them from the Saved prompts list |
| Playground downloads, backups and exports | Files where you or your browser save them | Anyone with access can read the text. Deleting a download and deleting the editor copy are separate actions |

## Safeguards

- **Playground files.** Downloading requires a separate confirmation. The browser checks the name and result for possible credentials. Import checks new entries again and asks before storing a flagged one. Review the text yourself before sharing it. [Format, checks and recovery](docs/playground-import.md)
- **Webview.** The panel loads one local stylesheet and one local script under a Content Security Policy of `default-src 'none'` with a per-load script nonce. It makes no network requests. Prompt text is rendered as text, never as HTML. Messages from the webview are checked against an allowlist and size limits before the host acts on them.
- **Prompt injection.** The prompt is sent as JSON data, separate from the instructions. The model's reply is only ever treated as text for you to review. PromptPolish does not run it, and it has no tools the model could call.
- **Reply validation.** A reply must be exactly `{ "improvedPrompt": string, "changes": string[] }`, within size limits, with every placeholder token intact. Anything else is rejected and your text is left unchanged.
- **Replace selection.** Writes only to the document and range captured when you ran the command, only if that range still contains the same text, as one undoable edit.
- **Send to terminal.** You choose the terminal and confirm. Only single-line text without control characters is typed, and Enter is never sent. Multi-line text is copied to the clipboard for you to paste.
- **No silent fallback.** PromptPolish does not switch provider or model when a request fails or is refused.

## Known limits

- Detection of technical text is pattern-based. Text it does not recognise is protected only by the model's instructions. Review every result.
- The local warnings about dropped negations, changed numbers and new technical text are heuristics. A result with no warnings can still have changed your meaning.
- Before typing into a terminal, PromptPolish cannot tell what program is running there. The confirmation dialog says so. In a plain shell the text would land on the command line, unsubmitted.
- On 30 December 2026 `npm audit --omit=dev` reported no known vulnerabilities. The full audit found two moderate advisories in the packaging tool's `minimatch` dependency, [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) and [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4). The extension and playground do not ship `@vscode/vsce`. The suggested fix would downgrade that tool across a major version. Keep packaging restricted to trusted builds pending a compatible upgrade.

## Reporting a problem

No public issue tracker exists yet. Until one does, report security problems privately to the project owner.

## Session history

The panel can list the last 10 rewrites of the current window so you can reopen them. They are held in the extension's memory only. They are not written to disk, settings, logs or the editor's stored state, and they are gone when the window closes or reloads. Set `promptPolish.history.enabled` to `false` to turn the list off, which also clears it.

## Accounts and provider access

PromptPolish has no account database, passwords, login cookies, sign-in page or reset links. Editor models use [the editor’s consent flow](https://code.visualstudio.com/api/extension-guides/ai/language-model). The two optional API key slots use [VS Code SecretStorage](https://code.visualstudio.com/api/references/vscode-api#SecretStorage). Removing a key from the editor leaves the provider’s copy active. Revoke exposed keys with the provider and replace the saved copy.

The default Anthropic and OpenAI destinations are fixed in the extension. A custom remote OpenAI base URL receives your prompt and saved OpenAI key. Use HTTPS and only configure endpoints you trust. The SDK requests reject redirects. The sidebar clears permission to send a flagged draft when the selected provider, endpoint or relevant key changes.

## Local model servers

When `promptPolish.openai.baseUrl` points at `localhost`, `127.0.0.1` or `[::1]`, version 0.4.0 sends a fixed placeholder and skips reading the OpenAI key. Previously a saved key could reach the local server. If you used that configuration and the server might have stored or disclosed your key, [rotate the key](https://help.openai.com/en/articles/5112595-best-practices-for-api-key-safety). PromptPolish cannot verify how the server handles prompts.

## Secret check

Before a prompt goes to an LLM provider that is not on this computer, PromptPolish looks in it for text shaped like a credential: common API key and token formats, private key blocks, passwords inside URLs, and `password=`-style assignments. If it finds any, nothing is sent until you choose to remove them, send anyway, or cancel. The warning shows the kind of secret and its first four characters, never the whole value, and nothing about it is stored or logged.

This is a pattern match, not a guarantee. It can miss a secret in a format it does not know, such as a plain word used as a password, and it can flag a harmless string. Treat it as a second pair of eyes, not as permission to paste secrets.

## Saved prompts

Saving is the one place PromptPolish writes a prompt to disk, and it happens only when you press **Save** and give a name. The text is stored unencrypted in the editor's own storage, so anything that can read your editor profile can read it. If the prompt looks like it contains a password, key or token, PromptPolish asks before saving; the same pattern match as the secret check, with the same limits. The panel receives the names of saved prompts, not their text. What is read back from storage is checked, and an entry that is malformed is dropped.

## Adding from the open file

**Its path** and **Its errors** act only when you press them. **Its errors** copies the errors and warnings the editor already shows for the file in front of you; PromptPolish does not read the file. **Its path** adds the path relative to the project, or the bare file name for a file outside the project, so a folder name from elsewhere on your disk is not added. What is added appears in your prompt, where you can see and edit it, and is sent only if you then improve the prompt with an LLM provider.

## What the Add buttons and the path check read

Each of these runs only when you press its button, and what it adds is put into the prompt box, where you can see and remove it before anything else happens.

- **Selected code** reads the text you selected in the editor. A selection over 8,000 characters is refused.
- **Files…** adds the paths of the files you pick in the file dialog. The files are not opened.
- **Git changes** asks the editor's built-in Git extension for the branch name and the names of files with uncommitted changes. No file contents and no diff are read.

The **file path check** is the one thing that looks at the project without a button press. When a project is open and you name a relative path in your prompt, such as `src/app.ts`, PromptPolish asks the editor whether that path exists. If it does not, it lists the names in the nearest existing folder on the way to that path, to suggest the name you probably meant. It looks up only paths you typed, never opens a file, ignores absolute paths and paths that climb out of the project, and sends nothing. `promptPolish.promptCheck.paths` turns it off.

## Backup, import and export

- **Back up to a file…** writes your saved prompts as plain JSON to the file you choose.
- **Import from a file…** reads the one file you choose, at most 8 MB, and adds its prompts. It never changes or removes a prompt you already have.
- **Export as file…** writes one prompt as a command file. You confirm the file before it is written, and an existing file is replaced only if you say so. A command file is plain text and is usually committed with the project, so PromptPolish asks first when the text looks like it contains a password, key or token.

## The MCP server

`dist/mcp.js` is a separate program that an MCP client (Claude Code, Cursor, VS Code) starts and talks to over its standard input and output. It is not started by the extension, and nothing connects to it unless you add it to a client yourself.

- It uses the built-in engine only. It makes no network request, whatever provider the editor is set to.
- It opens one file, the bundled English word list. It writes no file.
- It logs nothing about the prompts it handles. An error it reports never contains the prompt.
- A single message over 4 million characters is dropped.
- The prompt it receives comes from the client, which may be a model acting on your behalf. The result is text for you to read; the server runs nothing.

## Settings a project cannot change

`promptPolish.provider`, `promptPolish.secretCheck.enabled`, `promptPolish.openai.baseUrl`, the per-mode model settings, `promptPolish.customInstructions` and `promptPolish.context.activeFile` are read from your user settings only. Workspace settings cannot switch the provider, disable the sidebar credential check, redirect the OpenAI key, add standing instructions or enable file context.

## The built-in engine

The built-in engine reads one file, the word list shipped inside the extension (`data/words-en.txt`), and writes nothing. It does not learn from your prompts and keeps no record of them.
