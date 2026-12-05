import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type ReactElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { EntitlementsApi } from '../api/generated/apis/EntitlementsApi';
import { GamesApi } from '../api/generated/apis/GamesApi';
import { SpacesApi } from '../api/generated/apis/SpacesApi';
import type { GardenPlantView } from '../api/generated/models/GardenPlantView';
import type { GardenSpecies } from '../api/generated/models/GardenSpecies';
import type { GardenView } from '../api/generated/models/GardenView';
import type { GardenVisitor } from '../api/generated/models/GardenVisitor';
import type { GardenWords } from '../api/generated/models/GardenWords';
import { usePartnerLabel } from '../client/partnerNickname';
import { Configuration } from '../client/apiConfiguration';
import {
  GARDEN_WORDS,
  type GardenFlight,
  gardenFlight,
  gardenQueryKey,
  gardenWidth,
  stageChanges,
} from '../client/garden';
import {
  gardenCelebration,
  isFirstSnowDay,
  togetherArrivals,
  togetherMoments,
  togetherSeat,
} from '../client/gardenAmbience';
import {
  revealFlightBand,
  showResultStatus,
} from '../client/gardenFlightReveal';
import {
  availableAnimals,
  cleanVisitorName,
  type GardenAnimal,
  isBlooming,
  isRetired,
  shownStage,
  unlockedWidth,
  VISITOR_CODE,
  visitorNames,
  withVisitorName,
  wordsArriveByPlane,
} from '../client/gardenGrowth';
import { bouquetPng } from '../garden-world/bouquet';
import { liveGameQueryOptions } from '../client/liveGameSync';
import {
  createMemoryWithReadyAttachments,
  uploadMemoryDraftAttachment,
} from '../client/memoryAttachmentDraft';
import type { SpaceOccasion } from '../client/occasionMatches';
import { usePartnerDistanceLine } from '../client/partnerDistance';
import {
  createPartnerLocationApi,
  PARTNER_LOCATION_CAPABILITY,
  usePartnerLocationSettingsEntry,
} from '../client/partnerLocation';
import { normalizeClientError } from '../client/problemDetails';
import { createReferenceApis } from '../client/referenceFlow';
import {
  entitlementLoader,
  useSpaceCapability,
} from '../client/spaceEntitlement';
import type { MilestoneRef } from '../client/storyWaymarks';
import { useMemberAvatarUrl } from '../client/useMemberAvatarUrl';
import { useSpaceOccasions } from '../client/useSpaceOccasions';
import { resolvedLocale, useTranslation } from '../i18n';
import { useGardenClock } from '../garden-world/clock';
import type {
  SceneAmbience,
  SceneGrowth,
  ScenePlant,
} from '../garden-world/sceneTypes';
import { SeedIcon } from './GardenArt';
import {
  GardenBook,
  GardenNewsCard,
  GardenPressedFlowers,
  GardenYearCard,
} from './GardenBook';
import { GardenHistory, type LoadGardenHistory } from './GardenHistory';
import {
  BouquetBindCard,
  type BouquetFlower,
  BouquetReceivedCard,
} from './GardenBouquet';
import { GardenFullscreenSheet, useGardenFullscreen } from './GardenFullscreen';
import {
  GardenReunionSoonCard,
  GardenReunionTodayCard,
  GardenSleepCard,
  gardenSceneSentences,
  type SaveGardenMoment,
  useGardenMomentSaver,
  useGardenPresentation,
} from './GardenPresentation';
import { GardenHud } from './GardenHud';
import {
  GardenWorld,
  type GardenWorldHandle,
  type WorldLook,
} from '../garden-world/GardenWorld';
import { dayNumber, pressedPlants, rainyDay } from '../garden-world/layout';
import { GardenVisitors } from './GardenVisitors';
import { GardenWirHint } from './GardenWirHint';
import {
  ItemMenuOption,
  ItemMenuSheet,
  ItemMenuTrigger,
  leaveItemMenu,
} from './ItemActions';
import { WorldEnter } from './memoryWorlds/WorldEnter';
import type { ShortTaskSheetHandle } from './ShortTaskSheet';
import { PageHeader } from './PageHeader';
import { useDistanceShortText } from './PartnerDistanceLine';
import { ProblemState } from './ProblemState';
import { UiState } from './UiState';
import { useGardenStory } from './useGardenStory';
import './GardenGamePage.css';
import '../motion/garden.css';
import { prefersReducedMotion } from '../motion/reducedMotion';
import { durationMs } from '../motion/tokens';
import './GardenGrowth.css';
import '../garden-world/GardenCozy.css';

/** The footnote only introduces a young garden. */
const FOOTNOTE_UNTIL_PLANTS = 5;

export interface GardenServices {
  load: () => Promise<GardenView>;
  send: (
    species: GardenSpecies,
    words: GardenWords | null,
  ) => Promise<GardenView>;
  plant: (seedId: string) => Promise<GardenView>;
  water: (plantId: string) => Promise<GardenView>;
  /** Saves the reunion garden as a Moment; defaults to the media path. */
  saveMoment?: SaveGardenMoment;
  /* Growth and life (#1907 H3, PR 3). */
  acknowledgeNews?: () => Promise<GardenView>;
  rename?: (name: string | null) => Promise<GardenView>;
  /** Names one visitor for both partners; `null` removes the name. */
  nameVisitor?: (
    animal: GardenVisitor,
    name: string | null,
  ) => Promise<GardenView>;
  giveBouquet?: (plantIds: string[]) => Promise<GardenView>;
  closeBouquet?: (bouquetId: string, kept: boolean) => Promise<GardenView>;
  saveToMoments?: (input: {
    title: string;
    body: string;
    image: Blob;
    fileName: string;
  }) => Promise<{ memoryId: string }>;
  /** The couple's Milestones; the page reads them via the Story path by default. */
  loadMilestones?: () => Promise<MilestoneRef[]>;
  /** One page of the garden's history (#2158 G); absent hides the section. */
  loadHistory?: LoadGardenHistory;
}

