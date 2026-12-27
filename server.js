'use strict';
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { WebSocketServer } = require('ws');
const Sim = require('./sim.js');

const files = new Set(['index.html', 'style.css', 'sim.js', 'three.min.js', 'hardware.js', 'circuits.js', 'fog.js', 'world.js', 'audio.js', 'game.js']);
const server = http.createServer((req, res) => {
  const file = req.url === '/' ? 'index.html' : req.url.slice(1);
  if (!files.has(file)) return res.writeHead(404).end();
  fs.readFile(path.join(__dirname, file), (error, data) => {
    if (error) return res.writeHead(500).end('Could not load game file');
    res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html');
    res.end(data);
  });
});
const sockets = new WebSocketServer({ server, maxPayload: 1024, perMessageDeflate: { threshold: 2048 } });
const seats = new Map();
let game = Sim.create(), lobby=true, paused = false, dirty = false, frame = 0;
const addresses = Object.values(os.networkInterfaces()).flat()
  .filter(a => !a.internal && a.family === 'IPv4').map(a => a.address);
const local = ip => ['::1', '127.0.0.1', '::ffff:127.0.0.1'].includes(ip);
const palette = ['#42ffef', '#ba91ff', '#ffbb54', '#7aff83', '#5eaaff', '#ff78ca'];

function profile(player, message) {
  for (const key of ['color','secondary','circuit','panels']) {
    if (message[key] !== undefined && (typeof message[key] !== 'string' || !/^#[a-f\d]{6}$/i.test(message[key]))) {
      return 'Choose a valid six-digit hex color';
    }
  }
  if (typeof message.name === 'string') player.name = message.name.trim().slice(0, 16) || player.name;
  if (message.color) player.color = message.color;
  if (message.secondary) player.secondary = message.secondary;
  if (message.circuit) player.circuit = message.circuit;
  if (message.panels) player.panels = message.panels;
}

sockets.on('connection', (ws, req) => {
  if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) return ws.close(1008);
  const error = text => ws.send(JSON.stringify({ error: text }));
  let seat;
  ws.on('error', err => console.warn('Connection error:', err.message));
  ws.on('message', data => {
    let a;
    try { a = JSON.parse(data); } catch { return error('Invalid game message'); }
    if (!a || typeof a.type !== 'string') return error('Missing action');
    if (!seat) {
      if (a.type !== 'join') return error('Join first');
      seat = seats.get(a.token);
      if (seat?.ws || (seat?.id === 0 && !local(req.socket.remoteAddress))) seat = null;
      const host = seats.values().next().value;
      if(a.role==='host' && (!local(req.socket.remoteAddress)||host?.ws)) return error('Host must open a free seat on localhost');
      if(a.role==='guest' && !host) return error('Waiting for host to open the lobby');
      if (!seat && host && !host.ws && local(req.socket.remoteAddress) && a.role!=='guest') seat = host;
      if (!seat) {
        if(!lobby) return error('Run in progress. Wait for the next lobby.');
        if (!seats.size && !local(req.socket.remoteAddress)) return error('Waiting for host to open localhost. Reload to retry.');
        if (seats.size >= palette.length) return error('All six seats are taken');
        const player = Sim.join(game, `Pilot ${seats.size + 1}`, palette[seats.size]);
        seat = { id: player.id, token: randomUUID() };
        seats.set(seat.token, seat);
      }
      seat.ws = ws;
      ws.seat = seat;
      ws.send(JSON.stringify({ id: seat.id, token: seat.token, addresses: seat.id ? [] : addresses }));
    } else if (a.type === 'profile') {
      const reason = profile(game.players[seat.id], a);
      if (reason) return error(reason);
    } else if (['launch','restart', 'pause', 'start'].includes(a.type) && seat.id !== 0) {
      return error('Host control only');
    } else if (a.type === 'restart') {
      const old = game;
      game = Sim.create();
      for (const p of old.players) Sim.join(game, p.name, p.color, p.secondary, p.circuit,p.panels);
      lobby=true;
      paused = false;
    } else if(a.type==='launch' && lobby) {
      lobby=false;
      for(const entry of seats.values()) if(!entry.ws) game.players[entry.id].hp=0;
    } else if(lobby) {
      return error('Waiting for lobby launch');
    } else if (a.type === 'pause') {
      if(!game.running) return error('No active wave');
      paused = !paused;
    } else {
      if (!['deploy','switch','build', 'sell', 'upgrade', 'start', 'speed'].includes(a.type)) return error('Unknown order');
      if(a.type==='start') for(const entry of seats.values()) {
        const p=game.players[entry.id];
        if(!entry.ws&&!p.type) p.hp=0;
      }
      if (a.type === 'upgrade' && !['A', 'B'].includes(a.branch)) return error('Invalid upgrade');
      const reason = Sim.command(game, seat.id, a);
      if (reason) return error(reason);
    }
    dirty = true;
  });
  ws.on('close', () => {
    if (seat) seat.ws = null;
    dirty = true;
  });
});

setInterval(() => {
  const clients = [...sockets.clients].filter(ws => ws.seat && ws.readyState === 1);
  if (!clients.length) return;
  if (game.running && !paused && !game.over && (!game.players[0].hp || clients.some(ws => ws.seat.id === 0))) {
    for (let i = 0; i < game.speed; i++) Sim.tick(game);
    dirty = true;
  }
  if (++frame % 2 || !dirty) return;
  const { players, buildings, wave, time, kills, running, over, nextWave, effects } = game;
  const enemies = game.enemies.map(e => [e.id, Math.round(e.x * 100), Math.round(e.y * 100), e.kind, Math.ceil(e.hp), e.maxHp]);
  const packet = JSON.stringify({ mapSeed:game.mapSeed, players, buildings, wave, time, lobby, kills, running, over, nextWave, fieldRadius:game.fieldRadius,
    effects, enemies, paused, speed: game.speed, online: clients.map(ws => ws.seat.id) });
  for (const ws of clients) if (ws.bufferedAmount < 524288) ws.send(packet);
  effects.length = 0;
  dirty = false;
}, 50);

server.listen(Number(process.env.PORT || 8080), () => {
  const port = server.address().port;
  console.log(`Host: http://localhost:${port}`);
  for (const ip of addresses) console.log(`LAN:  http://${ip}:${port}`);
});
