// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CommentsApi } from '../api/generated/apis/CommentsApi';
import type { CommentDetail } from '../api/generated/models/CommentDetail';
import storyProducts from '../i18n/locales/storyProducts';
import { CommentsPanel } from './CommentsPanel';
import germanUi from '../i18n/locales/de';
import germanFixture from '../../e2e/fixtures/locales/de';

afterEach(cleanup);

function comment(overrides: Partial<CommentDetail>): CommentDetail {
  return {
    author: { id: 'author-1', displayName: 'Lea' },
    authorId: 'author-1',
    body: 'A first comment',
    createdAt: new Date('2026-08-01T10:00:00Z'),
    id: 'comment-1',
    spaceId: 'space-1',
    updatedAt: new Date('2026-08-01T10:00:00Z'),
    version: 1,
    ...overrides,
  };
}

function queryClientWithComments(
  comments: CommentDetail[],
  page: { hasMore?: boolean; nextCursor?: string | null } = {},
): QueryClient {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Number.POSITIVE_INFINITY },
    },
  });
  queryClient.setQueryData(['comments', 'space-1', 'memory', 'memory-1'], {
    pages: [
      {
        items: comments,
        hasMore: page.hasMore ?? false,
        nextCursor: page.nextCursor ?? null,
      },
    ],
    pageParams: [null],
  });
  return queryClient;
}

function renderPanel(
  comments: CommentDetail[],
  page?: { hasMore?: boolean; nextCursor?: string | null },
): string {
  const queryClient = queryClientWithComments(comments, page);
  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <CommentsPanel
        commentsApi={{} as CommentsApi}
        spaceId="space-1"
        parentKind="memory"
        parentId="memory-1"
        currentAccountId="me"
        canComment={true}
        offline={false}
      />
    </QueryClientProvider>,
  );
}

function renderInteractivePanel(
  comments: CommentDetail[],
  overrides: Partial<CommentsApi> = {},
  inlineComposer = false,
) {
  const queryClient = queryClientWithComments(comments);
  return render(
    <QueryClientProvider client={queryClient}>
      <CommentsPanel
        commentsApi={overrides as CommentsApi}
        spaceId="space-1"
        parentKind="memory"
        parentId="memory-1"
        currentAccountId="me"
        canComment={true}
        offline={false}
        inlineComposer={inlineComposer}
      />
      {inlineComposer ? <button type="button">Another task</button> : null}
    </QueryClientProvider>,
  );
}

