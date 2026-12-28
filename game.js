
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";
import { io } from "https://cdn.socket.io/4.8.1/socket.io.esm.min.js";

// ======================================
// ELEMEN HTML
// ======================================

const $ = id => document.getElementById(id);

const menu = $("menu");
const lobby = $("lobby");
const game = $("game");
const statusText = $("menuStatus");

// ======================================
// KONEKSI SERVER
// ======================================

const socket = io(window.SERVER_URL, {
  transports: ["websocket", "polling"],
  reconnection: true
});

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
let lastCameraX = 0;
let lastCameraY = 0;

let joystickPointer = null;
let lastNetworkUpdate = 0;
let gameMessageTimer = null;

const SPEED = 5;
const RUN_SPEED = 8;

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

  button.textContent = message;
  button.style.display = "block";

  clearTimeout(gameMessageTimer);

  gameMessageTimer = setTimeout(() => {
    if (currentVehicle) {
      button.textContent = "KELUAR MOBIL";
    } else {
      updateInteraction();
    }
  }, 1800);
}

// ======================================
// KONEKSI SOCKET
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
// PEMBARUAN ROOM
// ======================================

socket.on("roomUpdate", data => {
  if (!data) return;

  players = data.players || {};
  vehicles = data.vehicles || {};

  updateLobbyList();
  updateAllRemotePlayers();
  updateAllVehicles();
});

socket.on("worldUpdate", data => {
  if (!data || !data.id || data.id === myId) return;

  if (!players[data.id]) {
    players[data.id] = {
      id: data.id,
      name: "Player",
      color: "#54a8ff"
    };
  }

  Object.assign(players[data.id], data);

  updateRemotePlayer(data.id);
});

socket.on("vehicleUpdate", data => {
  if (!data || !data.id) return;

  if (!vehicles[data.id]) {
    vehicles[data.id] = {};
  }

  Object.assign(vehicles[data.id], data);

  updateVehicleMesh(data.id);
});

// ======================================
// BUAT DUNIA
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
    console.log("HASIL CREATE ROOM:", result);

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
// GABUNG DUNIA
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
    console.log("HASIL JOIN ROOM:", result);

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
// DAFTAR PEMAIN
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
      (p.name || "Player") +
      (id === myId ? " (Kamu)" : "");

    list.appendChild(item);
  });
}

// ======================================
// KELUAR LOBBY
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
// MASUK DUNIA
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
// MEMBUAT DUNIA 3D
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

  game.insertBefore(
    renderer.domElement,
    $("gameInfo")
  );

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

  $("gameInfo").style.zIndex = "5";
  $("controls").style.zIndex = "5";
  $("interaction").style.zIndex = "5";

  window.addEventListener("resize", resizeWorld);
}

// ======================================
// PENCAHAYAAN
// ======================================

function createLighting() {
  const ambient = new THREE.HemisphereLight(
    0xffffff,
    0x52634c,
    2
  );

  scene.add(ambient);

  const sunlight = new THREE.DirectionalLight(
    0xffffff,
    2
  );

  sunlight.position.set(30, 50, 20);

  scene.add(sunlight);
}

// ======================================
// TANAH
// ======================================

function createGround() {
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(500, 500),
    new THREE.MeshLambertMaterial({
      color: 0x4b8750
    })
  );

  ground.rotation.x = -Math.PI / 2;

  ground.position.y = -0.05;

  scene.add(ground);
}

// ======================================
// JALAN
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
// BANGUNAN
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
    const width = 5 + Math.random() * 7;
    const height = 5 + Math.random() * 18;
    const depth = 5 + Math.random() * 8;

    const building = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      new THREE.MeshLambertMaterial({
        color: colors[i % colors.length]
      })
    );

    let x = (Math.random() - 0.5) * 130;
    let z = (Math.random() - 0.5) * 180;

    if (Math.abs(x) < 13) {
      x += x < 0 ? -18 : 18;
    }

    if (Math.abs(z + 35) < 13) {
      z += 20;
    }

    building.position.set(
      x,
      height / 2,
      z
    );

    scene.add(building);
  }
}

// ======================================
// POHON
// ======================================

function createTrees() {
  const trunkMaterial = new THREE.MeshLambertMaterial({
    color: 0x654321
  });

  const leafMaterial = new THREE.MeshLambertMaterial({
    color: 0x176b38
  });

  for (let i = 0; i < 65; i++) {
    const x = (Math.random() - 0.5) * 180;
    const z = (Math.random() - 0.5) * 220;

    if (Math.abs(x) < 12) continue;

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
// KARAKTER
// ======================================

function makeCharacter(color) {
  const group = new THREE.Group();

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.8, 1.1, 0.45),
    new THREE.MeshLambertMaterial({
      color: color || "#54a8ff"
    })
  );

  body.position.y = 1.1;

  group.add(body);

  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 10, 8),
    new THREE.MeshLambertMaterial({
      color: 0xffd0a0
    })
  );

  head.position.y = 1.9;

  group.add(head);

  return group;
}

