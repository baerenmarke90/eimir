import type { AuthorSummary } from '../api/generated/models/AuthorSummary';
import type { ProfilesApi } from '../api/generated/apis/ProfilesApi';
import {
  authorDisplayName,
  authorProfileAttachmentId,
} from '../client/authorPresentation';
import type { PersonRole } from '../client/personColours';
import { useProfileAvatarUrl } from '../client/useProfileAvatarUrl';
import { PartnerMarker } from './PartnerMarker';

/** One person behind a list entry, and what they did with it. */
export interface ListMarker {
  person: AuthorSummary;
  /** The nickname or first name the couple uses. */
  name: string;
  role: PersonRole;
  /** The whole fact as a sentence, for the sheet and assistive technology. */
  caption: string;
  profilesApi?: ProfilesApi;
  spaceId: string;
}

/** A list person's disc: their picture where there is one, else initials. */
export function ListPersonMarker({ marker }: { marker: ListMarker }) {
  const { avatarUrl } = useProfileAvatarUrl(
    marker.profilesApi,
    marker.spaceId,
    marker.person.id,
    authorProfileAttachmentId(marker.person),
  );
  return (
    <PartnerMarker
      name={authorDisplayName(marker.person) || marker.name}
      role={marker.role}
      imageUrl={avatarUrl}
    />
  );
}

/** Who took an entry: disc and name, read as one sentence. */
export function ListTakenBy({ marker }: { marker: ListMarker }) {
  return (
    <span className="shared-list-taken-by">
      <ListPersonMarker marker={marker} />
      <span aria-hidden="true">{marker.name}</span>
      <span className="sr-only">{marker.caption}</span>
    </span>
  );
}
