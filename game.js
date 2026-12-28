
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

const $ = id => document.getElementById(id);

const menu = $("menu");
const lobby = $("lobby");
const game = $("game");
const statusText = $("menuStatus");

let socket = null;
let roomCode = "";
let myId = null;
let inWorld = false;

let scene, camera, renderer, clock;
let playerMesh;
let players = {};
let vehicles = {};
let vehicleMeshes = {};
let currentVehicle = null;

let player = {
  x: 0, y: 0, z: 5,
  rot: 0,
  moving: false,
  vy: 0,
  grounded: true
};

let cameraYaw = 0;
let cameraPitch = 0.35;
let joystick = { x: 0, y: 0 };
let keys = {};
let carInput = { left: false, right: false, gas: false, brake: false };
let jumpRequested = false;
let lastSend = 0;
let lastFrame = 0;
let swipePointer = null;
let worldReady = false;

const playerColor = 0xffad54;
const playerSpeed = 6;
const runSpeed = 10;
const carSpeed = 19;

function status(message) {
  if (statusText) statusText.textContent = message;
}

function showScreen(screen) {
  menu.classList.add("hidden");
  lobby.classList.add("hidden");
  game.classList.add("hidden");
  screen.classList.remove("hidden");
}

function connectServer() {
  return new Promise((resolve, reject) => {
    if (typeof io === "undefined") {
      reject(new Error("Socket.IO tidak ditemukan."));
      return;
    }

    if (socket?.connected) {
      resolve();
      return;
    }

    if (socket) socket.disconnect();

    socket = io(window.SERVER_URL, {
      transports: ["websocket", "polling"],
      timeout: 12000,
      reconnection: true
    });

    socket.once("connect", () => {
      myId = socket.id;
      resolve();
    });

    socket.once("connect_error", error => {
      reject(new Error(error.message));
    });
  });
}

function setupSocketEvents() {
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
        player.x = me.x;
        player.y = me.y;
        player.z = me.z;
        player.rot = me.rot;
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
    if (!data) return;

    vehicles[data.id] = {
      ...vehicles[data.id],
      ...data
    };

    if (inWorld) syncVehicles();
  });

  socket.on("disconnect", () => {
    if (inWorld) {
      status("Koneksi terputus. Mencoba menyambungkan kembali...");
    }
  });

  socket.on("connect", () => {
    myId = socket.id;
  });
}

async function createRoom() {
  try {
    status("Menghubungkan ke server...");
    await connectServer();
    setupSocketEvents();

    socket.emit("createRoom", {
      name: $("playerName").value.trim() || "Player",
      color: "#ffad54"
    }, result => {
      if (!result?.ok) {
        status(result?.error || "Gagal membuat dunia.");
        return;
      }

      roomCode = result.code;
      $("roomCodeDisplay").textContent = roomCode;
      showScreen(lobby);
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
    setupSocketEvents();

    const code = $("roomCode").value.trim().toUpperCase();

    socket.emit("joinRoom", {
      code,
      name: $("playerName").value.trim() || "Player",
      color: "#54a8ff"
    }, result => {
      if (!result?.ok) {
        status(result?.error || "Gagal bergabung.");
        return;
      }

      roomCode = code;
      $("roomCodeDisplay").textContent = roomCode;
      showScreen(lobby);
      updateLobby();
    });
  } catch (error) {
    status("Koneksi gagal: " + error.message);
  }
}

function updateLobby() {
  const count = Object.keys(players).length;

  $("playerCount").textContent = count + "/10";

  $("playerList").innerHTML = Object.values(players).map(p =>
    `<div class="player-entry">${escapeHTML(p.name || "Player")}${p.id === myId ? " (Kamu)" : ""}</div>`
  ).join("");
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

// --------------------------------------------------
// DUNIA 3D
// --------------------------------------------------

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

function createWorld() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8cc9e8);
  scene.fog = new THREE.Fog(0x8cc9e8, 90, 260);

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
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  game.appendChild(renderer.domElement);

  clock = new THREE.Clock();

  const skyLight = new THREE.HemisphereLight(0xffffff, 0x657d48, 2.1);
  scene.add(skyLight);

  const sun = new THREE.DirectionalLight(0xffffff, 2);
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

  cameraYaw = 0;
  cameraPitch = 0.32;

  updateCamera();
  window.addEventListener("resize", resizeGame);

  worldReady = true;
  animate();
}

function createTerrain() {
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(500, 500),
    material(0x57934d)
  );

  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Pegunungan di kejauhan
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
    mountain.receiveShadow = true;
    scene.add(mountain);
  }
}

