
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

// =====================================
// MOUNTAIN CITY ONLINE
// =====================================

const $ = (id) => document.getElementById(id);

const menu = $("menu");
const lobby = $("lobby");
const game = $("game");

const createButton = $("createRoom");
const joinButton = $("joinRoom");
const enterButton = $("enterWorld");
const leaveButton = $("leaveLobby");

const statusText = $("menuStatus");
const roomCodeInput = $("roomCode");
const playerNameInput = $("playerName");

const joystick = $("joystick");
const joystickKnob = $("joystickKnob");

let socket = null;
let roomCodeValue = "";
let myId = null;
let playerName = "Player";

let players = {};
let vehicles = {};

let scene, camera, renderer, clock;
let localPlayer;
let playerMeshes = {};
let vehicleMeshes = {};

let worldStarted = false;
let currentVehicle = null;

let moveX = 0;
let moveY = 0;
let running = false;

let cameraAngle = 0;
let cameraDistance = 8;
let cameraDragging = false;
let lastCameraX = 0;

let joystickPointer = null;
let lastNetworkUpdate = 0;

const playerSpeed = 5;
const runSpeed = 8;

// =====================================
// SOCKET CONNECTION
// =====================================

if (!window.SERVER_URL) {
  statusText.textContent = "SERVER_URL tidak ditemukan di config.js";
} else if (!window.io) {
  statusText.textContent = "Socket.IO belum dimuat.";
} else {
  socket = window.io(window.SERVER_URL, {
    transports: ["websocket", "polling"]
  });

  socket.on("connect", () => {
    myId = socket.id;
    statusText.textContent = "Server terhubung!";
    console.log("Terhubung:", myId);
  });

  socket.on("connect_error", (error) => {
    statusText.textContent = "Koneksi gagal: " + error.message;
    console.error(error);
  });

  socket.on("disconnect", () => {
    statusText.textContent = "Koneksi server terputus.";
  });

  socket.on("roomUpdate", (data) => {
    if (!data) return;

    if (data.players) {
      players = data.players;
    }

    if (data.vehicles) {
      vehicles = data.vehicles;
    }

    updateLobby();
    updateWorldObjects();
  });

  socket.on("worldUpdate", (data) => {
    if (!data || !data.id || data.id === myId) return;

    if (!players[data.id]) {
      players[data.id] = {
        id: data.id,
        name: "Player",
        color: "#42a5f5"
      };
    }

    Object.assign(players[data.id], data);

    updateRemotePlayer(data.id, data);
  });

  socket.on("vehicleUpdate", (data) => {
    if (!data || !data.id) return;

    if (!vehicles[data.id]) {
      vehicles[data.id] = {};
    }

    Object.assign(vehicles[data.id], data);
    updateVehicle(data.id);
  });
}

// =====================================
// MENU DAN LOBBY
// =====================================

function showScreen(screen) {
  menu.classList.add("hidden");
  lobby.classList.add("hidden");
  game.classList.add("hidden");

  screen.classList.remove("hidden");
}

function updateLobby() {
  $("roomCodeDisplay").textContent = roomCodeValue || "------";

  const playerIds = Object.keys(players);
  $("playerCount").textContent = playerIds.length + "/10";

  const list = $("playerList");
  list.innerHTML = "";

  playerIds.forEach((id) => {
    const player = players[id];

    const item = document.createElement("p");
    item.textContent =
      (player.name || "Player") +
      (player.host ? " (Host)" : "") +
      (id === myId ? " - Kamu" : "");

    list.appendChild(item);
  });
}

// BUAT DUNIA
createButton.addEventListener("click", () => {
  if (!socket || !socket.connected) {
    statusText.textContent = "Menunggu koneksi server...";
    return;
  }

  playerName = playerNameInput.value.trim() || "Player";

  statusText.textContent = "Membuat dunia...";

  socket.emit("createRoom", {
    name: playerName,
    color: "#ff4444"
  }, (result) => {
    console.log("HASIL CREATE ROOM:", result);

    if (result && result.ok) {
      roomCodeValue = result.code;
      showScreen(lobby);
      updateLobby();
    } else {
      statusText.textContent =
        "Gagal membuat dunia: " +
        (result?.error || "Coba lagi.");
    }
  });
});

