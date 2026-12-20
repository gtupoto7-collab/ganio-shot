const express = require('express');
const path = require('path');
const http = require('http');
const WebSocket = require('ws');

const app = express();
const PORT = process.env.PORT || 3030;
app.use(express.static(path.join(__dirname, 'public')));

const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const players = new Map();
const sprays = [];
let nextId = 1;

function broadcast(obj, exceptWs = null) {
  const data = JSON.stringify(obj);
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN && client !== exceptWs) {
      client.send(data);
    }
  });
}

wss.on('connection', (ws) => {
  const id = `P${nextId++}`;
  const state = {
    id,
    name: `Player_${id}`,
    team: 'CT',
    x: 0, y: 1.7, z: 44,
    yaw: 0, pitch: 0,
    hp: 100, kills: 0, alive: true,
    sprayColor: '#ff1744',
    sprayStyle: 'tag'
  };
  players.set(id, state);

  ws.send(JSON.stringify({
    type: 'init',
    id,
    players: Array.from(players.values()),
    sprays
  }));
  broadcast({ type: 'player_join', player: state }, ws);

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const p = players.get(id);
    if (!p) return;

    if (msg.type === 'join_team') {
      p.team = msg.team === 'T' ? 'T' : 'CT';
      if (msg.name) p.name = String(msg.name).slice(0, 18);
      if (msg.sprayColor) p.sprayColor = String(msg.sprayColor).slice(0, 16);
      if (msg.sprayStyle) p.sprayStyle = String(msg.sprayStyle).slice(0, 16);
      p.hp = 100; p.alive = true;
      broadcast({ type: 'player_update', player: p });
    } else if (msg.type === 'move') {
      p.x = msg.x; p.y = msg.y; p.z = msg.z;
      p.yaw = msg.yaw; p.pitch = msg.pitch;
      p.hp = msg.hp ?? p.hp; p.alive = msg.alive ?? p.alive;
      broadcast({ type: 'player_move', player: p }, ws);
    } else if (msg.type === 'shoot') {
      broadcast({ type: 'tracer', fromId: id, team: p.team, start: msg.start, end: msg.end }, ws);
    } else if (msg.type === 'hit_player') {
      const target = players.get(msg.targetId);
      if (target && target.alive && target.team !== p.team) {
        target.hp = Math.max(0, target.hp - (msg.dmg || 35));
        if (target.hp <= 0) {
          target.alive = false;
          p.kills += 1;
          broadcast({ type: 'player_kill', killerId: p.id, killerName: p.name, victimId: target.id, victimName: target.name, headshot: !!msg.headshot });
          setTimeout(() => {
            target.hp = 100; target.alive = true;
            broadcast({ type: 'player_respawn', player: target });
          }, 2500);
        } else {
          broadcast({ type: 'player_hp', id: target.id, hp: target.hp });
        }
      }
    } else if (msg.type === 'spray') {
      const decal = {
        id: `S_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        ownerId: id,
        ownerName: msg.ownerName || p.name,
        team: p.team,
        color: msg.color || p.sprayColor,
        style: msg.style || p.sprayStyle,
        pos: msg.pos,
        normal: msg.normal
      };
      sprays.push(decal);
      if (sprays.length > 40) sprays.shift();
      broadcast({ type: 'spray', spray: decal });
    }
  });

  ws.on('close', () => {
    players.delete(id);
    broadcast({ type: 'player_leave', id });
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`🔥 GANIO-SHOT 10v10 server running on http://localhost:${PORT}`);
});
