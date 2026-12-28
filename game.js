
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";
import { io } from "https://cdn.socket.io/4.8.1/socket.io.esm.min.js";

// ======================================
// ELEMENT HTML
// ======================================

const $ = id => document.getElementById(id);

const menu = $("menu");
const lobby = $("lobby");
const game = $("game");
const statusText = $("menuStatus");

if (!window.SERVER_URL) {
  throw new Error("SERVER_URL belum diatur di HTML.");
}

const socket = io(window.SERVER_URL, {
  transports: ["websocket", "polling"],
  reconnection: true
});

// ======================================
// VARIABEL UTAMA
// ======================================

let myId = null;
let roomCode = "";
let playerName = "Player";

let players = {};
let vehicles = {};

let scene = null;
let camera = null;
let renderer = null;
let clock = null;

let localPlayer = null;

const playerMeshes = {};
const vehicleMeshes = {};

let worldStarted = false;
let animationStarted = false;
let currentVehicle = null;

let moveX = 0;
let moveY = 0;
let running = false;

let cameraAngle = 0;
let cameraDistance = 8;

let cameraDragging = false;
let cameraPointerId = null;
let joystickPointer = null;

let lastCameraX = 0;
let lastCameraY = 0;

let jumpVelocity = 0;
let isJumping = false;

let punchCooldown = false;
let lastNetworkUpdate = 0;
let gameMessageTimer = null;

let gameActions = null;
let layoutPanel = null;
let layoutEditing = false;
let layoutDrag = null;

let chatPanel = null;
let chatToggle = null;

const SPEED = 5;
const RUN_SPEED = 8;
const GRAVITY = 18;
const JUMP_POWER = 7;

const PUNCH_DURATION = 0.36;
const LAYOUT_KEY = "mountainCityControlLayout";

const PLAYER_RADIUS = 0.48;
const CAR_RADIUS = 1.25;

const buildingColliders = [];
const treeColliders = [];

let collisionSeed = 123456;

// ======================================
// RANDOM DETERMINISTIK
// ======================================

function seededRandom() {
  collisionSeed =
    (collisionSeed * 1664525 + 1013904223) >>> 0;

  return collisionSeed / 4294967296;
}

// ======================================
// TAMPILAN
// ======================================

function showScreen(target) {
  menu.classList.add("hidden");
  lobby.classList.add("hidden");
  game.classList.add("hidden");

  target.classList.remove("hidden");
}

function showMessage(message) {
  const button = $("interactButton");
  if (!button) return;

  button.textContent = message;
  button.style.display = "block";

  clearTimeout(gameMessageTimer);

  gameMessageTimer = setTimeout(() => {
    updateInteraction();
  }, 1800);
}

// ======================================
// COLLISION OBJEK DUNIA
// ======================================

function resolveWorldCollision(position, radius, ignoreVehicle = null) {
  let x = position.x;
  let z = position.z;

  // Bangunan
  for (const b of buildingColliders) {
    const closestX = THREE.MathUtils.clamp(
      x,
      b.x - b.halfX,
      b.x + b.halfX
    );

    const closestZ = THREE.MathUtils.clamp(
      z,
      b.z - b.halfZ,
      b.z + b.halfZ
    );

    const dx = x - closestX;
    const dz = z - closestZ;
    const distance = Math.hypot(dx, dz);

    if (distance < radius) {
      if (distance > 0.0001) {
        const push = radius - distance;
        x += dx / distance * push;
        z += dz / distance * push;
      } else {
        const left = Math.abs(x - (b.x - b.halfX));
        const right = Math.abs((b.x + b.halfX) - x);
        const top = Math.abs(z - (b.z - b.halfZ));
        const bottom = Math.abs((b.z + b.halfZ) - z);

        const smallest = Math.min(left, right, top, bottom);

        if (smallest === left) {
          x = b.x - b.halfX - radius;
        } else if (smallest === right) {
          x = b.x + b.halfX + radius;
        } else if (smallest === top) {
          z = b.z - b.halfZ - radius;
        } else {
          z = b.z + b.halfZ + radius;
        }
      }
    }
  }

  // Pohon
  for (const tree of treeColliders) {
    const dx = x - tree.x;
    const dz = z - tree.z;
    const distance = Math.hypot(dx, dz);
    const minimum = radius + tree.radius;

    if (distance < minimum && distance > 0.0001) {
      const push = minimum - distance;

      x += dx / distance * push;
      z += dz / distance * push;
    }
  }

  // Mobil yang tidak sedang dikendarai
  for (const id of Object.keys(vehicleMeshes)) {
    if (id === ignoreVehicle) continue;

    const car = vehicleMeshes[id];
    if (!car) continue;

    const dx = x - car.position.x;
    const dz = z - car.position.z;
    const distance = Math.hypot(dx, dz);

    const minimum = radius + CAR_RADIUS;

    if (distance < minimum && distance > 0.0001) {
      const push = minimum - distance;

      x += dx / distance * push;
      z += dz / distance * push;
    }
  }

  return { x, z };
}

// ======================================
// COLLISION ANTAR PLAYER
// ======================================

function resolvePlayerCollision(position) {
  let x = position.x;
  let z = position.z;

  for (const id of Object.keys(playerMeshes)) {
    const other = playerMeshes[id];

    if (!other || other.userData.knockedOut) continue;

    const dx = x - other.position.x;
    const dz = z - other.position.z;

    const distance = Math.hypot(dx, dz);
    const minimum = PLAYER_RADIUS * 2;

    if (distance < minimum && distance > 0.0001) {
      const push = minimum - distance;

      x += dx / distance * push;
      z += dz / distance * push;
    }
  }

  return { x, z };
}

// ======================================
// STATUS KO
// ======================================

function knockOutCharacter(mesh) {
  if (!mesh || !mesh.userData) return;

  mesh.userData.knockedOut = true;
  mesh.userData.punch = 0;
  mesh.userData.walking = false;

  if (mesh.userData.label) {
    mesh.userData.label.visible = false;
  }

  if (mesh === localPlayer) {
    moveX = 0;
    moveY = 0;
    running = false;
    isJumping = false;
    jumpVelocity = 0;
    punchCooldown = true;
    currentVehicle = null;

    const knob = $("joystickKnob");

    if (knob) {
      knob.style.transform = "translate(-50%, -50%)";
    }

    mesh.visible = true;
  }
}

function wakeUpCharacter(mesh, data = {}) {
  if (!mesh || !mesh.userData) return;

  mesh.userData.knockedOut = false;
  mesh.userData.punch = 0;
  mesh.userData.walking = false;
  mesh.userData.koProgress = 0;

  mesh.position.set(
    data.x ?? mesh.position.x,
    data.y ?? 0,
    data.z ?? mesh.position.z
  );

  mesh.rotation.x = 0;
  mesh.rotation.z = 0;
  mesh.visible = true;

  if (mesh.userData.label) {
    mesh.userData.label.visible = true;
  }

  if (mesh === localPlayer) {
    moveX = 0;
    moveY = 0;
    running = false;
    isJumping = false;
    jumpVelocity = 0;
    punchCooldown = false;
  }
}