// GABUNG DUNIA
joinButton.addEventListener("click", () => {
  if (!socket || !socket.connected) {
    statusText.textContent = "Server belum terhubung.";
    return;
  }

  playerName = playerNameInput.value.trim() || "Player";

  const code = roomCodeInput.value.trim().toUpperCase();

  if (!code) {
    statusText.textContent = "Masukkan kode dunia!";
    return;
  }

  statusText.textContent = "Menggabungkan dunia...";

  socket.emit("joinRoom", {
    code,
    name: playerName,
    color: "#42a5f5"
  }, (result) => {
    console.log("HASIL JOIN ROOM:", result);

    if (result && result.ok) {
      roomCodeValue = code;
      showScreen(lobby);
      updateLobby();
    } else {
      statusText.textContent =
        "Gagal bergabung: " +
        (result?.error || "Kode dunia salah.");
    }
  });
});

// MASUK DUNIA
enterButton.addEventListener("click", () => {
  showScreen(game);

  if (!worldStarted) {
    createWorld();
    worldStarted = true;
    animate();
  }
});

// KELUAR LOBBY
leaveButton.addEventListener("click", () => {
  if (socket && roomCodeValue) {
    socket.emit("leaveRoom", roomCodeValue);
  }

  roomCodeValue = "";
  players = {};
  vehicles = {};

  showScreen(menu);
  statusText.textContent = "Kamu keluar dari dunia.";
});

// =====================================
// MEMBUAT DUNIA 3D
// =====================================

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

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);

  renderer.domElement.style.position = "absolute";
  renderer.domElement.style.inset = "0";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  renderer.domElement.style.zIndex = "0";
  renderer.domElement.style.touchAction = "none";

  game.appendChild(renderer.domElement);

  clock = new THREE.Clock();

  const ambient = new THREE.HemisphereLight(
    0xffffff,
    0x52634c,
    2
  );
  scene.add(ambient);

  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.position.set(30, 50, 20);
  scene.add(sun);

  createGround();
  createRoads();
  createBuildings();
  createTrees();
  createLocalPlayer();
  createVehicles();

  updateWorldObjects();

  camera.position.set(0, 6, 10);
  camera.lookAt(0, 1, 0);

  window.addEventListener("resize", resizeWorld);
  setupCameraControls();

  $("gameInfo").style.zIndex = "5";
  $("controls").style.zIndex = "5";
  $("interaction").style.zIndex = "5";
}

// =====================================
// LINGKUNGAN
// =====================================

function createGround() {
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(500, 500),
    new THREE.MeshLambertMaterial({ color: 0x4b8750 })
  );

  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.05;
  scene.add(ground);
}

function createRoads() {
  const roadMaterial = new THREE.MeshLambertMaterial({
    color: 0x333940
  });

  const road1 = new THREE.Mesh(
    new THREE.BoxGeometry(16, 0.08, 500),
    roadMaterial
  );

  road1.position.set(0, 0, 0);
  scene.add(road1);

  const road2 = new THREE.Mesh(
    new THREE.BoxGeometry(500, 0.08, 16),
    roadMaterial
  );

  road2.position.set(0, 0.01, -35);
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

    if (Math.abs(x) < 13) x += x < 0 ? -18 : 18;
    if (Math.abs(z + 35) < 13) z += 20;

    building.position.set(x, height / 2, z);
    scene.add(building);
  }
}

function createTrees() {
  for (let i = 0; i < 65; i++) {
    const x = (Math.random() - 0.5) * 180;
    const z = (Math.random() - 0.5) * 220;

    if (Math.abs(x) < 12) continue;

    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.3, 2, 6),
      new THREE.MeshLambertMaterial({ color: 0x654321 })
    );

    trunk.position.set(x, 1, z);
    scene.add(trunk);

    const leaves = new THREE.Mesh(
      new THREE.ConeGeometry(1.5, 4, 7),
      new THREE.MeshLambertMaterial({ color: 0x176b38 })
    );

    leaves.position.set(x, 3.5, z);
    scene.add(leaves);
  }
}

// =====================================
// KARAKTER
// =====================================

function makeCharacter(color) {
  const group = new THREE.Group();

  const material = new THREE.MeshLambertMaterial({
    color: color || 0xff4444
  });

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.8, 1.1, 0.45),
    material
  );

  body.position.y = 1.1;
  group.add(body);

  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 10, 8),
    new THREE.MeshLambertMaterial({ color: 0xffd0a0 })
  );

  head.position.y = 1.9;
  group.add(head);

  return group;
}

function createLocalPlayer() {
  localPlayer = makeCharacter(0xff4444);
  localPlayer.position.set(0, 0, 5);
  scene.add(localPlayer);
}

