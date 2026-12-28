import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";
import { io } from "https://cdn.socket.io/4.8.1/socket.io.esm.min.js";

/* =================================
   MOUNTAIN CITY ONLINE
   Full game.js
================================= */

const $ = id => document.getElementById(id);

const menu = $("menu");
const lobby = $("lobby");
const game = $("game");

let socket = null;
let roomCode = "";
let myId = null;
let worldStarted = false;

let scene, camera, renderer, clock;
let character;
let currentVehicle = null;

let players = {};
let playerObjects = {};
let vehicles = {};
let vehicleObjects = {};

let cameraYaw = 0;
let cameraPitch = 0.25;
let cameraDistance = 7;

let lastNetworkUpdate = 0;
let lastFrame = 0;

const movement = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  run: false,
  jump: false
};

const joystickState = {
  active: false,
  pointerId: null,
  x: 0,
  y: 0
};

const playerState = {
  x: 0,
  y: 0,
  z: 5,
  rot: 0,
  speed: 0
};

/* =================================
   SCREEN
================================= */

function showScreen(screen) {
  menu?.classList.add("hidden");
  lobby?.classList.add("hidden");
  game?.classList.add("hidden");

  screen?.classList.remove("hidden");
}

function setStatus(message) {
  const status = $("menuStatus");
  if (status) status.textContent = message;
}

/* =================================
   SOCKET CONNECTION
================================= */

function connectServer() {
  return new Promise((resolve, reject) => {
    if (socket?.connected) {
      myId = socket.id;
      resolve();
      return;
    }

    if (socket) {
      socket.disconnect();
      socket = null;
    }

    socket = io(window.SERVER_URL, {
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: 5,
      timeout: 15000
    });

    socket.once("connect", () => {
      myId = socket.id;
      console.log("Server terhubung:", myId);
      resolve();
    });

    socket.once("connect_error", error => {
      console.error("Socket error:", error);
      reject(error);
    });

    socket.on("roomUpdate", data => {
      handleRoomUpdate(data);
    });

    socket.on("worldUpdate", data => {
      handleWorldUpdate(data);
    });

    socket.on("vehicleUpdate", data => {
      handleVehicleUpdate(data);
    });

    socket.on("disconnect", () => {
      console.log("Koneksi server terputus");
    });
  });
}

/* =================================
   CREATE ROOM
================================= */

async function createRoom() {
  const button = $("createRoom");
  if (button) button.disabled = true;

  setStatus("Menghubungkan ke server...");

  try {
    await connectServer();

    const name = $("playerName")?.value.trim() || "Player";

    socket.emit("createRoom", {
      name,
      color: "#ff4444"
    }, result => {
      if (!result?.ok) {
        setStatus("Gagal membuat dunia. Coba lagi.");
        if (button) button.disabled = false;
        return;
      }

      roomCode = result.code;
      console.log("Room dibuat:", roomCode);

      showLobby();
      if (button) button.disabled = false;
    });

  } catch (error) {
    console.error(error);
    setStatus("Tidak dapat terhubung ke server.");
    if (button) button.disabled = false;
  }
}

/* =================================
   JOIN ROOM
================================= */

async function joinRoom() {
  const button = $("joinRoom");
  if (button) button.disabled = true;

  try {
    await connectServer();

    const name = $("playerName")?.value.trim() || "Player";
    const code = $("roomCode")?.value.trim().toUpperCase();

    if (!code) {
      setStatus("Masukkan kode dunia terlebih dahulu.");
      if (button) button.disabled = false;
      return;
    }

    setStatus("Mencari dunia...");

    socket.emit("joinRoom", {
      code,
      name,
      color: "#4488ff"
    }, result => {
      if (!result?.ok) {
        setStatus("Dunia tidak ditemukan atau sudah penuh.");
        if (button) button.disabled = false;
        return;
      }

      roomCode = code;
      showLobby();

      if (button) button.disabled = false;
    });

  } catch (error) {
    console.error(error);
    setStatus("Koneksi server gagal.");
    if (button) button.disabled = false;
  }
}

/* =================================
   LOBBY
================================= */

function showLobby() {
  showScreen(lobby);

  if ($("roomCodeDisplay")) {
    $("roomCodeDisplay").textContent = roomCode;
  }

  if ($("playerCount")) {
    $("playerCount").textContent = "1/10";
  }

  if ($("playerList")) {
    $("playerList").innerHTML = "<p>Menunggu pemain...</p>";
  }
}