function setPlayerKO(id) {
  if (id === myId) {
    knockOutCharacter(localPlayer);
  } else if (playerMeshes[id]) {
    knockOutCharacter(playerMeshes[id]);
  }

  if (players[id]) {
    players[id].hp = 0;
  }
}

function setPlayerRespawn(id) {
  const data = players[id] || {};

  if (id === myId) {
    wakeUpCharacter(localPlayer, data);
  } else if (playerMeshes[id]) {
    wakeUpCharacter(playerMeshes[id], data);
  }

  if (players[id]) {
    players[id].hp = 100;
  }
}

// ======================================
// SOCKET CONNECTION
// ======================================

socket.on("connect", () => {
  myId = socket.id;
  statusText.textContent = "Server terhubung!";

  console.log("SERVER TERHUBUNG:", myId);
});

socket.on("connect_error", error => {
  statusText.textContent = "Koneksi gagal: " + error.message;
  console.error("SOCKET ERROR:", error);
});

socket.on("disconnect", () => {
  statusText.textContent = "Koneksi server terputus.";
});

// ======================================
// ROOM UPDATE
// ======================================

socket.on("roomUpdate", data => {
  if (!data) return;

  const oldPlayers = players;

  players = data.players || {};
  vehicles = data.vehicles || {};

  updateLobbyList();
  updateAllRemotePlayers();
  updateAllVehicles();

  const me = players[myId];

  if (me && localPlayer) {
    const previousHP = localPlayer.userData.lastHP ?? 100;

    if (me.hp <= 0 && previousHP > 0) {
      knockOutCharacter(localPlayer);
    }

    if (me.hp > 0 && previousHP <= 0) {
      wakeUpCharacter(localPlayer, me);
    }

    localPlayer.userData.lastHP = me.hp;

    updateCharacterLabel(localPlayer, me);
  }

  Object.keys(players).forEach(id => {
    if (id === myId) return;

    const oldHP = oldPlayers[id]?.hp ?? 100;
    const newHP = players[id]?.hp ?? 100;

    if (newHP <= 0 && oldHP > 0) {
      setPlayerKO(id);
    } else if (newHP > 0 && oldHP <= 0) {
      setPlayerRespawn(id);
    }
  });
});

// ======================================
// WORLD UPDATE
// ======================================

socket.on("worldUpdate", data => {
  if (!data || !data.id || data.id === myId) return;

  if (!players[data.id]) {
    players[data.id] = {
      id: data.id,
      name: "Player",
      color: "#54a8ff",
      hp: 100,
      slot: "?"
    };
  }

  Object.assign(players[data.id], data);

  updateRemotePlayer(data.id);

  if ((data.hp ?? 100) <= 0) {
    setPlayerKO(data.id);
  }
});

// ======================================
// VEHICLE UPDATE
// ======================================

socket.on("vehicleUpdate", data => {
  if (!data || !data.id) return;

  if (!vehicles[data.id]) {
    vehicles[data.id] = {};
  }

  Object.assign(vehicles[data.id], data);

  updateVehicleMesh(data.id);
});

// ======================================
// DAMAGE
// ======================================

socket.on("playerDamaged", data => {
  if (!data) return;

  if (data.targetId === myId) {
    showMessage("-" + data.damage + " HP!");
  }

  if (players[data.targetId]) {
    players[data.targetId].hp = data.hp;
  }

  if (data.targetId !== myId && playerMeshes[data.targetId]) {
    updateCharacterLabel(
      playerMeshes[data.targetId],
      players[data.targetId]
    );
  }

  if (data.targetId === myId && localPlayer) {
    updateCharacterLabel(localPlayer, {
      ...players[myId],
      hp: data.hp
    });
  }
});

// ======================================
// PUNCH / KO / RESPAWN
// ======================================

socket.on("playerPunch", data => {
  if (!data) return;

  const id = data.playerId || data.attackerId;

  if (id === myId && localPlayer) {
    localPlayer.userData.punch = PUNCH_DURATION;
  } else if (playerMeshes[id]) {
    playerMeshes[id].userData.punch = PUNCH_DURATION;
  }
});

socket.on("playerKnockedOut", data => {
  if (!data?.playerId) return;

  setPlayerKO(data.playerId);

  if (data.playerId === myId) {
    showMessage("Kamu KO! Menunggu respawn...");
  }
});

socket.on("playerRespawned", data => {
  if (!data?.playerId) return;

  setPlayerRespawn(data.playerId);

  if (data.playerId === myId) {
    showMessage("Kamu sudah respawn!");
  }
});

// ======================================
// CHAT MULTIPLAYER
// ======================================

function setupChat() {
  chatToggle = document.createElement("button");

  chatToggle.id = "chatToggle";
  chatToggle.textContent = "CHAT";

  Object.assign(chatToggle.style, {
    position: "fixed",
    top: "12px",
    left: "12px",
    zIndex: "45",
    padding: "10px 14px",
    border: "0",
    borderRadius: "10px",
    background: "#1685d8",
    color: "white",
    fontWeight: "bold",
    touchAction: "manipulation"
  });

  game.appendChild(chatToggle);

  chatPanel = document.createElement("div");
  chatPanel.id = "chatPanel";

  Object.assign(chatPanel.style, {
    position: "fixed",
    top: "55px",
    left: "10px",
    width: "min(280px, 75vw)",
    height: "230px",
    display: "none",
    flexDirection: "column",
    background: "rgba(10,18,30,.95)",
    border: "1px solid rgba(255,255,255,.25)",
    borderRadius: "12px",
    padding: "9px",
    zIndex: "50",
    color: "white",
    fontFamily: "Arial"
  });

  chatPanel.innerHTML = `
    <div style="font-weight:bold;margin-bottom:7px">
      CHAT DUNIA
      <button id="closeChat" style="float:right">X</button>
    </div>

    <div id="chatLog" style="
      flex:1;
      overflow-y:auto;
      font-size:12px;
      background:rgba(0,0,0,.2);
      padding:6px;
      border-radius:7px;
      margin-bottom:7px">
    </div>

    <div style="display:flex;gap:5px">
      <input id="chatInput" maxlength="160"
        placeholder="Ketik pesan..."
        style="
          min-width:0;
          flex:1;
          padding:9px;
          border-radius:7px;
          border:0">

      <button id="sendChat"
        style="
          padding:8px;
          background:#1685d8;
          color:white;
          border:0;
          border-radius:7px">
        KIRIM
      </button>
    </div>
  `;

  game.appendChild(chatPanel);

  chatToggle.addEventListener("click", () => {
    chatPanel.style.display =
      chatPanel.style.display === "none" ? "flex" : "none";
  });

  $("closeChat").addEventListener("click", () => {
    chatPanel.style.display = "none";
  });

  $("sendChat").addEventListener("click", sendChatMessage);

  $("chatInput").addEventListener("keydown", event => {
    if (event.key === "Enter") {
      sendChatMessage();
    }
  });

  socket.on("chatMessage", data => {
    if (!data) return;

    addChatMessage(data.name, data.message);
  });
}

