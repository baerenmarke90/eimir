/** Optional quick facts of a Wish and the guided result on Wishes (#2593). */
const wishFacts = {
  tool: 'Eckdaten',
  sheetTitle: 'Eckdaten',
  hint: 'Alles freiwillig. So findet „Wonach ist euch heute?“ den Wunsch.',
  durationLegend: 'Dauer',
  placeLegend: 'Ort',
  costLegend: 'Kosten',
  duration: {
    LONGER: 'länger',
  },
  place: {
    HOME: 'Zuhause',
    OUT: 'Unterwegs',
  },
  cost: {
    MORE: 'mehr',
  },
  editChip: 'Eckdaten bearbeiten: {{label}}',
  clear: 'Eckdaten entfernen',
  filter: {
    title: 'Wünsche filtern',
    open: 'Wünsche filtern',
    openActive_one: 'Wünsche filtern, {{count}} Filter aktiv',
    openActive_other: 'Wünsche filtern, {{count}} Filter aktiv',
    hint: 'Dauer, Ort und Kosten zeigen nur Wünsche mit passenden Eckdaten.',
  },
  guide: {
    maybe: 'Könnte auch passen',
    missing: {
      duration: 'Wie lange dauert das ungefähr?',
      place: 'Eher daheim oder unterwegs?',
      cost: 'Was kostet das ungefähr?',
    },
    missingFor: '{{question}} „{{title}}“',
    ideas: 'Dazu aus den Date-Ideen',
    ideasPro: 'Mit Pro kommen passende Date-Ideen dazu.',
    ideasOffline: 'Die Date-Ideen kommen dazu, sobald ihr wieder online seid.',
    allWishes: 'Alle Wünsche zeigen',
    noMatch: 'Noch passt keiner eurer Wünsche zu heute.',
    fits: '„{{title}}“ passt jetzt.',
    doesNotFit: '„{{title}}“ passt heute nicht.',
    fillFailed: 'Das hat nicht geklappt. Versucht es bitte noch einmal.',
  },
};

export default wishFacts;
