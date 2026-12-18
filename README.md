# Launcher

A static, dark-themed game launcher. Plain HTML/CSS/JS — **no build step, no
frameworks, no external assets**, so it drops straight onto GitHub Pages.

Open `index.html` and it goes fullscreen, shows a live clock, and renders one
wide banner card per registered game.

```
launcher/
├── index.html          page shell: topbar (brand / clock / controls) + grid
├── css/
│   └── style.css       all styling + the generated banner art (per theme)
├── js/
│   ├── games.js        <-- THE GAME LIST. Edit this to add/remove games.
│   ├── audio.js        Web Audio hover/click sounds (no audio files)
│   └── main.js         fullscreen, clock, grid rendering, sounds, settings UI
├── assets/
│   └── icons/          optional: drop banner/icon images here (see §2);
│                       ships with a .gitkeep so the folder survives git
└── README.md
```

Nothing else is required. There is no `npm install`, no bundler, no config
file. Save the files and reload the page.

---

## 1. Adding a new game (the normal case)

### Step 1 — open the registry

Everything is registered in **`js/games.js`**. It contains a single array
called `GAMES`, one object per game. Add your object to the end of that array
(make sure there is a comma after the previous entry).

### Step 2 — paste an entry

Copy-paste template (delete the fields you don't need):

```js
{
  id: "my-awesome-game",                       // unique slug: a-z, 0-9, dashes
  title: "My Awesome Game",                    // big text on the banner
  tagline: "One short line under the title.",  // optional, use "" to hide
  url: "https://you.github.io/mygame/",        // where PLAY navigates to
  status: "playable",                         // "playable" or "soon"
  theme: "arcade",                            // art style for the banner
  accent: "#ff6fd8",                          // glow colour for this card
  icon: null                                  // path to an image, or null
},
```

### Step 3 — fields explained

| Field     | Required | Meaning |
|-----------|----------|---------|
| `id`      | yes | Unique identifier, lowercase letters/numbers/dashes. Used for `data-id` and ordering. Duplicates break hover-sound pitches only — but keep them unique. |
| `title`   | yes | Banner headline. |
| `tagline` | no  | Small line under the title. Omit or use `""` for none. |
| `url`     | for playable games | Full `https://…` URL, or a relative path such as `"games/mygame/index.html"` if the game lives inside this folder. Ignored when `status` is `"soon"`. **A relative path opens inside the TV overlay** — the launcher never navigates away. An absolute `https://…` URL navigates the tab away from the launcher instead. |
| `status`  | yes | `"playable"` → clicking the banner opens `url`. `"soon"` → banner is dimmed, shows a **COMING SOON** badge and does not navigate (it just toasts). |
| `theme`   | yes | Banner art style. Built-ins: `police`, `doomscroll`, `updating`, `granny`, `minecraft`, `christmas`, `arcade`. Unknown values fall back to `arcade` (see §3 for making your own). |
| `accent`  | yes | Any CSS colour — drives the card's hover glow, PLAY badge and focus ring. |
| `icon`    | no  | `null` = pure CSS art (recommended). Or a path to an image (see §2). |

### Step 4 — save and reload

Open `index.html`. Your banner appears automatically — grid layout, hover
sound, keyboard focus, and responsive sizing all apply for free.

### Live example — a playable game on GitHub Pages

```js
const GAMES = [
  {
    id: "police-escape",
    title: "Police Escape",
    tagline: "",
    url: "https://krimik12.github.io/policeescape/",
    status: "playable",
    theme: "police",
    accent: "#4da3ff",
    icon: null
  },
  {
    id: "my-new-game",                          // <-- added
    title: "My New Game",
    tagline: "Coming out of the lab.",
    url: "https://you.github.io/my-new-game/",
    status: "playable",
    theme: "arcade",
    accent: "#ffb84d",
    icon: null
  }
];
```

### Live example — a not-yet-built game

```js
{
  id: "my-new-game",
  title: "My New Game",
  tagline: "Coming when it's ready.",
  url: "",
  status: "soon",
  theme: "arcade",
  accent: "#ff6fd8",
  icon: null
}
```

Flip `status` to `"playable"` and fill in `url` the day it ships. That's the
only edit needed to "release" a game.

---

## 2. Adding icons / banner images (optional)

The launcher works fine with zero images — banner art is generated in CSS.
When you want real artwork:

### Folder & file naming

```
launcher/
└── assets/
    └── icons/
        ├── police-escape.png      <- name it exactly like the game id
        ├── minecraft.png
        └── my-new-game.webp
```

* Path convention: **`assets/icons/<game-id>.<ext>`** — i.e. the same slug you
  used in `id`, lowercase, dashes, one extension.
* Accepted formats: `.png`, `.jpg`, `.jpeg`, `.webp`, `.svg`, `.gif`.
* **Banner art:** make it wide — **1200×500** (2.4:1, the card's aspect
  ratio) looks best. It is drawn inside the card and cropped with `cover`.
* **Square icon/mascot:** **512×512** with a transparent background. It is
  rendered at 74% of the card height, pinned to the right side, so keep the
  important part centred and add ~10% padding.
* Keep files small (under ~300 KB) so the page stays instant.
* No credits or licence files are required by the launcher, but keep them
  alongside the image if you use someone else's art.

### Config entry to edit

Point the `icon` field at the file (relative to `index.html`):

```js
{
  id: "police-escape",
  title: "Police Escape",
  tagline: "",
  url: "https://krimik12.github.io/policeescape/",
  status: "playable",
  theme: "police",
  accent: "#4da3ff",
  icon: "assets/icons/police-escape.png"   // <-- was null
}
```

That's the whole integration: `js/main.js` renders

```html
<img class="card-icon" src="assets/icons/police-escape.png" alt="" loading="lazy">
```

when `icon` is a non-empty string, and removes the element again if the file
404s (so a typo never leaves a broken-image box). No other file needs editing.

### Styling the icon (advanced)

`css/style.css` contains `.card-icon`. Useful knobs:

```css
.card-icon {
  right: 14px;          /* horizontal position inside the card */
  height: 74%;          /* vertical size */
  filter: drop-shadow(0 8px 18px rgba(0, 0, 0, 0.6));
}
```

---

## 3. Making your own banner art style (optional)

Banner art lives in `css/style.css` under the section
*"generative art per theme"*. Each theme is one CSS class:

```css
.card[data-theme="my-theme"] .art {
  background:
    radial-gradient(420px 220px at 75% 25%, rgba(255, 120, 60, 0.3), transparent 60%),
    linear-gradient(120deg, #101014 0%, #3a2350 72%, #0d0d12 100%);
}
.card[data-theme="my-theme"] .art::before { /* extra decoration */ }
.card[data-theme="my-theme"] .art::after  { /* extra decoration */ }
```

Then set `theme: "my-theme"` on the game. If the theme doesn't exist the card
still renders with the `arcade` fallback — nothing breaks.

---

## 4. Other things in the launcher

* **Fullscreen** — requested on page load; if the browser blocks it (no user
  gesture yet) it is requested again on the first click/keypress anywhere. The
  button in the top-right toggles it manually.
* **TV overlay** — a playable game whose `url` is a **relative** path opens
  inside a slide-up TV frame instead of navigating away, so the launcher URL
  (`…/launcher`) stays put while you play. Close it with the **✕ BACK** button
  or `Esc`; the iframe is unloaded to `about:blank` so the game really stops.
  Give a game an absolute `https://…` URL and it will navigate the tab away
  instead — use that only for games that live somewhere else entirely.
* **Clock** — top middle, updates every second, format `14:32 · Sun 29 Nov 2026`.
* **Hover sounds** — synthesised with the Web Audio API (`js/audio.js`), one
  pitch per card, played only on hover-enter. Speaker icon or the `M` key
  toggles mute; the choice is remembered in `localStorage`
  (`launcher.muted`).
* **About/settings** — the `?` button opens a panel with mute, fullscreen and
  the clock.
* **Diagnostics** — every fullscreen request and its outcome is logged to
  `window.__fullscreenAttempts` (console) if fullscreen ever misbehaves.
* **Keyboard** — `Tab` moves between banners, `Enter`/`Space` activates,
  `Esc` closes the panel.

---

## 5. Running and deploying

**Locally:** double-click `index.html`, or serve the folder (nicer for audio
and fullscreen permissions):

```
cd launcher
python -m http.server 8000
# then open http://localhost:8000
```

**GitHub Pages:** push the `launcher/` folder contents to a repo (or into a
folder of an existing Pages site), then in *Settings → Pages* choose
`Deploy from a branch` → `main` → `/ (root)` or the subfolder. All paths in
the project are **relative**, so it works from a subpath such as
`https://you.github.io/launcher/` with no edits.

---

## 6. Troubleshooting

| Symptom | Fix |
|---|---|
| Page won't go fullscreen | Normal until you click or press a key — browsers require a user gesture. It retries automatically on the first interaction. |
| No hover sound | First click/keypress is needed to unlock Web Audio; also check the speaker button isn't muted (`localStorage` key `launcher.muted`). |
| Broken banner image | Check the `icon` path is relative to `index.html` (`assets/icons/...`) and the filename matches exactly, including extension. |
| Game card does nothing | Its `status` is `"soon"` — expected. Set `"playable"` and a `url`. |
| Card looks plain | Its `theme` doesn't match a class in `css/style.css`. Use one of the built-ins or add your own (§3). |
| Console error `GAMES is not defined` | `js/games.js` is missing/renamed, or you broke the array syntax (missing comma/brace). Check the browser console — it points at the exact line. |
