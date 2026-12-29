# Bring a playground result into VS Code

Use this when you want to keep an edited prompt and reuse it later. For a single paste, **Copy** is quicker.

1. In the playground, choose **Polish prompt**. Use **Review edits** to choose wording, then choose **Save for VS Code**.
2. Give it a short name and choose **Download JSON**. Anyone with the file can read the name and text. Keep it outside shared or synced folders if the content is private.
3. In VS Code with PromptPolish installed, open the Command Palette with Ctrl+Shift+P or Cmd+Shift+P. Run **PromptPolish: Import Saved Prompts from a File** and select the download, usually `promptpolish.json`.
4. Choose the entry under **Saved prompts**. Fill any `{{blanks}}` when prompted. Importing alone leaves the active draft untouched.

There are two independent copies. Delete the file using your file manager and remove the saved entry in the editor to clear both. Also clear any copies in backups or synced folders you control. There is no account, link or permission grant to revoke.

## Troubleshooting

| What you see | What to do |
|---|---|
| No save action | Polish the current draft again. Changing the draft, sample, mode or format clears the last result. Changing a review choice updates the text used by Copy and Save. |
| Download unavailable or missing | Check the browser's downloads and site permissions. Retry once by hand or copy the result. The site can report a request only. The browser controls the destination and can cancel or block it. |
| Possible credential | Check both fields. Remove sensitive text or use a placeholder such as `{{token}}`, then polish again. The browser blocks flagged downloads. Cancel a flagged import unless you have reviewed the file and accept plain-text storage. |
| Result too long | Shorten it before saving. The editor can polish longer drafts than its saved library accepts. |
| Nothing added | An identical copy may already be saved. At 50 entries, back up your library, remove an unneeded prompt and retry. A different prompt under the same name gets an “(imported)” suffix. |
| Unreadable or unsupported file | Check read permission, choose the original UTF-8 download or export it again from a compatible version. Never change the version number to force acceptance. |
| Storage error or list changed | Check the editor profile's available storage and saved entries, then retry. Repeating an unchanged import is safe. |

## Integration decision

Local review on 29 December 2026, starting at `2e9d95d`. The playground offered a clipboard copy and the extension already read and wrote saved-prompt files. The missing step was getting a named result into the library without reconstructing it in the sidebar. The ranking reflects engineering judgment. No usage telemetry was collected.