function localDay(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

function useDefaultServices({
  apiBaseUrl,
  accessToken,
  spaceId,
  accountId,
}: {
  apiBaseUrl: string;
  accessToken: string;
  spaceId: string;
  accountId: string;
}): GardenServices {
  return useMemo(() => {
    const api = new GamesApi(
      new Configuration({
        basePath: apiBaseUrl,
        headers: { Authorization: `Bearer ${accessToken}` },
      }),
    );
    return {
      load: () => api.getGarden({ spaceId }),
      send: (species, words) =>
        api.sendGardenSeed({ spaceId, gardenSeedInput: { species, words } }),
      plant: (seedId) => api.plantGardenSeed({ spaceId, seedId }),
      water: (plantId) =>
        api.waterGardenPlant({ spaceId, gardenWateringInput: { plantId } }),
      acknowledgeNews: () => api.acknowledgeGardenNews({ spaceId }),
      rename: (name) =>
        api.renameGarden({ spaceId, gardenNameInput: { name } }),
      nameVisitor: (animal, name) =>
        api.nameGardenVisitor({
          spaceId,
          animal,
          gardenVisitorNameInput: { name },
        }),
      giveBouquet: (plantIds) =>
        api.giveGardenBouquet({ spaceId, gardenBouquetInput: { plantIds } }),
      closeBouquet: (bouquetId, kept) =>
        api.closeGardenBouquet({
          spaceId,
          bouquetId,
          gardenBouquetCloseInput: { kept },
        }),
      loadHistory: (cursor, limit) =>
        api.listGardenHistory({ spaceId, cursor: cursor ?? undefined, limit }),
      // The existing Memory/media path; only on an explicit tap.
      saveToMoments: async ({ title, body, image, fileName }) => {
        const apis = createReferenceApis(apiBaseUrl, accessToken);
        const ready = await uploadMemoryDraftAttachment(
          apis,
          apiBaseUrl,
          accessToken,
          spaceId,
          new File([image], fileName, { type: 'image/png' }),
          undefined,
          fetch,
          { accountId },
        );
        const { memory } = await createMemoryWithReadyAttachments(
          apis,
          spaceId,
          { title, body, happenedOn: localDay() },
          [ready.attachmentId],
        );
        return { memoryId: memory.id };
      },
    };
  }, [accessToken, accountId, apiBaseUrl, spaceId]);
}

/** The messenger reads the existing server distance band and stores nothing. */
function useGardenFlight({
  apiBaseUrl,
  accessToken,
  accountId,
  spaceId,
  enabled,
}: {
  apiBaseUrl: string;
  accessToken: string;
  accountId: string;
  spaceId: string;
  enabled: boolean;
}): GardenFlight {
  const locationApi = useMemo(
    () => createPartnerLocationApi(apiBaseUrl, accessToken),
    [apiBaseUrl, accessToken],
  );
  const entitlementApi = useMemo(
    () =>
      new EntitlementsApi(
        new Configuration({
          basePath: apiBaseUrl,
          headers: { Authorization: `Bearer ${accessToken}` },
        }),
      ),
    [apiBaseUrl, accessToken],
  );
  const load = useMemo(
    () => entitlementLoader(entitlementApi, spaceId),
    [entitlementApi, spaceId],
  );
  const capability = useSpaceCapability({
    accountId,
    spaceId,
    load,
    capability: PARTNER_LOCATION_CAPABILITY,
  });
  const settings = usePartnerLocationSettingsEntry(accountId, spaceId);
  const allowed =
    enabled && capability.data === true && settings?.available === true;
  const line = usePartnerDistanceLine({
    api: locationApi,
    accountId,
    spaceId,
    enabled: allowed,
  });
  return gardenFlight(allowed && !line.isError ? line.data : undefined);
}

/** The two partners and the arc the messenger flies along. */

export function GardenGamePage({
  apiBaseUrl,
  accessToken,
  spaceId,
  currentAccountId,
  services,
  loadPartners,
  flightOverride,
  occasionsOverride,
}: {
  apiBaseUrl: string;
  accessToken: string;
  spaceId: string;
  currentAccountId: string;
  services?: GardenServices;
  loadPartners?: () => Promise<
    ReadonlyArray<{ id: string; displayName: string }>
  >;
  /** Tests pass a fixed band instead of reading partner location. */
  flightOverride?: GardenFlight;
  /** Tests pass the couple's occasions instead of reading them. */
  occasionsOverride?: ReadonlyArray<SpaceOccasion>;
}) {
  const { t } = useTranslation();
  const partnerLabel = usePartnerLabel();
  const queryClient = useQueryClient();
  const defaults = useDefaultServices({
    apiBaseUrl,
    accessToken,
    spaceId,
    accountId: currentAccountId,
  });
  const api = services ?? defaults;
  const queryKey = useMemo(
    () => gardenQueryKey(currentAccountId, spaceId),
    [currentAccountId, spaceId],
  );
  const [busy, setBusy] = useState(false);
  const [landing, setLanding] = useState(false);
  const [flying, setFlying] = useState<{
    direction: 'toPartner' | 'toMe';
    key: number;
  } | null>(null);
  // The garden's menu in the page header: sound and full screen.
  const [menuOpen, setMenuOpen] = useState(false);
  const menuSheet = useRef<ShortTaskSheetHandle | null>(null);

  const gardenQuery = useQuery({
    queryKey,
    queryFn: async () => {
      try {
        return await api.load();
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    retry: false,
    // Live while open: a seed the partner sends, a planting or watering and
    // a bouquet arrive while both are in the garden (see liveGameSync).
    // Held while a local write or the seed flight runs, so an older live
    // read cannot land in between.
    ...liveGameQueryOptions({
      paused: busy || landing,
    }),
  });
  const partnersQuery = useQuery({
    queryKey: ['games', 'garden', 'partners', spaceId],
    queryFn: async () => {
      if (loadPartners) return loadPartners();
      const spaces = new SpacesApi(
        new Configuration({
          basePath: apiBaseUrl,
          headers: { Authorization: `Bearer ${accessToken}` },
        }),
      );
      return (await spaces.getSpaceApiV1SpacesSpaceIdGet({ spaceId })).partners;
    },
    retry: false,
  });
  const partners = partnersQuery.data;
  const partner = partners?.find((entry) => entry.id !== currentAccountId);
  const names = {
    own:
      partners?.find((entry) => entry.id === currentAccountId)?.displayName ??
      t('games.garden.you'),
    partner:
      partner?.displayName ??
      (partnerLabel || t('games.garden.partnerFallback')),
  };

  const avatars = {
    own: useMemberAvatarUrl({
      apiBaseUrl,
      accessToken,
      spaceId,
      accountId: currentAccountId,
      enabled: !services,
    }),
    partner: useMemberAvatarUrl({
      apiBaseUrl,
      accessToken,
      spaceId,
      accountId: partner?.id,
      enabled: !services,
    }),
  };

  const liveFlight = useGardenFlight({
    apiBaseUrl,
    accessToken,
    accountId: currentAccountId,
    spaceId,
    enabled: !services && !flightOverride,
  });
  const flight = flightOverride ?? liveFlight;
  const shortDistance = useDistanceShortText();
  const _distanceLabel = flight.band ? shortDistance(flight.band) : null;
  const messengerName = t(`games.garden.messengers.${flight.messenger}`);

  const [pick, setPick] = useState<GardenSpecies | null>(null);
  const [words, setWords] = useState<GardenWords | null>(null);
  const [wordsOpen, setWordsOpen] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [watering, setWatering] = useState(false);
  const [problem, setProblem] = useState<unknown>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [changes, setChanges] = useState<Map<string, number>>(new Map());
  const [gustKey, setGustKey] = useState(0);
  const [celebrationKey, setCelebrationKey] = useState(0);
  // Ambience (#1907 H3 extensions): one-shot moments keyed by a new number.
  const [wateringMoment, setWateringMoment] =
    useState<SceneAmbience['watering']>(null);
  const [bounce, setBounce] = useState<SceneAmbience['bounce']>(null);
  const [arrival, setArrival] = useState<SceneAmbience['arrival']>(null);
  const [call, setCall] = useState<SceneGrowth['call']>(null);
  const bookToggle = useRef<HTMLButtonElement | null>(null);
  // A counter, not the clock: two moments in the same millisecond differ.
  const moments = useRef(0);
  const nextMoment = useCallback(() => {
    moments.current += 1;
    return moments.current;
  }, []);
  const clock = useGardenClock();
  const readOccasions = useSpaceOccasions(
    occasionsOverride ? undefined : spaceId,
    currentAccountId,
  );
  const occasions = occasionsOverride ?? readOccasions;
  const greeted = useRef<string | null>(null);
  const frame = useRef<HTMLDivElement | null>(null);
  const band = useRef<HTMLDivElement | null>(null);
  const statusLine = useRef<HTMLDivElement | null>(null);
  const fullscreen = useGardenFullscreen();
  const defaultSaveMoment = useGardenMomentSaver({
    apiBaseUrl,
    accessToken,
    spaceId,
    accountId: currentAccountId,
  });
  const [binding, setBinding] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [bookOpen, setBookOpen] = useState(false);
  // Visitor names (#1907 H3 follow-up): the open editor, a failed save to
  // offer again, and the reaction that asks for a name.
  const [visitorEditing, setVisitorEditing] = useState<GardenAnimal | null>(
    null,
  );
  const [visitorFailed, setVisitorFailed] = useState<{
    kind: GardenAnimal;
    draft: string;
  } | null>(null);
  const [ask, setAsk] = useState<{ kind: GardenAnimal; text: string } | null>(
    null,
  );
  const [banner, setBanner] = useState<SceneGrowth['banner']>(null);
  const [yearSaved, setYearSaved] = useState(false);
  // Successful garden moments of this visit, for the one-time Wir offer.
  const [wirMoments, setWirMoments] = useState(0);
  const markMoment = useCallback(() => setWirMoments((count) => count + 1), []);
  const world = useRef<GardenWorldHandle | null>(null);
  const reduced = prefersReducedMotion();

  const garden = gardenQuery.data;
  const presentation = useGardenPresentation(garden, prefersReducedMotion());
  // The couple's story in the garden (#1907 H3 follow-up).
  const story = useGardenStory({
    garden,
    apiBaseUrl,
    accessToken,
    spaceId,
    accountId: currentAccountId,
    loadMilestones: services?.loadMilestones,
    live: !services,
    reduced,
    visitors: presentation.sleep !== 'asleep',
    visitorName: (kind) =>
      visitorNames(garden?.visitorNames)[kind] ??
      t(`games.garden.growth.visitors.own.${kind}`),
    onSelectMemory: () => setSelected(null),
    onStatus: setStatus,
  });
  // A gentle gust when the garden opens. It waits until the route transition
  // has landed (#2063): starting every tuft and plant together with the page
  // entry made opening the garden visibly stutter on phones.
  const opened = garden !== undefined;
  useEffect(() => {
    if (!opened) return;
    const delay = durationMs('gesture-moment');
    const timer = window.setTimeout(() => setGustKey((key) => key + 1), delay);
    return () => window.clearTimeout(timer);
  }, [opened]);
  // A waiting seed flies in once from the partner's side.
  const incomingId = garden?.incoming?.id ?? null;
  useEffect(() => {
    if (!incomingId || greeted.current === incomingId) return;
    greeted.current = incomingId;
    if (!prefersReducedMotion())
      setFlying({ direction: 'toMe', key: Date.now() });
  }, [incomingId]);

  const stage = useCallback(
    (next: GardenView, previous: GardenView | undefined) => {
      const changed = stageChanges(previous?.plants, next.plants);
      setChanges(changed);
      const revealed = next.plants.some(
        (entry) =>
          entry.species === 'MOONFLOWER' &&
          previous?.plants.find((before) => before.id === entry.id)?.species ===
            'SURPRISE',
      );
      if (revealed) setStatus(t('games.garden.growth.moonRevealed'));
      if (previous) {
        // What the partner did arrives live: their can, the double rainbow,
        // the two on the swing, a note in the birdhouse. Each plays once.
        const arrived = togetherArrivals(previous, next, currentAccountId);
        const key = nextMoment();
        if (arrived.partnerWatered)
          setWateringMoment({
            key,
            plantId: arrived.partnerWatered,
            who: 'partner',
          });
        if (arrived.bothWatered || arrived.bothSent || arrived.partnerWords)
          setArrival({
            key,
            bothWatered: arrived.bothWatered,
            bothSent: arrived.bothSent,
            words: arrived.partnerWords,
          });
      }
      if (next.sharedToday && previous && !previous.sharedToday) {
        setCelebrationKey((key) => key + 1);
        setGustKey((key) => key + 1);
      } else if (changed.size > 0) {
        setGustKey((key) => key + 1);
      }
    },
    [currentAccountId, nextMoment, t],
  );

  // Every new answer is staged against the last one shown, so growth the
  // partner caused (a planting, a watering, the shared day) moves the same
  // way as the own action while both have the garden open.
  const shown = useRef<GardenView | undefined>(undefined);
  useEffect(() => {
    if (!garden) return;
    const before = shown.current;
    shown.current = garden;
    if (before && before !== garden) stage(garden, before);
  }, [garden, stage]);

  const apply = useCallback(
    async (next: GardenView) => {
      // A live read that started before this write must not land after it.
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, next);
    },
    [queryClient, queryKey],
  );

  const run = useCallback(
    async (action: () => Promise<GardenView>) => {
      setBusy(true);
      setProblem(null);
      try {
        return await action();
      } catch (error) {
        const normalized = await normalizeClientError(error);
        if ((normalized as { status?: number }).status === 409) {
          setStatus(t('games.garden.changedMeanwhile'));
          await queryClient.invalidateQueries({ queryKey });
        } else {
          setProblem(normalized);
        }
        return null;
      } finally {
        setBusy(false);
      }
    },
    [queryClient, queryKey, t],
  );

  // After a send the card that held the button is replaced: focus moves to
  // the new card's heading without scrolling, so keyboard and screen reader
  // users continue right there, and the status line announces the result.
  const settleAfterSend = useCallback((reducedNow: boolean) => {
    window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (!active || active === document.body) {
        const heading = document.getElementById('garden-card-title');
        if (heading) {
          heading.setAttribute('tabindex', '-1');
          heading.focus({ preventScroll: true });
        }
      }
      // Without motion the result appears in place; move only as far as
      // needed to see the status line.
      if (reducedNow) showResultStatus(statusLine.current);
    });
  }, []);

  // A send flight plays where it is seen (#2158 G): the band comes into view
  // first when the person tapped far below it. With reduced motion there is
  // no flight and no smooth scroll; the result appears at once.
  const flyToPartner = async (depart: () => void, done: () => void) => {
    if (prefersReducedMotion()) {
      depart();
      done();
      settleAfterSend(true);
      return;
    }
    setLanding(true);
    const seen = await revealFlightBand(band.current);
    depart();
    const land = () => {
      done();
      settleAfterSend(false);
    };
    if (!seen) {
      land();
      return;
    }
    setFlying({ direction: 'toPartner', key: Date.now() });
    window.setTimeout(land, durationMs('garden-flight') * flight.durationScale);
  };

  const send = async () => {
    if (!pick || !garden) return;
    const next = await run(() =>
      api.send(pick, flight.wordsOffered ? words : null),
    );
    if (!next) return;
    const done = () => {
      setLanding(false);
      void apply(next);
      setPick(null);
      setWords(null);
      setWordsOpen(false);
      setStatus(
        t('games.garden.sentStatus', {
          messenger: messengerName,
          name: names.partner,
        }),
      );
      markMoment();
    };
    await flyToPartner(() => {
      if (flight.messenger === 'bird') story.feedback.play('chirp');
    }, done);
  };

  const plant = async () => {
    if (!garden?.incoming) return;
    const previous = garden;
    const next = await run(() => api.plant(previous.incoming?.id ?? ''));
    if (!next) return;
    void apply(next);
    story.feedback.buzz('tap');
    setCardOpen(false);
    setStatus(t('games.garden.plantedStatus'));
  };

  const choosePlant = async (plantId: string) => {
    if (binding) {
      const entry = garden?.plants.find((plant) => plant.id === plantId);
      if (
        !entry ||
        entry.inPond ||
        !isBlooming(entry.species, entry.stage, garden?.localDate ?? new Date())
      )
        return;
      setPicked((current) =>
        current.includes(plantId)
          ? current.filter((id) => id !== plantId)
          : current.length < 3
            ? [...current, plantId]
            : current,
      );
      return;
    }
    story.feedback.buzz('tap');
    if (!watering) {
      if (selected !== plantId) setBounce({ key: nextMoment(), plantId });
      story.closeMemory();
      setSelected((current) => (current === plantId ? null : plantId));
      return;
    }
    const next = await run(() => api.water(plantId));
    setWatering(false);
    if (!next) return;
    void apply(next);
    setWateringMoment({ key: nextMoment(), plantId, who: 'own' });
    setStatus(t('games.garden.wateredStatus', { name: names.partner }));
    markMoment();
  };

  // The loading card stays over the garden until its scene is painted, then
  // cross-fades into it (WorldEnter, as the memory worlds enter).
  const loadingCard = (
    <UiState kind="loading" title={t('games.garden.loading')} />
  );
  if (gardenQuery.isPending) {
    return (
      <div className="page garden-game-page garden-cozy">
        <PageHeader title={t('games.garden.title')} />
        <div className="memory-world-stage">
          <div className="memory-world-cover">{loadingCard}</div>
        </div>
      </div>
    );
  }
  // A failed live read keeps the garden on screen; only a first read that
  // never arrived shows the problem state.
  if (!garden) {
    return (
      <div className="page garden-game-page">
        <PageHeader title={t('games.garden.title')} />
        <ProblemState
          error={gardenQuery.error}
          onRetry={() => void gardenQuery.refetch()}
        />
      </div>
    );
  }

  const highest = garden.plants.reduce(
    (max, entry) => (entry.inPond ? max : Math.max(max, entry.slot ?? 0)),
    0,
  );
  const unlocks = garden.unlocks ?? [];
  const sharedDays = garden.sharedDays ?? 0;
  const width = gardenWidth(highest, unlockedWidth(unlocks));
  const title = garden.name ?? t('games.garden.title');
  // A retired unlock (the bench) is never announced.
  const news = (garden.news ?? []).filter((unlock) => !isRetired(unlock));
  const form = garden.form ?? 'BED';
  const blooming = garden.plants.filter(
    (entry) =>
      !entry.inPond && isBlooming(entry.species, entry.stage, garden.localDate),
  );
  const roleOf = (entry: GardenPlantView) =>
    entry.senderId === currentAccountId ? 'own' : 'partner';
  const speciesName = (species: GardenSpecies) =>
    t(`games.garden.species.${species}.name`);
  const scenePlants: ScenePlant[] = garden.plants.map((entry) => {
    // A resting tulip stays a bud (growth); the reunion and the sleep phase then decide what shows.
    const shown = presentation.stageOf(
      shownStage(entry.species, entry.stage, garden.localDate),
    );
    return {
      id: entry.id,
      species: entry.species,
      slot: entry.slot ?? 0,
      inPond: entry.inPond === true,
      picked: binding && picked.includes(entry.id),
      role: roleOf(entry),
      stage: shown.stage,
      grewFrom: changes.get(entry.id) ?? shown.grewFrom,
      watered:
        garden.wateredToday === entry.id ||
        garden.partnerWateredToday === entry.id,
      label: watering
        ? t('games.garden.waterPlantLabel', {
            species: speciesName(entry.species),
          })
        : binding
          ? t('games.garden.growth.bindPlantLabel', {
              species: speciesName(entry.species),
            })
          : t('games.garden.plantLabel', {
              species: speciesName(entry.species),
              name: roleOf(entry) === 'own' ? names.own : names.partner,
            }),
    };
  });
  const selectedPlant = garden.plants.find((entry) => entry.id === selected);
  const dayFormat = new Intl.DateTimeFormat(resolvedLocale(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
  const ownColour = 'var(--person-own-accent)';
  const partnerColour = 'var(--person-partner-accent)';
  const pressedFormat = new Intl.DateTimeFormat(resolvedLocale(), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const pressed = pressedPlants(garden.plants).map((entry) => ({
    id: entry.id,
    species: entry.species,
    colour: roleOf(entry) === 'own' ? ownColour : partnerColour,
    sent: t('games.garden.growth.pressedSent', {
      name: roleOf(entry) === 'own' ? names.own : names.partner,
      date: pressedFormat.format(entry.sentOn),
    }),
  }));
  const partnerWatered = garden.plants.find(
    (entry) => entry.id === garden.partnerWateredToday,
  );
  const incoming = garden.incoming ?? null;
  const reunionToday = presentation.reunion === 'today';
  const reunionDate = garden.reunionOn
    ? dayFormat.format(garden.reunionOn)
    : null;
  const sceneSentences = gardenSceneSentences(t, presentation, {
    partnerName: names.partner,
    reunionDate,
  });

  const colourOf = (senderId: string) =>
    senderId === currentAccountId ? ownColour : partnerColour;
  const pickedFlowers: BouquetFlower[] = picked
    .map((id) => garden.plants.find((entry) => entry.id === id))
    .filter((entry): entry is GardenPlantView => entry !== undefined)
    .map((entry) => ({
      species: entry.species,
      colour: colourOf(entry.senderId),
    }));
  const bouquet = garden.bouquet ?? null;
  const bouquetFlowers: BouquetFlower[] = (bouquet?.flowers ?? []).map(
    (flower) => ({
      species: flower.species,
      colour: colourOf(flower.senderId),
    }),
  );
  const named = visitorNames(garden.visitorNames);
  const metVisitors = availableAnimals(sharedDays, unlocks);
  const animalName = (kind: GardenAnimal) =>
    t(`games.garden.growth.animals.${kind}`);
  const ownVisitor = (kind: GardenAnimal) =>
    t(`games.garden.growth.visitors.own.${kind}`);
  const growth: SceneGrowth = {
    unlocks,
    sharedDays,
    fresh: new Set(news),
    // Visitors stay away while the garden sleeps (PR 2 sleep phase).
    visitors: presentation.sleep !== 'asleep',
    reduced,
    labels: {
      animal: (kind) =>
        named[kind]
          ? t('games.garden.growth.animalLabelNamed', {
              name: named[kind],
              animal: animalName(kind),
            })
          : t('games.garden.growth.animalLabel', { animal: animalName(kind) }),
      quack: t('games.garden.growth.quack'),
      name: (kind) => named[kind] ?? null,
    },
    call,
    onCall: (kind, came) => {
      const name = named[kind] ?? ownVisitor(kind);
      const plural = kind === 'ducks';
      setAsk(null);
      setStatus(
        came
          ? t(
              plural
                ? 'games.garden.ambience.call.greetedPlural'
                : 'games.garden.ambience.call.greeted',
              { name },
            )
          : t(
              plural
                ? 'games.garden.ambience.call.laterPlural'
                : 'games.garden.ambience.call.later',
              { name },
            ),
      );
    },
    onReaction: (kind, at) => {
      story.reactToVisitor(kind, at);
      const name = named[kind];
      const text = name
        ? t(`games.garden.growth.reactionsNamed.${kind}`, { name })
        : t(`games.garden.growth.reactions.${kind}`);
      setStatus(text);
      // An unnamed visitor asks for a name, right next to its reaction.
      setAsk(name ? null : { kind, text });
      markMoment();
    },
    banner,
  };
  const together = togetherMoments(garden, currentAccountId);
  const celebration = gardenCelebration(clock.day, occasions);
  const firstSnow = isFirstSnowDay(garden.localDate);
  const ambience: SceneAmbience = {
    daytime: clock.daytime,
    season: presentation.season,
    together,
    arrival,
    watering: wateringMoment,
    bounce,
    celebration,
    partnerName: names.partner,
    partnerWordsText: together.partnerWords
      ? t(`games.garden.words.${together.partnerWords}`)
      : null,
    onStatus: setStatus,
  };
  const celebrationText = !celebration
    ? null
    : celebration.kind === 'anniversary'
      ? t('games.garden.ambience.celebration.anniversary')
      : celebration.isViewer
        ? t('games.garden.ambience.celebration.birthdayOwn')
        : t('games.garden.ambience.celebration.birthdayPartner', {
            name: celebration.name || names.partner,
          });
  const firstSnowText = firstSnow ? t('games.garden.ambience.firstSnow') : null;
  const ambienceSentences = [
    t(`games.garden.ambience.daytime.${clock.daytime}`),
    ...(together.bothWatered
      ? [
          t(
            clock.daytime === 'night'
              ? 'games.garden.ambience.doubleMoonbow'
              : 'games.garden.ambience.doubleRainbow',
          ),
        ]
      : []),
    ...(together.bothSent
      ? [t(`games.garden.ambience.together.${togetherSeat(unlocks)}`)]
      : []),
    ...(ambience.partnerWordsText && unlocks.includes('BIRDHOUSE')
      ? [
          t('games.garden.ambience.birdhouseLabel', {
            name: names.partner,
          }),
        ]
      : []),
  ];
  const callVisitor = (kind: GardenAnimal) => {
    setBookOpen(false);
    setVisitorEditing(null);
    setCall({ key: nextMoment(), kind });
    // The book closes; focus returns to its toggle and the scene comes into view.
    window.requestAnimationFrame(() => {
      bookToggle.current?.focus({ preventScroll: true });
      frame.current?.scrollIntoView?.({
        block: 'nearest',
        behavior: reduced ? 'auto' : 'smooth',
      });
    });
  };
  const planeWords =
    incoming?.words != null && !reduced && wordsArriveByPlane(incoming.id);
  const now = new Date();
  const showYear = now.getMonth() === 11 && blooming.length >= 3;

  const acknowledge = async () => {
    if (!api.acknowledgeNews) return;
    const next = await run(
      () => api.acknowledgeNews?.() as Promise<GardenView>,
    );
    if (next) void apply(next);
  };
  const rename = async (name: string) => {
    if (!api.rename) return false;
    const next = await run(
      () => api.rename?.(name || null) as Promise<GardenView>,
    );
    if (!next) return false;
    void apply(next);
    setStatus(
      t('games.garden.growth.renamedStatus', {
        name: next.name ?? t('games.garden.title'),
      }),
    );
    return true;
  };
  const nameVisitor = async (kind: GardenAnimal, name: string) => {
    if (!api.nameVisitor) return;
    const previous = garden;
    const cleaned = cleanVisitorName(name);
    // Optimistic: the row shows the new name at once and rolls back on error.
    setVisitorFailed(null);
    setVisitorEditing(null);
    queryClient.setQueryData<GardenView>(queryKey, (current) =>
      current
        ? {
            ...current,
            visitorNames: withVisitorName(current.visitorNames, kind, cleaned),
          }
        : current,
    );
    const next = await run(
      () =>
        api.nameVisitor?.(
          VISITOR_CODE[kind],
          cleaned || null,
        ) as Promise<GardenView>,
    );
    if (!next) {
      queryClient.setQueryData<GardenView>(queryKey, (current) =>
        current
          ? { ...current, visitorNames: previous.visitorNames ?? [] }
          : current,
      );
      setVisitorFailed({ kind, draft: name });
      setVisitorEditing(kind);
      return;
    }
    void apply(next);
    const saved = visitorNames(next.visitorNames)[kind];
    setStatus(
      saved
        ? t('games.garden.growth.visitors.namedStatus', {
            visitor: ownVisitor(kind),
            name: saved,
          })
        : t('games.garden.growth.visitors.clearedStatus', {
            visitor: ownVisitor(kind),
          }),
    );
    markMoment();
  };
  const askForName = (kind: GardenAnimal) => {
    setSelected(null);
    setVisitorFailed(null);
    setBookOpen(true);
    setVisitorEditing(kind);
  };
  const giveBouquet = async () => {
    if (!api.giveBouquet || picked.length === 0) return;
    const next = await run(
      () => api.giveBouquet?.(picked) as Promise<GardenView>,
    );
    if (!next) return;
    const done = () => {
      setLanding(false);
      void apply(next);
      setBinding(false);
      setPicked([]);
      setStatus(
        t('games.garden.growth.bouquetSentStatus', { name: names.partner }),
      );
    };
    await flyToPartner(() => {}, done);
  };
  const closeBouquet = async (kept: boolean) => {
    if (!bouquet || !api.closeBouquet) return;
    const next = await run(
      () => api.closeBouquet?.(bouquet.id, kept) as Promise<GardenView>,
    );
    if (next) void apply(next);
    return next;
  };
  const keepBouquet = async () => {
    if (!bouquet || !api.saveToMoments) return;
    const saved = await run(async () => {
      // The same painting as on the card, drawn at the kept picture's size.
      const image = await bouquetPng(bouquetFlowers, document.documentElement);
      await api.saveToMoments?.({
        title: t('games.garden.growth.bouquetMemoryTitle', {
          name: names.partner,
        }),
        body: t('games.garden.growth.bouquetMemoryBody'),
        image,
        fileName: 'strauss.png',
      });
      return garden;
    });
    if (!saved) return;
    await closeBouquet(true);
    setStatus(t('games.garden.growth.bouquetKept'));
  };
  const keepYear = async () => {
    if (!api.saveToMoments) return;
    const year = now.getFullYear();
    const saved = await run(async () => {
      const image = await world.current?.snapshot();
      if (!image) throw new Error('garden picture unavailable');
      await api.saveToMoments?.({
        title: t('games.garden.growth.yearMemoryTitle', { year }),
        body: title,
        image,
        fileName: 'garten.png',
      });
      return garden;
    });
    if (!saved) return;
    setYearSaved(true);
    setStatus(t('games.garden.growth.yearSaved'));
  };

  let card: ReactElement | null;
  if (binding) {
    card = (
      <BouquetBindCard
        flowers={pickedFlowers}
        partnerName={names.partner}
        busy={busy}
        onCancel={() => {
          setBinding(false);
          setPicked([]);
        }}
        onGive={() => void giveBouquet()}
      />
    );
  } else if (watering) {
    card = (
      <section className="garden-card" aria-labelledby="garden-card-title">
        <h2 id="garden-card-title">{t('games.garden.waterTitle')}</h2>
        <p>{t('games.garden.waterBody', { name: names.partner })}</p>
        <button
          type="button"
          className="secondary"
          onClick={() => setWatering(false)}
        >
          {t('common.cancel')}
        </button>
      </section>
    );
  } else if (incoming) {
    card = (
      <section
        className="garden-card"
        aria-labelledby="garden-card-title"
        aria-live="polite"
      >
        <h2 id="garden-card-title">
          {t('games.garden.arrivedTitle', { name: names.partner })}
        </h2>
        <div className="garden-arrival">
          <SeedIcon species={incoming.species} colour={partnerColour} />
          <p>
            {t(`games.garden.species.${incoming.species}.arrived`, {
              messenger: messengerName,
            })}
          </p>
        </div>
        {incoming.words && planeWords && !cardOpen ? (
          <button
            type="button"
            className="garden-folded-card garden-plane-note"
            aria-expanded="false"
            disabled={banner !== null}
            onClick={() => {
              const words = incoming.words
                ? t(`games.garden.words.${incoming.words}`)
                : '';
              window.scrollTo?.({ top: 0, behavior: 'smooth' });
              setBanner({
                key: Date.now(),
                text: words,
                onDone: () => {
                  setBanner(null);
                  setCardOpen(true);
                },
              });
            }}
          >
            <span>{t('games.garden.growth.planeNote')}</span>
            <span className="garden-folded-action">
              {t('games.garden.growth.planeOpen')}
            </span>
          </button>
        ) : incoming.words ? (
          cardOpen ? (
            <p className="garden-words-quote person-role-partner">
              {t('games.garden.quoted', {
                words: t(`games.garden.words.${incoming.words}`),
              })}
            </p>
          ) : (
            <button
              type="button"
              className="garden-folded-card"
              aria-expanded="false"
              onClick={() => setCardOpen(true)}
            >
              <span>{t('games.garden.foldedCard')}</span>
              <span className="garden-folded-action">
                {t('games.garden.unfold')}
              </span>
            </button>
          )
        ) : null}
        <button type="button" disabled={busy} onClick={() => void plant()}>
          {t('games.garden.plant')}
        </button>
      </section>
    );
  } else if (reunionToday) {
    card = null;
  } else if (!garden.sentToday) {
    card = (
      <section className="garden-card" aria-labelledby="garden-card-title">
        <h2 id="garden-card-title">
          {t('games.garden.todayTitle', { name: names.partner })}
        </h2>
        <p>
          {t('games.garden.todayBody', {
            messenger: messengerName,
            name: names.partner,
          })}
        </p>
        <fieldset className="garden-choices">
          <legend className="visually-hidden">
            {t('games.garden.chooseSeed')}
          </legend>
          {garden.offer.map((species) => (
            <button
              key={species}
              type="button"
              className="garden-choice"
              aria-pressed={pick === species}
              onClick={() => setPick(species)}
            >
              <SeedIcon species={species} colour={ownColour} />
              <span>{speciesName(species)}</span>
            </button>
          ))}
        </fieldset>
        {pick && flight.wordsOffered ? (
          <div className="garden-words">
            <button
              type="button"
              className="garden-words-toggle"
              aria-expanded={wordsOpen}
              aria-controls="garden-words-options"
              onClick={() => setWordsOpen((open) => !open)}
            >
              <span>
                {words
                  ? t('games.garden.yourWords', {
                      words: t(`games.garden.words.${words}`),
                    })
                  : t('games.garden.wordsQuestion')}
              </span>
              {words ? (
                <span className="garden-words-change">
                  {t('games.garden.change')}
                </span>
              ) : null}
            </button>
            {wordsOpen ? (
              <fieldset
                id="garden-words-options"
                className="garden-words-options"
              >
                <legend className="visually-hidden">
                  {t('games.garden.wordsQuestion')}
                </legend>
                {GARDEN_WORDS.map((code) => (
                  <button
                    key={code}
                    type="button"
                    className="garden-word"
                    aria-pressed={words === code}
                    onClick={() => {
                      setWords((current) => (current === code ? null : code));
                      setWordsOpen(false);
                    }}
                  >
                    {t(`games.garden.words.${code}`)}
                  </button>
                ))}
              </fieldset>
            ) : null}
          </div>
        ) : null}
        <button
          type="button"
          disabled={!pick || busy}
          onClick={() => void send()}
        >
          {t('games.garden.send')}
        </button>
      </section>
    );
  } else if (!garden.partnerSentToday) {
    card = (
      <section className="garden-card" aria-labelledby="garden-card-title">
        <h2 id="garden-card-title">
          {t('games.garden.waitingTitle', { name: names.partner })}
        </h2>
        <p>{t('games.garden.waitingBody', { name: names.partner })}</p>
      </section>
    );
  } else {
    card = (
      <section className="garden-card" aria-labelledby="garden-card-title">
        <h2 id="garden-card-title">{t('games.garden.sharedTitle')}</h2>
        <p>{t('games.garden.sharedBody')}</p>
      </section>
    );
  }

  const sceneLabel = [
    `${title}, ${t(`games.garden.growth.forms.${form}`)}: ${t('games.garden.sceneLabel', { count: garden.plants.length })}`,
    ...sceneSentences,
    ...ambienceSentences,
  ].join('. ');
  const look: WorldLook = {
    season: presentation.season,
    sleep: presentation.sleep,
    lit: presentation.lit,
    reunion: presentation.reunion,
  };
  const daySeed = dayNumber(garden.localDate);
  const rainy = rainyDay(garden.localDate, presentation.season);

  return (
    <div className="page garden-game-page garden-cozy">
      <PageHeader
        title={title}
        className="garden-page-header"
        titleAction={
          <ItemMenuTrigger
            triggerRef={fullscreen.trigger}
            label={t('games.garden.menu')}
            open={menuOpen}
            onOpen={() => setMenuOpen(true)}
          />
        }
      />
      <ItemMenuSheet
        open={menuOpen}
        title={title}
        restoreFocusRef={fullscreen.trigger}
        sheetRef={menuSheet}
        onClose={() => setMenuOpen(false)}
      >
        <ItemMenuOption
          icon="sound"
          title={t('games.garden.story.feedback.sound')}
          hint={t('games.garden.story.feedback.soundHint')}
          selected={story.feedback.sound}
          onClick={() => story.feedback.setSound(!story.feedback.sound)}
        />
        {/* Full screen also turns the Android app to landscape (#2048), so
            it is offered in the native app as well. */}
        <ItemMenuOption
          icon="expand"
          title={t('games.garden.fullscreen.open')}
          onClick={() =>
            leaveItemMenu(menuSheet, fullscreen.openFullscreen, () =>
              setMenuOpen(false),
            )
          }
        />
      </ItemMenuSheet>
      <WorldEnter cover={loadingCard}>
        <div
          ref={frame}
          className={`garden-screen${width > 340 ? ' is-wide' : ''}`}
          data-testid="garden-frame"
          data-season={presentation.season}
          data-sleep={presentation.sleep}
          data-daytime={clock.daytime}
        >
          <GardenWorld
            ref={world}
            plants={scenePlants}
            selectedId={selected}
            watering={watering}
            onSelect={(plantId) => void choosePlant(plantId)}
            gustKey={gustKey}
            celebrationKey={celebrationKey}
            lively
            label={sceneLabel}
            look={look}
            growth={growth}
            ambience={ambience}
            rain={rainy}
            daySeed={daySeed}
            onCue={(cue) => story.feedback.play(cue)}
            story={story.world}
          />
          <GardenHud
            bandRef={band}
            names={names}
            avatars={avatars}
            lit={presentation.lit}
            flight={flight}
            flying={flying}
          />
        </div>
        <GardenFullscreenSheet
          open={fullscreen.open}
          title={title}
          rotateHint={fullscreen.rotateHint}
          trigger={fullscreen.trigger}
          onClose={fullscreen.closeFullscreen}
          frameAttributes={{
            season: presentation.season,
            sleep: String(presentation.sleep),
            daytime: clock.daytime,
          }}
        >
          {fullscreen.open ? (
            <GardenWorld
              plants={scenePlants}
              selectedId={selected}
              watering={watering}
              onSelect={(plantId) => {
                // A plant opens its story on the page, so full screen closes.
                fullscreen.closeFullscreen();
                void choosePlant(plantId);
              }}
              cover
              gustKey={gustKey}
              celebrationKey={celebrationKey}
              lively
              label={sceneLabel}
              look={look}
              growth={growth}
              ambience={ambience}
              rain={rainy}
              daySeed={daySeed}
              onCue={(cue) => story.feedback.play(cue)}
              story={story.world}
            />
          ) : null}
        </GardenFullscreenSheet>
        {celebrationText ? (
          <p
            className="garden-note garden-celebration-note"
            data-testid="garden-celebration"
            data-kind={celebration?.kind}
          >
            {celebrationText}
          </p>
        ) : null}
        {firstSnowText ? (
          <p
            className="garden-note garden-snow-note"
            data-testid="garden-first-snow"
          >
            {firstSnowText}
          </p>
        ) : null}
        {services ? null : (
          <GardenWirHint
            apiBaseUrl={apiBaseUrl}
            accessToken={accessToken}
            accountId={currentAccountId}
            spaceId={spaceId}
            moment={wirMoments}
            quiet={
              busy ||
              landing ||
              watering ||
              binding ||
              bookOpen ||
              wordsOpen ||
              banner !== null ||
              visitorEditing !== null
            }
          />
        )}
        <GardenSleepCard presentation={presentation} />
        {selectedPlant ? (
          <section className="garden-card garden-story" aria-live="polite">
            <div className="garden-story-head">
              <SeedIcon
                species={selectedPlant.species}
                colour={
                  roleOf(selectedPlant) === 'own' ? ownColour : partnerColour
                }
                size={40}
              />
              <h2>{speciesName(selectedPlant.species)}</h2>
              <button
                type="button"
                className="secondary garden-story-close"
                onClick={() => setSelected(null)}
              >
                {t('common.close')}
              </button>
            </div>
            <p>
              {t('games.garden.storySent', {
                name:
                  roleOf(selectedPlant) === 'own'
                    ? t('games.garden.youDative')
                    : names.partner,
                date: dayFormat.format(selectedPlant.sentOn),
              })}
            </p>
            <p>
              {selectedPlant.species === 'TULIP' &&
              selectedPlant.stage >= 1 &&
              shownStage('TULIP', selectedPlant.stage, garden.localDate) <
                Math.max(selectedPlant.stage, 2)
                ? t('games.garden.growth.restingTulip')
                : t(
                    `games.garden.stages.${selectedPlant.stage}` as 'games.garden.stages.0',
                  )}
              {selectedPlant.species === 'MOONFLOWER' &&
              selectedPlant.stage === 3
                ? ` ${t('games.garden.growth.moonGlow')}`
                : null}
            </p>
            {selectedPlant.words ? (
              <p
                className={`garden-words-quote person-role-${roleOf(selectedPlant)}`}
              >
                {t('games.garden.quoted', {
                  words: t(`games.garden.words.${selectedPlant.words}`),
                })}
              </p>
            ) : null}
          </section>
        ) : null}
        {story.card}
        {problem ? (
          <ProblemState error={problem} onRetry={() => setProblem(null)} />
        ) : null}
        {presentation.reunion === 'soon' && reunionDate ? (
          <GardenReunionSoonCard date={reunionDate} />
        ) : null}
        {reunionToday ? (
          <GardenReunionTodayCard
            canSave={garden.plants.length > 0}
            localDate={garden.localDate}
            picture={() => world.current?.snapshot() ?? Promise.resolve(null)}
            save={api.saveMoment ?? defaultSaveMoment}
          />
        ) : null}
        {news.length > 0 ? (
          <GardenNewsCard
            news={news}
            form={form}
            busy={busy}
            onDone={() => void acknowledge()}
          />
        ) : null}
        {bouquet ? (
          <BouquetReceivedCard
            flowers={bouquetFlowers}
            partnerName={names.partner}
            messengerName={messengerName}
            busy={busy}
            onThanks={() => void closeBouquet(false)}
            onKeep={() => void keepBouquet()}
          />
        ) : null}
        {card}
        {!watering && !binding ? (
          <div className="garden-tools">
            {!reunionToday &&
            garden.wateredToday == null &&
            garden.plants.length > 0 ? (
              <button
                type="button"
                className="secondary garden-water"
                aria-label={t('games.garden.water')}
                onClick={() => {
                  setSelected(null);
                  setWatering(true);
                }}
              >
                <span className="garden-tool-tag">
                  {t('games.garden.waterTool')}
                </span>
              </button>
            ) : null}
            {blooming.length >= 2 && !garden.gaveBouquetToday ? (
              <button
                type="button"
                className="secondary garden-tool-bouquet"
                onClick={() => {
                  setSelected(null);
                  setBookOpen(false);
                  setPicked([]);
                  setBinding(true);
                }}
              >
                <span className="garden-tool-tag">
                  {t('games.garden.growth.bind')}
                </span>
              </button>
            ) : null}
            <button
              ref={bookToggle}
              type="button"
              className="secondary garden-tool-book"
              aria-expanded={bookOpen}
              aria-controls="garden-book"
              onClick={() => setBookOpen((open) => !open)}
            >
              <span className="garden-tool-tag">
                {t('games.garden.growth.book')}
              </span>
            </button>
          </div>
        ) : null}
        {bookOpen ? (
          <div id="garden-book">
            <GardenBook
              name={garden.name ?? null}
              form={form}
              discovered={garden.discovered ?? []}
              unlocks={unlocks}
              colour={ownColour}
              busy={busy}
              onRename={rename}
              pressed={<GardenPressedFlowers flowers={pressed} />}
              visitors={
                <GardenVisitors
                  met={metVisitors}
                  names={named}
                  editing={visitorEditing}
                  busy={busy}
                  failed={visitorFailed}
                  onEdit={(kind) => {
                    setVisitorFailed(null);
                    setVisitorEditing(kind);
                  }}
                  onName={(kind, name) => void nameVisitor(kind, name)}
                  onCall={callVisitor}
                />
              }
              story={story.book}
            />
          </div>
        ) : null}
        {showYear ? (
          <GardenYearCard
            year={now.getFullYear()}
            busy={busy}
            saved={yearSaved}
            onSave={() => void keepYear()}
          />
        ) : null}
        {partnerWatered ? (
          <p className="garden-note">
            {roleOf(partnerWatered) === 'own'
              ? t('games.garden.partnerWateredYours', {
                  name: names.partner,
                  species: speciesName(partnerWatered.species),
                })
              : t('games.garden.partnerWatered', {
                  name: names.partner,
                  species: speciesName(partnerWatered.species),
                })}
          </p>
        ) : null}
        <div className="garden-status-line" ref={statusLine}>
          <p className="garden-status" role="status" aria-live="polite">
            {status}
          </p>
          {ask && ask.text === status && !named[ask.kind] ? (
            <button
              type="button"
              className="tertiary garden-status-ask"
              aria-controls="garden-book"
              onClick={() => askForName(ask.kind)}
            >
              {t(`games.garden.growth.askName.${ask.kind}`)}
            </button>
          ) : null}
          {story.note}
        </div>
        {garden.plants.length < FOOTNOTE_UNTIL_PLANTS ? (
          <p className="garden-footnote">{t('games.garden.footnote')}</p>
        ) : null}
        {api.loadHistory ? (
          <GardenHistory
            accountId={currentAccountId}
            spaceId={spaceId}
            load={api.loadHistory}
            today={garden.localDate}
            names={names}
            version={garden}
          />
        ) : null}
        {story.dialog}
      </WorldEnter>
    </div>
  );
}
