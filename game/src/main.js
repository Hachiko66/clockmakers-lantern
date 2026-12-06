/* The Clockmaker's Lantern — bootstrap.
 *
 * Builds the board, shows the intro line, and exposes a small automation API
 * (window.__game) so the entry's own runner — playtest.ts — can play the game
 * end to end with real clicks and capture real screenshots of it running.
 * The game itself never calls __game; it is only there for the playtest.
 */
(function () {
  var CFG = window.LANTERN_CONFIG;

  function start() {
    window.LanternRender.init();
    window.LanternInput.init();
    var intro = CFG.dialogue.intro;
    window.LanternRender.showDialogue(intro.speaker, intro.text);
    window.LanternRender.render(window.LanternWorld.getState());
  }

  function showIntro() {
    var intro = CFG.dialogue.intro;
    window.LanternRender.showDialogue(intro.speaker, intro.text);
    window.LanternRender.render(window.LanternWorld.getState());
  }

  // Automation API used by playtest.ts (and by nothing else in the game):
  //   __game.state()            -> a copy of the world state
  //   __game.click(id)          -> act as if hotspot `id` was clicked, returns the dialogue
  //   __game.select(item)       -> pick an inventory item up / put it down
  //   __game.reset()            -> start the tale over
  //   __game.version            -> game version string
  window.__game = {
    version: '1.0.0',
    state: function () { return window.LanternWorld.getState(); },
    click: function (id) {
      var result = window.LanternWorld.act(id);
      window.LanternRender.showDialogue(result.speaker, result.text);
      window.LanternRender.render(window.LanternWorld.getState());
      return result;
    },
    select: function (item) {
      var ok = window.LanternWorld.select(item);
      window.LanternRender.render(window.LanternWorld.getState());
      return ok;
    },
    reset: function () {
      window.LanternWorld.reset();
      showIntro();
    },
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