describe('CommentsPanel', () => {
  it('discloses the detail composer without activating the keyboard on read', async () => {
    const client = queryClientWithComments([]);
    render(
      <QueryClientProvider client={client}>
        <CommentsPanel
          commentsApi={{} as CommentsApi}
          spaceId="space-1"
          parentKind="memory"
          parentId="memory-1"
          currentAccountId="me"
          canComment
          offline={false}
          inlineComposer
        />
      </QueryClientProvider>,
    );
    const input = await screen.findByRole('textbox', {
      name: storyProducts.comments.inputLabel,
    });
    expect(document.activeElement).not.toBe(input);
    expect(
      screen.queryByRole('button', { name: germanUi.common.cancel }),
    ).toBeNull();
  });
  it('keeps the composer away until the comments are known, so it never jumps', async () => {
    let answer: (value: unknown) => void = () => undefined;
    const listMemoryComments = vi.fn(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <CommentsPanel
          commentsApi={{ listMemoryComments } as unknown as CommentsApi}
          spaceId="space-1"
          parentKind="memory"
          parentId="memory-1"
          currentAccountId="me"
          canComment
          offline={false}
          inlineComposer
        />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('status')).toBeTruthy();
    expect(
      screen.queryByRole('textbox', {
        name: storyProducts.comments.inputLabel,
      }),
    ).toBeNull();
    answer({ items: [], nextCursor: null, hasMore: false });
    expect(
      await screen.findByRole('textbox', {
        name: storyProducts.comments.inputLabel,
      }),
    ).toBeTruthy();
  });
  describe('inline comment success focus', () => {
    async function submitInline() {
      let resolve!: (value: CommentDetail) => void;
      const response = new Promise<CommentDetail>((complete) => {
        resolve = complete;
      });
      const createMemoryComment = vi.fn(() => response);
      renderInteractivePanel(
        [],
        {
          createMemoryComment,
          listMemoryComments: vi.fn().mockResolvedValue({
            items: [],
            hasMore: false,
            nextCursor: null,
          }),
        },
        true,
      );
      const user = userEvent.setup();
      const input = screen.getByRole('textbox', {
        name: storyProducts.comments.inputLabel,
      }) as HTMLTextAreaElement;
      expect(document.activeElement).not.toBe(input);
      await user.type(input, 'A thought worth keeping');
      const send = screen.getByRole('button', {
        name: storyProducts.comments.send,
      });
      await user.click(send);
      await waitFor(() => expect(createMemoryComment).toHaveBeenCalledTimes(1));
      return {
        input,
        send,
        user,
        complete: async () => {
          await act(async () =>
            resolve(
              comment({ authorId: 'me', body: 'A thought worth keeping' }),
            ),
          );
        },
      };
    }

    it('returns to the unchanged owned inline field after mouse submission leaves focus on the document', async () => {
      const task = await submitInline();
      // JSDOM retains focus on a newly disabled submit button; reproduce the
      // document focus observed when the browser disables it after a mouse send.
      task.input.focus();
      task.input.blur();
      expect(document.activeElement).toBe(document.body);
      await task.complete();
      await waitFor(() => expect(task.input.value).toBe(''));
      expect(document.activeElement).toBe(task.input);
    });

    it('does not take focus back from another control after a confirmed inline save', async () => {
      const task = await submitInline();
      const other = screen.getByRole('button', { name: 'Another task' });
      await task.user.click(other);
      await task.complete();
      await waitFor(() => expect(task.input.value).toBe(''));
      expect(document.activeElement).toBe(other);
    });

    it('does not clear or focus a newer inline draft when an older response arrives', async () => {
      const task = await submitInline();
      await task.user.clear(task.input);
      await task.user.type(task.input, 'A newer thought');
      task.input.blur();
      expect(document.activeElement).toBe(document.body);
      await task.complete();
      expect(task.input.value).toBe('A newer thought');
      expect(document.activeElement).toBe(document.body);
    });

    it('keeps the existing trigger focus return for a disclosed non-inline composer', async () => {
      renderInteractivePanel([], {
        createMemoryComment: vi
          .fn()
          .mockResolvedValue(comment({ authorId: 'me' })),
        listMemoryComments: vi
          .fn()
          .mockResolvedValue({ items: [], hasMore: false }),
      });
      const user = userEvent.setup();
      await user.click(
        screen.getByRole('button', { name: storyProducts.comments.send }),
      );
      await user.type(screen.getByRole('textbox'), 'A confirmed reply');
      await user.click(
        screen.getByRole('button', { name: storyProducts.comments.send }),
      );
      await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: storyProducts.comments.send }),
      );
    });
  });

  it('offers editing only on the caller’s own comment', () => {
    const html = renderPanel([
      comment({ id: 'own', authorId: 'me', body: 'Mine to fix' }),
      comment({ id: 'partner', authorId: 'them', body: 'Not mine' }),
    ]);

    // #604: editing was previously reachable nowhere in this markup.
    expect(html).toContain('Bearbeiten');
    // Exactly one comment is the caller's own, so exactly one edit button.
    expect(html.match(/comment-edit\b/g)?.length).toBe(1);
  });

  it('never offers editing or deleting a comment that is not the caller’s own', () => {
    const html = renderPanel([comment({ id: 'partner', authorId: 'them' })]);

    expect(html).not.toContain('comment-edit');
    expect(html).not.toContain('comment-delete');
  });

  it('shows the edited marker once updatedAt has moved past createdAt', () => {
    const html = renderPanel([
      comment({
        id: 'own',
        authorId: 'me',
        createdAt: new Date('2026-08-01T10:00:00Z'),
        updatedAt: new Date('2026-08-02T10:00:00Z'),
      }),
    ]);

    expect(html).toContain('bearbeitet');
  });

  it('uses first names without a redundant self marker', () => {
    const html = renderPanel([
      comment({
        id: 'own',
        authorId: 'me',
        author: { id: 'me', displayName: 'Philipp Reis' },
      }),
      comment({
        id: 'partner',
        authorId: 'them',
        author: { id: 'them', displayName: 'Alex Winter' },
      }),
    ]);

    expect(html).toContain('<strong>Philipp</strong>');
    expect(html).toContain('<strong>Alex</strong>');
    expect(html).not.toContain('Philipp Reis');
    expect(html).not.toContain('Alex Winter');
    expect(html).not.toContain(germanFixture.retiredCopy.commentAuthorSelf);
  });

  describe('"Kommentieren" sits at the end of the comment flow (#1015)', () => {
    it('shows the heading with the compose trigger directly below it for zero comments', () => {
      const html = renderPanel([]);

      expect(html).toContain('Kommentare');
      expect(html).toContain('Kommentieren');
      expect(html.indexOf('Kommentare')).toBeLessThan(
        html.indexOf('Kommentieren'),
      );
    });

    it('places a single comment before the compose trigger', () => {
      const html = renderPanel([
        comment({ id: 'only', body: 'Only comment here' }),
      ]);

      expect(html.indexOf('Only comment here')).toBeLessThan(
        html.indexOf('Kommentieren'),
      );
    });

    it('places all comments before the compose trigger for two or more comments', () => {
      const html = renderPanel([
        comment({ id: 'first', body: 'First comment body' }),
        comment({ id: 'second', body: 'Second comment body' }),
      ]);

      expect(html.indexOf('First comment body')).toBeLessThan(
        html.indexOf('Kommentieren'),
      );
      expect(html.indexOf('Second comment body')).toBeLessThan(
        html.indexOf('Kommentieren'),
      );
    });

    it('places the automatic pagination sentinel before the compose trigger when paginated', () => {
      const html = renderPanel(
        [comment({ id: 'only', body: 'Only comment here' })],
        { hasMore: true, nextCursor: 'cursor-2' },
      );

      expect(html.match(/class="auto-load-sentinel"/g)).toHaveLength(1);
      expect(html).not.toContain('Weitere Kommentare laden');
      expect(html.indexOf('class="auto-load-sentinel"')).toBeLessThan(
        html.indexOf('Kommentieren'),
      );
    });

    it('replaces the trigger with the composer on click and restores it on cancel', async () => {
      const user = userEvent.setup();
      renderInteractivePanel([]);

      const trigger = await screen.findByRole('button', {
        name: 'Kommentieren',
      });
      await user.click(trigger);

      expect(screen.getByPlaceholderText('Schreib etwas dazu …')).toBeTruthy();
      // The trigger is gone; only the composer's submit button (same label,
      // different role semantics: type="submit" inside the form) remains.
      expect(
        screen
          .getByRole('button', { name: 'Kommentieren' })
          .getAttribute('type'),
      ).toBe('submit');
      expect(
        screen.getAllByRole('button', { name: 'Kommentieren' }),
      ).toHaveLength(1);

      await user.click(screen.getByRole('button', { name: 'Abbrechen' }));

      expect(
        await screen.findByRole('button', { name: 'Kommentieren' }),
      ).toBeTruthy();
      expect(screen.queryByPlaceholderText('Schreib etwas dazu …')).toBeNull();
    });

    it('submits the composed body through the create mutation', async () => {
      const user = userEvent.setup();
      const createMemoryComment = vi
        .fn()
        .mockResolvedValue(comment({ id: 'new', body: 'A brand new comment' }));
      renderInteractivePanel([], { createMemoryComment });

      await user.click(
        await screen.findByRole('button', { name: 'Kommentieren' }),
      );
      await user.type(
        screen.getByPlaceholderText('Schreib etwas dazu …'),
        'A brand new comment',
      );
      await user.click(screen.getByRole('button', { name: 'Kommentieren' }));

      expect(createMemoryComment).toHaveBeenCalledWith({
        spaceId: 'space-1',
        memoryId: 'memory-1',
        commentCreate: { body: 'A brand new comment' },
        idempotencyKey: expect.any(String),
      });
    });

    it('keeps newer text when an older submitted draft succeeds late', async () => {
      const user = userEvent.setup();
      let resolveCreate!: (value: CommentDetail) => void;
      const createMemoryComment = vi.fn(
        () =>
          new Promise<CommentDetail>((resolve) => {
            resolveCreate = resolve;
          }),
      );
      const listMemoryComments = vi.fn().mockResolvedValue({
        items: [],
        hasMore: false,
        nextCursor: null,
      });
      renderInteractivePanel([], { createMemoryComment, listMemoryComments });

      await user.click(
        await screen.findByRole('button', { name: 'Kommentieren' }),
      );
      const textarea = screen.getByPlaceholderText(
        'Schreib etwas dazu …',
      ) as HTMLTextAreaElement;
      await user.type(textarea, 'Kommentar A');
      await user.click(screen.getByRole('button', { name: 'Kommentieren' }));
      await waitFor(() => expect(createMemoryComment).toHaveBeenCalledTimes(1));

      await user.clear(textarea);
      await user.type(textarea, 'Kommentar B');
      resolveCreate(comment({ id: 'new-a', body: 'Kommentar A' }));

      await waitFor(() => expect(textarea.value).toBe('Kommentar B'));
      expect(screen.getByPlaceholderText('Schreib etwas dazu …')).toBeTruthy();
      await waitFor(() =>
        expect(
          screen.getByRole<HTMLButtonElement>('button', {
            name: 'Kommentieren',
          }).disabled,
        ).toBe(false),
      );
      expect(createMemoryComment).toHaveBeenCalledTimes(1);
    });

    it('keeps a newer draft even when its text matches the submitted value', async () => {
      const user = userEvent.setup();
      let resolveCreate!: (value: CommentDetail) => void;
      const createMemoryComment = vi.fn(
        () =>
          new Promise<CommentDetail>((resolve) => {
            resolveCreate = resolve;
          }),
      );
      renderInteractivePanel([], { createMemoryComment });

      await user.click(
        await screen.findByRole('button', { name: 'Kommentieren' }),
      );
      const textarea = screen.getByPlaceholderText(
        'Schreib etwas dazu …',
      ) as HTMLTextAreaElement;
      await user.type(textarea, 'Same words');
      await user.click(screen.getByRole('button', { name: 'Kommentieren' }));
      await waitFor(() => expect(createMemoryComment).toHaveBeenCalledTimes(1));

      await user.clear(textarea);
      await user.type(textarea, 'Same words');
      resolveCreate(comment({ id: 'new-a', body: 'Same words' }));

      await waitFor(() => expect(textarea.value).toBe('Same words'));
      expect(screen.getByPlaceholderText('Schreib etwas dazu …')).toBeTruthy();
      expect(createMemoryComment).toHaveBeenCalledTimes(1);
    });

    it('retains the current draft when comment creation fails', async () => {
      const user = userEvent.setup();
      let rejectCreate!: (reason?: unknown) => void;
      const createMemoryComment = vi.fn(
        () =>
          new Promise<CommentDetail>((_resolve, reject) => {
            rejectCreate = reject;
          }),
      );
      renderInteractivePanel([], { createMemoryComment });

      await user.click(
        await screen.findByRole('button', { name: 'Kommentieren' }),
      );
      const textarea = screen.getByPlaceholderText(
        'Schreib etwas dazu …',
      ) as HTMLTextAreaElement;
      await user.type(textarea, 'Keep this draft');
      await user.click(screen.getByRole('button', { name: 'Kommentieren' }));
      await waitFor(() => expect(createMemoryComment).toHaveBeenCalledTimes(1));

      rejectCreate(new Error('network failure'));

      await waitFor(() =>
        expect(
          screen.getByRole<HTMLButtonElement>('button', {
            name: 'Kommentieren',
          }).disabled,
        ).toBe(false),
      );
      expect(textarea.value).toBe('Keep this draft');
      expect(screen.getByPlaceholderText('Schreib etwas dazu …')).toBeTruthy();
    });

    it('reuses the request identity when an identical retry reconciles an unknown outcome', async () => {
      const user = userEvent.setup();
      const createMemoryComment = vi
        .fn()
        .mockRejectedValueOnce(new Error('response lost'))
        .mockResolvedValueOnce(comment({ id: 'reconciled' }));
      const listMemoryComments = vi.fn().mockResolvedValue({
        items: [],
        hasMore: false,
        nextCursor: null,
      });
      renderInteractivePanel([], { createMemoryComment, listMemoryComments });

      await user.click(
        await screen.findByRole('button', { name: 'Kommentieren' }),
      );
      await user.type(
        screen.getByPlaceholderText('Schreib etwas dazu …'),
        'Maybe already saved',
      );
      await user.click(screen.getByRole('button', { name: 'Kommentieren' }));
      await waitFor(() => expect(createMemoryComment).toHaveBeenCalledTimes(1));
      await waitFor(() =>
        expect(
          screen.getByRole<HTMLButtonElement>('button', {
            name: 'Kommentieren',
          }).disabled,
        ).toBe(false),
      );

      await user.click(screen.getByRole('button', { name: 'Kommentieren' }));
      await waitFor(() => expect(createMemoryComment).toHaveBeenCalledTimes(2));

      expect(createMemoryComment.mock.calls[1]?.[0].idempotencyKey).toBe(
        createMemoryComment.mock.calls[0]?.[0].idempotencyKey,
      );
    });
  });

  describe('comment overflow menu copy (#1015)', () => {
    it('offers the shortened "Löschen" label instead of "Eigenen Kommentar löschen"', () => {
      const html = renderPanel([
        comment({ id: 'own', authorId: 'me', body: 'Mine to remove' }),
      ]);

      expect(html).toContain('Bearbeiten');
      expect(html).toContain('Löschen');
      expect(html).not.toContain('Eigenen Kommentar löschen');
    });
  });
});
