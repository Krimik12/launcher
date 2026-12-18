/* ==========================================================================
   GAME REGISTRY  —  this is the ONLY file you must edit to add a new game.
   --------------------------------------------------------------------------
   Each entry is one object. Fields:

     id       required  unique slug: lowercase letters, numbers and dashes.
     title    required  big text shown on the banner.
     tagline  optional  one short line under the title ("" to hide).
     url      required for playable games: where the game loads from.
                        Relative paths (e.g. "policeescape/index.html")
                        open INSIDE the TV overlay - the launcher URL
                        never changes. Full https:// URLs navigate away.
                        Ignored when status is "soon".
     status   "playable" = clicking opens the game
              "soon"     = banner shows a COMING SOON badge and does nothing
     theme    art style: "police" | "gta" | "doomscroll" | "updating" | "granny"
                        | "minecraft" | "christmas" | "arcade"
                        (see css/style.css, .card[data-theme="..."])
     accent   glow colour for this card (any CSS colour).
     slowLoad optional true = the TV shows a "takes 1-3 minutes to load"
                        warning over the screen until the game page
                        finishes loading (for huge games like Minecraft).
     icon     optional  path to a banner/icon image, e.g.
                        "assets/icons/police-escape.png".
                        null = pure CSS art (no image).
                        Recommended size: 1200x500 (wide) or 512x512 (square).
   ========================================================================== */

const GAMES = [
  {
    id: "police-escape",
    title: "Police Escape",
    url: "policeescape/index.html",
    status: "playable",
    theme: "police",
    accent: "#4da3ff",
    icon: null
  },
  {
    id: "gta-3",
    title: "GTA 3",
    tagline: "Liberty City is waiting.",
    url: "GTA3/index.html",
    status: "playable",
    theme: "gta",
    accent: "#ff6fd8",
    icon: null
  },
  {
    id: "minecraft",
    title: "Minecraft",
    tagline: "Mine, craft, survive — the whole Java game.",
    url: "minecraft/index.html",
    status: "playable",
    theme: "minecraft",
    accent: "#79c05a",
    slowLoad: true,
    icon: null
  },
  {
    id: "christmas",
    title: "Christmas Aiming Game",
    tagline: "Hit the ornaments, spare the snowmen — 60 seconds on the clock.",
    url: "christmas/index.html",
    status: "playable",
    theme: "christmas",
    accent: "#f6d365",
    icon: null
  },
  {
    id: "updating-simulator",
    title: "Updating Simulator",
    tagline: "Downloading update 3 of 1,482…",
    url: "updatesimulator/index.html",
    status: "playable",
    theme: "updating",
    accent: "#39d7ff",
    icon: null
  },
  {
    id: "granny",
    title: "Granny",
    tagline: "Don't make a sound — she hears everything.",
    url: "granny/index.html",
    status: "playable",
    theme: "granny",
    accent: "#e0563f",
    icon: null
  }
];
