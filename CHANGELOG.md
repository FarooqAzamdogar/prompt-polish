# Changelog

## 0.1.0 (unreleased)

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
