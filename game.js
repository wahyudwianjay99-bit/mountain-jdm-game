
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

const $ = id => document.getElementById(id);

// ==================================================
// PENGATURAN
// ==================================================

const SERVER_URL = window.SERVER_URL;

const PLAYER_SPEED = 6;
const RUN_SPEED = 10;
const CAR_MAX_SPEED = 22;
const SEND_INTERVAL = 100;

let socket = null;
let socketEventsReady = false;
let roomCode = "";
let myId = null;
let inWorld = false;

let scene, camera, renderer, clock;
let playerMesh = null;

let players = {};
let vehicles = {};
let remoteMeshes = {};
let vehicleMeshes = {};

let currentVehicle = null;
let carVelocity = 0;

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
let cameraPitch = 0.32;

let joystick = { x: 0, y: 0 };
let keys = {};

let carInput = {
  left: false,
  right: false,
  gas: false,
  brake: false
};

let running = false;
let jumpRequested = false;
let lastSend = 0;
let swipePointer = null;

const PLAYER_COLOR = 0xffad54;

// ==================================================
// TAMPILAN
// ==================================================

function status(message) {
  const element = $("menuStatus");
  if (element) element.textContent = message;
}

function showScreen(screen) {
  $("menu").classList.add("hidden");
  $("lobby").classList.add("hidden");
  $("game").classList.add("hidden");

  screen.classList.remove("hidden");
}

function showToast(message) {
  let toast = $("gameToast");

  if (!toast) {
    toast = document.createElement("div");
    toast.id = "gameToast";

    Object.assign(toast.style, {
      position: "absolute",
      top: "65px",
      left: "50%",
      transform: "translateX(-50%)",
      background: "#172536dd",
      color: "white",
      padding: "10px 16px",
      borderRadius: "10px",
      zIndex: "20",
      fontSize: "13px",
      pointerEvents: "none"
    });

    $("game").appendChild(toast);
  }

  toast.textContent = message;
  toast.style.display = "block";

  clearTimeout(toast.timer);

  toast.timer = setTimeout(() => {
    toast.style.display = "none";
  }, 1800);
}

// ==================================================
// KONEKSI SERVER
// ==================================================

function connectServer() {
  return new Promise((resolve, reject) => {
    if (typeof io === "undefined") {
      reject(new Error("Socket.IO tidak ditemukan."));
      return;
    }

    if (!SERVER_URL) {
      reject(new Error("SERVER_URL belum diatur di config.js."));
      return;
    }

    if (socket && socket.connected) {
      resolve();
      return;
    }

    if (socket) {
      socket.disconnect();
    }

    socketEventsReady = false;

    socket = io(SERVER_URL, {
      transports: ["websocket", "polling"],
      timeout: 12000,
      reconnection: false
    });

    socket.once("connect", () => {
      myId = socket.id;
      setupSocketEvents();
      resolve();
    });

    socket.once("connect_error", error => {
      reject(new Error(error.message || "Koneksi gagal."));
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

        player.x = me.x ?? player.x;
        player.y = me.y ?? player.y;
        player.z = me.z ?? player.z;
        player.rot = me.rot ?? player.rot;

        updateControlVisibility();
      }

      updateOnlineCount();
    }
  });

  socket.on("worldUpdate", data => {
    if (!data || data.id === myId) return;

    players[data.id] = {
      ...(players[data.id] || {}),
      ...data
    };

    if (inWorld) {
      syncPlayers();
    }
  });

  socket.on("vehicleUpdate", data => {
    if (!data || !data.id) return;

    vehicles[data.id] = {
      ...(vehicles[data.id] || {}),
      ...data
    };

    if (inWorld) {
      syncVehicles();
    }
  });

  socket.on("disconnect", () => {
    if (inWorld) {
      showToast("Koneksi terputus. Muat ulang untuk masuk kembali.");
    }
  });
}

// ==================================================
// BUAT / GABUNG DUNIA
// ==================================================