function handleRoomUpdate(data) {
  if (!data) return;

  const rawPlayers = data.players || data;

  const list = Array.isArray(rawPlayers)
    ? rawPlayers
    : Object.values(rawPlayers || {});

  if ($("playerCount") && lobby && !lobby.classList.contains("hidden")) {
    $("playerCount").textContent = `${list.length}/10`;
  }

  if ($("playerList") && lobby && !lobby.classList.contains("hidden")) {
    $("playerList").innerHTML = "";

    list.forEach(player => {
      if (!player) return;

      const item = document.createElement("div");
      item.className = "player-item";
      item.textContent = player.name || "Player";

      $("playerList").appendChild(item);
    });
  }

  if (data.vehicles) {
    Object.values(data.vehicles).forEach(vehicle => {
      if (vehicle?.id) {
        vehicles[vehicle.id] = vehicle;
      }
    });
  }

  if (worldStarted) {
    syncVehicles();
  }
}

/* =================================
   LEAVE LOBBY
================================= */

function leaveLobby() {
  if (socket && roomCode) {
    socket.emit("leaveRoom", roomCode);
  }

  roomCode = "";
  players = {};

  showScreen(menu);
}

/* =================================
   WORLD
================================= */

function enterWorld() {
  showScreen(game);

  if (!worldStarted) {
    createWorld();
    worldStarted = true;
  }

  if (renderer) {
    renderer.setSize(window.innerWidth, window.innerHeight);
  }
}

function createWorld() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87ceeb);
  scene.fog = new THREE.Fog(0x87ceeb, 70, 260);

  camera = new THREE.PerspectiveCamera(
    70,
    window.innerWidth / window.innerHeight,
    0.1,
    600
  );

  renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: "high-performance"
  });

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.domElement.style.position = "absolute";
  renderer.domElement.style.inset = "0";
  renderer.domElement.style.zIndex = "0";
  renderer.domElement.style.touchAction = "none";

  game.appendChild(renderer.domElement);

  clock = new THREE.Clock();

  createLighting();
  createTerrain();
  createRoad();
  createCity();
  createCars();
  createCharacter();

  camera.position.set(0, 5, 12);

  setupCameraControls();
  animate();

  console.log("Mountain City world loaded");
}

/* =================================
   LIGHTING
================================= */

function createLighting() {
  const ambient = new THREE.AmbientLight(0xffffff, 1.3);
  scene.add(ambient);

  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.position.set(50, 80, 30);
  scene.add(sun);
}

/* =================================
   TERRAIN
================================= */

function createTerrain() {
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(600, 600),
    new THREE.MeshStandardMaterial({
      color: 0x438b45,
      roughness: 1
    })
  );

  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.05;
  scene.add(ground);

  const mountainMaterial = new THREE.MeshStandardMaterial({
    color: 0x687b62,
    roughness: 1
  });

  for (let i = 0; i < 12; i++) {
    const mountain = new THREE.Mesh(
      new THREE.ConeGeometry(
        18 + Math.random() * 18,
        30 + Math.random() * 35,
        5
      ),
      mountainMaterial
    );

    mountain.position.set(
      (Math.random() - 0.5) * 300,
      10,
      -100 - Math.random() * 160
    );

    scene.add(mountain);
  }
}

/* =================================
   ROAD
================================= */

function createRoad() {
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 500),
    new THREE.MeshStandardMaterial({ color: 0x292d32 })
  );

  road.rotation.x = -Math.PI / 2;
  road.position.y = 0.01;
  scene.add(road);

  const lineMaterial = new THREE.MeshBasicMaterial({
    color: 0xf4e8a0
  });

  for (let z = -240; z < 250; z += 8) {
    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(0.25, 4),
      lineMaterial
    );

    line.rotation.x = -Math.PI / 2;
    line.position.set(0, 0.03, z);
    scene.add(line);
  }
}

/* =================================
   CITY BUILDINGS
================================= */

function createCity() {
  const buildingColors = [
    0xc7b49a,
    0xb4c4cc,
    0xd3c6a9,
    0x8b9caa,
    0xd0d0c0
  ];

  for (let i = 0; i < 45; i++) {
    const width = 5 + Math.random() * 7;
    const height = 5 + Math.random() * 18;
    const depth = 5 + Math.random() * 8;

    const building = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      new THREE.MeshStandardMaterial({
        color: buildingColors[
          Math.floor(Math.random() * buildingColors.length)
        ]
      })
    );

    const side = Math.random() > 0.5 ? 1 : -1;

    building.position.set(
      side * (13 + Math.random() * 25),
      height / 2,
      (Math.random() - 0.5) * 220
    );

    scene.add(building);
  }
}

/* =================================
   CHARACTER
================================= */

