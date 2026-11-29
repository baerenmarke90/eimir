type PlaceFixture = {
  name: string;
  address?: string | null;
  city?: string | null;
  archived?: boolean;
  id?: string;
};

export type PlacePhotoFixture = {
  kind: 'MEMORY';
  momentId: string;
  attachmentId: string;
  hasThumbnail: boolean;
  title: string;
  occurredOn: string;
};

/** The overview read as the server answers it, for mocked Place journeys. */
export function placesOverviewPage<T extends PlaceFixture>(
  places: readonly T[],
  url: URL,
  moments: Readonly<Record<string, string>> = {},
  photos: Readonly<Record<string, PlacePhotoFixture>> = {},
) {
  const scope = url.searchParams.get('scope') ?? 'ACTIVE';
  const query = (url.searchParams.get('q') ?? '').toLowerCase();
  const scoped = places.filter(
    (place) =>
      scope === 'ALL' || Boolean(place.archived) === (scope === 'ARCHIVED'),
  );
  const counts = new Map<string, number>();
  for (const { city } of scoped)
    if (city) counts.set(city, (counts.get(city) ?? 0) + 1);
  const groups = [...counts].filter(([, count]) => count >= 2);
  const grouped = !query && scoped.length >= 10 && groups.length >= 2;
  const items = scoped
    .map((place) => {
      const direct = `${place.name} ${place.address ?? ''}`
        .toLowerCase()
        .includes(query);
      const moment = moments[place.name];
      const matched = !direct && moment?.toLowerCase().includes(query);
      return {
        place,
        direct,
        city:
          grouped && groups.some(([city]) => city === place.city)
            ? (place.city ?? null)
            : null,
        momentCount: photos[place.name] ? 3 : 0,
        latestOn: photos[place.name]?.occurredOn ?? null,
        preview: photos[place.name] ?? null,
        matchedMoment: matched ? { kind: 'MEMORY', title: moment } : null,
      };
    })
    .filter((item) => item.direct || item.matchedMoment)
    .sort(
      (a, b) =>
        Number(a.city === null) - Number(b.city === null) ||
        (a.city ?? '').localeCompare(b.city ?? '') ||
        a.place.name.localeCompare(b.place.name),
    )
    .map(({ direct: _direct, ...item }) => item);
  return {
    items,
    grouped,
    total: scoped.length,
    cities: [...counts.keys()].sort(),
    recent:
      !query && scoped.length >= 10
        ? scoped
            .filter((place) => photos[place.name])
            .slice(0, 5)
            .map((place) => ({
              placeId: place.id,
              name: place.name,
              preview: photos[place.name],
            }))
        : [],
    nextCursor: null,
    hasMore: false,
  };
}
