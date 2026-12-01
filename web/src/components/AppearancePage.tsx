import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { APPEARANCE_PARTLY_APPLIED } from '../client/appearanceDraft';
import { useReturnTo } from '../client/historyEntries';
import {
  ClientProblemError,
  clientProblemKind,
} from '../client/problemDetails';
import { proPaywallPath } from '../client/routes';
import type { AppearanceDraft } from '../client/useAppearanceDraft';
import { settleEditorHistory } from '../client/useEditorHistoryEntry';
import { useTaskEditorLifecycle } from '../client/useTaskEditorLifecycle';
import { useTranslation } from '../i18n';
import { haptic } from '../motion/haptics';
import { PageHeader } from './PageHeader';
import { ShortTaskSheet, type ShortTaskSheetHandle } from './ShortTaskSheet';
import { TaskBackButton } from './TaskBackButton';
import './AppearancePages.css';

function errorKey(error: unknown): string {
  if (error instanceof ClientProblemError) {
    if (error.code === 'PREMIUM_ENTITLEMENT_REQUIRED')
      return 'appearancePages.denied';
    if (error.code === APPEARANCE_PARTLY_APPLIED)
      return 'appearancePages.partly';
  }
  const kind = clientProblemKind(error);
  if (kind === 'offline') return 'appearancePages.offline';
  if (kind === 'conflict') return 'appearancePages.conflict';
  return 'appearancePages.saveError';
}

/** Links that leave the page: tab bar, header, anything outside of it. */
function leavingLink(event: MouseEvent, page: HTMLElement | null) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    !(event.target instanceof Element)
  )
    return null;
  const link = event.target.closest<HTMLAnchorElement>('a[href]');
  if (!link || link.target === '_blank') return null;
  if (link.origin !== window.location.origin) return null;
  // A jump within the page, such as the skip link.
  if (link.pathname === window.location.pathname && link.hash) return null;
  if (page?.contains(link) && !link.hasAttribute('data-leaves-page'))
    return null;
  return `${link.pathname}${link.search}${link.hash}`;
}

/**
 * One appearance page: its content over one draft and one footer action. With
 * unapplied changes, device Back, the header Back and every link out of the
 * page ask the same question. The way to Pro is not a leave: the draft stays.
 */