function createCharacterMesh(color = 0xff3333) {
  const group = new THREE.Group();

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.8, 1.1, 0.45),
    new THREE.MeshStandardMaterial({ color })
  );

  body.position.y = 1.05;
  group.add(body);

  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 16, 16),
    new THREE.MeshStandardMaterial({ color: 0xffc69a })
  );

  head.position.y = 1.85;
  group.add(head);

  const legMaterial = new THREE.MeshStandardMaterial({
    color: 0x26344c
  });

  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(
      new THREE.BoxGeometry(0.25, 0.65, 0.3),
      legMaterial
    );

    leg.position.set(side * 0.2, 0.35, 0);
    group.add(leg);
  }

  return group;
}

function createCharacter() {
  character = createCharacterMesh(0xff3333);
  character.position.set(
    playerState.x,
    playerState.y,
    playerState.z
  );

  scene.add(character);
}

/* =================================
   CARS
================================= */

function createCar(id, x, z, color) {
  const group = new THREE.Group();

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(2.1, 0.65, 4.1),
    new THREE.MeshStandardMaterial({
      color,
      metalness: 0.35,
      roughness: 0.4
    })
  );

  body.position.y = 0.75;
  group.add(body);

  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(1.65, 0.7, 1.8),
    new THREE.MeshStandardMaterial({
      color: 0x263746,
      metalness: 0.2,
      roughness: 0.3
    })
  );

  cabin.position.set(0, 1.35, -0.25);
  group.add(cabin);

  const wheelMaterial = new THREE.MeshStandardMaterial({
    color: 0x151515
  });

  for (const wx of [-1, 1]) {
    for (const wz of [-1.35, 1.35]) {
      const wheel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.42, 0.25, 16),
        wheelMaterial
      );

      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(wx, 0.42, wz);
      group.add(wheel);
    }
  }

  group.position.set(x, 0, z);
  scene.add(group);

  vehicleObjects[id] = group;

  vehicles[id] = {
    id,
    x,
    y: 0,
    z,
    rot: 0,
    occupied: false
  };
}

function createCars() {
  createCar("jdm-1", 4, 5, 0xe53935);
  createCar("jdm-2", -4, -15, 0x2475d0);
}

/* =================================
   VEHICLE SYNC
================================= */

function syncVehicles() {
  Object.values(vehicles).forEach(vehicle => {
    const object = vehicleObjects[vehicle.id];

    if (!object) return;

    if (vehicle.id === currentVehicle) return;

    object.position.set(
      vehicle.x || 0,
      vehicle.y || 0,
      vehicle.z || 0
    );

    object.rotation.y = vehicle.rot || 0;
  });
}

function handleVehicleUpdate(data) {
  if (!data) return;

  if (Array.isArray(data)) {
    data.forEach(vehicle => {
      if (vehicle?.id) vehicles[vehicle.id] = vehicle;
    });
  } else if (data.id) {
    vehicles[data.id] = data;
  }

  syncVehicles();
}

/* =================================
   INTERACTION
================================= */

function interact() {
  if (!socket?.connected) return;

  if (currentVehicle) {
    exitVehicle();
    return;
  }

  let nearest = null;
  let nearestDistance = 4;

  Object.values(vehicles).forEach(vehicle => {
    if (vehicle.occupied) return;

    const dx = playerState.x - vehicle.x;
    const dz = playerState.z - vehicle.z;
    const distance = Math.hypot(dx, dz);

    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = vehicle;
    }
  });

  if (!nearest) {
    console.log("Tidak ada mobil di dekat karakter");
    return;
  }

  socket.emit("enterVehicle", nearest.id, result => {
    if (!result?.ok) {
      console.log("Mobil tidak bisa dimasuki");
      return;
    }

    currentVehicle = nearest.id;

    if (character) character.visible = false;

    console.log("Masuk mobil:", currentVehicle);
  });
}

function exitVehicle() {
  if (!socket || !currentVehicle) return;

  socket.emit("leaveVehicle", result => {
    if (!result?.ok) return;

    currentVehicle = null;

    if (character) {
      character.visible = true;

      if (result.x !== undefined) playerState.x = result.x;
      if (result.y !== undefined) playerState.y = result.y;
      if (result.z !== undefined) playerState.z = result.z;

      character.position.set(
        playerState.x,
        playerState.y,
        playerState.z
      );
    }

    console.log("Keluar mobil");
  });
}

/* =================================
   KEYBOARD
================================= */

window.addEventListener("keydown", event => {
  const key = event.key.toLowerCase();

  if (key === "w" || key === "arrowup") movement.forward = true;
  if (key === "s" || key === "arrowdown") movement.backward = true;
  if (key === "a" || key === "arrowleft") movement.left = true;
  if (key === "d" || key === "arrowright") movement.right = true;
  if (key === "shift") movement.run = true;
  if (key === "e") interact();
});

window.addEventListener("keyup", event => {
  const key = event.key.toLowerCase();

  if (key === "w" || key === "arrowup") movement.forward = false;
  if (key === "s" || key === "arrowdown") movement.backward = false;
  if (key === "a" || key === "arrowleft") movement.left = false;
  if (key === "d" || key === "arrowright") movement.right = false;
  if (key === "shift") movement.run = false;
});

