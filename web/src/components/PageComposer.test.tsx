// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n';
import { ComposerMoreTools } from './PageComposer';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

function renderMore(props: { disabled?: boolean } = {}) {
  const onTool = vi.fn();
  render(
    <ComposerMoreTools {...props}>
      <button type="button" onClick={onTool}>
        rare-tool
      </button>
      <span>tool-note</span>
    </ComposerMoreTools>,
  );
  const trigger = screen.getByRole('button', {
    name: i18n.t('composer.more'),
  });
  return { onTool, trigger };
}

describe('ComposerMoreTools', () => {
  it('keeps the rarer tools in a sheet that "Add more" opens', async () => {
    const { trigger } = renderMore();
    expect(screen.queryByRole('button', { name: 'rare-tool' })).toBeNull();
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(trigger);
    const sheet = await screen.findByRole('dialog', {
      name: i18n.t('composer.more'),
    });
    expect(
      sheet.contains(screen.getByRole('button', { name: 'rare-tool' })),
    ).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
  });

  it('runs the chosen tool, then gives way to it', async () => {
    const { onTool, trigger } = renderMore();
    fireEvent.click(trigger);
    // A click beside the tools keeps the sheet open.
    fireEvent.click(await screen.findByText('tool-note'));
    expect(screen.getByRole('dialog')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'rare-tool' }));
    expect(onTool).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('does not open while the composer is busy', () => {
    const { trigger } = renderMore({ disabled: true });
    fireEvent.click(trigger);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
