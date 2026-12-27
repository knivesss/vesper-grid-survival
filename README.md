# Vesper // Grid Survival

A browser-based tower defense game. The single-player game runs as a static site; multiplayer uses the included Node.js WebSocket server.

## Play on GitHub Pages

Open the deployed site and choose **Start Game**. GitHub Pages serves the game files, so no build step or server installation is needed for single-player.

To enable Pages, open the repository's **Settings → Pages**, choose **Deploy from a branch**, select `main` and `/ (root)`, and save.

## Run locally

Open `index.html` in a browser and choose **Start Game**, or serve the files from any static web server.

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