function updateRemotePlayer(id, data) {
  if (!scene) return;

  if (!playerMeshes[id]) {
    const color = data.color || "#42a5f5";
    playerMeshes[id] = makeCharacter(color);
    scene.add(playerMeshes[id]);
  }

  const mesh = playerMeshes[id];

  if (typeof data.x === "number") mesh.position.x = data.x;
  if (typeof data.y === "number") mesh.position.y = data.y;
  if (typeof data.z === "number") mesh.position.z = data.z;
  if (typeof data.rot === "number") mesh.rotation.y = data.rot;
}

function updateWorldObjects() {
  if (!scene) return;

  Object.keys(players).forEach((id) => {
    if (id === myId) return;

    const player = players[id];

    if (player && typeof player.x === "number") {
      updateRemotePlayer(id, player);
    }
  });

  Object.keys(vehicles).forEach((id) => {
    updateVehicle(id);
  });
}

// =====================================
// MOBIL
// =====================================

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

  const wheelPositions = [
    [-1, 0.35, -1.25],
    [1, 0.35, -1.25],
    [-1, 0.35, 1.25],
    [1, 0.35, 1.25]
  ];

  wheelPositions.forEach((pos) => {
    const wheel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.38, 0.38, 0.22, 10),
      wheelMaterial
    );

    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(pos[0], pos[1], pos[2]);
    car.add(wheel);
  });

  return car;
}

function createVehicles() {
  const car1 = makeCar(0xd62828);
  car1.position.set(4, 0, 5);
  scene.add(car1);
  vehicleMeshes["jdm-1"] = car1;

  const car2 = makeCar(0x246bce);
  car2.position.set(-4, 0, -15);
  scene.add(car2);
  vehicleMeshes["jdm-2"] = car2;
}

function updateVehicle(id) {
  const data = vehicles[id];
  const mesh = vehicleMeshes[id];

  if (!data || !mesh) return;

  if (typeof data.x === "number") mesh.position.x = data.x;
  if (typeof data.y === "number") mesh.position.y = data.y;
  if (typeof data.z === "number") mesh.position.z = data.z;
  if (typeof data.rot === "number") mesh.rotation.y = data.rot;
}

// =====================================
// INTERAKSI MOBIL
// =====================================

$("interactButton").addEventListener("click", () => {
  if (!worldStarted || !socket) return;

  if (currentVehicle) {
    exitVehicle();
    return;
  }

  let nearestId = null;
  let nearestDistance = Infinity;

  Object.keys(vehicleMeshes).forEach((id) => {
    const car = vehicleMeshes[id];

    const distance = localPlayer.position.distanceTo(car.position);

    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestId = id;
    }
  });

  if (!nearestId || nearestDistance > 5) {
    statusMessage("Dekati mobil untuk masuk.");
    return;
  }

  socket.emit("enterVehicle", nearestId, (result) => {
    if (result && result.ok) {
      currentVehicle = nearestId;
      statusMessage("Kamu masuk ke mobil!");

      if (result.vehicle) {
        vehicles[nearestId] = result.vehicle;
        updateVehicle(nearestId);
      }
    } else {
      statusMessage(result?.error || "Mobil sedang digunakan.");
    }
  });
});

function exitVehicle() {
  if (!socket || !currentVehicle) return;

  socket.emit("leaveVehicle", (result) => {
    if (result && result.ok) {
      currentVehicle = null;

      if (typeof result.x === "number") {
        localPlayer.position.x = result.x;
      }

      if (typeof result.z === "number") {
        localPlayer.position.z = result.z;
      }

      statusMessage("Kamu keluar dari mobil.");
    }
  });
}

$("exitButton").addEventListener("click", () => {
  if (currentVehicle) {
    exitVehicle();
  } else {
    statusMessage("Kamu sedang berjalan.");
  }
});

// =====================================
// JOYSTICK
// =====================================

function resetJoystick() {
  moveX = 0;
  moveY = 0;
  joystickPointer = null;

  joystickKnob.style.transform = "translate(0px, 0px)";
}

joystick.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  event.stopPropagation();

  joystickPointer = event.pointerId;
  joystick.setPointerCapture(event.pointerId);

  moveJoystick(event);
});

joystick.addEventListener("pointermove", (event) => {
  if (event.pointerId !== joystickPointer) return;

  event.preventDefault();
  moveJoystick(event);
});

joystick.addEventListener("pointerup", (event) => {
  if (event.pointerId === joystickPointer) resetJoystick();
});

joystick.addEventListener("pointercancel", resetJoystick);