function createRoads() {
  // Jalan utama
  const road = addBox(0, 0.025, -20, 14, 0.05, 220, 0x333940);
  road.receiveShadow = true;

  // Jalan melintang
  addBox(0, 0.03, 25, 180, 0.05, 12, 0x333940);

  // Garis jalan
  for (let z = -120; z < 100; z += 12) {
    addBox(0, 0.07, z, 0.35, 0.025, 5, 0xf5e5a2);
  }

  for (let x = -80; x < 90; x += 12) {
    addBox(x, 0.07, 25, 5, 0.025, 0.3, 0xf5e5a2);
  }
}

function createCity() {
  const colors = [
    0xd9b48f, 0xbac7d1, 0xe0d4b8,
    0x94b7c4, 0xd4a5a5, 0xb7c9a8
  ];

  for (let i = 0; i < 48; i++) {
    const side = i % 2 ? 1 : -1;
    const x = side * (18 + Math.random() * 65);
    const z = -105 + Math.random() * 180;
    const w = 8 + Math.random() * 9;
    const h = 7 + Math.random() * 20;
    const d = 8 + Math.random() * 10;

    const building = addBox(
      x, h / 2, z, w, h, d,
      colors[i % colors.length]
    );

    // Atap
    addBox(x, h + 0.4, z, w + 0.5, 0.8, d + 0.5, 0x394c5c);

    // Jendela sederhana
    for (let floor = 1; floor < Math.floor(h / 4); floor++) {
      for (let win = -1; win <= 1; win++) {
        addBox(
          x + win * 2.2,
          floor * 3.5,
          z + d / 2 + 0.03,
          1.1, 1.4, 0.08,
          0x8dd7ed
        );
      }
    }
  }
}

function createTrees() {
  for (let i = 0; i < 90; i++) {
    const x = (Math.random() - 0.5) * 240;
    const z = (Math.random() - 0.5) * 240;

    if (Math.abs(x) < 17 && z > -130 && z < 110) continue;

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
    leaves.castShadow = true;
    scene.add(leaves);
  }
}

// --------------------------------------------------
// KARAKTER
// --------------------------------------------------

function makeCharacter(color = playerColor) {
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
  head.castShadow = true;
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
  playerMesh = makeCharacter(playerColor);
  scene.add(playerMesh);
  playerMesh.position.set(player.x, player.y, player.z);
}

function syncPlayers() {
  if (!scene) return;

  for (const id of Object.keys(players)) {
    if (id === myId) continue;

    const data = players[id];

    if (!data.mesh) {
      data.mesh = makeCharacter(0x54a8ff);
      scene.add(data.mesh);
    }

    if (!data.vehicle) {
      data.mesh.visible = true;
      data.mesh.position.set(data.x, data.y || 0, data.z);
      data.mesh.rotation.y = data.rot || 0;
    } else {
      data.mesh.visible = false;
    }
  }

  for (const id of Object.keys(players)) {
    if (!players[id].mesh) continue;
    if (!(id in players)) {
      scene.remove(players[id].mesh);
      delete players[id].mesh;
    }
  }
}

// --------------------------------------------------
// MOBIL JDM
// --------------------------------------------------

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

  const lights = material(0xfff0bd);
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
    mesh.position.set(data.x, data.y || 0, data.z);
    mesh.rotation.y = data.rot || 0;
  }
}

function nearestVehicle() {
  let nearest = null;
  let bestDistance = 6;

  for (const id of Object.keys(vehicles)) {
    const v = vehicles[id];
    const distance = Math.hypot(player.x - v.x, player.z - v.z);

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
      if (!result?.ok) return;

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
    if (!result?.ok) {
      status(result?.error || "Tidak bisa masuk mobil.");
      setTimeout(() => status(""), 1800);
      return;
    }

    currentVehicle = id;
    updateControlVisibility();
  });
}

