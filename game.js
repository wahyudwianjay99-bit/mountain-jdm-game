
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

// ==================================================
// ELEMENT HTML
// ==================================================

const $ = id => document.getElementById(id);

const menu = $("menu");
const lobby = $("lobby");
const game = $("game");
const statusText = $("menuStatus");

let socket = null;
let socketEventsReady = false;
let roomCode = "";
let myId = null;
let inWorld = false;
let worldReady = false;

let scene, camera, renderer, clock;
let playerMesh;

let players = {};
let vehicles = {};
let vehicleMeshes = {};
let remoteMeshes = {};

let currentVehicle = null;

let player = {
  x: 0,
  y: 0,
  z: 5,
  rot: 0,
  moving: false,
  vy: 0,
  grounded: true
};

let cameraYaw = 0;
let cameraPitch = 0.35;

let joystick = { x: 0, y: 0 };
let keys = {};

let carInput = {
  left: false,
  right: false,
  gas: false,
  brake: false
};

let jumpRequested = false;
let lastSend = 0;
let swipePointer = null;

const PLAYER_SPEED = 6;
const RUN_SPEED = 10;
const CAR_SPEED = 19;

const PLAYER_COLOR = 0xffad54;

// ==================================================
// LAYAR DAN STATUS
// ==================================================

function status(message) {
  if (statusText) statusText.textContent = message;
}

function showScreen(screen) {
  menu.classList.add("hidden");
  lobby.classList.add("hidden");
  game.classList.add("hidden");

  screen.classList.remove("hidden");
}

function setButtonLoading(id, loading, text) {
  const button = $(id);
  if (!button) return;

  button.disabled = loading;

  if (text) {
    button.textContent = text;
  }
}

// ==================================================
// KONEKSI SERVER
// ==================================================

function connectServer() {
  return new Promise((resolve, reject) => {
    if (typeof window.io !== "function") {
      reject(new Error("Socket.IO tidak ditemukan."));
      return;
    }

    if (!window.SERVER_URL) {
      reject(new Error("SERVER_URL belum diatur di config.js."));
      return;
    }

    if (socket && socket.connected) {
      myId = socket.id;
      setupSocketEvents();
      resolve();
      return;
    }

    if (socket) {
      socket.disconnect();
    }

    socketEventsReady = false;

    socket = window.io(window.SERVER_URL, {
      transports: ["websocket", "polling"],
      timeout: 15000,
      reconnection: true
    });

    const timeout = setTimeout(() => {
      reject(new Error("Server tidak merespons. Coba lagi."));
      socket.disconnect();
    }, 18000);

    socket.once("connect", () => {
      clearTimeout(timeout);

      myId = socket.id;

      setupSocketEvents();

      resolve();
    });

    socket.once("connect_error", error => {
      clearTimeout(timeout);

      reject(new Error(error.message || "Koneksi server gagal."));
    });
  });
}

function setupSocketEvents() {
  if (!socket || socketEventsReady) return;

  socketEventsReady = true;

  socket.on("roomUpdate", data => {
    if (!data) return;

    players = data.players || {};
    vehicles = data.vehicles || {};

    updateLobby();

    if (inWorld) {
      syncPlayers();
      syncVehicles();

      const me = players[myId];

      if (me) {
        currentVehicle = me.vehicle || null;

        if (!currentVehicle) {
          player.x = Number(me.x) || 0;
          player.y = Number(me.y) || 0;
          player.z = Number(me.z) || 0;
          player.rot = Number(me.rot) || 0;
        }

        updateControlVisibility();
      }
    }
  });

  socket.on("worldUpdate", data => {
    if (!data || data.id === myId) return;

    players[data.id] = {
      ...players[data.id],
      ...data
    };

    if (inWorld) syncPlayers();
  });

  socket.on("vehicleUpdate", data => {
    if (!data || !data.id) return;

    vehicles[data.id] = {
      ...vehicles[data.id],
      ...data
    };

    if (inWorld) syncVehicles();
  });

  socket.on("disconnect", () => {
    if (inWorld) {
      status("Koneksi terputus. Menyambungkan kembali...");
    }
  });

  socket.on("connect", () => {
    myId = socket.id;
  });
}

// ==================================================
// BUAT DUNIA
// ==================================================

