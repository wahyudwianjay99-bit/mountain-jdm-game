window.onerror = function(message, source, line, column) {
  alert("GAME.JS BERHASIL DIMUAT");
  alert(
    "ERROR GAME:\n" +
    message +
    "\nBaris: " + line
  );
};
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

const $ = id => document.getElementById(id);

const menu = $("menu");
const lobby = $("lobby");
const game = $("game");
const status = $("menuStatus");

const SERVER = window.SERVER_URL;

let socket = null;
let roomCode = "";
let myId = "";

let players = {};
let vehiclesData = {};
let characters = {};
let cars = {};

let scene, camera, renderer, clock, me;

let inWorld = false;
let currentVehicle = null;
let carSpeed = 0;

let rotation = 0;
let cameraYaw = 0;
let cameraPitch = 0.35;

let verticalVelocity = 0;
let grounded = true;
let jumpRequested = false;
let running = false;

let networkTimer = 0;
let cameraPointer = null;
let lastPointerX = 0;
let lastPointerY = 0;
let joystickPointer = null;

const keys = {};
const joystick = { x: 0, y: 0 };

const driveKeys = {
  left: false,
  right: false,
  gas: false,
  brake: false
};

// ===============================
// DASAR
// ===============================

function setStatus(message) {
  if (status) status.textContent = message;
}

function showScreen(screen) {
  menu.classList.add("hidden");
  lobby.classList.add("hidden");
  game.classList.add("hidden");
  screen.classList.remove("hidden");
}

function connectServer() {
  if (!SERVER) {
    setStatus("Alamat server belum diatur di config.js");
    return false;
  }

  if (socket) return true;

  if (typeof io === "undefined") {
    setStatus("Socket.IO gagal dimuat. Periksa koneksi internet.");
    return false;
  }

  socket = io(SERVER, {
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionAttempts: 5,
    timeout: 15000
  });

  socket.on("connect", () => {
    myId = socket.id;
    console.log("Terhubung:", myId);
  });

  socket.on("connect_error", error => {
    console.error("Koneksi error:", error);
    setStatus("Tidak bisa terhubung ke server.");
  });

  socket.on("disconnect", () => {
    setStatus("Koneksi terputus.");
  });

  socket.on("roomUpdate", data => {
    players = data.players || {};
    vehiclesData = data.vehicles || {};

    updateLobby();
    syncCharacters();
    syncVehicles();
  });

  socket.on("worldUpdate", data => {
    if (!data || data.id === myId) return;

    players[data.id] = data;
    syncCharacters();
  });

  socket.on("vehicleUpdate", data => {
    if (!data || !data.id) return;

    vehiclesData[data.id] = data;
    syncVehicles();
  });

  return true;
}

function waitForConnection(callback) {
  if (!connectServer()) return;

  if (socket.connected) {
    callback();
    return;
  }

  setStatus("Menghubungkan ke server...");

  let finished = false;

  const timeout = setTimeout(() => {
    if (finished) return;
    finished = true;
    setStatus("Koneksi gagal. Coba lagi.");
  }, 15000);

  socket.once("connect", () => {
    if (finished) return;
    finished = true;
    clearTimeout(timeout);
    callback();
  });
}

// ===============================
// BUAT DAN GABUNG DUNIA
// ===============================

function createRoom() {
  waitForConnection(() => {
    const name = $("playerName").value.trim() || "Player";

    setStatus("Membuat dunia...");

    socket.emit("createRoom", {
      name,
      color: "#ffad54"
    }, result => {
      if (!result || !result.ok) {
        setStatus(result?.error || "Gagal membuat dunia.");
        return;
      }

      roomCode = result.code;
      $("roomCodeDisplay").textContent = roomCode;

      showScreen(lobby);
      setStatus("Dunia berhasil dibuat!");
    });
  });
}

function joinRoom() {
  const code = $("roomCode").value.trim().toUpperCase();

  if (!code) {
    setStatus("Masukkan kode dunia.");
    return;
  }

  waitForConnection(() => {
    const name = $("playerName").value.trim() || "Player";

    setStatus("Mencari dunia...");

    socket.emit("joinRoom", {
      code,
      name,
      color: "#54a8ff"
    }, result => {
      if (!result || !result.ok) {
        setStatus(result?.error || "Gagal bergabung.");
        return;
      }

      roomCode = code;
      $("roomCodeDisplay").textContent = roomCode;

      showScreen(lobby);
      setStatus("Berhasil bergabung!");
    });
  });
}

