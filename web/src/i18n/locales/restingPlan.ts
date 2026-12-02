/** A plan that rests with its wish until the couple plans it again. */
const restingPlan = {
  row: 'Euer Plan ruht',
  state: 'Dieser Plan ruht',
  noDate: 'Zurzeit ohne Termin',
  returnHint: 'Der Plan ruht, nichts geht verloren',
  returnBodyUndated:
    'Der Wunsch ist wieder offen, der Plan ruht bei ihm. Fotos, Dateien, Kommentare und Listen bleiben.',
  returned: 'Wieder ein Wunsch. Der Plan ruht.',
  undo: 'Rückgängig',
  undoConflict:
    'Nicht rückgängig gemacht: Plan oder Wunsch wurden inzwischen geändert.',
  undoFailed: 'Das hat nicht geklappt. Es wurde nichts geändert.',
  unlink: 'Verknüpfung zum Wunsch lösen',
  unlinkHint: 'Der Plan bleibt, der Wunsch ist wieder offen',
  unlinked: 'Verknüpfung gelöst. Der Wunsch ist wieder offen.',
  restored: 'Euer Plan ist wieder da.',
  deleted: 'Plan gelöscht.',
  completeKeeps: 'Der ruhende Plan bleibt beim Wunsch.',
  again: {
    action: 'Wieder planen',
    hint: 'Mit Ort, Fotos und allem, was dazugehört',
    title: 'Wann soll es sein?',
    formerHelp: 'Das war euer alter Termin. Er liegt noch vor euch.',
    other: 'Anderer Termin',
    none: 'Noch ohne Termin',
    noneHelp: 'Ihr könnt den Termin später festlegen.',
    dateMissing: 'Wählt ein Datum oder „Noch ohne Termin“.',
  },
  contents: {
    photos_one: '{{count}} Foto',
    photos_other: '{{count}} Fotos',
    files_one: '{{count}} Datei',
    files_other: '{{count}} Dateien',
    comments_one: '{{count}} Kommentar',
    comments_other: '{{count}} Kommentare',
    deleted: 'Mit dem Plan gelöscht werden: {{items}}.',
    none: 'Er hat keine Fotos, Dateien oder Kommentare.',
    unknown: 'Seine Fotos, Dateien und Kommentare werden mit gelöscht.',
  },
  delete: {
    action: 'Endgültig löschen',
    menu: 'Ruhenden Plan löschen',
    title: 'Plan endgültig löschen?',
    body: '{{contents}} Listen, Notizen und Erinnerungen, die mit dem Plan verbunden sind, bleiben. Der Wunsch ist wieder offen.',
    bodyResting:
      '{{contents}} Listen, Notizen und Erinnerungen, die mit dem Plan verbunden sind, bleiben. Der Wunsch bleibt offen.',
    bodyCompleted:
      '{{contents}} Listen, Notizen und Erinnerungen, die mit dem Plan verbunden sind, bleiben. Der Wunsch bleibt erfüllt.',
  },
  wishDelete: {
    menu: 'Wunsch löschen',
    hint: 'Der ruhende Plan wird mit gelöscht',
    body: 'Der Wunsch wird gelöscht und mit ihm der ruhende Plan „{{title}}“. {{contents}} Listen, Notizen und Erinnerungen, die mit dem Plan verbunden sind, bleiben.',
  },
  link: {
    question:
      'Bei diesem Wunsch ruht schon der Plan „{{title}}“. Was soll mit ihm geschehen?',
    keep: 'Als eigenen Plan weiterführen, ohne Termin und ohne den Wunsch',
    delete: 'Endgültig löschen. {{contents}}',
  },
};

export default restingPlan;
