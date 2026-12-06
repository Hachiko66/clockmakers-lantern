/* The Clockmaker's Lantern — rendering: mirrors world state into the DOM.
 *
 * render.js owns everything the player sees change: hotspot positions, the
 * dialogue line and portrait, the objective checklist, the two satchel slots,
 * which hotspots are still clickable, and the golden glow plus ending card
 * once the lantern is lit. It never decides game rules — that is world.js.
 */
(function () {
  var CFG = window.LANTERN_CONFIG;

  var el = {};

  // Objective id -> the state flag that marks it done.
  var objectiveFlag = {
    talked: 'talked',
    hasKey: 'hasKey',
    cabinet: 'cabinetOpen',
    hasOil: 'hasOil',
    oiled: 'oiled',
    lit: 'lit',
  };

  function $(id) { return document.getElementById(id); }

  function hotspotElement(id) {
    // The flask lives in its own button (flask-spot); the rest are hs-<id>.
    return id === 'flask' ? $('flask-spot') : $('hs-' + id);
  }

  function init() {
    el.stage = $('stage');
    el.speaker = $('speaker');
    el.line = $('line');
    el.portrait = $('portrait');
    el.objectiveList = $('objective-list');
    el.slotKey = $('slot-key');
    el.slotOil = $('slot-oil');
    el.ending = $('ending');

    // Lay every hotspot out from config (fractions of the scene).
    Object.keys(CFG.hotspots).forEach(function (id) {
      var btn = hotspotElement(id);
      if (!btn) return;
      var box = CFG.hotspots[id];
      btn.style.left = (box.x * 100) + '%';
      btn.style.top = (box.y * 100) + '%';
      btn.style.width = (box.w * 100) + '%';
      btn.style.height = (box.h * 100) + '%';
    });

    // Build the objective checklist from config.
    el.objectiveList.innerHTML = '';
    CFG.objectives.forEach(function (o) {
      var li = document.createElement('li');
      li.id = 'obj-' + o.id;
      li.textContent = o.text;
      el.objectiveList.appendChild(li);
    });
  }

  function showDialogue(speaker, text) {
    el.speaker.textContent = speaker;
    el.line.textContent = text;
    // Bramble's portrait stays in the frame for every line: he is the one
    // listening when Pip speaks, and the frame stays warm and consistent.
    el.portrait.src = 'assets/bramble.jpg';
  }

  function renderSlot(slot, item, state) {
    var owned = item === 'key' ? state.hasKey : state.hasOil;
    var def = CFG.items[item];
    if (!owned) {
      slot.classList.remove('filled', 'selected');
      slot.innerHTML = '<span class="empty-note">empty</span>';
      return;
    }
    var held = state.selected === item;
    slot.classList.add('filled');
    slot.classList.toggle('selected', held);
    slot.innerHTML = def.icon + '<span>' + def.name + '</span>';
    slot.title = def.desc + (held ? ' (in hand — click to put down)' : ' (click to pick up)');
  }

  function render(state) {
    // Objectives: tick off each one whose flag is set.
    CFG.objectives.forEach(function (o) {
      var li = $('obj-' + o.id);
      if (!li) return;
      li.classList.toggle('done', !!state[objectiveFlag[o.id]]);
    });

    // The satchel slots.
    renderSlot(el.slotKey, 'key', state);
    renderSlot(el.slotOil, 'oil', state);

    // The key on its peg disappears once taken.
    $('hs-key').classList.toggle('done', state.hasKey);
    // The flask only exists once the cabinet stands open, and vanishes once taken.
    $('flask-spot').classList.toggle('done', !state.cabinetOpen || state.hasOil);

    // Lit state: golden glow, flame and the ending card.
    el.stage.classList.toggle('lit', state.lit);
    el.ending.classList.toggle('show', state.lit);
  }

  window.LanternRender = {
    init: init,
    showDialogue: showDialogue,
    render: render,
  };
})();
