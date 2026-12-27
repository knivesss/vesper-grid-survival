'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const WebSocket = require('ws');

test('two clients share builds and waves, but only the host controls the run', { timeout: 8000 }, async t => {
  const server = spawn(process.execPath, ['server.js'], {
    cwd: __dirname, env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit']
  });
  t.after(() => server.kill());
  const [output] = await once(server.stdout, 'data');
  const port = /localhost:(\d+)/.exec(output)[1];
  async function connect(token) {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    t.after(() => ws.terminate());
    await once(ws, 'open');
    const send = action => ws.send(JSON.stringify(action));
    function receive(match) {
      return new Promise(resolve => {
        function listen(data) {
          const packet = JSON.parse(data);
          if (!match(packet)) return;
          ws.off('message', listen);
          resolve(packet);
        }
        ws.on('message', listen);
      });
    }
    send({ type: 'join', token });
    const identity = await receive(p => p.token);
    return { ws, send, receive, ...identity };
  }
  const host = await connect();
  const guest = await connect();
  assert.equal(host.id, 0);
  assert.equal(guest.id, 1);
  guest.send({ type: 'profile', color: '#124578', secondary: 'bad' });
  assert.match((await guest.receive(p => p.error)).error, /color/i);
  guest.send({ type: 'profile', circuit: 'bad' });
  assert.match((await guest.receive(p => p.error)).error, /color/i);
  guest.send({ type: 'profile', color: '#124578', secondary: '#fedcba', circuit: '#64f3aa', panels:'#ab2233' });
  const profile = await host.receive(p => p.players?.[1]?.secondary === '#fedcba');
  assert.equal(profile.players[1].color, '#124578');
  assert.equal(profile.players[1].circuit, '#64f3aa');
  assert.equal(profile.players[0].circuit, profile.players[0].color);
  assert.equal(profile.lobby,true);
  assert.equal(profile.players[1].panels,'#ab2233');
  guest.send({ type: 'start' });
  assert.match((await guest.receive(p => p.error)).error, /host/i);
  host.send({type:'launch'});
  const launched=await guest.receive(p=>p.lobby===false);
  assert.ok(Number.isInteger(profile.mapSeed));
  assert.equal(launched.mapSeed,profile.mapSeed);
  host.send({type:'deploy',energy:'Kinetic',x:0,y:0});
  guest.send({type:'deploy',energy:'Laser',x:3,y:1});
  guest.send({ type: 'build', kind: 'relay', x: 2, y: -1 });
  const snapshot = await host.receive(p => p.buildings?.some(b => b.kind === 'relay'));
  assert.equal(snapshot.players[1].energy, 240);
  assert.equal(snapshot.players[0].energy, 300);
  guest.send({ type: 'build', kind: 'wallY', x: 2.5, y: 0 });
  const placed = await host.receive(p => p.buildings?.some(b => b.kind === 'wallY'));
  assert.equal(placed.buildings.find(b => b.kind === 'wallY').x, 2.5);
  assert.equal(placed.speed, 1);
  guest.send({ type: 'speed' });
  assert.match((await guest.receive(p => p.error)).error, /host/i);
  for (const speed of [2, 4, 8, 1, 2]) {
    host.send({ type: 'speed' });
    await guest.receive(p => p.speed === speed);
  }
  host.send({ type: 'start' });
  const active = await guest.receive(p => p.enemies?.length);
  assert.equal(active.wave, 1);
  assert.equal(active.enemies[0].length, 6);
  host.send({ type: 'pause' });
  const paused = await guest.receive(p => p.paused);
  guest.ws.close();
  await once(guest.ws, 'close');
  const returning = await connect(guest.token);
  assert.equal(returning.id, guest.id);
  const resumed = await returning.receive(p => p.players);
  assert.equal(resumed.time, paused.time);
  assert.equal(resumed.mapSeed,profile.mapSeed);
  assert.equal(resumed.players.length, 2);
  host.send({ type: 'restart' });
  const reset = await returning.receive(p => p.wave === 0);
  assert.notEqual(reset.mapSeed,profile.mapSeed);
  assert.equal(reset.players[1].energy, 300);
  assert.equal(reset.players[1].secondary, '#fedcba');
  assert.equal(reset.players[1].circuit, '#64f3aa');
  assert.equal(reset.paused, false);
  assert.equal(reset.speed, 1);
  assert.ok(reset.lobby);
});
