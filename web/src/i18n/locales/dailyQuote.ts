const dailyQuote = {
  quoteText: '„{{text}}“',
  originalLanguage: 'Original auf {{language}}',
  catalog: {
    categories: {
      love: 'Liebe & Partnerschaft',
      friendship: 'Freundschaft',
      motivation: 'Motivation & Erfolg',
      humor: 'Humor & Witzig',
      life: 'Lebensweisheiten',
      nature: 'Natur & Ruhe',
      travel: 'Reisen & Abenteuer',
      courage: 'Mut & Neuanfang',
      selfcare: 'Selbstfürsorge & Gelassenheit',
      together: 'Gemeinsame Erlebnisse & Alltag',
    },
  },
  title: 'Spruch des Tages',
  pro: 'Pro',
  loading: 'Dein Spruch für heute wird geladen …',
  discovery: 'Ein kleiner täglicher Impuls, der zu dir passt.',
  discoveryMeta: 'Mit eimir. Pro verfügbar.',
  empty: 'Heute ist kein Spruch verfügbar.',
  emptyMeta: 'Morgen gibt es wieder einen neuen Spruch.',
  unavailable: 'Der Spruch des Tages ist gerade nicht verfügbar.',
  unavailableOffline:
    'Offline – dein Spruch des Tages wird nach dem Verbinden wieder angezeigt.',
  settingsSaved: 'Gespeichert.',
  categories: 'Rubriken',
  preferencesLoading: 'Deine Auswahl wird geladen …',
  preferencesUnavailable: 'Deine Auswahl ist gerade nicht verfügbar.',
  preferencesOffline:
    'Offline – deine Auswahl wird nach dem Verbinden wieder verfügbar.',
  saveError: 'Deine Auswahl konnte nicht gespeichert werden.',
  conflict: 'Deine Auswahl wurde inzwischen auf einem anderen Gerät geändert.',
  reload: 'Aktuelle Auswahl laden',
  quoteAttribution: '— {{author}}, {{source}}',
  quoteAttributionAuthorOnly: '— {{author}}',
} as const;

export default dailyQuote;