function moveJoystick(event) {
  const rect = joystick.getBoundingClientRect();

  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;

  let dx = event.clientX - centerX;
  let dy = event.clientY - centerY;

  const maxDistance = rect.width * 0.32;
  const distance = Math.sqrt(dx * dx + dy * dy);

  if (distance > maxDistance) {
    dx = (dx / distance) * maxDistance;
    dy = (dy / distance) * maxDistance;
  }

  moveX = dx / maxDistance;
  moveY = dy / maxDistance;

  joystickKnob.style.transform =
    `translate(${dx}px, ${dy}px)`;
}

// =====================================
// TOMBOL LARI
// =====================================

$("runButton").addEventListener("pointerdown", (event) => {
  event.preventDefault();
  running = true;
});

$("runButton").addEventListener("pointerup", () => {
  running = false;
});

$("runButton").addEventListener("pointerleave", () => {
  running = false;
});

$("runButton").addEventListener("pointercancel", () => {
  running = false;
});

// =====================================
// KAMERA - GESER LAYAR
// =====================================

function setupCameraControls() {
  renderer.domElement.addEventListener("pointerdown", (event) => {
    cameraDragging = true;
    lastCameraX = event.clientX;
  });

  window.addEventListener("pointermove", (event) => {
    if (!cameraDragging) return;

    const delta = event.clientX - lastCameraX;
    lastCameraX = event.clientX;

    cameraAngle -= delta * 0.006;
  });

  window.addEventListener("pointerup", () => {
    cameraDragging = false;
  });

  window.addEventListener("pointercancel", () => {
    cameraDragging = false;
  });
}

// =====================================
// PERGERAKAN
// =====================================

function updateMovement(delta) {
  if (!localPlayer) return;

  const inputX = moveX;
  const inputY = -moveY;

  if (Math.abs(inputX) < 0.08 && Math.abs(inputY) < 0.08) {
    return;
  }

  const speed = running ? runSpeed : playerSpeed;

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

  direction.addScaledVector(forward, inputY);
  direction.addScaledVector(right, inputX);

  if (direction.lengthSq() > 0) {
    direction.normalize();

    if (currentVehicle) {
      const car = vehicleMeshes[currentVehicle];

      if (car) {
        car.position.addScaledVector(direction, speed * delta);
        car.rotation.y = Math.atan2(direction.x, direction.z);
      }
    } else {
      localPlayer.position.addScaledVector(direction, speed * delta);
      localPlayer.rotation.y = Math.atan2(direction.x, direction.z);
    }
  }
}

// =====================================
// UPDATE SERVER
// =====================================

function sendWorldUpdate() {
  if (!socket || !socket.connected || !localPlayer) return;

  const now = Date.now();

  if (now - lastNetworkUpdate < 80) return;

  lastNetworkUpdate = now;

  const target = currentVehicle
    ? vehicleMeshes[currentVehicle]
    : localPlayer;

  socket.emit("worldUpdate", {
    x: target.position.x,
    y: target.position.y,
    z: target.position.z,
    rot: target.rotation.y,
    moving: Math.abs(moveX) > 0.08 || Math.abs(moveY) > 0.08,
    vehicle: currentVehicle
  });
}

// =====================================
// KAMERA MENGIKUTI PEMAIN
// =====================================

function updateCamera() {
  if (!localPlayer || !camera) return;

  const target = currentVehicle
    ? vehicleMeshes[currentVehicle]
    : localPlayer;

  if (!target) return;

  const offset = new THREE.Vector3(
    Math.sin(cameraAngle) * cameraDistance,
    5,
    Math.cos(cameraAngle) * cameraDistance
  );

  const desiredPosition = target.position.clone().add(offset);

  camera.position.lerp(desiredPosition, 0.12);

  const lookTarget = target.position.clone();
  lookTarget.y += 1.2;

  camera.lookAt(lookTarget);
}

// =====================================
// LOOP GAME
// =====================================

function animate() {
  if (!worldStarted) return;

  requestAnimationFrame(animate);

  const delta = Math.min(clock.getDelta(), 0.05);

  updateMovement(delta);
  updateCamera();
  sendWorldUpdate();

  renderer.render(scene, camera);
}

// =====================================
// RESIZE
// =====================================

function resizeWorld() {
  if (!camera || !renderer) return;

  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();

  renderer.setSize(window.innerWidth, window.innerHeight);
}

// =====================================
// STATUS GAME
// =====================================

function statusMessage(message) {
  let info = document.getElementById("gameMessage");

  if (!info) {
    info = document.createElement("div");
    info.id = "gameMessage";

    info
