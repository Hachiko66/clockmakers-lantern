/* The Clockmaker's Lantern — input: wires clicks to the world and the renderer.
 *
 * Every hotspot button hands its id to the world, shows the line the world
 * returns, and re-renders. The satchel slots pick an item up in hand (or put
 * it back down). "Play again" starts the tale over from the intro line.
 */
(function () {
  var world = window.LanternWorld;
  var render = window.LanternRender;

  function bindHotspot(id, elementId) {
    var btn = document.getElementById(elementId);
    if (!btn) return;
    btn.addEventListener('click', function () {
      var result = world.act(id);
      render.showDialogue(result.speaker, result.text);
      render.render(world.getState());
    });
  }

  function bindSlot(slotId, item) {
    var slot = document.getElementById(slotId);
    if (!slot) return;
    var pickUp = function () {
      if (world.select(item)) render.render(world.getState());
    };
    slot.addEventListener('click', pickUp);
    slot.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickUp(); }
    });
  }

  function bindAgain() {
    document.getElementById('again').addEventListener('click', function () {
      world.reset();
      var intro = window.LANTERN_CONFIG.dialogue.intro;
      render.showDialogue(intro.speaker, intro.text);
      render.render(world.getState());
    });
  }

  function init() {
    bindHotspot('bramble', 'hs-bramble');
    bindHotspot('key', 'hs-key');
    bindHotspot('cabinet', 'hs-cabinet');
    bindHotspot('lantern', 'hs-lantern');
    bindHotspot('bench', 'hs-bench');
    bindHotspot('flask', 'flask-spot');
    bindSlot('slot-key', 'key');
    bindSlot('slot-oil', 'oil');
    bindAgain();
  }

  window.LanternInput = { init: init };
})();
