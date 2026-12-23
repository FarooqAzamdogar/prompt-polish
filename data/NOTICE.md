# Word list

`words-en.txt` holds English words ordered from most to least common. It is the
word column of `frequency_dictionary_en_82_765.txt` from the SymSpell project
(https://github.com/wolfgarbe/SymSpell), which that project describes as the
intersection of Google Books Ngram data and the SCOWL word lists.

SymSpell is distributed under the MIT License:

Copyright (c) 2018 Wolf Garbe

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

# Rule sources

The wrong-word patterns (`src/offline/grammar.ts`), the a/an exceptions and the
wordy-phrase table (`src/offline/concise.ts`) were written for this project. No
file from another project is bundled or was copied. They follow ideas, and reuse
some test sentences as counter-examples, from these open-source projects:

- Harper (https://github.com/Automattic/harper), Apache License 2.0: the
  pattern-per-confusable approach and several of its documented exceptions.
- LanguageTool (https://github.com/languagetool-org/languagetool), LGPL 2.1:
  ideas only. No rule or data file was copied.
- retext-indefinite-article and retext-simplify (https://github.com/retextjs),
  MIT License: which words take "a" despite a vowel letter, and which wordy
  phrases have a safe shorter form.
- The Microsoft style for Vale (https://github.com/errata-ai/Microsoft), MIT
  License: wordy phrases and their shorter form.

## Tool names and developer words

The list of tool names and developer words in `src/offline/techWords.ts` was
written for this project. It is not taken from another project's word list.

## Templates and standing instructions

The task templates and the standing instructions follow the advice in the
agent vendors' own guides (Claude Code best practices, the Codex prompting
guide, Cursor's agent guide, GitHub Copilot's prompt engineering page). The
wording is this project's own; no text was copied.