| Rank | Option and user benefit | Cost, maintenance and portability | Privacy, reliability and fallback |
|---|---|---|---|
| 1 | **Implemented** a single saved prompt via a [browser download](https://developer.mozilla.org/en-US/docs/Web/API/HTMLAnchorElement/download) and the existing import command | High benefit for reuse. Small change, shared schema, broad browser support and readable JSON. | Requires an explicit download and file selection. Plain text persists. If blocked, Copy remains available. |
| 2 | Expose the bundled offline server through [VS Code MCP discovery](https://code.visualstudio.com/api/extension-guides/ai/mcp) to avoid recopying paths on updates | Useful for chat users. Moderate maintenance and editor lock-in. The provider API is absent from the project's pinned VS Code 1.100 types. | Launching a local process calls for a separate opt-in and trust review. Keep the existing manual setup. No client or account changes here. |
| 3 | Add a [save picker](https://developer.mozilla.org/en-US/docs/Web/API/Window/showSaveFilePicker) for location control | Small extra benefit beyond a normal download. A second code path with limited browser support. | Needs a secure context and user activation. File handles and write failures add permission handling. Keep browser downloads. |
| 4 | Copy serialized JSON via the [Clipboard API](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/writeText) | Low effort but still requires file creation or a new paste command. | Clipboard managers may retain content. Secure context and permission restrictions apply. Keep plain-text Copy and manual selection. |

The selected path is browser and editor code only. No new package, third-party license, API token, cloud account, service region, request quota or per-use charge applies. Existing browser, device, editor and organizational policies still apply. Public API references on this page were checked on 29 December 2026.

## Contract and data flow

- `website/src/playground.ts` owns the current result. `website/src/download.ts` reads it again on submission. The draft, diff HTML, review notes, settings and local IDs are excluded. A [modal dialog](https://developer.mozilla.org/en-US/docs/Web/API/HTMLDialogElement/showModal) keeps the name field separate from the editor. Cancel or Escape discards the name.
- The lazy engine calls `preparePromptFile` in `src/core/library.ts`. It runs the saved-prompt validator and checks the cleaned name and final text locally with `src/core/secrets.ts`. The browser creates a UTF-8 JSON [Blob](https://developer.mozilla.org/en-US/docs/Web/API/Blob/Blob), [creates a temporary URL](https://developer.mozilla.org/en-US/docs/Web/API/URL/createObjectURL_static) and [revokes it](https://developer.mozilla.org/en-US/docs/Web/API/URL/revokeObjectURL_static) on a one-second timer. The filename is constant. No prompt or name goes in the address bar, browser storage, network requests or logs.
- [The actual browser fixture](../tests/fixtures/playground.json) shows the `promptpolish-library` envelope, numeric `version: 1` and one item in `prompts`. The name must be nonblank, with a maximum of 80 UTF-16 code units. The text must be nonblank and at most 20,000 units. A supplementary character such as an emoji can take two units. The `saved` value is Unix time in milliseconds. Full library backups also support `pinned: true`.
- `src/extension.ts` reads the [user-selected file](https://code.visualstudio.com/api/references/vscode-api#window.showOpenDialog) using the editor filesystem. It checks the reported and actual size against 8,000,000 bytes and rejects invalid UTF-8. The parser accepts a BOM, limits decoded input to 2,000,000 units and rejects unknown formats and missing or unsupported versions. It skips unusable entries, normalizes names, ignores external IDs and creates fresh local IDs. It retains existing entries and pins. Duplicate detection compares case-insensitive names and exact text, including numbered collision names when the original is occupied.
- New entries go to `library.v1` in [VS Code global state](https://code.visualstudio.com/api/extension-capabilities/common-capabilities#data-storage) only on import. PromptPolish does not enable Settings Sync for this key. Use a local file and profile to keep the entire transfer on one computer. Browser-managed or remote folders may have their own storage policies.
- There is no remote request, webhook, background task, timeout or automatic retry for this transfer. One submit requests one download. Repeating a download can create another file. Importing it again recognizes an existing entry. Other interfaces stay independent. The sidebar offers selection, clipboard, terminal and command-file exports. The chat tool can call a configured provider. The stdio MCP server exposes offline `polish_prompt` and `check_prompt`. Import triggers none of these.

## Security review

The protected data is the result, name, downloaded file and existing library. The user controls the two transfer steps. Treat every selected file as untrusted, even when the original came from the playground. The input rules follow [OWASP guidance on validation and length limits](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html).

| Priority and evidence | Likelihood and confidence | Mitigation and remaining risk |
|---|---|---|
| 1. A sensitive prompt could persist in a file or be imported without warning. The old import in `src/extension.ts` stored every accepted entry. | Plausible, high confidence in the code path | Scan both fields before download and on import. Require explicit agreement for flagged imports. Patterns miss some secrets and can flag harmless examples. Files and editor storage remain readable. |
| 2. A repeated name conflict consumed another library slot. Reproduced with a pinned original and two different bodies in `features4.test.ts`. | Likely on repeated imports, high confidence | Check existing suffixes, including gaps and full libraries. Keep user entries intact. Manually using an identical generated name and body can count as a duplicate. |
| 3. The previous parser accepted unknown versions and the decoder could substitute invalid bytes. | Plausible with manually edited or future files, high confidence | Validate the envelope and decode strictly. Versionless hand-built files now fail. All project serializers since the original backup implementation in `792affa` emit version 1. |
| 4. A save during confirmation or an editor write failure could leave stale state. | Occasional, verified with local mocks | Recheck the library after consent. Restore the prior in-memory list on failed import and offer a retry. The file remains under user control. |

Access stays limited to the download and the file chosen in VS Code. The existing site policy in `netlify.toml` permits no network connections from scripts. UI messages use text nodes, with no credential value or file body in notifications. Import never executes content, makes a model call or invokes terminal commands. Review prompts before later sharing them with a model. No dependency, host policy or remote configuration changed.

## Repeat the checks

From a checkout with development dependencies and the lint tools installed, run `npm run check`, `npm run test:integration`, `npx tsc --noEmit -p website`, `npm run site` and `npm audit --omit=dev`. The targeted tests are `npm test -- tests/unit/features4.test.ts tests/unit/libraryImport.test.ts`. The integration suite uses a temporary editor profile.

Serve `website/dist` on loopback. Choose **Fix only**, enter `review {{file}} for typos and fix teh errors` and polish. Open **Review edits**, leave the suggestions selected, name the result `Review typos` and download. Compare the JSON to the fixture, allowing a different timestamp. Import it twice over an existing **Review typos** with different text. Expect one renamed entry, one unchanged original and a prompt for the file blank when opening the imported entry.

Also try Escape, a blank name, a synthetic credential, a result over 20,000 units and a browser with downloads unavailable. Confirm that none creates a file. Change the draft and verify the save option clears. Inspect the network and storage panels for the absence of the test text.

## Local verification on 29 December 2026

| Check | Observed result on Windows 11 |
|---|---|
| Baseline and final build | The original targeted unit file passed 144 tests. After the changes, type checking, lint, all 1,523 unit tests, compilation, the website type check and the seven-page build passed. The homepage script grew from 7,902 to 9,917 bytes and the lazy engine from 117,935 to 121,868 bytes, measured minified before compression. |
| Browser transfer | Headless Chrome 159 and Firefox 159 produced the same fixture with the clock fixed. Both passed keyboard, cancellation, credential, stale result, XML, download denial and retry, URL cleanup, size and missing API checks with the site's configured content policy. Six viewport widths from 320 to 1,410 pixels fit. The test markers were absent from requests, browser storage, page URLs and logs. Chrome also passed the seven-page navigation check. |
| Editor and recovery | VS Code 1.151.1 passed all 45 tests including import of the Chrome file and reuse of its template. The official MCP client check passed. Editor mocks covered permission loss, warning responses, concurrent edits and storage failure. Native consent dialogs and actual disk exhaustion were not exercised. |
| Dependency and source review | The runtime audit reported zero vulnerabilities. Two existing development advisories are recorded in [the security notes](../SECURITY.md#known-limits). The project's local credential detector and additional token patterns flagged only synthetic unit-test expressions in the changed lines. |

These checks cover a local build. Safari, physical phones, other operating systems, remote profiles and a hosted deployment of this change remain unverified.
