// Webview script for the PromptPolish sidebar. Plain JS, loaded locally.
// The extension host owns the state and sends it as { type: 'state', state }.
// All prompt text is rendered with textContent / textarea values, never as HTML.
(function () {
  const vscode = acquireVsCodeApi();
  const $ = (id) => document.getElementById(id);

  const els = {
    setup: $('setup'),
    mode: $('mode'),
    improve: $('improve'),
    cancel: $('cancel'),
    clear: $('clear'),
    original: $('original'),
    improved: $('improved'),
    status: $('status'),
    error: $('error'),
    errorMessage: $('error-message'),
    errorActions: $('error-actions'),
    warnings: $('warnings'),
    warningList: $('warning-list'),
    changes: $('changes'),
    changeList: $('change-list'),
    diff: $('diff'),
    diffSummary: $('diff-summary'),
    diffHelp: $('diff-help'),
    diffBody: $('diff-body'),
    copy: $('copy'),
    replace: $('replace'),
    terminal: $('terminal'),
    compare: $('compare'),
    restore: $('restore'),
    history: $('history'),
    historyCount: $('history-count'),
    historyList: $('history-list'),
    historyClear: $('history-clear'),
    secrets: $('secrets'),
    secretList: $('secret-list'),
    hints: $('hints'),
    hintList: $('hint-list'),
    contextToggle: $('context-toggle'),
    contextText: $('context-text'),
    refine: $('refine'),
    questions: $('questions'),
    questionList: $('question-list'),
    answersApply: $('answers-apply'),
    format: $('format'),
    brief: $('brief'),
    briefTask: $('brief-task'),
    briefScore: $('brief-score'),
    briefList: $('brief-list'),
    briefBlanks: $('brief-blanks'),
    addFile: $('add-file'),
    addProblems: $('add-problems'),
    save: $('save'),
    saved: $('saved'),
    savedCount: $('saved-count'),
    savedList: $('saved-list'),
    savedFilter: $('saved-filter'),
    savedFilterLabel: $('saved-filter-label'),
    savedEmpty: $('saved-empty'),
    savedExport: $('saved-export'),
    savedImport: $('saved-import'),
    exportFile: $('export'),
    addTemplate: $('add-template'),
    addSelection: $('add-selection'),
    addFiles: $('add-files'),
    addChanges: $('add-changes'),
    addInstructions: $('add-instructions'),
  };

  const MODE_LABELS = { fix: 'Fix only', improve: 'Improve', detailed: 'Detailed' };

  const ACTION_LABELS = {
    setAnthropicKey: 'Set Anthropic key',
    setOpenAIKey: 'Set OpenAI key',
    openSettings: 'Open settings',
    retry: 'Try again',
  };

  let state = null;
  let originalRev = -1;
  let improvedRev = -1;
  let editTimer = null;

  function send(message) {
    vscode.postMessage(message);
  }

  function fillList(list, items) {
    list.textContent = '';
    for (const item of items) {
      const li = document.createElement('li');
      li.textContent = item;
      list.appendChild(li);
    }
  }

  /** An Undo button that puts the original wording of one change back. */
  function undoButton(index, enabled, grouped) {
    const button = document.createElement('button');
    button.className = 'undo';
    button.textContent = grouped ? 'Undo rewrite' : 'Undo';
    button.title = grouped ? 'Restore the entire original prompt' : 'Put your original wording back for this change';
    button.setAttribute('aria-label', grouped ? 'Undo rewrite' : 'Undo change ' + (index + 1));
    button.disabled = !enabled;
    button.addEventListener('click', () => {
      // Do not apply a button from an older diff during the typing debounce.
      if (els.improved.value !== state.improved.replace(/\r\n?/g, '\n')) return;
      send({ type: 'revert', index, text: state.improved });
    });
    return button;
  }

  function renderDiff(segments, canUndo, grouped) {
    els.diffBody.textContent = '';
    els.diffHelp.textContent = grouped ? 'These edits go together. Undo restores the whole draft.' : 'Undo restores your wording for one change.';
    let change = 0;
    for (const segment of segments) {
      const tag = segment.kind === 'add' ? 'ins' : segment.kind === 'del' ? 'del' : 'span';
      const node = document.createElement(tag);
      node.textContent = segment.text;
      els.diffBody.appendChild(node);
      if (!grouped && segment.kind === 'add') els.diffBody.appendChild(undoButton(change++, canUndo, false));
    }
    if (grouped) els.diffBody.appendChild(undoButton(0, canUndo, true));
  }

  function renderHistory(items, busy) {
    els.history.hidden = items.length === 0;
    els.historyCount.textContent = '(' + items.length + ')';
    els.historyList.textContent = '';
    for (const item of items) {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.className = 'link';
      button.disabled = busy;
      const time = new Date(item.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      button.textContent = time + ' · ' + (MODE_LABELS[item.mode] || item.mode) + ' · ' + item.label;
      button.addEventListener('click', () => send({ type: 'history', id: item.id }));
      li.appendChild(button);
      els.historyList.appendChild(li);
    }
    els.historyClear.disabled = busy;
  }

  /** The checklist for the prompt as typed: a tick or a cross in words, not colour alone. */
  function renderBrief(brief, busy) {
    els.brief.hidden = !brief || busy;
    if (!brief) return;
    els.briefTask.textContent = brief.taskLabel;
    const have = brief.items.filter((item) => item.present).length;
    els.briefScore.textContent = have + ' of ' + brief.items.length + ' items found · Checklist score ' + brief.score + '/100';
    els.briefList.textContent = '';
    for (const item of brief.items) {
      const li = document.createElement('li');
      li.className = item.present ? 'have' : 'missing';
      li.textContent = (item.present ? '✓ Has: ' : '✗ Missing: ') + item.label;
      els.briefList.appendChild(li);
    }
    els.briefBlanks.hidden = !brief.canAddBlanks;
  }

  function renderSaved(items, busy) {
    els.savedCount.textContent = '(' + items.length + ')';
    els.savedEmpty.hidden = items.length > 0;
    els.savedExport.disabled = busy || items.length === 0;
    els.savedImport.disabled = busy;
    // A search box is only worth the space once the list is long.
    const searchable = items.length > 5;
    els.savedFilter.hidden = !searchable;
    els.savedFilterLabel.hidden = !searchable;
    const wanted = searchable ? els.savedFilter.value.trim().toLowerCase() : '';
    els.savedList.textContent = '';
    for (const item of items) {
      if (wanted && !item.name.toLowerCase().includes(wanted)) continue;
      const li = document.createElement('li');
      li.className = 'saved-row';
      const open = document.createElement('button');
      open.className = 'link';
      open.disabled = busy;
      open.textContent = (item.pinned ? '★ ' : '') + item.name;
      open.title = 'Load into Your prompt';
      open.addEventListener('click', () => send({ type: 'openSaved', id: item.id }));
      const remove = document.createElement('button');
      remove.className = 'secondary remove';
      remove.disabled = busy;
      remove.textContent = 'Delete';
      remove.setAttribute('aria-label', 'Delete saved prompt ' + item.name);
      remove.addEventListener('click', () => send({ type: 'deleteSaved', id: item.id }));
      const pin = document.createElement('button');
      pin.className = 'secondary remove';
      pin.disabled = busy;
      pin.textContent = item.pinned ? 'Unpin' : 'Pin';
      pin.setAttribute('aria-label', (item.pinned ? 'Unpin saved prompt ' : 'Pin saved prompt ') + item.name);
      pin.addEventListener('click', () => send({ type: 'pinSaved', id: item.id }));
      li.appendChild(open);
      li.appendChild(pin);
      li.appendChild(remove);
      els.savedList.appendChild(li);
    }
  }

  /** One labelled text box per open question. Rebuilt only when the questions change, so typing is kept. */
  let shownQuestions = '';
  function renderQuestions(questions, busy) {
    els.questions.hidden = questions.length === 0;
    const key = questions.join('\n');
    if (key !== shownQuestions) {
      shownQuestions = key;
      els.questionList.textContent = '';
      questions.forEach((question, i) => {
        const label = document.createElement('label');
        label.textContent = question;
        label.htmlFor = 'answer-' + i;
        const input = document.createElement('input');
        input.type = 'text';
        input.id = 'answer-' + i;
        input.className = 'answer';
        input.maxLength = 2000;
        input.addEventListener('input', updateButtons);
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') sendAnswers();
        });
        els.questionList.appendChild(label);
        els.questionList.appendChild(input);
      });
    }
    for (const input of els.questionList.querySelectorAll('input')) input.disabled = busy;
  }

  function answers() {
    return Array.from(els.questionList.querySelectorAll('input'), (input) => input.value);
  }

  function sendAnswers() {
    if (!state || state.phase !== 'idle' || !answers().some((answer) => answer.trim())) return;
    send({ type: 'answers', answers: answers() });
  }

  function statusText(s) {
    if (s.phase === 'working') return 'Sending your prompt…';
    if (s.phase === 'preview') return 'Writing… This preview is not verified yet.';
    if (!s.verified) return '';
    const parts = ['Verified', s.providerLabel].filter(Boolean);
    if (s.usage) parts.push(s.usage);
    if (s.edited) parts.push('edited by you');
    return parts.join(' · ');
  }

  function updateButtons() {
    if (!state) return;
    const busy = state.phase !== 'idle';
    // Transfer stays off until the result has passed validation.
    const ready = !busy && state.verified && els.improved.value.trim().length > 0;
    els.copy.disabled = !ready;
    els.terminal.disabled = !ready;
    els.compare.disabled = !ready;
    els.replace.disabled = !ready || !state.canReplace;
    els.replace.title = state.canReplace ? '' : 'Available when the prompt came from text you selected in an editor';
    els.improve.disabled = busy || Boolean(state.secretWarning);
    els.clear.disabled = busy;
    els.answersApply.disabled = busy || !answers().some((answer) => answer.trim());
    // Save keeps the improved prompt once there is a verified one, otherwise the prompt as typed.
    els.save.disabled = busy || !(ready || els.original.value.trim().length > 0);
    els.save.title = ready ? 'Keeps the improved prompt on this computer until you delete it' : 'Keeps your prompt on this computer until you delete it';
    els.exportFile.disabled = els.save.disabled;
    for (const el of [els.addTemplate, els.addSelection, els.addFiles, els.addChanges, els.addInstructions]) el.disabled = busy;
    els.addFile.disabled = busy;
    els.addProblems.disabled = busy;
    els.briefBlanks.disabled = busy;
    els.format.disabled = busy;
  }

  function render(next) {
    state = next;
    const busy = state.phase !== 'idle';
    const setup = state.setupProvider;
    els.setup.hidden = !setup;
    $('setup-anthropic').hidden = setup !== 'anthropic';
    $('setup-openai').hidden = setup !== 'openai';
    if (setup) {
      const label = setup === 'anthropic' ? 'Anthropic' : 'OpenAI';
      $('setup-title').textContent = setup === 'storage' ? 'Secret storage is unavailable' : `Add your ${label} API key`;
      $('setup-description').textContent = setup === 'storage'
        ? 'Unlock your editor’s secret storage and try again. Your saved key may still be there.'
        : 'Enter the key in the editor’s masked input. The provider receives your prompt when you request a rewrite and may charge for usage.';
    }
    els.mode.value = state.mode;
    els.improve.hidden = busy;
    els.cancel.hidden = !busy;
    els.improved.readOnly = busy;
    els.improved.classList.toggle('unverified', state.phase === 'preview');

    if (state.originalRev !== originalRev) {
      els.original.value = state.original;
      originalRev = state.originalRev;
    }
    if (state.improvedRev !== improvedRev) {
      els.improved.value = state.improved;
      improvedRev = state.improvedRev;
      if (busy) els.improved.scrollTop = els.improved.scrollHeight;
    }

    els.status.textContent = statusText(state);

    els.error.hidden = !state.error;
    if (state.error) {
      els.errorMessage.textContent = state.error.message;
      els.errorActions.textContent = '';
      for (const action of state.error.actions) {
        if (!ACTION_LABELS[action]) continue;
        const button = document.createElement('button');
        button.className = 'secondary';
        button.textContent = ACTION_LABELS[action];
        button.addEventListener('click', () => send({ type: 'action', action }));
        els.errorActions.appendChild(button);
      }
    }

    els.warnings.hidden = state.warnings.length === 0;
    fillList(els.warningList, state.warnings);
    els.changes.hidden = state.changes.length === 0;
    fillList(els.changeList, state.changes);

    els.diff.hidden = !state.diff;
    els.diffSummary.textContent = state.diffSummary ? '(' + state.diffSummary + ')' : '';
    if (state.diff) renderDiff(state.diff, !busy && state.verified, state.diffGrouped);
    els.restore.hidden = !(state.verified && state.edited);
    els.restore.disabled = busy;
    renderHistory(state.history || [], busy);

    els.secrets.hidden = !state.secretWarning;
    fillList(els.secretList, state.secretWarning || []);
    const tips = (state.hints || []).concat(state.pathTips || []);
    els.hints.hidden = tips.length === 0 || busy;
    fillList(els.hintList, tips);

    els.contextToggle.checked = Boolean(state.contextEnabled);
    els.contextToggle.disabled = busy;
    els.contextText.textContent = state.contextEnabled
      ? state.contextLabel
        ? 'Sending the open file\'s name and language: ' + state.contextLabel
        : 'No file is open, so no file name is sent'
      : 'Send the open file\'s name and language with the prompt';

    const kinds = state.verified && !busy ? state.refinements || [] : [];
    els.refine.hidden = kinds.length === 0;
    for (const button of els.refine.querySelectorAll('button')) {
      button.hidden = !kinds.includes(button.dataset.kind);
    }
    renderQuestions(state.verified ? state.questions || [] : [], busy);
    els.format.value = state.format || 'plain';
    renderBrief(state.brief || null, busy);
    renderSaved(state.saved || [], busy);

    updateButtons();
  }

  function startImprove() {
    if (!state || state.phase !== 'idle') return;
    send({ type: 'improve', text: els.original.value, mode: els.mode.value });
  }

  /** Tells the host about typing, shortly after it pauses. */
  function reportEdit(field, el) {
    clearTimeout(editTimer);
    editTimer = setTimeout(() => send({ type: 'edited', field, text: el.value }), 250);
  }

  window.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'state' && event.data.state) render(event.data.state);
  });

  els.improve.addEventListener('click', startImprove);
  els.cancel.addEventListener('click', () => send({ type: 'cancel' }));
  els.clear.addEventListener('click', () => send({ type: 'clear' }));
  els.restore.addEventListener('click', () => {
    clearTimeout(editTimer);
    send({ type: 'restoreRewrite' });
  });
  els.historyClear.addEventListener('click', () => send({ type: 'clearHistory' }));
  for (const decision of ['redact', 'send', 'cancel']) {
    $('secret-' + decision).addEventListener('click', () => send({ type: 'secrets', decision }));
  }
  for (const button of els.refine.querySelectorAll('button')) {
    button.addEventListener('click', () => send({ type: 'refine', kind: button.dataset.kind }));
  }
  els.answersApply.addEventListener('click', sendAnswers);
  els.format.addEventListener('change', () => send({ type: 'format', format: els.format.value }));
  els.save.addEventListener('click', () => {
    const ready = state && state.phase === 'idle' && state.verified && els.improved.value.trim().length > 0;
    send({ type: 'save', text: ready ? els.improved.value : els.original.value });
  });
  els.exportFile.addEventListener('click', () => {
    const ready = state && state.phase === 'idle' && state.verified && els.improved.value.trim().length > 0;
    send({ type: 'exportPrompt', text: ready ? els.improved.value : els.original.value });
  });
  els.savedExport.addEventListener('click', () => send({ type: 'exportLibrary' }));
  els.savedImport.addEventListener('click', () => send({ type: 'importLibrary' }));
  els.savedFilter.addEventListener('input', () => {
    if (state) renderSaved(state.saved || [], state.phase !== 'idle');
  });
  for (const [el, type] of [
    [els.addTemplate, 'template'],
    [els.addSelection, 'addSelection'],
    [els.addFiles, 'addFiles'],
    [els.addChanges, 'addChanges'],
    [els.addInstructions, 'addInstructions'],
    [els.briefBlanks, 'addBlanks'],
    [els.addFile, 'addFile'],
    [els.addProblems, 'addProblems'],
  ]) {
    el.addEventListener('click', () => {
      clearTimeout(editTimer);
      send({ type, text: els.original.value });
    });
  }
  els.contextToggle.addEventListener('change', () => send({ type: 'context', enabled: els.contextToggle.checked }));
  els.mode.addEventListener('change', () => send({ type: 'mode', mode: els.mode.value }));
  $('setup-anthropic').addEventListener('click', () => send({ type: 'action', action: 'setAnthropicKey' }));
  $('setup-openai').addEventListener('click', () => send({ type: 'action', action: 'setOpenAIKey' }));
  $('setup-settings').addEventListener('click', () => send({ type: 'action', action: 'openSettings' }));

  els.original.addEventListener('input', () => {
    updateButtons();
    reportEdit('original', els.original);
  });
  els.original.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      startImprove();
    }
  });
  els.improved.addEventListener('input', () => {
    updateButtons();
    for (const button of els.diffBody.querySelectorAll('.undo')) {
      button.disabled = !state || state.phase !== 'idle' || !state.verified || els.improved.value !== state.improved.replace(/\r\n?/g, '\n');
    }
    reportEdit('improved', els.improved);
  });

  for (const id of ['copy', 'replace', 'terminal', 'compare']) {
    els[id].addEventListener('click', () => {
      clearTimeout(editTimer);
      send({ type: 'edited', field: 'improved', text: els.improved.value });
      send({ type: id, text: els.improved.value });
    });
  }

  send({ type: 'ready' });
})();
