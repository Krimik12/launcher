(function () {
    "use strict";

    // ---------------------------------------------------------------
    // Canvas setup
    // ---------------------------------------------------------------
    var canvas = document.getElementById("game");
    var ctx = canvas.getContext("2d");
    // Night-lighting layer: filled with darkness, headlight beams punched
    // out of it, then laid over the frame. Declared up here because
    // resize() (called below) sizes it alongside the main canvas.
    var lightCanvas = document.createElement("canvas");
    var lightCtx = lightCanvas.getContext("2d");
    // new HUD elements (the old fps/speed/seed/coords block is gone)
    var scoreEl = document.getElementById("scoreVal");
    var copsEl = document.getElementById("copsOut");
    var timeEl = document.getElementById("timeAlive");
    var speedValEl = document.getElementById("speedVal");
    var speedFillEl = document.getElementById("speedFill");
    var myColorEl = document.getElementById("myColor");
    var myColorSwEl = document.getElementById("myColorSw");
    var myColorTxEl = document.getElementById("myColorTx");

    var width = 0;
    var height = 0;
    var dpr = 1;

    function resize() {
        // Cap pixel ratio at 2 so 4K / hidpi screens don't tank the framerate
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        width = window.innerWidth;
        height = window.innerHeight;
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
        canvas.style.width = width + "px";
        canvas.style.height = height + "px";
        lightCanvas.width = canvas.width;
        lightCanvas.height = canvas.height;
    }
    window.addEventListener("resize", resize);
    resize();

    // ---------------------------------------------------------------
    // Input
    // ---------------------------------------------------------------
    var keys = Object.create(null);

    var BLOCKED_KEYS = {
        ArrowUp: true, ArrowDown: true, ArrowLeft: true,
        ArrowRight: true, Space: true
    };

    window.addEventListener("keydown", function (e) {
        // Menu open or typing in a menu input -> no game keys at all
        // (no driving, no cop spawn, arrows/space stay free for the caret)
        if (menuOpen) return;
        var t = e.target;
        if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;

        keys[e.code] = true;
        if (BLOCKED_KEYS[e.code]) e.preventDefault();
        // (the cop-spawn cheat key was removed: cruisers only ever arrive
        //  on their own - every 15s survived and as replacements after a crash)
    });

    window.addEventListener("keyup", function (e) {
        keys[e.code] = false;
    });

    // Don't keep driving if the window loses focus
    window.addEventListener("blur", function () {
        keys = Object.create(null);
    });

    function isDown() {
        for (var i = 0; i < arguments.length; i++) {
            if (keys[arguments[i]]) return true;
        }
        return false;
    }

    // ---------------------------------------------------------------
    // Car state
    // ---------------------------------------------------------------
    var car = {
        x: 0,
        y: 0,
        angle: 0,   // radians, 0 = facing right
        speed: 0    // px per second along facing direction
    };

    // Debug handle (handy for teleporting around while testing)
    window.game = { car: car };

    var ACCEL = 620;          // px/s^2 - deliberately lazy, takes a while to stretch its legs
    var REVERSE_ACCEL = 480;  // px/s^2
    var BRAKE = 1250;         // px/s^2
    var MAX_SPEED = 720;      // px/s
    var MAX_REVERSE = 280;    // px/s
    var DRAG = 0.86;          // tuned so ACCEL/DRAG lands exactly on MAX_SPEED
    var TURN_RATE = 3.7;      // rad/s at full grip
    var GRIP_SPEED = 170;     // speed at which full steering grip kicks in
    var TURN_SCRUB = 0.9;     // cornering bleeds off speed, like a real car

    // ---------------------------------------------------------------
    // World / camera
    // ---------------------------------------------------------------
    var GRID_SIZE = 100;
    var GRASS_COLOR = "#4caf50";
    var GRID_COLOR = "rgba(0, 0, 0, 0.09)";

    // ---------------------------------------------------------------
    // Infinite road network - "template" generation like Minecraft
    // ---------------------------------------------------------------
    // Every junction picks a template from its 4 exits: straight,
    // T-junction, cross (4 exits) or empty block. Dead ends CANNOT
    // happen: short streets may only run between two full through-roads,
    // so every street end lands on a crossing road as a T-junction.
    // Exits are decided per EDGE so neighbors always agree - nothing to
    // solve, nothing to store, endless world. A fresh seed every launch
    // means the map is different every time you open the game.
    var CELL = 768;                 // distance between intersections
    // ONE width for every road. Streets used to be 56 and through-roads
    // 84, so the road visibly shrank wherever a narrow street met a wide
    // avenue (the classic T-junction complaint). A single width means a
    // road can never become smaller at a junction, corner or crossing.
    var ROAD_W = 108;
    var SIDEWALK_PAD = 10;
    // Dashed center lines stop this far short of a node so they never
    // run into the road crossing it: half the road plus a small gap.
    var DASH_INSET = ROAD_W / 2 + 14;
    var ROAD_COLOR = "#3d3d42";
    var SIDEWALK_COLOR = "#bcbcb4";
    var DASH_COLOR = "#e8d44d";
    var MAP_CELLS = 18;                 // map is 18 x 18 blocks (~14k px) - final size
    var NODE_MAX = MAP_CELLS;           // nodes wrap: index 64 is the same as index 0
    var SPAWN_NODE = MAP_CELLS / 2;     // spawn at the middle crossing
    var MAP_SIZE = MAP_CELLS * CELL;    // map size in px (49152)

    // Spawn in the middle of the map
    car.x = SPAWN_NODE * CELL;
    car.y = SPAWN_NODE * CELL;
    window.game.mapSize = MAP_SIZE;

    // ---------------------------------------------------------------
    // Textures - every surface is generated in code at load time
    // ---------------------------------------------------------------
    // Each one is drawn once onto a small tile and then repeated as a
    // canvas pattern - render cost stays tiny, so Intel integrated
    // graphics keeps its 60 fps. Nothing is downloaded, nothing can
    // arrive late, and the style stays consistent across surfaces.
    var textures = { grass: null, road: null, sidewalk: null };

    // ---------------------------------------------------------------
    // Generated textures - clean, slightly cartoon, zero photo grime
    // ---------------------------------------------------------------
    function shade(hex, f) {
        var n = parseInt(hex.slice(1), 16);
        var r = Math.min(255, Math.round((n >> 16 & 255) * f));
        var g = Math.min(255, Math.round((n >> 8 & 255) * f));
        var b = Math.min(255, Math.round((n & 255) * f));
        return "rgb(" + r + "," + g + "," + b + ")";
    }

    // Fresh green grass: soft tonal patches, tiny blade marks and a
    // few pale dots. Everything is drawn nine-fold around the tile, so
    // the pattern repeats perfectly with no seams.
    function makeGrassPattern() {
        var c = document.createElement("canvas");
        c.width = c.height = 256;
        var g = c.getContext("2d");
        g.fillStyle = "#66bb4f";
        g.fillRect(0, 0, 256, 256);

        // soft patches of lighter / deeper green
        for (var i = 0; i < 22; i++) {
            (function () {
                var x = Math.random() * 256, y = Math.random() * 256;
                var r = 34 + Math.random() * 46;
                var col = Math.random() < 0.5 ? "rgba(128, 206, 98, 0.30)" : "rgba(74, 158, 70, 0.24)";
                var grad = g.createRadialGradient(x, y, 0, x, y, r);
                grad.addColorStop(0, col);
                grad.addColorStop(1, "rgba(0,0,0,0)");
                g.fillStyle = grad;
                for (var dx = -1; dx <= 1; dx++)
                    for (var dy = -1; dy <= 1; dy++) {
                        g.save();
                        g.translate(dx * 256, dy * 256);
                        g.fillRect(x - r, y - r, r * 2, r * 2);
                        g.restore();
                    }
            })();
        }

        // tiny blade marks
        g.lineCap = "round";
        g.lineWidth = 1.6;
        for (var i = 0; i < 360; i++) {
            (function () {
                var x = Math.random() * 256, y = Math.random() * 256;
                var ln = 3 + Math.random() * 5;
                var ang = -Math.PI / 2 + (Math.random() - 0.5) * 1.1;
                g.strokeStyle = Math.random() < 0.5
                    ? "rgba(46, 122, 48, 0.45)" : "rgba(152, 222, 112, 0.5)";
                for (var dx = -1; dx <= 1; dx++)
                    for (var dy = -1; dy <= 1; dy++) {
                        g.beginPath();
                        g.moveTo(x + dx * 256, y + dy * 256);
                        g.lineTo(x + dx * 256 + Math.cos(ang) * ln,
                                y + dy * 256 + Math.sin(ang) * ln);
                        g.stroke();
                    }
            })();
        }

        // a few pale dots - just a hint of flowers, nothing loud
        for (var i = 0; i < 8; i++) {
            (function () {
                var x = Math.random() * 256, y = Math.random() * 256;
                g.fillStyle = "rgba(255, 246, 196, 0.8)";
                for (var dx = -1; dx <= 1; dx++)
                    for (var dy = -1; dy <= 1; dy++) {
                        g.beginPath();
                        g.arc(x + dx * 256, y + dy * 256, 1.7, 0, 6.2832);
                        g.fill();
                    }
            })();
        }

        return ctx.createPattern(c, "repeat");
    }

    // Neat staggered roof tiles in the roof's own color - clean and
    // graphic instead of a dirty photo. Tile size divides 128 evenly,
    // so the pattern repeats seamlessly.
    function makeRoofPattern(hex) {
        var c = document.createElement("canvas");
        c.width = c.height = 128;
        var g = c.getContext("2d");
        g.fillStyle = hex;
        g.fillRect(0, 0, 128, 128);

        var dark = shade(hex, 0.72);
        var light = shade(hex, 1.22);
        var T = 16;
        for (var row = 0; row < 8; row++) {
            // subtle tone shift per row for depth
            g.fillStyle = row % 2 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.04)";
            g.fillRect(0, row * T, 128, T);
            // staggered vertical seams
            g.fillStyle = dark;
            for (var x = (row % 2) * (T / 2); x < 128; x += T) {
                g.fillRect(x, row * T, 1.5, T);
            }
            // shadow line under each row + highlight on top
            g.fillRect(0, row * T + T - 1.5, 128, 1.5);
            g.fillStyle = light;
            g.fillRect(0, row * T, 128, 1);
        }
        return ctx.createPattern(c, "repeat");
    }

    // Fresh clean asphalt: an even dark base with a light scatter of
    // aggregate specks and a couple of faint tar seams. Nine-fold like
    // the grass, so it repeats with no seams and no photo grime.
    function makeRoadPattern() {
        var c = document.createElement("canvas");
        c.width = c.height = 256;
        var g = c.getContext("2d");
        g.fillStyle = "#4a4a50";
        g.fillRect(0, 0, 256, 256);

        // very soft large-scale tonal variation (worn vs fresh tarmac)
        for (var i = 0; i < 6; i++) {
            (function () {
                var x = Math.random() * 256, y = Math.random() * 256;
                var r = 70 + Math.random() * 60;
                var grad = g.createRadialGradient(x, y, 0, x, y, r);
                grad.addColorStop(0, "rgba(255,255,255,0.045)");
                grad.addColorStop(1, "rgba(0,0,0,0)");
                g.fillStyle = grad;
                for (var dx = -1; dx <= 1; dx++)
                    for (var dy = -1; dy <= 1; dy++) {
                        g.save();
                        g.translate(dx * 256, dy * 256);
                        g.fillRect(x - r, y - r, r * 2, r * 2);
                        g.restore();
                    }
            })();
        }

        // aggregate specks - tiny, light, sparse: reads as tarmac, not dirt
        for (var i = 0; i < 420; i++) {
            (function () {
                var x = Math.random() * 256, y = Math.random() * 256;
                var r = 0.7 + Math.random() * 1.3;
                g.fillStyle = Math.random() < 0.5
                    ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.22)";
                for (var dx = -1; dx <= 1; dx++)
                    for (var dy = -1; dy <= 1; dy++) {
                        g.beginPath();
                        g.arc(x + dx * 256, y + dy * 256, r, 0, 6.2832);
                        g.fill();
                    }
            })();
        }

        // two faint tar seams, drawn as gentle waves across the tile
        g.strokeStyle = "rgba(0,0,0,0.16)";
        g.lineWidth = 2;
        for (var s = 0; s < 2; s++) {
            var yy = 64 + s * 128;
            for (var dx = -1; dx <= 1; dx++) {
                g.beginPath();
                g.moveTo(dx * 256, yy);
                g.bezierCurveTo(dx * 256 + 85, yy - 7,
                                dx * 256 + 170, yy + 7,
                                dx * 256 + 256, yy);
                g.stroke();
            }
        }

        return ctx.createPattern(c, "repeat");
    }

    // Clean paving-slab sidewalk: light concrete cut into a neat grid
    // with a thin joint line and a subtle per-slab tone shift.
    function makeSidewalkPattern() {
        var c = document.createElement("canvas");
        c.width = c.height = 256;
        var g = c.getContext("2d");
        g.fillStyle = "#c9c8c0";
        g.fillRect(0, 0, 256, 256);

        var S = 64;   // slab size - divides 256 evenly, so it tiles cleanly

        // slight tone shift per slab, keeps it from looking flat
        for (var i = 0; i < 4; i++) {
            for (var j = 0; j < 4; j++) {
                var t = ((i * 7 + j * 13) % 5) * 0.012;
                g.fillStyle = "rgba(255,255,255," + t.toFixed(3) + ")";
                g.fillRect(i * S, j * S, S, S);
            }
        }

        // faint speckle so the concrete isn't a plain fill
        for (var i = 0; i < 150; i++) {
            (function () {
                var x = Math.random() * 256, y = Math.random() * 256;
                g.fillStyle = Math.random() < 0.5
                    ? "rgba(255,255,255,0.30)" : "rgba(0,0,0,0.10)";
                for (var dx = -1; dx <= 1; dx++)
                    for (var dy = -1; dy <= 1; dy++) {
                        g.beginPath();
                        g.arc(x + dx * 256, y + dy * 256, 1, 0, 6.2832);
                        g.fill();
                    }
            })();
        }

        // slab joints: darker groove with a highlight on the far side
        for (var k = 0; k <= 4; k++) {
            var p = k * S;
            g.fillStyle = "rgba(0,0,0,0.20)";
            g.fillRect(p - 1, 0, 2, 256);
            g.fillRect(0, p - 1, 256, 2);
            g.fillStyle = "rgba(255,255,255,0.45)";
            g.fillRect(p + 1, 0, 1, 256);
            g.fillRect(0, p + 1, 256, 1);
        }

        return ctx.createPattern(c, "repeat");
    }

    textures.grass = makeGrassPattern();
    textures.road = makeRoadPattern();
    textures.sidewalk = makeSidewalkPattern();

    // New random world every single launch
    var SEED = (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) | 0;
    window.game.seed = SEED;

    function rand2(a, b) {
        var h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + SEED) | 0;
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        h = h ^ (h >>> 16);
        return (h >>> 0) / 4294967296;
    }

    // Wrap any index back into 0..63 (Pac-Man: off the left = in from the right)
    function wrapIdx(n) { return ((n % NODE_MAX) + NODE_MAX) % NODE_MAX; }

    // Full through-roads: ~1 in 3 rows/columns, plus the spawn crossroads.
    // They run edge to edge and wrap around the map seamlessly.
    //
    // GAP CAP: there can never be more than MAX_GAP empty lines in a row,
    // so every block is at most MAX_GAP+1 cells across. This is what makes
    // a giant "box" ring road impossible - the block it would wrap around
    // simply cannot exist.
    var MAX_GAP = 3;

    function buildFullLines(salt) {
        var n = NODE_MAX, flags = [], i, k, pass;
        for (i = 0; i < n; i++) flags[i] = (i === SPAWN_NODE) || rand2(i, salt) < 0.35;
        // Close any run of MAX_GAP+1 empty lines. Extra passes so windows
        // that straddle the wrap seam (index n-1 -> 0) get closed too.
        for (pass = 0; pass < 3; pass++) {
            for (i = 0; i < n; i++) {
                if (flags[i]) continue;
                var empty = 0;
                for (k = 1; k <= MAX_GAP; k++) {
                    if (flags[(i - k + n * 4) % n]) { empty = -1; break; }
                    empty++;
                }
                if (empty === MAX_GAP) flags[i] = true;
            }
        }
        return flags;
    }

    var fullRowFlag = buildFullLines(777);
    var fullColFlag = buildFullLines(888);
    function isFullRow(j) { return fullRowFlag[wrapIdx(j)]; }
    function isFullCol(i) { return fullColFlag[wrapIdx(i)]; }

    // Short streets may only exist BETWEEN two through-roads, so both
    // of their ends are guaranteed T-junctions - no dead ends ever.
    // Ring roads: big blocks get a closed loop inset by one cell. Loops
    // are cycles, so their corners are L-curves that can NEVER dead-end.
    // Nearest full row/col in a direction. INCLUDES the start index itself -
    // callers rely on that to reject roads that sit on a full line, and to
    // make both sides of a ring road agree on the same block.
    function prevFullRow(j) { for (var k = j; k >= j - NODE_MAX; k--) { var c = wrapIdx(k); if (isFullRow(c)) return c; } return -1; }
    function nextFullRow(j) { for (var k = j; k <= j + NODE_MAX; k++) { var c = wrapIdx(k); if (isFullRow(c)) return c; } return -1; }
    function prevFullCol(i) { for (var k = i; k >= i - NODE_MAX; k--) { var c = wrapIdx(k); if (isFullCol(c)) return c; } return -1; }
    function nextFullCol(i) { for (var k = i; k <= i + NODE_MAX; k++) { var c = wrapIdx(k); if (isFullCol(c)) return c; } return -1; }

    // Does the block starting at full col a / full row r1 get a ring road?
    function loopExists(a, r1) {
        return rand2(a + 31337, r1 + 31337) < 0.5;
    }

    // Horizontal edge of a ring road? (top or bottom side)
    function inLoopH(i, j) {
        if (j !== prevFullRow(j) + 1 && j !== nextFullRow(j) - 1) return false;
        var a = prevFullCol(i), b = nextFullCol(i + 1);
        var r1 = prevFullRow(j), r2 = nextFullRow(j);
        if (i < a + 1 || i > b - 2) return false;
        if (b - a < 3 || r2 - r1 < 3) return false;
        return loopExists(a, r1);
    }

    // Vertical edge of a ring road? (left or right side)
    function inLoopV(i, j) {
        if (i !== prevFullCol(i) + 1 && i !== nextFullCol(i) - 1) return false;
        var a = prevFullCol(i), b = nextFullCol(i);
        var r1 = prevFullRow(j), r2 = nextFullRow(j + 1);
        if (j < r1 + 1 || j > r2 - 2) return false;
        if (b - a < 3 || r2 - r1 < 3) return false;
        return loopExists(a, r1);
    }

    // -----------------------------------------------------------------
    // Spurs: a short connector from the middle of each ring side out to
    // the through-road it sits inside. Without these a ring is a closed
    // island - you'd be stuck staring at a "box" with no way in. With
    // them every ring is just another loop on the network. Both ends
    // land on existing roads (T-junctions), so still ZERO dead ends.
    // -----------------------------------------------------------------

    // avenue -> ring, attaching to the LEFT side of a block
    function spurH(i, j) {
        var wi = wrapIdx(i), wj = wrapIdx(j);
        if (!isFullCol(wi) || isFullCol(wi + 1)) return false;
        if (nextFullCol(wi + 1) - wi < 3) return false;          // block wide enough
        var r1 = prevFullRow(wj), r2 = nextFullRow(wj);
        if (r2 - r1 < 3) return false;
        if (wj !== r1 + Math.floor((r2 - r1) / 2)) return false; // middle of the side
        return loopExists(wi, r1);
    }

    // ring -> avenue, attaching to the RIGHT side of a block
    function spurHR(i, j) {
        var wi = wrapIdx(i), wj = wrapIdx(j);
        if (!isFullCol(wi + 1) || isFullCol(wi)) return false;
        // wrapped span, same as inLoopV - blocks crossing the map seam
        // must be rejected here too, or the spur would stick out alone
        if (nextFullCol(wi + 1) - prevFullCol(wi) < 3) return false;
        var r1 = prevFullRow(wj), r2 = nextFullRow(wj);
        if (r2 - r1 < 3) return false;
        if (wj !== r1 + Math.floor((r2 - r1) / 2)) return false;
        return loopExists(prevFullCol(wi), r1);
    }

    // avenue -> ring, attaching to the TOP side of a block
    function spurV(i, j) {
        var wi = wrapIdx(i), wj = wrapIdx(j);
        if (!isFullRow(wj) || isFullRow(wj + 1)) return false;
        if (nextFullRow(wj + 1) - wj < 3) return false;
        var a = prevFullCol(wi), b = nextFullCol(wi);
        if (b - a < 3) return false;
        if (wi !== a + Math.floor((b - a) / 2)) return false;
        return loopExists(a, wj);
    }

    // ring -> avenue, attaching to the BOTTOM side of a block
    function spurVB(i, j) {
        var wi = wrapIdx(i), wj = wrapIdx(j);
        if (!isFullRow(wj + 1) || isFullRow(wj)) return false;
        // wrapped span, same as inLoopH - seam-crossing blocks rejected
        if (nextFullRow(wj + 1) - prevFullRow(wj) < 3) return false;
        var a = prevFullCol(wi), b = nextFullCol(wi);
        if (b - a < 3) return false;
        if (wi !== a + Math.floor((b - a) / 2)) return false;
        return loopExists(a, prevFullRow(wj));
    }

    function edgeH(i, j) {   // road from node (i,j) to (i+1,j) - indices wrap for the decision
        var wi = wrapIdx(i), wj = wrapIdx(j);
        if (isFullRow(wj)) return true;
        if (isFullCol(wi) && isFullCol(wi + 1) && rand2(wi, wj) < 0.55) return true;
        if (inLoopH(wi, wj)) return true;
        return spurH(wi, wj) || spurHR(wi, wj);
    }

    function edgeV(i, j) {   // road from node (i,j) to (i,j+1) - indices wrap for the decision
        var wi = wrapIdx(i), wj = wrapIdx(j);
        if (isFullCol(wi)) return true;
        if (isFullRow(wj) && isFullRow(wj + 1) && rand2(wi + 9137, wj + 4231) < 0.55) return true;
        if (inLoopV(wi, wj)) return true;
        return spurV(wi, wj) || spurVB(wi, wj);
    }

    // Does a horizontal road pass through this node? (breaks the dashes)
    function nodeHasRoadH(i, j) { return edgeH(i - 1, j) || edgeH(i, j); }
    // Does a vertical road pass through this node? (breaks the dashes)
    function nodeHasRoadV(i, j) { return edgeV(i, j - 1) || edgeV(i, j); }

    // All roads share one width now (see ROAD_W), so these only exist
    // to keep the call sites expressive - and to leave the door open for
    // wider avenues later without touching drawing or collision code.
    function nsWidth(i) {
        return ROAD_W;
    }

    function ewWidth(j) {
        return ROAD_W;
    }

    // ---------------------------------------------------------------
    // Buildings - collision + occlusion
    // ---------------------------------------------------------------
    // Each block cell is split into a 2x2 grid of lots with an alley
    // between them, and most lots get its own SMALL SQUARE building
    // (hash-chosen, so every reload of the seed - and every multiplayer
    // peer - sees the identical city). Buildings are pushed back from
    // every road touching the cell, so they can never overlap a street.
    //
    // Completely FLAT, like a proper top-down view: a building is just
    // its square footprint seen from above - textured roof, no fake
    // height, no wall faces. Collision uses that exact same square, so
    // what you see is exactly what stops the car.
    var BUILD_CLEAR = 28;    // gap between building and any road edge
    var ALLEY = 18;          // gap between the lots inside one cell

    // Roof surfaces: neat tiles in several clean colors. The patterns
    // are generated from each flat color below - no photo grime.
    var ROOF_KINDS = [
        { flat: "#c9714e" },   // terracotta tiles
        { flat: "#7f8794" },   // grey slate
        { flat: "#a9a49b" },   // plain concrete
        { flat: "#5f8a7d" },   // green-teal
        { flat: "#c08d64" },   // warm tan
        { flat: "#7d86a0" }    // blue-grey
    ];
    for (var ri = 0; ri < ROOF_KINDS.length; ri++) {
        ROOF_KINDS[ri].pattern = makeRoofPattern(ROOF_KINDS[ri].flat);
    }

    // ---------------------------------------------------------------
    // Police station - the one building cops will spawn from later
    // ---------------------------------------------------------------
    // The map is cut into POLICE_REGION x POLICE_REGION blocks and each
    // block puts its station on a cell that actually touches a road, so
    // a patrol car can always drive straight out onto the street. Which
    // cell (and which side faces the road) comes from the seed hash, so
    // every multiplayer peer builds the identical set of stations.
    var POLICE_REGION = 6;       // 18 / 6 = 3 x 3 -> 9 candidate cells
    var MAX_STATIONS = 4;        // ...but only 4 stations end up on the map
    var policeCells = null;      // {"wi,wj": true} - built on first use

    function cellTouchesRoad(i, j) {
        return edgeV(i, j) || edgeV(i + 1, j) ||
               edgeH(i, j) || edgeH(i, j + 1);
    }

    function buildPoliceCells() {
        var N = NODE_MAX, picks = [];
        for (var rj = 0; rj < N; rj += POLICE_REGION) {
            for (var ri = 0; ri < N; ri += POLICE_REGION) {
                var cand = [];
                for (var i = ri; i < ri + POLICE_REGION && i < N; i++) {
                    for (var j = rj; j < rj + POLICE_REGION && j < N; j++) {
                        // never block the spawn plaza
                        if (Math.abs(i - SPAWN_NODE) <= 1 &&
                            Math.abs(j - SPAWN_NODE) <= 1) continue;
                        if (cellTouchesRoad(i, j)) cand.push([i, j]);
                    }
                }
                if (!cand.length) continue;
                var k = Math.floor(
                    rand2(ri * 31 + 7, rj * 17 + 3) * cand.length) % cand.length;
                picks.push(cand[k][0] + "," + cand[k][1]);
            }
        }

        // One station per region is too many for this map - keep only
        // MAX_STATIONS of them. Which ones survive is decided by the same
        // seed hash, so every multiplayer peer drops the identical ones.
        if (picks.length > MAX_STATIONS) {
            var keyed = [];
            for (var q = 0; q < picks.length; q++) {
                keyed.push([rand2(q * 911 + 3, 77), picks[q]]);
            }
            keyed.sort(function (a, b) { return a[0] - b[0]; });
            picks = keyed.slice(0, MAX_STATIONS).map(function (e) { return e[1]; });
        }

        policeCells = {};
        for (var p = 0; p < picks.length; p++) policeCells[picks[p]] = true;
    }

    function isPoliceCell(i, j) {
        if (!policeCells) buildPoliceCells();
        return !!policeCells[wrapIdx(i) + "," + wrapIdx(j)];
    }

    // The station itself: one big block sitting flush against a road,
    // instead of the usual 2x2 cluster of small houses.
    function policeBuildingIn(i, j) {
        if (!isPoliceCell(i, j)) return null;
        var wi = wrapIdx(i), wj = wrapIdx(j);

        // which road is the front door on?
        var sides = [];
        if (edgeV(i, j))     sides.push(0);   // N-S road, west side
        if (edgeV(i + 1, j)) sides.push(1);   // N-S road, east side
        if (edgeH(i, j))     sides.push(2);   // E-W road, north side
        if (edgeH(i, j + 1)) sides.push(3);   // E-W road, south side
        if (!sides.length) return null;
        var front = sides[Math.floor(
            rand2(wi * 97 + 11, wj * 53 + 5) * sides.length) % sides.length];

        // Tight against the road the front door faces, but pulled back on
        // every other side so the station reads as a normal-sized building
        // instead of filling the whole city block.
        var KERB = 14;
        var SHRINK = 72;
        var mL = BUILD_CLEAR + SHRINK, mR = BUILD_CLEAR + SHRINK;
        var mT = BUILD_CLEAR + SHRINK, mB = BUILD_CLEAR + SHRINK;
        if (edgeV(i, j))     mL = nsWidth(i) / 2 + SIDEWALK_PAD + KERB;
        if (edgeV(i + 1, j)) mR = nsWidth(i + 1) / 2 + SIDEWALK_PAD + KERB;
        if (edgeH(i, j))     mT = ewWidth(j) / 2 + SIDEWALK_PAD + KERB;
        if (edgeH(i, j + 1)) mB = ewWidth(j + 1) / 2 + SIDEWALK_PAD + KERB;
        // every road side EXCEPT the front gets the shrink back
        if (front !== 0) mL += SHRINK;
        if (front !== 1) mR += SHRINK;
        if (front !== 2) mT += SHRINK;
        if (front !== 3) mB += SHRINK;

        var x0 = i * CELL + mL, y0 = j * CELL + mT;
        var iw = CELL - mL - mR, ih = CELL - mT - mB;
        if (iw < 240 || ih < 240) return null;

        return { x: x0, y: y0, w: iw, h: ih, police: true, front: front,
                 i: wrapIdx(i), j: wrapIdx(j) };
    }

    // All buildings inside one cell - the cell is split into a 2x2 grid
    // of lots with an alley down the middle, and each lot may hold its
    // own SQUARE building. Hash-driven: same seed = same city everywhere.
    function buildingsIn(i, j) {
        var wi = wrapIdx(i), wj = wrapIdx(j);
        var out = [];

        // (The old 3x3 "spawn plaza" is gone - the city now builds
        // right up to the spawn crossing like everywhere else. The
        // spawn point itself sits on the road intersection, and
        // buildings are always set back from roads, so you can never
        // start inside a building.)

        // a police station takes the whole cell instead of the houses
        var station = policeBuildingIn(i, j);
        if (station) return [station];

        // setback from every road touching this cell (sidewalk included)
        var mL = BUILD_CLEAR, mR = BUILD_CLEAR, mT = BUILD_CLEAR, mB = BUILD_CLEAR;
        if (edgeV(i, j))     mL = nsWidth(i) / 2 + SIDEWALK_PAD + BUILD_CLEAR;
        if (edgeV(i + 1, j)) mR = nsWidth(i + 1) / 2 + SIDEWALK_PAD + BUILD_CLEAR;
        if (edgeH(i, j))     mT = ewWidth(j) / 2 + SIDEWALK_PAD + BUILD_CLEAR;
        if (edgeH(i, j + 1)) mB = ewWidth(j + 1) / 2 + SIDEWALK_PAD + BUILD_CLEAR;

        var x0 = i * CELL + mL, y0 = j * CELL + mT;
        var iw = CELL - mL - mR, ih = CELL - mT - mB;
        if (iw < 320 || ih < 320) return out;

        var lotW = (iw - ALLEY) / 2, lotH = (ih - ALLEY) / 2;
        for (var li = 0; li < 2; li++) {
            for (var lj = 0; lj < 2; lj++) {
                var s = wi * 131 + wj * 9137 + li * 173 + lj * 971;
                // only ~4% of lots stay empty, and the buildings fill
                // 84-100% of their lot with barely any jitter, so the
                // gaps between them (18px alley + a few px) are usually
                // too narrow for the car to squeeze through - skipping
                // a block is possible only where a lot is left empty.
                if (rand2(s, 5) > 0.96) continue;
                var side = Math.round(Math.min(lotW, lotH) *
                                      (0.84 + rand2(s, 11) * 0.16));
                var jx = Math.floor(
                    rand2(s, 17) * Math.min(12, Math.max(0, lotW - side)));
                var jy = Math.floor(
                    rand2(s, 23) * Math.min(12, Math.max(0, lotH - side)));
                out.push({
                    x: x0 + li * (lotW + ALLEY) + jx,
                    y: y0 + lj * (lotH + ALLEY) + jy,
                    w: side, h: side,          // always a square
                    roofTex: Math.floor(rand2(s, 31) * 6) % 6
                });
            }
        }
        return out;
    }

    // ---------------------------------------------------------------
    // Crashed cruisers tear chunks out of buildings. Buildings are
    // re-generated from the seed on every call, so a hole is keyed by
    // the building's origin - that's its stable identity.
    // ---------------------------------------------------------------
    var holes = {};      // "x,y" -> [{x, y, r}, ...] craters
    var booms = [];      // explosions: {x, y, t}
    var BOOM_LIFE = 0.9; // seconds

    function buildingKey(b) { return Math.round(b.x) + "," + Math.round(b.y); }

    // Is this point inside a smashed-away chunk? (no wall there any more)
    function holeAt(b, x, y) {
        var list = holes[buildingKey(b)];
        if (!list) return false;
        for (var i = 0; i < list.length; i++) {
            var dx = x - list[i].x, dy = y - list[i].y;
            if (dx * dx + dy * dy <= list[i].r * list[i].r) return true;
        }
        return false;
    }

    // Bite a ~95px crater out of the building at the impact point. The
    // centre is pushed 35px INTO the building so the circle cuts through
    // the wall - otherwise it would sit tangent and leave no opening.
    function carveHole(b, cx, cy) {
        if (b.police) return;               // the station never falls
        var inx = b.x + b.w / 2 - cx, iny = b.y + b.h / 2 - cy;
        var il = Math.sqrt(inx * inx + iny * iny) || 1;
        var key = buildingKey(b);
        (holes[key] || (holes[key] = [])).push({
            x: cx + (inx / il) * 35,
            y: cy + (iny / il) * 35,
            r: 95
        });
        markOverviewDirty();      // the baked map is now out of date
    }

    // Is there a building under this point? (used by the cop lookahead.
    // A crater punched through the wall is passable, so holes don't count.)
    function pointInBuilding(x, y) {
        var list = buildingsIn(Math.floor(x / CELL), Math.floor(y / CELL));
        for (var i = 0; i < list.length; i++) {
            var b = list[i];
            if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
                if (holeAt(b, x, y)) continue;   // smashed-through gap
                return true;
            }
        }
        return false;
    }

    // The car is treated as a circle of radius 24 (half of its 44x24
    // body). Contact pushes the object back out along the contact normal
    // and never turns it - but for the player it also scrubs off speed,
    // so slamming into a wall kills most of your momentum (the more
    // head-on the hit, the more it slows you).
    function scrubSpeed(nx, ny) {
        var vn = car.speed * (Math.cos(car.angle) * nx + Math.sin(car.angle) * ny);
        if (vn < 0) {
            car.speed *= Math.max(0, 1 - Math.min(1, -vn / 400) * 0.75);
        }
    }

    // Returns the first contact this frame as {b, cx, cy} (building +
    // impact point on its edge), or null. Holes carved by earlier
    // crashes are ignored - that chunk of wall simply isn't there.
    function collideBuildings(o, R, scrub) {
        var contact = null;
        var ci = Math.floor(o.x / CELL);
        var cj = Math.floor(o.y / CELL);
        for (var di = -1; di <= 1; di++) {
            for (var dj = -1; dj <= 1; dj++) {
                var list = buildingsIn(ci + di, cj + dj);
                for (var n = 0; n < list.length; n++) {
                    var b = list[n];
                    var nx = Math.max(b.x, Math.min(o.x, b.x + b.w));
                    var ny = Math.max(b.y, Math.min(o.y, b.y + b.h));
                    var dx = o.x - nx, dy = o.y - ny;
                    var d2 = dx * dx + dy * dy;
                    if (d2 >= R * R) continue;
                    // smashed-away chunk: no wall there any more
                    if (holeAt(b, nx, ny)) continue;

                    if (d2 < 1e-6) {
                        // center ended up inside - exit via the nearest face
                        var penL = o.x - b.x, penR = b.x + b.w - o.x;
                        var penT = o.y - b.y, penB = b.y + b.h - o.y;
                        var pen = Math.min(penL, penR, penT, penB);
                        var fnx = 0, fny = 0;
                        if (pen === penL) { o.x = b.x - R; fnx = -1; nx = b.x; }
                        else if (pen === penR) { o.x = b.x + b.w + R; fnx = 1; nx = b.x + b.w; }
                        else if (pen === penT) { o.y = b.y - R; fny = -1; ny = b.y; }
                        else { o.y = b.y + b.h + R; fny = 1; ny = b.y + b.h; }
                        if (scrub) scrubSpeed(fnx, fny);
                        if (!contact) contact = { b: b, cx: nx, cy: ny };
                        continue;
                    }

                    // Push back out along the contact normal and nothing
                    // else - the heading never changes on contact, so the
                    // car keeps pointing wherever the player aimed it and
                    // slides along the wall instead of bouncing off.
                    var d = Math.sqrt(d2);
                    o.x += (dx / d) * (R - d);
                    o.y += (dy / d) * (R - d);
                    if (scrub) scrubSpeed(dx / d, dy / d);
                    if (!contact) contact = { b: b, cx: nx, cy: ny };
                }
            }
        }
        return contact;
    }

    // Exposed for testing (lets us scan the whole map for dead ends)
    window.game.edges = { H: edgeH, V: edgeV };
    window.game.fullLines = { row: isFullRow, col: isFullCol };
    window.game.buildingsIn = buildingsIn;
    window.game.isPoliceCell = isPoliceCell;

    // Wasted screen buttons
    document.getElementById("playAgain").addEventListener("click", function () {
        restartGame();
        this.blur();
    });
    document.getElementById("mainMenu").addEventListener("click", function () {
        // Leaving the run from a room means leaving the room too
        if (multiplayer && mp.code) hardLeave();
        restartGame();
        showMenu();
        this.blur();
    });

    window.game.restart = restartGame;
    window.game.isWasted = function () { return wasted; };

    function eachVisibleSegment(camX, camY, cb) {
        var i0 = Math.floor(camX / CELL) - 1;
        var i1 = Math.floor((camX + width) / CELL) + 1;
        var j0 = Math.floor(camY / CELL) - 1;
        var j1 = Math.floor((camY + height) / CELL) + 1;
        for (var i = i0; i <= i1; i++) {
            for (var j = j0; j <= j1; j++) {
                if (edgeH(i, j)) cb(i, j, false, ewWidth(j));  // horizontal segment
                if (edgeV(i, j)) cb(i, j, true, nsWidth(i));   // vertical segment
            }
        }
    }

    // Visits every visible junction that is an L-shaped corner: exactly two
    // exits that are not opposite each other (the corners of ring roads).
    function eachCurveNode(camX, camY, cb) {
        var i0 = Math.floor(camX / CELL) - 1;
        var i1 = Math.floor((camX + width) / CELL) + 1;
        var j0 = Math.floor(camY / CELL) - 1;
        var j1 = Math.floor((camY + height) / CELL) + 1;
        for (var i = i0; i <= i1; i++) {
            for (var j = j0; j <= j1; j++) {
                var n = edgeV(i, j - 1), s = edgeV(i, j);
                var w = edgeH(i - 1, j), e = edgeH(i, j);
                var deg = (n ? 1 : 0) + (s ? 1 : 0) + (w ? 1 : 0) + (e ? 1 : 0);
                if (deg === 2 && !((n && s) || (w && e))) {
                    cb(i, j, n, s, w, e);
                }
            }
        }
    }

    // Polyline through the corner node - stroking it with lineJoin="round"
    // turns the sharp right angle into a proper curved bend.
    function cornerPath(c, x, y, n, s, w, e) {
        var pts = [];
        if (n) pts.push(x, y - CELL / 2);
        if (s) pts.push(x, y + CELL / 2);
        if (w) pts.push(x - CELL / 2, y);
        if (e) pts.push(x + CELL / 2, y);
        c.beginPath();
        c.moveTo(pts[0], pts[1]);
        c.lineTo(x, y);
        c.lineTo(pts[2], pts[3]);
    }

    function drawRoads(camX, camY) {
        // 1) sidewalks (wider, drawn under everything)
        ctx.fillStyle = textures.sidewalk || SIDEWALK_COLOR;
        eachVisibleSegment(camX, camY, function (i, j, vertical, w) {
            var x = i * CELL, y = j * CELL;
            if (vertical) {
                ctx.fillRect(x - w / 2 - SIDEWALK_PAD, y, w + SIDEWALK_PAD * 2, CELL);
            } else {
                ctx.fillRect(x, y - w / 2 - SIDEWALK_PAD, CELL, w + SIDEWALK_PAD * 2);
            }
        });

        // rounded curbs around every L-corner
        ctx.strokeStyle = textures.sidewalk || SIDEWALK_COLOR;
        ctx.lineJoin = "round";
        ctx.lineCap = "butt";
        eachCurveNode(camX, camY, function (i, j, n, s, w, e) {
            ctx.lineWidth = Math.max(nsWidth(i), ewWidth(j)) + SIDEWALK_PAD * 2;
            cornerPath(ctx, i * CELL, j * CELL, n, s, w, e);
            ctx.stroke();
        });

        // 2) asphalt
        ctx.fillStyle = textures.road || ROAD_COLOR;
        eachVisibleSegment(camX, camY, function (i, j, vertical, w) {
            var x = i * CELL, y = j * CELL;
            if (vertical) {
                ctx.fillRect(x - w / 2, y, w, CELL);
            } else {
                ctx.fillRect(x, y - w / 2, CELL, w);
            }
        });

        // rounded asphalt around every L-corner
        ctx.strokeStyle = textures.road || ROAD_COLOR;
        eachCurveNode(camX, camY, function (i, j, n, s, w, e) {
            ctx.lineWidth = Math.max(nsWidth(i), ewWidth(j));
            cornerPath(ctx, i * CELL, j * CELL, n, s, w, e);
            ctx.stroke();
        });

        // 3) dashed center lines - straight parts break only where a road
        // actually crosses, and L-corners get a curved dash instead of a gap
        ctx.strokeStyle = DASH_COLOR;
        ctx.lineWidth = 3;
        ctx.setLineDash([26, 20]);
        ctx.beginPath();
        eachVisibleSegment(camX, camY, function (i, j, vertical) {
            var x = i * CELL, y = j * CELL;
            if (vertical) {
                var top = nodeHasRoadH(i, j) ? DASH_INSET : 0;
                var bot = nodeHasRoadH(i, j + 1) ? DASH_INSET : 0;
                ctx.moveTo(x, y + top);
                ctx.lineTo(x, y + CELL - bot);
            } else {
                var left = nodeHasRoadV(i, j) ? DASH_INSET : 0;
                var right = nodeHasRoadV(i + 1, j) ? DASH_INSET : 0;
                ctx.moveTo(x + left, y);
                ctx.lineTo(x + CELL - right, y);
            }
        });
        // bend the dashes around the corner instead of stopping them
        eachCurveNode(camX, camY, function (i, j, n, s, w, e) {
            var x = i * CELL, y = j * CELL;
            var dirs = [];
            if (n) dirs.push([0, -1]);
            if (s) dirs.push([0, 1]);
            if (w) dirs.push([-1, 0]);
            if (e) dirs.push([1, 0]);
            var R = DASH_INSET;
            var c1 = dirs[0], c2 = dirs[1];
            var cx = x + R * (c1[0] + c2[0]);
            var cy = y + R * (c1[1] + c2[1]);
            var a1 = Math.atan2(R * (c1[1] - c1[1] - c2[1]), R * (c1[0] - c1[0] - c2[0]));
            var a2 = Math.atan2(R * (c2[1] - c1[1] - c2[1]), R * (c2[0] - c1[0] - c2[0]));
            var delta = a2 - a1;
            while (delta > Math.PI) delta -= 2 * Math.PI;
            while (delta < -Math.PI) delta += 2 * Math.PI;
            ctx.moveTo(x + R * c1[0], y + R * c1[1]);
            ctx.arc(cx, cy, R, a1, a2, delta < 0);
        });
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineJoin = "miter";
    }

    // ---------------------------------------------------------------
    // Main loop
    // ---------------------------------------------------------------
    var lastTime = 0;
    var fpsFrames = 0;
    var fpsTime = 0;
    var currentFps = 0;

    // Visits every building whose box could touch the viewport.
    function eachVisibleBuilding(camX, camY, cb) {
        var i0 = Math.floor(camX / CELL) - 1;
        var i1 = Math.floor((camX + width) / CELL) + 1;
        var j0 = Math.floor(camY / CELL) - 1;
        var j1 = Math.floor((camY + height) / CELL) + 1;
        for (var i = i0; i <= i1; i++) {
            for (var j = j0; j <= j1; j++) {
                var list = buildingsIn(i, j);
                for (var n = 0; n < list.length; n++) cb(list[n]);
            }
        }
    }

    // Completely flat top-down building: just its square footprint with
    // a neat tiled roof - no height, no wall faces. Collision uses this
    // exact square, so what you see is what stops the car.
    // Police station: unmistakable from any angle. White roof ringed
    // with the blue-and-white battenburg checks every police vehicle
    // uses, a blue shield badge with a gold star, POLICE beneath it and
    // a red/blue light bar - the whole emblem turned to face whichever
    // road the front door is on. Still completely flat, and still
    // exactly this square for collision.
    function drawPoliceBuilding(b) {
        var x = b.x, y = b.y, w = b.w, h = b.h;
        var min = Math.min(w, h);
        var BLUE = "#123f8f", WHITE = "#f4f6fa", GOLD = "#f2c14e";

        // white roof
        ctx.fillStyle = "#e9ecf1";
        ctx.fillRect(x, y, w, h);

        // battenburg checker border
        var C = Math.max(14, Math.round(min / 16));   // check size
        var B = C * 2;                                // band thickness
        var n = Math.ceil(Math.max(w, h) / C) + 2;
        for (var k = 0; k < n; k++) {
            ctx.fillStyle = (k % 2) ? WHITE : BLUE;
            if (k * C < w) {
                ctx.fillRect(x + k * C, y, Math.min(C, w - k * C), B);
                ctx.fillRect(x + k * C, y + h - B, Math.min(C, w - k * C), B);
            }
            if (k * C < h) {
                ctx.fillRect(x, y + k * C, B, Math.min(C, h - k * C));
                ctx.fillRect(x + w - B, y + k * C, B, Math.min(C, h - k * C));
            }
        }

        // Turn the emblem so it faces the road: front 0=west 1=east
        // 2=north 3=south, and "up" for the badge points at that road.
        var FACE = [-Math.PI / 2, Math.PI / 2, 0, Math.PI][b.front] || 0;

        ctx.save();
        ctx.translate(x + w / 2, y + h / 2);
        ctx.rotate(FACE);

        // red / blue light bar
        var bw = min * 0.30, bh = Math.max(7, min * 0.05);
        ctx.fillStyle = "#d13131";
        ctx.fillRect(-bw / 2, -min * 0.30, bw / 2, bh);
        ctx.fillStyle = "#2456d6";
        ctx.fillRect(0, -min * 0.30, bw / 2, bh);

        // shield badge
        var R = min * 0.145;
        var sy = -min * 0.04;
        ctx.beginPath();
        ctx.moveTo(-R, sy - R);
        ctx.lineTo(R, sy - R);
        ctx.lineTo(R, sy + R * 0.25);
        ctx.quadraticCurveTo(R, sy + R, 0, sy + R * 1.3);
        ctx.quadraticCurveTo(-R, sy + R, -R, sy + R * 0.25);
        ctx.closePath();
        ctx.fillStyle = BLUE;
        ctx.fill();
        ctx.lineWidth = Math.max(2, R * 0.16);
        ctx.strokeStyle = WHITE;
        ctx.stroke();

        // gold star inside the shield
        ctx.beginPath();
        for (var p = 0; p < 10; p++) {
            var pr = (p % 2) ? R * 0.28 : R * 0.66;
            var a = -Math.PI / 2 + p * Math.PI / 5;
            var px = Math.cos(a) * pr, py = sy - R * 0.1 + Math.sin(a) * pr;
            if (p) ctx.lineTo(px, py); else ctx.moveTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = GOLD;
        ctx.fill();

        // POLICE beneath the badge
        ctx.fillStyle = BLUE;
        ctx.font = "bold " + Math.round(min * 0.12) +
                   "px Arial, Helvetica, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("POLICE", 0, min * 0.26);

        ctx.restore();

        // outline so it separates cleanly from the grass
        ctx.strokeStyle = "rgba(0, 0, 0, 0.4)";
        ctx.lineWidth = 3;
        ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
    }

    function drawBuilding(b) {
        if (b.police) { drawPoliceBuilding(b); return; }
        var hs = holes[buildingKey(b)];

        ctx.save();
        if (hs && hs.length) {
            // clip the roof to the building minus every crater, using
            // the even-odd rule: rect + circles => circles become holes
            ctx.beginPath();
            ctx.rect(b.x, b.y, b.w, b.h);
            for (var i = 0; i < hs.length; i++) {
                ctx.moveTo(hs[i].x + hs[i].r, hs[i].y);
                ctx.arc(hs[i].x, hs[i].y, hs[i].r, 0, Math.PI * 2);
            }
            ctx.clip("evenodd");
        }

        var kind = ROOF_KINDS[b.roofTex];
        ctx.fillStyle = kind.pattern || kind.flat;
        ctx.fillRect(b.x, b.y, b.w, b.h);
        // parapet edge: outer border + a thin inner line
        ctx.strokeStyle = "rgba(0, 0, 0, 0.35)";
        ctx.lineWidth = 2;
        ctx.strokeRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
        ctx.strokeStyle = "rgba(0, 0, 0, 0.18)";
        ctx.lineWidth = 1;
        ctx.strokeRect(b.x + 5, b.y + 5, b.w - 10, b.h - 10);
        ctx.restore();

        // Inside each crater the building is simply GONE: you see the
        // GRASS the block was built on, a jagged rim of broken bricks
        // where the facade tore away, and rubble scattered on the lawn.
        if (hs && hs.length) {
            for (var n = 0; n < hs.length; n++) {
                var h = hs[n];
                ctx.save();
                // never spill past the building's own footprint
                ctx.beginPath();
                ctx.rect(b.x, b.y, b.w, b.h);
                ctx.clip();
                ctx.beginPath();
                ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2);
                ctx.clip();

                var seed = (Math.round(h.x) * 73856093) ^ Math.round(h.y);

                // the lawn the building stood on - same pattern as the
                // open ground, filled in world space so it lines up
                // seamlessly with the grass outside
                ctx.fillStyle = textures.grass || GRASS_COLOR;
                ctx.fillRect(h.x - h.r, h.y - h.r, h.r * 2, h.r * 2);

                // jagged rim: bricks clinging around the tear, some
                // missing entirely (the clip chews the outer half off,
                // so they read as broken edge rather than a neat ring)
                for (var k = 0; k < 30; k++) {
                    if (rand2(seed + k, 13) < 0.22) continue;   // gap
                    var a = (k / 30) * Math.PI * 2 + rand2(seed + k, 3) * 0.16;
                    var rad = h.r - 5 - rand2(seed + k, 7) * 7;
                    ctx.save();
                    ctx.translate(h.x + Math.cos(a) * rad, h.y + Math.sin(a) * rad);
                    ctx.rotate(a);
                    ctx.fillStyle = rand2(seed + k, 17) > 0.5 ? "#b0563a" : "#9e4b33";
                    ctx.fillRect(-7, -4, 14, 8);
                    ctx.fillStyle = "rgba(255, 255, 255, 0.25)";
                    ctx.fillRect(-7, -4, 14, 2);
                    ctx.restore();
                }

                // rubble across the floor: broken bricks + concrete
                for (var k2 = 0; k2 < 16; k2++) {
                    var rx = h.x + (rand2(seed + k2, 5) - 0.5) * h.r * 1.7;
                    var ry = h.y + (rand2(seed + k2, 11) - 0.5) * h.r * 1.7;
                    var rw = 5 + rand2(seed + k2, 19) * 9;
                    ctx.save();
                    ctx.translate(rx, ry);
                    ctx.rotate(rand2(seed + k2, 23) * Math.PI);
                    var pick = rand2(seed + k2, 29);
                    ctx.fillStyle = pick > 0.66 ? "#a9a294" :
                                    pick > 0.33 ? "#b0563a" : "#9e4b33";
                    ctx.fillRect(-rw / 2, -rw / 4, rw, rw / 2);
                    ctx.restore();
                }

                // soft depth right under the torn edge (subtle, not soot)
                ctx.strokeStyle = "rgba(0, 0, 0, 0.16)";
                ctx.lineWidth = 8;
                ctx.beginPath();
                ctx.arc(h.x, h.y, h.r - 6, 0, Math.PI * 2);
                ctx.stroke();
                ctx.restore();
            }
        }
    }

    // -------------------------------------------------------------------
    // Cop cars - parked, black, doing nothing yet. Spawned from the HUD
    // button at whichever station is closest to the player.
    // -------------------------------------------------------------------
    var cops = [];
    window.game.cops = cops;
    window.game.car = car;

    function spawnCop() {
        if (!policeCells) buildPoliceCells();
        var best = null, bestD = Infinity;
        for (var key in policeCells) {
            var parts = key.split(",");
            var b = policeBuildingIn(+parts[0], +parts[1]);
            if (!b) continue;
            // distance to the player, wrapping across the map edges
            var dx = Math.abs(b.x + b.w / 2 - car.x); dx = Math.min(dx, MAP_SIZE - dx);
            var dy = Math.abs(b.y + b.h / 2 - car.y); dy = Math.min(dy, MAP_SIZE - dy);
            var d = dx * dx + dy * dy;
            if (d < bestD) { bestD = d; best = b; }
        }
        if (!best) return;

        // pull out onto the road the station's front door faces
        var x, y, a;
        if (best.front === 0)      { x = best.i * CELL;             y = best.y + best.h / 2; a = 0; }
        else if (best.front === 1) { x = (best.i + 1) * CELL;       y = best.y + best.h / 2; a = Math.PI; }
        else if (best.front === 2) { x = best.x + best.w / 2;       y = best.j * CELL;       a = Math.PI / 2; }
        else                       { x = best.x + best.w / 2;       y = (best.j + 1) * CELL; a = -Math.PI / 2; }
        x = ((x % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
        y = ((y % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;

        // Join the street graph: drive to the intersection nearest the
        // player, arriving from the far end of this block.
        var ends;
        if (best.front === 0 || best.front === 1) {
            var ci2 = best.front === 0 ? best.i : best.i + 1;
            ends = [[ci2, best.j], [ci2, best.j + 1]];
        } else {
            var cj2 = best.front === 2 ? best.j : best.j + 1;
            ends = [[best.i, cj2], [best.i + 1, cj2]];
        }
        function pd(i2, j2) {
            var dx = wrapPos(wrapIdx(i2) * CELL - car.x);
            var dy = wrapPos(wrapIdx(j2) * CELL - car.y);
            return dx * dx + dy * dy;
        }
        var near = pd(ends[0][0], ends[0][1]) <= pd(ends[1][0], ends[1][1]) ? 0 : 1;

        // Stagger: each extra cruiser parks a bit further down the
        // same street, so mashing the button doesn't stack them
        var idx = cops.length;
        var off = ((idx * 75) % 300) - 150;
        if (best.front === 0 || best.front === 1) y += off; else x += off;
        x = ((x % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
        y = ((y % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;

        cops.push({
            x: x, y: y, angle: a, speed: 0,
            idx: idx,
            ni: wrapIdx(ends[near][0]),  nj: wrapIdx(ends[near][1]),
            pi: wrapIdx(ends[1 - near][0]), pj: wrapIdx(ends[1 - near][1])
        });
    }

    // Drop a cruiser at an EXACT spot heading an EXACT way - used when
    // another player hands you one of theirs. Same cop shape as
    // spawnCop(), but no station lookup: it joins the street graph at
    // the nearest intersection, "arriving" from the neighbour most
    // opposite its heading so pickNextNode() doesn't double back on the
    // spot. Returns the cop's index, or -1 when that intersection is a
    // dead end (caller keeps its cop rather than losing it).
    function spawnCopAt(x, y, a) {
        x = ((x % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
        y = ((y % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
        var ni = wrapIdx(Math.round(x / CELL));
        var nj = wrapIdx(Math.round(y / CELL));
        var exits = nodeExits(ni, nj);
        var hx = Math.cos(a), hy = Math.sin(a);
        var back = null, bestDot = Infinity;
        for (var k = 0; k < 4; k++) {
            if (!exits[k][2]) continue;                  // no road that way
            var ex = wrapPos(nodePos(exits[k][0]) - nodePos(ni));
            var ey = wrapPos(nodePos(exits[k][1]) - nodePos(nj));
            var el = Math.sqrt(ex * ex + ey * ey);
            if (el < 1) continue;
            var dot = (ex * hx + ey * hy) / el;          // most opposite = smallest
            if (dot < bestDot) { bestDot = dot; back = exits[k]; }
        }
        if (!back) return -1;
        cops.push({
            x: x, y: y, angle: a, speed: 0,
            idx: cops.length,
            ni: ni, nj: nj,
            pi: back[0], pj: back[1]
        });
        return cops.length - 1;
    }

    // -------------------------------------------------------------------
    // Cop AI - road-following pursuit.
    // The street map is a graph of intersection nodes. A cop always
    // drives toward the next node on its current road, hugs the centre
    // line, and at each crossing picks the exit that gets it closest to
    // the player. It stops a safe distance away instead of driving
    // into the back of you.
    // -------------------------------------------------------------------
    var COP_MAX_SPEED = 640;   // a little under the player's 720
    var COP_ACCEL = 620;
    var COP_BRAKE = 1100;
    var COP_TURN = 2.3;        // rad/s - noticeably slower than the player
    var COP_STANDOFF = 95;     // stops this far from you (close, but no shunting)
    var CRASH_SPEED = 380;     // hit a building faster than this and it's a write-off

    function wrapPos(p) {      // shortest difference in world px (wrap map)
        if (p > MAP_SIZE / 2) p -= MAP_SIZE;
        else if (p < -MAP_SIZE / 2) p += MAP_SIZE;
        return p;
    }
    function wrapDelta(d) {    // shortest difference on the node grid
        if (d > NODE_MAX / 2) d -= NODE_MAX;
        else if (d < -NODE_MAX / 2) d += NODE_MAX;
        return d;
    }
    function nodePos(i) { return wrapIdx(i) * CELL; }

    // Intersections connected to node (i, j): [ni, nj, roadExists]
    function nodeExits(i, j) {
        return [
            [wrapIdx(i + 1), wrapIdx(j),     edgeH(i, j)],
            [wrapIdx(i - 1), wrapIdx(j),     edgeH(i - 1, j)],
            [wrapIdx(i),     wrapIdx(j + 1), edgeV(i, j)],
            [wrapIdx(i),     wrapIdx(j - 1), edgeV(i, j - 1)]
        ];
    }

    // Next node: never the one we came from; among the rest, the one
    // closest to the player, with a bonus for carrying straight on so
    // cops don't zigzag at every crossing.
    function pickNextNode(c) {
        var exits = nodeExits(c.ni, c.nj);
        var opts = [], k;
        for (k = 0; k < 4; k++) {
            if (!exits[k][2]) continue;
            if (exits[k][0] === c.pi && exits[k][1] === c.pj) continue;
            opts.push(exits[k]);
        }
        if (!opts.length) {                       // nowhere to go but back
            for (k = 0; k < 4; k++) if (exits[k][2]) opts.push(exits[k]);
        }
        if (!opts.length) return;

        var dirX = wrapDelta(c.ni - c.pi), dirY = wrapDelta(c.nj - c.pj);
        var best = null, bestScore = Infinity;
        for (var m = 0; m < opts.length; m++) {
            var o = opts[m];
            var dx = wrapPos(nodePos(o[0]) - car.x);
            var dy = wrapPos(nodePos(o[1]) - car.y);
            var score = Math.sqrt(dx * dx + dy * dy);
            if (wrapDelta(o[0] - c.ni) === dirX &&
                wrapDelta(o[1] - c.nj) === dirY) score -= 300;
            score += rand2(c.idx * 131 + o[0] * 7 + o[1],
                           c.idx * 17 + o[1] * 13) * 160;
            if (score < bestScore) { bestScore = score; best = o; }
        }
        if (!best) return;
        c.pi = c.ni; c.pj = c.nj;
        c.ni = best[0]; c.nj = best[1];
    }

    // Pull the cop toward the centre line of the segment between its
    // previous and next node, so it tracks the street instead of
    // swinging wide across corners or onto the grass.
    function hugRoad(c, dt) {
        var px = nodePos(c.pi), py = nodePos(c.pj);
        var tx = nodePos(c.ni), ty = nodePos(c.nj);
        var ux = wrapPos(tx - px), uy = wrapPos(ty - py);
        var ul = Math.sqrt(ux * ux + uy * uy);
        if (ul < 1) return;
        ux /= ul; uy /= ul;
        var rx = wrapPos(c.x - px), ry = wrapPos(c.y - py);
        var lat = ux * ry - uy * rx;             // signed distance off the line

        // Only smooth things out once we're ALREADY close to the line.
        // Snapping in from far away (e.g. arriving off the grass) would
        // yank the cruiser sideways and look exactly like a teleport.
        if (Math.abs(lat) > ROAD_W / 2 + 24) return;

        // ...and even then, ease in at a capped sideways rate
        var corr = lat * Math.min(1, dt * 5);
        var maxStep = 150 * dt;                  // px of lateral motion per second
        if (corr > maxStep) corr = maxStep;
        else if (corr < -maxStep) corr = -maxStep;

        c.x -= (-uy) * corr;
        c.y -= (ux) * corr;
        c.x = ((c.x % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
        c.y = ((c.y % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
    }

    function updateCops(dt) {
        for (var i = 0; i < cops.length; i++) {
            var c = cops[i];

            // distance to the player (needed for mode + speed decisions)
            var pdx = wrapPos(car.x - c.x), pdy = wrapPos(car.y - c.y);
            var playerDist = Math.sqrt(pdx * pdx + pdy * pdy);

            // The cop sticks to the street graph while both cars are on
            // roads, but if YOU go off-road (or it gets close enough for
            // the final approach) it abandons the lanes and beelines
            // across the grass - otherwise hiding on a lawn would make
            // you untouchable.
            var onPlayerRoad = roadAt(car.x, car.y) !== 0;
            var onOwnRoad = roadAt(c.x, c.y) !== 0;
            var direct = !onPlayerRoad || !onOwnRoad || playerDist < 320;

            var desired, nodeDist = 0;
            if (direct) {
                desired = Math.atan2(pdy, pdx);
            } else {
                // arrive at the target node -> choose the next one
                var tx = nodePos(c.ni), ty = nodePos(c.nj);
                var ndx = wrapPos(tx - c.x), ndy = wrapPos(ty - c.y);
                nodeDist = Math.sqrt(ndx * ndx + ndy * ndy);
                if (nodeDist < 60) pickNextNode(c);

                // steer toward the target node
                tx = nodePos(c.ni); ty = nodePos(c.nj);
                ndx = wrapPos(tx - c.x); ndy = wrapPos(ty - c.y);
                desired = Math.atan2(ndy, ndx);
            }

            // Building lookahead: probe ~0.3s of driving ahead and, if a
            // wall is in the way, brake hard and swerve around it instead
            // of grinding face-first into the facade. If it CAN'T dodge
            // (coming in too fast), the crash check below takes over.
            var wallAhead = false;
            var probe = 70 + Math.abs(c.speed) * 0.3;
            var lookX = c.x + Math.cos(c.angle) * probe;
            var lookY = c.y + Math.sin(c.angle) * probe;
            if (pointInBuilding(lookX, lookY)) {
                wallAhead = true;
                if (!c.swerve || c.swerveT <= 0) {
                    // pick whichever shoulder is clear
                    var aL = c.angle - 1.0, aR = c.angle + 1.0;
                    var blockedL = pointInBuilding(c.x + Math.cos(aL) * probe,
                                                   c.y + Math.sin(aL) * probe);
                    var blockedR = pointInBuilding(c.x + Math.cos(aR) * probe,
                                                   c.y + Math.sin(aR) * probe);
                    if (blockedL && !blockedR) c.swerve = 1;
                    else if (!blockedL && blockedR) c.swerve = -1;
                    else c.swerve = rand2(c.idx * 31 + Math.floor(clock * 10), 3) < 0.5 ? -1 : 1;
                    c.swerveT = 0.9;
                }
                desired = c.angle + c.swerve * 1.1;   // turn away from the wall
            } else if (c.swerveT > 0) {
                // keep the evasive arc for a beat so it can't oscillate
                c.swerveT -= dt;
                if (c.swerveT > 0) desired = c.angle + c.swerve * 1.1;
                else c.swerve = 0;
            }

            var da = desired - c.angle;
            while (da > Math.PI) da -= Math.PI * 2;
            while (da < -Math.PI) da += Math.PI * 2;
            var maxTurn = COP_TURN * dt;
            c.angle += Math.max(-maxTurn, Math.min(maxTurn, da));

            // speed: chase hard, ease the corners, and ease right down
            // as it closes in so it stops ~95px short of you instead of
            // driving into the back of the car and shunting it
            var target;
            if (playerDist <= COP_STANDOFF) {
                target = 0;
            } else {
                target = COP_MAX_SPEED;
                var limited = false;
                if (wallAhead) { target = Math.min(target, 450); limited = true; }
                if (Math.abs(da) > 0.9) { target = Math.min(target, 250); limited = true; }
                if (!direct && nodeDist < 150) { target = Math.min(target, 210); limited = true; }
                if (playerDist < 340) {
                    target = Math.min(target,
                        (playerDist - COP_STANDOFF) * 5 + 30);
                    limited = false;      // easing up to a stop is intentional
                }
                // Stuck guard: if it has been dawdling through corners or
                // node approaches for over 2s while the player is far
                // away, floor it - a bump against a wall must never leave
                // a cruiser crawling when nobody is even near it.
                if (limited) c.slowT = (c.slowT || 0) + dt;
                else c.slowT = 0;
                if (c.slowT > 2 && playerDist >= 340) {
                    target = COP_MAX_SPEED;
                    c.slowT = 0;
                }
            }
            if (c.speed < target) {
                c.speed = Math.min(target, c.speed + COP_ACCEL * dt);
            } else {
                c.speed = Math.max(target, c.speed - COP_BRAKE * dt);
            }

            c.x += Math.cos(c.angle) * c.speed * dt;
            c.y += Math.sin(c.angle) * c.speed * dt;
            c.x = ((c.x % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
            c.y = ((c.y % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;

            if (!direct) hugRoad(c, dt);
            var hit = collideBuildings(c, 26, false);   // (belt and braces)

            // Couldn't stop in time -> the wall wins: tear a chunk out
            // of the building, explode, and a replacement rolls out of
            // the station. Cops only crawl off a bump; this needs speed.
            // Every wreck also pays the player $15.
            if (hit && c.speed >= CRASH_SPEED && !hit.b.police) {
                carveHole(hit.b, hit.cx, hit.cy);
                booms.push({ x: c.x, y: c.y, t: 0 });
                score += 15;
                pops.push({ x: c.x, y: c.y, t: 0, v: 15 });
                cops.splice(i, 1);
                i--;
                spawnCop();        // fresh cruiser leaves the station
                continue;
            }
        }
    }

    // Cruiser vs cruiser: they shove each other apart so two cops can
    // never stack on top of one another. Two passes, because with a
    // cluster of cops resolving pair (0,1) can nudge 0 back into 2 -
    // one pass left them welded at ~48px. Contact costs NO speed: an
    // earlier version multiplied speed by 0.7 on every touching frame,
    // which ground the whole pack to a halt wherever they clustered.
    function collideCopPairs() {
        var R = 26, min = R + R;
        for (var pass = 0; pass < 2; pass++) {
            for (var i = 0; i < cops.length; i++) {
                for (var j = i + 1; j < cops.length; j++) {
                    var dx = wrapPos(cops[j].x - cops[i].x);
                    var dy = wrapPos(cops[j].y - cops[i].y);
                    var d2 = dx * dx + dy * dy;
                    if (d2 >= min * min) continue;
                    if (d2 === 0) {
                        // spawned exactly on top of each other
                        cops[i].x = ((cops[i].x - 32) % MAP_SIZE + MAP_SIZE) % MAP_SIZE;
                        cops[j].x = ((cops[j].x + 32) % MAP_SIZE + MAP_SIZE) % MAP_SIZE;
                        continue;
                    }
                    var d = Math.sqrt(d2);
                    var push = (min - d) / 2;
                    var ux = dx / d, uy = dy / d;
                    cops[i].x = ((cops[i].x - ux * push) % MAP_SIZE + MAP_SIZE) % MAP_SIZE;
                    cops[i].y = ((cops[i].y - uy * push) % MAP_SIZE + MAP_SIZE) % MAP_SIZE;
                    cops[j].x = ((cops[j].x + ux * push) % MAP_SIZE + MAP_SIZE) % MAP_SIZE;
                    cops[j].y = ((cops[j].y + uy * push) % MAP_SIZE + MAP_SIZE) % MAP_SIZE;
                }
            }
        }
    }

    // Rounded rectangle path helper (top-down car bodies look much
    // better with soft corners than raw fillRect boxes)
    function rr(x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    }

    // One shared car shell: wheels poking out, rounded body, glass,
    // head and tail lights. The player and the cops only differ in
    // paint (and the cop's light bar).
    function drawVehicleShell(body, glass) {
        // wheels
        ctx.fillStyle = "#151515";
        rr(-15, -14, 11, 5, 2); ctx.fill();
        rr(5, -14, 11, 5, 2); ctx.fill();
        rr(-15, 9, 11, 5, 2); ctx.fill();
        rr(5, 9, 11, 5, 2); ctx.fill();

        // body
        rr(-22, -11, 44, 22, 7);
        ctx.fillStyle = body;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#1d1d1f";
        ctx.stroke();

        // windshield + rear window
        ctx.fillStyle = glass;
        rr(6, -8, 7, 16, 3); ctx.fill();
        rr(-13, -7, 5, 14, 2); ctx.fill();

        // headlights / taillights
        ctx.fillStyle = "#ffe082";
        ctx.fillRect(18, -8, 3, 5);
        ctx.fillRect(18, 3, 3, 5);
        ctx.fillStyle = "#ef5350";
        ctx.fillRect(-21, -8, 3, 5);
        ctx.fillRect(-21, 3, 3, 5);
    }

    function drawCop(c, px, py) {
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(c.angle);

        // shadow
        ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
        rr(-20, -9, 42, 24, 7); ctx.fill();

        drawVehicleShell("#14161b", "#3a4550");

        // roof light bar
        ctx.fillStyle = "#2979ff";
        ctx.fillRect(-2, -10, 3, 20);
        ctx.fillStyle = "#ff1744";
        ctx.fillRect(1, -10, 3, 20);

        ctx.restore();
    }

    function drawCar() {
        ctx.save();
        ctx.translate(car.x, car.y);
        ctx.rotate(car.angle);

        // shadow
        ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
        rr(-20, -9, 42, 24, 7); ctx.fill();

        // In a room your car wears the colour the host gave you, so
        // "I'm the red one" is something you can actually see.
        drawVehicleShell(mp.code && mp.color ? mp.color : "#f4f6f8",
                         "#2b3a4a");

        // bonnet accent line, so it reads as a car and not a white box
        ctx.strokeStyle = "rgba(0, 0, 0, 0.15)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(14, -6);
        ctx.lineTo(14, 6);
        ctx.stroke();

        ctx.restore();
    }

    // ---------------------------------------------------------------
    // Road assist: on a street the car slowly straightens to that
    // road's axis (0 or 90 degrees), so it drifts along one x/y line.
    // Gentle enough that you can still steer off the road any time.
    // ---------------------------------------------------------------
    var ALIGN_RATE = 1.3;      // rad/s of auto-straightening
    var ALIGN_MAX = 0.8;       // only help if you're within ~46 degrees

    // What is under this point?  0 = off-road (or a crossing),
    // 1 = an east-west street, 2 = a north-south street.
    function roadAt(x, y) {
        var ci = Math.round(x / CELL);
        var cj = Math.round(y / CELL);
        var dxm = Math.abs(x - nodePos(ci));   // distance to nearest N-S line
        var dym = Math.abs(y - nodePos(cj));   // distance to nearest E-W line
        var ON = ROAD_W / 2;
        if (dym <= ON && dxm > ON) {
            var col = Math.floor(x / CELL);
            if (edgeH(col, cj) || edgeH(col - 1, cj)) return 1;
        } else if (dxm <= ON && dym > ON) {
            var row = Math.floor(y / CELL);
            if (edgeV(ci, row) || edgeV(ci, row - 1)) return 2;
        }
        return 0;
    }

    function roadAssist(dt) {
        if (Math.abs(car.speed) < 60) return;      // crawling: leave it alone

        var kind = roadAt(car.x, car.y);
        if (kind === 0) return;                    // crossing or off-road

        var target;
        if (kind === 1) {
            var to0 = -car.angle, toPi = Math.PI - car.angle;
            while (to0 > Math.PI) to0 -= Math.PI * 2;
            while (to0 < -Math.PI) to0 += Math.PI * 2;
            while (toPi > Math.PI) toPi -= Math.PI * 2;
            while (toPi < -Math.PI) toPi += Math.PI * 2;
            target = Math.abs(to0) <= Math.abs(toPi) ? 0 : Math.PI;
        } else {
            var toA = Math.PI / 2 - car.angle, toB = -Math.PI / 2 - car.angle;
            while (toA > Math.PI) toA -= Math.PI * 2;
            while (toA < -Math.PI) toA += Math.PI * 2;
            while (toB > Math.PI) toB -= Math.PI * 2;
            while (toB < -Math.PI) toB += Math.PI * 2;
            target = Math.abs(toA) <= Math.abs(toB) ? Math.PI / 2 : -Math.PI / 2;
        }

        var delta = target - car.angle;
        while (delta > Math.PI) delta -= Math.PI * 2;
        while (delta < -Math.PI) delta += Math.PI * 2;
        if (Math.abs(delta) > ALIGN_MAX) return;   // mid-turn: don't fight it

        var strength = Math.min(1, Math.abs(car.speed) / 220);
        var step = Math.max(-ALIGN_RATE * dt * strength,
                            Math.min(ALIGN_RATE * dt * strength, delta));
        car.angle += step;
    }

    function update(dt) {
        // Wasted screen is up: the world stays frozen until Play Again
        if (wasted) return;

        var throttle = 0;
        var steer = 0;

        // Spectating: the world keeps running, you just aren't driving.
        // FREEZE troll: controls go dead for a few seconds.
        var frozen = mp.spectating || Date.now() < mp.frozenUntil;
        if (!frozen) {
            if (isDown("KeyW", "ArrowUp")) throttle += 1;
            if (isDown("KeyS", "ArrowDown")) throttle -= 1;
            if (isDown("KeyA", "ArrowLeft")) steer -= 1;
            if (isDown("KeyD", "ArrowRight")) steer += 1;
        }

        // Throttle / braking / reversing
        if (throttle > 0) {
            car.speed += ACCEL * dt;
        } else if (throttle < 0) {
            if (car.speed > 0) {
                car.speed -= BRAKE * dt;          // braking while moving forward
            } else {
                car.speed -= REVERSE_ACCEL * dt;  // reversing
            }
        }

        // Drag slows the car down when coasting
        car.speed -= car.speed * DRAG * dt;
        car.speed = Math.max(-MAX_REVERSE, Math.min(MAX_SPEED, car.speed));

        // Steering only works while rolling (grip scales with speed)
        if (steer !== 0) {
            var grip = Math.min(Math.abs(car.speed) / GRIP_SPEED, 1);
            var direction = car.speed >= 0 ? 1 : -1;
            car.angle += steer * TURN_RATE * grip * direction * dt;
            // Cornering scrub: hauling the wheel costs you speed, the
            // same way real tyres scrub it off in a hard turn.
            car.speed -= car.speed * TURN_SCRUB * Math.abs(steer) * dt;
        }

        // While you're on a street, gently settle the car onto the
        // road's direction so it tracks along one axis. It's only a
        // nudge: you can always steer off the road, and it never fires
        // at crossings, at a standstill, or when you're already
        // turning hard (delta over 0.8 rad is treated as intent).
        roadAssist(dt);

        // Move
        car.x += Math.cos(car.angle) * car.speed * dt;
        car.y += Math.sin(car.angle) * car.speed * dt;

        // Pac-Man wrap: leave one edge, enter from the other side
        car.x = ((car.x % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
        car.y = ((car.y % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;

        // Buildings block the car. Contact pushes the car back out and
        // scrubs off speed - but it never turns the car, so hitting a
        // wall keeps your heading and you slide along it.
        collideBuildings(car, 24, true);

        // Cop cars are solid too (and they slow you down on contact)
        collideCops();

        // Cops chase the player
        updateCops(dt);

        // ...and shove each other out of the way
        collideCopPairs();

        // money bags + their collect animations
        collectBags();
        updatePops(dt);
        updateBooms(dt);
        clock += dt;

        // a fresh cruiser joins the chase every 15 seconds survived
        if (survived >= nextCopAt) {
            spawnCop();
            nextCopAt += 15;
        }

        // "Getting busted" meter: fills up while you hang around a cop
        updateBust(dt);
    }

    // ---------------------------------------------------------------
    // Cop collision - circle vs circle, push-out only (heading and
    // speed stay exactly as they were, same as building walls)
    // ---------------------------------------------------------------
    function collideCops() {
        var R = 24, COP_R = 26, min = R + COP_R;
        for (var i = 0; i < cops.length; i++) {
            var dx = car.x - cops[i].x, dy = car.y - cops[i].y;
            // shortest way round the wrap-around map
            if (dx > MAP_SIZE / 2) dx -= MAP_SIZE; else if (dx < -MAP_SIZE / 2) dx += MAP_SIZE;
            if (dy > MAP_SIZE / 2) dy -= MAP_SIZE; else if (dy < -MAP_SIZE / 2) dy += MAP_SIZE;
            var d2 = dx * dx + dy * dy;
            if (d2 >= min * min || d2 === 0) continue;
            var d = Math.sqrt(d2);
            car.x += dx / d * (min - d);
            car.y += dy / d * (min - d);
            car.x = ((car.x % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
            car.y = ((car.y % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
            // clipping a cop car also costs you speed (heading unchanged)
            scrubSpeed(dx / d, dy / d);
        }
    }

    // ---------------------------------------------------------------
    // Money bags - score pickups sitting on the road centre lines.
    // Spots come from the seed hash, so the same seed = the same bags
    // (and later, the same bags for every multiplayer peer).
    // ---------------------------------------------------------------
    var BAG_COUNT = 80;
    var bags = [];        // {x, y} currently on the map
    var pops = [];        // {x, y, t} collect animations
    var score = 0;
    var nextBagK = 0;
    var clock = 0;        // seconds since the run started (bag bobbing)

    function bagSpot(k) {
        for (var attempt = 0; attempt < 40; attempt++) {
            var r  = rand2(k * 613 + attempt * 7 + 5, 4242);
            var r2 = rand2(k * 271 + attempt * 13 + 9, 777);
            var r3 = rand2(k * 97 + attempt * 29 + 3, 31337);
            var horiz = r < 0.5;
            var i = Math.floor(r2 * NODE_MAX) % NODE_MAX;
            var j = Math.floor(r3 * NODE_MAX) % NODE_MAX;
            var t = 0.15 + rand2(k * 53 + attempt * 11 + 17, 99) * 0.7;
            if (horiz) {
                if (!edgeH(i, j)) continue;
                return { x: (i + t) * CELL, y: j * CELL };
            }
            if (!edgeV(i, j)) continue;
            return { x: i * CELL, y: (j + t) * CELL };
        }
        return null;
    }

    function refillBags() {
        bags.length = 0;
        nextBagK = 0;
        for (var k = 0; k < BAG_COUNT; k++) {
            var spot = bagSpot(nextBagK++);
            if (spot) bags.push(spot);
        }
    }

    function collectBags() {
        for (var i = bags.length - 1; i >= 0; i--) {
            var b = bags[i];
            var dx = Math.abs(car.x - b.x); dx = Math.min(dx, MAP_SIZE - dx);
            var dy = Math.abs(car.y - b.y); dy = Math.min(dy, MAP_SIZE - dy);
            if (dx * dx + dy * dy > 40 * 40) continue;
            score += 100;
            pops.push({ x: b.x, y: b.y, t: 0, v: 100 });
            bags.splice(i, 1);
            var spot = bagSpot(nextBagK++);
            if (spot) bags.push(spot);
        }
    }

    function updatePops(dt) {
        for (var i = pops.length - 1; i >= 0; i--) {
            pops[i].t += dt;
            if (pops[i].t >= 0.8) pops.splice(i, 1);
        }
    }

    function updateBooms(dt) {
        for (var i = booms.length - 1; i >= 0; i--) {
            booms[i].t += dt;
            if (booms[i].t >= BOOM_LIFE) booms.splice(i, 1);
        }
    }

    // Cop explosion: flash core -> expanding fireball -> smoke ring
    function drawBooms(px, py) {
        for (var i = 0; i < booms.length; i++) {
            var b = booms[i];
            var pr = b.t / BOOM_LIFE;            // 0..1
            var alpha = 1 - pr;
            var x = b.x + px, y = b.y + py;

            // fireball
            ctx.fillStyle = "rgba(255, 168, 40," + (alpha * 0.9).toFixed(3) + ")";
            ctx.beginPath();
            ctx.arc(x, y, 16 + 54 * pr, 0, Math.PI * 2);
            ctx.fill();

            // hot core (only early)
            if (pr < 0.5) {
                ctx.fillStyle = "rgba(255, 246, 200," + (1 - pr * 2).toFixed(3) + ")";
                ctx.beginPath();
                ctx.arc(x, y, 10 + 22 * pr, 0, Math.PI * 2);
                ctx.fill();
            }

            // smoke ring drifting outward
            ctx.strokeStyle = "rgba(70, 70, 74," + (alpha * 0.7).toFixed(3) + ")";
            ctx.lineWidth = 10 * (1 - pr) + 2;
            ctx.beginPath();
            ctx.arc(x, y, 24 + 76 * pr, 0, Math.PI * 2);
            ctx.stroke();
        }
    }

    function drawBag(bx, by) {
        var bob = Math.sin(clock * 4 + bx * 0.01) * 2.5;
        ctx.save();
        ctx.translate(bx, by + bob);

        // shadow
        ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
        ctx.beginPath();
        ctx.ellipse(0, 13, 10, 4, 0, 0, Math.PI * 2);
        ctx.fill();

        // neck + tie
        ctx.fillStyle = "#1f7a35";
        ctx.fillRect(-5, -13, 10, 8);
        ctx.fillStyle = "#14522a";
        ctx.fillRect(-7, -14, 14, 3);

        // bag body
        ctx.fillStyle = "#2f9e44";
        ctx.beginPath();
        ctx.arc(0, 5, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "rgba(0, 0, 0, 0.35)";
        ctx.stroke();

        // gold $
        ctx.fillStyle = "#ffd54f";
        ctx.font = "bold 15px monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("$", 0, 6);

        ctx.restore();
    }

    // collect animation: expanding gold ring + floating "+100"
    function drawPops(px, py) {
        for (var i = 0; i < pops.length; i++) {
            var p = pops[i];
            var pr = p.t / 0.8;
            var alpha = 1 - pr;
            var x = p.x + px, y = p.y + py;

            ctx.strokeStyle = "rgba(255, 213, 79," + (alpha * 0.9).toFixed(3) + ")";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(x, y, 14 + 46 * pr, 0, Math.PI * 2);
            ctx.stroke();

            ctx.fillStyle = "rgba(255, 213, 79," + alpha.toFixed(3) + ")";
            ctx.font = "bold 22px monospace";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("+" + (p.v || 100), x, y - 26 - 44 * pr);
        }
    }

    refillBags();
    window.game.bags = bags;
    window.game.pops = pops;
    window.game.booms = booms;
    window.game.holes = holes;
    window.game.getScore = function () { return score; };

    // ---------------------------------------------------------------
    // Blue -> red progress bar: the closer you sit to a cop, the faster
    // it fills; back off and it drains again. Nothing happens at 100% yet.
    // ---------------------------------------------------------------
    var BUST_RANGE = 240;      // px - inside this the cop "has" you
    var bust = 0;              // 0..1 meter
    var survived = 0;          // seconds since the run started
    var nextCopAt = 15;        // first extra cop joins 15s in, then every 15s
    var wasted = false;        // frozen after the meter fills
    var bustEl = document.getElementById("bust");
    var bustFillEl = document.getElementById("bustFill");
    var wastedEl = document.getElementById("wasted");
    var wastedTimeEl = document.getElementById("wastedTime");
    var wastedScoreEl = document.getElementById("wastedScore");

    function fmtTime(s) {
        s = Math.floor(s);
        var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
        if (h > 0) return h + "h " + m + "m " + sec + "s";
        return m + "m " + sec + "s";
    }

    function showWasted() {
        wasted = true;
        car.speed = 0;
        bustEl.style.display = "none";
        wastedTimeEl.textContent = "You survived " + fmtTime(survived);
        wastedScoreEl.textContent = "Score: " + score;
        wastedEl.style.display = "flex";
    }

    // "Play Again": fresh run from the spawn crossing
    function restartGame() {
        wasted = false;
        bust = 0;
        survived = 0;
        nextCopAt = 15;
        bustFillEl.style.width = "0%";
        document.documentElement.style.setProperty("--bust", "0");
        bustEl.style.display = "none";
        wastedEl.style.display = "none";
        cops.length = 0;
        mp.borrowed = 0;         // fresh chase = nothing borrowed anymore
        score = 0;
        pops.length = 0;
        booms.length = 0;
        for (var hk in holes) delete holes[hk];   // fresh city again
        refillBags();
        clock = 0;
        car.x = SPAWN_NODE * CELL;
        car.y = SPAWN_NODE * CELL;
        car.angle = 0;
        car.speed = 0;
    }

    function updateBust(dt) {
        // Spectating: your car is parked out of the way - no bust meter
        if (mp.spectating) {
            bust = 0;
            bustEl.style.display = "none";
            bustFillEl.style.width = "0%";
            return;
        }
        survived += dt;
        var near = Infinity;
        for (var i = 0; i < cops.length; i++) {
            var dx = Math.abs(car.x - cops[i].x); dx = Math.min(dx, MAP_SIZE - dx);
            var dy = Math.abs(car.y - cops[i].y); dy = Math.min(dy, MAP_SIZE - dy);
            var d = Math.sqrt(dx * dx + dy * dy);
            if (d < near) near = d;
        }
        if (near < BUST_RANGE) {
            // full in ~3s at point-blank, slower at the edge of the range
            bust += dt * (1 - near / BUST_RANGE) / 3;
        } else {
            bust -= dt / 2;      // safe: it empties again
        }
        bust = Math.max(0, Math.min(1, bust));
        document.documentElement.style.setProperty("--bust", bust.toFixed(3));
        if (bust >= 1) {
            // In a room you go straight to the spectator view instead
            // of ending the run - no "BUSTED" card, just the whole map
            if (multiplayer && mp.code) {
                mp.bustedRun = true;
                becomeSpectator("SPECTATING");
            } else showWasted();
            return;
        }
        bustEl.style.display = bust > 0 ? "block" : "none";
        bustFillEl.style.width = (bust * 100).toFixed(1) + "%";
    }

    // ---------------------------------------------------------------
    // Night lighting. One layer of darkness is laid over the frame;
    // headlight beams and lamp pools are punched OUT of that layer
    // (destination-out), so wherever light falls you see the world at
    // full brightness instead of a painted-on glow.
    // ---------------------------------------------------------------
    function punchPool(c2, x, y, r, a) {
        var g = c2.createRadialGradient(x, y, r * 0.15, x, y, r);
        g.addColorStop(0, "rgba(0,0,0," + a + ")");
        g.addColorStop(1, "rgba(0,0,0,0)");
        c2.fillStyle = g;
        c2.beginPath();
        c2.arc(x, y, r, 0, Math.PI * 2);
        c2.fill();
    }

    // Headlight beam: an elongated pool stretched out in front of a car,
    // rotating with it so the lit patch always leads the direction of travel.
    function punchCone(c2, x, y, ang, len, a) {
        c2.save();
        c2.translate(x, y);
        c2.rotate(ang);
        c2.scale(1.7, 0.72);
        var cx = len * 0.45;
        var r = len * 0.62;
        var g = c2.createRadialGradient(cx, 0, 10, cx, 0, r);
        g.addColorStop(0, "rgba(0,0,0," + a + ")");
        g.addColorStop(0.5, "rgba(0,0,0," + (a * 0.55).toFixed(3) + ")");
        g.addColorStop(1, "rgba(0,0,0,0)");
        c2.fillStyle = g;
        c2.beginPath();
        c2.arc(cx, 0, r, 0, Math.PI * 2);
        c2.fill();
        c2.restore();
    }

    function drawNight(camX, camY) {
        var w = width, h = height;

        // 1) blanket everything in darkness
        lightCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        lightCtx.globalCompositeOperation = "source-over";
        lightCtx.fillStyle = "rgba(4, 7, 24, 0.84)";
        lightCtx.fillRect(0, 0, w, h);

        // 2) punch the lights out of it
        lightCtx.globalCompositeOperation = "destination-out";
        // light comes from whoever the camera is watching while spectating
        var lc = mp.spectating && mpTarget() ? mpTarget() : car;
        var psx = wrapPos(lc.x - camX), psy = wrapPos(lc.y - camY);
        punchCone(lightCtx, psx, psy, lc.angle, 300, 0.96);
        punchPool(lightCtx, psx, psy, 78, 0.8);

        for (var i = 0; i < cops.length; i++) {
            var c = cops[i];
            var sx = wrapPos(c.x - camX), sy = wrapPos(c.y - camY);
            if (sx < -360 || sx > w + 360 || sy < -360 || sy > h + 360) continue;
            punchCone(lightCtx, sx, sy, c.angle, 230, 0.9);
            punchPool(lightCtx, sx, sy, 58, 0.72);
        }

        // 3) lay the light layer over the frame
        ctx.drawImage(lightCanvas, 0, 0, w, h);

        // 4) flashing red/blue siren glow on top (additive)
        ctx.globalCompositeOperation = "lighter";
        for (var j = 0; j < cops.length; j++) {
            var cp = cops[j];
            var cx2 = wrapPos(cp.x - camX), cy2 = wrapPos(cp.y - camY);
            if (cx2 < -140 || cx2 > w + 140 || cy2 < -140 || cy2 > h + 140) continue;
            var red = (Math.floor(clock * 7) + j) % 2 === 0;
            var gg = ctx.createRadialGradient(cx2, cy2, 6, cx2, cy2, 95);
            gg.addColorStop(0, red ? "rgba(255,48,64,0.55)"
                                  : "rgba(70,120,255,0.55)");
            gg.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = gg;
            ctx.beginPath();
            ctx.arc(cx2, cy2, 95, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.globalCompositeOperation = "source-over";
    }

    // The city, drawn in world space. The caller has already applied
    // setTransform(dpr) and save()/translate(-camX, -camY), so every
    // coordinate in here is a world coordinate.
    function drawWorld(camX, camY) {

        // Grass: fill every map-sized repeat touching the viewport, so the
        // world looks perfectly seamless across the wrap-around edges
        ctx.fillStyle = textures.grass || GRASS_COLOR;
        var ox0 = Math.floor(camX / MAP_SIZE) * MAP_SIZE;
        var oy0 = Math.floor(camY / MAP_SIZE) * MAP_SIZE;
        for (var ox = ox0; ox < camX + width; ox += MAP_SIZE) {
            for (var oy = oy0; oy < camY + height; oy += MAP_SIZE) {
                ctx.fillRect(ox, oy, MAP_SIZE, MAP_SIZE);
            }
        }

        // Roads on top of the grass
        drawRoads(camX, camY);

        // Money bags on the roads (drawn with wrap-around copies so one
        // near a map edge still shows up when the camera wraps past it)
        for (var bi = 0; bi < bags.length; bi++) {
            for (var ox2 = -1; ox2 <= 1; ox2++) {
                for (var oy2 = -1; oy2 <= 1; oy2++) {
                    var bx = bags[bi].x + ox2 * MAP_SIZE;
                    var by = bags[bi].y + oy2 * MAP_SIZE;
                    if (bx < camX - 40 || bx > camX + width + 40 ||
                        by < camY - 40 || by > camY + height + 40) continue;
                    drawBag(bx, by);
                }
            }
        }
        for (var pi2 = -1; pi2 <= 1; pi2++) {
            for (var pj2 = -1; pj2 <= 1; pj2++) {
                drawPops(pi2 * MAP_SIZE, pj2 * MAP_SIZE);
            }
        }

        // Flat top-down buildings first, car always on top - collision
        // keeps them from ever overlapping, so no ordering tricks needed
        eachVisibleBuilding(camX, camY, drawBuilding);
        // While spectating your own car stays out of the world entirely
        if (!mp.spectating) drawCar();
        drawRemotes(camX, camY);

        // Cop cars (drawn with wrap-around copies so one sitting near a
        // map edge still shows up when the camera wraps past it)
        for (var ci2 = 0; ci2 < cops.length; ci2++) {
            for (var ox = -1; ox <= 1; ox++) {
                for (var oy = -1; oy <= 1; oy++) {
                    var px = cops[ci2].x + ox * MAP_SIZE;
                    var py = cops[ci2].y + oy * MAP_SIZE;
                    if (px < camX - 60 || px > camX + width + 60 ||
                        py < camY - 60 || py > camY + height + 60) continue;
                    drawCop(cops[ci2], px, py);
                }
            }
        }

        // Cop explosions on top of everything in the world
        for (var bo2 = -1; bo2 <= 1; bo2++) {
            for (var bj2 = -1; bj2 <= 1; bj2++) {
                drawBooms(bo2 * MAP_SIZE, bj2 * MAP_SIZE);
            }
        }

    }

    // Camera, night and screen furniture - everything that is about
    // the viewport rather than about the city itself.
    function drawPlayfield() {
        // The backing store is in device pixels; draw in CSS pixels so
        // the camera and every cull test match what is actually visible
        // (without this, hi-DPI screens showed extra world that the
        // culling never visited - things vanished along the right and
        // bottom edges while still on screen).
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        // Camera follows the car - or the player you're spectating
        var focus = mp.spectating ? mpTarget() : null;
        var camX = (focus ? focus.x : car.x) - width / 2;
        var camY = (focus ? focus.y : car.y) - height / 2;

        // Backdrop (normally never seen - the map wraps to cover everything)
        ctx.fillStyle = GRASS_COLOR;
        ctx.fillRect(0, 0, width, height);

        ctx.save();
        ctx.translate(-camX, -camY);
        drawWorld(camX, camY);
        ctx.restore();

        // Night: darkness over the whole frame with headlight beams
        // punched out of it, so the road ahead genuinely lights up
        if (typeof nightOn !== "undefined" && nightOn) drawNight(camX, camY);

        // Remember where the camera sat, so a click can be mapped back
        // onto the world: click a car to watch it, click ground to un-zoom
        lastCamX = camX;
        lastCamY = camY;
    }

    function updateHud() {
        // HUD: score, cops out, survival time, speed gauge
        scoreEl.textContent = score;
        // Total across the room, not just your own tail: you have 4
        // chasing you and they have 5 chasing them, but both of you
        // should read 9 - the same cruisers, split by who they're on.
        var copTotal = cops.length;
        for (var rr2 in remoteCars) copTotal += remoteCars[rr2].cops.length;
        copsEl.textContent = "COPS: " + copTotal;
        timeEl.textContent = fmtTime(survived);
        var kmh = Math.round(Math.abs(car.speed) * 0.55);
        speedValEl.textContent = kmh + " km/h";
        speedFillEl.style.width =
            (Math.min(1, Math.abs(car.speed) / MAX_SPEED) * 100).toFixed(0) + "%";

        // The colour the host handed you. Only meaningful in a room -
        // outside one there is no roster and the chip stays hidden.
        if (myColorEl) {
            if (multiplayer && mp.code && mp.color) {
                myColorEl.classList.add("on");
                myColorSwEl.style.background = mp.color;
                myColorTxEl.textContent = mp.color.toUpperCase();
            } else {
                myColorEl.classList.remove("on");
            }
        }
    }

    // ---------------------------------------------------------------
    // Spectator overview - the whole city on one screen
    // ---------------------------------------------------------------
    // The static world is baked into an offscreen bitmap once (and
    // again whenever a crater is punched out of a building). At this
    // zoom the camera can see every one of the ~16,000 buildings at
    // once, so re-drawing them each frame would cost far more than
    // blitting a single image.
    var OV_PX = 1024;
    var ovCanvas = null;
    var ovCtx = null;
    var ovDirty = true;
    var ovBuiltAt = 0;
    var ovHits = [];              // click targets: screen pos per player
    var lastCamX = 0, lastCamY = 0;   // last playfield camera, for clicks

    function markOverviewDirty() { ovDirty = true; }

    function ensureOverviewMap() {
        if (!ovCanvas) {
            ovCanvas = document.createElement("canvas");
            ovCanvas.width = OV_PX;
            ovCanvas.height = OV_PX;
            ovCtx = ovCanvas.getContext("2d");
            ovDirty = true;
        }
        if (!ovDirty) return;
        var now = Date.now();
        // Craters can be carved several times a second; bake at most
        // every 1.2s so a busy chase never stalls on a rebuild.
        if (ovBuiltAt && now - ovBuiltAt < 1200) return;
        buildOverviewMap(now);
    }

    function buildOverviewMap(now) {
        // The world renderer addresses a plain `ctx` and culls against
        // the globals `width`/`height`, so baking simply points both at
        // the offscreen buffer for the duration of one full-city pass
        // and puts them back afterwards.
        var keepCtx = ctx, keepW = width, keepH = height;
        var s = OV_PX / MAP_SIZE;
        ctx = ovCtx;
        width = MAP_SIZE;         // world px this camera can see
        height = MAP_SIZE;
        try {
            ovCtx.setTransform(1, 0, 0, 1, 0, 0);
            ovCtx.clearRect(0, 0, OV_PX, OV_PX);
            ovCtx.setTransform(s, 0, 0, s, 0, 0);
            ovCtx.fillStyle = textures.grass || GRASS_COLOR;
            ovCtx.fillRect(0, 0, MAP_SIZE, MAP_SIZE);
            drawRoads(0, 0);
            eachVisibleBuilding(0, 0, drawBuilding);
        } catch (e) {
            // an overview is never worth taking the game down for
        }
        ctx = keepCtx;
        width = keepW;
        height = keepH;
        ovDirty = false;
        ovBuiltAt = now || Date.now();
    }

    function overviewLayout() {
        var s = Math.min(width / MAP_SIZE, height / MAP_SIZE);
        var dw = MAP_SIZE * s;
        return { s: s, dw: dw,
                 ox: Math.round((width - dw) / 2),
                 oy: Math.round((height - dw) / 2) };
    }

    function drawOverviewDot(x, y, color, name, you) {
        ctx.beginPath();
        ctx.arc(x, y, you ? 7 : 6, 0, Math.PI * 2);
        ctx.fillStyle = color || "#ffffff";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = you ? "#ffffff" : "rgba(0, 0, 0, 0.8)";
        ctx.stroke();

        var label = String(name || "").toUpperCase();
        if (!label) return;
        ctx.font = "700 11px system-ui, -apple-system, 'Segoe UI', sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "alphabetic";
        var tw = ctx.measureText(label).width;
        ctx.fillStyle = "rgba(0, 0, 0, 0.72)";
        rr(x - tw / 2 - 5, y + 9, tw + 10, 15, 4);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.fillText(label, x, y + 20);
    }

    function drawOverview() {
        var L = overviewLayout();

        ctx.fillStyle = "#05070d";
        ctx.fillRect(0, 0, width, height);

        ensureOverviewMap();

        // Framed tactical-map panel, so the letterboxing left by the
        // square map reads as deliberate chrome rather than dead space.
        ctx.fillStyle = "#0a1018";
        ctx.fillRect(L.ox - 8, L.oy - 8, L.dw + 16, L.dw + 16);
        if (ovCanvas) {
            ctx.imageSmoothingEnabled = true;
            ctx.drawImage(ovCanvas, L.ox, L.oy, L.dw, L.dw);
        }
        ctx.strokeStyle = "rgba(96, 165, 250, 0.45)";
        ctx.lineWidth = 2;
        ctx.strokeRect(L.ox - 8, L.oy - 8, L.dw + 16, L.dw + 16);

        function sx(x) { return L.ox + x * L.s; }
        function sy(y) { return L.oy + y * L.s; }

        // Money bags: only 80 of them and they change as they are
        // collected, so drawing them live beats rebaking the bitmap.
        ctx.fillStyle = "#ffd54f";
        for (var i = 0; i < bags.length; i++) {
            ctx.fillRect(sx(bags[i].x) - 1.5, sy(bags[i].y) - 1.5, 3, 3);
        }

        // Every cruiser on the map, yours and theirs alike - seeing
        // them all at once is the entire point of this view.
        var blink = Math.floor(clock * 7) % 2 === 0;
        var cn = 0;
        function dotCop(c) {
            var x = sx(c.x), y = sy(c.y);
            if (x < -6 || x > width + 6 || y < -6 || y > height + 6) return;
            ctx.beginPath();
            ctx.arc(x, y, 3.5, 0, Math.PI * 2);
            ctx.fillStyle = ((cn % 2 === 0) === blink) ? "#ff4d5e" : "#4d9bff";
            ctx.fill();
            cn++;
        }
        for (var ci = 0; ci < cops.length; ci++) dotCop(cops[ci]);
        for (var id in remoteCars) {
            var rc = remoteCars[id];
            for (var k = 0; k < rc.cops.length; k++) dotCop(rc.cops[k]);
        }

        // Players, drawn in the colour the host gave them. These dots
        // are also the click targets: hit one to zoom in on it.
        ovHits = [];
        drawOverviewDot(sx(car.x), sy(car.y), mp.color || "#f4f6f8", "YOU", true);
        for (var id2 in remoteCars) {
            var r = remoteCars[id2];
            if (r.spec) continue;
            var px = sx(r.x), py = sy(r.y);
            ovHits.push({ id: id2, x: px, y: py });
            drawOverviewDot(px, py, r.color, r.name, false);
        }
    }

    // Entry point: the whole-map overview while spectating with nothing
    // selected, the normal follow camera otherwise.
    function draw() {
        // The backing store is in device pixels; draw in CSS pixels so
        // the camera and every cull test match what is actually visible
        // (without this, hi-DPI screens showed extra world that the
        // culling never visited - things vanished along the right and
        // bottom edges while still on screen).
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        var focus = mp.spectating ? mpTarget() : null;
        if (mp.spectating && !focus) drawOverview();
        else drawPlayfield();
        updateHud();
    }

    // ---------------------------------------------------------------
    // Main menu
    // ---------------------------------------------------------------
    var menuOpen = true;
    var multiplayer = false;
    var GAME_NAME = "POLICE ESCAPE";
    var CHEAT_CODE = "krimik2015";
    var devMode = false;

    try { devMode = localStorage.getItem("sgr_dev") === "1"; } catch (err) {}

    var menuEl = document.getElementById("menu");
    var menuTitleEl = document.getElementById("menuTitle");
    var menuStatusEl = document.getElementById("menuStatus");
    var usernameEl = document.getElementById("usernameInput");
    var roomEl = document.getElementById("roomInput");

    // Build the title out of individually clickable letters,
    // grouped into words so it never wraps mid-word.
    // Only the A in "RACING" is the secret cheat letter.
    (function buildTitle() {
        var words = GAME_NAME.split(" ");
        var html = "";
        for (var w = 0; w < words.length; w++) {
            html += '<span class="word">';
            for (var i = 0; i < words[w].length; i++) {
                var ch = words[w].charAt(i);
                var cheat = (words[w] === "ESCAPE" && ch === "E" && i === 0) ? ' class="cheat"' : "";
                html += "<span" + cheat + ">" + ch + "</span>";
            }
            html += "</span>";
            if (w < words.length - 1) html += "&nbsp;";
        }
        menuTitleEl.innerHTML = html;
    })();

    // Restore saved username + dev flag
    try {
        var savedName = localStorage.getItem("sgr_name");
        if (savedName) usernameEl.value = savedName;
    } catch (err) {}

    function menuStatus(msg, isErr) {
        menuStatusEl.textContent = msg || "";
        if (isErr) menuStatusEl.classList.add("err");
        else menuStatusEl.classList.remove("err");
    }

    function devEnabled() { return devMode; }

    function setDev(on) {
        devMode = !!on;
        try { localStorage.setItem("sgr_dev", on ? "1" : "0"); } catch (err) {}
    }

    // Secret: clicking any title letter asks for the cheat code
    var codeRow = document.getElementById("codeRow");
    var codeInput = document.getElementById("codeInput");

    function openCodeBox() {
        codeRow.classList.remove("hidden");
        codeInput.value = "";
        codeInput.focus();
    }

    function closeCodeBox() {
        codeRow.classList.add("hidden");
        codeInput.blur();
    }

    function submitCode() {
        var code = codeInput.value.trim();
        closeCodeBox();
        if (code.toLowerCase() === CHEAT_CODE) {
            setDev(true);
            menuStatus("DEV MODE ON" + (multiplayer ? " \u2022 troll menu unlocked" : ""));
        } else {
            menuStatus("WRONG CODE", true);
        }
    }

    menuTitleEl.addEventListener("click", function (e) {
        // Only the E in ESCAPE opens the cheat box - other letters do nothing
        if (e.target.tagName !== "SPAN" || !e.target.classList.contains("cheat")) return;
        openCodeBox();
    });

    document.getElementById("btnCodeOk").addEventListener("click", submitCode);
    document.getElementById("btnCodeCancel").addEventListener("click", closeCodeBox);
    codeInput.addEventListener("keydown", function (e) {
        if (e.code === "Enter") { e.preventDefault(); submitCode(); }
        if (e.code === "Escape") { e.preventDefault(); closeCodeBox(); }
    });

    function requireName() {
        var name = usernameEl.value.trim();
        if (!name) {
            menuStatus("ENTER A USERNAME FIRST", true);
            usernameEl.focus();
            return null;
        }
        try { localStorage.setItem("sgr_name", name); } catch (err) {}
        return name;
    }

    function hideMenu() {
        menuOpen = false;
        menuEl.classList.add("hidden");
        keys = Object.create(null);
    }

    function showMenu() {
        menuOpen = true;
        menuEl.classList.remove("hidden");
        keys = Object.create(null);
        menuStatus("");
        showScreen("screenMain");
    }

    // ---- screen switching ----
    var SCREENS = ["screenMain", "screenSingle", "screenMulti", "screenRoom"];
    function showScreen(id) {
        for (var i = 0; i < SCREENS.length; i++) {
            var el = document.getElementById(SCREENS[i]);
            if (!el) continue;
            if (SCREENS[i] === id) el.classList.remove("hidden");
            else el.classList.add("hidden");
        }
        closeCodeBox();
        menuStatus("");
    }

    document.getElementById("btnSingle").addEventListener("click", function () {
        showScreen("screenSingle");
    });
    document.getElementById("btnMulti").addEventListener("click", function () {
        showScreen("screenMulti");
        usernameEl.focus();
    });
    document.getElementById("btnBack1").addEventListener("click", function () {
        showScreen("screenMain");
    });
    document.getElementById("btnBack2").addEventListener("click", function () {
        showScreen("screenMain");
    });

    // ---- single player: START ----
    document.getElementById("btnStart").addEventListener("click", function () {
        multiplayer = false;
        hideMenu();
        restartGame();
    });

    // Role select (used when joining a room)
    var selectedRole = "player";
    var roleBtns = document.querySelectorAll(".roleBtn");
    for (var ri = 0; ri < roleBtns.length; ri++) {
        roleBtns[ri].addEventListener("click", function () {
            for (var rj = 0; rj < roleBtns.length; rj++) {
                roleBtns[rj].classList.remove("selected");
            }
            this.classList.add("selected");
            selectedRole = this.getAttribute("data-role");
        });
    }

    // Day / night (rendered by drawNight() straight onto the canvas)
    var nightOn = false;
    try { nightOn = localStorage.getItem("sgr_night") === "1"; } catch (err) {}

    function toggleNight(statusTo) {
        nightOn = !nightOn;
        try { localStorage.setItem("sgr_night", nightOn ? "1" : "0"); } catch (err) {}
        if (statusTo) menuStatus(nightOn ? "NIGHT" : "DAY");
    }

    document.getElementById("btnNight").addEventListener("click", function () {
        toggleNight(true);
    });
    // (btnNightRoom lives with the multiplayer buttons below: it is
    //  host-only and has to broadcast the new state to the room)

    // ---- room lobby (local shell for now; PeerJS wiring comes next) ----
    var roomCode = "";
    var roomPlayers = [];   // { name, role, host }

    function makeRoomCode() {
        var chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        var out = "";
        for (var i = 0; i < 6; i++) {
            out += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        return out;
    }

    function renderRoom() {
        var list = document.getElementById("playerList");
        var html = "";
        for (var i = 0; i < roomPlayers.length; i++) {
            var p = roomPlayers[i];
            // "me" is matched by peer id - two players can share a name
            var cls = "playerRow" + (p.id === mp.myId ? " me" : "");
            html += '<div class="' + cls + '">';
            html += '<span class="pColor" style="background:' +
                    safeColor(p.color) + '"></span>';
            html += '<span class="pName">' + escapeHtml(p.name) + "</span>";
            if (p.host) html += '<span class="pTag">HOST</span>';
            else if (p.role === "spectator") html += '<span class="pTag spec">SPEC</span>';
            // Only the host can kick - and never themselves
            if (mp.isHost && p.id !== mp.myId) {
                html += '<button class="kickBtn" data-id="' + p.id + '">KICK</button>';
            }
            html += "</div>";
        }
        list.innerHTML = html;

        // Host-only controls stay hidden for everyone else
        var hostOnly = mp.isHost ? "" : "none";
        document.getElementById("btnMpStart").style.display = hostOnly;
        document.getElementById("btnNightRoom").style.display = hostOnly;
    }

    document.getElementById("playerList").addEventListener("click", function (e) {
        if (!e.target.classList || !e.target.classList.contains("kickBtn")) return;
        if (!mp.isHost) return;
        var id = e.target.getAttribute("data-id");
        var p = playerById(id);
        if (!p) return;
        mpSendTo(mp.hostConns[id], { type: "kick" });
        hostDrop(id);
        menuStatus("KICKED " + p.name);
    });

    // CREATE ROOM / JOIN / LEAVE handlers live with the multiplayer
    // module below, so they can only ever be registered once.

    // Click the room code to copy it
    document.getElementById("roomCodeBig").addEventListener("click", function () {
        var code = this.textContent;
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(code).then(function () {
                menuStatus("CODE COPIED");
            }, function () {});
        }
    });

    // (input guard lives in the keydown handler above: while the menu is
    //  open or a menu input has focus, game keys are ignored entirely)

    // ===============================================================
    // MULTIPLAYER  (PeerJS, star topology)
    // ---------------------------------------------------------------
    // The host is the hub: every joiner connects to it and the host
    // relays onward, so no peer ever needs anyone else's address.
    // Each peer simulates its own car and broadcasts where it is; the
    // host owns the roster, the world seed, night and kicking.
    //
    // Everyone has to see the same city, and the city is generated from
    // SEED, so the seed travels with the room and rebuildWorld() re-rolls
    // the map the moment you join (buildings regenerate from the seed on
    // every call, so only the cached road flags need recomputing).
    // ===============================================================
    var mp = {
        peer: null,
        conn: null,                       // joiner -> host
        hostConns: Object.create(null),   // host   -> each joiner
        isHost: false,
        started: false,
        code: "",
        myId: null,
        myRole: "player",
        spectating: false,
        bustedRun: false,     // your run ended in a bust (vs. a voluntary
                              // switch to spectator) - decides whether
                              // going back to the car starts a fresh run
        borrowed: 0,          // foreign cops currently in YOUR chase
        nextHandoffAt: 0,     // rate limit for handing cruisers away
        zoomId: null,          // player the camera is locked onto, or
                               // null while the whole map is showing
        color: "",             // hex the host assigned to YOU
        frozenUntil: 0,
        sendAt: 0,
        targetIdx: 0,
        toastTimer: null
    };
    var remoteCars = Object.create(null);   // peerId -> world state
    var MP_COLORS = ["#ffd166", "#06d6a0", "#ef476f", "#4cc9f0",
                     "#f4a261", "#b388ff", "#ff8fab", "#90e000"];

    function hslToHex(h, s, l) {
        s /= 100; l /= 100;
        var a = s * Math.min(l, 1 - l);
        var f = function (n) {
            var k = (n + h / 30) % 12;
            var v = l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)));
            var hex = Math.round(255 * v).toString(16);
            return hex.length < 2 ? "0" + hex : hex;
        };
        return "#" + f(0) + f(8) + f(4);
    }

    // A genuinely random hex per player, picked vivid enough to still
    // read as a car body at full zoom. The host hands one out with the
    // roster and it stays with that player for the whole room.
    function randomHexColor(taken) {
        taken = taken || [];
        for (var i = 0; i < 60; i++) {
            var hex = hslToHex(Math.floor(Math.random() * 360),
                               70 + Math.floor(Math.random() * 25),
                               52 + Math.floor(Math.random() * 12));
            if (taken.indexOf(hex) < 0) return hex;
        }
        return MP_COLORS[Math.floor(Math.random() * MP_COLORS.length)];
    }

    function takenColors() {
        var out = [];
        for (var i = 0; i < roomPlayers.length; i++) {
            if (roomPlayers[i].color) out.push(roomPlayers[i].color);
        }
        return out;
    }
    var TROLL_ACTIONS = ["spin", "slingshot", "cops", "freeze"];
    var MP_SEND_MS = 60;                    // ~16 Hz is plenty at these speeds
    var MP_MAX_COPS = 12;                   // hard cap on cops echoed per player
    var MP_GRAB_RANGE = 2600;               // px - within about a screen: the cop
                                            // notices the OTHER player first
    var MP_MAX_BORROWED = 3;                // max foreign cops you may hold at once
    var MP_HANDOFF_MS = 500;                // min gap between handing one off

    // ---- shared world -------------------------------------------------
    function rebuildWorld(seed) {
        SEED = seed | 0;
        window.game.seed = SEED;
        fullRowFlag = buildFullLines(777);
        fullColFlag = buildFullLines(888);
        policeCells = null;                 // rebuilt on next spawnCop()
        for (var k in holes) delete holes[k];   // craters key off building origins
        refillBags();
        markOverviewDirty();                // new seed = new city
    }

    // ---- plumbing -----------------------------------------------------
    function mpSendTo(conn, msg) {
        if (!conn || !conn.open) return;
        try { conn.send(msg); } catch (e) {}
    }

    function mpBroadcast(msg, exceptId) {
        if (!mp.isHost) return;
        for (var id in mp.hostConns) {
            if (id === exceptId) continue;
            mpSendTo(mp.hostConns[id], msg);
        }
    }

    function playerById(id) {
        for (var i = 0; i < roomPlayers.length; i++) {
            if (roomPlayers[i].id === id) return roomPlayers[i];
        }
        return null;
    }

    function syncRemoteMeta() {
        for (var id in remoteCars) {
            if (!playerById(id)) { delete remoteCars[id]; continue; }
        }
        for (var id2 in remoteCars) {
            var p = playerById(id2);
            remoteCars[id2].name = p.name;
            remoteCars[id2].role = p.role;
            // The roster is the single source of truth for colour: it
            // is what the host assigned, so every screen agrees.
            if (p.color) remoteCars[id2].color = p.color;
        }
        // Your own colour, cached so drawCar() and the HUD never have
        // to walk the roster every frame.
        var me = playerById(mp.myId);
        mp.color = me && me.color ? me.color : "";
        // Watching somebody who just left the room -> back to the map
        if (mp.zoomId && !remoteCars[mp.zoomId]) unzoom(false);
    }

    function ensureRemote(id) {
        var r = remoteCars[id];
        if (r) return r;
        var p = playerById(id);
        var n = 0;
        for (var k in remoteCars) n++;
        r = remoteCars[id] = {
            id: id,
            name: p ? p.name : "...",
            role: p ? p.role : "player",
            color: (p && p.color) || MP_COLORS[n % MP_COLORS.length],
            x: SPAWN_NODE * CELL, y: SPAWN_NODE * CELL, angle: 0,
            tx: SPAWN_NODE * CELL, ty: SPAWN_NODE * CELL, ta: 0,
            speed: 0, score: 0, spec: false, seen: Date.now(), stale: false,
            borrowed: 0,               // foreign cops they are holding
            cops: []                        // that player's chase, as ghosts
        };
        return r;
    }

    function applyRemote(d) {
        if (!d.id || d.id === mp.myId) return;
        var r = ensureRemote(d.id);
        r.tx = d.x; r.ty = d.y; r.ta = d.angle;
        r.speed = d.speed || 0;
        r.score = d.score | 0;
        r.spec = !!d.spec;
        r.borrowed = d.borrowed | 0;   // how many foreign cops they hold
        // They got busted while you were watching them: fall back to
        // the map rather than staring at a parked car.
        if (r.spec && r.id === mp.zoomId) unzoom(false);
        // The other player's cops, sent as [x, y, angle] triples. We only
        // ever draw these - each peer simulates its own chase - so they
        // are pure ghosts: no AI, no collision, nothing to keep in sync
        // beyond where they are right now.
        var list = d.cops || [];
        var n = list.length > MP_MAX_COPS ? MP_MAX_COPS : list.length;
        // Reuse the existing cop objects instead of allocating fresh ones
        // every packet -16 packets/second of garbage adds up fast.
        while (r.cops.length > n) r.cops.pop();
        for (var i = 0; i < n; i++) {
            var src = list[i];
            var rc = r.cops[i];
            if (!rc) {
                rc = r.cops[i] = { x: src[0], y: src[1], angle: src[2],
                                   tx: src[0], ty: src[1], ta: src[2] };
            } else {
                rc.tx = src[0]; rc.ty = src[1]; rc.ta = src[2];
            }
        }
        r.seen = Date.now();
        r.stale = false;
    }

    // Ease each remote toward its last known pose. Deltas are taken the
    // short way round, because the map wraps at both edges.
    function tickRemotes(dt) {
        var now = Date.now();
        var k = Math.min(1, dt * 14);
        for (var id in remoteCars) {
            var r = remoteCars[id];
            var dx = r.tx - r.x;
            if (dx > MAP_SIZE / 2) dx -= MAP_SIZE; else if (dx < -MAP_SIZE / 2) dx += MAP_SIZE;
            var dy = r.ty - r.y;
            if (dy > MAP_SIZE / 2) dy -= MAP_SIZE; else if (dy < -MAP_SIZE / 2) dy += MAP_SIZE;
            r.x += dx * k;
            r.y += dy * k;
            r.x = ((r.x % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
            r.y = ((r.y % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
            var da = r.ta - r.angle;
            while (da > Math.PI) da -= Math.PI * 2;
            while (da < -Math.PI) da += Math.PI * 2;
            r.angle += da * k;
            r.stale = (now - r.seen) > 4000;

            // Their cruisers ease along too, or they'd snap between
            // packets and look nothing like a real chase.
            for (var i = 0; i < r.cops.length; i++) {
                var c = r.cops[i];
                var cdx = c.tx - c.x;
                if (cdx > MAP_SIZE / 2) cdx -= MAP_SIZE; else if (cdx < -MAP_SIZE / 2) cdx += MAP_SIZE;
                var cdy = c.ty - c.y;
                if (cdy > MAP_SIZE / 2) cdy -= MAP_SIZE; else if (cdy < -MAP_SIZE / 2) cdy += MAP_SIZE;
                c.x += cdx * k;
                c.y += cdy * k;
                c.x = ((c.x % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
                c.y = ((c.y % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
                var cda = c.ta - c.angle;
                while (cda > Math.PI) cda -= Math.PI * 2;
                while (cda < -Math.PI) cda += Math.PI * 2;
                c.angle += cda * k;
            }
        }
    }

    // ---- rendering other players --------------------------------------
    function drawRemoteCar(r, px, py) {
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(r.angle);
        ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
        rr(-20, -9, 42, 24, 7); ctx.fill();
        drawVehicleShell(r.color, "#2b3a4a");
        ctx.restore();

        // name plate: world aligned, never rotated with the car
        ctx.save();
        ctx.font = "700 12px system-ui, -apple-system, 'Segoe UI', sans-serif";
        ctx.textAlign = "center";
        var label = r.name + (r.stale ? "  (lost)" : "");
        var tw = ctx.measureText(label).width;
        ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
        rr(px - tw / 2 - 7, py - 42, tw + 14, 18, 5); ctx.fill();
        ctx.fillStyle = r.stale ? "#9aa4b8" : "#ffffff";
        ctx.fillText(label, px, py - 29);
        ctx.restore();
    }

    function drawRemotes(camX, camY) {
        for (var id in remoteCars) {
            var r = remoteCars[id];
            if (r.id === mp.myId) continue;
            if (!r.spec) {
                for (var ox = -1; ox <= 1; ox++) {
                    for (var oy = -1; oy <= 1; oy++) {
                        var px = r.x + ox * MAP_SIZE;
                        var py = r.y + oy * MAP_SIZE;
                        if (px < camX - 60 || px > camX + width + 60 ||
                            py < camY - 60 || py > camY + height + 60) continue;
                        drawRemoteCar(r, px, py);
                    }
                }
            }

            // Their cruisers, chasing their car. Same wrap copies, and
            // the same view test: a chase happening three blocks away is
            // never touched, so an idle screen costs one bounds check
            // per cop rather than a draw.
            for (var i = 0; i < r.cops.length; i++) {
                var c = r.cops[i];
                for (var cx1 = -1; cx1 <= 1; cx1++) {
                    for (var cy1 = -1; cy1 <= 1; cy1++) {
                        var cx = c.x + cx1 * MAP_SIZE;
                        var cy = c.y + cy1 * MAP_SIZE;
                        if (cx < camX - 60 || cx > camX + width + 60 ||
                            cy < camY - 60 || cy > camY + height + 60) continue;
                        drawCop(c, cx, cy);
                    }
                }
            }
        }
    }

    // ---- spectator -----------------------------------------------------
    var specHudEl = document.getElementById("specHud");
    var specTitleEl = document.getElementById("specTitle");
    var specWhoEl = document.getElementById("specWho");

    function showSpecHud(title, who) {
        specTitleEl.textContent = title;
        specWhoEl.textContent = who || "";
        specHudEl.classList.remove("hidden");
    }
    function hideSpecHud() { specHudEl.classList.add("hidden"); }

    function setSpecWho(text) {
        if (specWhoEl) specWhoEl.textContent = text || "";
    }

    var btnFullMapEl = document.getElementById("btnFullMap");

    function updateSpecButtons() {
        if (!btnFullMapEl) return;
        if (mp.spectating && mp.zoomId) btnFullMapEl.classList.remove("hidden");
        else btnFullMapEl.classList.add("hidden");
    }

    function becomeSpectator(title) {
        mp.spectating = true;
        mp.zoomId = null;              // start out looking at the map
        bust = 0;
        bustFillEl.style.width = "0%";
        document.documentElement.style.setProperty("--bust", "0");
        bustEl.style.display = "none";
        car.speed = 0;
        showSpecHud(title || "SPECTATING",
                    "WHOLE MAP \u2022 CLICK A PLAYER TO ZOOM");
        updateSpecButtons();
        // Open dev menu: the troll actions unlock the moment you land
        // here, whether you were busted or pressed the switch yourself.
        refreshTrollTarget();
    }

    function mpTargets() {
        var out = [];
        for (var id in remoteCars) {
            var r = remoteCars[id];
            if (r.id === mp.myId || r.spec) continue;
            out.push(r);
        }
        return out;
    }

    // Who the camera is locked onto, or null for the whole-map view.
    // Self-healing: if the player we were watching left the room or got
    // busted, drop back to the map instead of freezing on a dead record.
    function mpTarget() {
        if (!mp.zoomId) return null;
        var z = remoteCars[mp.zoomId];
        if (!z || z.spec) { unzoom(false); return null; }
        return z;
    }

    function unzoom(sayIt) {
        if (!mp.zoomId) return;
        mp.zoomId = null;
        updateSpecButtons();
        refreshTrollTarget();
        setSpecWho("WHOLE MAP \u2022 CLICK A PLAYER TO ZOOM");
        if (sayIt) mpToast("WHOLE MAP");
    }

    function zoomTo(id, sayIt) {
        if (!id) { unzoom(sayIt); return; }
        var r = remoteCars[id];
        if (!r || r.spec) return;
        mp.zoomId = id;
        var t = mpTargets();
        for (var i = 0; i < t.length; i++) {
            if (t[i].id === id) { mp.targetIdx = i; break; }
        }
        updateSpecButtons();
        refreshTrollTarget();
        setSpecWho("WATCHING " + String(r.name || "?").toUpperCase() +
                   " \u2022 CLICK GROUND TO UN-ZOOM");
        if (sayIt) mpToast("WATCHING " + String(r.name || "?").toUpperCase());
    }

    // World -> screen offset for the follow camera: the copy of the
    // object nearest the viewport, because the map wraps at both edges.
    function wrapDelta(d) {
        d = ((d % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
        if (d > MAP_SIZE / 2) d -= MAP_SIZE;
        return d;
    }

    // Clicking the map while spectating. On the whole-map view a
    // player's dot locks the camera onto them; while locked, another
    // car switches the lock and plain ground takes you back to the map.
    canvas.addEventListener("click", function (e) {
        if (!multiplayer || !mp.spectating || menuOpen) return;
        var rect = canvas.getBoundingClientRect();
        var mx = e.clientX - rect.left;
        var my = e.clientY - rect.top;

        if (!mp.zoomId) {
            var best = null, bestD = 20 * 20;
            for (var i = 0; i < ovHits.length; i++) {
                var dx = mx - ovHits[i].x, dy = my - ovHits[i].y;
                var d = dx * dx + dy * dy;
                if (d < bestD) { bestD = d; best = ovHits[i]; }
            }
            if (best) zoomTo(best.id, true);
            return;
        }

        var target = null, td = 34 * 34;
        for (var id in remoteCars) {
            var r = remoteCars[id];
            if (r.spec) continue;
            var px = wrapDelta(r.x - lastCamX);
            var py = wrapDelta(r.y - lastCamY);
            var dd = (mx - px) * (mx - px) + (my - py) * (my - py);
            if (dd < td) { td = dd; target = r; }
        }
        if (target) zoomTo(target.id, true);
        else unzoom(true);
    });

    // ---- toast + troll menu -------------------------------------------
    var toastEl = document.getElementById("mpToast");
    function mpToast(msg) {
        toastEl.textContent = msg;
        toastEl.classList.remove("hidden");
        if (mp.toastTimer) clearTimeout(mp.toastTimer);
        mp.toastTimer = setTimeout(function () {
            toastEl.classList.add("hidden");
            mp.toastTimer = null;
        }, 1800);
    }

    var trollMenuEl = document.getElementById("trollMenu");
    var trollListEl = document.getElementById("trollList");
    var trollTitleEl = document.getElementById("trollTitle");
    var btnSpectateEl = document.getElementById("btnSpectate");

    // Colours arrive over the wire, so only ever trust one that is
    // shaped like a hex code before letting it near a style attribute.
    function safeColor(c) {
        return (typeof c === "string" && /^#[0-9a-fA-F]{3,8}$/.test(c))
             ? c : "#66718a";
    }

    function escapeHtml(s) {
        return String(s).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;",
                     '"': "&quot;", "'": "&#39;" }[c];
        });
    }

    // Unlocked by the cheat code (krimik2015) while a room is open
    function trollAvailable() { return multiplayer && !!mp.code && devEnabled(); }

    // Zoomed in on somebody -> that is exactly who you are about to
    // troll. With the whole map showing, list everybody else instead.
    function trollTargets() {
        var zoomed = mp.zoomId ? playerById(mp.zoomId) : null;
        if (zoomed && zoomed.id !== mp.myId) {
            return { list: [zoomed], one: zoomed };
        }
        var out = [];
        for (var i = 0; i < roomPlayers.length; i++) {
            if (roomPlayers[i].id !== mp.myId) out.push(roomPlayers[i]);
        }
        return { list: out, one: null };
    }

    function renderTrollList() {
        var T = trollTargets();
        var rows = T.list;
        // Dev actions only fire from the spectator view: while you are
        // driving the buttons render but stay dead, with the switch
        // button underneath.
        var armed = !!mp.spectating;
        if (trollTitleEl) {
            trollTitleEl.textContent = T.one
                ? "TROLL \u2192 " + String(T.one.name || "?").toUpperCase()
                : "TROLL MENU";
        }
        var html = "";
        for (var i = 0; i < rows.length; i++) {
            var p = rows[i];
            html += '<div class="trollRow"><span class="trollName">' +
                    '<i class="trollDot" style="background:' +
                    safeColor(p.color) + '"></i>' +
                    escapeHtml(p.name) +
                    (T.one ? "  (ZOOMED)" : "") + "</span>";
            for (var a = 0; a < TROLL_ACTIONS.length; a++) {
                html += '<button class="trollBtn" data-to="' + p.id +
                        '" data-act="' + TROLL_ACTIONS[a] + '"' +
                        (armed ? "" : " disabled") + ">" +
                        TROLL_ACTIONS[a].toUpperCase() + "</button>";
            }
            html += "</div>";
        }
        if (!rows.length) {
            html = '<div class="trollRow"><span class="trollName">' +
                   "NOBODY ELSE IN THE ROOM</span></div>";
        }
        if (!armed) {
            html += '<div class="trollRow"><span class="trollName trollLock">' +
                    "SPECTATE TO UNLOCK TROLL ACTIONS</span></div>";
        }
        trollListEl.innerHTML = html;
        if (btnSpectateEl) {
            if (armed) btnSpectateEl.classList.add("hidden");
            else btnSpectateEl.classList.remove("hidden");
        }
    }

    // The zoom target can change while the menu is open - TAB, a click
    // on the map, or the player getting busted - so keep it in step.
    function refreshTrollTarget() {
        if (trollMenuEl && !trollMenuEl.classList.contains("hidden")) {
            renderTrollList();
        }
    }

    function toggleTrollMenu(force) {
        var show = force === undefined
                 ? trollMenuEl.classList.contains("hidden")
                 : !!force;
        if (show) {
            if (!trollAvailable()) return;
            renderTrollList();
            trollMenuEl.classList.remove("hidden");
        } else {
            trollMenuEl.classList.add("hidden");
        }
    }

    function sendTroll(to, action) {
        // Dead until you are in the spectator view (the buttons are
        // disabled too - this is the backstop).
        if (!mp.spectating) return;
        var who = playerById(to);
        if (mp.isHost) mpSendTo(mp.hostConns[to], { type: "troll", action: action, from: mp.myId });
        else mpSendTo(mp.conn, { type: "troll", to: to, action: action, from: mp.myId });
        mpToast("TROLLED " + (who ? who.name.toUpperCase() : "?"));
    }

    function applyTroll(d) {
        var a = d.action;
        if (a === "spin") {
            car.angle += Math.PI * 6;
            car.speed = Math.max(car.speed, 380);
            mpToast("SOMEONE SPUN YOU!");
        } else if (a === "slingshot") {
            car.speed = MAX_SPEED;
            mpToast("SLINGSHOT!");
        } else if (a === "cops") {
            for (var i = 0; i < 3; i++) spawnCop();
            mpToast("COPS CALLED ON YOU!");
        } else if (a === "freeze") {
            mp.frozenUntil = Date.now() + 3000;
            mpToast("FROZEN FOR 3 SECONDS!");
        }
    }

    // ---- cop handoff ---------------------------------------------------
    // Every peer owns its own chase. When one of YOUR cruisers ends up
    // closer to another player than to you (and within about a screen
    // of them), it notices THEM first: the giver splices the cop out of
    // its chase and ships a copGiven message; the receiver drops the
    // same cruiser into its own chase as a borrowed cop. Decisions are
    // made GIVER-SIDE only - one decision-maker per cop, so two players
    // can never both claim the same one. The receiver's borrowed count
    // rides along in the state packet, so the giver knows when they are
    // already full (plus a receiver-side backstop for the rare race).

    function mpHandoffCops() {
        if (mp.spectating) return;              // spectators own no chase
        if (Date.now() < mp.nextHandoffAt) return;
        if (!cops.length) return;
        for (var i = 0; i < cops.length; i++) {
            var c = cops[i];
            var mdx = wrapPos(car.x - c.x), mdy = wrapPos(car.y - c.y);
            var myD = Math.sqrt(mdx * mdx + mdy * mdy);
            if (myD > MP_GRAB_RANGE) continue;   // miles from everyone: leave it
            var bestId = null, bestD = myD;
            for (var id in remoteCars) {
                var r = remoteCars[id];
                if (r.spec || r.stale) continue; // nobody driving over there
                if ((r.borrowed | 0) >= MP_MAX_BORROWED) continue;
                var dx = wrapPos(r.x - c.x), dy = wrapPos(r.y - c.y);
                var d = Math.sqrt(dx * dx + dy * dy);
                if (d < bestD && d <= MP_GRAB_RANGE) { bestD = d; bestId = id; }
            }
            if (bestId) { mpHandoffCop(i, bestId); return; }  // one per tick
        }
    }

    function mpHandoffCop(i, toId) {
        var c = cops[i];
        var msg = { type: "copGiven", to: toId, from: mp.myId,
                    x: Math.round(c.x), y: Math.round(c.y),
                    angle: Math.round(c.angle * 100) / 100 };
        // Only splice once we KNOW the message has a way out.
        if (mp.isHost) {
            var t = mp.hostConns[toId];
            if (!t || !t.open) return;
            mpSendTo(t, msg);
        } else {
            if (!mp.conn || !mp.conn.open) return;   // the host relays it on
            mpSendTo(mp.conn, msg);
        }
        cops.splice(i, 1);                  // it left with them
        if (c.borrowed) mp.borrowed = Math.max(0, mp.borrowed - 1);
        mp.nextHandoffAt = Date.now() + MP_HANDOFF_MS;
        mpToast("CRUISER HANDED OFF");
    }

    function applyCopGiven(d) {
        if (!multiplayer || !mp.code) return;
        if (d.to !== mp.myId || d.from === mp.myId) return;
        if (mp.spectating) return;                   // no chase to feed
        if (mp.borrowed >= MP_MAX_BORROWED) {        // backstop: the giver may
            mpToast("ALREADY HOLDING " + MP_MAX_BORROWED + " BORROWED");
            return;                                  // have read a stale count
        }
        var i = spawnCopAt(d.x, d.y, d.angle);
        if (i < 0) return;                           // dead-end spot: skip
        cops[i].borrowed = true;
        mp.borrowed++;
        var p = playerById(d.from);
        mpToast("TOOK " + (p ? p.name.toUpperCase() + "'S" : "A") + " CRUISER!");
    }

    // ---- host side -----------------------------------------------------
    function hostDrop(id) {
        var c = mp.hostConns[id];
        if (c) { try { c.close(); } catch (e) {} delete mp.hostConns[id]; }
        delete remoteCars[id];
        roomPlayers = roomPlayers.filter(function (p) { return p.id !== id; });
        mpBroadcast({ type: "players", players: roomPlayers });
        renderRoom();
    }

    function hostOnData(conn, d) {
        if (!d || typeof d !== "object") return;

        if (d.type === "hello") {
            var entry = {
                id: conn.peer,
                name: String(d.name || "PLAYER").slice(0, 14),
                role: d.role === "spectator" ? "spectator" : "player",
                host: false
            };
            roomPlayers = roomPlayers.filter(function (p) { return p.id !== conn.peer; });
            // Hand out the colour AFTER dropping any stale copy of this
            // player, so a rejoin never inherits a colour twice.
            entry.color = randomHexColor(takenColors());
            roomPlayers.push(entry);
            mpSendTo(conn, {
                type: "init",
                seed: SEED,
                night: nightOn,
                started: mp.started,
                players: roomPlayers
            });
            mpBroadcast({ type: "players", players: roomPlayers });
            syncRemoteMeta();
            renderRoom();
            menuStatus(entry.name + " JOINED THE ROOM");
            return;
        }
        // State: apply it HERE as well as relaying it. The hub used to
        // forward the sender's pose to everyone else and drop its own
        // copy, which is why the host could see nobody while everybody
        // could see the host.
        if (d.type === "state") {
            applyRemote(d);
            mpBroadcast(d, conn.peer);
            return;
        }

        if (d.type === "troll") {
            if (d.to === mp.myId) { applyTroll(d); return; }
            var t = mp.hostConns[d.to];
            if (t) mpSendTo(t, { type: "troll", action: d.action, from: conn.peer });
            return;
        }
        if (d.type === "copGiven") {
            if (d.to === mp.myId) { applyCopGiven(d); return; }
            var g = mp.hostConns[d.to];
            // re-stamp `from` (like troll) so a client can't claim
            // someone else's cruiser as its own
            if (g) mpSendTo(g, { type: "copGiven", to: d.to, from: conn.peer,
                                 x: d.x, y: d.y, angle: d.angle });
            return;
        }
        if (d.type === "bye") { hostDrop(conn.peer); return; }
    }

    function hostAccept(conn) {
        conn.on("open", function () { mp.hostConns[conn.peer] = conn; });
        conn.on("data", function (d) { hostOnData(conn, d); });
        conn.on("close", function () { hostDrop(conn.peer); });
        conn.on("error", function () { hostDrop(conn.peer); });
    }

    // ---- joiner side ---------------------------------------------------
    function clientOnData(d) {
        if (!d || typeof d !== "object") return;
        switch (d.type) {
            case "init":
                mp.started = !!d.started;
                if (typeof d.seed === "number") rebuildWorld(d.seed);
                nightOn = !!d.night;
                roomPlayers = d.players || [];
                syncRemoteMeta();
                document.getElementById("roomCodeBig").textContent = mp.code;
                showScreen("screenRoom");
                renderRoom();
                menuStatus("JOINED - WAITING FOR THE HOST");
                if (mp.started) launchMp();
                break;
            case "players":
                roomPlayers = d.players || [];
                syncRemoteMeta();
                renderRoom();
                break;
            case "state": applyRemote(d); break;
            case "night":
                nightOn = !!d.on;
                try { localStorage.setItem("sgr_night", nightOn ? "1" : "0"); } catch (e) {}
                renderRoom();
                break;
            case "start":
                mp.started = true;
                if (typeof d.seed === "number") rebuildWorld(d.seed);
                nightOn = !!d.night;
                launchMp();
                break;
            case "troll": applyTroll(d); break;
            case "copGiven": applyCopGiven(d); break;
            case "kick":
                mpToast("YOU WERE KICKED");
                hardLeave();
                showScreen("screenMulti");
                menuStatus("KICKED FROM THE ROOM", true);
                break;
        }
    }

    // ---- lifecycle -----------------------------------------------------
    function hardLeave() {
        if (mp.joinWatchdog) { clearTimeout(mp.joinWatchdog); mp.joinWatchdog = null; }
        if (mp.conn) {
            mpSendTo(mp.conn, { type: "bye" });
            try { mp.conn.close(); } catch (e) {}
        }
        if (mp.peer) { try { mp.peer.destroy(); } catch (e) {} }
        mp.peer = null;
        mp.conn = null;
        mp.hostConns = Object.create(null);
        remoteCars = Object.create(null);
        mp.isHost = false;
        mp.started = false;
        mp.code = "";
        mp.myId = null;
        mp.spectating = false;
        mp.frozenUntil = 0;
        mp.borrowed = 0;
        mp.targetIdx = 0;
        mp.zoomId = null;
        mp.color = "";
        roomPlayers = [];
        roomCode = "";
        multiplayer = false;
        trollMenuEl.classList.add("hidden");
        hideSpecHud();
        updateSpecButtons();
    }

    function launchMp() {
        multiplayer = true;
        hideMenu();
        restartGame();
        if (mp.myRole === "spectator") becomeSpectator("SPECTATING");
        else { mp.spectating = false; mp.zoomId = null; hideSpecHud();
               updateSpecButtons(); }
        trollMenuEl.classList.add("hidden");
    }

    function hostRoom(name) {
        if (typeof window.Peer !== "function") {
            menuStatus("MULTIPLAYER LIBRARY FAILED TO LOAD", true);
            return;
        }
        menuStatus("CHECKING CONNECTION...");
        probeWebRtc().then(function (ok) {
            // Only a fully dead WebRTC stack is worth blocking on. A probe
            // that gathered candidates but couldn't loop back may still
            // connect for real (real peers are on other machines) - let it
            // try; the 12s watchdog reports the ICE state if it doesn't.
            if (!ok && webRtcProbeInfo === "no candidates") {
                menuStatus(webRtcFailMsg(), true); return;
            }
            hostRoomNow(name);
        });
    }

    function hostRoomNow(name) {
        multiplayer = true;
        mp.isHost = true;
        mp.started = false;
        mp.myRole = selectedRole;
        tryHost(makeRoomCode(), name, 0);
    }

    function tryHost(code, name, attempt) {
        mp.code = code;
        roomCode = code;
        mp.myId = "sgr" + code;
        menuStatus("OPENING ROOM...");
        var peer;
        try { peer = new window.Peer(mp.myId, { debug: 0, config: MP_ICE }); }
        catch (e) { menuStatus("COULD NOT START MULTIPLAYER", true); return; }
        mp.peer = peer;

        peer.on("open", function (id) {
            mp.myId = id;
            roomPlayers = [{ id: id, name: name, role: mp.myRole, host: true,
                             color: randomHexColor([]) }];
            syncRemoteMeta();
            document.getElementById("roomCodeBig").textContent = mp.code;
            showScreen("screenRoom");
            renderRoom();
            menuStatus("ROOM CREATED - SHARE THE CODE");
        });
        peer.on("connection", hostAccept);
        peer.on("error", function (err) {
            var t = err && err.type;
            // Somebody already owns that id - just roll a fresh code
            if (t === "unavailable-id" && attempt < 6) {
                try { peer.destroy(); } catch (e) {}
                tryHost(makeRoomCode(), name, attempt + 1);
                return;
            }
            menuStatus("ROOM ERROR: " + String(t || "UNKNOWN").toUpperCase(), true);
        });
    }

    // A bare "CONNECTION ERROR" tells us nothing: a dead data channel,
    // an ICE failure and a vanished host all look identical. Append the
    // real WebRTC state so the message is actually actionable.
    function connDiag(conn, err) {
        var pc = conn && conn.peerConnection;
        var dc = conn && conn.dataChannel;
        var bits = [];
        if (err) bits.push(String(err.type || err.message || err));
        if (pc) bits.push("ice=" + pc.iceConnectionState + "/" + pc.iceGatheringState);
        if (dc) bits.push("dc=" + dc.readyState);
        var msg = bits.join(" ");
        try { console.warn("[mp] connection failed: " + msg); } catch (e) {}
        return msg ? " - " + msg : "";
    }

    // Preflight: can this browser actually open a data channel?
    // A bare "candidates?" check is not enough - PeerJS runs with STUN
    // AND TURN, so we mirror its exact ICE config and do a real
    // offer/answer loopback. This also catches the Firefox-specific
    // failure where the only host candidates are mDNS ".local" names
    // that never resolve (DoH / mdns_proxy), which a candidate count
    // would happily pass.
    // Shared by the probe AND the real PeerJS peers (PeerJS passes
    // options.config straight to RTCPeerConnection). Google STUN + our
    // own addition of Cloudflare STUN (two independent reflexive
    // sources means one blocked UDP path doesn't kill discovery).
    // The PeerJS TURN entries are kept but currently dead - DNS fails
    // on all three of their TURN hosts, so there is no relay fallback.
    var MP_ICE = {
        iceServers: [
            { urls: "stun:stun.l.google.com:19302" },
            { urls: "stun:stun.cloudflare.com:3478" },
            { urls: ["turn:eu-0.turn.peerjs.com:3478", "turn:us-0.turn.peerjs.com:3478"],
              username: "peerjs", credential: "peerjsp" }
        ],
        sdpSemantics: "unified-plan"
    };
    var webRtcProbe = null;
    var webRtcProbeAt = 0;
    var webRtcProbeResult = false;
    var webRtcProbeInfo = "";

    function webRtcFailMsg() {
        if (webRtcProbeInfo === "no candidates") return "WEBRTC IS BLOCKED - OPEN rtc-diag.html";
        if (webRtcProbeInfo === "mdns") return "WEBRTC STUCK ON .local/mDNS - SEE rtc-diag.html";
        return "WEBRTC CAN'T CONNECT - OPEN rtc-diag.html";
    }

    function probeWebRtc() {
        // The protocol harness swaps in a BroadcastChannel stand-in for
        // PeerJS (WebRTC is blocked in this sandbox) - it needs no ICE.
        if (window.__fakePeer) return Promise.resolve(true);
        if (webRtcProbe) {
            if (webRtcProbeResult) return Promise.resolve(true);
            if (Date.now() - webRtcProbeAt < 10000) return Promise.resolve(false);
        }
        webRtcProbeAt = Date.now();
        webRtcProbe = new Promise(function (resolve) {
            var done = false, a = null, b = null;
            var cand = 0, mdns = 0;
            var finish = function (ok) {
                if (done) return;
                done = true;
                webRtcProbeResult = ok;
                webRtcProbeInfo = ok ? "connected"
                    : (cand === 0 ? "no candidates"
                       : (mdns > 0 ? "mdns" : "no route"));
                try { if (a) a.close(); } catch (e) {}
                try { if (b) b.close(); } catch (e) {}
                try { console.warn("[mp] webRTC probe: " + webRtcProbeInfo +
                                   " (cand=" + cand + " mdns=" + mdns + ")"); } catch (e) {}
                resolve(ok);
            };
            try {
                a = new RTCPeerConnection(MP_ICE);
                b = new RTCPeerConnection(MP_ICE);
                // Chrome/Firefox trickle candidates AFTER setLocalDescription,
                // so a one-shot offer/answer leaves each side with ZERO remote
                // candidates: ICE never leaves "new" and the channel can never
                // open - a false failure. Forward trickled candidates both
                // ways, queueing any that arrive before the remote
                // description is set.
                var toB = [], toA = [];
                var give = function (pc, queue, c) {
                    if (pc.remoteDescription && pc.remoteDescription.type) {
                        pc.addIceCandidate(c).catch(function () {});
                    } else queue.push(c);
                };
                var flush = function (pc, queue) {
                    while (queue.length) pc.addIceCandidate(queue.shift()).catch(function () {});
                };
                a.onicecandidate = function (e) {
                    if (!e.candidate) return;
                    cand++;
                    if (String(e.candidate.candidate || "").indexOf(".local") >= 0) mdns++;
                    give(b, toB, e.candidate);
                };
                b.onicecandidate = function (e) {
                    if (!e.candidate) return;
                    give(a, toA, e.candidate);
                };
                // No candidates at all -> stop waiting immediately.
                a.onicegatheringstatechange = function () {
                    if (a.iceGatheringState === "complete" && cand === 0) finish(false);
                };
                var dc = a.createDataChannel("probe");
                dc.onopen = function () { finish(true); };
                b.ondatachannel = function (ev) {
                    ev.channel.onopen = function () { finish(true); };
                };
                a.createOffer().then(function (o) { return a.setLocalDescription(o); })
                    .then(function () { return b.setRemoteDescription(a.localDescription); })
                    .then(function () { flush(b, toB); return b.createAnswer(); })
                    .then(function (o) { return b.setLocalDescription(o); })
                    .then(function () { return a.setRemoteDescription(b.localDescription); })
                    .then(function () { flush(a, toA); })
                    .catch(function () { finish(false); });
                setTimeout(function () { finish(false); }, 8000);
            } catch (e) { finish(false); }
        });
        return webRtcProbe;
    }

    function joinRoom(name, code, role) {
        if (typeof window.Peer !== "function") {
            menuStatus("MULTIPLAYER LIBRARY FAILED TO LOAD", true);
            return;
        }
        menuStatus("CHECKING CONNECTION...");
        probeWebRtc().then(function (ok) {
            if (!ok && webRtcProbeInfo === "no candidates") {
                menuStatus(webRtcFailMsg(), true); return;
            }
            joinRoomNow(name, code, role);
        });
    }

    function joinRoomNow(name, code, role) {
        multiplayer = true;
        mp.isHost = false;
        mp.started = false;
        mp.code = code;
        roomCode = code;
        mp.myRole = role;
        menuStatus("CONNECTING...");
        var peer;
        try { peer = new window.Peer({ debug: 0, config: MP_ICE }); }
        catch (e) { menuStatus("COULD NOT START MULTIPLAYER", true); return; }
        mp.peer = peer;

        // PeerJS can sit in "have-local-offer" forever when the answer
        // never arrives (blocked ICE, broker hiccup). Don't hang on
        // CONNECTING... - say so, with the state we're stuck in.
        var joinWatchdog = setTimeout(function () {
            if (mp.conn && mp.conn.open) return;
            var pc = mp.conn && mp.conn.peerConnection;
            menuStatus("COULDN'T REACH THE ROOM" + (pc ? " - ice=" + pc.iceConnectionState + "/" + pc.iceGatheringState : ""), true);
        }, 12000);
        mp.joinWatchdog = joinWatchdog;

        peer.on("open", function (id) {
            mp.myId = id;
            var conn = peer.connect("sgr" + code, { reliable: true });
            if (!conn) { menuStatus("NO ROOM WITH THAT CODE", true); return; }
            mp.conn = conn;
            conn.on("open", function () {
                clearTimeout(joinWatchdog);
                mpSendTo(conn, { type: "hello", name: name, role: role });
            });
            conn.on("data", clientOnData);
            conn.on("close", function () {
                if (mp.conn !== conn) return;
                hardLeave();
                showScreen("screenMulti");
                menuStatus("THE HOST CLOSED THE ROOM", true);
            });
            conn.on("error", function (err) {
                clearTimeout(joinWatchdog);
                menuStatus("CONNECTION ERROR" + connDiag(conn, err), true);
            });
        });
        peer.on("error", function (err) {
            var t = err && err.type;
            if (mp.joinWatchdog) { clearTimeout(mp.joinWatchdog); mp.joinWatchdog = null; }
            if (t === "peer-unavailable") menuStatus("NO ROOM WITH THAT CODE", true);
            else menuStatus("ERROR: " + String(t || "UNKNOWN").toUpperCase(), true);
        });
    }

    // ---- buttons -------------------------------------------------------
    document.getElementById("btnHost").addEventListener("click", function () {
        var name = requireName();
        if (!name) return;
        hostRoom(name);
    });

    document.getElementById("btnJoin").addEventListener("click", function () {
        var name = requireName();
        if (!name) return;
        var code = roomEl.value.trim().toUpperCase();
        if (!code) { menuStatus("ENTER A ROOM CODE", true); return; }
        if (code.length < 4) { menuStatus("THAT CODE IS TOO SHORT", true); return; }
        joinRoom(name, code, selectedRole);
    });

    document.getElementById("btnLeaveRoom").addEventListener("click", function () {
        hardLeave();
        showScreen("screenMulti");
    });

    // Host-only: everyone launches together on the same seed
    document.getElementById("btnMpStart").addEventListener("click", function () {
        if (!mp.isHost) return;
        mp.started = true;
        mpBroadcast({ type: "start", seed: SEED, night: nightOn });
        launchMp();
    });

    document.getElementById("btnNightRoom").addEventListener("click", function () {
        if (!mp.isHost) return;
        toggleNight(true);
        mpBroadcast({ type: "night", on: nightOn });
        renderRoom();
    });

    // Back to the car. If you were BUSTED your run is over - fresh start
    // from the spawn crossing. If you switched to spectator yourself,
    // keep your score/cops/bags and just drop back onto the crossing
    // (resuming inside the cruisers would be an instant re-bust).
    document.getElementById("btnRespawn").addEventListener("click", function () {
        if (!multiplayer) return;
        var freshRun = !!mp.bustedRun;
        mp.bustedRun = false;
        mp.spectating = false;
        mp.frozenUntil = 0;
        mp.zoomId = null;
        hideSpecHud();
        updateSpecButtons();
        if (freshRun) {
            restartGame();
        } else {
            car.x = SPAWN_NODE * CELL;
            car.y = SPAWN_NODE * CELL;
            car.angle = 0;
            car.speed = 0;
        }
        refreshTrollTarget();   // open menu: the action buttons go dead again
        this.blur();
    });

    // Un-zoom: back to the whole-map overview
    document.getElementById("btnFullMap").addEventListener("click", function () {
        unzoom(true);
        this.blur();
    });

    trollListEl.addEventListener("click", function (e) {
        var t = e.target;
        if (!t.classList || !t.classList.contains("trollBtn")) return;
        sendTroll(t.getAttribute("data-to"), t.getAttribute("data-act"));
    });

    // The switch inside the dev menu: go to the spectator view, which is
    // what unlocks the troll actions. The menu stays open so you watch
    // the buttons light up; BACK TO CAR in the spectator HUD returns you.
    btnSpectateEl.addEventListener("click", function () {
        if (!multiplayer || !mp.code || mp.spectating) return;
        mp.bustedRun = false;         // voluntary - going back keeps your run
        becomeSpectator("SPECTATING");
        refreshTrollTarget();
        this.blur();
    });

    // TAB locks the camera onto the next player (and zooms right in
    // on them), T opens the troll menu
    window.addEventListener("keydown", function (e) {
        if (!multiplayer) return;
        if (e.code === "Tab" && mp.spectating) {
            e.preventDefault();
            var t = mpTargets();
            if (!t.length) return;
            var idx = 0;
            if (mp.zoomId) {
                for (var i = 0; i < t.length; i++) {
                    if (t[i].id === mp.zoomId) { idx = (i + 1) % t.length; break; }
                }
            }
            zoomTo(t[idx].id, true);
        } else if (e.code === "KeyT" && !menuOpen && trollAvailable()) {
            e.preventDefault();
            toggleTrollMenu();
        }
    });

    window.game.mp = mp;
    window.game.remoteCars = remoteCars;
    window.game.rebuildWorld = rebuildWorld;
    window.game.zoomTo = zoomTo;
    window.game.unzoom = unzoom;
    window.game.spectate = becomeSpectator;
    window.game.mpHandoffCops = mpHandoffCops;    // test hooks
    window.game.applyCopGiven = applyCopGiven;
    window.game.overviewHits = function () { return ovHits; };

    function loop(time) {
        // dt in seconds, clamped so a lag spike can't teleport the car
        var dt = lastTime === 0 ? 0 : (time - lastTime) / 1000;
        lastTime = time;
        if (dt > 0.05) dt = 0.05;

        // Main menu open -> the world stays frozen behind it
        if (!menuOpen) update(dt);
        draw();

        // Multiplayer: ease the other cars toward their last known pose,
        // and ship ours out on a fixed cadence (not every frame)
        if (multiplayer && mp.code) {
            tickRemotes(dt);
            mpHandoffCops();   // hand a cruiser to whoever is closer to it
            var now = Date.now();
            if (now - mp.sendAt >= MP_SEND_MS) {
                mp.sendAt = now;
                var pkt = {
                    type: "state", id: mp.myId,
                    x: Math.round(car.x * 10) / 10,
                    y: Math.round(car.y * 10) / 10,
                    angle: Math.round(car.angle * 1000) / 1000,
                    speed: Math.round(car.speed),
                    score: score | 0,
                    spec: mp.spectating,
                    borrowed: mp.borrowed | 0
                };

                // The cruisers on your tail, as [x, y, angle] triples.
                // Whole pixels and 2-decimal radians: at this range the
                // rounding is invisible and it keeps the packet small.
                if (cops.length) {
                    var myCops = [];
                    for (var ci = 0; ci < cops.length && ci < MP_MAX_COPS; ci++) {
                        var c = cops[ci];
                        myCops.push([Math.round(c.x), Math.round(c.y),
                                     Math.round(c.angle * 100) / 100]);
                    }
                    pkt.cops = myCops;
                }

                if (mp.isHost) mpBroadcast(pkt);
                else mpSendTo(mp.conn, pkt);
            }
        }

        // FPS counter
        fpsFrames++;
        fpsTime += dt;
        if (fpsTime >= 0.5) {
            currentFps = Math.round(fpsFrames / fpsTime);
            window.game.fps = currentFps;
            fpsFrames = 0;
            fpsTime = 0;
        }

        requestAnimationFrame(loop);
    }

    requestAnimationFrame(loop);

    // Dev/testing hook: step the game by hand. Needed when the browser
    // throttles requestAnimationFrame (occluded/background window) - the
    // game itself is unchanged, tests just drive update()+draw() directly.
    window.game.tick = function (dt) {
        update(dt === undefined ? 1 / 60 : dt);
        draw();
    };
})();
