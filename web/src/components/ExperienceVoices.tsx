import type { ReactNode } from 'react';
import type { ExperienceAnswer } from '../api/generated/models/ExperienceAnswer';
import type { MemoryDetail } from '../api/generated/models/MemoryDetail';
import { authorDisplayName } from '../client/authorPresentation';
import { usePartnerNickname } from '../client/partnerNickname';
import { personRoleResolver, roleOrder } from '../client/personColours';
import { useMemberAvatarUrl } from '../client/useMemberAvatarUrl';
import type { WhoOfUsParticipant } from '../client/whoOfUsSession';
import { useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';
import { MemoryPreview } from './MemoryPreview';
import { SingleAvatar } from './PartnerAvatarPair';
import type { ObjectUrlSource } from '../client/objectUrlResource';
import './ExperienceVoices.css';

export type LoadMemoryImage = (
  memoryId: string,
  attachmentId: string,
  signal?: AbortSignal,
  variant?: 'original' | 'thumbnail',
) => Promise<ObjectUrlSource>;

/** Both texts of one shared entry, the reader's own first, in person colours. */
export function ExperienceVoices({
  answers,
  viewerId,
  clamp = false,
}: {
  answers: readonly ExperienceAnswer[];
  viewerId: string;
  /** Overview cards: short words next to each other. */
  clamp?: boolean;
}) {
  const { t } = useTranslation();
  const { relationshipLabel } = usePartnerNickname();
  const roleOf = personRoleResolver(viewerId);
  const ordered = [...answers].sort(
    (a, b) => roleOrder(roleOf(a.author.id)) - roleOrder(roleOf(b.author.id)),
  );
  return (
    <span className="experience-voices" data-clamp={clamp || undefined}>
      {ordered.map((answer) => {
        const role = roleOf(answer.author.id);
        return (
          <span
            key={answer.id}
            className={`experience-voice person-role-${role}`}
          >
            <strong>
              {role === 'own'
                ? t('coupleExperiences.you')
                : answer.author.isFormerMember
                  ? authorDisplayName(answer.author)
                  : relationshipLabel(
                      answer.author.id,
                      answer.author.displayName,
                      answer.author.displayName,
                    )}
            </strong>
            <span className="experience-voice-words">{answer.body}</span>
          </span>
        );
      })}
    </span>
  );
}

/** The photos of both, above their words. The detail page shows them all. */
export function ExperiencePhotos({
  entry,
  loadMemoryImage,
  limit = 2,
}: {
  entry: MemoryDetail;
  loadMemoryImage: LoadMemoryImage;
  limit?: number;
}) {
  const photos = (
    entry.experienceAnswers?.length
      ? entry.experienceAnswers.map((answer) => ({
          memoryId: answer.id,
          attachments: answer.attachments ?? [],
        }))
      : [{ memoryId: entry.id, attachments: entry.attachments ?? [] }]
  )
    .flatMap(({ memoryId, attachments }) =>
      attachments
        .filter((attachment) => attachment.mediaType === 'IMAGE')
        .map((attachment) => ({ memoryId, attachment })),
    )
    .slice(0, limit);
  if (!photos.length) return null;
  return (
    <span className="experience-photos" data-count={photos.length}>
      {photos.map(({ memoryId, attachment }) => (
        <MemoryPreview
          key={attachment.id}
          memoryId={memoryId}
          attachmentId={attachment.id}
          hasThumbnail={attachment.hasThumbnail}
          isSensitive={attachment.isSensitive}
          loadImage={loadMemoryImage}
          loadingMode="near-viewport"
        />
      ))}
    </span>
  );
}

/** Both faces with a check for whoever shared; the text beside says the same. */
export function ExperienceFaces({
  own,
  partner,
  mine,
  partners,
  apiBaseUrl,
  accessToken,
  spaceId,
  children,
}: {
  own: WhoOfUsParticipant;
  partner: WhoOfUsParticipant;
  mine: boolean;
  partners: boolean;
  apiBaseUrl: string;
  accessToken: string;
  spaceId: string;
  children: ReactNode;
}) {
  const scope = { apiBaseUrl, accessToken, spaceId };
  const ownUrl = useMemberAvatarUrl({ ...scope, accountId: own.id });
  const partnerUrl = useMemberAvatarUrl({ ...scope, accountId: partner.id });
  const face = (
    person: WhoOfUsParticipant,
    imageUrl: string | null,
    role: 'own' | 'partner',
    shared: boolean,
  ) => (
    <span
      className={`experience-face person-role-${role}`}
      data-shared={shared || undefined}
    >
      <SingleAvatar
        person={{ displayName: person.displayName, imageUrl }}
        size="medium"
      />
      {shared ? (
        <span className="experience-face-check">
          <EimirIcon name="check" />
        </span>
      ) : null}
    </span>
  );
  return (
    <span className="experience-faces">
      <span className="experience-faces-pair" aria-hidden="true">
        {face(own, ownUrl, 'own', mine)}
        {face(partner, partnerUrl, 'partner', partners)}
      </span>
      <span className="experience-faces-copy">{children}</span>
    </span>
  );
}
