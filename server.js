const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

const rooms = new Map();
const PORT = process.env.PORT || 3000;

function makeMaze(width = 25, height = 19) {
  // Randomized depth-first maze generation. Odd cells are passages.
  const grid = Array.from({ length: height }, () => Array(width).fill(1));
  const dirs = [[0,-2],[2,0],[0,2],[-2,0]];
  const stack = [[1,1]];
  grid[1][1] = 0;

  while (stack.length) {
    const [x,y] = stack[stack.length - 1];
    const options = dirs
      .map(([dx,dy]) => [x+dx,y+dy,dx,dy])
      .filter(([nx,ny]) => nx > 0 && ny > 0 && nx < width-1 && ny < height-1 && grid[ny][nx] === 1);
    if (!options.length) { stack.pop(); continue; }
    const [nx,ny,dx,dy] = options[Math.floor(Math.random()*options.length)];
    grid[y+dy/2][x+dx/2] = 0;
    grid[ny][nx] = 0;
    stack.push([nx,ny]);
  }

  // Add a few extra openings so the maze has loops.
  for (let i=0; i<Math.floor(width*height*0.035); i++) {
    const x = 1 + Math.floor(Math.random()*(width-2));
    const y = 1 + Math.floor(Math.random()*(height-2));
    if (grid[y][x] === 1) {
      const horizontal = grid[y][x-1] === 0 && grid[y][x+1] === 0;
      const vertical = grid[y-1][x] === 0 && grid[y+1][x] === 0;
      if (horizontal || vertical) grid[y][x] = 0;
    }
  }
  grid[1][1] = 0;
  grid[height-2][width-2] = 0;
  return grid;
}

function newRoom(code) {
  return {
    code,
    maze: makeMaze(),
    players: {},
    startedAt: Date.now(),
    mode: "coop",
    coins: 0,
    exit: { x: 23, y: 17 }
  };
}

function publicRoom(room) {
  return {
    code: room.code,
    maze: room.maze,
    players: Object.values(room.players),
    mode: room.mode,
    coins: room.coins,
    exit: room.exit
  };
}

io.on("connection", socket => {
  socket.on("joinRoom", ({ code, name, mode }) => {
    code = String(code || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    name = String(name || "Player").trim().slice(0, 16) || "Player";
    if (!code) return socket.emit("notice", "Enter a room code.");

    let room = rooms.get(code);
    if (!room) {
      room = newRoom(code);
      rooms.set(code, room);
    }
    if (Object.keys(room.players).length >= 2 && !room.players[socket.id]) {
      return socket.emit("notice", "That room is full. Try another room code.");
    }

    socket.join(code);
    socket.data.roomCode = code;
    room.mode = mode === "versus" ? "versus" : "coop";
    room.players[socket.id] = {
      id: socket.id,
      name,
      x: Object.keys(room.players).length === 0 ? 1.5 : 2.5,
      y: Object.keys(room.players).length === 0 ? 1.5 : 1.5,
      hp: 100,
      alive: true,
      color: Object.keys(room.players).length === 0 ? "#55d6ff" : "#ffbd59"
    };

    socket.emit("joined", publicRoom(room));
    io.to(code).emit("roomUpdate", publicRoom(room));
  });

  socket.on("move", ({ dx, dy }) => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room || !room.players[socket.id]) return;
    const p = room.players[socket.id];
    if (!p.alive) return;

    const speed = 0.12;
    const nx = Math.max(0.5, Math.min(24.5, p.x + Math.max(-1,Math.min(1,Number(dx)||0))*speed));
    const ny = Math.max(0.5, Math.min(18.5, p.y + Math.max(-1,Math.min(1,Number(dy)||0))*speed));
    const canMove = (x,y) => {
      const tx = Math.floor(x), ty = Math.floor(y);
      return room.maze[ty] && room.maze[ty][tx] === 0;
    };
    if (canMove(nx, p.y)) p.x = nx;
    if (canMove(p.x, ny)) p.y = ny;
    io.to(code).emit("roomUpdate", publicRoom(room));
  });

  socket.on("setMode", mode => {
    const room = rooms.get(socket.data.roomCode);
    if (!room) return;
    room.mode = mode === "versus" ? "versus" : "coop";
    io.to(room.code).emit("roomUpdate", publicRoom(room));
  });

  socket.on("disconnect", () => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room) return;
    delete room.players[socket.id];
    io.to(code).emit("roomUpdate", publicRoom(room));
    if (Object.keys(room.players).length === 0) rooms.delete(code);
  });
});

server.listen(PORT, () => console.log(`TIME MAZE running on port ${PORT}`));