async function createRoom() {
  setButtonLoading("createRoom", true, "MENGHUBUNGKAN...");

  try {
    status("Menghubungkan ke server...");

    await connectServer();

    const name =
      $("playerName").value.trim() || "Player";

    socket.emit("createRoom", {
      name: name,
      color: "#ffad54"
    }, result => {
      if (!result || !result.ok) {
        status(result?.error || "Gagal membuat dunia.");
        setButtonLoading("createRoom", false, "BUAT DUNIA");
        return;
      }

      roomCode = result.code;

      $("roomCodeDisplay").textContent = roomCode;

      showScreen(lobby);

      updateLobby();

      status("");
      setButtonLoading("createRoom", false, "BUAT DUNIA");
    });

    setTimeout(() => {
      if (menu && !menu.classList.contains("hidden")) {
        status("Server tidak memberikan jawaban. Coba lagi.");
        setButtonLoading("createRoom", false, "BUAT DUNIA");
      }
    }, 15000);

  } catch (error) {
    status("Koneksi gagal: " + error.message);
    setButtonLoading("createRoom", false, "BUAT DUNIA");
  }
}

// ==================================================
// GABUNG DUNIA
// ==================================================

async function joinRoom() {
  const code = $("roomCode").value.trim().toUpperCase();

  if (!code) {
    status("Masukkan kode dunia terlebih dahulu.");
    return;
  }

  setButtonLoading("joinRoom", true, "MENGHUBUNGKAN...");

  try {
    status("Menghubungkan ke server...");

    await connectServer();

    const name =
      $("playerName").value.trim() || "Player";

    socket.emit("joinRoom", {
      code: code,
      name: name,
      color: "#54a8ff"
    }, result => {
      if (!result || !result.ok) {
        status(result?.error || "Gagal bergabung.");
        setButtonLoading("joinRoom", false, "GABUNG");
        return;
      }

      roomCode = code;

      $("roomCodeDisplay").textContent = roomCode;

      showScreen(lobby);

      updateLobby();

      status("");
      setButtonLoading("joinRoom", false, "GABUNG");
    });

    setTimeout(() => {
      if (!menu.classList.contains("hidden")) {
        status("Server tidak memberikan jawaban.");
        setButtonLoading("joinRoom", false, "GABUNG");
      }
    }, 15000);

  } catch (error) {
    status("Koneksi gagal: " + error.message);
    setButtonLoading("joinRoom", false, "GABUNG");
  }
}

// ==================================================
// LOBBY
// ==================================================

function updateLobby() {
  const count = Object.keys(players).length;

  $("playerCount").textContent = count + "/10";

  $("playerList").innerHTML =
    Object.values(players).map(p => {
      return `<div class="player-entry">
        ${escapeHTML(p.name || "Player")}
        ${p.id === myId ? " (Kamu)" : ""}
      </div>`;
    }).join("");
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

// ==================================================
// MATERIAL
// ==================================================

function material(color, roughness = 0.9) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness
  });
}

function addBox(x, y, z, w, h, d, color, target = scene) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    material(color)
  );

  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  target.add(mesh);

  return mesh;
}

// ==================================================
// MEMBUAT DUNIA 3D
// ==================================================

function createWorld() {
  if (worldReady) return;

  scene = new THREE.Scene();

  scene.background = new THREE.Color(0x8cc9e8);
  scene.fog = new THREE.Fog(0x8cc9e8, 90, 260);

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

  renderer.shadowMap.enabled = true;

  game.appendChild(renderer.domElement);

  clock = new THREE.Clock();

  const skyLight = new THREE.HemisphereLight(
    0xffffff,
    0x657d48,
    2
  );

  scene.add(skyLight);

  const sun = new THREE.DirectionalLight(
    0xffffff,
    2
  );

  sun.position.set(40, 80, 30);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);

  scene.add(sun);

  createTerrain();
  createRoads();
  createCity();
  createTrees();

  createPlayer();

  syncPlayers();
  syncVehicles();

  createCarControls();
  createJumpButton();

  setupJoystick();
  setupCameraSwipe();
  setupKeyboard();

  cameraYaw = 0;
  cameraPitch = 0.32;

  updateCamera();

  window.addEventListener("resize", resizeGame);

  worldReady = true;

  animate();
}

// ==================================================
// TANAH DAN PEGUNUNGAN
// ==================================================

function createTerrain() {
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(500, 500),
    material(0x57934d)
  );

  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;

  scene.add(ground);

  for (let i = 0; i < 18; i++) {
    const angle = i / 18 * Math.PI * 2;

    const radius = 135 + Math.random() * 35;
    const height = 35 + Math.random() * 55;

    const mountain = new THREE.Mesh(
      new THREE.ConeGeometry(
        22 + Math.random() * 18,
        height,
        5
      ),
      material(i % 2 ? 0x668b73 : 0x789b7b)
    );

    mountain.position.set(
      Math.cos(angle) * radius,
      height / 2 - 2,
      Math.sin(angle) * radius
    );

    mountain.rotation.y = Math.random() * 2;

    scene.add(mountain);
  }
}

// ==================================================
// JALAN
// ==================================================

