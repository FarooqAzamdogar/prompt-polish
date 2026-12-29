import { describe, expect, it, vi } from 'vitest';
import type { CancellationToken, LanguageModelTool } from 'vscode';
import { registerPolishTool } from '../../src/chat/tool';
import { MAX_INPUT_CHARS } from '../../src/core/rewrite';
import type { Provider } from '../../src/core/types';
import { OfflineProvider } from '../../src/providers/offline';

type Input = { prompt: string; mode?: string };
const registerTool = vi.hoisted(() => vi.fn((_name: string, _tool: LanguageModelTool<Input>) => ({ dispose: vi.fn() })));

vi.mock('vscode', () => ({
  lm: { registerTool },
  MarkdownString: class { constructor(readonly value: string) {} },
  LanguageModelTextPart: class { constructor(readonly value: string) {} },
  LanguageModelToolResult: class { constructor(readonly content: unknown[]) {} },
}));

function start(provider: Provider) {
  registerTool.mockClear();
  const resolve = vi.fn(() => Promise.resolve(provider));
  registerPolishTool(resolve, () => 'improve');
  const [[, tool]] = registerTool.mock.calls;
  const dispose = vi.fn();
  let cancelled = false;
  let cancelListener: (() => void) | undefined;
  const token: CancellationToken = {
    get isCancellationRequested() { return cancelled; },
    onCancellationRequested(listener) {
      cancelListener = () => listener(undefined);
      return { dispose };
    },
  };
  return {
    resolve,
    dispose,
    cancel() {
      cancelled = true;
      cancelListener?.();
    },
    prepare: (input: Input) => tool.prepareInvocation?.({ input }, token),
    invoke: (input: Input) => Promise.resolve(tool.invoke({ input, toolInvocationToken: undefined }, token)),
  };
}

const reply = { status: 'complete' as const, text: JSON.stringify({ improvedPrompt: 'Review the tests.', changes: [] }) };

function model(id: Provider['id'] = 'openai', local = false) {
  const rewrite = vi.fn<Provider['rewrite']>().mockResolvedValue(reply);
  return { id, label: 'Test model', local, rewrite };
}

const value = 'synthetic' + '789123';
const flagged = { prompt: `Review this draft with password=${value}` };
const clean = { prompt: 'Review the tests.', mode: 'fix' };

describe('VS Code chat tool', () => {
  it.each([
    ['anthropic', false],
    ['openai', false],
    ['openai', true],
    ['vscode-lm', false],
    ['offline', true], // A model cannot opt out of the check just by claiming to be offline.
  ] as const)('blocks credentials before %s (local %s) without repeating a hint', async (id, local) => {
    const provider = model(id, local);
    const tool = start(provider);
    const approval = await tool.prepare(flagged);
    expect(approval?.confirmationMessages).toBeDefined();
    expect(JSON.stringify(approval)).not.toContain(value.slice(0, 4));
    expect(tool.resolve).not.toHaveBeenCalled();
    const attempt = tool.invoke(flagged);
    await expect(attempt).rejects.toThrow(/credential.*PromptPolish sidebar/i);
    await expect(attempt).rejects.not.toThrow(value.slice(0, 4));
    expect(tool.resolve).not.toHaveBeenCalled();
    expect(provider.rewrite).not.toHaveBeenCalled();
    expect(tool.dispose).toHaveBeenCalledOnce();
  });

  it('does not echo a credential back to the requesting chat even with the built-in engine', async () => {
    const tool = start(new OfflineProvider(() => []));
    await expect(tool.invoke(flagged)).rejects.toThrow(/credential.*PromptPolish sidebar/i);
    expect(tool.resolve).not.toHaveBeenCalled();
  });

  it('does not forward credentials from an optional model reply back to chat', async () => {
    const provider = model();
    provider.rewrite.mockResolvedValueOnce({ status: 'complete', text: JSON.stringify({ improvedPrompt: flagged.prompt, changes: [] }) });
    const tool = start(provider);
    const attempt = tool.invoke(clean);
    await expect(attempt).rejects.toThrow(/credential/i);
    await expect(attempt).rejects.not.toThrow(value);
  });

  it('keeps optional model error details and causes out of chat', async () => {
    const provider = model();
    provider.rewrite.mockRejectedValueOnce(new Error('Private request details ' + flagged.prompt));
    const attempt = start(provider).invoke(clean);
    await expect(attempt).rejects.toThrow(/Check the provider/);
    await expect(attempt).rejects.not.toThrow(/Private request|synthetic/);
    await expect(attempt).rejects.not.toHaveProperty('cause');
  });

  it('screens proposed change descriptions in addition to the main text', async () => {
    const provider = model();
    provider.rewrite.mockResolvedValueOnce({ status: 'complete', text: JSON.stringify({ improvedPrompt: clean.prompt, changes: [flagged.prompt] }) });
    await expect(start(provider).invoke(clean)).rejects.toThrow(/credential/i);
  });

  it('allows the built-in engine to edit locally', async () => {
    const provider = new OfflineProvider(() => []);
    const rewrite = vi.spyOn(provider, 'rewrite');
    const tool = start(provider);
    await expect(tool.invoke(clean)).resolves.toMatchObject({ content: [{ value: expect.stringContaining('Improved prompt') }] });
    expect(rewrite).toHaveBeenCalledOnce();
  });

  it('keeps the approval and returns a clean rewrite to chat', async () => {
    const provider = model();
    const tool = start(provider);
    const approval = await tool.prepare(clean);
    expect(approval?.confirmationMessages?.title).toContain('PromptPolish');
    expect(JSON.stringify(approval)).toContain('Fix only');
    expect(JSON.stringify(approval)).toContain('back to chat');
    await expect(tool.invoke(clean)).resolves.toMatchObject({ content: [{ value: expect.stringContaining(clean.prompt) }] });
    expect(tool.resolve).toHaveBeenCalledExactlyOnceWith('fix');
    expect(provider.rewrite).toHaveBeenCalledOnce();
    expect(tool.dispose).toHaveBeenCalledOnce();
  });

  it('applies the size bound before provider selection and checks the last characters of an allowed prompt', async () => {
    const provider = model();
    const tool = start(provider);
    const prompt = flagged.prompt.padStart(MAX_INPUT_CHARS);
    await expect(tool.invoke({ prompt: ' ' + prompt })).rejects.toThrow('60,000');
    expect(tool.resolve).not.toHaveBeenCalled();
    await expect(tool.invoke({ prompt })).rejects.toThrow(/credential/i);
    expect(provider.rewrite).not.toHaveBeenCalled();
  });

  it('does not start a rewrite if cancelled before or during provider selection', async () => {
    const provider = model();
    const before = start(provider);
    before.cancel();
    await expect(before.invoke(clean)).rejects.toThrow(/cancelled/i);
    expect(before.resolve).not.toHaveBeenCalled();
    const during = start(provider);
    const attempt = during.invoke(clean);
    during.cancel();
    await expect(attempt).rejects.toThrow(/cancelled/i);
    expect(provider.rewrite).not.toHaveBeenCalled();
    expect(during.dispose).toHaveBeenCalledOnce();
  });

  it('forwards cancellation to a running model and discards its late reply', async () => {
    const provider = model();
    const tool = start(provider);
    provider.rewrite.mockImplementationOnce(() => {
      tool.cancel();
      return Promise.resolve(reply);
    });
    await expect(tool.invoke(clean)).rejects.toThrow(/cancelled/i);
    expect(provider.rewrite.mock.calls[0][0].signal?.aborted).toBe(true);
    expect(tool.dispose).toHaveBeenCalledOnce();
  });
});
