(function () {
    "use strict";

    // ---------------------------------------------------------------
    // Canvas setup
    // ---------------------------------------------------------------
    var canvas = document.getElementById("game");
    var ctx = canvas.getContext("2d");
    // new HUD elements (the old fps/speed/seed/coords block is gone)
    var scoreEl = document.getElementById("scoreVal");
    var copsEl = document.getElementById("copsOut");
    var timeEl = document.getElementById("timeAlive");
    var speedValEl = document.getElementById("speedVal");
    var speedFillEl = document.getElementById("speedFill");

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
        // C spawns a cruiser (the old spawn button is hidden now)
        if (e.code === "KeyC" && !e.repeat && typeof spawnCop === "function") {
            spawnCop();
        }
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
    window.game.spawnCop = spawnCop;

    // (the spawn button was removed - spawnCop is bound to the C key)

    // Wasted screen buttons
    document.getElementById("playAgain").addEventListener("click", function () {
        restartGame();
        this.blur();
    });
    document.getElementById("mainMenu").addEventListener("click", function () {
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

        drawVehicleShell("#f4f6f8", "#2b3a4a");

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

        if (isDown("KeyW", "ArrowUp")) throttle += 1;
        if (isDown("KeyS", "ArrowDown")) throttle -= 1;
        if (isDown("KeyA", "ArrowLeft")) steer -= 1;
        if (isDown("KeyD", "ArrowRight")) steer += 1;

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
        if (bust >= 1) { showWasted(); return; }
        bustEl.style.display = bust > 0 ? "block" : "none";
        bustFillEl.style.width = (bust * 100).toFixed(1) + "%";
    }

    function draw() {
        // Camera follows the car
        var camX = car.x - width / 2;
        var camY = car.y - height / 2;

        // Backdrop (normally never seen - the map wraps to cover everything)
        ctx.fillStyle = GRASS_COLOR;
        ctx.fillRect(0, 0, width, height);

        ctx.save();
        ctx.translate(-camX, -camY);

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
        drawCar();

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

        ctx.restore();

        // HUD: score, cops out, survival time, speed gauge
        scoreEl.textContent = score;
        copsEl.textContent = "COPS: " + cops.length;
        timeEl.textContent = fmtTime(survived);
        var kmh = Math.round(Math.abs(car.speed) * 0.55);
        speedValEl.textContent = kmh + " km/h";
        speedFillEl.style.width =
            (Math.min(1, Math.abs(car.speed) / MAX_SPEED) * 100).toFixed(0) + "%";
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
    var nightTintEl = document.getElementById("nightTint");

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

    // Day / night
    var nightOn = false;
    try { nightOn = localStorage.getItem("sgr_night") === "1"; } catch (err) {}
    function applyNight() {
        if (nightOn) nightTintEl.classList.add("on");
        else nightTintEl.classList.remove("on");
    }
    applyNight();

    function toggleNight(statusTo) {
        nightOn = !nightOn;
        try { localStorage.setItem("sgr_night", nightOn ? "1" : "0"); } catch (err) {}
        applyNight();
        if (statusTo) menuStatus(nightOn ? "NIGHT" : "DAY");
    }

    document.getElementById("btnNight").addEventListener("click", function () {
        toggleNight(true);
    });
    document.getElementById("btnNightRoom").addEventListener("click", function () {
        toggleNight(true);
        renderRoom();
    });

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
            var cls = "playerRow" + (p.name === usernameEl.value.trim() ? " me" : "");
            html += '<div class="' + cls + '">';
            html += '<span class="pName">' + p.name + "</span>";
            if (p.host) html += '<span class="pTag">HOST</span>';
            else if (p.role === "spectator") html += '<span class="pTag spec">SPEC</span>';
            // Only the host can kick - and never themselves
            if (roomPlayers[0] && roomPlayers[0].host &&
                p.name !== roomPlayers[0].name) {
                html += '<button class="kickBtn" data-name="' + p.name + '">KICK</button>';
            }
            html += "</div>";
        }
        list.innerHTML = html;

        // Host sees the day/night control
        var hostRow = document.getElementById("hostRow");
        var isHost = roomPlayers.length > 0 && roomPlayers[0].host;
        document.getElementById("btnNightRoom").style.display =
            isHost ? "" : "none";
    }

    document.getElementById("playerList").addEventListener("click", function (e) {
        if (!e.target.classList || !e.target.classList.contains("kickBtn")) return;
        var name = e.target.getAttribute("data-name");
        for (var i = 0; i < roomPlayers.length; i++) {
            if (roomPlayers[i].name === name) {
                roomPlayers.splice(i, 1);
                break;
            }
        }
        renderRoom();
        menuStatus("KICKED " + name);
    });

    // CREATE ROOM -> you are the host, lobby shows you + the code
    document.getElementById("btnHost").addEventListener("click", function () {
        var name = requireName();
        if (!name) return;
        roomCode = makeRoomCode();
        roomPlayers = [{ name: name, role: selectedRole, host: true }];
        document.getElementById("roomCodeBig").textContent = roomCode;
        showScreen("screenRoom");
        renderRoom();
        menuStatus("ROOM CREATED - SHARE THE CODE");
    });

    // JOIN -> needs a code (networking lands in the next step)
    document.getElementById("btnJoin").addEventListener("click", function () {
        var name = requireName();
        if (!name) return;
        var code = roomEl.value.trim().toUpperCase();
        if (!code) { menuStatus("ENTER A ROOM CODE", true); return; }
        menuStatus("MULTIPLAYER COMING SOON");
    });

    // LEAVE -> back to the multiplayer screen
    document.getElementById("btnLeaveRoom").addEventListener("click", function () {
        roomPlayers = [];
        roomCode = "";
        showScreen("screenMulti");
    });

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

    function loop(time) {
        // dt in seconds, clamped so a lag spike can't teleport the car
        var dt = lastTime === 0 ? 0 : (time - lastTime) / 1000;
        lastTime = time;
        if (dt > 0.05) dt = 0.05;

        // Main menu open -> the world stays frozen behind it
        if (!menuOpen) update(dt);
        draw();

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