function createRoads() {
  addBox(0, 0.025, -20, 14, 0.05, 220, 0x333940);

  addBox(0, 0.03, 25, 180, 0.05, 12, 0x333940);

  for (let z = -120; z < 100; z += 12) {
    addBox(0, 0.07, z, 0.35, 0.025, 5, 0xf5e5a2);
  }

  for (let x = -80; x < 90; x += 12) {
    addBox(x, 0.07, 25, 5, 0.025, 0.3, 0xf5e5a2);
  }
}

// ==================================================
// KOTA
// ==================================================

function createCity() {
  const colors = [
    0xd9b48f,
    0xbac7d1,
    0xe0d4b8,
    0x94b7c4,
    0xd4a5a5,
    0xb7c9a8
  ];

  for (let i = 0; i < 48; i++) {
    const side = i % 2 ? 1 : -1;

    const x = side * (18 + Math.random() * 65);
    const z = -105 + Math.random() * 180;

    const w = 8 + Math.random() * 9;
    const h = 7 + Math.random() * 20;
    const d = 8 + Math.random() * 10;

    addBox(
      x,
      h / 2,
      z,
      w,
      h,
      d,
      colors[i % colors.length]
    );

    addBox(
      x,
      h + 0.4,
      z,
      w + 0.5,
      0.8,
      d + 0.5,
      0x394c5c
    );

    for (let floor = 1; floor < Math.floor(h / 4); floor++) {
      for (let win = -1; win <= 1; win++) {
        addBox(
          x + win * 2.2,
          floor * 3.5,
          z + d / 2 + 0.03,
          1.1,
          1.4,
          0.08,
          0x8dd7ed
        );
      }
    }
  }
}

// ==================================================
// POHON
// ==================================================

function createTrees() {
  for (let i = 0; i < 90; i++) {
    const x = (Math.random() - 0.5) * 240;
    const z = (Math.random() - 0.5) * 240;

    if (Math.abs(x) < 17 && z > -130 && z < 110) {
      continue;
    }

    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.25, 0.4, 2, 6),
      material(0x70462d)
    );

    trunk.position.set(x, 1, z);

    scene.add(trunk);

    const leaves = new THREE.Mesh(
      new THREE.ConeGeometry(2.2, 6, 7),
      material(0x286b3d)
    );

    leaves.position.set(x, 4.2, z);

    scene.add(leaves);
  }
}

// ==================================================
// KARAKTER
// ==================================================

function makeCharacter(color = PLAYER_COLOR) {
  const group = new THREE.Group();

  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.48, 0.9, 4, 8),
    material(color)
  );

  body.position.y = 1.25;
  body.castShadow = true;

  group.add(body);

  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.34, 12, 10),
    material(0xf0c49b)
  );

  head.position.y = 2.15;

  group.add(head);

  const legMaterial = material(0x26394d);

  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.7, 0.32),
      legMaterial
    );

    leg.position.set(side * 0.22, 0.38, 0);

    group.add(leg);
  }

  return group;
}

function createPlayer() {
  playerMesh = makeCharacter();

  scene.add(playerMesh);

  playerMesh.position.set(
    player.x,
    player.y,
    player.z
  );
}

// ==================================================
// SINKRONISASI PEMAIN
// ==================================================

function syncPlayers() {
  if (!scene) return;

  for (const id of Object.keys(players)) {
    if (id === myId) continue;

    const data = players[id];

    if (!remoteMeshes[id]) {
      remoteMeshes[id] = makeCharacter(0x54a8ff);
      scene.add(remoteMeshes[id]);
    }

    const mesh = remoteMeshes[id];

    if (data.vehicle) {
      mesh.visible = false;
    } else {
      mesh.visible = true;

      mesh.position.set(
        Number(data.x) || 0,
        Number(data.y) || 0,
        Number(data.z) || 0
      );

      mesh.rotation.y = Number(data.rot) || 0;
    }
  }

  for (const id of Object.keys(remoteMeshes)) {
    if (!players[id]) {
      scene.remove(remoteMeshes[id]);
      delete remoteMeshes[id];
    }
  }
}

// ==================================================
// MOBIL JDM
// ==================================================

function makeCar(color = 0xe53935) {
  const group = new THREE.Group();

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(2.1, 0.75, 4.2),
    material(color, 0.4)
  );

  body.position.y = 0.85;
  body.castShadow = true;

  group.add(body);

  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(1.55, 0.75, 2),
    material(0x263c50, 0.3)
  );

  cabin.position.set(0, 1.5, -0.25);

  group.add(cabin);

  const wheelMaterial = material(0x151515);

  for (const x of [-1.05, 1.05]) {
    for (const z of [-1.35, 1.35]) {
      const wheel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.42, 0.24, 12),
        wheelMaterial
      );

      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, 0.43, z);

      group.add(wheel);
    }
  }

  addBox(0.65, 0.9, 2.13, 0.4, 0.22, 0.08, 0xfff0bd, group);
  addBox(-0.65, 0.9, 2.13, 0.4, 0.22, 0.08, 0xfff0bd, group);

  return group;
}

