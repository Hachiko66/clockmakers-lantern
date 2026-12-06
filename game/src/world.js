/* The Clockmaker's Lantern — world state and puzzle logic.
 *
 * Pure game rules, no DOM in here: render.js mirrors this state into the page.
 * Every hotspot click flows through act(id) and comes back as a dialogue line
 * plus any effects (take-key, open-cabinet, take-oil, oil-lantern, light-lantern).
 * The story only moves forward through the chain Bramble -> key -> cabinet ->
 * flask -> oil the lantern -> light it; everything else is a nudge back on track.
 */
(function () {
  var CFG = window.LANTERN_CONFIG;

  function freshState() {
    return {
      talked: false,
      hasKey: false,
      cabinetOpen: false,
      hasOil: false,
      oiled: false,
      lit: false,
      selected: null,          // 'key' | 'oil' | null — the item held in hand
      brambleCount: 0,         // how often Pip has talked to Bramble
      benchCount: 0,           // how often Pip has poked the workbench
      log: [],                 // every action taken, in order
    };
  }

  var state = freshState();

  function say(entry) {
    return { speaker: entry.speaker, text: entry.text, effects: [] };
  }

  // Cycle through a list of repeat lines so the NPC never repeats himself twice in a row.
  function pick(lines, n) {
    return lines[n % lines.length];
  }

  function talkToBramble() {
    var d = CFG.dialogue;
    state.talked = true;
    state.brambleCount += 1;
    if (state.brambleCount === 1) return say(d.brambleFirst);
    return { speaker: 'Master Bramble', text: pick(d.brambleAgain, state.brambleCount - 2), effects: [] };
  }

  function takeKey() {
    var d = CFG.dialogue;
    if (state.hasKey) return say(d.keyAgain);
    state.hasKey = true;
    state.selected = 'key';
    var out = say(d.keyTake);
    out.effects.push('take-key');
    return out;
  }

  function useCabinet() {
    var d = CFG.dialogue;
    if (state.cabinetOpen) return say(d.cabinetOpenAgain);
    if (!state.hasKey) return say(d.cabinetLocked);
    state.cabinetOpen = true;
    var out = say(d.cabinetOpen);
    out.effects.push('open-cabinet');
    return out;
  }

  function takeFlask() {
    var d = CFG.dialogue;
    if (!state.cabinetOpen || state.hasOil) return say(d.flaskGone);
    state.hasOil = true;
    state.selected = 'oil';
    var out = say(d.oilTake);
    out.effects.push('take-oil');
    return out;
  }

  function useLantern() {
    var d = CFG.dialogue;
    if (state.lit) {
      return { speaker: 'Pip', text: 'The lantern burns bright and steady. The whole street is glowing.', effects: [] };
    }
    if (state.oiled) {
      // Oiled already: one click strikes the spark and lights it.
      state.lit = true;
      var lit = say(d.lanternLit);
      lit.effects.push('light-lantern');
      return lit;
    }
    if (!state.hasOil) return say(d.lanternDry);
    if (state.selected === 'key') return say(d.lanternWrongItem);
    // Oil in hand (or in the satchel, nothing held): feed the wick.
    state.oiled = true;
    var oiled = say(d.lanternOiled);
    oiled.effects.push('oil-lantern');
    return oiled;
  }

  function pokeBench() {
    var d = CFG.dialogue;
    state.benchCount += 1;
    if (state.benchCount === 1) return say(d.benchFirst);
    return { speaker: 'Pip', text: pick(d.benchAgain, state.benchCount - 2), effects: [] };
  }

  var handlers = {
    bramble: talkToBramble,
    key: takeKey,
    cabinet: useCabinet,
    flask: takeFlask,
    lantern: useLantern,
    bench: pokeBench,
  };

  // Every hotspot click flows through here and returns what to show.
  // result: { speaker, text, effects: [strings] }
  function act(id) {
    state.log.push(id);
    var handler = handlers[id];
    if (!handler) return { speaker: 'Pip', text: 'Nothing happens.', effects: [] };
    return handler();
  }

  function select(item) {
    // Clicking a filled slot picks the item up in hand; clicking it again puts it down.
    if (item === 'key' && !state.hasKey) return false;
    if (item === 'oil' && !state.hasOil) return false;
    state.selected = (state.selected === item) ? null : item;
    state.log.push('select:' + item);
    return true;
  }

  function reset() {
    state = freshState();
    return state;
  }

  function getState() {
    // A copy, so automation can read it without mutating it.
    return JSON.parse(JSON.stringify(state));
  }

  window.LanternWorld = {
    act: act,
    select: select,
    reset: reset,
    getState: getState,
  };
})();
