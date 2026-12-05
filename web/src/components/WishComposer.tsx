import {
  type FormEventHandler,
  type ReactNode,
  type Ref,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import type { WishFacts } from '../client/wishFacts';
import { useTranslation } from '../i18n';
import type { ContextTagEditorHandle } from './ContextTagEditor';
import { MemoryTagChoices } from './MemoryTagChoices';
import {
  ComposerDescriptionField,
  ComposerTool,
  ComposerToolRow,
} from './PageComposer';
import { ComposerHeader } from './StoryFormPageShell';
import { TaskBackButton } from './TaskBackButton';
import { WishFactsEditor, WishFactsTool } from './WishFactsEditor';
import './PlanningCreatePage.css';

export function WishComposer({
  wishId,
  title,
  description,
  tags,
  facts,
  tagEditorRef,
  focusRef,
  disabled,
  saving,
  onTitleChange,
  onDescriptionChange,
  onTagsChange,
  onFactsChange,
  onTagDraftChange,
  onSubmit,
  onClose,
  children,
}: {
  wishId?: string;
  title: string;
  description: string;
  tags: readonly string[];
  /** Optional quick facts (#2593); edited through the "Eckdaten" tool. */
  facts: WishFacts;
  tagEditorRef: Ref<ContextTagEditorHandle>;
  focusRef: Ref<HTMLDivElement>;
  disabled: boolean;
  saving: boolean;
  onTitleChange: (title: string) => void;
  onDescriptionChange: (description: string) => void;
  onTagsChange: (tags: string[]) => void;
  onFactsChange: (facts: WishFacts) => void;
  onTagDraftChange: (dirty: boolean) => void;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [tagToolHost, setTagToolHost] = useState<HTMLSpanElement | null>(null);
  const [factsToolHost, setFactsToolHost] = useState<HTMLSpanElement | null>(
    null,
  );
  const heading = t(wishId ? 'common.edit' : 'm5s3.wish.createHeading');
  const idPrefix = wishId ? 'wish-edit' : 'planning-create';
  const formId = `${idPrefix}-form`;
  const saveLabel = t(saving ? 'common.saving' : 'common.save');

  return (
    <div className="page wish-composer free-composer quiet-composer page-composer">
      <ComposerHeader
        before={
          <TaskBackButton inline onClick={onClose} aria-disabled={disabled}>
            {t('common.close')}
          </TaskBackButton>
        }
        title={heading}
        action={
          <button
            form={formId}
            type="submit"
            disabled={disabled || !title.trim()}
            aria-label={
              wishId && !saving ? t('m5s3.common.saveChanges') : undefined
            }
          >
            {saveLabel}
          </button>
        }
      />
      <div ref={focusRef} tabIndex={-1} className="sr-only" />
      <form id={formId} className="planning-intention-form" onSubmit={onSubmit}>
        <fieldset disabled={disabled}>
          <legend className="sr-only">{heading}</legend>
          <div className="page-composer-writing composer-authored-surface">
            <label className="sr-only" htmlFor={`${idPrefix}-title`}>
              {t(wishId ? 'common.title' : 'm5s3.wish.intentionLabel')}
            </label>
            <input
              id={`${idPrefix}-title`}
              name="title"
              className="page-composer-title"
              required
              maxLength={200}
              value={title}
              onChange={(event) => onTitleChange(event.target.value)}
              placeholder={t('m5s3.wish.titleHint')}
            />
            <ComposerDescriptionField
              id={`${idPrefix}-description`}
              hint={t('m5s3.wish.descriptionPlaceholder')}
              value={description}
              onChange={(event) => onDescriptionChange(event.target.value)}
            />
          </div>
          <WishFactsEditor
            facts={facts}
            onChange={onFactsChange}
            disabled={disabled}
            renderTrigger={(open) =>
              factsToolHost
                ? createPortal(
                    <WishFactsTool
                      active={Object.values(facts).some(Boolean)}
                      disabled={disabled}
                      onClick={open}
                    />,
                    factsToolHost,
                  )
                : null
            }
          />
          <MemoryTagChoices
            presentation="composer"
            parentType="WISH"
            parentId={wishId}
            selected={tags}
            onChange={onTagsChange}
            editorRef={tagEditorRef}
            onDraftChange={onTagDraftChange}
            disabled={disabled}
            renderTrigger={(open) =>
              tagToolHost
                ? createPortal(
                    <ComposerTool
                      icon="tag"
                      label={t('composer.tag')}
                      active={Boolean(tags.length)}
                      disabled={disabled}
                      onClick={open}
                    />,
                    tagToolHost,
                  )
                : null
            }
          />
        </fieldset>
      </form>
      {saving ? (
        <p className="composer-status" role="status">
          {saveLabel}
        </p>
      ) : null}
      {children}
      <ComposerToolRow>
        <span className="composer-tool-slot" ref={setFactsToolHost} />
        <span className="composer-tool-slot" ref={setTagToolHost} />
      </ComposerToolRow>
    </div>
  );
}