// --------------------------------------------------
// KONTROL
// --------------------------------------------------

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
    <button id="jumpButton">LOMPAT</button>
  `;

  Object.assign(box.style, {
    position: "absolute",
    inset: "auto 12px 18px auto",
    zIndex: "8",
    display: "none",
    gap: "8px",
    alignItems: "end",
    color: "white",
    touchAction: "none"
  });

  game.appendChild(box);

  const style = document.createElement("style");
  style.textContent = `
    #carControls button {
      min-width: 58px;
      min-height: 52px;
      margin: 3px;
      background: #263e58ee;
      border: 1px solid #ffffff77;
      touch-action: none;
    }
    #carGas { background: #258d48 !important; }
    #carBrake { background: #a93636 !important; }
    .car-steering, .car-pedals {
      display: flex;
      flex-direction: column;
    }
  `;

  document.head.appendChild(style);

  bindHold("carLeft", "left");
  bindHold("carRight", "right");
  bindHold("carGas", "gas");
  bindHold("carBrake", "brake");

  $("jumpButton").addEventListener("pointerdown", event => {
    event.preventDefault();
    if (!currentVehicle) jumpRequested = true;
  });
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

function setupJoystick() {
  const base = $("joystick");
  const knob = $("joystickKnob");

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

function setupCameraSwipe() {
  renderer.domElement.addEventListener("pointerdown", event => {
    if (event.target.closest("button") || event.target.closest("#joystick")) return;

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

  const release = () => swipePointer = null;

  renderer.domElement.addEventListener("pointerup", release);
  renderer.domElement.addEventListener("pointercancel", release);
}

function setupKeyboard() {
  window.addEventListener("keydown", event => {
    keys[event.key.toLowerCase()] = true;
    if (event.code === "Space") jumpRequested = true;
  });

  window.addEventListener("keyup", event => {
    keys[event.key.toLowerCase()] = false;
  });
}

function updateControlVisibility() {
  $("controls").style.display = currentVehicle ? "none" : "flex";
  $("carControls").style.display = currentVehicle ? "flex" : "none";

  $("interactButton").textContent =
    currentVehicle ? "KELUAR MOBIL" : "MASUK MOBIL";

  $("interactButton").style.display = "block";
  $("exitButton").style.display = currentVehicle ? "none" : "block";
  $("runButton").style.display = currentVehicle ? "none" : "block";

  if (playerMesh) {
    playerMesh.visible = !currentVehicle;
  }
}

// --------------------------------------------------
// GERAKAN DAN KAMERA
// --------------------------------------------------

function updatePlayer(delta) {
  if (!currentVehicle) {
    let forward = joystick.y;
    let sideways = joystick.x;

    if (keys.w || keys.arrowup) forward = 1;
    if (keys.s || keys.arrowdown) forward = -1;
    if (keys.a || keys.arrowleft) sideways = -1;
    if (keys.d || keys.arrowright) sideways = 1;

    const moving = Math.abs(forward) > 0.08 || Math.abs(sideways) > 0.08;
    player.moving = moving;

    if (moving) {
      const speed = keys.shift ? runSpeed : (keys.w && keys.shift ? runSpeed : playerSpeed);
      const direction = cameraYaw;

      const dx = Math.sin(direction) * forward + Math.cos(direction) * sideways;
      const dz = Math.cos(direction) * forward - Math.sin(direction) * sideways;

      const length = Math.hypot(dx, dz) || 1;

      player.x += dx / length * speed * delta;
      player.z += dz / length * speed * delta;

      player.rot = Math.atan2(dx, dz);
      playerMesh.rotation.y = player.rot;
    }

    if (jumpRequested && player.grounded) {
      player.vy = 8;
      player.grounded = false;
    }

    jumpRequested = false;

    if (!player.grounded) {
      player.y += player.vy * delta;
      player.vy -= 20 * delta;

      if (player.y <= 0) {
        player.y = 0;
        player.vy = 0;
        player.grounded = true;
      }
    }

    playerMesh.position.set(player.x, player.y, player.z);
    playerMesh.visible = true;
  } else {
    const car = vehicleMeshes[currentVehicle];
    if (!car) return;

    let acceleration = 0;
    if (carInput.gas || keys.w) acceleration = 1;
    if (carInput.brake || keys.s) acceleration = -0.6;

    let steering = 0;
    if (carInput.left || keys.a) steering = 1;
    if (carInput.right || keys.d) steering = -1;

    const speed = car.userData.speed || 0;
    const nextSpeed = TH