export function AppearancePage({
  model,
  title,
  description,
  eyebrow,
  parent,
  preview,
  kept,
  children,
}: {
  model: AppearanceDraft;
  title: string;
  description?: string;
  eyebrow?: string;
  parent: string;
  preview?: ReactNode;
  /** A line above the action, such as the own choices a design keeps. */
  kept?: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const returnTo = useReturnTo();
  const page = useRef<HTMLDivElement>(null);
  const sheet = useRef<ShortTaskSheetHandle>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const [asking, setAsking] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // Where the question leads; closing its sheet would forget it.
  const destination = useRef<(() => void) | undefined>(undefined);
  const dirty = model.changed.length > 0;
  const saving = model.status === 'saving';
  const saved = model.status === 'saved' && !dirty;
  const announcement = useRef<HTMLDivElement>(null);
  // The action disappears once applied: its focus goes on to the confirmation.
  useEffect(() => {
    if (saved && document.activeElement === document.body)
      announcement.current?.focus({ preventScroll: true });
  }, [saved]);
  const lifecycle = useTaskEditorLifecycle({
    isActive: dirty || asking || leaving,
    isDirty: dirty,
    isCloseBlocked: saving,
    onClose: () => returnTo(parent),
  });
  const { requestClose, showDiscardConfirm, keepEditing, closeConfirmed } =
    lifecycle;

  // A layout effect: the page that follows must not lose its first tap to this.
  useLayoutEffect(() => {
    if (!dirty) return;
    const onClick = (event: MouseEvent) => {
      const target = leavingLink(event, page.current);
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      // Refused while saving: then nothing is asked and nothing is remembered.
      if (saving) return;
      destination.current = () => navigate(target);
      requestClose(destination.current);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [dirty, navigate, requestClose, saving]);

  // The entry of the open question stays until the page is really left.
  useEffect(() => setAsking(showDiscardConfirm), [showDiscardConfirm]);

  const blocked = model.needsPro && model.pro === false;
  const unknownPro = model.needsPro && model.pro === undefined;

  async function apply() {
    if (await model.apply()) haptic('success');
  }

  const action = blocked ? (
    <button
      type="button"
      onClick={() => {
        // Not a leave: the draft is kept for the way back.
        lifecycle.closeConfirmed(() => navigate(proPaywallPath()));
      }}
    >
      {t('appearancePages.discover')}
    </button>
  ) : (
    <button
      type="button"
      disabled={!dirty || saving || unknownPro}
      aria-busy={saving}
      onClick={() => void apply()}
    >
      {t(
        saving
          ? 'common.saving'
          : dirty
            ? 'appearancePages.apply'
            : 'appearancePages.applied',
      )}
    </button>
  );
  const message = model.error ? (
    <p role="alert">{t(errorKey(model.error))}</p>
  ) : null;

  return (
    <div
      ref={page}
      className="page settings-page settings-category-page appearance-page"
    >
      <TaskBackButton
        onClick={() => {
          if (dirty) requestClose();
          // The entry of an applied draft may still be on its way out.
          else void settleEditorHistory().then(() => returnTo(parent));
        }}
      />
      <PageHeader eyebrow={eyebrow} title={title} description={description} />
      {preview ? <div className="appearance-stage">{preview}</div> : null}
      <div className="appearance-content">{children}</div>
      <div
        className={
          dirty || model.error || saved ? 'appearance-footer' : 'sr-only'
        }
      >
        {message}
        {/* Always there, so assistive technology hears the change. */}
        <div ref={announcement} role="status" tabIndex={-1}>
          {saved ? <p>{t('appearancePages.saved')}</p> : null}
        </div>
        {dirty && kept ? <p>{kept}</p> : null}
        {blocked ? <p>{t('appearancePages.proHint')}</p> : null}
        {unknownPro ? (
          model.proFailed ? (
            <div role="status">
              <p>{t('appearancePages.proUnavailable')}</p>
              <button
                type="button"
                className="button-link"
                onClick={model.retryPro}
              >
                {t('common.retry')}
              </button>
            </div>
          ) : (
            <p role="status">{t('appearancePages.proLoading')}</p>
          )
        ) : null}
        {dirty ? action : null}
      </div>
      <ShortTaskSheet
        ref={sheet}
        open={showDiscardConfirm}
        role="alertdialog"
        title={t('appearancePages.leaveTitle')}
        initialFocusRef={keep}
        isCloseBlocked={saving}
        onClose={() => {
          destination.current = undefined;
          keepEditing();
        }}
      >
        <p>{t('appearancePages.leaveBody')}</p>
        {message}
        {/* Discard first in source order: the phone layout reverses the column. */}
        <div className="form-actions">
          <button
            type="button"
            className="danger"
            disabled={saving}
            onClick={() => {
              const to = destination.current;
              // Keeps this page's history entry until the leave removes it.
              setLeaving(true);
              sheet.current?.closeForNavigation(() => {
                model.discard();
                closeConfirmed(to);
              });
            }}
          >
            {t('appearancePages.discard')}
          </button>
          {blocked || unknownPro ? (
            <button
              ref={keep}
              type="button"
              className="secondary"
              onClick={() => sheet.current?.requestClose()}
            >
              {t('taskBoundary.keepEditing')}
            </button>
          ) : (
            <button
              ref={keep}
              type="button"
              disabled={saving}
              aria-busy={saving}
              onClick={async () => {
                // Left only once everything was applied; otherwise stay and say why.
                const to = destination.current;
                setLeaving(true);
                if (await model.apply())
                  sheet.current?.closeForNavigation(() => closeConfirmed(to));
                else setLeaving(false);
              }}
            >
              {t(saving ? 'common.saving' : 'appearancePages.apply')}
            </button>
          )}
        </div>
      </ShortTaskSheet>
    </div>
  );
}