async function createRoom() {
  try {
    status("Menghubungkan ke server...");

    await connectServer();

    socket.emit("createRoom", {
      name: $("playerName").value.trim() || "Player",
      color: "#ffad54"
    }, result => {
      if (!result || !result.ok) {
        status(result?.error || "Gagal membuat dunia.");
        return;
      }

      roomCode = result.code;

      $("roomCodeDisplay").textContent = roomCode;

      showScreen($("lobby"));
      updateLobby();
    });

  } catch (error) {
    status("Koneksi gagal: " + error.message);
  }
}

async function joinRoom() {
  try {
    status("Menghubungkan ke server...");

    await connectServer();

    const code = $("roomCode").value.trim().toUpperCase();

    if (!code) {
      status("Masukkan kode dunia.");
      return;
    }

    socket.emit("joinRoom", {
      code,
      name: $("playerName").value.trim() || "Player",
      color: "#54a8ff"
    }, result => {
      if (!result || !result.ok) {
        status(result?.error || "Gagal bergabung.");
        return;
      }

      roomCode = code;

      $("roomCodeDisplay").textContent = roomCode;

      showScreen($("lobby"));
      updateLobby();
    });

  } catch (error) {
    status("Koneksi gagal: " + error.message);
  }
}

function updateLobby() {
  const count = Object.keys(players).length;

  $("playerCount").textContent = count + "/10";

  $("playerList").innerHTML = Object.values(players).map(p => {
    const name = escapeHTML(p.name || "Player");

    return `<div class="player-entry">${name}${p.id === myId ? " (Kamu)" : ""}</div>`;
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
// MATERIAL DAN OBJEK 3D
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
// MEMBUAT DUNIA
// ==================================================

function createWorld() {
  scene = new THREE.Scene();

  scene.background = new THREE.Color(0x8cc9e8);
  scene.fog = new THREE.Fog(0x8cc9e8, 100, 280);

  camera = new THREE.PerspectiveCamera(
    65,
    innerWidth / innerHeight,
    0.1,
    500
  );

  renderer = new THREE.WebGLRenderer({
    antialias: false,
    powerPreference: "high-performance"
  });

  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight);

  renderer.shadowMap.enabled = false;

  Object.assign(renderer.domElement.style, {
    position: "absolute",
    inset: "0",
    width: "100%",
    height: "100%",
    zIndex: "0",
    touchAction: "none"
  });

  $("game").appendChild(renderer.domElement);

  clock = new THREE.Clock();

  const skyLight = new THREE.HemisphereLight(
    0xffffff,
    0x657d48,
    2
  );

  scene.add(skyLight);

  const sun = new THREE.DirectionalLight(0xffffff, 1.7);

  sun.position.set(40, 80, 30);
  scene.add(sun);

  createTerrain();
  createRoads();
  createCity();
  createTrees();

  playerMesh = makeCharacter(PLAYER_COLOR);
  scene.add(playerMesh);

  createCarControls();

  syncPlayers();
  syncVehicles();

  setupJoystick();
  setupCameraSwipe();
  setupKeyboard();

  cameraYaw = 0;
  cameraPitch = 0.32;

  updateCamera();
  updateControlVisibility();

  window.addEventListener("resize", resizeGame);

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
      new THREE.ConeGeometry(22 + Math.random() * 18, height, 5),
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
// BANGUNAN KOTA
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

  for (let i = 0; i < 36; i++) {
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
  for (let i = 0; i < 65; i++) {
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
        data.x || 0,
        data.y || 0,
        data.z || 0
      );

      mesh.rotation.y = data.rot || 0;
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
// MOBIL
// ==================================================

function makeCar(color = 0xe53935) {
  const group = new THREE.Group();

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(2.1, 0.75, 4.2),
    material(color, 0.4)
  );

  body.position.y = 0.85;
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
      data.x || 0,
      data.y || 0,
      data.z || 0
    );

    mesh.rotation.y = data.rot || 0;
  }
}

// ==================================================
// MASUK DAN KELUAR MOBIL
// ==================================================

function nearestVehicle() {
  let nearest = null;
  let bestDistance = 6;

  for (const id of Object.keys(vehicles)) {
    const v = vehicles[id];

    if (v.occupied) continue;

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
  if (!socket || !socket.connected) return;

  if (currentVehicle) {
    socket.emit("leaveVehicle", result => {
      if (!result || !result.ok) {
        showToast("Gagal keluar dari mobil.");
        return;
      }

      currentVehicle = null;
      carVelocity = 0;

      player.x = result.x;
      player.y = result.y || 0;
      player.z = result.z;

      updateControlVisibility();
    });

    return;
  }

  const id = nearestVehicle();

  if (!id) {
    showToast("Dekati mobil untuk masuk.");
    return;
  }

  socket.emit("enterVehicle", id, result => {
    if (!result || !result.ok) {
      showToast(result?.error || "Mobil sedang digunakan.");
      return;
    }

    currentVehicle = id;
    carVelocity = 0;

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
    zIndex: "8",
    display: "none",
    alignItems: "end",
    gap: "10px",
    touchAction: "none"
  });

  $("game").appendChild(box);

  const style = document.createElement("style");

  style.textContent = `
    #carControls button {
      min-width: 60px;
      min-height: 54px;
      margin: 3px;
      border: 1px solid #ffffff77;
      border-radius: 12px;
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
  `;

  document.head.appendChild(style);

  bindHold("carLeft", "left");
  bindHold("carRight", "right");
  bindHold("carGas", "gas");
  bindHold("carBrake", "brake");
}

function bindHold(id, key) {
  const button = $(id);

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
// JOYSTICK
// ==================================================

function setupJoystick() {
  const base = $("joystick");
  const knob = $("joystickKnob");

  if (!base || !knob) return;

  let active = false;
  let pointerId = null;

  base.addEventListener("pointerdown", event => {
    event.preventDefault();

    active = true;
    pointerId = event.pointerId;

    base.setPointerCapture(pointerId);

    move(event);
  });

  function move(event) {
    if (!active || event.pointerId !== pointerId) return;

    const rect = base.getBoundingClientRect();

    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    let dx = event.clientX - cx;
    let dy = event.clientY - cy;

    const max = rect.width * 0.34;
    const length = Math.hypot(dx, dy);

    if (length > max) {
      dx = dx / length * max;
      dy = dy / length * max;
    }

    joystick.x = dx / max;
    joystick.y = -dy / max;

    knob.style.left = `calc(50% + ${dx}px)`;
    knob.style.top = `calc(50% + ${dy}px)`;
  }

  function release(event) {
    if (event.pointerId !== pointerId) return;

    active = false;
    pointerId = null;

    joystick.x = 0;
    joystick.y = 0;

    knob.style.left = "50%";
    knob.style.top = "50%";
  }

  base.addEventListener("pointermove", move);
  base.addEventListener("pointerup", release);
  base.addEventListener("pointercancel", release);
}

// ==================================================
// KAMERA
// ==================================================

function setupCameraSwipe() {
  renderer.domElement.addEventListener("pointerdown", event => {
    swipePointer = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY
    };
  });

  renderer.domElement.addEventListener("pointermove", event => {
    if (!swipePointer || swipePointer.id !== event.pointerId) return;

    const dx = event.clientX - swipePointer.x;
    const dy = event.clientY - swipePointer.y;

    cameraYaw -= dx * 0.006;

    cameraPitch = THREE.MathUtils.clamp(
      cameraPitch + dy * 0.004,
      -0.1,
      1.1
    );

    swipePointer.x = event.clientX;
    swipePointer.y = event.clientY;
  });

  const release = () => {
    swipePointer = null;
  };

  renderer.domElement.addEventListener("pointerup", release);
  renderer.domElement.addEventListener(
