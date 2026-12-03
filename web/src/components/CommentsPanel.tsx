import {
  type QueryClient,
  type QueryKey,
  useInfiniteQuery,
  useIsMutating,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import type { FormEvent } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type {
  CommentsApi,
  DeleteCommentRequest,
} from '../api/generated/apis/CommentsApi';
import type { LinkPreviewsApi } from '../api/generated/apis/LinkPreviewsApi';
import type { CommentDetail } from '../api/generated/models/CommentDetail';
import { authorFirstName } from '../client/authorPresentation';
import {
  type CommentParentKind,
  commentPresenceQueryKey,
  commentsQueryKey,
  listCommentsPage,
} from '../client/commentQueries';
import { assertOnlineWrite } from '../client/connectivity';
import {
  type CreateRequestAttempt,
  submitCreateRequest,
} from '../client/createRequestIdentity';
import {
  ClientProblemError,
  clientProblemKind,
  normalizeClientError,
} from '../client/problemDetails';
import {
  captureAuthorizedQuery,
  captureQueryIdentity,
} from '../client/queryIdentity';
import { useEditorHistoryEntry } from '../client/useEditorHistoryEntry';
import { useTaskActivation } from '../client/useTaskActivation';
import { resolvedLocale, useTranslation } from '../i18n';
import { AuthoredText } from './AuthoredText';
import { AutoLoadMore } from './AutoLoadMore';
import { CommentEditor } from './CommentEditor';
import { ProblemState } from './ProblemState';

interface CommentCreateSnapshot {
  readonly spaceId: string;
  readonly parentKind: CommentParentKind;
  readonly parentId: string;
  readonly commentCreate: { readonly body: string };
}

/** A write can refresh its original read, but never another or denied lifetime. */
function captureCommentRefresh(client: QueryClient, key: QueryKey) {
  const ownsQuery = captureQueryIdentity(client, key);
  const isCurrent = () =>
    ownsQuery() &&
    !['unauthorized', 'permission', 'notFound'].includes(
      clientProblemKind(client.getQueryState(key)?.error),
    );
  return {
    isCurrent,
    async refresh(ownsParent: () => boolean = isCurrent) {
      if (!isCurrent() || !ownsParent()) return;
      await client.cancelQueries({ queryKey: key, exact: true });
      if (isCurrent() && ownsParent())
        await client.invalidateQueries({ queryKey: key, exact: true });
    },
  };
}

interface CommentCreateSubmission {
  readonly api: CommentsApi;
  readonly snapshot: CommentCreateSnapshot;
  readonly draftSnapshot: string;
  readonly draftRevision: number;
  readonly ownsTask: () => boolean;
  readonly comments: ReturnType<typeof captureCommentRefresh>;
  readonly presence: ReturnType<typeof captureCommentRefresh>;
  readonly attempt: {
    current: CreateRequestAttempt<CommentCreateSnapshot> | null;
  };
}

interface CommentDeleteSubmission {
  readonly api: CommentsApi;
  readonly request: Readonly<DeleteCommentRequest>;
  readonly ownsTask: () => boolean;
  readonly isCurrent: () => boolean;
  readonly comments: ReturnType<typeof captureCommentRefresh>;
  readonly presence: ReturnType<typeof captureCommentRefresh>;
}

function createComment(
  commentsApi: CommentsApi,
  snapshot: CommentCreateSnapshot,
  idempotencyKey: string,
) {
  const { spaceId, parentId, commentCreate } = snapshot;
  switch (snapshot.parentKind) {
    case 'plan':
      return commentsApi.createPlanComment({
        spaceId,
        planId: parentId,
        commentCreate,
        idempotencyKey,
      });
    case 'memory':
      return commentsApi.createMemoryComment({
        spaceId,
        memoryId: parentId,
        commentCreate,
        idempotencyKey,
      });
    case 'heartMoment':
      return commentsApi.createHeartMomentComment({
        spaceId,
        heartMomentId: parentId,
        commentCreate,
        idempotencyKey,
      });
    case 'milestone':
      return commentsApi.createMilestoneComment({
        spaceId,
        milestoneId: parentId,
        commentCreate,
        idempotencyKey,
      });
  }
}

function commentTimestamp(value: Date): string {
  return new Intl.DateTimeFormat(resolvedLocale(), {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(value);
}

interface CommentsPanelProps {
  commentsApi: CommentsApi;
  spaceId: string;
  parentKind: CommentParentKind;
  parentId: string;
  currentAccountId: string;
  canComment: boolean;
  /** The parent is only shown: comments can be read, not written or changed. */
  readOnly?: boolean;
  offline: boolean;
  triggerContainer?: HTMLElement | null;
  labelledComposer?: boolean;
  inlineComposer?: boolean;
  linkPreviewsApi?: LinkPreviewsApi;
}

export function CommentsPanel(props: CommentsPanelProps) {
  return (
    <CommentsPanelContent
      key={JSON.stringify([
        props.currentAccountId,
        props.spaceId,
        props.parentKind,
        props.parentId,
      ])}
      {...props}
    />
  );
}

function CommentsPanelContent({
  commentsApi,
  spaceId,
  parentKind,
  parentId,
  currentAccountId,
  canComment,
  readOnly = false,
  offline,
  triggerContainer,
  labelledComposer = false,
  inlineComposer = false,
  linkPreviewsApi,
}: CommentsPanelProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const commentActionRefs = useRef(new Map<string, HTMLElement>());
  // An open comment menu owns a history entry so system Back closes it
  // instead of leaving the page.
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const openMenuIdRef = useRef(openMenuId);
  openMenuIdRef.current = openMenuId;
  const closeOpenMenu = useCallback(() => {
    const current = openMenuIdRef.current;
    const menu = current
      ? commentActionRefs.current.get(current)?.closest('details')
      : null;
    if (menu) menu.open = false;
    setOpenMenuId(null);
  }, []);
  useEditorHistoryEntry({
    isActive: openMenuId !== null,
    isDirty: false,
    onClose: closeOpenMenu,
    onDiscardRequested: closeOpenMenu,
  });
  // A menu that unmounts while open (editing, a deleted comment, going
  // offline) gets no toggle event; release its history entry with it.
  useEffect(() => {
    if (openMenuId && !commentActionRefs.current.get(openMenuId)?.isConnected)
      setOpenMenuId(null);
  });
  const previousEditingId = useRef<string | null>(null);
  useEffect(() => {
    if (previousEditingId.current && !editingId)
      commentActionRefs.current.get(previousEditingId.current)?.focus();
    previousEditingId.current = editingId;
  }, [editingId]);
  const [requestedComposerOpen, setComposerOpen] = useState(false);
  const composerOpen = inlineComposer || requestedComposerOpen;
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const wasComposerOpen = useRef(false);
  useEffect(() => {
    if (composerOpen && !inlineComposer) inputRef.current?.focus();
    else if (wasComposerOpen.current)
      triggerRef.current?.focus({ preventScroll: true });
    wasComposerOpen.current = composerOpen;
  }, [composerOpen, inlineComposer]);
  const [commentDraft, setCommentDraft] = useState('');
  const commentDraftRef = useRef('');
  const commentDraftRevisionRef = useRef(0);
  const createAttemptRef =
    useRef<CreateRequestAttempt<CommentCreateSnapshot> | null>(null);
  const captureCreateOwnership = useTaskActivation(
    composerOpen && canComment && !offline,
  );
  const createKey = [
    'comment-create',
    currentAccountId,
    spaceId,
    parentKind,
    parentId,
  ];
  const creating = useIsMutating({ mutationKey: createKey, exact: true }) > 0;
  const deleteKey = [
    'comment-delete',
    currentAccountId,
    spaceId,
    parentKind,
    parentId,
  ];
  const deleting = useIsMutating({ mutationKey: deleteKey, exact: true }) > 0;
  const captureDeleteOwnership = useTaskActivation(!offline);
  const queryKey = commentsQueryKey(spaceId, parentKind, parentId);
  const presenceKey = commentPresenceQueryKey(spaceId, parentKind, parentId);
  const commentsQuery = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) =>
      listCommentsPage(commentsApi, parentKind, spaceId, parentId, pageParam),
    enabled: !offline,
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) =>
      lastPage.hasMore && lastPage.nextCursor ? lastPage.nextCursor : undefined,
    retry: false,
  });

  const createMutation = useMutation({
    mutationKey: createKey,
    networkMode: 'always',
    retry: false,
    mutationFn: async (submission: CommentCreateSubmission) => {
      if (!submission.ownsTask() || !submission.comments.isCurrent())
        throw new ClientProblemError('permission');
      assertOnlineWrite();
      return submitCreateRequest({
        previousAttempt: submission.attempt.current,
        snapshot: submission.snapshot,
        rememberAttempt: (attempt) => {
          submission.attempt.current = attempt;
        },
        request: (idempotencyKey) =>
          createComment(submission.api, submission.snapshot, idempotencyKey),
      });
    },
    onSuccess: async (_comment, submission) => {
      if (!submission.comments.isCurrent()) return;
      await Promise.all([
        submission.comments.refresh(),
        submission.presence.refresh(submission.comments.isCurrent),
      ]);
      if (
        submission.ownsTask() &&
        submission.comments.isCurrent() &&
        commentDraftRevisionRef.current === submission.draftRevision &&
        commentDraftRef.current === submission.draftSnapshot
      ) {
        commentDraftRef.current = '';
        setCommentDraft('');
        setComposerOpen(false);
        const input = inputRef.current;
        const activeElement = document.activeElement;
        if (
          inlineComposer &&
          input?.isConnected &&
          (activeElement === document.body ||
            activeElement === document.documentElement ||
            input.form?.contains(activeElement))
        )
          input.focus({ preventScroll: true });
      }
    },
  });

  const deleteMutation = useMutation({
    mutationKey: deleteKey,
    networkMode: 'always',
    retry: false,
    mutationFn: async (submission: CommentDeleteSubmission) => {
      try {
        if (!submission.ownsTask() || !submission.isCurrent())
          throw new ClientProblemError('permission');
        assertOnlineWrite();
        await submission.api.deleteComment(submission.request);
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    onSuccess: async (_result, submission) => {
      if (!submission.isCurrent()) return;
      await Promise.all([
        submission.comments.refresh(submission.isCurrent),
        submission.presence.refresh(submission.isCurrent),
      ]);
    },
  });

  function removeComment(comment: CommentDetail) {
    if (queryClient.isMutating({ mutationKey: deleteKey, exact: true })) return;
    deleteMutation.mutate({
      api: commentsApi,
      request: {
        spaceId,
        commentId: comment.id,
        ifMatch: String(comment.version),
      },
      ownsTask: captureDeleteOwnership(),
      isCurrent: captureAuthorizedQuery(queryClient, queryKey),
      comments: captureCommentRefresh(queryClient, queryKey),
      presence: captureCommentRefresh(queryClient, presenceKey),
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const draftSnapshot = commentDraftRef.current;
    const draftRevision = commentDraftRevisionRef.current;
    const body = draftSnapshot.trim();
    if (
      !body ||
      queryClient.isMutating({ mutationKey: createKey, exact: true })
    )
      return;
    createMutation.mutate({
      api: commentsApi,
      snapshot: { spaceId, parentKind, parentId, commentCreate: { body } },
      draftSnapshot,
      draftRevision,
      ownsTask: captureCreateOwnership(),
      comments: captureCommentRefresh(queryClient, queryKey),
      presence: captureCommentRefresh(queryClient, presenceKey),
      attempt: createAttemptRef,
    });
  }

  const comments = (
    commentsQuery.data?.pages.flatMap((page) => page.items) ?? []
  ).sort(
    (a, b) =>
      a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
  );
  const canReadComments =
    commentsQuery.data !== undefined &&
    !['unauthorized', 'permission', 'notFound'].includes(
      clientProblemKind(commentsQuery.error),
    );
  const headingId = `${parentKind}-comments-heading`;
  const formId = `${parentKind}-${parentId}-comment-form`;
  const trigger =
    canComment &&
    !offline &&
    (!composerOpen || (inlineComposer && triggerContainer)) ? (
      <button
        ref={triggerRef}
        type="button"
        className={`comment-compose-trigger ${triggerContainer ? 'media-overlay' : 'tertiary'}${labelledComposer ? ' comment-compose-trigger-labelled' : ''}`}
        aria-controls={formId}
        aria-expanded={composerOpen}
        aria-label={t(
          labelledComposer || inlineComposer
            ? 'comments.write'
            : 'comments.send',
        )}
        title={t(
          labelledComposer || inlineComposer
            ? 'comments.write'
            : 'comments.send',
        )}
        onClick={() => {
          if (inlineComposer) inputRef.current?.focus();
          else setComposerOpen(true);
        }}
      >
        <svg
          className="inline-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z" />
        </svg>
        {labelledComposer ? <span>{t('comments.write')}</span> : null}
      </button>
    ) : null;

  return (
    <section
      className="comments-panel comments-panel-compact"
      aria-labelledby={headingId}
    >
      <div className="comments-compact-head">
        <h2
          id={headingId}
          className={
            comments.length === 0 && !labelledComposer
              ? 'sr-only'
              : 'comments-compact-heading'
          }
        >
          {t('comments.heading')}
        </h2>
      </div>

      {offline ? (
        <p className="muted" role="status">
          {t('comments.offline')}
        </p>
      ) : commentsQuery.isLoading ? (
        // One quiet line, the height of the empty line it usually becomes.
        <p className="muted" role="status">
          {t('comments.loading')}
        </p>
      ) : commentsQuery.error && !canReadComments ? (
        <ProblemState
          error={commentsQuery.error}
          onRetry={() => void commentsQuery.refetch()}
        />
      ) : comments.length === 0 ? (
        labelledComposer ? (
          <p className="muted">{t('comments.planEmpty')}</p>
        ) : null
      ) : (
        <ol className="comment-list">
          {comments.map((comment) => {
            const edited =
              comment.updatedAt.getTime() !== comment.createdAt.getTime();
            const own = !readOnly && comment.authorId === currentAccountId;
            return (
              <li key={comment.id} className="comment-card">
                <div className="comment-head">
                  <span className="comment-author">
                    <strong>{authorFirstName(comment.author)}</strong>
                  </span>
                  <span>
                    <time dateTime={comment.createdAt.toISOString()}>
                      {commentTimestamp(comment.createdAt)}
                    </time>
                    {edited ? ` · ${t('comments.edited')}` : ''}
                  </span>
                  {own && !offline && editingId !== comment.id ? (
                    <details
                      className="comment-menu"
                      onToggle={(event) => {
                        const open = event.currentTarget.open;
                        setOpenMenuId((current) =>
                          open
                            ? comment.id
                            : current === comment.id
                              ? null
                              : current,
                        );
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                          event.preventDefault();
                          event.currentTarget.open = false;
                          event.currentTarget.querySelector('summary')?.focus();
                        }
                      }}
                      onBlur={(event) => {
                        if (
                          !event.currentTarget.contains(
                            event.relatedTarget as Node | null,
                          )
                        )
                          event.currentTarget.open = false;
                      }}
                    >
                      <summary
                        ref={(element) => {
                          if (element)
                            commentActionRefs.current.set(comment.id, element);
                          else commentActionRefs.current.delete(comment.id);
                        }}
                        className="comment-menu-trigger"
                        aria-label={t('comments.moreActions')}
                        title={t('comments.moreActions')}
                      >
                        <svg
                          className="inline-icon"
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <circle cx="12" cy="12" r="1.5" />
                          <circle cx="19" cy="12" r="1.5" />
                          <circle cx="5" cy="12" r="1.5" />
                        </svg>
                      </summary>
                      <div className="comment-menu-dropdown">
                        <button
                          type="button"
                          className="comment-menu-item comment-edit"
                          onClick={(event) => {
                            event.currentTarget
                              .closest('details')
                              ?.removeAttribute('open');
                            // The menu unmounts while editing, before its
                            // toggle event, so release its entry here.
                            setOpenMenuId(null);
                            setEditingId(comment.id);
                          }}
                        >
                          {t('common.edit')}
                        </button>
                        <button
                          type="button"
                          className="comment-menu-item comment-delete comment-menu-item-danger"
                          onClick={(e) => {
                            const details = (e.target as HTMLElement).closest(
                              'details',
                            );
                            if (details) details.open = false;
                            setOpenMenuId(null);
                            removeComment(comment);
                          }}
                          disabled={deleting}
                        >
                          {t('common.delete')}
                        </button>
                      </div>
                    </details>
                  ) : null}
                </div>
                {own && editingId === comment.id ? (
                  <CommentEditor
                    key={comment.id}
                    comment={comment}
                    commentsApi={commentsApi}
                    spaceId={spaceId}
                    parentKind={parentKind}
                    parentId={parentId}
                    currentAccountId={currentAccountId}
                    onClose={() => setEditingId(null)}
                  />
                ) : (
                  <>
                    <AuthoredText
                      text={comment.body}
                      previewApi={linkPreviewsApi}
                      spaceId={spaceId}
                      scope={JSON.stringify([
                        currentAccountId,
                        parentKind,
                        parentId,
                        comment.id,
                      ])}
                      offline={offline}
                    />
                  </>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {!offline && commentsQuery.error && canReadComments ? (
        <ProblemState
          error={commentsQuery.error}
          onRetry={() => void commentsQuery.refetch()}
        />
      ) : null}

      {commentsQuery.hasNextPage ? (
        <AutoLoadMore
          query={commentsQuery}
          className="secondary"
          blocked={commentsQuery.isFetchingNextPage}
        >
          {commentsQuery.isFetchingNextPage
            ? t('comments.loadingMore')
            : t('comments.loadMore')}
        </AutoLoadMore>
      ) : null}

      {triggerContainer ? createPortal(trigger, triggerContainer) : trigger}

      {/* The form follows the comments: shown under a loading state it
          jumped when the comments arrived, often right as it was tapped. */}
      {canComment && !offline && composerOpen && !commentsQuery.isLoading ? (
        <form
          id={formId}
          className="comment-form comment-form-compact"
          onSubmit={submit}
        >
          <label
            className={inlineComposer ? undefined : 'sr-only'}
            htmlFor={`${parentKind}-${parentId}-comment`}
          >
            {t('comments.inputLabel')}
          </label>
          <textarea
            ref={inputRef}
            id={`${parentKind}-${parentId}-comment`}
            name="comment"
            rows={2}
            maxLength={2000}
            required
            placeholder={t('comments.placeholder')}
            value={commentDraft}
            onChange={(event) => {
              commentDraftRevisionRef.current += 1;
              commentDraftRef.current = event.currentTarget.value;
              setCommentDraft(event.currentTarget.value);
            }}
          />
          <div className="comment-compose-actions">
            <button type="submit" disabled={creating}>
              {creating ? t('comments.sending') : t('comments.send')}
            </button>
            <button
              type="button"
              hidden={inlineComposer}
              className="tertiary"
              onClick={() => {
                createMutation.reset();
                commentDraftRef.current = '';
                setCommentDraft('');
                setComposerOpen(false);
              }}
              disabled={creating}
            >
              {t('common.cancel')}
            </button>
          </div>
        </form>
      ) : null}

      {createMutation.error &&
      createMutation.variables?.ownsTask() &&
      createMutation.variables.comments.isCurrent() ? (
        <ProblemState error={createMutation.error} />
      ) : null}
      {deleteMutation.error &&
      deleteMutation.variables?.ownsTask() &&
      deleteMutation.variables.isCurrent() ? (
        <ProblemState error={deleteMutation.error} />
      ) : null}
    </section>
  );
}