function createLocalPlayer() {
  const me = players[myId];

  localPlayer = makeCharacter(
    me?.color || "#ff4444"
  );

  localPlayer.position.set(
    me?.x ?? 0,
    me?.y ?? 0,
    me?.z ?? 5
  );

  scene.add(localPlayer);
}

// ======================================
// PEMAIN LAIN
// ======================================

function updateRemotePlayer(id) {
  if (!scene || id === myId) return;

  const data = players[id];

  if (!data) return;

  if (!playerMeshes[id]) {
    playerMeshes[id] = makeCharacter(
      data.color || "#54a8ff"
    );

    scene.add(playerMeshes[id]);
  }

  const mesh = playerMeshes[id];

  mesh.position.set(
    data.x ?? 0,
    data.y ?? 0,
    data.z ?? 0
  );

  mesh.rotation.y = data.rot || 0;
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
// MOBIL
// ======================================

function makeCar(color) {
  const car = new THREE.Group();

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(2.1, 0.65, 4),
    new THREE.MeshLambertMaterial({
      color
    })
  );

  body.position.y = 0.65;

  car.add(body);

  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(1.55, 0.7, 1.8),
    new THREE.MeshLambertMaterial({
      color: 0x202b38
    })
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

  function reset() {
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

  base.addEventListener("pointerup", event => {
    if (event.pointerId === joystickPointer) {
      reset();
    }
  });

  base.addEventListener("pointercancel", reset);
}

// ======================================
// KAMERA
// ======================================

function setupCamera() {
  const canvas = renderer.domElement;

  canvas.addEventListener("pointerdown", event => {
    cameraDragging = true;

    lastCameraX = event.clientX;
    lastCameraY = event.clientY;
  });

  window.addEventListener("pointermove", event => {
    if (!cameraDragging) return;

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

  window.addEventListener("pointerup", () => {
    cameraDragging = false;
  });

  window.addEventListener("pointercancel", () => {
    cameraDragging = false;
  });
}

// ======================================
// LARI
// ======================================

function setupRunButton() {
  const button = $("runButton");

  button.addEventListener("pointerdown", event => {
    event.preventDefault();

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
// INTERAKSI MOBIL
// ======================================

$("interactButton").addEventListener("click", () => {
  if (!socket.connected || !localPlayer) return;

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
// TOMBOL KELUAR
// ======================================

$("exitButton").addEventListener("click", () => {
  if (currentVehicle) {
    exitVehicle();
  } else {
    showMessage("Kamu sedang berjalan.");
  }
});

// ======================================
// TOMBOL INTERAKSI
// ======================================

function updateInteraction() {
  const button = $("interactButton");

  if (!localPlayer) {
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
// GERAKAN KARAKTER DAN MOBIL
// ======================================

function updateMovement(delta) {
  if (!localPlayer) return;

  const x = moveX;
  const y = -moveY;

  if (
    Math.abs(x) < 0.05 &&
    Math.abs(y) < 0.05
  ) {
    return;
  }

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

direction.normalize();

const target = currentVehicle
  ? vehicleMeshes[currentVehicle]
  : localPlayer;

if (!target) return;

target.position.addScaledVector(
  direction,
  speed * delta
);

target.rotation.y = Math.atan2(
  direction.x,
  direction.z
);
}

// ======================================
// KIRIM DATA KE SERVER
// ======================================

function sendWorldUpdate() {
  if (!socket.connected || !localPlayer) return;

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
    vehicle: currentVehicle
  });
}

// ======================================
// KAMERA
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
// RESIZE LAYAR
// ======================================

function resizeWorld() {
  if (!camera || !renderer) return;

  camera.aspect =
    window.innerWidth / window.innerHeight;

  camera.updateProjectionMatrix();

  renderer.setSize(
    window.innerWidth,
    window.innerHeight
  );
}

// ======================================
// LOOP GAME
// ======================================

function animate() {
  requestAnimationFrame(animate);

  if (!renderer || !scene || !camera) return;

  const delta = Math.min(clock.getDelta(), 0.05);

  updateMovement(delta);
  updateCamera();
  updateInteraction();
  sendWorldUpdate();

  renderer.render(scene, camera);
}

// ======================================
// SELESAI
// ======================================

console.log("MOUNTAIN CITY GAME JS BERHASIL DIMUAT");
