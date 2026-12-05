const notificationSettings = {
  title: 'Wobei wir dir Bescheid sagen',
  sharedActivityDescription:
    'Kommentare, Fotoreaktionen, Notizen und Erinnerungen',
  closenessDescription:
    'Gedanken, Küsse, Nachfragen, Momente, Listen und Garten',
  individual: 'Einzeln',
  dates: 'Wichtige Tage',
  mixed: 'Unterschiedlich eingestellt',
  groupSaving: 'Auswahl wird gespeichert …',
  groupSaved: 'Auswahl gespeichert.',
  groupFailed:
    'Nicht alles wurde gespeichert. Bestätigte Änderungen bleiben erhalten. Prüfe die Auswahl und versuche es erneut.',
  sharedActivity: 'Gemeinsames',
  closeness: 'Nähe',
  recaps: 'Rückblicke',
  recapsDescription: 'Wenn ein Rückblick fertig ist oder wächst',
  recapReady: 'Fertige Rückblicke',
  comment: 'Kommentare, Reaktionen und Notizen',
  commentDescription: 'Neue Kommentare werden im Posteingang gesammelt.',
  commentPushDescription:
    'Push für neue Kommentare, Fotoreaktionen und gemeinsame Notizen deines Partners. Ruhezeiten gelten für beide.',
  commentPushDescriptionNamed:
    'Push für neue Kommentare, Fotoreaktionen und gemeinsame Notizen von {{partner}}. Ruhezeiten gelten für beide.',
  commentEmailDescription: 'Höchstens eine neutrale E-Mail pro Stunde.',
  reminder: 'Fällige Erinnerungen',
  reminderCreated: 'Neue Erinnerungen',
  experience: 'Geteilte Momente',
  collectionSent: 'Geschickte Listen',
  gardenSeed: 'Euer Garten',
  thinking: 'Ich denke an dich',
  kiss: 'Ein Kuss',
  checkIn: 'Wie geht’s dir?',
  inApp: 'In der App',
  push: 'Push',
  email: 'E-Mail',
  destination: 'an {{email}}',
  noAddress: 'Für E-Mails brauchst du eine bestätigte primäre Account-Adresse.',
  changeAddress: 'Account-E-Mail verwalten',
  transportUnavailable:
    'E-Mail-Versand ist auf dieser Installation nicht verfügbar.',
  pushUnavailable: 'Push ist derzeit nicht verfügbar.',
  browserPermissionDenied:
    'Erlaube Benachrichtigungen für eimir. in den Einstellungen dieses Browsers.',
  browserOtherAccount:
    'Push ist hier mit einem anderen Konto verbunden. Schalte ihn in diesem Konto aus, um ihn hier zu aktivieren.',
  browserUpdatePending:
    'Öffne eimir. neu, sobald das Browser-Update bereit ist.',
  browserOffline:
    'Du bist offline. Versuche es erneut, sobald du verbunden bist.',
  onboardingTitle: 'Benachrichtigungen aktivieren?',
  onboardingIntro:
    'Erfahre, wenn dein Partner etwas mit dir teilt oder eine Erinnerung fällig ist. Kleine Impulse erinnern euch gelegentlich an eure gemeinsame Zeit. Du kannst sie jederzeit einzeln ausschalten.',
  onboardingIntroNamed:
    'Erfahre, wenn {{partner}} etwas mit dir teilt oder eine Erinnerung fällig ist. Kleine Impulse erinnern euch gelegentlich an eure gemeinsame Zeit. Du kannst sie jederzeit einzeln ausschalten.',
  onboardingPromptsFailed:
    'Push ist eingerichtet. Kleine Impulse konnten noch nicht aktiviert werden. Versuche es erneut oder ändere die Auswahl später in den Einstellungen.',
  onboardingActivate: 'Aktivieren',
  onboardingActivating: 'Wird aktiviert …',
  onboardingContinue: 'Im Hintergrund fortfahren',
  onboardingSavingPrompts: 'Wird gespeichert …',
  onboardingPushReady:
    'Push ist aktiv. Deine Auswahl für kleine Impulse wird gespeichert.',
  onboardingLater: 'Später',
  onboardingOffline:
    'Du bist gerade offline. Benachrichtigungen wurden noch nicht aktiviert.',
  deviceIntro:
    'Hinweise zeigen, was passiert ist, etwa Namen, Titel, Termine und kurze Auszüge. Ob sie auf dem gesperrten Bildschirm vollständig erscheinen, entscheidet deine Android-Einstellung für sensible Inhalte. Die Inhalte werden für den Versand verschlüsselt. Google oder dein Push-Dienst erhält eine Installationskennung und Verbindungsdaten.',
  iosDeviceIntro:
    'Auf deinem Gerät erscheint ein neutraler Hinweis. Wenn du darauf tippst, öffnet eimir. den Inhalt nach der Anmeldung.',
  deviceLoading: 'Push-Einrichtung wird geprüft …',
  deviceUnavailable: 'Push ist auf dieser Installation nicht verfügbar.',
  deviceOff: 'Push ist auf diesem Gerät aus.',
  deviceConnecting: 'Verbindung zum Push-Dienst wird hergestellt …',
  deviceDisconnecting: 'Push wird auf diesem Gerät ausgeschaltet …',
  deviceOn: 'Push ist auf diesem Gerät aktiv.',
  deviceError:
    'Die Verbindung konnte nicht eingerichtet werden. Versuche es erneut.',
  deviceDisableFailed: 'Ausschalten fehlgeschlagen. Versuche es erneut.',
  deviceDiagnostic: 'Testversion: {{code}}',
  deviceNoDistributor:
    'Es ist noch kein Push-Dienst auf diesem Gerät installiert oder ausgewählt.',
  devicePermissionDenied:
    'Benachrichtigungen sind für eimir. auf diesem Gerät nicht erlaubt.',
  deviceOpenSettings: 'Geräteeinstellungen öffnen',
  deviceUnsupported:
    'Dein Push-Dienst wird von dieser eimir.-Installation nicht unterstützt. Die Person, die eure Installation betreut, kann ihn freigeben.',
  deviceStatusUnavailable:
    'Der Push-Status konnte gerade nicht geprüft werden. Versuche es gleich noch einmal.',
  deviceCleanupPending:
    'Auf diesem Gerät ist Push aus. Die alte Verbindung wird beim nächsten Start entfernt.',
  policyUnavailable: 'Für diesen Ereignistyp derzeit nicht verfügbar.',
  unavailable: 'Dieser Kanal ist derzeit nicht verfügbar.',
  loading: 'Deine Benachrichtigungen werden geladen …',
  empty: 'Für dich sind noch keine Ereignisse verfügbar.',
  quietHoursTitle: 'Ruhezeiten',
  quietHoursIntro:
    'Push- und E-Mail-Nachrichten für Partnergesten warten bis danach. Deine In-App-Auswahl bleibt unverändert; fällige Erinnerungen folgen ihrer gewählten Uhrzeit.',
  quietHoursIntroNamed:
    'Push- und E-Mail-Nachrichten zu Gesten von {{partner}} warten bis danach. Deine In-App-Auswahl bleibt unverändert; fällige Erinnerungen folgen ihrer gewählten Uhrzeit.',
  quietHoursTimezone: 'Die Zeiten richten sich automatisch nach deinem Gerät.',
  quietHoursEnable: 'Ruhezeit aktivieren',
  quietHoursStart: 'Von',
  quietHoursEnd: 'Bis',
  quietHoursInvalid: 'Wähle zwei unterschiedliche Uhrzeiten.',
  quietHoursSave: 'Ruhezeit speichern',
  quietHoursSaving: 'Ruhezeit wird gespeichert …',
  quietHoursSaved: 'Ruhezeit gespeichert.',
  quietHoursUnsaved: 'Noch nicht gespeichert.',
  quietHoursActive: 'Täglich {{start}}–{{end}} Uhr.',
  quietHoursOff: 'Ruhezeit ist aus.',
  quietHoursFailed:
    'Ruhezeit nicht gespeichert. Deine Eingabe bleibt erhalten; versuche es erneut.',
  off: 'Aus',
  when: 'Wann',
  birthdayOf: 'Geburtstag von {{name}}',
  pushNotSetUp: 'Push noch nicht eingerichtet',
  pushNotPossible: 'Push gerade nicht möglich',
  emailNotPossible: 'E-Mail gerade nicht möglich',
  startsWhenSetUp: 'Startet, sobald Push eingerichtet ist',
  pushOn: 'Push ist auf diesem Gerät an',
  pushOnBrowser: 'Push ist in diesem Browser an',
  pushOff: 'Push ist auf diesem Gerät aus',
  pushOffBrowser: 'Push ist in diesem Browser aus',
  pushOffHint: 'Dann siehst du Neues erst, wenn du eimir. öffnest.',
  pushNotHere: 'Push kommt hier gerade nicht an',
  pushNotInBrowser: 'Dieser Browser kann kein Push empfangen.',
  pushTurnOn: 'Einschalten',
  pushTurnOff: 'Ausschalten',
  pushCheck: 'Erneut prüfen',
  pushPickService: 'Push-Dienst auswählen',
  pushContents: 'Was Push zeigt',
} as const;

export default notificationSettings;
