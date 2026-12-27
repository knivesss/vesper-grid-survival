# Vesper // Grid Survival

A browser-based tower defense game. The single-player game runs as a static site; multiplayer uses the included Node.js WebSocket server.

Each new game or restart generates fresh terrain and resource locations around a safe starting area. Multiplayer pilots share the same map, even after reconnecting.

## Play on GitHub Pages

Open the deployed site and choose **Start Game**. GitHub Pages serves the game files, so no build step or server installation is needed for single-player.

To enable Pages, open the repository's **Settings → Pages**, choose **Deploy from a branch**, select `main` and `/ (root)`, and save.

## Run locally

Open `index.html` in a browser and choose **Start Game**, or serve the files from any static web server.

Press **H** or click **?** to open the Field Manual and hotkey list. The startup tutorial guides you through core placement, building a tower and starting the first wave. Toggle it with **T** or in **Settings**. Your preference is saved in this browser.

Use the fast-forward button beside **Start wave** or **Pause** to cycle through 1x, 2x, 4x, and 8x. Only the host can change multiplayer speed. New runs start at 1x.

Click anywhere or press a key to start the 50 BPM menu theme, with warm chords and soft bells. It continues in the LAN lobby and crossfades into a 60 BPM ambient track during core placement and building. Starting the first wave brings in a 72 BPM techno variation with pulsing bass and glitch fills. Music fades out on pause or game over. All audio is synthesized in the browser, and the speaker button toggles all audio.

Open **Tower Map** on the main menu and select an energy family and tower to see its role, base stats, and both upgrade branches with their effects and tech costs.

Open **Settings** on the main or pause menu, or use the gear beside the speaker during play. Master, Music, and Sound effects sliders adjust the mix immediately and save locally in your browser. Opening settings does not pause a live wave.

Waves use six translucent red 3D viruses: Diamond (standard), Needle (runner), Cell (tank), Fragment (swarm), Helix (elite), and Eclipse (boss). Swarm waves start on wave 3 and repeat every five waves. One giant Eclipse leads every 15th wave (15, 30, 45, ...).

Each tower has its own firing sound. Tesla crackles, Fork discharges twice, and Storm sends out a low pulse. Chain hits and multi-target shots share one sound per volley. Mortars and structure losses retain their boom.

Virus deaths sound like cracking crystal followed by a digital stutter and a bass pulse. Fragments give a short, high click, while Singularities ring out lower and longer.

## LAN multiplayer

Install Node.js, then run:

```sh
npm install
npm start
```

Open the local address printed by the server to host. Other players on the same network can join using the LAN address shown in the lobby. GitHub Pages is static hosting and does not provide the WebSocket server needed for multiplayer.

Run the test suite with:

```sh
npm test
```

## Third-party license

`three.min.js` is distributed under the MIT License; see [THREE-LICENSE.txt](THREE-LICENSE.txt).
