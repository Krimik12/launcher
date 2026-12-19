/* Updating Simulator — an endless PS4-style update loop.
   Update Now -> download (10s) -> preparing (4s) -> restarting (3s)
   -> black install (20s) -> next version (0.01 -> 0.02 -> ...) forever.
   Update Later -> thanks for playing + final score + play again. */

(function () {
  "use strict";

  var DOWNLOAD_MS = 10000;   // download bar
  var PREPARE_MS = 4000;     // "preparing to install" bar
  var RESTART_MS = 3000;     // "restarting the ps4..."
  var INSTALL_MS = 20000;    // black-screen install bar
  var FINISH_PAUSE_MS = 700; // beat of black before rebooting into the next update

  var hundredths = 1;        // 0.01, 0.02, ...
  var score = 0;             // updates installed this run
  var phase = "update";

  var rafId = null;
  var timerId = null;
  var pendingDone = null;

  var SCREENS = ["Update", "Download", "Prepare", "Restart", "Install", "End"];

  function $(id) { return document.getElementById(id); }
  function versionStr() { return (hundredths / 100).toFixed(2); }

  function show(name) {
    SCREENS.forEach(function (n) {
      $("scr" + n).classList.toggle("hidden", n !== name);
    });
  }

  function stopTimers() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    if (timerId) { clearTimeout(timerId); timerId = null; }
    pendingDone = null;
  }

  /* Fill a bar over `ms`, call onTick(p) every frame, done() at 100%. */
  function runBar(fillId, pctId, ms, onTick, done) {
    stopTimers();
    var fill = $(fillId);
    var pct = $(pctId);
    var t0 = performance.now();
    var lastWhole = -1;
    pendingDone = done;
    function frame(now) {
      var p = Math.min(1, Math.max(0, (now - t0) / ms));
      var whole = Math.floor(p * 100);
      fill.style.width = (p * 100).toFixed(1) + "%";
      pct.textContent = whole + "%";
      if (whole !== lastWhole) {
        lastWhole = whole;
        if (whole > 0) percentBeep(p);      // beep on every whole 1%
      }
      if (onTick) onTick(p);
      if (p < 1) {
        rafId = requestAnimationFrame(frame);
      } else {
        rafId = null;
        var d = pendingDone;
        pendingDone = null;
        if (d) d();
      }
    }
    rafId = requestAnimationFrame(frame);
  }

  /* Plain timed step (no bar). */
  function later(ms, done) {
    stopTimers();
    pendingDone = done;
    timerId = setTimeout(function () {
      timerId = null;
      var d = pendingDone;
      pendingDone = null;
      if (d) d();
    }, ms);
  }

  /* ---------------------------------------------------------- phases */
  function goUpdate() {
    stopTimers();
    phase = "update";
    $("verText").textContent = versionStr();
    show("Update");
  }

  function goDownload() {
    phase = "download";
    $("dlEta").textContent = "Time remaining: 00:10";
    show("Download");
    runBar("dlFill", "dlPct", DOWNLOAD_MS, function (p) {
      var left = Math.ceil((1 - p) * DOWNLOAD_MS / 1000);
      $("dlEta").textContent = "Time remaining: 00:" + (left < 10 ? "0" : "") + left;
    }, goPrepare);
  }

  function goPrepare() {
    phase = "prepare";
    show("Prepare");
    runBar("prFill", "prPct", PREPARE_MS, null, goRestart);
  }

  function goRestart() {
    phase = "restart";
    show("Restart");
    later(RESTART_MS, goInstall);
  }

  function goInstall() {
    phase = "install";
    show("Install");
    runBar("inFill", "inPct", INSTALL_MS, null, finishInstall);
  }

  function finishInstall() {
    hundredths += 1;
    score += 1;
    phase = "finishing";
    later(FINISH_PAUSE_MS, goUpdate);
  }

  function goEnd() {
    stopTimers();
    phase = "end";
    $("endScore").textContent = String(score);
    $("endVer").textContent = versionStr();
    show("End");
  }

  function playAgain() {
    hundredths = 1;
    score = 0;
    goUpdate();
  }

  /* Small satisfying beep each time a bar crosses a whole 1%.
     Pitch rises with progress, so a full bar sweeps upward. */
  function percentBeep(p) {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === "suspended") {
        var r = actx.resume();
        if (r && r.catch) r.catch(function () {});
      }
      var osc = actx.createOscillator();
      var gain = actx.createGain();
      osc.type = "sine";
      osc.frequency.value = 600 + 600 * p;   // 600Hz at 0% -> 1200Hz at 100%
      gain.gain.setValueAtTime(0.14, actx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + 0.045);
      osc.connect(gain);
      gain.connect(actx.destination);
      osc.start();
      osc.stop(actx.currentTime + 0.055);
    } catch (e) {}
  }

  /* ---------------------------------------------------- click sound */
  var actx = null;
  function click() {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      var osc = actx.createOscillator();
      var gain = actx.createGain();
      osc.type = "square";
      osc.frequency.value = 480;
      gain.gain.setValueAtTime(0.05, actx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + 0.09);
      osc.connect(gain);
      gain.connect(actx.destination);
      osc.start();
      osc.stop(actx.currentTime + 0.1);
    } catch (e) {}
  }

  $("btnNow").addEventListener("click", function () { click(); goDownload(); });
  $("btnLater").addEventListener("click", function () { click(); goEnd(); });
  $("btnAgain").addEventListener("click", function () { click(); playAgain(); });

  /* debug handle for automated tests (same pattern as Police Escape) */
  window.game = {
    get phase() { return phase; },
    get version() { return versionStr(); },
    get score() { return score; },
    skip: function () {
      if (phase === "download") goPrepare();
      else if (phase === "prepare") goRestart();
      else if (phase === "restart") goInstall();
      else if (phase === "install") finishInstall();
      else if (phase === "finishing") goUpdate();
    }
  };

  goUpdate();
})();
