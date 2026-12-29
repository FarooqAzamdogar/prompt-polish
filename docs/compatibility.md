# Compatibility record

The original checks ran on 22 December 2026. Later runs are dated in the tables. "Verified" means the behaviour was observed on this project's build. Everything else is from documentation or third-party reports and is marked as such.

## Hosts tested

| Host | Version | OS | Evidence | Result |
|---|---|---|---|---|
| VS Code | 1.151.1 | Windows 11 Pro 10.0.26300 | `npm run test:integration` with `VSCODE_EXECUTABLE` pointing to the cached VS Code test build, temporary profile | 48/48 pass (30 December 2026) |
| Playground download | Chrome 159, Firefox 159 | Windows 11 | Local build with headless browsers, [test steps and fixture](playground-import.md#repeat-the-checks) | Both produced matching files. VS Code imported the Chrome file (29 December 2026) |
| Cursor | not installed | | | NOT RUN |

`engines.vscode` is `^1.100.0`. The newest API used, language model tools, needs 1.95. 1.100 was chosen because it is what the official samples target and it sits below Cursor's reported base versions. It has been type-checked against `@types/vscode` 1.100 and run on 1.151.1 only. It has not been run on 1.100 itself.

### Sidebar policy check

On 30 December 2026 the VS Code test host logged a missing content security policy warning while opening the sidebar. In a separate Chrome check, the HTML produced by `PolishViewProvider` matched the editor's policy selector. The installed stylesheet and script loaded, the grouped Undo action returned the expected text, and the browser blocked a script without the required nonce and a network request. This check used a simulated VS Code API. The reason for the host warning is still open.

## Playground review

Run `npm run site` first. The optional [browser test](../tests/browser/playground.cjs) uses Playwright Core 1.65.2, installed Chrome and a matching Playwright Firefox build. Install this test tool in a separate folder and point `NODE_PATH` at that folder's `node_modules`. It adds no dependency to the extension or site.

```sh
node tests/browser/playground.cjs chrome
node tests/browser/playground.cjs firefox
```

The test intercepts browser requests and serves files from the local build with the policy in `netlify.toml`. It uses a simulated clipboard, a real browser download and synthetic drafts. It checks draft restoration after editing samples, keyboard choices, late clipboard responses, data in the exported file, grouped XML and seven viewport widths. The test never pastes into an external service.

## APIs used

| API | Used for | Stable since | Source | Verified here |
|---|---|---|---|---|
| `window.registerWebviewViewProvider`, `contributes.views` with `"type": "webview"` | Sidebar panel | 1.50 | https://code.visualstudio.com/api/extension-guides/webview | Yes: view focus command registered and state rendered in tests |
| `webview.cspSource`, `asWebviewUri`, `retainContextWhenHidden` | Local-only assets, restrictive CSP | 1.50 | same | Loaded in tests; CSP not separately audited in a browser |
| `ExtensionContext.secrets` (`get`, `store`, `delete`) | API keys | 1.53 | https://code.visualstudio.com/api/references/vscode-api | Missing keys tested in VS Code. Masked input, save, replacement, cancellation, removal and storage failures tested with [editor doubles](../tests/unit/access.test.ts). |
| `Terminal.sendText(text, false)`, `window.terminals` | Send to terminal | long-standing | same | NOT RUN in a host (interactive). Safety rules unit tested |
| `workspace.applyEdit` | Replace selection | long-standing | same | Yes, including Undo |
| `workspace.registerTextDocumentContentProvider`, `vscode.diff` | Open comparison | long-standing | same | NOT RUN in a host |
| `lm.selectChatModels`, `LanguageModelChat.sendRequest`, `LanguageModelError` | Editor model provider | 1.91 | https://code.visualstudio.com/api/extension-guides/ai/language-model | Simulated unavailable model and permission denial. Live sign-in and consent were not exercised. |
| `lm.registerTool`, `contributes.languageModelTools` | `polish_prompt` tool | 1.95 | [VS Code tools](https://code.visualstudio.com/api/extension-guides/ai/tools) | Registration verified in VS Code. Approval, credential checks, cancellation and invocation tested with mocks. Live chat not run. |
| Implicit activation for contributed commands and views | `"activationEvents": []` | 1.74 | https://code.visualstudio.com/api/references/activation-events | Yes |

Notes from the documentation:

- The Language Model API has no system role. The rewriting policy is sent as a first user message, and the prompt data as a second.
- `selectChatModels` and the first `sendRequest` must follow a user action, and the first request shows a consent dialog. PromptPolish calls them only when the user starts a rewrite.
- Messages cannot be posted to a hidden webview. The host keeps the state and resends it when the view becomes visible.

## Chat participants

The brief asked for an `@polish` chat participant. The VS Code chat guide (https://code.visualstudio.com/api/extension-guides/ai/chat) now says chat participants are deprecated and not supported in the Copilot harness, and tells extension authors not to use them for new integrations. Release notes for 1.146 (https://code.visualstudio.com/updates/v1_146) deprecate the Local harness that still runs them.

Decision: `@polish` is not shipped. The `polish_prompt` language model tool replaces it and uses the same rewrite service. Reinstating a legacy participant is a small change if the owner wants it; see `CHANGE_REQUESTS.md`, CR-2.

## Cursor

Nothing in this section was verified on a Cursor install.

| Question | What was found | Source | Confidence |
|---|---|---|---|
| VS Code base version | 1.105.1 through mid-2026; 1.128.0 reported for builds dated September 2026 | https://forum.cursor.com/t/outdated-vscode-version-vscode-version-1-105-1/156543 ; https://github.com/cluesmith/codev/issues/1608 | The 1.128 figure rests on one third-party issue |
| Product name | One research source reported Cursor was renamed in late November 2026 and its docs moved | reported by a research pass, not confirmed against an official announcement | Low. Check before writing user-facing text |
| Chat participants | An extension's participant loaded but was not reachable from Cursor's chat (March 2025 report) | https://forum.cursor.com/t/vscode-copilot-chat-extension-for-cursor/59115 | Old, single report |
| `vscode.lm` | Defined, but `selectChatModels()` returned no models (January 2025; staff said models were not exposed) | https://forum.cursor.com/t/vscode-language-model-api-support/44585 | Old; current status unknown |
| Language model tools | No information found | | Unknown |
| Marketplace | Open VSX, not the Microsoft Marketplace | https://forum.cursor.com/t/extension-marketplace-changes-transition-to-openvsx/109138 | Documented |

What this means for PromptPolish in Cursor:

- The core workflow (panel, command, shortcut, Anthropic and OpenAI keys, copy, replace, terminal) uses only long-standing APIs. It is expected to work and is untested.
- The editor-model provider is expected to be unavailable. PromptPolish treats an empty model list as "not available" and asks for an API key.
- The `polish_prompt` tool is registered only if `vscode.lm.registerTool` exists, inside a try/catch. Whether Cursor accepts the `languageModelTools` manifest entry without a warning is untested.

To test in Cursor: install the same `.vsix`, run **PromptPolish: Improve Prompt** on a selection with an API key set, and run the integration suite with `VSCODE_EXECUTABLE` pointing at Cursor's executable.

## Providers

| Provider | SDK | Request features | Verified |
|---|---|---|---|
| Anthropic | `@anthropic-ai/sdk` 1.24.0 | `messages.stream`, `output_config.format` JSON schema, `output_config.effort` | Type-checked and unit tested with a fake client. No live request |
| OpenAI | `openai` 7.80.0 | `chat.completions.create` with `stream: true` and `response_format` JSON schema | Type-checked and unit tested with a fake client. No live request |

The default OpenAI model ID (`gpt-5`) was not checked against a live account. Set `promptPolish.openai.model` to a model your account offers.

## MCP server

| Item | Value |
|---|---|
| Protocol versions the server answers | 2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05 |
| Transport | stdio, one JSON-RPC message per line |
| Checked against | `@modelcontextprotocol/sdk` 1.32.3 client, on Node.js 26.13, Windows 11, 30 December 2026 (`node tools/mcp-check/check.mjs` against the production build) |
| Result | Pass: initialize, ping, tools/list, both tools, a tool error, an unknown tool, an unsupported method |
| Claude Code, Cursor, VS Code as clients | Not run. The setup text for each (`claude mcp add`, `.cursor/mcp.json`, `.vscode/mcp.json`) is written from their documentation and was not tried in them |

The server is hand-written rather than built on the SDK, so the extension has no MCP dependency. The SDK is installed only under `tools/mcp-check` for this check.

## Git

**Git changes** uses the API of the editor's built-in Git extension (`vscode.git`, `getAPI(1)`): the repository's `rootUri`, `state.HEAD.name` and the `uri` of each entry in `indexChanges`, `workingTreeChanges`, `mergeChanges` and `untrackedChanges`. Tested in VS Code 1.151.1 against a throwaway repository. Where that extension is missing or disabled, the button reports that no repository was found.

## Exported command files

Written from each tool's documentation as read on 23 December 2026 by a research agent; not run in the tools.

| Kind | Path | Front matter written |
|---|---|---|
| Claude Code skill | `.claude/skills/<name>/SKILL.md` | `description` |
| Copilot prompt file | `.github/prompts/<name>.prompt.md` | `description`. The page describing these files says the harness that runs them is deprecated, with removal planned for February 2027 |
| Codex skill | `.agents/skills/<name>/SKILL.md` | `name`, `description` |
| Gemini CLI command | `.gemini/commands/<name>.toml` | `description`, `prompt` |