function sendChatMessage() {
  const input = $("chatInput");

  if (!input || !socket.connected) return;

  const message = input.value.trim();

  if (!message) return;

  socket.emit("chatMessage", { message });

  input.value = "";
}

function addChatMessage(name, message) {
  const log = $("chatLog");
  if (!log) return;

  const line = document.createElement("div");

  line.style.marginBottom = "6px";
  line.style.overflowWrap = "anywhere";

  const nameElement = document.createElement("b");
  nameElement.textContent = name + ": ";

  const messageElement = document.createElement("span");
  messageElement.textContent = message;

  line.appendChild(nameElement);
  line.appendChild(messageElement);

  log.appendChild(line);

  while (log.children.length > 40) {
    log.removeChild(log.firstChild);
  }

  log.scrollTop = log.scrollHeight;
}

// ======================================
// CREATE ROOM
// ======================================

$("createRoom").addEventListener("click", () => {
  if (!socket.connected) {
    statusText.textContent = "Menunggu koneksi server...";
    return;
  }

  playerName = $("playerName").value.trim() || "Player";

  statusText.textContent = "Membuat dunia...";

  socket.emit("createRoom", {
    name: playerName,
    color: "#ff4444"
  }, result => {
    if (!result || !result.ok) {
      statusText.textContent =
        result?.error || "Gagal membuat dunia.";
      return;
    }

    roomCode = result.code;

    showScreen(lobby);
    updateLobbyList();

    statusText.textContent = "Dunia berhasil dibuat!";
  });
});

// ======================================
// JOIN ROOM
// ======================================

$("joinRoom").addEventListener("click", () => {
  if (!socket.connected) {
    statusText.textContent = "Server belum terhubung.";
    return;
  }

  playerName = $("playerName").value.trim() || "Player";

  const code = $("roomCode").value.trim().toUpperCase();

  if (!code) {
    statusText.textContent = "Masukkan kode dunia.";
    return;
  }

  statusText.textContent = "Menghubungkan ke dunia...";

  socket.emit("joinRoom", {
    code,
    name: playerName,
    color: "#54a8ff"
  }, result => {
    if (!result || !result.ok) {
      statusText.textContent =
        result?.error || "Gagal bergabung.";
      return;
    }

    roomCode = code;

    showScreen(lobby);
    updateLobbyList();
  });
});

// ======================================
// PLAYER LIST
// ======================================

function updateLobbyList() {
  $("roomCodeDisplay").textContent = roomCode || "------";

  const ids = Object.keys(players);

  $("playerCount").textContent = ids.length + "/10";

  const list = $("playerList");
  list.innerHTML = "";

  ids.forEach(id => {
    const p = players[id];

    const item = document.createElement("div");

    item.className = "player-entry";

    item.textContent =
      "P" + (p.slot || "?") + " - " +
      (p.name || "Player") +
      (id === myId ? " (Kamu)" : "");

    list.appendChild(item);
  });
}

// ======================================
// LEAVE LOBBY
// ======================================

$("leaveLobby").addEventListener("click", () => {
  if (roomCode) {
    socket.emit("leaveRoom", roomCode);
  }

  roomCode = "";
  players = {};
  vehicles = {};

  showScreen(menu);

  statusText.textContent = "Kamu keluar dari dunia.";
});

// ======================================
// ENTER WORLD
// ======================================

$("enterWorld").addEventListener("click", () => {
  showScreen(game);

  if (worldStarted) return;

  try {
    createWorld();

    worldStarted = true;

    if (!animationStarted) {
      animationStarted = true;
      animate();
    }
  } catch (error) {
    console.error("WORLD ERROR:", error);

    showScreen(lobby);

    alert("Gagal memuat dunia: " + error.message);
  }
});

// ======================================
// CREATE WORLD
// ======================================

function createWorld() {
  scene = new THREE.Scene();

  scene.background = new THREE.Color(0x87b8df);
  scene.fog = new THREE.Fog(0x87b8df, 70, 220);

  camera = new THREE.PerspectiveCamera(
    65,
    window.innerWidth / window.innerHeight,
    0.1,
    500
  );

  renderer = new THREE.WebGLRenderer({
    antialias: false,
    powerPreference: "high-performance"
  });

  renderer.setPixelRatio(
    Math.min(window.devicePixelRatio || 1, 1.5)
  );

  renderer.setSize(
    window.innerWidth,
    window.innerHeight
  );

  renderer.domElement.style.position = "absolute";
  renderer.domElement.style.inset = "0";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  renderer.domElement.style.zIndex = "0";
  renderer.domElement.style.touchAction = "none";

  game.insertBefore(renderer.domElement, $("gameInfo"));

  clock = new THREE.Clock();

  createLighting();
  createGround();
  createRoads();
  createBuildings();
  createTrees();

  createLocalPlayer();
  createVehicles();

  updateAllRemotePlayers();
  updateAllVehicles();

  camera.position.set(0, 6, 10);
  camera.lookAt(0, 1, 0);

  setupJoystick();
  setupCamera();
  setupRunButton();
  setupGameActions();
  setupControlSettings();
  setupChat();

  $("gameInfo").style.zIndex = "5";
  $("controls").style.zIndex = "5";
  $("interaction").style.zIndex = "5";

  window.addEventListener("resize", resizeWorld);

  loadControlLayout();
}

// ======================================
// LIGHTING
// ======================================

function createLighting() {
  const ambient = new THREE.HemisphereLight(
    0xffffff,
    0x52634c,
    2
  );

  scene.add(ambient);

  const sunlight = new THREE.DirectionalLight(0xffffff, 2);

  sunlight.position.set(30, 50, 20);

  scene.add(sunlight);
}

// ======================================
// GROUND
// ======================================

function createGround() {
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(500, 500),
    new THREE.MeshLambertMaterial({ color: 0x4b8750 })
  );

  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.05;

  scene.add(ground);
}

// ======================================
// ROADS
// ======================================

function createRoads() {
  const roadMaterial = new THREE.MeshLambertMaterial({
    color: 0x333940
  });

  const road1 = new THREE.Mesh(
    new THREE.BoxGeometry(16, 0.08, 500),
    roadMaterial
  );

  scene.add(road1);

  const road2 = new THREE.Mesh(
    new THREE.BoxGeometry(500, 0.08, 16),
    roadMaterial
  );

  road2.position.set(0, 0, -35);

  scene.add(road2);

  const lineMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff
  });

  for (let z = -240; z < 250; z += 12) {
    const line = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.04, 5),
      lineMaterial
    );

    line.position.set(0, 0.08, z);

    scene.add(line);
  }
}

// ======================================
// BUILDINGS
// ======================================

