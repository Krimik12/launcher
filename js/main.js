/* ==========================================================================
   Launcher main script: fullscreen, clock, banner grid, sounds, settings UI.
   Reads the game list from js/games.js (the global `GAMES` array).
   ========================================================================== */

(function () {
  "use strict";

  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                   "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  const $ = (sel) => document.querySelector(sel);
  const pad = (n) => String(n).padStart(2, "0");

  /* ---------------------------------------------------------------- CLOCK */
  const clockEl = $("#clock");
  const modalClockEl = $("#modalClock");

  function formatClock(d) {
    return pad(d.getHours()) + ":" + pad(d.getMinutes()) +
           " · " + DAYS[d.getDay()] + " " + d.getDate() + " " +
           MONTHS[d.getMonth()] + " " + d.getFullYear();
  }

  function tickClock() {
    const text = formatClock(new Date());
    if (clockEl) clockEl.textContent = text;
    if (modalClockEl) modalClockEl.textContent = text;
  }

  tickClock();
  window.setInterval(tickClock, 1000);

  /* ------------------------------------------------------------ FULLSCREEN */
  const fsBtn = $("#fsBtn");

  // Diagnostic log: every fullscreen request and why it failed (if it did).
  // Handy in the console: window.__fullscreenAttempts
  const fsAttempts = [];
  window.__fullscreenAttempts = fsAttempts;

  function isFs() {
    return !!document.fullscreenElement;
  }

  function requestFullscreen(reason) {
    if (isFs()) return;
    const el = document.documentElement;
    if (typeof el.requestFullscreen !== "function") {
      fsAttempts.push({ reason: reason, error: "unsupported" });
      return;
    }
    try {
      const p = el.requestFullscreen({ navigationUI: "hide" });
      fsAttempts.push({ reason: reason, at: Date.now() });
      if (p && typeof p.catch === "function") {
        p.catch(function (err) {
          fsAttempts.push({
            reason: reason,
            at: Date.now(),
            error: ((err && err.name) || "Error") + ": " + ((err && err.message) || "unknown")
          });
        });
      }
    } catch (err) {
      fsAttempts.push({
        reason: reason,
        at: Date.now(),
        error: "threw: " + ((err && err.message) || String(err))
      });
    }
  }

  function syncFsButton() {
    if (!fsBtn) return;
    fsBtn.setAttribute("aria-pressed", String(isFs()));
    fsBtn.classList.toggle("is-on", isFs());
  }

  function toggleFullscreen() {
    if (isFs()) {
      if (typeof document.exitFullscreen === "function") {
        const p = document.exitFullscreen();
        if (p && typeof p.catch === "function") p.catch(function () {});
      }
    } else {
      requestFullscreen("button");
    }
  }

  // 1) Try immediately on page load.
  requestFullscreen("load");
  // 2) If the browser blocked it, retry on the first click/keypress anywhere.
  function retryOnce() {
    if (!isFs()) requestFullscreen("first-gesture");
    document.removeEventListener("pointerdown", retryOnce, true);
    document.removeEventListener("keydown", retryOnce, true);
  }
  document.addEventListener("pointerdown", retryOnce, true);
  document.addEventListener("keydown", retryOnce, true);

  document.addEventListener("fullscreenchange", syncFsButton);
  syncFsButton();

  if (fsBtn) fsBtn.addEventListener("click", function (e) {
    e.stopPropagation();
    toggleFullscreen();
  });

  /* ----------------------------------------------------------------- TOAST */
  const toastEl = $("#toast");
  let toastTimer = 0;

  function toast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toastEl.classList.remove("is-visible");
    }, 2200);
  }

  /* ------------------------------------------------------------ BANNER GRID */
  const gridEl = $("#grid");

  // Global cooldown so a stuttering/edge-case hover can never machine-gun blips.
  const BLIP_COOLDOWN_MS = 300;
  let lastBlipAt = 0;

  function playHoverBlip(index) {
    const now = Date.now();
    if (now - lastBlipAt < BLIP_COOLDOWN_MS) return;
    lastBlipAt = now;
    SFX.blip(index);
  }

  function cardMarkup(game, index) {
    const soon = game.status === "soon";
    const hasIcon = typeof game.icon === "string" && game.icon.length > 0;

    const icon = hasIcon
      ? '<img class="card-icon" src="' + escapeAttr(game.icon) + '" alt="" loading="lazy" decoding="async" onerror="this.remove()">'
      : "";

    const badge = soon
      ? '<span class="badge badge-soon">COMING SOON</span>'
      : '<span class="badge badge-play"><span class="tri" aria-hidden="true">▶</span> PLAY</span>';

    const tagline = game.tagline
      ? '<p class="tagline">' + escapeHtml(game.tagline) + "</p>"
      : "";

    return '' +
      '<article class="card' + (soon ? " is-soon" : "") + '"' +
        ' data-theme="' + escapeAttr(game.theme || "arcade") + '"' +
        ' data-index="' + index + '"' +
        ' data-id="' + escapeAttr(game.id) + '"' +
        ' style="--accent:' + escapeAttr(game.accent || "#5ab0ff") + '"' +
        ' tabindex="0" role="button"' +
        ' aria-label="' + escapeAttr(game.title + (soon ? " — coming soon" : " — play")) + '">' +
        '<div class="surface">' +
          '<div class="art" aria-hidden="true">' + icon + '</div>' +
          '<div class="sheen" aria-hidden="true"></div>' +
          '<div class="card-body">' +
            '<div class="card-text">' +
              '<h2 class="title">' + escapeHtml(game.title) + '</h2>' +
              tagline +
            '</div>' +
            '<div class="card-foot">' + badge + '</div>' +
          '</div>' +
        '</div>' +
      '</article>';
  }

  function renderGrid() {
    if (!gridEl) return;
    const list = Array.isArray(GAMES) ? GAMES : [];
    gridEl.innerHTML = list.map(cardMarkup).join("");

    const count = document.getElementById("sectionCount");
    if (count) count.textContent = list.length + " TITLES";
    const foot = document.getElementById("footCount");
    if (foot) foot.textContent = String(list.length);

    Array.prototype.forEach.call(gridEl.querySelectorAll(".card"), function (card) {
      const index = Number(card.getAttribute("data-index"));
      const game = list[index] || {};

      // Hover-enter only (pointerenter does not fire on every mousemove).
      card.addEventListener("pointerenter", function () {
        playHoverBlip(index);
      });
      // Keyboard users get the same feedback.
      card.addEventListener("focus", function () {
        playHoverBlip(index);
      });

      card.addEventListener("click", function () { activate(game, card); });
      card.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          activate(game, card);
        }
      });
    });
  }

  function activate(game, card) {
    if (!game || game.status === "soon") {
      SFX.click();
      if (card) {
        card.classList.remove("is-nudge");
        void card.offsetWidth; // restart animation
        card.classList.add("is-nudge");
      }
      toast((game && game.title ? game.title : "This game") + " — coming soon");
      return;
    }
    SFX.click();
    // Relative path -> open inside the TV (URL stays put).
    // Absolute http(s) URL -> old-style navigation (e.g. an external game).
    if (game.url && !/^https?:/i.test(game.url)) {
      toast("Launching " + game.title + "…");
      openTV(game);
      return;
    }
    toast("Launching " + game.title + "…");
    window.setTimeout(function () {
      window.location.href = game.url;
    }, 120);
  }

  // Entities are assembled at runtime so the source never contains raw entity
  // text (which some editors/tools normalise away).
  const AMP = String.fromCharCode(38); // "&"
  const HTML_ESCAPES = {
    "&": AMP + "amp;",
    "<": AMP + "lt;",
    ">": AMP + "gt;",
    quote: AMP + "quot;",
    apostrophe: AMP + "#39;"
  };

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      if (c === '"') return HTML_ESCAPES.quote;
      if (c === "'") return HTML_ESCAPES.apostrophe;
      return HTML_ESCAPES[c];
    });
  }
  function escapeAttr(s) {
    return escapeHtml(s);
  }

  /* ---------------------------------------------------------------- TV MODE */
  // Playable games open inside a TV that slides up from the bottom of the
  // screen (the game loads in an iframe, so the page URL never changes).
  const tvOverlay = $("#tvOverlay");
  const tvFrame = $("#tvFrame");
  const tvClose = $("#tvClose");
  const tvLoading = $("#tvLoading");
  const tvLoadingTitle = $("#tvLoadingTitle");

  function openTV(game) {
    if (!tvOverlay || !tvFrame || !game || !game.url) return;
    // Cache-bust the frame URL: the game pages carry their own ?v= on
    // css/js, but index.html itself is only revalidated with Last-Modified,
    // so a stale copy would keep pointing at an old game.js.
    var sep = game.url.indexOf("?") >= 0 ? "&" : "?";
    tvFrame.src = game.url + sep + "bust=" + Date.now();
    tvFrame.title = game.title || "Game";
    // Slow games (Minecraft) show a "1-3 minutes to load" warning over the
    // black screen; the iframe's load event takes it away when ready.
    if (tvLoading) {
      if (game.slowLoad) {
        if (tvLoadingTitle) {
          tvLoadingTitle.textContent = (game.title || "GAME").toUpperCase() + " IS LOADING…";
        }
        tvLoading.hidden = false;
      } else {
        tvLoading.hidden = true;
      }
    }
    tvOverlay.hidden = false;
    // Two frames so the browser registers the un-hidden state first and
    // actually runs the slide-up transition instead of jumping.
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        tvOverlay.classList.add("is-open");
      });
    });
    // Give the game keyboard focus so WASD works without an extra click.
    window.setTimeout(function () {
      try { tvFrame.focus(); } catch (err) {}
    }, 450);
  }

  function closeTV() {
    if (!tvOverlay || tvOverlay.hidden) return;
    SFX.click();
    if (tvLoading) tvLoading.hidden = true;
    tvOverlay.classList.remove("is-open");
    window.setTimeout(function () {
      tvOverlay.hidden = true;
      // Unload the game so its loop actually stops while the TV is down.
      if (tvFrame) tvFrame.src = "about:blank";
    }, 500);
  }

  if (tvClose) tvClose.addEventListener("click", closeTV);
  // The game page is fully loaded -> drop the slow-load warning.
  if (tvFrame) {
    tvFrame.addEventListener("load", function () {
      if (tvLoading) tvLoading.hidden = true;
    });
  }
  if (tvOverlay) {
    tvOverlay.addEventListener("click", function (e) {
      if (e.target === tvOverlay) closeTV();   // click the dark backdrop
    });
  }

  /* ------------------------------------------------------------ MUTE TOGGLE */
  const muteBtn = $("#muteBtn");

  function syncMute() {
    const muted = SFX.muted;
    if (muteBtn) {
      muteBtn.setAttribute("aria-pressed", String(muted));
      muteBtn.classList.toggle("is-muted", muted);
      muteBtn.title = muted ? "Unmute hover sounds" : "Mute hover sounds";
    }
  }

  function doToggleMute() {
    SFX.toggleMute();
    syncMute();
    toast(SFX.muted ? "Hover sounds muted" : "Hover sounds on");
  }

  if (muteBtn) muteBtn.addEventListener("click", function (e) {
    e.stopPropagation();
    doToggleMute();
  });

  /* -------------------------------------------------------------- MODAL/ABOUT */
  const modal = $("#modal");
  const aboutBtn = $("#aboutBtn");
  const modalClose = $("#modalClose");

  function openModal() {
    if (!modal) return;
    modal.hidden = false;
    document.body.classList.add("modal-open");
    if (modalClose) modalClose.focus();
  }
  function closeModal() {
    if (!modal) return;
    modal.hidden = true;
    document.body.classList.remove("modal-open");
    if (aboutBtn) aboutBtn.focus();
  }

  if (aboutBtn) aboutBtn.addEventListener("click", function (e) {
    e.stopPropagation();
    if (modal && !modal.hidden) closeModal();
    else openModal();
  });
  if (modalClose) modalClose.addEventListener("click", closeModal);
  if (modal) {
    modal.addEventListener("click", function (e) {
      if (e.target.hasAttribute && e.target.hasAttribute("data-close")) closeModal();
    });
  }
  /* --------------------------------- POLICE ESCAPE PASSWORD (About easter egg) */
  const pePassRow = $("#pePassRow");
  const pePassCopy = $("#pePassCopy");

  function revealPePass() {
    if (!pePassRow || !pePassRow.hidden) return;
    pePassRow.hidden = false;
  }

  // The — in the About text is the secret button.
  const peDash = $("#peDash");
  if (peDash) peDash.addEventListener("click", revealPePass);

  if (pePassCopy) pePassCopy.addEventListener("click", function () {
    const el = $("#pePass");
    const code = el ? el.textContent : "";
    function done() { toast("Copied: " + code); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(done, done);
    } else {
      done();
    }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      if (modal && !modal.hidden) closeModal();
      else closeTV();
      return;
    }
    if (e.key.toLowerCase() === "m" && !e.metaKey && !e.ctrlKey) {
      const tag = (document.activeElement && document.activeElement.tagName) || "";
      if (tag !== "INPUT" && tag !== "TEXTAREA") doToggleMute();
    }
  });

  /* ------------------------------------------------------------------ START */
  syncMute();
  renderGrid();
})();