$("createRoom").addEventListener("click", createRoom);
$("joinRoom").addEventListener("click", joinRoom);

function updateLobby() {
  const list = $("playerList");
  if (!list) return;

  list.innerHTML = "";

  const entries = Object.values(players);

  $("playerCount").textContent = entries.length + "/10";

  entries.forEach(player => {
    const item = document.createElement("div");
    item.className = "player-entry";
    item.textContent = player.name || "Player";
    list.appendChild(item);
  });
}

$("leaveLobby").addEventListener("click", () => {
  if (socket && socket.connected && roomCode) {
    socket.emit("leaveRoom", roomCode);
  }

  roomCode = "";
  players = {};
  vehiclesData = {};

  showScreen(menu);
});

$("enterWorld").addEventListener("click", () => {
  if (!socket || !socket.connected) {
    setStatus("Koneksi server terputus.");
    showScreen(menu);
    return;
  }

  startWorld();
});

// ===============================
// OBJEK 3D
// ===============================

function material(color) {
  return new THREE.MeshLambertMaterial({ color });
}

function box(parent, x, y, z, sx, sy, sz, color) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(sx, sy, sz),
    material(color)
  );

  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  parent.add(mesh);
  return mesh;
}

// ===============================
// KOTA
// ===============================

function createCity() {
  scene.background = new THREE.Color(0x91d5f5);
  scene.fog = new THREE.Fog(0x91d5f5, 65, 190);

  scene.add(
    new THREE.HemisphereLight(0xffffff, 0x78966a, 2)
  );

  const light = new THREE.DirectionalLight(0xffffff, 2);
  light.position.set(30, 60, 20);
  scene.add(light);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(300, 300),
    material(0x65a65a)
  );

  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.1;
  scene.add(ground);

  box(scene, 0, 0.02, 0, 18, 0.12, 220, 0x444950);
  box(scene, 0, 0.04, 0, 0.18, 0.02, 220, 0xf5d76e);

  box(scene, -10, 0.08, 0, 3, 0.2, 220, 0xbababa);
  box(scene, 10, 0.08, 0, 3, 0.2, 220, 0xbababa);

  const colors = [
    0xffbd69, 0xe77b72, 0x8ac7d8,
    0xd7d1b8, 0xb4a4df, 0x91bd85
  ];

  for (let i = 0; i < 38; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const z = -100 + Math.floor(i / 2) * 11;
    const x = side * (15 + Math.random() * 12);

    const width = 7 + Math.random() * 5;
    const height = 7 + Math.random() * 15;
    const depth = 7 + Math.random() * 6;

    box(
      scene, x, height / 2, z,
      width, height, depth,
      colors[i % colors.length]
    );

    for (let floor = 1; floor < height / 3; floor++) {
      for (let w = -1; w <= 1; w++) {
        box(
          scene,
          x + w * 1.8,
          floor * 2.5,
          z + depth / 2 + 0.06,
          1.1, 1.2, 0.1,
          0x8ed6ed
        );
      }
    }
  }

  for (let i = 0; i < 45; i++) {
    const side = Math.random() > 0.5 ? 1 : -1;
    const x = side * (12 + Math.random() * 25);
    const z = Math.random() * 190 - 95;

    box(scene, x, 1, z, 0.6, 2, 0.6, 0x754629);

    const leaves = new THREE.Mesh(
      new THREE.SphereGeometry(1.7, 7, 6),
      material(0x278c4b)
    );

    leaves.position.set(x, 3, z);
    scene.add(leaves);
  }
}

// ===============================
// KARAKTER
// ===============================

