import {
  LIST_TEMPLATE_ICONS,
  LIST_TEMPLATES,
  type ListTemplate,
} from '../client/listTemplates';
import { useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';
import { ProblemState } from './ProblemState';
import './ListTemplates.css';

/**
 * The four ways to start a list (#1808): three templates are created by the
 * tap itself, the own list asks for a name. A failure stands under the row
 * that was tapped.
 */
export function ListTemplates({
  busy,
  failed,
  error,
  onPick,
}: {
  busy: ListTemplate | null;
  failed: ListTemplate | null;
  error: unknown;
  onPick: (template: ListTemplate) => void;
}) {
  const { t } = useTranslation();
  return (
    <ul className="list-templates">
      {LIST_TEMPLATES.map((template) => (
        <li key={template}>
          <button
            type="button"
            className="list-template"
            aria-busy={busy === template || undefined}
            aria-disabled={busy !== null || undefined}
            onClick={() => {
              if (busy === null) onPick(template);
            }}
          >
            <EimirIcon name={LIST_TEMPLATE_ICONS[template]} />
            <span className="list-template-copy">
              <strong>
                {t(`m5s3.collection.templates.${template}.title`)}
              </strong>
              <span>
                {busy === template
                  ? t('common.saving')
                  : t(`m5s3.collection.templates.${template}.hint`)}
              </span>
            </span>
          </button>
          {failed === template && error ? (
            <ProblemState error={error} />
          ) : null}
        </li>
      ))}
    </ul>
  );
}