function createBuildings() {
  const colors = [
    0x9cabb8,
    0xb5a18b,
    0x738b9d,
    0x9a9990,
    0x6d7f8e
  ];

  for (let i = 0; i < 55; i++) {
    const width = 5 + seededRandom() * 7;
    const height = 5 + seededRandom() * 18;
    const depth = 5 + seededRandom() * 8;

    const building = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      new THREE.MeshLambertMaterial({
        color: colors[i % colors.length]
      })
    );

    let x = (seededRandom() - 0.5) * 130;
    let z = (seededRandom() - 0.5) * 180;

    if (Math.abs(x) < 13) {
      x += x < 0 ? -18 : 18;
    }

    if (Math.abs(z + 35) < 13) {
      z += 20;
    }

    building.position.set(x, height / 2, z);

    scene.add(building);

    buildingColliders.push({
      x,
      z,
      halfX: width / 2 + 0.2,
      halfZ: depth / 2 + 0.2
    });
  }
}

// ======================================
// TREES
// ======================================

function createTrees() {
  const trunkMaterial = new THREE.MeshLambertMaterial({
    color: 0x654321
  });

  const leafMaterial = new THREE.MeshLambertMaterial({
    color: 0x176b38
  });

  for (let i = 0; i < 65; i++) {
    const x = (seededRandom() - 0.5) * 180;
    const z = (seededRandom() - 0.5) * 220;

    if (Math.abs(x) < 12) continue;

    treeColliders.push({
      x,
      z,
      radius: 0.45
    });

    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.3, 2, 6),
      trunkMaterial
    );

    trunk.position.set(x, 1, z);

    scene.add(trunk);

    const leaves = new THREE.Mesh(
      new THREE.ConeGeometry(1.5, 4, 7),
      leafMaterial
    );

    leaves.position.set(x, 3.5, z);

    scene.add(leaves);
  }
}

// ======================================
// CHARACTER LABEL
// ======================================

function updateCharacterLabel(mesh, data = {}) {
  if (!mesh?.userData?.ctx) return;

  const { canvas, ctx, texture } = mesh.userData;

  const hp = Math.max(0, Math.min(100, data.hp ?? 100));

  const name = data.name || "Player";
  const slot = data.slot || "?";

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "rgba(0,0,0,0.75)";
  ctx.fillRect(12, 4, 232, 84);

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 24px Arial";
  ctx.textAlign = "center";

  ctx.fillText("P" + slot + " - " + name, 128, 32);

  ctx.fillStyle = "#333333";
  ctx.fillRect(35, 48, 186, 18);

  ctx.fillStyle =
    hp > 50 ? "#36d66b" :
    hp > 20 ? "#ffc342" : "#ff4242";

  ctx.fillRect(35, 48, 186 * hp / 100, 18);

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 15px Arial";

  ctx.fillText(hp + " HP", 128, 80);

  texture.needsUpdate = true;
}

// ======================================
// MAKE CHARACTER
// ======================================

function makeCharacter(color, data = {}) {
  const group = new THREE.Group();

  const skin = new THREE.MeshLambertMaterial({
    color: 0xffd0a0
  });

  const clothes = new THREE.MeshLambertMaterial({
    color: color || "#54a8ff"
  });

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.8, 1.05, 0.42),
    clothes
  );

  body.position.y = 1.15;

  group.add(body);

  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 12, 10),
    skin
  );

  head.position.y = 1.9;

  group.add(head);

  const eyeMaterial = new THREE.MeshBasicMaterial({
    color: 0x17202b
  });

  const eyeWhite = new THREE.MeshBasicMaterial({
    color: 0xffffff
  });

  for (const x of [-0.11, 0.11]) {
    const white = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 8, 6),
      eyeWhite
    );

    white.position.set(x, 1.94, 0.285);

    group.add(white);

    const pupil = new THREE.Mesh(
      new THREE.SphereGeometry(0.027, 8, 6),
      eyeMaterial
    );

    pupil.position.set(x, 1.94, 0.33);

    group.add(pupil);
  }

  const leftArm = new THREE.Group();
  leftArm.position.set(-0.52, 1.55, 0);

  const leftArmMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.75, 0.25),
    clothes
  );

  leftArmMesh.position.y = -0.32;

  leftArm.add(leftArmMesh);
  group.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.52, 1.55, 0);

  const rightArmMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.75, 0.25),
    clothes
  );

  rightArmMesh.position.y = -0.32;

  rightArm.add(rightArmMesh);
  group.add(rightArm);

  const legMaterial = new THREE.MeshLambertMaterial({
    color: 0x263449
  });

  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.22, 0.65, 0);

  const leftLegMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.27, 0.7, 0.3),
    legMaterial
  );

  leftLegMesh.position.y = -0.32;

  leftLeg.add(leftLegMesh);
  group.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.22, 0.65, 0);

  const rightLegMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.27, 0.7, 0.3),
    legMaterial
  );

  rightLegMesh.position.y = -0.32;

  rightLeg.add(rightLegMesh);
  group.add(rightLeg);

  const canvas = document.createElement("canvas");

  canvas.width = 256;
  canvas.height = 96;

  const ctx = canvas.getContext("2d");
  const texture = new THREE.CanvasTexture(canvas);

  const label = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false
    })
  );

  label.position.y = 2.65;
  label.scale.set(2.2, 0.82, 1);

  group.add(label);

  group.userData = {
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,

    label,
    canvas,
    ctx,
    texture,

    walking: false,
    punch: 0,

    lastHP: data.hp ?? 100,

    knockedOut: (data.hp ?? 100) <= 0,
    koProgress: 0,

    targetPosition: new THREE.Vector3(),
    targetRotation: 0
  };

  updateCharacterLabel(group, data);

  if (group.userData.knockedOut) {
    label.visible = false;
  }

  return group;
}

// ======================================
// LOCAL PLAYER
// ======================================

function createLocalPlayer() {
  const me = players[myId];

  localPlayer = makeCharacter(
    me?.color || "#ff4444",
    me || {
      name: playerName,
      slot: 1,
      hp: 100
    }
  );

  localPlayer.position.set(
    me?.x ?? 0,
    me?.y ?? 0,
    me?.z ?? 5
  );

  scene.add(localPlayer);

  if ((me?.hp ?? 100) <= 0) {
    knockOutCharacter(localPlayer);
  }
}

// ======================================
// REMOTE PLAYER
// ======================================

function updateRemotePlayer(id) {
  if (!scene || id === myId) return;

  const data = players[id];
  if (!data) return;

  if (!playerMeshes[id]) {
    playerMeshes[id] = makeCharacter(
      data.color || "#54a8ff",
      data
    );

    playerMeshes[id].position.set(
      data.x ?? 0,
      data.y ?? 0,
      data.z ?? 0
    );

    scene.add(playerMeshes[id]);
  }

  const mesh = playerMeshes[id];

  mesh.userData.targetPosition.set(
    data.x ?? 0,
    data.y ?? 0,
    data.z ?? 0
  );

  mesh.userData.targetRotation = data.rot || 0;
  mesh.userData.walking = Boolean(data.moving);

  updateCharacterLabel(mesh, data);

  if ((data.hp ?? 100) <= 0) {
    knockOutCharacter(mesh);
  } else if (mesh.userData.knockedOut) {
    wakeUpCharacter(mesh, data);
  }
}