/* =================================
   RUN BUTTON
================================= */

const runButton = $("runButton");

if (runButton) {
  runButton.addEventListener("pointerdown", e => {
    e.preventDefault();
    movement.run = true;
  });

  runButton.addEventListener("pointerup", () => {
    movement.run = false;
  });

  runButton.addEventListener("pointercancel", () => {
    movement.run = false;
  });

  runButton.addEventListener("lostpointercapture", () => {
    movement.run = false;
  });
}

/* =================================
   JOYSTICK
================================= */

function setupJoystick() {
  const base = $("joystick");
  const knob = $("joystickKnob");

  if (!base || !knob) {
    console.warn("Elemen joystick tidak ditemukan");
    return;
  }

  base.style.touchAction = "none";
  knob.style.pointerEvents = "none";
  knob.style.willChange = "transform";

  function resetJoystick() {
    joystickState.active = false;
    joystickState.pointerId = null;
    joystickState.x = 0;
    joystickState.y = 0;

    knob.style.transform = "translate3d(0,0,0)";

    movement.forward = false;
    movement.backward = false;
    movement.left = false;
    movement.right = false;
  }

  function updateJoystick(event) {
    const rect = base.getBoundingClientRect();

    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    const radius = Math.max(
      10,
      Math.min(rect.width, rect.height) * 0.32
    );

    let dx = event.clientX - centerX;
    let dy = event.clientY - centerY;

    const distance = Math.hypot(dx, dy);

    if (distance > radius) {
      dx = (dx / distance) * radius;
      dy = (dy / distance) * radius;
    }

    const x = dx / radius;
    const y = dy / radius;

    joystickState.x = Math.abs(x) < 0.12 ? 0 : x;
    joystickState.y = Math.abs(y) < 0.12 ? 0 : y;

    knob.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;

    movement.forward = joystickState.y < -0.18;
    movement.backward = joystickState.y > 0.18;
    movement.left = joystickState.x < -0.18;
    movement.right = joystickState.x > 0.18;
  }

  base.addEventListener("pointerdown", event => {
    if (joystickState.active) return;

    event.preventDefault();

    joystickState.active = true;
    joystickState.pointerId = event.pointerId;

    try {
      base.setPointerCapture(event.pointerId);
    } catch (error) {
      console.warn(error);
    }

    updateJoystick(event);
  });

  base.addEventListener("pointermove", event => {
    if (!joystickState.active) return;
    if (event.pointerId !== joystickState.pointerId) return;

    event.preventDefault();
    updateJoystick(event);
  });

  base.addEventListener("pointerup", event => {
    if (event.pointerId === joystickState.pointerId) {
      resetJoystick();
    }
  });

  base.addEventListener("pointercancel", event => {
    if (event.pointerId === joystickState.pointerId) {
      resetJoystick();
    }
  });

  base.addEventListener("lostpointercapture", resetJoystick);

  window.addEventListener("blur", resetJoystick);

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) resetJoystick();
  });
}

setupJoystick();

/* =================================
   CAMERA TOUCH CONTROL
================================= */

function setupCameraControls() {
  const canvas = renderer.domElement;

  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  canvas.addEventListener("pointerdown", event => {
    if (event.pointerType === "mouse" && event.button !== 0) return;

    dragging = true;
    lastX = event.clientX;
    lastY = event.clientY;

    canvas.setPointerCapture(event.pointerId);
  });

  canvas.addEventListener("pointermove", event => {
    if (!dragging) return;

    const dx = event.clientX - lastX;
    const dy = event.clientY - lastY;

    lastX = event.clientX;
    lastY = event.clientY;

    cameraYaw -= dx * 0.005;
    cameraPitch += dy * 0.003;

    cameraPitch = THREE.MathUtils.clamp(
      cameraPitch,
      -0.1,
      0.9
    );
  });

  function stopCamera() {
    dragging = false;
  }

  canvas.addEventListener("pointerup", stopCamera);
  canvas.addEventListener("pointercancel", stopCamera);
  canvas.addEventListener("lostpointercapture", stopCamera);
}

/* =================================
   WORLD MOVEMENT
================================= */

function updateMovement(delta) {
  let forward = 0;
  let sideways = 0;

  if (movement.forward) forward += 1;
  if (movement.backward) forward -= 1;
  if (movement.right) sideways += 1;
  if (movement.left) sideways -= 1;

  const length = Math.hypot(forward, sideways);

  if (length > 0) {
    forward /= length;
    sideways /= length;
  }

  const speed = movement.run ? 9 : 5;

  if (currentVehicle) {
    update
