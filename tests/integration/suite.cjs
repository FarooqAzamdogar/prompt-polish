// Runs inside the VS Code extension host. No test framework: each test is an
// async function, run in order, and the first failure fails the run.
const assert = require('node:assert/strict');
const vscode = require('vscode');

const EXTENSION_ID = 'FarooqAzam.promptpolish';

/** A provider that replies like a model that fixed the spelling and kept every token. */
function fakeProvider(transform) {
  const calls = [];
  return {
    id: 'anthropic',
    label: 'Fake · test-model',
    calls,
    async rewrite(request) {
      calls.push(request);
      const { roughPrompt } = JSON.parse(request.user);
      const reply = JSON.stringify(transform(roughPrompt));
      request.onDelta(reply.slice(0, 10));
      request.onDelta(reply.slice(10));
      return { text: reply, status: 'complete' };
    },
  };
}

const fixSpelling = (text) => ({
  improvedPrompt: text.replace('teh', 'the').replace('buton', 'button'),
  changes: ['Fixed spelling'],
});

async function openDocument(content) {
  const document = await vscode.workspace.openTextDocument({ content, language: 'plaintext' });
  const editor = await vscode.window.showTextDocument(document);
  return { document, editor };
}

/** Polls until a condition holds; settings changes reach the extension asynchronously. */
async function waitFor(condition, what) {
  for (let i = 0; i < 100; i++) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('timed out waiting until ' + what);
}