function createCharacter(color = 0xffad54) {
  const group = new THREE.Group();

  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 12, 10),
    material(0xffc28d)
  );

  head.position.y = 1.75;
  group.add(head);

  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.33, 10, 8),
    material(0x29211d)
  );

  hair.position.set(0, 1.94, 0);
  hair.scale.y = 0.55;
  group.add(hair);

  box(group, 0, 1.15, 0, 0.75, 0.85, 0.4, color);

  const leftLeg = box(
    group, -0.2, 0.48, 0, 0.25, 0.65, 0.28, 0x263d62
  );

  const rightLeg = box(
    group, 0.2, 0.48, 0, 0.25, 0.65, 0.28, 0x263d62
  );

  const leftArm = box(
    group, -0.5, 1.15, 0, 0.22, 0.7, 0.25, color
  );

  const rightArm = box(
    group, 0.5, 1.15, 0, 0.22, 0.7, 0.25, color
  );

  return {
    group,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    walkTime: 0
  };
}

// ===============================
// MOBIL
// ===============================

function createCar(color = 0xe83c45) {
  const group = new THREE.Group();

  box(group, 0, 0.65, 0, 2, 0.65, 4, color);
  box(group, 0, 0.95, -1.35, 1.9, 0.3, 1.2, color);
  box(group, 0, 1.35, 0.35, 1.55, 0.8, 1.9, 0x263747);
  box(group, 0, 1.78, 0.4, 1.5, 0.12, 1.65, color);

  box(group, 0, 1.43, -0.62, 1.3, 0.55, 0.08, 0x8ed9ee);
  box(group, 0, 1.43, 1.32, 1.3, 0.55, 0.08, 0x8ed9ee);

  box(group, -0.65, 0.85, -2.02, 0.45, 0.18, 0.06, 0xfff3b0);
  box(group, 0.65, 0.85, -2.02, 0.45, 0.18, 0.06, 0xfff3b0);

  box(group, -0.65, 0.85, 2.02, 0.4, 0.18, 0.06, 0xff2525);
  box(group, 0.65, 0.85, 2.02, 0.4, 0.18, 0.06, 0xff2525);

  const wheels = [];

  for (const x of [-1, 1]) {
    for (const z of [-1.25, 1.25]) {
      const wheel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.43, 0.43, 0.28, 12),
        material(0x171717)
      );

      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, 0.43, z);

      group.add(wheel);
      wheels.push(wheel);
    }
  }

  return { group, wheels };
}

// ===============================
// SINKRONISASI
// ===============================

function syncVehicles() {
  if (!scene || !inWorld) return;

  for (const id of Object.keys(vehiclesData)) {
    const data = vehiclesData[id];

    if (!cars[id]) {
      const car = createCar(
        id === "jdm-1" ? 0xe83c45 : 0x247bd4
      );

      scene.add(car.group);
      cars[id] = car;
    }

    cars[id].group.position.set(
      Number(data.x) || 0,
      0,
      Number(data.z) || 0
    );

    cars[id].group.rotation.y = Number(data.rot) || 0;
  }
}

function syncCharacters() {
  if (!scene || !inWorld) return;

  for (const id of Object.keys(players)) {
    if (id === myId) continue;

    const p = players[id];

    if (!characters[id]) {
      const character = createCharacter(0x54a8ff);
      scene.add(character.group);
      characters[id] = character;
    }

    const character = characters[id];

    character.group.position.set(
      Number(p.x) || 0,
      Number(p.y) || 0,
      Number(p.z) || 0
    );

    character.group.rotation.y = Number(p.rot) || 0;
    character.group.visible = !p.vehicle;
  }

  for (const id of Object.keys(characters)) {
    if (!players[id]) {
      scene.remove(characters[id].group);
      delete characters[id];
    }
  }

  const online = $("onlineCount");

  if (online) {
    online.textContent =
      "Online: " + Object.keys(players).length;
  }
}

function animateCharacter(character, moving, delta) {
  if (moving) {
    character.walkTime += delta * 10;

    const swing = Math.sin(character.walkTime) * 0.45;

    character.leftLeg.rotation.x = swing;
    character.rightLeg.rotation.x = -swing;
    character.leftArm.rotation.x = -swing;
    character.rightArm.rotation.x = swing;
  } else {
    character.leftLeg.rotation.x = 0;
    character.rightLeg.rotation.x = 0;
    character.leftArm.rotation.x = 0;
    character.rightArm.rotation.x = 0;
  }
}

// ===============================
// TOMBOL TAMBAHAN
// ===============================

