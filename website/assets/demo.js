// The before/after demo. Everything runs in the browser on precomputed
// examples: no request is made and nothing is sent anywhere.
(function () {
  const examples = window.PROMPTPOLISH_EXAMPLES || [];
  const root = document.getElementById('demo');
  if (!root || examples.length === 0) return;

  const tabs = root.querySelector('.demo-tabs');
  const before = root.querySelector('#demo-before');
  const after = root.querySelector('#demo-after');
  const mode = root.querySelector('#demo-mode');
  const changes = root.querySelector('#demo-changes');
  const diffToggle = root.querySelector('#demo-diff');
  let current = examples[0];
  let showDiff = false;

  function words(text) {
    return text.match(/\s+|[^\s]+/g) || [];
  }

  /** Word-level diff by longest common subsequence. */
  function diff(a, b) {
    const rows = a.length + 1;
    const cols = b.length + 1;
    const table = new Uint32Array(rows * cols);
    for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--) {
        table[i * cols + j] =
          a[i] === b[j] ? table[(i + 1) * cols + j + 1] + 1 : Math.max(table[(i + 1) * cols + j], table[i * cols + j + 1]);
      }
    }
    const out = [];
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) {
        out.push(['span', a[i]]);
        i++;
        j++;
      } else if (table[(i + 1) * cols + j] >= table[i * cols + j + 1]) {
        out.push(['del', a[i++]]);
      } else {
        out.push(['ins', b[j++]]);
      }
    }
    while (i < a.length) out.push(['del', a[i++]]);
    while (j < b.length) out.push(['ins', b[j++]]);
    return out;
  }

  function render() {
    before.textContent = current.before;
    mode.textContent = current.mode;
    after.textContent = '';
    if (showDiff) {
      for (const [tag, text] of diff(words(current.before), words(current.after))) {
        const node = document.createElement(tag);
        node.textContent = text;
        after.appendChild(node);
      }
    } else {
      after.textContent = current.after;
    }
    changes.textContent = '';
    for (const change of current.changes) {
      const li = document.createElement('li');
      li.textContent = change;
      changes.appendChild(li);
    }
    for (const button of tabs.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.id === current.id));
    }
    diffToggle.setAttribute('aria-pressed', String(showDiff));
  }

  for (const example of examples) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.id = example.id;
    button.textContent = example.title;
    button.addEventListener('click', () => {
      current = example;
      render();
    });
    tabs.appendChild(button);
  }
  diffToggle.addEventListener('click', () => {
    showDiff = !showDiff;
    render();
  });

  render();
})();
