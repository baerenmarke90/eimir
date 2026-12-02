/**
 * #2483: while a two-phone "Was war zuerst?" game is open, its Moments leave
 * Momente for both partners, so neither can look up a day. The server refuses
 * to open them; this copy names the game, never the Moment.
 */
const memoryConcealment = {
  detailEyebrow: 'In „Was war zuerst?“',
  detailTitle: 'Dieser Moment spielt gerade mit',
  detailBody:
    'Er ist Teil eures Spiels ‚Was war zuerst?‘. Ihr seht ihn wieder, sobald ihr auflöst.',
  toGame: 'Zum Spiel',
  timelineNote_one: '1 Moment spielt gerade in ‚Was war zuerst?‘ mit',
  timelineNote_other:
    '{{count}} Momente spielen gerade in ‚Was war zuerst?‘ mit',
};

export default memoryConcealment;