function makeButton(id, label, color) {
  const button = document.createElement("button");

  button.id = id;
  button.textContent = label;

  Object.assign(button.style, {
    width: "65px",
    height: "58px",
    borderRadius: "14px",
    border: "2px solid white",
    background: color,
    color: "white",
    fontWeight: "bold",
    fontSize: "13px",
    touchAction: "none",
    userSelect: "none"
  });

  return button;
}

function createDriveControls() {
  if ($("driveControls")) return;

  const panel = document.createElement("div");
  panel.id = "driveControls";

  Object.assign(panel.style, {
    position: "absolute",
    right: "14px",
    bottom: "22px",
    display: "none",
    gridTemplateColumns: "65px 65px",
    gap: "9px",
    zIndex: "30",
    pointerEvents: "auto"
  });

  const left = makeButton("carLeft", "◀", "#236ebc");
  const right = makeButton("carRight", "▶", "#236ebc");
  const gas = makeButton("carGas", "GAS", "#239c54");
  const brake = makeButton("carBrake", "REM", "#c73e3e");

  panel.append(left, right, gas, brake);
  game.appendChild(panel);

  function hold(button, key) {
    button.addEventListener("pointerdown", e => {
      e.preventDefault();
      e.stopPropagation();

      driveKeys[key] = true;
      button.setPointerCapture(e.pointerId);
    });

    function release() {
      driveKeys[key] = false;
    }

    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("lostpointercapture", release);
  }

  hold(left, "left");
  hold(right, "right");
  hold(gas, "gas");
  hold(brake, "brake");
}

function createJumpButton() {
  if ($("jumpButton")) return;

  const button = makeButton("jumpButton", "LOMPAT", "#279bdf");

  Object.assign(button.style, {
    position: "absolute",
    right: "125px",
    bottom: "30px",
    width: "75px",
    height: "75px",
    borderRadius: "50%",
    zIndex: "30",
    pointerEvents: "auto"
  });

  game.appendChild(button);

  button.addEventListener("pointerdown", e => {
    e.preventDefault();
    e.stopPropagation();
    jumpRequested = true;
  });
}

// ===============================
// KAMERA
// ===============================

function setupCameraControls() {
  renderer.domElement.style.touchAction = "none";

  renderer.domElement.addEventListener("pointerdown", e => {
    if (cameraPointer !== null) return;

    cameraPointer = e.pointerId;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;

    renderer.domElement.setPointerCapture(e.pointerId);
  });

  renderer.domElement.addEventListener("pointermove", e => {
    if (e.pointerId !== cameraPointer) return;

    const dx = e.clientX - lastPointerX;
    const dy = e.clientY - lastPointerY;

    cameraYaw -= dx * 0.006;

    cameraPitch = THREE.MathUtils.clamp(
      cameraPitch + dy * 0.004,
      0.12,
      1.1
    );

    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
  });

  function stopCameraDrag(e) {
    if (e.pointerId === cameraPointer) {
      cameraPointer = null;
    }
  }

  renderer.domElement.addEventListener("pointerup", stopCameraDrag);
  renderer.domElement.addEventListener("pointercancel", stopCameraDrag);
  renderer.domElement.addEventListener("lostpointercapture", stopCameraDrag);
}

// ===============================
// JOYSTICK
// ===============================

const joystickElement = $("joystick");
const knob = $("joystickKnob");

function resetJoystick() {
  joystickPointer = null;
  joystick.x = 0;
  joystick.y = 0;

  if (knob) {
    knob.style.left = "50%";
    knob.style.top = "50%";
  }
}

function moveJoystick(e) {
  if (!joystickElement || !knob) return;

  const rect = joystickElement.getBoundingClientRect();

  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;

  let dx = (e.clientX - cx) / (rect.width / 2);
  let dy = (e.clientY - cy) / (rect.height / 2);

  const distance = Math.hypot(dx, dy);

  if (distance > 1) {
    dx /= distance;
    dy /= distance;
  }

  joystick.x = dx;
  joystick.y = dy;

  knob.style.left = (50 + dx * 35) + "%";
  knob.style.top = (50 + dy * 35) + "%";
}