function updateAllRemotePlayers() {
  if (!scene) return;

  Object.keys(players).forEach(id => {
    updateRemotePlayer(id);
  });

  Object.keys(playerMeshes).forEach(id => {
    if (!players[id]) {
      scene.remove(playerMeshes[id]);
      delete playerMeshes[id];
    }
  });
}

// ======================================
// MAKE CAR
// ======================================

function makeCar(color) {
  const car = new THREE.Group();

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(2.1, 0.65, 4),
    new THREE.MeshLambertMaterial({ color })
  );

  body.position.y = 0.65;

  car.add(body);

  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(1.55, 0.7, 1.8),
    new THREE.MeshLambertMaterial({ color: 0x202b38 })
  );

  cabin.position.set(0, 1.25, -0.15);

  car.add(cabin);

  const wheelMaterial = new THREE.MeshLambertMaterial({
    color: 0x111111
  });

  const positions = [
    [-1, 0.35, -1.25],
    [1, 0.35, -1.25],
    [-1, 0.35, 1.25],
    [1, 0.35, 1.25]
  ];

  positions.forEach(pos => {
    const wheel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.38, 0.38, 0.22, 10),
      wheelMaterial
    );

    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(...pos);

    car.add(wheel);
  });

  return car;
}

// ======================================
// VEHICLES
// ======================================

function createVehicles() {
  vehicleMeshes["jdm-1"] = makeCar(0xd62828);
  vehicleMeshes["jdm-2"] = makeCar(0x246bce);

  scene.add(vehicleMeshes["jdm-1"]);
  scene.add(vehicleMeshes["jdm-2"]);

  updateAllVehicles();
}

function updateVehicleMesh(id) {
  if (!scene) return;

  const data = vehicles[id];
  if (!data) return;

  if (!vehicleMeshes[id]) {
    vehicleMeshes[id] = makeCar(0xd62828);
    scene.add(vehicleMeshes[id]);
  }

  const mesh = vehicleMeshes[id];

  mesh.position.set(
    data.x ?? 0,
    data.y ?? 0,
    data.z ?? 0
  );

  mesh.rotation.y = data.rot || 0;
}

function updateAllVehicles() {
  if (!scene) return;

  Object.keys(vehicles).forEach(id => {
    updateVehicleMesh(id);
  });
}

// ======================================
// JOYSTICK
// ======================================

