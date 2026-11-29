import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { STORY_RECAPS_ROUTE } from '../client/routes';
import { useTranslation } from '../i18n';
import {
  ItemMenuOption,
  ItemMenuSheet,
  ItemMenuTrigger,
  leaveItemMenu,
} from './ItemActions';
import { PageHeader } from './PageHeader';
import type { ProfilePageProps } from './ProfilePage';
import {
  type PassportImageLoader,
  RelationshipPassport,
} from './RelationshipPassport';
import type { ShortTaskSheetHandle } from './ShortTaskSheet';
import './RelationshipStoryPage.css';

/**
 * "Eure Geschichte" as a place of its own.
 *
 * The couple's beginning, their next landmarks and what they have kept
 * together used to sit collapsed at the end of the recap library. Here it is
 * the destination behind the heart line on Wir.
 */
export function RelationshipStoryPage(
  props: ProfilePageProps & { loadMemoryImage?: PassportImageLoader },
) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const menuSheet = useRef<ShortTaskSheetHandle>(null);
  const open = (to: string) =>
    leaveItemMenu(
      menuSheet,
      () => navigate(to),
      () => setMenuOpen(false),
    );
  return (
    <div className="page relationship-story-page">
      <PageHeader
        title={t('relationshipReflections.passport.title')}
        titleAction={
          <ItemMenuTrigger
            triggerRef={menuTrigger}
            label={t('relationshipReflections.passport.menu')}
            open={menuOpen}
            onOpen={() => setMenuOpen(true)}
          />
        }
      />
      <RelationshipPassport {...props} />
      <ItemMenuSheet
        open={menuOpen}
        title={t('relationshipReflections.passport.title')}
        onClose={() => setMenuOpen(false)}
        restoreFocusRef={menuTrigger}
        sheetRef={menuSheet}
      >
        <ItemMenuOption
          icon="momente"
          title={t('relationshipReflections.passport.explore')}
          onClick={() => open('/story?tab=timeline')}
        />
        <ItemMenuOption
          icon="highlights"
          title={t('recaps.shortTitle')}
          onClick={() => open(STORY_RECAPS_ROUTE)}
        />
        <ItemMenuOption
          icon="einstellungen"
          title={t('m5s5.dashboard.openRelationshipSettings')}
          onClick={() => open('/more/profile#relationship-profile-title')}
        />
      </ItemMenuSheet>
    </div>
  );
}