async function run() {
  const extension = vscode.extensions.getExtension(EXTENSION_ID);
  assert.ok(extension, 'extension is installed in the test host');
  const api = await extension.activate();
  assert.ok(api, 'test API is exposed in test mode');
  const results = [];

  const tests = {
    async 'activates and registers its commands'() {
      assert.equal(extension.isActive, true);
      const commands = await vscode.commands.getCommands(true);
      for (const id of ['promptPolish.improve', 'promptPolish.setApiKey', 'promptPolish.clearApiKey', 'promptPolish.panel.focus']) {
        assert.ok(commands.includes(id), `command ${id} is registered`);
      }
    },

    async 'registers the polish_prompt tool when the host supports tools'() {
      if (!vscode.lm || !Array.isArray(vscode.lm.tools)) return 'skipped: no language model tools API in this host';
      assert.ok(vscode.lm.tools.some((tool) => tool.name === 'polish_prompt'), 'polish_prompt is listed');
      return undefined;
    },

    async 'improves the selected text and shows a verified result'() {
      const provider = fakeProvider(fixSpelling);
      api.setProvider(provider);
      const { editor } = await openDocument('keep this line\nfix teh login buton in src/app.ts\nand this one');
      editor.selection = new vscode.Selection(1, 0, 1, 34);

      await vscode.commands.executeCommand('promptPolish.improve');

      const state = api.panelState();
      assert.equal(state.original, 'fix teh login buton in src/app.ts');
      assert.equal(state.improved, 'fix the login button in src/app.ts');
      assert.equal(state.verified, true);
      assert.equal(state.phase, 'idle');
      assert.equal(state.error, null);
      assert.equal(state.canReplace, true);
      assert.deepEqual(state.changes, ['Fixed spelling']);
      assert.equal(state.providerLabel, 'Fake · test-model');
      assert.ok(state.diff && state.diff.some((segment) => segment.kind === 'add' && segment.text === 'button'));

      // Only the selection was sent, with the path replaced by a token.
      assert.equal(provider.calls.length, 1);
      const sent = JSON.parse(provider.calls[0].user);
      assert.ok(!provider.calls[0].user.includes('keep this line'), 'unselected text is not sent');
      assert.ok(!sent.roughPrompt.includes('src/app.ts'), 'the path travels as a token');
      assert.deepEqual(Object.values(sent.protectedLiterals), ['src/app.ts']);
    },

    async 'replaces the selection in one undoable edit'() {
      const { document, editor } = await openDocument('before\nfix teh buton\nafter');
      editor.selection = new vscode.Selection(1, 0, 1, 13);
      api.setProvider(fakeProvider(fixSpelling));
      await vscode.commands.executeCommand('promptPolish.improve');

      await api.replaceSelection(api.panelState().improved);
      assert.equal(document.getText(), 'before\nfix the button\nafter');

      // Improve reveals the panel. Direct Undo to the editor and wait for
      // the change event to reach the extension host before reading its text.
      await vscode.window.showTextDocument(document, { preserveFocus: false });
      await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');
      await waitFor(() => vscode.window.activeTextEditor?.document === document, 'the original editor is active');
      const replacedVersion = document.version;
      await vscode.commands.executeCommand('undo');
      await waitFor(() => document.version !== replacedVersion, 'one Undo reaches the document');
      assert.equal(document.getText(), 'before\nfix teh buton\nafter');
    },

    async 'refuses to replace when the selected text has changed'() {
      const { document, editor } = await openDocument('fix teh buton\nother');
      editor.selection = new vscode.Selection(0, 0, 0, 13);
      api.setProvider(fakeProvider(fixSpelling));
      await vscode.commands.executeCommand('promptPolish.improve');

      await editor.edit((builder) => builder.insert(new vscode.Position(0, 0), 'EDITED '));
      await api.replaceSelection(api.panelState().improved);

      assert.equal(document.getText(), 'EDITED fix teh buton\nother', 'the document is left as the user edited it');
      assert.equal(api.panelState().canReplace, false);
    },

    async 'never writes into a different editor'() {
      const first = await openDocument('fix teh buton');
      first.editor.selection = new vscode.Selection(0, 0, 0, 13);
      api.setProvider(fakeProvider(fixSpelling));
      await vscode.commands.executeCommand('promptPolish.improve');

      const second = await openDocument('unrelated file content');
      second.editor.selection = new vscode.Selection(0, 0, 0, 9);
      await api.replaceSelection(api.panelState().improved);

      assert.equal(second.document.getText(), 'unrelated file content');
      assert.equal(first.document.getText(), 'fix the button');
    },

    async 'opens the panel without reading the file when nothing is selected'() {
      const provider = fakeProvider(fixSpelling);
      api.setProvider(provider);
      const { editor } = await openDocument('private file content');
      editor.selection = new vscode.Selection(0, 0, 0, 0);
      const before = api.panelState().original;

      await vscode.commands.executeCommand('promptPolish.improve');

      assert.equal(provider.calls.length, 0, 'nothing is sent');
      assert.equal(api.panelState().original, before, 'the panel input is unchanged');
    },

    async 'keeps the text and the last accepted result when a request fails'() {
      api.setProvider(fakeProvider(fixSpelling));
      await api.improve('fix teh buton', 'fix');
      assert.equal(api.panelState().improved, 'fix the button');

      const failure = Object.assign(new Error('Rate limit reached. Your text is unchanged.'), {
        name: 'PolishError',
        kind: 'rate_limit',
        actions: ['retry'],
      });
      api.setProvider({ id: 'anthropic', label: 'Fake', rewrite: async () => { throw failure; } });
      await api.improve('fix teh buton again', 'fix');

      const state = api.panelState();
      assert.ok(state.error, 'an error is shown');
      assert.match(state.error.message, /Rate limit|went wrong/);
      assert.equal(state.improved, 'fix the button', 'the previous accepted result is kept');
      assert.equal(state.verified, true);
      assert.equal(state.phase, 'idle');
    },

    async 'rejects a reply that drops protected text'() {
      api.setProvider(fakeProvider(() => ({ improvedPrompt: 'Fix the bug.', changes: [] })));
      await api.improve('fix teh bug in src/app.ts', 'fix');
      const state = api.panelState();
      assert.ok(state.error && /protected text/.test(state.error.message));
      assert.notEqual(state.improved, 'Fix the bug.');
    },

    async 'reports empty input without calling the provider'() {
      const provider = fakeProvider(fixSpelling);
      api.setProvider(provider);
      await api.improve('   ', 'improve');
      assert.equal(provider.calls.length, 0);
      assert.ok(api.panelState().error && /no prompt to improve/.test(api.panelState().error.message));
    },

    async 'shows token usage and an estimated cost'() {
      api.setProvider({
        id: 'anthropic',
        label: 'Fake · claude-opus-5-5',
        model: 'claude-opus-5-5',
        rewrite: async (request) => {
          const { roughPrompt } = JSON.parse(request.user);
          return { text: JSON.stringify(fixSpelling(roughPrompt)), status: 'complete', usage: { inputTokens: 1204, outputTokens: 310 } };
        },
      });
      await api.improve('fix teh buton now', 'fix');
      assert.equal(api.panelState().usage, '1,204 tokens in, 310 out · about $0.011');

      // A provider that reports nothing shows nothing, not a guess.
      api.setProvider(fakeProvider(fixSpelling));
      await api.improve('fix teh buton later', 'fix');
      assert.equal(api.panelState().usage, '');
    },

    async 'undoes one change and can restore the full rewrite'() {
      api.setProvider(fakeProvider(fixSpelling));
      await api.improve('fix teh login buton pls', 'fix');
      assert.equal(api.panelState().improved, 'fix the login button pls');

      api.revertChange(0);
      let state = api.panelState();
      assert.equal(state.improved, 'fix teh login button pls', 'only the first change went back');
      assert.equal(state.edited, true);
      assert.equal(state.verified, true);

      api.revertChange(0);
      state = api.panelState();
      assert.equal(state.improved, 'fix teh login buton pls', 'undoing every change gives the original');
      assert.ok(state.diff.every((segment) => segment.kind === 'same'));

      api.revertChange(0);
      assert.equal(api.panelState().improved, 'fix teh login buton pls', 'nothing left to undo');

      api.restoreRewrite();
      state = api.panelState();
      assert.equal(state.improved, 'fix the login button pls');
      assert.equal(state.edited, false);
    },

    async 'keeps numbered steps and XML together during undo and restore'() {
      api.setProvider(undefined);
      const original = 'review src/app.ts for errors, then add tests and then run the build';
      try {
        for (const format of ['plain', 'markdown', 'xml']) {
          await api.setFormat(format);
          await api.improve(original, 'improve');
          const { improved, diffGrouped } = api.panelState();
          assert.equal(diffGrouped, true, format);
          if (format === 'xml') assert.match(improved, /<steps>[\s\S]*<\/steps>/);
          api.revertChange(1);
          assert.equal(api.panelState().improved, improved, 'an out-of-range action does nothing');
          api.revertChange(0);
          assert.equal(api.panelState().improved, original);
          api.restoreRewrite();
          assert.equal(api.panelState().improved, improved);
        }
      } finally {
        await api.setFormat('plain');
      }
    },

    async 'keeps a session history and reopens an entry without calling the provider'() {
      const provider = fakeProvider(fixSpelling);
      api.setProvider(provider);
      await api.improve('first: fix teh header', 'fix');
      await api.improve('second: fix teh footer', 'improve');

      let state = api.panelState();
      assert.equal(state.history[0].label, 'second: fix teh footer');
      assert.equal(state.history[0].mode, 'improve');
      const first = state.history.find((item) => item.label === 'first: fix teh header');
      assert.ok(first, 'the earlier rewrite is listed');
      assert.ok(state.history.length <= 10);

      const callsBefore = provider.calls.length;
      api.openHistory(first.id);
      state = api.panelState();
      assert.equal(state.original, 'first: fix teh header');
      assert.equal(state.improved, 'first: fix the header');
      assert.equal(state.mode, 'fix');
      assert.equal(state.verified, true);
      assert.equal(state.canReplace, false, 'a reopened entry never offers to replace an editor selection');
      assert.equal(provider.calls.length, callsBefore, 'reopening sends nothing');
    },

    async 'turning history off clears it'() {
      const settings = vscode.workspace.getConfiguration('promptPolish');
      await settings.update('history.enabled', false, vscode.ConfigurationTarget.Global);
      await waitFor(() => api.panelState().history.length === 0, 'history is cleared');
      api.setProvider(fakeProvider(fixSpelling));
      await api.improve('fix teh sidebar', 'fix');
      assert.equal(api.panelState().history.length, 0, 'nothing is recorded while history is off');
      await settings.update('history.enabled', undefined, vscode.ConfigurationTarget.Global);
    },

    async 'locks the terms listed in settings'() {
      const settings = vscode.workspace.getConfiguration('promptPolish');
      await settings.update('protectedTerms', ['Zephyr Cloud'], vscode.ConfigurationTarget.Global);
      try {
        const provider = fakeProvider(fixSpelling);
        api.setProvider(provider);
        await api.improve('fix teh Zephyr Cloud login', 'fix');
        const sent = JSON.parse(provider.calls[0].user);
        assert.deepEqual(Object.values(sent.protectedLiterals), ['Zephyr Cloud']);
        assert.ok(!sent.roughPrompt.includes('Zephyr'), 'the term travels as a token');
        assert.equal(api.panelState().improved, 'fix the Zephyr Cloud login');

        // A model that rewrites the term is rejected.
        api.setProvider(fakeProvider(() => ({ improvedPrompt: 'Fix the Zephyr login.', changes: [] })));
        await api.improve('fix teh Zephyr Cloud signup', 'fix');
        assert.ok(api.panelState().error && /protected text/.test(api.panelState().error.message));
      } finally {
        await settings.update('protectedTerms', undefined, vscode.ConfigurationTarget.Global);
      }
    },

    async 'locks dotfiles, flag values, units and stack traces'() {
      const provider = fakeProvider(fixSpelling);
      api.setProvider(provider);
      const text = 'teh build with --mode=staging cant read .env.staging in 30s\nRangeError: too big\n    at grow (lib/buf.js:9:3)';
      await api.improve(text, 'fix');
      const sent = JSON.parse(provider.calls[0].user);
      assert.deepEqual(Object.values(sent.protectedLiterals), ['--mode=staging', '.env.staging', '30s', 'RangeError: too big', 'at grow (lib/buf.js:9:3)']);
      assert.equal(api.panelState().improved, text.replace('teh', 'the'));
    },

    async 'warns when a rewrite leaves words out or adds a new instruction'() {
      api.setProvider(fakeProvider(() => ({
        improvedPrompt: 'The app crashes on startup. Investigate the regression thoroughly, then publish a detailed postmortem.',
        changes: [],
      })));
      await api.improve('the app crashs on startup after i updated the packages yesterday', 'improve');
      const { warnings } = api.panelState();
      assert.ok(warnings.some((warning) => warning.startsWith('Words from your prompt with no match in the rewrite')), warnings.join(' | '));
      assert.ok(warnings.some((warning) => warning.startsWith('The rewrite may say something you did not')), warnings.join(' | '));
    },

    async 'the panel corrects agreement, preserves a quoted message and numbers explicit steps'() {
      api.setProvider(undefined);
      await api.improve('the tests is failing. the label says “a orange  and the the bug!!!”', 'fix');
      const fixed = api.panelState();
      assert.equal(fixed.verified, true);
      assert.equal(fixed.improved, 'The tests are failing. The label says “a orange  and the the bug!!!”');
      await api.improve('review the patch then add tests then run the build', 'improve');
      const ordered = api.panelState();
      assert.equal(ordered.verified, true);
      assert.equal(ordered.improved, 'Steps:\n1. Review the patch.\n2. Add tests.\n3. Run the build.');
      assert.deepEqual(ordered.warnings, []);
    },

    async 'the built-in engine works with no key, no provider and no network'() {
      api.setProvider(undefined);
      const settings = vscode.workspace.getConfiguration('promptPolish');
      assert.equal(settings.get('provider'), 'offline', 'the built-in engine is the default');
      await api.refreshSetup();
      assert.equal(api.panelState().setupProvider, null, 'nothing to set up');

      await api.improve('fix teh login buton in `auth.ts`, dont touch the css', 'fix');
      let state = api.panelState();
      assert.equal(state.error, null);
      assert.equal(state.verified, true);
      assert.equal(state.improved, "Fix the login button in `auth.ts`, don't touch the css.");
      assert.match(state.providerLabel, /no AI, nothing sent/);
      assert.equal(state.usage, 'free');
      assert.equal(state.changes[0], 'Corrected 1 spelling: buton → button');
      assert.deepEqual(state.refinements, [], 'Fix only offers no adjustments');

      await api.improve('the dashboard is realy slow. i want pagination. add a spinner. dont change the backend', 'improve');
      state = api.panelState();
      assert.equal(
        state.improved,
        "I want pagination.\n\nContext:\nThe dashboard is really slow.\n\nRequirements:\n- Add a spinner.\n\nConstraints:\n- Don't change the backend.",
      );
      assert.deepEqual(state.refinements, ['shorter', 'detail'], 'the engine cannot reword, so it offers no "plainer"');

      await api.refine('detail');
      state = api.panelState();
      assert.match(state.improved, /^Goal:\nI want pagination\./);
      assert.match(state.improved, /Steps:\n1\. Add a spinner\./);
    },

    async 'the built-in engine is not asked about secrets, because it sends nothing'() {
      api.setProvider(undefined);
      await api.improve('the deploy fails with DB_PASSWORD=hunter2-prod-99, fix the script', 'fix');
      const state = api.panelState();
      assert.equal(state.secretWarning, null);
      assert.equal(state.verified, true);
      assert.ok(state.improved.includes('DB_PASSWORD=hunter2-prod-99'), 'the text is kept as typed');
    },

    async 'holds a prompt that looks like it has a secret until the user decides'() {
      const provider = fakeProvider(fixSpelling);
      api.setProvider(provider);
      const secret = 'ghp_' + 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
      const text = `fix teh deploy, the token is ${secret}`;

      await api.improve(text, 'fix');
      let state = api.panelState();
      assert.deepEqual(state.secretWarning, ['GitHub token (starts with ghp_…)']);
      assert.equal(provider.calls.length, 0, 'nothing was sent');
      assert.equal(state.phase, 'idle');
      assert.ok(!JSON.stringify(state.secretWarning).includes(secret), 'the warning does not show the secret');

      await api.secretDecision('cancel');
      state = api.panelState();
      assert.equal(state.secretWarning, null);
      assert.equal(provider.calls.length, 0, 'cancel sends nothing');

      // Remove and send: the provider sees the marker, never the secret.
      await api.improve(text, 'fix');
      await api.secretDecision('redact');
      state = api.panelState();
      assert.equal(provider.calls.length, 1);
      assert.ok(!provider.calls[0].user.includes(secret), 'the secret did not leave');
      assert.ok(provider.calls[0].user.includes('[REDACTED]'));
      assert.equal(state.original, 'fix teh deploy, the token is [REDACTED]');
      assert.equal(state.verified, true);

      // Send anyway: sent as typed, and the same text is not questioned again.
      await api.improve(text, 'fix');
      assert.ok(api.panelState().secretWarning, 'asked again for the unredacted text');
      await api.secretDecision('send');
      assert.equal(provider.calls.length, 2);
      assert.ok(provider.calls[1].user.includes(secret));
      await api.improve(text, 'fix');
      assert.equal(api.panelState().secretWarning, null, 'an approved text is not held twice');
      assert.equal(provider.calls.length, 3);
    },

    async 'the secret check can be switched off'() {
      const settings = vscode.workspace.getConfiguration('promptPolish');
      await settings.update('secretCheck.enabled', false, vscode.ConfigurationTarget.Global);
      try {
        await waitFor(() => vscode.workspace.getConfiguration('promptPolish').get('secretCheck.enabled') === false, 'the setting applies');
        const provider = fakeProvider(fixSpelling);
        api.setProvider(provider);
        await api.improve('fix teh job, password=Zx9kLm2pQ7', 'fix');
        assert.equal(api.panelState().secretWarning, null);
        assert.equal(provider.calls.length, 1);
      } finally {
        await settings.update('secretCheck.enabled', undefined, vscode.ConfigurationTarget.Global);
      }
    },

    async 'lists open questions and rewrites with the answers'() {
      const provider = fakeProvider((text) => ({
        improvedPrompt: text.includes('More details')
          ? 'Reset the form when the modal close button is clicked.'
          : 'Reset the form when the close button is clicked.\n\nOpen questions:\n- Which close button: the modal or the sidebar?\n- Should Escape reset it too?',
        changes: ['Clarified the request'],
      }));
      api.setProvider(provider);
      const { editor } = await openDocument('reset the form when i click the close button');
      editor.selection = new vscode.Selection(0, 0, 0, 44);
      await vscode.commands.executeCommand('promptPolish.improve');

      let state = api.panelState();
      assert.deepEqual(state.questions, ['Which close button: the modal or the sidebar?', 'Should Escape reset it too?']);

      await api.answerQuestions(['', '']);
      assert.equal(provider.calls.length, 1, 'no answers, nothing sent');

      await api.answerQuestions(['the modal one', '']);
      state = api.panelState();
      assert.equal(provider.calls.length, 2);
      assert.equal(
        state.original,
        'reset the form when i click the close button\n\nMore details:\n- Which close button: the modal or the sidebar? the modal one',
      );
      assert.equal(state.improved, 'Reset the form when the modal close button is clicked.');
      assert.deepEqual(state.questions, [], 'the answered rewrite has no questions left');
      assert.equal(state.canReplace, true, 'the editor selection can still be replaced');
    },

    async 'rewrites again with an adjustment, from the original prompt'() {
      const provider = fakeProvider((text) => ({ improvedPrompt: text.replace('teh', 'the'), changes: ['Fixed spelling'] }));
      api.setProvider(provider);
      await api.improve('fix teh slow dashboard please', 'improve');
      let state = api.panelState();
      assert.deepEqual(state.refinements, ['shorter', 'detail', 'plainer']);
      assert.ok(!provider.calls[0].system.includes('Adjustment requested by the author'));

      await api.refine('shorter');
      state = api.panelState();
      assert.equal(provider.calls.length, 2);
      assert.ok(provider.calls[1].system.includes('Adjustment requested by the author'));
      assert.ok(provider.calls[1].system.includes('as short as it can be'));
      assert.equal(JSON.parse(provider.calls[1].user).roughPrompt, 'fix teh slow dashboard please', 'it starts from the original again');
      assert.equal(state.verified, true);

      await api.improve('fix teh slow dashboard please', 'fix');
      assert.deepEqual(api.panelState().refinements, [], 'Fix only offers no adjustments');
      await api.refine('shorter');
      assert.equal(provider.calls.length, 3, 'an adjustment that is not on offer sends nothing');
    },

    async 'shows tips for the prompt as it is typed'() {
      api.edited('original', 'the login is broken please fix');
      assert.ok(api.panelState().hints.some((tip) => /not what happens/.test(tip)), api.panelState().hints.join(' | '));

      api.edited('original', 'Rename the `fetchUser` helper in src/api/users.ts to `loadUser`.');
      assert.deepEqual(api.panelState().hints, []);

      const settings = vscode.workspace.getConfiguration('promptPolish');
      api.edited('original', 'add tests');
      assert.ok(api.panelState().hints.length > 0);
      await settings.update('promptCheck.enabled', false, vscode.ConfigurationTarget.Global);
      try {
        await waitFor(() => api.panelState().hints.length === 0, 'tips disappear when the check is off');
      } finally {
        await settings.update('promptCheck.enabled', undefined, vscode.ConfigurationTarget.Global);
      }
    },

    async 'sends the open file name and language only when switched on'() {
      const fs = require('node:fs');
      const os = require('node:os');
      const path = require('node:path');
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-context-'));
      const file = path.join(dir, 'auth.ts');
      fs.writeFileSync(file, 'export const SECRET_FILE_BODY = 1;\n');
      const provider = fakeProvider(fixSpelling);
      api.setProvider(provider);
      try {
        await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(file)));

        assert.equal(api.panelState().contextEnabled, false, 'off by default');
        await api.improve('fix teh bug in this file', 'fix');
        assert.equal(JSON.parse(provider.calls[0].user).context, undefined, 'nothing about the file is sent by default');
        assert.ok(!provider.calls[0].system.includes('## Editor context'));

        await api.setContext(true);
        let state = api.panelState();
        assert.equal(state.contextEnabled, true);
        assert.equal(state.contextLabel, 'auth.ts (typescript)');

        await api.improve('fix teh bug in this file', 'fix');
        const sent = JSON.parse(provider.calls[1].user);
        assert.deepEqual(sent.context, { activeFile: 'auth.ts', language: 'typescript' });
        assert.ok(provider.calls[1].system.includes('## Editor context'));
        const everything = provider.calls[1].user + provider.calls[1].system;
        assert.ok(!everything.includes('SECRET_FILE_BODY'), 'the file contents are not sent');
        assert.ok(!everything.includes(path.basename(dir)), 'the folder is not sent');

        await api.setContext(false);
        state = api.panelState();
        assert.equal(state.contextEnabled, false);
        assert.equal(state.contextLabel, '');
        await api.improve('fix teh bug in this file', 'fix');
        assert.equal(JSON.parse(provider.calls[2].user).context, undefined);
      } finally {
        await vscode.workspace.getConfiguration('promptPolish').update('context.activeFile', undefined, vscode.ConfigurationTarget.Global);
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        // Windows can keep the folder locked for a moment after the editor closes the file.
        try {
          fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
        } catch {
          // A leftover empty temp folder is harmless; the operating system clears it.
        }
      }
    },

    async 'adds your own instructions to every LLM rewrite'() {
      const settings = vscode.workspace.getConfiguration('promptPolish');
      const provider = fakeProvider(fixSpelling);
      api.setProvider(provider);
      await api.improve('fix teh buton', 'fix');
      assert.ok(!provider.calls[0].system.includes('standing preferences'));

      await settings.update('customInstructions', 'Write for Claude Code. Keep it brief.', vscode.ConfigurationTarget.Global);
      try {
        await waitFor(() => vscode.workspace.getConfiguration('promptPolish').get('customInstructions') !== '', 'the setting applies');
        await api.improve('fix teh buton', 'fix');
        assert.ok(provider.calls[1].system.includes('<preferences>\nWrite for Claude Code. Keep it brief.\n</preferences>'));
      } finally {
        await settings.update('customInstructions', undefined, vscode.ConfigurationTarget.Global);
      }
    },

    async 'uses the model named for the mode'() {
      api.setProvider(undefined);
      const settings = vscode.workspace.getConfiguration('promptPolish');
      await settings.update('provider', 'openai', vscode.ConfigurationTarget.Global);
      await settings.update('openai.baseUrl', 'http://127.0.0.1:9/v1', vscode.ConfigurationTarget.Global);
      await settings.update('openai.model', 'big-model', vscode.ConfigurationTarget.Global);
      await settings.update('openai.modelByMode', { fix: 'small-model' }, vscode.ConfigurationTarget.Global);
      try {
        await waitFor(() => vscode.workspace.getConfiguration('promptPolish').get('openai.modelByMode').fix === 'small-model', 'the setting applies');
        assert.equal((await api.resolveProvider('fix')).model, 'small-model');
        assert.equal((await api.resolveProvider('improve')).model, 'big-model');
        assert.equal((await api.resolveProvider('detailed')).model, 'big-model');
      } finally {
        for (const key of ['openai.modelByMode', 'openai.model', 'openai.baseUrl', 'provider']) {
          await settings.update(key, undefined, vscode.ConfigurationTarget.Global);
        }
      }
    },

    async 'a local model server needs no API key'() {
      api.setProvider(undefined);
      const settings = vscode.workspace.getConfiguration('promptPolish');
      await settings.update('provider', 'openai', vscode.ConfigurationTarget.Global);
      await settings.update('openai.model', 'test-local-model', vscode.ConfigurationTarget.Global);
      try {
        await api.refreshSetup();
        assert.equal(api.panelState().setupProvider, 'openai', 'OpenAI without a key needs setup');

        // Nothing listens on this port, so the request fails on this machine without leaving it.
        await settings.update('openai.baseUrl', 'http://127.0.0.1:9/v1', vscode.ConfigurationTarget.Global);
        await api.refreshSetup();
        assert.equal(api.panelState().setupProvider, null, 'a local address needs no key');

        await api.improve('fix teh buton', 'fix');
        const state = api.panelState();
        assert.ok(state.error, 'the unreachable server is reported');
        assert.match(state.error.message, /local model server at 127\.0\.0\.1:9/);
        assert.ok(!/API key/.test(state.error.message), 'no key is asked for');
        assert.equal(state.phase, 'idle');
      } finally {
        await settings.update('openai.baseUrl', undefined, vscode.ConfigurationTarget.Global);
        await settings.update('openai.model', undefined, vscode.ConfigurationTarget.Global);
        await settings.update('provider', undefined, vscode.ConfigurationTarget.Global);
      }
    },

    async 'shows a checklist for the prompt and adds blanks for what is missing'() {
      api.setProvider(undefined);
      const settings = vscode.workspace.getConfiguration('promptPolish');
      const thin = 'the login page crashes when i click submit';
      api.edited('original', thin);
      let state = api.panelState();
      assert.ok(state.brief, 'a checklist is shown');
      assert.equal(state.brief.taskLabel, 'Bug fix');
      assert.equal(state.brief.score, 50);
      assert.equal(state.brief.canAddBlanks, true);
      assert.deepEqual(state.brief.items.map((item) => item.present), [false, true, false, true]);

      api.addBlanks();
      state = api.panelState();
      assert.equal(state.original, thin + '\n\nFile or function: \nExpected result: ');
      assert.equal(state.brief.score, 50, 'an unfilled blank is not an answer');

      // Pressing it again does not pile up more blanks.
      api.addBlanks();
      assert.equal(api.panelState().original, thin + '\n\nFile or function: \nExpected result: ');

      // The built-in engine leaves the unfilled blanks out and says so.
      await api.improve(api.panelState().original, 'fix');
      state = api.panelState();
      assert.equal(state.improved, 'The login page crashes when I click submit.');
      assert.ok(state.changes.includes('Left out the checklist lines you did not fill in'));
      assert.deepEqual(state.warnings, []);

      try {
        await settings.update('promptCheck.enabled', false, vscode.ConfigurationTarget.Global);
        await waitFor(() => api.panelState().brief === null, 'the checklist is hidden when the check is off');
        assert.deepEqual(api.panelState().hints, []);
      } finally {
        await settings.update('promptCheck.enabled', undefined, vscode.ConfigurationTarget.Global);
      }
      await waitFor(() => api.panelState().brief !== null, 'the checklist is back');
    },

    async 'fixes a wrong word that is spelled correctly, with the built-in engine'() {
      api.setProvider(undefined);
      await api.improve('their is a error in src/parser.ts and its not more then 5 lines, it should of worked', 'fix');
      const state = api.panelState();
      assert.equal(state.error, null);
      assert.equal(state.improved, "There is an error in src/parser.ts and it's not more than 5 lines, it should have worked.");
      assert.ok(state.changes.some((change) => change.startsWith('Fixed 5 wrong words')), state.changes.join(' | '));
      assert.deepEqual(state.warnings, []);
      assert.equal(state.usage, 'free');
    },

    async 'writes the sections as Markdown headings or XML tags when asked'() {
      api.setProvider(undefined);
      const settings = vscode.workspace.getConfiguration('promptPolish');
      const text = 'the login page is broken since yesterday. fix the submit button in src/Login.tsx. dont touch the css. it should redirect to /home after login';
      try {
        await api.setFormat('xml');
        // A configuration object is a snapshot, so read the setting afresh.
        assert.equal(vscode.workspace.getConfiguration('promptPolish').get('outputFormat'), 'xml');
        assert.equal(api.panelState().format, 'xml');
        await api.improve(text, 'improve');
        let state = api.panelState();
        assert.equal(state.error, null);
        assert.ok(state.improved.startsWith('<goal>\nFix the submit button in src/Login.tsx.\n</goal>'), state.improved);
        assert.ok(state.improved.includes("<constraints>\n- Don't touch the css.\n</constraints>"));
        assert.deepEqual(state.warnings, [], 'the tags are not reported as added text');

        await api.setFormat('markdown');
        await api.improve(text, 'improve');
        state = api.panelState();
        assert.ok(state.improved.startsWith('## Goal\nFix the submit button in src/Login.tsx.'), state.improved);

        // Fix only never adds labels.
        await api.improve(text, 'fix');
        assert.ok(!/^##|^</m.test(api.panelState().improved));

        // A model is told the format too.
        const provider = fakeProvider((prompt) => ({ improvedPrompt: prompt, changes: [] }));
        api.setProvider(provider);
        await api.improve(text, 'improve');
        assert.equal(provider.calls[0].task.format, 'markdown');
        assert.ok(provider.calls[0].system.includes('## Layout format chosen by the author'));
      } finally {
        api.setProvider(undefined);
        await settings.update('outputFormat', undefined, vscode.ConfigurationTarget.Global);
      }
      await waitFor(() => api.panelState().format === 'plain', 'the format is back to plain');
      await api.improve(text, 'improve');
      assert.ok(api.panelState().improved.startsWith('Fix the submit button in src/Login.tsx.\n\nContext:\n'));
    },

    async 'saves a prompt only when asked, loads it with its blanks filled, and deletes it'() {
      api.setProvider(undefined);
      assert.deepEqual(api.panelState().saved, [], 'nothing is saved on its own, whatever was improved before');

      assert.equal(await api.savePrompt('Review {{file}} for {{focus}} problems. Do not change the public API.', 'Review template'), 'saved');
      let saved = api.panelState().saved;
      assert.equal(saved.length, 1);
      assert.equal(saved[0].name, 'Review template');
      assert.deepEqual(Object.keys(saved[0]).sort(), ['id', 'name', 'pinned'], 'the panel is given the name, not the text');

      // The same name again replaces the entry.
      assert.equal(await api.savePrompt('Review {{file}} for {{focus}} problems.', 'review TEMPLATE'), 'replaced');
      assert.equal(api.panelState().saved.length, 1);
      assert.equal(await api.savePrompt('Second prompt', 'Another'), 'saved');
      assert.deepEqual(api.panelState().saved.map((item) => item.name), ['Another', 'review TEMPLATE']);

      // Refused: nothing to save, and text that looks like it holds a secret.
      assert.equal(await api.savePrompt('   ', 'Empty'), 'empty');
      assert.equal(await api.savePrompt('deploy with token ghp_' + 'a1B2c3D4e5'.repeat(4), 'With secret'), 'secret');
      assert.equal(api.panelState().saved.length, 2);

      saved = api.panelState().saved;
      const template = saved.find((item) => item.name === 'review TEMPLATE');
      await api.openSaved(template.id, { file: 'src/auth.ts' });
      let state = api.panelState();
      assert.equal(state.original, 'Review src/auth.ts for {{focus}} problems.', 'a blank with no value is kept');
      assert.equal(state.canReplace, false);
      assert.ok(state.hints.some((hint) => hint.includes('{{focus}}')), 'the unfilled blank is pointed out');

      await api.openSaved('nosuchid');
      assert.equal(api.panelState().original, 'Review src/auth.ts for {{focus}} problems.');

      for (const item of api.panelState().saved) await api.deleteSaved(item.id);
      state = api.panelState();
      assert.deepEqual(state.saved, []);

      // Improving a prompt never adds to the saved list.
      await api.improve('fix teh buton', 'fix');
      assert.deepEqual(api.panelState().saved, []);
    },

    async 'adds the open file name and its errors to the prompt only when asked'() {
      api.setProvider(undefined);
      const { document } = await openDocument('private body text that is never read\nsecond line');
      const collection = vscode.languages.createDiagnosticCollection('promptpolish-test');
      try {
        api.edited('original', 'fix this');
        assert.equal(api.panelState().original, 'fix this', 'opening a file adds nothing by itself');

        // No problems reported: nothing is added.
        api.addProblems();
        assert.equal(api.panelState().original, 'fix this');

        const warning = new vscode.Diagnostic(new vscode.Range(1, 0, 1, 6), 'Unused value `tmp`.', vscode.DiagnosticSeverity.Warning);
        warning.source = 'lint';
        const error = new vscode.Diagnostic(new vscode.Range(0, 0, 0, 7), "Cannot find name 'usrNmae'.", vscode.DiagnosticSeverity.Error);
        error.source = 'ts';
        error.code = 2304;
        const hint = new vscode.Diagnostic(new vscode.Range(0, 0, 0, 1), 'A hint that is not listed.', vscode.DiagnosticSeverity.Hint);
        collection.set(document.uri, [warning, error, hint]);
        await waitFor(() => vscode.languages.getDiagnostics(document.uri).length === 3, 'the editor reports the problems');

        api.addProblems();
        let state = api.panelState();
        assert.match(state.original, /^fix this\n\nThe editor reports these problems in `Untitled-\d+`:\n```text\n/);
        assert.ok(state.original.includes("line 1, error: Cannot find name 'usrNmae'. (ts 2304)\nline 2, warning: Unused value 'tmp'. (lint)\n```"), state.original);
        assert.ok(!state.original.includes('not listed'), 'hints are left out');
        assert.ok(!state.original.includes('private body text'), 'the file contents are not read');

        // The rewrite keeps the reported text exactly, misspelled name included.
        await api.improve(state.original, 'fix');
        state = api.panelState();
        assert.equal(state.error, null);
        assert.ok(state.improved.includes("line 1, error: Cannot find name 'usrNmae'. (ts 2304)"));
        assert.ok(state.improved.startsWith('Fix this'));

        api.edited('original', 'look at');
        api.addFile();
        assert.match(api.panelState().original, /^look at\n\nFile: `Untitled-\d+`$/);
      } finally {
        collection.dispose();
      }

      // A saved file outside the project is named without its folder.
      const fs = require('node:fs');
      const os = require('node:os');
      const pathModule = require('node:path');
      const folder = fs.mkdtempSync(pathModule.join(os.tmpdir(), 'pp-private-folder-'));
      const file = pathModule.join(folder, 'sample.ts');
      fs.writeFileSync(file, 'const x = 1;\n');
      try {
        const saved = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
        await vscode.window.showTextDocument(saved);
        api.edited('original', 'explain');
        api.addFile();
        const original = api.panelState().original;
        assert.equal(original, 'explain\n\nFile: `sample.ts`');
        assert.ok(!original.includes('pp-private-folder'), 'the folder is not added');
      } finally {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        try {
          fs.rmSync(folder, { recursive: true, force: true });
        } catch {
          // Windows may still hold the file; the temp folder is cleaned up by the system.
        }
      }
    },

    async 'registers the commands added for templates, backups and MCP setup'() {
      const commands = await vscode.commands.getCommands(true);
      for (const id of ['promptPolish.useTemplate', 'promptPolish.exportLibrary', 'promptPolish.importLibrary', 'promptPolish.copyMcpSetup']) {
        assert.ok(commands.includes(id), `command ${id} is registered`);
      }
    },

    async 'starts from a template and adds standing instructions the user chose'() {
      api.setProvider(undefined);
      api.edited('original', '');
      await api.useTemplate('bug');
      let state = api.panelState();
      assert.ok(state.original.startsWith('Fix this bug.\n\nFile or function: \nWhat happens now: '), state.original);
      assert.equal(state.brief.taskLabel, 'Bug fix');

      // Text that is already there is kept, and only the missing lines are added.
      api.edited('original', 'the login page crashes\n\nExpected result: the dashboard opens');
      await api.useTemplate('bug');
      state = api.panelState();
      assert.ok(state.original.startsWith('the login page crashes\n\nExpected result: the dashboard opens\n\nFile or function: '), state.original);
      assert.equal((state.original.match(/Expected result:/g) || []).length, 1);
      await api.useTemplate('not-a-kind');
      assert.equal(api.panelState().original, state.original, 'an unknown template changes nothing');

      // Empty template lines do not reach the improved prompt.
      await api.improve(api.panelState().original, 'fix');
      state = api.panelState();
      assert.equal(state.error, null);
      assert.equal(state.improved, 'The login page crashes.\n\nExpected result: the dashboard opens.');

      api.edited('original', 'fix the login crash in src/auth/login.ts');
      await api.addInstructions(['plan', 'tests', 'nope']);
      state = api.panelState();
      assert.equal(
        state.original,
        'fix the login crash in src/auth/login.ts\n\nMake a plan first and show it to me before changing any code.\nRun the tests when you are done, and keep going until they pass.',
      );
      await api.addInstructions(['plan']);
      assert.equal(api.panelState().original, state.original, 'a line that is already there is not added twice');
    },

    async 'adds the selected code and picked files to the prompt'() {
      api.setProvider(undefined);
      const { editor } = await openDocument('line one\nfunction getUsrName(user) {\n  retrun user.profile.name\n}\nline five\n');
      api.edited('original', 'this funtion returns undefined, fix it');

      // Nothing selected: nothing is added.
      editor.selection = new vscode.Selection(0, 0, 0, 0);
      api.addSelection();
      assert.equal(api.panelState().original, 'this funtion returns undefined, fix it');

      editor.selection = new vscode.Selection(1, 0, 4, 0);
      api.addSelection();
      let state = api.panelState();
      assert.match(
        state.original,
        /^this funtion returns undefined, fix it\n\nSelected code from `Untitled-\d+`, lines 2 to 4:\n```\nfunction getUsrName\(user\) \{\n {2}retrun user\.profile\.name\n\}\n```$/,
      );
      assert.ok(!state.original.includes('line one') && !state.original.includes('line five'), 'only the selection is added');

      // The code comes back from a rewrite untouched, while the sentence above it is fixed.
      await api.improve(state.original, 'fix');
      state = api.panelState();
      assert.equal(state.error, null);
      assert.ok(state.improved.startsWith('This function returns undefined, fix it'), state.improved);
      assert.ok(state.improved.includes('  retrun user.profile.name\n}'), 'the code is unchanged');

      const settings = vscode.workspace.getConfiguration('promptPolish');
      const root = vscode.workspace.workspaceFolders[0].uri;
      const inside = [vscode.Uri.joinPath(root, 'src', 'components', 'UserCard.tsx'), vscode.Uri.joinPath(root, 'utils', 'formatter.ts')];
      const outside = vscode.Uri.file(require('node:path').join(require('node:os').tmpdir(), 'pp-somewhere-else', 'notes.md'));
      try {
        api.edited('original', 'look at these');
        await api.addFiles([...inside, outside]);
        assert.equal(api.panelState().original, 'look at these\n\nFiles: `src/components/UserCard.tsx`, `utils/formatter.ts`, `notes.md`');
        assert.ok(!api.panelState().original.includes('pp-somewhere-else'), 'a folder outside the project is not added');

        await settings.update('fileReference', 'at', vscode.ConfigurationTarget.Global);
        await waitFor(() => vscode.workspace.getConfiguration('promptPolish').get('fileReference') === 'at', 'the reference style is set');
        api.edited('original', 'look at these');
        await api.addFiles(inside);
        assert.equal(api.panelState().original, 'look at these\n\nFiles: @src/components/UserCard.tsx @utils/formatter.ts');

        await settings.update('fileReference', 'hash', vscode.ConfigurationTarget.Global);
        await waitFor(() => vscode.workspace.getConfiguration('promptPolish').get('fileReference') === 'hash', 'the reference style is set');
        api.edited('original', 'look at this');
        await api.addFiles(inside.slice(0, 1));
        assert.equal(api.panelState().original, 'look at this\n\nFile: #file:src/components/UserCard.tsx');
      } finally {
        await settings.update('fileReference', undefined, vscode.ConfigurationTarget.Global);
      }
    },

    async 'points out a file path that is not in the project and suggests the real one'() {
      api.setProvider(undefined);
      const settings = vscode.workspace.getConfiguration('promptPolish');
      api.edited('original', 'fix getUsrName in src/componets/UserCard.tsx and check utils/formater.ts and docs/plan.md, see also src/components/UserCard.tsx');
      await api.pathsChecked();
      assert.deepEqual(api.panelState().pathTips, [
        '`src/componets/UserCard.tsx` was not found in this project. Did you mean `src/components/UserCard.tsx`?',
        '`utils/formater.ts` was not found in this project. Did you mean `utils/formatter.ts`?',
        '`docs/plan.md` was not found in this project. Check the spelling, or ignore this if the file is new.',
      ]);

      // The rewrite itself still leaves the path exactly as typed.
      await api.improve(api.panelState().original, 'fix');
      assert.ok(api.panelState().improved.includes('src/componets/UserCard.tsx'));

      api.edited('original', 'fix src/components/UserCard.tsx');
      await api.pathsChecked();
      assert.deepEqual(api.panelState().pathTips, [], 'a path that exists is not mentioned');

      try {
        await settings.update('promptCheck.paths', false, vscode.ConfigurationTarget.Global);
        await waitFor(() => vscode.workspace.getConfiguration('promptPolish').get('promptCheck.paths') === false, 'the path check is off');
        api.edited('original', 'fix src/componets/UserCard.tsx');
        await api.pathsChecked();
        assert.deepEqual(api.panelState().pathTips, [], 'switched off: nothing is looked up');
      } finally {
        await settings.update('promptCheck.paths', undefined, vscode.ConfigurationTarget.Global);
      }
    },

    async 'adds the Git branch and the names of changed files when asked'() {
      api.setProvider(undefined);
      if (process.env.PROMPTPOLISH_TEST_GIT !== '1') return 'skipped: git is not installed, so the test project is not a repository';
      const file = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, 'utils', 'formatter.ts');
      await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file));
      let result = 'none';
      for (let i = 0; i < 60 && result !== 'added'; i++) {
        api.edited('original', 'review my changes');
        result = await api.addChanges();
        // The Git extension finds the repository a moment after the window opens.
        if (result !== 'added') await new Promise((resolve) => setTimeout(resolve, 500));
      }
      if (result !== 'added') return `skipped: the Git extension did not report the repository in 30 seconds (last answer: ${result})`;
      const original = api.panelState().original;
      assert.ok(original.startsWith('review my changes\n\nGit branch: `pp-test-branch`\nFiles with uncommitted changes: '), original);
      assert.ok(original.includes('`utils/formatter.ts`') && original.includes('`src/components/UserCard.tsx`'), original);
      assert.ok(!original.includes('export const format'), 'file contents are not added');
      return undefined;
    },

    async 'pins a saved prompt, backs the list up to a file and imports it again'() {
      api.setProvider(undefined);
      const fs = require('node:fs');
      const backup = vscode.Uri.file(require('node:path').join(fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'pp-backup-')), 'saved.json'));
      assert.equal(await api.exportLibrary(backup), 'empty', 'nothing to back up yet');
      assert.equal(await api.savePrompt('First prompt text', 'First'), 'saved');
      assert.equal(await api.savePrompt('Second prompt text', 'Second'), 'saved');
      const first = api.panelState().saved.find((item) => item.name === 'First');
      await api.pinSaved(first.id);
      assert.deepEqual(api.panelState().saved.map((item) => [item.name, item.pinned]), [['First', true], ['Second', false]]);

      assert.equal(await api.exportLibrary(backup), 'written');
      const written = JSON.parse(fs.readFileSync(backup.fsPath, 'utf8'));
      assert.equal(written.format, 'promptpolish-library');
      assert.deepEqual(written.prompts.map((prompt) => [prompt.name, prompt.text, prompt.pinned === true]), [['Second', 'Second prompt text', false], ['First', 'First prompt text', true]]);

      // Importing over the same list adds nothing; after deleting, it brings both back, pin included.
      assert.equal(await api.importLibrary(backup), 'added 0, same 2, renamed 0, skipped 0');
      for (const item of api.panelState().saved) await api.deleteSaved(item.id);
      assert.deepEqual(api.panelState().saved, []);
      assert.equal(await api.importLibrary(backup), 'added 2, same 0, renamed 0, skipped 0');
      assert.deepEqual(api.panelState().saved.map((item) => [item.name, item.pinned]), [['First', true], ['Second', false]]);

      fs.writeFileSync(backup.fsPath, '{"not": "a library"}');
      assert.equal(await api.importLibrary(backup), 'notALibrary');
      assert.equal(api.panelState().saved.length, 2, 'a file of the wrong kind changes nothing');
      for (const item of api.panelState().saved) await api.deleteSaved(item.id);
      fs.rmSync(require('node:path').dirname(backup.fsPath), { recursive: true, force: true });
    },

    async 'imports a playground download once and keeps the original prompt and template blanks'() {
      const fs = require('node:fs');
      const paths = require('node:path');
      const file = vscode.Uri.file(paths.join(__dirname, '..', 'fixtures', 'playground.json'));
      const folder = fs.mkdtempSync(paths.join(require('node:os').tmpdir(), 'pp-import-'));
      const other = vscode.Uri.file(paths.join(folder, 'other.json'));
      const original = api.panelState().original;
      assert.deepEqual(api.panelState().saved, []);
      try {
        assert.equal(await api.savePrompt('Keep this prompt.', 'Review typos'), 'saved');
        assert.equal(await api.importLibrary(other), 'unreadable');
        fs.writeFileSync(other.fsPath, Buffer.from([0xff, 0xfe]));
        assert.equal(await api.importLibrary(other), 'unreadable');
        const data = JSON.parse(fs.readFileSync(file.fsPath, 'utf8'));
        fs.writeFileSync(other.fsPath, JSON.stringify({ ...data, version: 2 }));
        assert.equal(await api.importLibrary(other), 'unsupportedVersion');
        for (const field of ['name', 'text']) {
          const entry = { ...data.prompts[0], [field]: 'password=' + 'synthetic789123' };
          fs.writeFileSync(other.fsPath, JSON.stringify({ ...data, prompts: [entry] }));
          assert.equal(await api.importLibrary(other), 'secret');
        }
        assert.equal(api.panelState().saved.length, 1);
        assert.equal(await api.importLibrary(file), 'added 1, same 0, renamed 1, skipped 0');
        assert.equal(await api.importLibrary(file), 'added 0, same 1, renamed 0, skipped 0');
        assert.equal(api.panelState().original, original, 'importing leaves the current draft alone');
        const saved = api.panelState().saved;
        assert.deepEqual(saved.map((item) => item.name), ['Review typos', 'Review typos (imported)']);
        await api.openSaved(saved[1].id, { file: 'src/app.ts' });
        assert.equal(api.panelState().original, 'Review src/app.ts for typos and fix the errors.');
        await api.openSaved(saved[0].id, {});
        assert.equal(api.panelState().original, 'Keep this prompt.');
      } finally {
        for (const item of api.panelState().saved) await api.deleteSaved(item.id);
        fs.rmSync(other.fsPath, { force: true });
        fs.rmdirSync(folder);
      }
    },

    async 'writes a prompt as a command file only where told, and never over an existing file unasked'() {
      api.setProvider(undefined);
      const fs = require('node:fs');
      const pathModule = require('node:path');
      const folder = fs.mkdtempSync(pathModule.join(require('node:os').tmpdir(), 'pp-export-'));
      const target = vscode.Uri.file(folder);
      const text = 'Review the diff for security problems.\nLook at {{file name}} first.';
      try {
        const skill = await api.exportPrompt(text, 'claude', 'Security review', target);
        // Windows spells the drive letter in either case.
        assert.equal(skill.toLowerCase(), pathModule.join(folder, '.claude', 'skills', 'security-review', 'SKILL.md').toLowerCase());
        assert.equal(fs.readFileSync(skill, 'utf8'), `---\ndescription: "Security review"\n---\n\n${text}\n`);

        assert.equal(await api.exportPrompt('different text', 'claude', 'Security review', target), 'exists');
        assert.ok(fs.readFileSync(skill, 'utf8').includes('Review the diff'), 'the existing file is untouched');
        await api.exportPrompt('different text', 'claude', 'Security review', target, true);
        assert.ok(fs.readFileSync(skill, 'utf8').includes('different text'), 'replaced when told to');

        const copilot = await api.exportPrompt(text, 'copilot', 'Security review', target);
        assert.ok(fs.readFileSync(copilot, 'utf8').endsWith('Look at ${input:file_name} first.\n'));
        const gemini = await api.exportPrompt(text, 'gemini', 'Security review', target);
        assert.ok(gemini.endsWith(pathModule.join('.gemini', 'commands', 'security-review.toml')));

        assert.equal(await api.exportPrompt('  ', 'claude', 'x', target), 'empty');
        assert.equal(await api.exportPrompt(text, 'claude', '!!!', target), 'noName');
        assert.equal(await api.exportPrompt(text, 'word', 'x', target), 'cancelled', 'an unknown kind writes nothing');
        assert.equal(await api.exportPrompt('deploy with token ghp_' + 'a1B2c3D4e5'.repeat(4), 'claude', 'Deploy', target), 'secret');
        assert.ok(!fs.existsSync(pathModule.join(folder, '.claude', 'skills', 'deploy')), 'text that looks like a secret is not written');
      } finally {
        fs.rmSync(folder, { recursive: true, force: true });
      }
    },

    async 'gives the setup text for the MCP server that ships with the extension'() {
      const fs = require('node:fs');
      const cursor = JSON.parse(api.mcpSetup('cursor'));
      const file = cursor.mcpServers.promptpolish.args[0];
      assert.equal(cursor.mcpServers.promptpolish.command, 'node');
      assert.ok(file.endsWith('/dist/mcp.js'), file);
      assert.ok(fs.existsSync(file), 'the server file is part of the extension');
      assert.ok(api.mcpSetup('claude-code').startsWith('claude mcp add promptpolish -- node "'));
      assert.deepEqual(Object.keys(JSON.parse(api.mcpSetup('vscode'))), ['servers']);
      assert.equal(api.mcpSetup('emacs'), '');
    },

    async 'keeps a negation, a tool name and unfenced code through the built-in engine'() {
      api.setProvider(undefined);
      await api.improve('you musnt push to main, restart it with sudo and rerank the evals', 'fix');
      let state = api.panelState();
      assert.equal(state.error, null);
      assert.equal(state.improved, "You mustn't push to main, restart it with sudo and rerank the evals.");

      await api.improve('run these:\nnpm install\nnpm run build\nthen tell me what fails', 'detailed');
      state = api.panelState();
      assert.ok(state.improved.includes('npm install\nnpm run build'), state.improved);
      assert.ok(state.changes.some((change) => change.includes('look like code')), state.changes.join(' | '));

      // Its own layout is left alone when polished again.
      await api.improve("The page is slow. Fix it. Don't change the api.", 'improve');
      const once = api.panelState().improved;
      await api.improve(once, 'improve');
      assert.equal(api.panelState().improved, once);
    },

    async 'keeps provider choice and the credential check under user control'() {
      api.setProvider(undefined);
      const settings = vscode.workspace.getConfiguration('promptPolish');
      for (const [name, value, expected] of [['provider', 'anthropic', 'offline'], ['secretCheck.enabled', false, true]]) {
        const property = extension.packageJSON.contributes.configuration.properties['promptPolish.' + name];
        assert.equal(property.scope, 'application');
        try {
          // VS Code may reject the write or ignore it at workspace scope.
          await settings.update(name, value, vscode.ConfigurationTarget.Workspace).then(undefined, () => undefined);
          assert.equal(vscode.workspace.getConfiguration('promptPolish').get(name), expected);
        } finally {
          if (vscode.workspace.getConfiguration('promptPolish').inspect(name).workspaceValue !== undefined) {
            await settings.update(name, undefined, vscode.ConfigurationTarget.Workspace);
          }
        }
      }
    },

    async 'rechecks consent when the destination changes and never sends a held draft'() {
      const settings = vscode.workspace.getConfiguration('promptPolish');
      const provider = fakeProvider(fixSpelling);
      api.setProvider(provider);
      const text = 'fix teh deploy with ' + 'ghp_' + 'A'.repeat(36);
      await api.improve(text, 'fix');
      assert.ok(api.panelState().secretWarning);
      await api.secretDecision('send');
      assert.equal(provider.calls.length, 1);
      await api.improve(text + ' again', 'fix');
      assert.ok(api.panelState().secretWarning);
      try {
        await settings.update('provider', 'openai', vscode.ConfigurationTarget.Global);
        await waitFor(() => api.panelState().secretWarning === null, 'the previous consent prompt closes');
        await api.secretDecision('send');
        await api.improve(text, 'fix');
        assert.ok(api.panelState().secretWarning, 'an earlier approval does not carry to the new provider');
        assert.equal(provider.calls.length, 1);
      } finally {
        await api.secretDecision('cancel');
        await settings.update('provider', undefined, vscode.ConfigurationTarget.Global);
        api.setProvider(undefined);
      }
    },

    async 'requests only the selected provider’s key and clears setup when switching offline'() {
      api.setProvider(undefined);
      const settings = vscode.workspace.getConfiguration('promptPolish');
      try {
        for (const [provider, label] of [['anthropic', 'Anthropic'], ['openai', 'OpenAI']]) {
          await settings.update('provider', provider, vscode.ConfigurationTarget.Global);
          await api.improve('fix teh buton', 'fix');
          const state = api.panelState();
          assert.ok(state.error && state.error.message.includes('No ' + label + ' API key'));
          assert.deepEqual(state.error.actions, ['set' + label + 'Key']);
          assert.equal(state.setupProvider, provider);
        }
      } finally {
        await settings.update('provider', undefined, vscode.ConfigurationTarget.Global);
      }
      await waitFor(() => api.panelState().setupProvider === null && !api.panelState().error, 'offline mode clears key setup');
      await api.improve('fix teh buton', 'fix');
      assert.equal(api.panelState().verified, true);
    },
  };

  let failed = 0;
  for (const [name, test] of Object.entries(tests)) {
    // With PROMPTPOLISH_TEST_PROGRESS set, the test being run is recorded, to find one that hangs.
    if (process.env.PROMPTPOLISH_TEST_PROGRESS) require('node:fs').appendFileSync(process.env.PROMPTPOLISH_TEST_PROGRESS, name + '\n');
    try {
      const note = await test();
      results.push(`  ok    ${name}${note ? ` (${note})` : ''}`);
    } catch (err) {
      failed++;
      results.push(`  FAIL  ${name}\n        ${err && err.message ? err.message.split('\n').join('\n        ') : err}`);
    }
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  }

  console.log(`\nPromptPolish integration tests on ${vscode.env.appName} ${vscode.version}`);
  console.log(results.join('\n'));
  console.log(`\n${Object.keys(tests).length - failed} passed, ${failed} failed\n`);
  if (process.env.PROMPTPOLISH_TEST_RESULT) {
    require('node:fs').writeFileSync(
      process.env.PROMPTPOLISH_TEST_RESULT,
      JSON.stringify({ passed: Object.keys(tests).length - failed, failed }),
    );
  }
  if (failed > 0) throw new Error(`${failed} integration test(s) failed`);
}

module.exports = { run };
