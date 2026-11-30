const partnerLocation = {
  settingsTitle: 'Standort & Entfernung',
  settingsEyebrow: 'Einstellungen · Beziehung',
  settingsEntryIntro:
    'Zeige auf Wunsch, wie viele Kilometer zwischen euch liegen.',
  pro: 'Pro',
  partnerFallback: 'dein Partner',
  loading: 'Einstellungen werden geladen …',
  loadFailed: 'Die Einstellungen konnten nicht geladen werden.',
  levelTitle: 'Was {{partner}} sieht',
  levelDistance: 'Nur Entfernung',
  levelDistanceHint: 'Auf „Wir“ z. B. „340 km zwischen euch“, gerundet.',
  levelMap: 'Entfernung und Kartenbereich',
  levelMapHint:
    'Zusätzlich ein Bereich von mindestens 1,5 km auf eurer Karte, kein genauer Punkt.',
  levelMapShort: 'Auch auf der Karte',
  levelMapHintPrecise:
    'Zusätzlich ein Bereich ab etwa 200 m auf eurer Karte, kein genauer Punkt.',
  seesNow: 'Das kann {{partner}} gerade sehen',
  seesLast: 'Zuletzt bestätigt: Das konnte {{partner}} sehen',
  seesMissing: 'Für {{partner}} freigegeben',
  seesDistance: 'Eure Entfernung, grob',
  seesDistancePrecise: 'Eure Entfernung, so fein wie möglich',
  seesDistanceDevice: 'Eure Entfernung, von diesem Handy aus grob',
  seesMap: 'Eure Entfernung und einen Bereich von mindestens 1,5 km',
  seesMapPrecise: 'Eure Entfernung und einen Bereich ab etwa 200 m',
  seesMapDevice:
    'Eure Entfernung und einen Bereich, von diesem Handy aus mindestens 1,5 km',
  untilEnd: 'Bis {{end}}',
  untilStop: 'Bis du es beendest',
  positionMissing:
    'Es liegt kein aktueller Standort von dir vor. Sobald einer da ist, kann {{partner}} das sehen.',
  deviceBlocked:
    'Dieses Gerät darf deinen Standort nicht lesen und aktualisiert ihn deshalb nicht.',
  nothingShared: 'Du teilst nichts',
  lastConfirmed: 'Zuletzt bestätigt',
  unverified:
    'Das konnte gerade nicht geprüft werden und kann sich geändert haben.',
  stoppingTitle: 'Noch nicht beendet',
  stoppingBody:
    'Bis die Verbindung wieder steht, kann {{partner}} noch sehen, was du geteilt hast. Lass diese Seite so lange offen.',
  endingTitle: 'Die gewählte Zeit ist um',
  endingBody: 'eimir. prüft gerade, ob das Teilen beendet ist.',
  unknownTitle: 'Gerade nicht zu erkennen, was du teilst',
  unavailableBody:
    'Solange ist nichts von dir sichtbar. Deine Freigabe ist noch gespeichert.',
  sharingTitle: 'Was du teilst',
  whenSharingTitle: 'Wenn du teilst',
  stopFailed: 'Das Beenden ist nicht bestätigt. Versuche es bitte noch einmal.',
  changedElsewhere:
    'Deine Freigabe hat sich inzwischen geändert. Es wurde nichts gespeichert. Sieh dir bitte den neuen Stand an.',
  precisionEndsStored:
    'Wenn du etwas änderst, endet damit auch deine gespeicherte Freigabe.',
  confirmPrecisionTitle: 'Genauer teilen?',
  confirmPrecisionBody:
    'Unter 2 km kann {{partner}} dann eine feinere Entfernung sehen, wenn ihr beide genau teilt. Dein Standort wird auf etwa 100 m gerundet, nie deine Adresse.',
  confirmPrecisionBodyMap:
    'Auf eurer Karte kann {{partner}} dann einen Bereich ab etwa 200 m sehen statt mindestens 1,5 km, und unter 2 km eine feinere Entfernung, wenn ihr beide genau teilt. Dein Standort wird auf etwa 100 m gerundet, nie deine Adresse.',
  confirmPrecision: 'Genauer teilen',
  permissionUnchanged:
    'Ohne Standortfreigabe geht das nicht. Es wurde nichts geändert.',
  mapRowHint: 'Was {{partner}} dir zeigt',
  ownDecision:
    'Du entscheidest nur für dich, und {{partner}} entscheidet selbst. Es gibt keinen Verlauf.',
  statusActiveUntil: 'Wird geteilt · bis {{end}}',
  statusActiveIndefinite: 'Wird geteilt · bis du es beendest',
  statusExpired: 'Die gewählte Zeit ist vorbei. Es wird nichts mehr geteilt.',
  statusSuspended:
    'Pausiert, weil eimir. Pro gerade nicht aktiv ist. Es wird nichts geteilt.',
  statusSuspendedConfirm:
    'Pausiert. Es wird nichts geteilt, bis du dein Teilen erneut bestätigst.',
  statusPartnerChanged:
    'Deine Freigabe galt einer früheren Verbindung. Es wird nichts geteilt.',
  endToday: 'heute, {{time}}',
  endTomorrow: 'morgen, {{time}}',
  stop: 'Teilen beenden',
  shareAgain: 'Wieder teilen',
  shared: 'Du teilst jetzt die Entfernung.',
  sharedMap: 'Du teilst jetzt Entfernung und Kartenbereich.',
  durationSaved: 'Dauer gespeichert.',
  levelSaved: 'Auswahl gespeichert.',
  stopped: 'Teilen beendet.',
  writeFailed: 'Das hat nicht geklappt. Versuche es bitte noch einmal.',
  durationLegend: 'Wie lange',
  durationHour: '1 Stunde',
  durationEvening: 'Bis heute Abend',
  durationIndefinite: 'Dauerhaft',
  durationIndefiniteHint: 'Läuft, bis du es hier beendest.',
  levelLegend: 'Was geteilt wird',
  precisionTitle: 'Wie genau',
  precisionIntro:
    'Gilt für Entfernung und Karte. Die Entfernung ist nur so genau wie die gröbere Wahl von euch beiden.',
  precisionLegend: 'Wie genau du teilst',
  precisionApproximate: 'Ungefähr',
  precisionApproximateHint:
    'Eine grobe Entfernung, nie näher als 2 km. Kartenbereich mindestens 1,5 km.',
  precisionPrecise: 'Genau',
  precisionPreciseHint:
    'Eine feinere Entfernung unter 2 km und ein Kartenbereich ab etwa 200 m. Dein Handy rundet auf etwa 100 m, bevor etwas gesendet wird – nie deine Adresse.',
  precisionSaved: 'Genauigkeit gespeichert.',
  precisionApproximateOnly:
    'Android gibt eimir. nur deinen ungefähren Standort frei, deshalb wird weiter ungefähr geteilt. Für „Genau“ erlaube in den Android-Einstellungen den genauen Standort.',
  precisionApproximateOnlyShort:
    'Du teilst ungefähr, weil Android den genauen Standort nicht freigegeben hat.',
  confirmDistanceTitle: 'Entfernung teilen?',
  confirmDistanceBody:
    '{{partner}} sieht dann auf „Wir“, wie viele Kilometer zwischen euch liegen – gerundet, nie deinen Ort.',
  confirmDistanceBodyPrecise:
    '{{partner}} sieht dann auf „Wir“ eine feinere Entfernung – nie deinen Ort.',
  confirmMapTitle: 'Auch auf der Karte zeigen?',
  confirmMapBody:
    'Neu sichtbar wird ein ungefährer Bereich von mindestens 1,5 km auf eurer Karte – kein genauer Punkt und kein Verlauf.',
  confirmMapBodyPrecise:
    'Neu sichtbar wird ein Bereich ab etwa 200 m auf eurer Karte – kein genauer Punkt und kein Verlauf.',
  confirmShare: 'Entfernung teilen',
  confirmShareMap: 'Bereich zeigen',
  durationTitle: 'Wie lange teilen?',
  durationSave: 'Dauer speichern',
  permissionNeeded:
    'Ohne Standortfreigabe kann eimir. keine Entfernung teilen. Es wurde nichts geteilt.',
  locationUnavailable:
    'Dein Standort ist gerade nicht verfügbar. eimir. versucht es beim nächsten Öffnen erneut.',
  proTitle: 'Gehört zu eimir. Pro',
  proBody:
    'Mit eimir. Pro kannst du auf Wunsch zeigen, wie viele Kilometer zwischen euch liegen. Jede Person entscheidet selbst, was sie teilt.',
  proAction: 'eimir. Pro ansehen',
  unavailable: 'Gerade nicht verfügbar.',
  deviceTitleApp: 'Auf diesem Handy',
  deviceTitleBrowser: 'In diesem Browser',
  backgroundLabel: 'Auch aktuell halten, wenn eimir. zu ist',
  backgroundHint:
    'Nutzt nur Standorte, die dein Handy ohnehin ermittelt. Kein zusätzliches GPS.',
  backgroundNeedsSharing: 'Verfügbar, solange du teilst.',
  backgroundDenied:
    'Android erlaubt den Standort nur beim Öffnen. Wähle in den Android-Einstellungen „Immer zulassen“, wenn du das möchtest.',
  backgroundOn: 'Bleibt aktuell, auch wenn eimir. zu ist.',
  backgroundOff: 'Wird nur noch beim Öffnen aktualisiert.',
  permissionGranted: 'Ungefährer Standort erlaubt',
  permissionGrantedPrecise: 'Genauer Standort erlaubt',
  permissionGrantedAny: 'Standort erlaubt',
  permissionDenied: 'Standort nicht erlaubt',
  permissionPrompt: 'Standort noch nicht erlaubt',
  permissionUnsupported: 'Auf diesem Gerät nicht verfügbar',
  permissionChangeApp: 'In den Android-Einstellungen ändern',
  permissionChangeBrowser:
    'Änderbar in den Website-Einstellungen deines Browsers.',
  permissionAllow: 'Standort erlauben',
  sourceTitle: 'Dein Standort kommt von',
  sourceThis: 'Diesem Gerät',
  sourceOtherDevice: 'Einem anderen Gerät',
  sourceNone: 'Gerade keinem Gerät',
  sourceNoneHint: 'Nimm das Gerät, das du immer dabeihast.',
  sourceOld: 'Zuletzt {{time}}',
  sourceMissing: 'Noch kein Standort. Öffne dort kurz eimir.',
  sourceUse: 'Dieses Gerät verwenden',
  sourceConfirmTitle: 'Dieses Gerät verwenden?',
  sourceConfirmBody:
    'Dein Standort kommt dann von hier, nicht mehr von: {{device}}.',
  sourceConfirmBodyNone: 'Dein Standort kommt dann von hier.',
  sourceTaken: 'Dein Standort kommt jetzt von hier',
  sourceDenied:
    'Dieses Gerät darf deinen Standort nicht lesen. Es bleibt alles, wie es war.',
  sourceUnmeasured:
    'Dein Standort ist hier gerade nicht verfügbar. Es bleibt alles, wie es war.',
  onboardingTitle: 'Wie viele Kilometer liegen gerade zwischen euch?',
  onboardingIntro:
    'Wenn du möchtest, sieht {{partner}} auf „Wir“, wie viele Kilometer zwischen euch liegen.',
  onboardingCoarse: 'Nur eine grobe Entfernung, kein Ort.',
  onboardingPrecise: 'Eine feinere Entfernung, nie deine Adresse.',
  onboardingEnergy: 'Kein Verlauf, stromsparend, kein GPS.',
  onboardingEnergyPrecise:
    'Kein Verlauf. Genauer gemessen wird nur, wenn du eimir. öffnest.',
  onboardingStop:
    'Erst geteilt, wenn du zustimmst. Jederzeit in den Einstellungen beenden.',
  onboardingShare: 'Entfernung teilen',
  onboardingLater: 'Nicht jetzt',
  onboardingOffline: 'Du bist offline. Versuche es, sobald du verbunden bist.',
  disclosureTitle: 'Auch aktuell, wenn eimir. geschlossen ist?',
  disclosureBody:
    'eimir. erfasst dann deinen ungefähren Standort im Hintergrund, auch wenn die App geschlossen ist oder nicht verwendet wird, damit {{partner}} eure Entfernung aktuell sieht.',
  disclosureBodyMap:
    'eimir. erfasst dann deinen ungefähren Standort im Hintergrund, auch wenn die App geschlossen ist oder nicht verwendet wird, damit {{partner}} eure Entfernung und deinen ungefähren Bereich aktuell sieht.',
  disclosureBodyPrecise:
    'eimir. erfasst dann deinen Standort – auf etwa 100 m gerundet – im Hintergrund, auch wenn die App geschlossen ist oder nicht verwendet wird, damit {{partner}} eure Entfernung aktuell sieht.',
  disclosureBodyMapPrecise:
    'eimir. erfasst dann deinen Standort – auf etwa 100 m gerundet – im Hintergrund, auch wenn die App geschlossen ist oder nicht verwendet wird, damit {{partner}} eure Entfernung und deinen Bereich aktuell sieht.',
  disclosurePassivePrecise:
    'Nur Standorte, die dein Handy oder andere Apps sowieso ermitteln. eimir. startet im Hintergrund kein GPS.',
  disclosurePassive:
    'Nur Standorte, die dein Handy sowieso kennt. Kein GPS, kaum Akku.',
  disclosurePurpose:
    'Nur für die Entfernung zu {{partner}}, nie für Werbung, kein Verlauf.',
  disclosureStop: 'Jederzeit hier ausschalten.',
  disclosureAndroidHint:
    'Android zeigt danach „Immer zulassen“. Wähle dort diese Option.',
  disclosureContinue: 'Weiter zu den Einstellungen',
  disclosureForegroundOnly: 'Nur beim Öffnen',
  distanceNear: 'Ihr seid gerade ganz nah beieinander',
  distanceBetween: '{{distance}} zwischen euch',
  distanceCloseUnder: 'Weniger als {{distance}} zwischen euch',
  distanceCloseUnderShort: 'Unter {{distance}}',
  distanceAsOfToday: 'heute, {{time}}',
  distanceAsOfYesterday: 'gestern, {{time}}',
  distanceAsOfDate: '{{date}}, {{time}}',
  distanceAsOfLabel: 'Stand {{time}}',
  distanceOpenMap: 'Auf der Karte ansehen',
  distanceOwnMissing: 'Dein Standort fehlt',
  distanceOwnMissingAction: 'Einschalten',
  distanceShareShort: 'Standort teilen',
  distanceNearShort: 'Ganz nah',
  distanceAroundCorner: 'Ihr seid gleich um die Ecke',
  distanceAroundCornerShort: 'Um die Ecke',
  distanceStonesThrow: 'Nur ein Katzensprung zwischen euch',
  // The soft hyphen lets the long word wrap between the Wir portraits.
  distanceStonesThrowShort: 'Katzen\u00ADsprung',
  distanceNotFar: 'Ihr seid nicht weit voneinander',
  distanceNotFarShort: 'Nicht weit',
  distanceShortTrip: 'Nur eine kurze Fahrt zwischen euch',
  distanceShortTripShort: 'Kurze Fahrt',
  distanceOwnMissingLabel:
    'Dein Standort fehlt. Nur du siehst diesen Hinweis. Einschalten',
  distanceSharing: 'Du teilst deine Entfernung mit {{partner}}',
  distanceSharingLabel:
    'Du teilst deine Entfernung mit {{partner}}. Teilen anpassen',
  wirModuleLabel: 'Entfernung zwischen euch',
  mapTitle: 'Wo wir gerade sind',
  mapShowUs: 'Uns zeigen',
  mapZoomToPartner: 'Zu {{partner}} zoomen',
  mapZoomToOwn: 'Zu dir zoomen',
  mapLoading: 'Karte wird geladen …',
  mapPartnerArea: '{{partner}}',
  mapPartnerNotSharing: '{{partner}} teilt gerade nichts',
  mapAsOf: 'Stand: {{time}}',
  mapYou: 'Du',
  mapYouMissing: 'Du · dein Standort fehlt',
  mapOwnSharesDistance: '{{partner}} sieht nur die Entfernung',
  mapOwnSharesNothing: 'Du teilst gerade nichts',
  mapAdjust: 'Mein Teilen anpassen',
  mapUnavailableTitle: 'Gerade ist hier nichts zu sehen',
  mapUnavailableBody:
    'Hier erscheint ein Kartenbereich, solange er mit dir geteilt wird.',
  mapAreaDescription:
    'Der Kartenbereich von {{partner}} hat einen Radius von {{radius}}. Stand {{time}}.',
  mapOwnDescription: 'Deine Standortmarkierung ist nur für dich sichtbar.',
  mapPeopleLabel: 'Ihr beide auf der Karte',
  mapConnectionLine: 'Eine Linie auf der Karte verbindet dich und {{partner}}.',
  mapConnectionNear:
    'Ein Herz auf der Karte zeigt, dass ihr nah beieinander seid.',
} as const;

export default partnerLocation;
