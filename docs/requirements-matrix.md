# Requirements and evidence

## Provider access in version 0.4.0 (30 December 2026)

PromptPolish is an offline extension with an optional model connection. The seven-page site has no identity service, user database, email entry or password fields. Registration, sign-in, sign-out and password recovery belong to the chosen provider or editor. The [access guide](../README.md#accounts-and-access) explains which action disconnects a key, stops remote rewrites or ends an editor session.

| Scenario | What was verified |
|---|---|
| First use and switching providers | The VS Code host tests start in a new profile. Offline works immediately. Each cloud provider requests its own key. Returning offline clears setup. A workspace cannot select a provider or turn off the credential warning. |
| Add, replace or remove a key | [Access tests](../tests/unit/access.test.ts) use simulated masked input and secret storage. They cover cancellation, blank and malformed input, replacement, missing keys, removal confirmation, isolation of the other provider and failed reads or writes. |
| A saved cloud key and a local model | A simulated SDK request previously carried the synthetic saved key. The local path now skips the lookup and sends a fixed placeholder. Separate tests inspect provider destinations and redirect handling with a simulated transport. |
| Account or permission failure | The editor model selector distinguishes denied consent from an unavailable model. Changing destinations clears stored consent for sensitive drafts. API errors omit raw service responses. |
| Limits | No live provider login, password change, email delivery, billing or revocation was attempted. Native key dialogs and the operating system’s keychain were simulated for changes. |

`npm run check` passed 1,578 unit tests across 21 files, type checking, lint and compilation. `npm run test:integration` passed 48 cases on VS Code 1.151.1. The MCP client check and website production build passed.

## Earlier baseline

Status as of 24 December 2026, build 0.2.4. PASS means the behaviour was observed in a test run on this build. NOT RUN means the code exists but was not exercised. BLOCKED means it could not be run on the build machine.

Commands used, all exit code 0:

```text
npx tsc --noEmit                     type-check
npx vitest run                       1,440 unit tests in 16 files
node tests/integration/run.cjs       43 extension-host tests, VS Code 1.151.1, Windows 11
node tools/mcp-check/check.mjs       MCP server against the official MCP client library 1.32.3
npm run eval -- offline              built-in engine on the 30-case corpus
npm run eval -- score evals/replies  30 model replies scored
npm run package                      promptpolish-0.2.4.vsix
code --install-extension ...         installed into a temporary profile
npm run site                         6 pages (website/build.ts)
```

## Extension

| Requirement | Status | Evidence |
|---|---|---|
| Sidebar view, command, shortcut, context menu | PASS (registration) | Integration: "activates and registers its commands". The shortcut and menu were not pressed by a person |
| Selection workflow sends only the selection | PASS | Integration: "improves the selected text" |
| No selection opens the panel and reads nothing | PASS | Integration: "opens the panel without reading the file" |
| Streaming preview, marked unverified, actions disabled until validated | PASS (logic) / NOT RUN (visual) | Unit: preview tests in `rewrite.test.ts`, `stream.test.ts`. The rendered panel was not viewed by a person |
| Editable output, edited marker, protected-text warning on edit | NOT RUN | Code in `extension.ts` `onEdited`; `findRemovedLiterals` unit tested |
| Change list, provider and mode indicator, word diff | PASS (state) | Integration asserts `changes`, `providerLabel`, `diff` |
| Cancel and stale-request handling | PASS (core) | Unit: cancellation and timeout. Stale-event guard in `extension.ts` not directly tested |
| Original and prior result kept through errors | PASS | Integration: "keeps the text and the last accepted result" |
| Copy | NOT RUN | Clipboard not exercised in tests |
| Replace selection: captured range only, single undoable edit | PASS | Integration: three tests, including Undo and a second editor |
| Multi-selection refused | NOT RUN | `captureSelection` returns `multiple`; no test |
| Send to terminal: pick, confirm, never Enter, multi-line to clipboard | PASS (rules) / NOT RUN (host) | Unit: terminal-guard cases in `core.test.ts`. The picker and dialog are interactive and were not run |
| Open comparison (diff view) | NOT RUN | |
| Three modes | PASS (prompts built) | Unit: policy tests. Behaviour: evaluation below |
| Anthropic and OpenAI providers behind one interface | PASS (mocked) / BLOCKED (live) | Unit: `providers.test.ts` with fake clients. No API key available |
| Editor Language Model provider | NOT RUN | Type-checked. Needs a signed-in Copilot session |
| No provider or model fallback | PASS | Unit: "an explicit choice never switches"; Anthropic request has no fallback fields |
| Keys in SecretStorage, masked input, set, replace, delete | NOT RUN | Interactive. Read path used in integration test "asks for a key" |
| Errors: missing key, auth, rate limit, quota, network, timeout, refusal, invalid output, empty input, too long | PASS | Unit: error mapping tables for both SDKs; rewrite tests |
| No telemetry, no logging of prompts or keys | PASS (inspection and test) | Unit: "does not log anything", "never puts the prompt text in an error message". No telemetry code exists |
| `polish_prompt` chat tool | PASS (registered) / NOT RUN (invoked) | Integration: tool listed in `vscode.lm.tools` |
| `@polish` chat participant | Not built | Deprecated by VS Code. See `CHANGE_REQUESTS.md` CR-2 |
| Webview CSP, allowlisted messages, text-only rendering | PASS (protocol) / NOT RUN (browser audit) | Unit: protocol cases in `core.test.ts` |

## Rewriting

| Requirement | Status | Evidence |
|---|---|---|
| Strict JSON schema for every provider | PASS | Unit: `schema.test.ts` |
| Streaming decoder handles split escapes and Unicode | PASS | Unit: every chunk size from 1 to 7 |
| Protected spans: tokens, restoration, count validation | PASS | Unit: `protect.test.ts` |
| Prompt encoded as data, separate from instructions | PASS | Unit: boundary test |
| At least 10 messy prompts evaluated, including code, a non-English language and a very short one | PASS, with a caveat | 30 cases, two policies, 60 replies. Replies came from Claude Opus running as stand-in agents, one attempt per case, not from the production API. `evals/results/2026-12-22-claude-opus-subagents-30.md` |
| 100% preservation of detected literals in accepted outputs | PASS on this run | 59 of 60 replies accepted, and the `literals` check passed for all 59. The one rejection was correct: `long-multi-task` under `baseline-1.0` dropped the second copy of a protected URL, so the extension refused the rewrite |
| No known meaning-changing accepted output | FAIL (minor) | `structured-1.1`: `roman-urdu` dropped the clause "kaam nahi kar raha"; the local negation warning fired. `baseline-1.0`: three rewrites added something the user did not write (`stack-trace` adds "find and fix the cause", `regex-literal` adds "find out which one is causing the rejections", `sql-block` adds the criterion "returns the same results as the original"); no local warning fired for these. Reviewed by the implementing model, not by a person |
| Real-provider run, latency, tokens, cost | BLOCKED | No API key |
| 30-case corpus | PASS | 30 cases in `evals/corpus.ts`; `tests/unit/corpus.test.ts` checks ids, required literals and the protect/restore round trip. Not held out: the same model family wrote the cases and the policy |

## Release

| Requirement | Status | Evidence |
|---|---|---|
| VSIX builds; contents checked | PASS | 12 files: manifest, README (without its SVG pictures), LICENSE, `dist/extension.js`, `dist/mcp.js`, the word list and its notice, 3 media files, plus package metadata. The MCP server was run once from inside the unpacked package |
| VSIX installs in VS Code | PASS | Installed into a temporary profile as `FarooqAzam.promptpolish@0.2.4` |
| VSIX installs and runs in Cursor | BLOCKED | Cursor not installed |
| macOS and Linux | NOT RUN | |
| CI | NOT RUN | `.github/workflows/ci.yml` is manual-only (`workflow_dispatch`) so pushes use no GitHub Actions minutes; never executed. The same steps run locally with `npm run verify` |
| Lint | PASS | `npm run lint`: ESLint 10 with typescript-eslint type-aware rules, 0 errors and 0 warnings. Installed separately in `tools/lint` with TypeScript 5.9, because typescript-eslint cannot use TypeScript 7 |
| Dependency audit | PASS (runtime) | `npm audit --omit=dev`: 0 vulnerabilities. Dev tooling: 2 moderate, both in `minimatch` under `@vscode/vsce` |
| Secret scan | NOT RUN | No keys were available to leak; no scanner was run |
| Screenshots | NOT DONE | The panel was never viewed by a person in this build |

## Website

| Requirement | Status | Evidence |
|---|---|---|
| Static site builds | PASS | 6 pages |
| Local links resolve | PASS | Scripted check of every `href` and `src` |
| Demo uses real, labelled outputs and makes no requests | PASS (inspection) | Data generated from the evaluation results; CSP `default-src 'none'` |
| Rendering, responsive layout, keyboard, contrast | NOT RUN | No browser was available |
| Lighthouse | NOT RUN | |
| Canonical links, sitemap, robots.txt | Deferred | Generated when `SITE_URL` is set, after a domain is chosen |
| Next.js | Not used | See CR-8 |

## Added after the first build

| Feature | Status | Evidence |
|---|---|---|
| Wider literal protection (dotfiles, flag values, units, stack traces) | PASS | Unit: `features.test.ts`. Editor: `locks dotfiles, flag values, units and stack traces` |
| Protected terms setting | PASS | Unit and editor tests; a rewrite that alters a term is rejected |
| Local model without a key | PASS against a stand-in server, NOT RUN against Ollama or LM Studio | Unit: real HTTP round trip to a throwaway server on 127.0.0.1. Editor: setup card and unreachable-server message. Neither product was installed here |
| Added and left-out content warnings | PASS as a heuristic | Unit tests; on the 60 saved replies it flags the known dropped clause and the three known added instructions, with one false alarm (`url` under `baseline-1.0`). It missed an inferred goal sentence in `stack-trace` under `structured-1.1` |
| Undo one change, Restore rewrite | PASS (logic) | Unit and editor tests through the test API. The buttons were not clicked in a visible panel |
| Token and cost display | PASS (logic) | Unit and editor tests with faked usage. No real provider response was seen. Built-in prices: Anthropic only, dated 2026-11-03 |
| Session history, memory only | PASS (logic) | Unit and editor tests. The list was not looked at in a visible panel |

## Added on 23 December 2026

| Feature | Status | Evidence |
|---|---|---|
| Built-in engine, no LLM (default provider) | PASS for what it claims: English spelling and mechanics, sentence grouping, literals kept | Unit: `offline.test.ts` (127 tests, including all 30 corpus cases and a run with `fetch` removed). Editor: "the built-in engine works with no key, no provider and no network". Corpus: 30 of 30 accepted, 30 of 30 pass the automatic checks. Those checks measure that nothing was added, dropped or altered; they do not measure how much clearer the prompt became. 5 of the 30 cases are not English and come back unchanged |
| Built-in engine: output quality judged by a person | NOT RUN | The 30 outputs were read by the author of the engine only |
| Secret check before sending to an LLM | PASS (logic) | Unit: 14 secret formats found, 12 look-alikes not flagged. Editor: held, cancel, redact, send anyway, switch off. A pattern match; unknown formats are missed |
| Answer open questions | PASS (logic) with a faked provider | Unit and editor tests. Whether a real model folds the answers in well was not observed |
| Rewrite again: Shorter, More detail, Plainer | PASS (request content) | Unit and editor tests check what is sent. No real model's shorter or plainer output was seen |
| Model per mode | PASS (selection) | Unit: `modelForMode`. Editor: "uses the model named for the mode". No request was made to the named models |
| Local prompt tips | PASS as a heuristic, English only | Unit: 13 tests. Editor: "shows tips for the prompt as it is typed" |
| Opt-in file name and language | PASS | Editor test opens a real file and checks the request carries the name and language, and not the folder or contents. Off by default |
| Custom instructions | PASS (request content) | Unit and editor tests. Effect on a real model's output not observed |
| Settings a project cannot override | NOT RUN | `scope: application` is declared in the manifest for the base URL, per-mode models, custom instructions and file context. No test opens a workspace that tries to override them |
| Hard cases (`hard.test.ts`, 252 tests) | PASS after fixes | 31 hostile inputs of 50,000 characters each finish in under 3 seconds; 400 random prompts in three modes keep every literal, number and negation; 160 tool names and shorthand words are left alone; 7 mixed-language prompts keep their non-English words. Writing these tests found and fixed: scans that slowed quadratically (a 50,000-character paste could freeze the editor for 10 to 30 seconds), accented words being damaged, Roman Urdu "nahi" being altered, bug reports filed as constraints, a goal sentence moved above what "it" refers to, tool names being "corrected", and three input-validation gaps |
| New panel parts seen by a person | NOT RUN | Secret notice, tips, question boxes, adjustment buttons and the file checkbox were exercised through the test API only |

## Added later on 23 December 2026 (from a survey of similar tools)

Sources for these features: open-source prompt improvers and prompt linters, offline grammar checkers (Harper, LanguageTool, retext, Vale styles), and the prompt-writing guides of Anthropic, OpenAI, GitHub Copilot and others. The survey was done by research agents reading the public pages; nothing from this project was sent to them.

| Feature | Status | Evidence |
|---|---|---|
| Wrong-word patterns in the built-in engine | PASS for the listed patterns | Unit: `grammar.test.ts`, 109 sentences that must be fixed and 130 that must be left alone (counter-examples taken from Harper's and LanguageTool's own tests where they exist), quoted text, code punctuation, tokens, non-English text, 8 hostile inputs. Editor: "fixes a wrong word that is spelled correctly". Corpus: 30 of 30 still pass; the 4 outputs that changed were read and are correct |
| Wrong-word patterns on real users' prompts | NOT RUN | Every test sentence was written for the test. No corpus of real prompts was available, so the false-fix rate in real use is unknown |
| Wordy phrases in Shorter | PASS | Unit: 12 swaps, 8 look-alikes left alone, protected text untouched |
| Prompt checklist and blanks | PASS as a heuristic, English only | Unit: 24 task guesses, scores, blanks, unfilled blanks ignored. Editor: "shows a checklist for the prompt and adds blanks for what is missing". Whether the task guess matches what people mean was not measured |
| Layout: plain, Markdown, XML | PASS for the built-in engine; request content only for LLMs | Unit: exact output in each layout, same words in all three, no false "added text" warning for tags. Editor: "writes the sections as Markdown headings or XML tags". No real model was asked for a tagged layout |
| Saved prompts | PASS (logic) | Unit: limits, replace by name, malformed stored data dropped, blanks filled without re-expansion. Editor: save, replace, refuse a secret, load with a blank filled, delete. The name box, the delete confirmation and survival across an editor restart were not exercised |
| Add the open file's path and errors | PASS | Editor test sets real diagnostics on a document and checks the added text, that hints and file contents are left out, and that a file outside the project is named without its folder |
| New tips: emphasis, repeated sentence, unfilled blank | PASS as heuristics | Unit tests with look-alikes that must stay quiet |
| New panel parts seen by a person | NOT RUN | The checklist card, Layout box, Save button, saved list and Add buttons were exercised through the test API only |

## Added on 24 December 2026

The features below were ranked in the 23 December survey of similar tools and left out of the first pass. One group was left out again on purpose: gathering context without being asked (chat history, a Git diff, a scan of the code base), which the owner's brief rules out. What was built instead adds context only when a button is pressed.

| Feature | Status | Evidence |
|---|---|---|
| Templates for eight kinds of task | PASS | Unit: each template is recognised as its task, a filled one scores 100, empty lines are dropped, existing text is kept. Editor: "starts from a template and adds standing instructions the user chose" |
| Standing instructions | PASS | Unit: each line is added once, sorted as an instruction, and comes back word for word. Editor: same test |
| Add selected code, picked files, Git changes | PASS | Unit: formatting, limits, fences, every reference style through all three modes. Editor: two tests, one against a real throwaway Git repository through the editor's Git extension |
| File reference style (`@path`, `#file:path`) | PASS (text produced) | Unit and editor tests. Whether each agent treats the text as a mention was not tried in the agents |
| File path check with a suggestion | PASS | Unit: 14 path-finding cases, 7 texts where nothing must be found, suggestions only when one name is close, only folders on the way are listed. Editor: "points out a file path that is not in the project and suggests the real one", including the off switch |
| Saved prompts: pin, backup, import | PASS (logic) | Unit and editor tests through the test interface, with a real file. The file dialogs were not opened |
| Export as a command file | PASS (file written) / NOT RUN (in the tools) | Unit: exact file contents for the five kinds, YAML and TOML escaping. Editor: files written to a temporary folder, no overwrite unless told, refused for text that looks like a secret. The files were not run in Claude Code, Copilot, Codex or Gemini CLI |
| MCP server | PASS against the official client library / NOT RUN in Claude Code or Cursor | Unit: protocol handling, error codes, line framing. `npm run test:mcp`: connect, list, call, errors. Also run once from inside the unpacked package |
| Four new tips | PASS as heuristics | Unit tests with look-alikes that must stay quiet |
| Before-and-after score | Not built | The checklist score cannot honestly rise from a rewrite, because the rewrite never adds content. The score rises when the author fills in what is missing |
| Model arena, editable meta-prompt, automatic context | Not built | The first two need an LLM and add little to a tool whose default has none; the third is ruled out by the brief |

### The built-in engine after an adversarial test pass

A test agent ran 516 realistic prompts, about 1,420 single words and 22 timing inputs through the engine and reported 15 groups of defects.

| Finding | Status | Evidence |
|---|---|---|
| Negations dropped ("musnt" to "must", curly apostrophes) | FIXED | `regressions.test.ts`: 11 exact cases, 15 misspelt contractions that must keep their "not" |
| Tool names and coined words "corrected" | FIXED for the cases found | 0 corrections offered for the tool-name list and 40 coined words; 36 everyday typos still corrected. On a 192-typo list the corrector gets 163 right, as before |
| Author's headings deleted | FIXED | 4 texts kept whole |
| Symptoms filed as criteria or constraints | FIXED for the cases found | 11 sentence cases, 5 whole prompts |
| Unfenced code altered | FIXED for whole lines that look like code | 11 exact cases, a pasted snippet and a command list through all three modes, 8 ordinary sentences that must not be taken for code |
| Plain layout unstable when polished again | FIXED | 3 prompts in both modes |
| Wrong-word rules on correct text | FIXED for the cases found | 15 texts unchanged, 9 still fixed |
| List item reworded | FIXED | 4 prompts |
| Quoted text and typo-as-subject changed | FIXED | Straight and curly quotes, 3 cases |
| Shorter removed content | FIXED | 10 cases |
| Literal punctuation glued | FIXED | 6 cases |
| Checklist and tip false alarms | FIXED for the cases found | 10 task guesses, 5 tip cases |
| Quadratic time on one long line and on many mid-line fences | FIXED | 2 timing tests |
| "handlr" becomes "handle", not "handler" | OPEN | Both are one slip away; the engine picks the more common word. It is listed under What changed |
| False-fix rate on real prompts | UNKNOWN | Every test sentence was written for the tests. The fixes above cover the cases found, not the class |

| Item | Status | Evidence |
|---|---|---|
| README animations | PASS (rendered) | Two SVG files, rendered in headless Chrome at four points of the loop and with reduced motion. A unit test checks that the text shown is the engine's real output. Not viewed on github.com before pushing |
| Website in TypeScript with animations | PASS (build, type-check, lint) / PARTLY SEEN | Built to 6 pages and opened in headless Chrome by a sub-agent: no console errors, no requests off the local server, light and dark, reduced motion, scripts off, 390px width. Still frames only; nobody watched the motion in real time. Firefox and Safari not tried |
| New panel parts seen by a person | NOT RUN | The new buttons and the saved-prompt search were exercised through the test interface only |

## Website deployment and logo (24 December 2026)

| Item | Status | Evidence |
|---|---|---|
| Website published | PASS | https://prompt-polish-vscode.netlify.app, deployed with the Netlify command-line tool from a local build. A preview deploy was checked first. All six pages, the assets, `sitemap.xml` and `robots.txt` answer 200; plain http redirects to https |
| Security headers on the live site | PASS | The response carries the Content-Security-Policy, X-Content-Type-Options, X-Frame-Options, Referrer-Policy and Permissions-Policy set in `netlify.toml`. The home page opened in headless Chrome from Netlify with no script or policy errors |
| Canonical links, sitemap, robots.txt | PASS | Written for the live address |
| Builds from a fresh clone | PASS | `npm ci` and `npm run site` in a new clone of the pushed code |
| Netlify building from the repository | NOT RUN | The project is not linked to the GitHub repository; the site was uploaded from this PC. `netlify.toml` is ready for linking |
| "Source on GitHub" link | PASS | The repository was made public on 24 December 2026 at the owner's request, after a scan of the whole history for personal details and credentials found none. Checked signed out: the repository page answers 200 |
| On the VS Code Marketplace | PASS | Uploaded by the owner as `FarooqAzam.promptpolish` 0.2.2 on 24 December 2026. Once validated, the page answered 200 and `code --install-extension FarooqAzam.promptpolish` installed it into a clean profile. Not on Open VSX |
| Download of the extension | PASS | GitHub release v0.2.1 with `promptpolish-0.2.1.vsix`, built from a clean copy of the tag. Downloaded back signed out and the checksum matched. Not on the VS Code Marketplace or Open VSX |
| README animations on github.com | PASS (seen) | The public repository page was opened in headless Chrome: the logo, the About section and the first animation render, and the animation is running |
| Logo | PASS (rendered) | `media/logo.svg`, with PNG versions drawn by Chrome. Looked at on light and dark backgrounds at 160, 64, 32 and 16 pixels, in the site header and in the link-preview picture. Not seen in the editor's extension list |
| Lighthouse, Firefox, Safari, a phone | NOT RUN | |

## New look, engine animations and new logo (24 December 2026, later)

| Item | Status | Evidence |
|---|---|---|
| Website restyled after netlify.com, at the owner's request | PASS (built, seen in Chrome) | Seven pages. Fonts are the open-source Figtree, Instrument Sans and Martian Mono, served from the site itself with their licences; the policy header gained only `font-src 'self'`. No logo, picture, icon or wording of Netlify's is used |
| "Watch it work" player | PASS | The README animation, read from `docs/assets/demo.svg` at build and placed in the page with Play, Pause and Replay. The build runs the engine on the prompt in the picture and compares; the caption says it is an animation, not a screen recording |
| Four engine stages animated from real output | PASS | New page `how-it-works.html`. Fed at build time by `protect`, `Speller.explain`, `fixGrammar`, `tagSentences` and `rewritePrompt`; the build fails if the engine stops agreeing with what a picture shows |
| Live site | PASS | Preview checked on Netlify first: 7 pages, 3 fonts, styles and scripts answer 200, no console or policy errors in headless Chrome on two pages. Then published |
| Site build from a fresh clone on Linux | NOT RUN since the redesign | Imports were checked for file-name case by script only |
| Other browsers, a real phone, watching the motion in real time | NOT RUN | Chrome on Windows, still frames |
| Logo, second design | PASS (rendered) | The first logo was rejected by the owner as generic. The new one is flat: a white letter P with a prompt chevron cut out, on a plain orange tile. Six directions were compared at 128, 64, 32 and 16 pixels on light and dark; the sheet is `out/logo-options.png` (not in the repository) |

## Website: themes, live playground, Marketplace links (24 December 2026, last)

| Item | Status | Evidence |
|---|---|---|
| Light by default, with a Light/Dark switch | PASS | On the live site in headless Chrome: arrives light (`rgb(247, 246, 244)`) on a computer set to dark; after choosing Dark the page is `rgb(27, 26, 23)` and the only thing stored is `promptpolish-theme`. Colours are Netlify's neutral scale, read from their stylesheet |
| "Try it here" runs the real engine in the browser | PASS | Locally, 36 of 36 runs (4 samples, 3 modes, 3 layouts) equal `rewritePrompt` in Node. On the Netlify preview and on the live site a typed prompt was improved through the DevTools protocol; the result matched the engine run locally |
| Nothing typed leaves the page | PASS | Using the box made exactly two requests, both GET and both to the site itself (`assets/engine.js`, `assets/words.js`); none carried a body. Nothing was stored but the theme choice, and no cookie was set |
| Weight | Measured | Home page before the box is used: 107 KB compressed. First use adds about 390 KB, mostly the word list |
| Marketplace as the main way to install | PASS | Hero, Get started, FAQ, closing panel and footer; no Marketplace version number is printed |
| A script the site did not write | KNOWN | Netlify's free plan adds `/.netlify/scripts/hud` (its badge) to the live HTML. The page's policy blocks it from drawing or loading anything; it makes one same-site request, sends nothing off-site and stored nothing. Browsers log four policy messages because of it. The Privacy page says so. Whether the badge may be switched off on this plan was not checked |
| Copy button, the "Loading the word list" message, older browsers | NOT RUN | |

## Choosing edits and protecting chat requests (30 December 2026)

Local review started at `2e9d95d` plus the uncommitted playground download work. The public repository had no open issues or pull requests in the GitHub search. The owner asked for clearer wording and a more usable editing flow. These were synthetic tasks, with no customer interviews or product telemetry.

### Findings and acceptance checks

| Task | Reproduced before | Result and evidence |
|---|---|---|
| Keep one word from the Grammar sample | The browser showed differences but offered no individual choices. Editing the draft invalidated the whole result. | Seven word pairs can be reviewed one at a time. Pick **Original** once to retain one word without another rewrite. Closing and reopening keeps the choices. A delayed clipboard completion cannot mark a different result copied. |
| Undo the Steps rewrite | Undoing one raw difference duplicated a verb or left an unmatched XML end tag. The first implementation also allowed swaps of two file names or task numbers to duplicate one of them. | `src/core/diff.ts` groups changes to layout, paths, numbers, moved words and markup. `tests/unit/review.test.ts` exercises every subset of three word edits and linked counterexamples. The VS Code suite checks full undo and restore in plain text, Markdown and XML. |
| Explore examples with a draft in progress | At 320 and 1,280 pixels, choosing a sample replaced a typed draft. Ctrl+Z did not restore it. | **Restore draft** recovers one earlier text, selection, mode and format across samples and sample edits. It replaces the current sample. **Clear** removes both. The snapshot stays in tab memory. |
| Review on a phone or keyboard | With the long sample at 320 pixels the original was over 500 pixels above the review action. Listing every change would have added 21 controls. | One pair sits next to navigation. Marks scroll inside their text panes. Native radios use arrow keys. Keyboard and visual order agree. The action buttons stay outside the selectable output. [Browser test and setup](compatibility.md#playground-review) cover seven widths from 320 to 1,280 pixels. |
| Keep credentials out of tool calls | Ordinary chat approval let a synthetic credential reach every simulated provider. A check only on remote requests still let the built-in editor echo a credential to chat and let a model introduce one in its answer. | `src/chat/tool.ts` checks the input before provider selection and the assembled reply before return. It handles cancellation, size limits and errors without forwarding raw provider exceptions. [Tool tests](../tests/unit/chatTool.test.ts) cover automatic approval, simulated providers, offline use and late cancellation. |

### Evidence and decision

Sources checked on 30 December 2026. [Grammarly reviews](https://www.g2.com/products/grammarly/reviews) include writers checking suggestions that miss their intended meaning. [Microsoft Word](https://support.microsoft.com/en-us/word/training/accept-tracked-changes) and [VS Code](https://code.visualstudio.com/docs/agents/run/review-code-edits) offer selective review. A [VS Code issue](https://github.com/microsoft/vscode/issues/337224) describes accidental bulk changes. A [Cursor forum discussion](https://forum.cursor.com/t/can-we-turn-off-accept-reject-step/120192) shows that required review can be unwelcome. These are adjacent products. They support keeping review optional, with direct Copy still available. A [writing study](https://arxiv.org/abs/2601.10236) motivates testing whether writers feel in control. It did not test this product.

The following points are engineering estimates using the protocol's weights. The commercial column represents potential usefulness for adoption, with no measured demand or revenue. Data loss and disclosure risks required fixes regardless of score.

| Approach | Use /25 | Feasible /15 | Safety /15 | Originality /15 | UX /10 | Adoption /10 | Upkeep /10 | Total |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Optional word choices, linked undo and draft recovery | 24 | 14 | 14 | 10 | 9 | 8 | 9 | 88 |
| Editable second text box with reset | 20 | 14 | 10 | 5 | 8 | 7 | 8 | 72 |
| Individual undo for every raw difference | 17 | 14 | 3 | 6 | 5 | 6 | 8 | 59 |
| Keep the existing comparison | 10 | 15 | 6 | 0 | 5 | 4 | 10 | 50 |

The chosen design reuses one comparison in both clients. Only short word substitutions with stable boundaries can be selected independently. A free-form editor would also need checks for altered protected text. Long comparisons keep the existing memory limit and leave Copy and Save available. The browser script grew from 9,917 to 13,529 bytes minified, before compression. The lazy engine stayed at 121,868 bytes.

### Trust, accessibility and release scope

- The [VS Code tool API](https://code.visualstudio.com/api/extension-guides/ai/tools) allows remembered approvals. Input and output checks therefore run on invocation, including local mode. [OWASP's disclosure guidance](https://genai.owasp.org/llmrisk/llm022025-sensitive-information-disclosure/) informed the handling of inputs, generated text and error details. The host may already have received the submitted text. Use the offline sidebar for private drafts.
- User text stays in text nodes or input values. No new identity, network permission, telemetry, dependency, storage schema or deployment change is required. Recovery uses the original in memory. The [security notes](../SECURITY.md) cover pattern limitations and the existing packaging advisories.
- [W3C radio group behavior](https://www.w3.org/WAI/ARIA/apg/patterns/radio/), [focus order](https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html) and [target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) informed the choices. Headless browsers exercise focus and sizing. Native screen readers, physical phones and live chat providers remain unverified.
- Independent review found the sample loss and the unsafe grouping. The original swap examples now have regression tests. Preserve both sides of a comparison as an invariant and test each new grouping rule against actual structured output. Check both directions any time a new tool returns user text to another application.

### Proposed adoption check

1. Start with the existing playground and README. In a short usability session after release, ask five consenting developers to keep a specific word, save the result and recover their original draft. Record completion and confusion only. If fewer than four finish unaided, revisit the labels before adding shortcuts. No such study has run.
2. After approval, pair the [Marketplace listing](https://code.visualstudio.com/api/references/extension-manifest) with [GitHub release notes](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases). Suggested copy follows.

> Fix the typo and keep the wording you meant. Review simple word changes in the browser, then bring your chosen version into VS Code. Try a sample without losing your draft.

### Verification on 30 December 2026

- `npm run check` passed type checking, lint, 1,555 unit tests across 20 files and compilation. The starting suite had 1,523 unit tests.
- `npm run test:integration` passed all 46 tests in VS Code 1.151.1 with no skips, up from 45 tests. The new case verifies grouped undo and restore for plain text, Markdown and XML. A [sidebar policy warning](compatibility.md#sidebar-policy-check) remains open despite a separate browser check confirming enforcement.
- The site passed its type check and production build. The [playground test](compatibility.md#playground-review) passed in Chrome 159 and Firefox 159. Additional checks in Chrome covered seven pages, all six examples, a blocked download, a denied clipboard request and reduced motion. The clipboard test uses a substitute for the system clipboard.
- The [MCP client check](compatibility.md#mcp-server) passed against the production build. The preview VSIX installed in a temporary profile, and its installed extension code matched the production bundle. It retains version 0.3.0. The checksum of the released VSIX stayed unchanged.
- `npm audit --omit=dev` reported no known vulnerabilities. The full audit still flags two moderate findings in the packaging tools. The source scan matched only two synthetic test expressions.

**Ready for local testing.** The next compatibility checks are a native screen reader and a physical phone. Recheck the sidebar warning with a fresh editor profile. The existing VSIX and hosted site remain available for comparison. No external listing, release or deployment was made in this review.