function setupJoystick() {
  const base = $("joystick");
  const knob = $("joystickKnob");

  function reset(event) {
    if (
      event &&
      event.pointerId !== joystickPointer
    ) return;

    moveX = 0;
    moveY = 0;
    joystickPointer = null;

    knob.style.transform = "translate(-50%, -50%)";
  }

  function move(event) {
    const rect = base.getBoundingClientRect();

    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    let dx = event.clientX - centerX;
    let dy = event.clientY - centerY;

    const max = rect.width * 0.32;
    const distance = Math.hypot(dx, dy);

    if (distance > max) {
      dx = dx / distance * max;
      dy = dy / distance * max;
    }

    moveX = dx / max;
    moveY = dy / max;

    knob.style.transform =
      `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  }

  base.addEventListener("pointerdown", event => {
    if (layoutEditing) return;
    if (localPlayer?.userData.knockedOut) return;
    if (joystickPointer !== null) return;

    event.preventDefault();
    event.stopPropagation();

    joystickPointer = event.pointerId;

    base.setPointerCapture(event.pointerId);

    move(event);
  });

  base.addEventListener("pointermove", event => {
    if (event.pointerId !== joystickPointer) return;

    event.preventDefault();

    move(event);
  });

  base.addEventListener("pointerup", reset);
  base.addEventListener("pointercancel", reset);
}

// ======================================
// CAMERA
// ======================================

function setupCamera() {
  const canvas = renderer.domElement;

  canvas.addEventListener("pointerdown", event => {
    if (layoutEditing) return;

    if (
      event.target.closest("#controls") ||
      event.target.closest("#interaction") ||
      event.target.closest("#gameActions") ||
      event.target.closest("#controlSettings") ||
      event.target.closest("#chatPanel") ||
      event.target.closest("#chatToggle")
    ) return;

    if (cameraPointerId !== null) return;

    cameraPointerId = event.pointerId;
    cameraDragging = true;

    lastCameraX = event.clientX;
    lastCameraY = event.clientY;

    try {
      canvas.setPointerCapture(event.pointerId);
    } catch (error) {}
  });

  window.addEventListener("pointermove", event => {
    if (!cameraDragging) return;
    if (event.pointerId !== cameraPointerId) return;

    const dx = event.clientX - lastCameraX;
    const dy = event.clientY - lastCameraY;

    lastCameraX = event.clientX;
    lastCameraY = event.clientY;

    cameraAngle -= dx * 0.006;

    cameraDistance = THREE.MathUtils.clamp(
      cameraDistance + dy * 0.025,
      5,
      13
    );
  });

  function stopCamera(event) {
    if (event.pointerId !== cameraPointerId) return;

    cameraDragging = false;
    cameraPointerId = null;
  }

  window.addEventListener("pointerup", stopCamera);
  window.addEventListener("pointercancel", stopCamera);
}

// ======================================
// RUN BUTTON
// ======================================

function setupRunButton() {
  const button = $("runButton");

  button.addEventListener("pointerdown", event => {
    if (layoutEditing) return;
    if (localPlayer?.userData.knockedOut) return;

    event.preventDefault();
    event.stopPropagation();

    running = true;
  });

  button.addEventListener("pointerup", () => {
    running = false;
  });

  button.addEventListener("pointercancel", () => {
    running = false;
  });

  button.addEventListener("pointerleave", () => {
    running = false;
  });
}

// ======================================
// JUMP AND PUNCH BUTTONS
// ======================================

function setupGameActions() {
  gameActions = document.createElement("div");

  gameActions.id = "gameActions";

  Object.assign(gameActions.style, {
    position: "fixed",
    right: "18px",
    bottom: "25px",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    zIndex: "20",
    pointerEvents: "auto",
    touchAction: "none"
  });

  function makeButton(text, color, id) {
    const button = document.createElement("button");

    button.id = id;
    button.textContent = text;

    Object.assign(button.style, {
      width: "76px",
      height: "64px",
      border: "2px solid rgba(255,255,255,.6)",
      borderRadius: "18px",
      background: color,
      color: "white",
      fontWeight: "bold",
      fontSize: "13px",
      boxShadow: "0 4px 12px rgba(0,0,0,.35)",
      touchAction: "none"
    });

    gameActions.appendChild(button);

    return button;
  }

  const jumpButton = makeButton(
    "LOMPAT",
    "#1685d8",
    "jumpButton"
  );

  const punchButton = makeButton(
    "PUKUL",
    "#dc4141",
    "punchButton"
  );

  jumpButton.addEventListener("pointerdown", event => {
    event.preventDefault();
    event.stopPropagation();

    if (layoutEditing) return;
    if (!localPlayer || localPlayer.userData.knockedOut) return;
    if (currentVehicle || isJumping) return;

    isJumping = true;
    jumpVelocity = JUMP_POWER;
  });

  punchButton.addEventListener("pointerdown", event => {
    event.preventDefault();
    event.stopPropagation();

    if (layoutEditing) return;

    punchPlayer();
  });

  game.appendChild(gameActions);
}

// ======================================
// PUNCH SYSTEM
// ======================================

function punchPlayer() {
  if (!socket.connected || !localPlayer) return;
  if (localPlayer.userData.knockedOut) return;
  if (currentVehicle || punchCooldown) return;

  punchCooldown = true;

  if (
    Math.abs(moveX) < 0.05 &&
    Math.abs(moveY) < 0.05
  ) {
    localPlayer.rotation.y = Math.atan2(
      -Math.sin(cameraAngle),
      -Math.cos(cameraAngle)
    );
  }

  localPlayer.userData.punch = PUNCH_DURATION;

  socket.emit("worldUpdate", {
    x: localPlayer.position.x,
    y: localPlayer.position.y,
    z: localPlayer.position.z,
    rot: localPlayer.rotation.y,
    moving: false,
    jumping: false,
    vehicle: null
  });

  socket.emit("punch");

  setTimeout(() => {
    punchCooldown = false;
  }, 650);
}

// ======================================
// CONTROL SETTINGS
// ======================================

function setupControlSettings() {
  const settingsButton = document.createElement("button");

  settingsButton.id = "openControlSettings";
  settingsButton.textContent = "⚙ KONTROL";

  Object.assign(settingsButton.style, {
    position: "fixed",
    top: "12px",
    right: "12px",
    zIndex: "40",
    padding: "10px 14px",
    border: "1px solid rgba(255,255,255,.5)",
    borderRadius: "12px",
    background: "rgba(15,25,40,.9)",
    color: "white",
    fontWeight: "bold",
    fontSize: "12px",
    touchAction: "manipulation"
  });

  game.appendChild(settingsButton);

  layoutPanel = document.createElement("div");

  layoutPanel.id = "controlSettings";

  Object.assign(layoutPanel.style, {
    position: "fixed",
    top: "50%",
    left: "50%",
    transform: "translate(-50%,-50%)",
    width: "min(330px,90vw)",
    padding: "18px",
    background: "rgba(15,25,40,.97)",
    color: "white",
    border: "1px solid rgba(255,255,255,.25)",
    borderRadius: "16px",
    zIndex: "100",
    display: "none",
    fontFamily: "Arial,sans-serif",
    boxShadow: "0 10px 35px rgba(0,0,0,.5)"
  });

  layoutPanel.innerHTML = `
    <div style="font-size:18px;font-weight:bold;margin-bottom:12px">
      Pengaturan Kontrol
    </div>

    <div style="font-size:12px;color:#cbd5e1;margin-bottom:14px">
      Aktifkan mode edit, lalu geser tombol langsung di layar.
    </div>

    <button id="editControlLayout" style="
      width:100%;padding:12px;border:0;border-radius:10px;
      background:#1685d8;color:white;font-weight:bold;margin-bottom:9px">
      MULAI ATUR POSISI
    </button>

    <label style="font-size:13px">Ukuran kontrol</label>

    <input id="controlScale" type="range"
      min="0.7" max="1.5" step="0.05" value="1"
      style="width:100%;margin:10px 0 15px">

    <label style="font-size:13px">Transparansi kontrol</label>

    <input id="controlOpacity" type="range"
      min="0.3" max="1" step="0.05" value="1"
      style="width:100%;margin:10px 0 15px">

    <button id="saveControlLayout" style="
      width:100%;padding:11px;border:0;border-radius:10px;
      background:#20a464;color:white;font-weight:bold;margin-bottom:8px">
      SIMPAN
    </button>

    <button id="resetControlLayout" style="
      width:100%;padding:11px;border:0;border-radius:10px;
      background:#526174;color:white;font-weight:bold;margin-bottom:8px">
      RESET POSISI
    </button>

    <button id="closeControlSettings" style="
      width:100%;padding:11px;border:0;border-radius:10px;
      background:#dc4141;color:white;font-weight:bold">
      TUTUP
    </button>
  `;

  game.appendChild(layoutPanel);

  settingsButton.addEventListener("click", () => {
    layoutPanel.style.display = "block";

    layoutEditing = false;

    updateEditButton();
  });

  $("closeControlSettings").addEventListener("click", () => {
    layoutPanel.style.display = "none";

    setLayoutEditing(false);
  });

  $("editControlLayout").addEventListener("click", () => {
    setLayoutEditing(!layoutEditing);
  });

  $("saveControlLayout").addEventListener("click", () => {
    saveControlLayout();
    showMessage("Layout kontrol tersimpan!");
  });

  $("resetControlLayout").addEventListener("click", () => {
    localStorage.removeItem(LAYOUT_KEY);

    resetControlLayout();

    showMessage("Layout dikembalikan!");
  });

  $("controlScale").addEventListener("input", event => {
    applyControlScale(Number(event.target.value));
  });

  $("controlOpacity").addEventListener("input", event => {
    applyControlOpacity(Number(event.target.value));
  });
}

function getLayoutElements() {
  return [
    $("joystick"),
    $("runButton"),
    gameActions,
    $("interaction")
  ].filter(Boolean);
}

function updateEditButton() {
  const button = $("editControlLayout");
  if (!button) return;

  button.textContent = layoutEditing
    ? "SELESAI ATUR POSISI"
    : "MULAI ATUR POSISI";
}

function setLayoutEditing(enabled) {
  layoutEditing = enabled;

  updateEditButton();

  getLayoutElements().forEach(element => {
    element.style.outline = enabled
      ? "2px dashed #ffd34e"
      : "none";

    element.style.cursor = enabled ? "move" : "default";
    element.style.touchAction = "none";
  });

  if (enabled) {
    showMessage("Geser kontrol ke posisi yang kamu mau.");
  } else {
    moveX = 0;
    moveY = 0;
    running = false;
    joystickPointer = null;

    const knob = $("joystickKnob");

    if (knob) {
      knob.style.transform = "translate(-50%, -50%)";
    }
  }
}

function makeDraggable(element) {
  if (!element || element.dataset.dragReady) return;

  element.dataset.dragReady = "true";

  element.addEventListener("pointerdown", event => {
    if (!layoutEditing) return;

    event.preventDefault();
    event.stopPropagation();

    const rect = element.getBoundingClientRect();

    layoutDrag = {
      element,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      left: rect.left,
      top: rect.top
    };

    element.style.position = "fixed";
    element.style.left = rect.left + "px";
    element.style.top = rect.top + "px";
    element.style.right = "auto";
    element.style.bottom = "auto";

    try {
      element.setPointerCapture(event.pointerId);
    } catch (error) {}
  });

  element.addEventListener("pointermove", event => {
    if (!layoutDrag) return;
    if (layoutDrag.element !== element) return;
    if (event.pointerId !== layoutDrag.pointerId) return;

    event.preventDefault();

    const dx = event.clientX - layoutDrag.startX;
    const dy = event.clientY - layoutDrag.startY;

    const maxLeft = window.innerWidth - element.offsetWidth;
    const maxTop = window.innerHeight - element.offsetHeight;

    const left = THREE.MathUtils.clamp(
      layoutDrag.left + dx,
      0,
      Math.max(0, maxLeft)
    );

    const top = THREE.MathUtils.clamp(
      layoutDrag.top + dy,
      0,
      Math.max(0, maxTop)
    );

    element.style.left = left + "px";
    element.style.top = top + "px";
  });

  function stopDrag(event) {
    if (!layoutDrag) return;
    if (layoutDrag.element !== element) return;
    if (event.pointerId !== layoutDrag.pointerId) return;

    layoutDrag = null;

    saveControlLayout();
  }

  element.addEventListener("pointerup", stopDrag);
  element.addEventListener("pointercancel", stopDrag);
}

function attachLayoutDragging() {
  getLayoutElements().forEach(makeDraggable);
}

function saveControlLayout() {
  const data = {};

  getLayoutElements().forEach(element => {
    const rect = element.getBoundingClientRect();

    data[element.id] = {
      left: rect.left,
      top: rect.top
    };
  });

  data.scale = Number($("controlScale")?.value || 1);
  data.opacity = Number($("controlOpacity")?.value || 1);

  localStorage.setItem(LAYOUT_KEY, JSON.stringify(data));
}

function loadControlLayout() {
  attachLayoutDragging();

  const saved = localStorage.getItem(LAYOUT_KEY);

  if (!saved) return;

  try {
    const data = JSON.parse(saved);

    getLayoutElements().forEach(element => {
      const position = data[element.id];

      if (!position) return;

      element.style.position = "fixed";
      element.style.left = position.left + "px";
      element.style.top = position.top + "px";
      element.style.right = "auto";
      element.style.bottom = "auto";
    });

    if (data.scale) {
      $("controlScale").value = data.scale;
      applyControlScale(data.scale);
    }

    if (data.opacity) {
      $("controlOpacity").value = data.opacity;
      applyControlOpacity(data.opacity);
    }
  } catch (error) {
    console.warn("Layout tidak bisa dimuat:", error);
  }
}

function applyControlScale(scale) {
  getLayoutElements().forEach(element => {
    element.style.transform = `scale(${scale})`;
    element.style.transformOrigin = "center";
  });
}

function applyControlOpacity(opacity) {
  getLayoutElements().forEach(element => {
    element.style.opacity = String(opacity);
  });
}

function resetControlLayout() {
  getLayoutElements().forEach(element => {
    element.style.position = "";
    element.style.left = "";
    element.style.top = "";
    element.style.right = "";
    element.style.bottom = "";
    element.style.transform = "";
    element.style.transformOrigin = "";
    element.style.opacity = "1";
  });

  $("controlScale").value = "1";
  $("controlOpacity").value = "1";

  applyControlScale(1);
  applyControlOpacity(1);

  saveControlLayout();
}

// ======================================
// INTERACTION MOBIL
// ======================================

$("interactButton").addEventListener("click", () => {
  if (layoutEditing) return;
  if (!socket.connected || !localPlayer) return;
  if (localPlayer.userData.knockedOut) return;

  if (currentVehicle) {
    exitVehicle();
    return;
  }

  let nearest = null;
  let nearestDistance = Infinity;

  Object.keys(vehicleMeshes).forEach(id => {
    const car = vehicleMeshes[id];

    const distance = localPlayer.position.distanceTo(
      car.position
    );

    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = id;
    }
  });

  if (!nearest || nearestDistance > 6) {
    showMessage("Dekati mobil terlebih dahulu.");
    return;
  }

  socket.emit("enterVehicle", nearest, result => {
    if (!result || !result.ok) {
      showMessage(
        result?.error || "Tidak bisa masuk mobil."
      );

      return;
    }

    currentVehicle = nearest;

    showMessage("Berhasil masuk mobil!");

    if (result.vehicle) {
      vehicles[nearest] = result.vehicle;
      updateVehicleMesh(nearest);
    }

    localPlayer.visible = false;
  });
});

function exitVehicle() {
  if (!currentVehicle) return;

  socket.emit("leaveVehicle", result => {
    if (!result || !result.ok) {
      showMessage("Gagal keluar dari mobil.");
      return;
    }

    currentVehicle = null;
    localPlayer.visible = true;

    localPlayer.position.set(
      result.x,
      result.y,
      result.z
    );

    showMessage("Kamu keluar dari mobil.");
  });
}

// ======================================
// EXIT BUTTON
// ======================================

$("exitButton").addEventListener("click", () => {
  if (localPlayer?.userData.knockedOut) return;

  if (currentVehicle) {
    exitVehicle();
  } else {
    showMessage("Kamu sedang berjalan.");
  }
});

// ======================================
// UPDATE INTERACTION
// ======================================

function updateInteraction() {
  const button = $("interactButton");

  if (!localPlayer || localPlayer.userData.knockedOut) {
    button.style.display = "none";
    return;
  }

  if (currentVehicle) {
    button.style.display = "block";
    button.textContent = "KELUAR MOBIL";
    return;
  }

  let nearest = Infinity;

  Object.values(vehicleMeshes).forEach(car => {
    nearest = Math.min(
      nearest,
      localPlayer.position.distanceTo(car.position)
    );
  });

  if (nearest < 6) {
    button.style.display = "block";
    button.textContent = "MASUK MOBIL";
  } else {
    button.style.display = "none";
  }
}

// ======================================
// MOVEMENT
// ======================================

function updateMovement(delta) {
  if (!localPlayer) return;
  if (localPlayer.userData.knockedOut) return;

  const x = moveX;
  const y = -moveY;

  const speed = running ? RUN_SPEED : SPEED;

  const forward = new THREE.Vector3(
    -Math.sin(cameraAngle),
    0,
    -Math.cos(cameraAngle)
  );

  const right = new THREE.Vector3(
    Math.cos(cameraAngle),
    0,
    -Math.sin(cameraAngle)
  );

  const direction = new THREE.Vector3();

  direction.addScaledVector(forward, y);
  direction.addScaledVector(right, x);

  if (direction.lengthSq() <= 0) return;

  direction.normalize();

  const target = currentVehicle
    ? vehicleMeshes[currentVehicle]
    : localPlayer;

  if (!target) return;

  const radius = currentVehicle
    ? CAR_RADIUS
    : PLAYER_RADIUS;

  const nextX = target.position.x + direction.x * speed * delta;
  const nextZ = target.position.z + direction.z * speed * delta;

  const worldPosition = resolveWorldCollision(
    { x: nextX, z: nextZ },
    radius,
    currentVehicle
  );

  let finalX = worldPosition.x;
  let finalZ = worldPosition.z;

  // Hanya pemain berjalan yang bertabrakan dengan pemain lain.
  if (!currentVehicle) {
    const playerPosition = resolvePlayerCollision({
      x: finalX,
      z: finalZ
    });

    finalX = playerPosition.x;
    finalZ = playerPosition.z;
  }

  target.position.x = finalX;
  target.position.z = finalZ;

  target.rotation.y = Math.atan2(
    direction.x,
    direction.z
  );
}

// ======================================
// JUMP PHYSICS
// ======================================

function updateJump(delta) {
  if (!localPlayer || currentVehicle) return;
  if (localPlayer.userData.knockedOut) return;
  if (!isJumping) return;

  localPlayer.position.y += jumpVelocity * delta;

  jumpVelocity -= GRAVITY * delta;

  if (localPlayer.position.y <= 0) {
    localPlayer.position.y = 0;
    jumpVelocity = 0;
    isJumping = false;
  }
}

// ======================================
// CHARACTER ANIMATION
// ======================================

function updateCharacterAnimations(delta) {
  if (!localPlayer) return;

  const time = clock.elapsedTime;

  function animateCharacter(mesh, moving) {
    if (!mesh?.userData) return;

    const data = mesh.userData;

    const targetKO = data.knockedOut ? 1 : 0;

    data.koProgress = THREE.MathUtils.damp(
      data.koProgress || 0,
      targetKO,
      8,
      delta
    );

    const ko = data.koProgress;

    mesh.rotation.x = THREE.MathUtils.lerp(
      mesh.rotation.x,
      Math.PI / 2 * ko,
      Math.min(1, delta * 10)
    );

    mesh.position.y = THREE.MathUtils.lerp(
      mesh.position.y,
      data.knockedOut ? 0.22 : 0,
      Math.min(1, delta * 10)
    );

    if (data.knockedOut || ko > 0.05) {
      data.leftArm.rotation.x = 0;
      data.rightArm.rotation.x = 0;

      data.leftLeg.rotation.x = 0;
      data.rightLeg.rotation.x = 0;

      data.leftArm.rotation.z = -0.3;
      data.rightArm.rotation.z = 0.3;

      data.label.visible = false;
      data.punch = 0;

      mesh.rotation.z = 0;

      return;
    }

    data.label.visible = true;

    const walk = moving
      ? Math.sin(time * 11) * 0.65
      : 0;

    data.leftLeg.rotation.x = walk;
    data.rightLeg.rotation.x = -walk;

    if (data.punch > 0) {
      data.punch = Math.max(0, data.punch - delta);

      const progress = 1 - data.punch / PUNCH_DURATION;

      let power;

      if (progress < 0.35) {
        power = progress / 0.35;
      } else {
        power = 1 - ((progress - 0.35) / 0.65);
      }

      power = THREE.MathUtils.clamp(power, 0, 1);

      data.rightArm.rotation.x = -1.45 * power;
      data.rightArm.rotation.z = -0.12 * power;

      mesh.rotation.z = -0.06 * power;
    } else {
      data.rightArm.rotation.x = -walk;
      data.rightArm.rotation.z = 0;

      mesh.rotation.z = 0;
    }

    data.leftArm.rotation.x = -walk;
    data.leftArm.rotation.z = 0;
  }

  animateCharacter(
    localPlayer,
    Math.abs(moveX) > 0.05 ||
    Math.abs(moveY) > 0.05
  );

  Object.values(playerMeshes).forEach(mesh => {
    animateCharacter(mesh, mesh.userData.walking);
  });
}

// ======================================
// REMOTE VISUALS
// ======================================

function updateRemoteVisuals(delta) {
  Object.values(playerMeshes).forEach(mesh => {
    const data = mesh.userData;

    mesh.position.lerp(
      data.targetPosition,
      Math.min(1, delta * 12)
    );

    let difference =
      data.targetRotation - mesh.rotation.y;

    difference = Math.atan2(
      Math.sin(difference),
      Math.cos(difference)
    );

    mesh.rotation.y +=
      difference * Math.min(1, delta * 12);
  });
}

// ======================================
// SEND WORLD UPDATE
// ======================================

function sendWorldUpdate() {
  if (!socket.connected || !localPlayer) return;
  if (localPlayer.userData.knockedOut) return;

  const now = Date.now();

  if (now - lastNetworkUpdate < 80) return;

  lastNetworkUpdate = now;

  const target = currentVehicle
    ? vehicleMeshes[currentVehicle]
    : localPlayer;

  if (!target) return;

  socket.emit("worldUpdate", {
    x: target.position.x,
    y: target.position.y,
    z: target.position.z,
    rot: target.rotation.y,

    moving:
      Math.abs(moveX) > 0.05 ||
      Math.abs(moveY) > 0.05,

    jumping: isJumping,
    vehicle: currentVehicle
  });
}

// ======================================
// CAMERA UPDATE
// ======================================

function updateCamera() {
  const target = currentVehicle
    ? vehicleMeshes[currentVehicle]
    : localPlayer;

  if (!target) return;

  const offset = new THREE.Vector3(
    Math.sin(cameraAngle) * cameraDistance,
    5,
    Math.cos(cameraAngle) * cameraDistance
  );

  const desiredPosition = target.position
    .clone()
    .add(offset);

  camera.position.lerp(desiredPosition, 0.12);

  const lookTarget = target.position.clone();

  lookTarget.y += 1.2;

  camera.lookAt(lookTarget);
}

// ======================================
// RESIZE
// ======================================

function resizeWorld() {
  if (!camera || !renderer) return;

  camera.aspect = window.innerWidth / window.innerHeight;

  camera.updateProjectionMatrix();

  renderer.setSize(
    window.innerWidth,
    window.innerHeight
  );
}

// ======================================
// GAME LOOP
// ======================================

function animate() {
  requestAnimationFrame(animate);

  if (!renderer || !scene || !camera) return;

  const delta = Math.min(clock.getDelta(), 0.05);

  updateMovement(delta);
  updateJump(delta);

  updateRemoteVisuals(delta);
  updateCharacterAnimations(delta);

  if (localPlayer && players[myId]) {
    updateCharacterLabel(
      localPlayer,
      players[myId]
    );
  }

  updateCamera();
  updateInteraction();
  sendWorldUpdate();

  renderer.render(scene, camera);
}

// ======================================
// GAME JS SELESAI
// ======================================

console.log("MOUNTAIN CITY GAME JS BERHASIL DIMUAT");
