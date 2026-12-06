/* The Clockmaker's Lantern — everything the game is made of, in one place.
 *
 * Hotspot boxes are fractions of the painted scene (1280 x 600). They were
 * measured by eye against assets/scene.jpg:
 *   bramble — Master Bramble himself, left of centre at his bench
 *   key     — the little brass key hanging on the door peg, far right
 *   cabinet — the tall wooden cabinet in the middle of the room
 *   lantern — the great brass lantern hanging top-right
 *   bench   — the workbench, bottom-left, buried under gears
 *   flask   — the oil flask, revealed inside the cabinet once it opens
 *
 * Items, the task checklist and every line of dialogue live here too, so the
 * logic in world.js never has to carry story text around.
 */
window.LANTERN_CONFIG = {
  title: "The Clockmaker's Lantern",
  scene: { width: 1280, height: 600 },

  hotspots: {
    bramble: { x: 0.180, y: 0.220, w: 0.200, h: 0.570 },
    key:     { x: 0.940, y: 0.350, w: 0.055, h: 0.240 },
    cabinet: { x: 0.415, y: 0.130, w: 0.240, h: 0.850 },
    lantern: { x: 0.835, y: 0.020, w: 0.085, h: 0.400 },
    bench:   { x: 0.005, y: 0.660, w: 0.160, h: 0.320 },
    flask:   { x: 0.500, y: 0.380, w: 0.070, h: 0.180 },
  },

  items: {
    key: {
      name: 'Brass Key',
      desc: 'Heavy, warm, and shaped like a tiny clock hand.',
      icon: '<svg viewBox="0 0 48 48" aria-hidden="true">'
        + '<circle cx="14" cy="14" r="8" fill="none" stroke="#f6c453" stroke-width="4"/>'
        + '<path d="M20 20 L40 40 M34 34 l5 -2 M38 38 l5 -2" stroke="#f6c453" stroke-width="4" stroke-linecap="round" fill="none"/>'
        + '</svg>',
    },
    oil: {
      name: 'Oil Flask',
      desc: 'Golden clock-oil. One drop keeps a hundred gears singing.',
      icon: '<svg viewBox="0 0 48 48" aria-hidden="true">'
        + '<path d="M20 4h8v6l-2 3v8c6 3 10 8 10 14 0 9-7 15-12 15s-12-6-12-15c0-6 4-11 10-14v-8l-2-3V4z" fill="#7a9b6d" stroke="#e8d9b0" stroke-width="2"/>'
        + '<rect x="18" y="2" width="12" height="5" rx="2" fill="#d9a441" stroke="#8a6420" stroke-width="1.5"/>'
        + '</svg>',
    },
  },

  objectives: [
    { id: 'talked',  text: 'Ask Master Bramble what happened' },
    { id: 'hasKey',  text: 'Find the brass key' },
    { id: 'cabinet', text: 'Open the old cabinet' },
    { id: 'hasOil',  text: 'Take the oil flask' },
    { id: 'oiled',   text: 'Oil the great lantern' },
    { id: 'lit',     text: 'Light the lantern' },
  ],

  dialogue: {
    intro: {
      speaker: 'Master Bramble',
      text: 'Pip! Thank goodness. The great lantern has gone dark, and the whole street is waiting on us. The brass key and the oil flask are somewhere in this room — find them, and we shall have light again.',
    },
    brambleFirst: {
      speaker: 'Master Bramble',
      text: 'The lantern needs oil, lad, and the oil lives in the old cabinet. The cabinet key hangs on the door peg — I put it there so I would never lose it, and then promptly forgot it.',
    },
    brambleAgain: [
      'The key is on the door peg, the oil is in the cabinet, and the lantern is up there on the wall. You have this, Pip.',
      'A clockmaker never rushes, Pip — but the town is getting dark, so perhaps rush just a little.',
      'If the lantern is oiled, all it needs is a spark. Strike it, and mind your eyebrows.',
    ],
    keyTake: {
      speaker: 'Pip',
      text: 'Got it — the brass key! Heavy, warm, and shaped like a tiny clock hand. Now, that cabinet…',
    },
    keyAgain: {
      speaker: 'Pip',
      text: 'The key is safe in my satchel. The cabinet is next.',
    },
    cabinetLocked: {
      speaker: 'Pip',
      text: 'Locked tight. The keyhole is shaped like a clock hand — the brass key should fit.',
    },
    cabinetOpen: {
      speaker: 'Pip',
      text: 'Click! The cabinet swings open… and there it is, on the middle shelf — the oil flask, glowing green-gold in the lamplight.',
    },
    cabinetOpenAgain: {
      speaker: 'Pip',
      text: 'The cabinet stands open, empty now but for dust and old clock springs.',
    },
    oilTake: {
      speaker: 'Pip',
      text: 'The oil flask! One drop keeps a hundred gears singing. Time to feed the lantern.',
    },
    lanternDry: {
      speaker: 'Pip',
      text: 'The great lantern is dark and dry as dust. Its wick needs oil before it will burn.',
    },
    lanternWrongItem: {
      speaker: 'Pip',
      text: 'A key will not oil a wick. I should put the key away and take the oil flask in hand instead.',
    },
    lanternOiled: {
      speaker: 'Pip',
      text: 'There — the wick drinks the oil and gleams. One spark, and the whole street will glow again.',
    },
    lanternLit: {
      speaker: 'Pip',
      text: 'It catches! Gold light blooms across the workshop — the lantern lives!',
    },
    benchFirst: {
      speaker: 'Pip',
      text: 'Gears, springs and half-mended clocks everywhere… and a little box of matches by the lamp. Good to know.',
    },
    benchAgain: [
      'The bench is a beautiful mess. Somewhere under it is the clock I took apart in spring.',
      'Every gear here has a story. The one shaped like a star once ran the town-hall clock.',
    ],
    flaskGone: {
      speaker: 'Pip',
      text: 'Nothing left in the cabinet but dust and old clock springs.',
    },
  },
};