function syncVehicles() {
  if (!scene) return;

  for (const id of Object.keys(vehicles)) {
    const data = vehicles[id];

    if (!vehicleMeshes[id]) {
      vehicleMeshes[id] = makeCar(
        id === "jdm-1" ? 0xe53935 : 0x1976d2
      );

      scene.add(vehicleMeshes[id]);
    }

    const mesh = vehicleMeshes[id];

    mesh.position.set(
      Number(data.x) || 0,
      Number(data.y) || 0,
      Number(data.z) || 0
    );

    mesh.rotation.y = Number(data.rot) || 0;
  }

  for (const id of Object.keys(vehicleMeshes)) {
    if (!vehicles[id]) {
      scene.remove(vehicleMeshes[id]);
      delete vehicleMeshes[id];
    }
  }
}

// ==================================================
// INTERAKSI MOBIL
// ==================================================

function nearestVehicle() {
  let nearest = null;
  let bestDistance = 6;

  for (const id of Object.keys(vehicles)) {
    const v = vehicles[id];

    const distance = Math.hypot(
      player.x - v.x,
      player.z - v.z
    );

    if (distance < bestDistance) {
      bestDistance = distance;
      nearest = id;
    }
  }

  return nearest;
}

function interact() {
  if (!socket || !socket.connected) {
    status("Koneksi server tidak tersedia.");
    return;
  }

  if (currentVehicle) {
    socket.emit("leaveVehicle", result => {
      if (!result || !result.ok) {
        status("Gagal keluar dari mobil.");
        return;
      }

      currentVehicle = null;

      player.x = result.x;
      player.y = result.y;
      player.z = result.z;

      updateControlVisibility();
    });

    return;
  }

  const id = nearestVehicle();

  if (!id) {
    status("Dekati mobil untuk masuk.");

    setTimeout(() => status(""), 1800);

    return;
  }

  socket.emit("enterVehicle", id, result => {
    if (!result || !result.ok) {
      status(result?.error || "Mobil tidak tersedia.");
      return;
    }

    currentVehicle = id;

    updateControlVisibility();
  });
}

// ==================================================
// KONTROL MOBIL
// ==================================================

function createCarControls() {
  if ($("carControls")) return;

  const box = document.createElement("div");

  box.id = "carControls";

  box.innerHTML = `
    <div class="car-steering">
      <button id="carLeft">◀</button>
      <button id="carRight">▶</button>
    </div>

    <div class="car-pedals">
      <button id="carGas">GAS</button>
      <button id="carBrake">REM</button>
    </div>
  `;

  Object.assign(box.style, {
    position: "absolute",
    right: "12px",
    bottom: "18px",
    zIndex: "20",
    display: "none",
    alignItems: "end",
    gap: "8px",
    touchAction: "none"
  });

  game.appendChild(box);

  const style = document.createElement("style");

  style.textContent = `
    #carControls button,
    #jumpButton {
      min-width: 58px;
      min-height: 52px;
      margin: 3px;
      border: 1px solid #ffffff77;
      border-radius: 10px;
      color: white;
      background: #263e58ee;
      font-weight: bold;
      touch-action: none;
    }

    #carGas {
      background: #258d48 !important;
    }

    #carBrake {
      background: #a93636 !important;
    }

    .car-steering,
    .car-pedals {
      display: flex;
      flex-direction: column;
    }

    #jumpButton {
      position: absolute;
      right: 115px;
      bottom: 85px;
      z-index: 20;
      background: #263e58ee;
    }
  `;

  document.head.appendChild(style);

  bindHold("carLeft", "left");
  bindHold("carRight", "right");
  bindHold("carGas", "gas");
  bindHold("carBrake", "brake");
}

function bindHold(id, key) {
  const button = $(id);

  if (!button) return;

  button.addEventListener("pointerdown", event => {
    event.preventDefault();

    carInput[key] = true;

    button.setPointerCapture(event.pointerId);
  });

  const release = event => {
    event.preventDefault();
    carInput[key] = false;
  };

  button.addEventListener("pointerup", release);
  button.addEventListener("pointercancel", release);

  button.addEventListener("lostpointercapture", () => {
    carInput[key] = false;
  });
}

// ==================================================
// TOMBOL LOMPAT
// ==================================================

function createJumpButton() {
  if ($("jumpButton")) return;

  const button = document.createElement("button");

  button.id = "jumpButton";
  button.textContent = "LOMPAT";

  game.appendChild(button);

  button.addEventListener("pointerdown", event => {
    event.preventDefault();

    if (!currentVehicle) {
      jumpRequested = true;
    }
  });
}

// ==================================================
// JOYSTICK
// ==================================================

function setupJoystick() {
  const base = $("joystick"