if (joystickElement) {
  joystickElement.style.touchAction = "none";
  joystickElement.style.pointerEvents = "auto";

  joystickElement.addEventListener("pointerdown", e => {
    if (currentVehicle) return;

    e.preventDefault();
    e.stopPropagation();

    joystickPointer = e.pointerId;
    joystickElement.setPointerCapture(e.pointerId);

    moveJoystick(e);
  });

  joystickElement.addEventListener("pointermove", e => {
    if (e.pointerId !== joystickPointer) return;

    e.preventDefault();
    moveJoystick(e);
  });

  joystickElement.addEventListener("pointerup", e => {
    if (e.pointerId === joystickPointer) {
      resetJoystick();
    }
  });

  joystickElement.addEventListener("pointercancel", resetJoystick);
  joystickElement.addEventListener("lostpointercapture", resetJoystick);
}

// ===============================
// TAMPILAN KONTROL
// ===============================

function updateControlVisibility() {
  const driving = Boolean(currentVehicle);

  const drive = $("driveControls");
  const stick = $("joystick");
  const run = $("runButton");
  const jump = $("jumpButton");
  const interact = $("interactButton");

  if (drive) drive.style.display = driving ? "grid" : "none";
  if (stick) stick.style.display = driving ? "none" : "block";
  if (run) run.style.display = driving ? "none" : "block";
  if (jump) jump.style.display = driving ? "none" : "block";

  if (interact) {
    interact.textContent = driving
      ? "KELUAR MOBIL"
      : "MASUK MOBIL";
  }

  if (driving) resetJoystick();
}

// ===============================
// MULAI DUNIA
// ===============================

function startWorld() {
  if (inWorld) return;

  inWorld = true;
  showScreen(game);

  scene = new THREE.Scene();

  camera = new THREE.PerspectiveCamera(
    65,
    window.innerWidth / window.innerHeight,
    0.1,
    400
  );

  renderer = new THREE.WebGLRenderer({
    antialias: false,
    powerPreference: "high-performance"
  });

  renderer.setPixelRatio(
    Math.min(window.devicePixelRatio || 1, 1.5)
  );

  renderer.setSize(window.innerWidth, window.innerHeight);

  game.appendChild(renderer.domElement);

  setupCameraControls();
  createJumpButton();
  createDriveControls();

  clock = new THREE.Clock();

  createCity();

  me = createCharacter(0xffad54);
  scene.add(me.group);
  me.group.position.set(0, 0, 5);

  cameraYaw = 0;
  cameraPitch = 0.35;
  rotation = 0;

  camera.position.set(0, 5, 11);

  syncVehicles();
  syncCharacters();

  updateControlVisibility();

  animate();
}

// ===============================
// MASUK DAN KELUAR MOBIL
// ===============================

function findNearestVehicle() {
  let nearest = null;
  let nearestDistance = 6;

  for (const id of Object.keys(vehiclesData)) {
    const vehicle = vehiclesData[id];

    if (vehicle.occupied) continue;

    const distance = Math.hypot(
      me.group.position.x - vehicle.x,
      me.group.position.z - vehicle.z
    );

    if (distance < nearestDistance) {
      nearest = id;
      nearestDistance = distance;
    }
  }

  return nearest;
}

function enterVehicle() {
  const nearest = findNearestVehicle();

  if (!nearest) {
    setStatus("Dekati mobil yang kosong terlebih dahulu.");
    return;
  }

  socket.emit("enterVehicle", nearest, result => {
    if (!result || !result.ok) {
      setStatus(result?.error || "Tidak bisa masuk mobil.");
      return;
    }

    currentVehicle = nearest;
    carSpeed = 0;
    me.group.visible = false;

    vehiclesData[nearest] = result.vehicle;

    syncVehicles();
    updateControlVisibility();

    setStatus("Berhasil masuk mobil!");
  });
}

function leaveVehicle() {
  socket.emit("leaveVehicle", result => {
    if (!result || !result.ok) {
      setStatus("Tidak bisa keluar dari mobil.");
      return;
    }

    currentVehicle = null;
    carSpeed = 0;

    me.group.position.set(
      result.x,
      result.y,
      result.z
    );

    me.group.visible = true;

    driveKeys.left = false;
    driveKeys.right = false;
    driveKeys.gas = false;
    driveKeys.brake = false;

    updateControlVisibility();
    setStatus("Kamu keluar dari mobil.");
  });
}

$("interactButton").addEventListener("click", () => {
  if (!socket || !socket.connected) return;

  if (cu
