
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

const $ = id => document.getElementById(id);

const menu = $("menu");
const lobby = $("lobby");
const game = $("game");
const status = $("menuStatus");

let socket;
let roomCode = "";
let myId = "";
let players = {};
let vehiclesData = {};
let characters = {};
let cars = {};

let scene, camera, renderer, clock;
let me;

let running = false;
let inWorld = false;
let currentVehicle = null;
let carSpeed = 0;

const keys = {};
const joystick = { x: 0, y: 0 };

const driveKeys = {
  left: false,
  right: false,
  gas: false,
  brake: false
};

let rotation = 0;
let cameraYaw = 0;
let cameraPitch = 0.35;

let verticalVelocity = 0;
let grounded = true;
let jumpRequested = false;

let cameraPointer = null;
let lastPointerX = 0;
let lastPointerY = 0;

let networkTimer = 0;

const SERVER = window.SERVER_URL;

function setStatus(message) {
  status.textContent = message;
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

  if (!socket) {
    socket = io(SERVER, {
      transports: ["websocket", "polling"]
    });

    socket.on("connect", () => {
      myId = socket.id;
    });

    socket.on("connect_error", () => {
      setStatus("Tidak bisa terhubung ke server.");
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
      if (!data) return;

      vehiclesData[data.id] = data;
      syncVehicles();
    });

    socket.on("disconnect", () => {
      setStatus("Koneksi terputus.");
    });
  }

  return true;
}

function createRoom() {
  if (!connectServer()) return;

  const name = $("playerName").value.trim() || "Player";

  setStatus("Menghubungkan ke server...");

  socket.emit("createRoom", {
    name,
    color: "#ffad54"
  }, result => {
    if (!result?.ok) {
      setStatus(result?.error || "Gagal membuat dunia.");
      return;
    }

    roomCode = result.code;
    $("roomCodeDisplay").textContent = roomCode;
    showScreen(lobby);
  });
}

function joinRoom() {
  if (!connectServer()) return;

  const name = $("playerName").value.trim() || "Player";
  const code = $("roomCode").value.trim().toUpperCase();

  if (!code) {
    setStatus("Masukkan kode dunia.");
    return;
  }

  setStatus("Mencari dunia...");

  socket.emit("joinRoom", {
    code,
    name,
    color: "#54a8ff"
  }, result => {
    if (!result?.ok) {
      setStatus(result?.error || "Gagal bergabung.");
      return;
    }

    roomCode = code;
    $("roomCodeDisplay").textContent = roomCode;
    showScreen(lobby);
  });
}

function updateLobby() {
  const list = $("playerList");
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

$("createRoom").onclick = createRoom;
$("joinRoom").onclick = joinRoom;

$("leaveLobby").onclick = () => {
  if (socket && roomCode) socket.emit("leaveRoom", roomCode);

  roomCode = "";
  players = {};
  vehiclesData = {};

  showScreen(menu);
};

$("enterWorld").onclick = () => {
  if (!socket?.connected) {
    setStatus("Koneksi server terputus.");
    showScreen(menu);
    return;
  }

  startWorld();
};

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

function createCity() {
  scene.background = new THREE.Color(0x91d5f5);
  scene.fog = new THREE.Fog(0x91d5f5, 65, 190);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x78966a, 2));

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

  // Jalan utama
  box(scene, 0, 0.02, 0, 18, 0.12, 220, 0x444950);
  box(scene, 0, 0.04, 0, 0.18, 0.02, 220, 0xf5d76e);

  // Trotoar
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

  // Pohon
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

  const leftLeg = box(group, -0.2, 0.48, 0, 0.25, 0.65, 0.28, 0x263d62);
  const rightLeg = box(group, 0.2, 0.48, 0, 0.25, 0.65, 0.28, 0x263d62);

  const leftArm = box(group, -0.5, 1.15, 0, 0.22, 0.7, 0.25, color);
  const rightArm = box(group, 0.5, 1.15, 0, 0.22, 0.7, 0.25, color);

  return {
    group,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    walkTime: 0
  };
}

// Model mobil JDM
function createCar(color = 0xe83c45) {
  const group = new THREE.Group();

  // Bodi bawah
  box(group, 0, 0.65, 0, 2, 0.65, 4, color);

  // Kap depan
  box(group, 0, 0.95, -1.35, 1.9, 0.3, 1.2, color);

  // Kabin
  box(group, 0, 1.35, 0.35, 1.55, 0.8, 1.9, 0x263747);

  // Atap
  box(group, 0, 1.78, 0.4, 1.5, 0.12, 1.65, color);

  // Kaca depan
  box(group, 0, 1.43, -0.62, 1.3, 0.55, 0.08, 0x8ed9ee);

  // Kaca belakang
  box(group, 0, 1.43, 1.32, 1.3, 0.55, 0.08, 0x8ed9ee);

  // Lampu depan
  box(group, -0.65, 0.85, -2.02, 0.45, 0.18, 0.06, 0xfff3b0);
  box(group, 0.65, 0.85, -2.02, 0.45, 0.18, 0.06, 0xfff3b0);

  // Lampu belakang
  box(group, -0.65, 0.85, 2.02, 0.4, 0.18, 0.06, 0xff2525);
  box(group, 0.65, 0.85, 2.02, 0.4, 0.18, 0.06, 0xff2525);

  // Roda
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

    const car = cars[id];

    car.group.position.set(
      Number(data.x) || 0,
      0,
      Number(data.z) || 0
    );

    car.group.rotation.y = Number(data.rot) || 0;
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

  $("onlineCount").textContent =
    "Online: " + Object.keys(players).length;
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
    zIndex: "20"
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
    zIndex: "10"
  });

  game.appendChild(button);

  button.addEventListener("pointerdown", e => {
    e.preventDefault();
    jumpRequested = true;
  });
}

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
}

function updateControlVisibility() {
  const driving = Boolean(currentVehicle);

  $("driveControls").style.display = driving ? "grid" : "none";
  $("joystick").style.display = driving ? "none" : "block";
  $("runButton").style.display = driving ? "none" : "block";
  $("jumpButton").style.display = driving ? "none" : "block";

  $("interactButton").textContent = driving
    ? "KELUAR MOBIL"
    : "MASUK MOBIL";
}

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

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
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

function findNearestVehicle() {
  let nearest = null;
  let nearestDistance = 5;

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
    if (!result?.ok) {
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
    if (!result?.ok) return;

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

$("interactButton").onclick = () => {
  if (!socket?.connected) return;

  if (currentVehicle) {
    leaveVehicle();
  } else {
    enterVehicle();
  }
};

function updateOnFoot(delta) {
  let forward =
    (keys["KeyW"] || keys["ArrowUp"] ? 1 : 0) -
    (keys["KeyS"] || keys["ArrowDown"] ? 1 : 0) -
    joystick.y;

  let sideways =
    (keys["KeyD"] || keys["ArrowRight"] ? 1 : 0) -
    (keys["KeyA"] || keys["ArrowLeft"] ? 1 : 0) +
    joystick.x;

  const length = Math.hypot(forward, sideways);

  if (length > 1) {
    forward /= length;
    sideways /= length;
  }

  const moving = length > 0.1;
  const speed = running ? 9 : 5;

  const forwardX = -Math.sin(cameraYaw);
  const forwardZ = -Math.cos(cameraYaw);

  const rightX = Math.cos(cameraYaw);
  const rightZ = -Math.sin(cameraYaw);

  const moveX = rightX * sideways + forwardX * forward;
  const moveZ = rightZ * sideways + forwardZ * forward;

  if (moving) {
    me.group.position.x += moveX * speed * delta;
    me.group.position.z += moveZ * speed * delta;

    rotation = Math.atan2(-moveX, -moveZ);
    me.group.rotation.y = rotation;
  }

  if (jumpRequested && grounded) {
    verticalVelocity = 7;
    grounded = false;
  }

  jumpRequested = false;

  verticalVelocity -= 18 * delta;
  me.group.position.y += verticalVelocity * delta;

  if (me.group.position.y <= 0) {
    me.group.position.y = 0;
    verticalVelocity = 0;
    grounded = true;
  }

  animateCharacter(me, moving, delta);

  return moving;
}

function updateDriving(delta) {
  const car = cars[currentVehicle];

  if (!car) return false;

  const vehicle = vehiclesData[currentVehicle];

  if (driveKeys.left) {
    vehicle.rot += 1.8 * delta;
  }

  if (driveKeys.right) {
    vehicle.rot -= 1.8 * delta;
  }

  if (driveKeys.gas) {
    carSpeed += 14 * delta;
  } else if (driveKeys.brake) {
    if (carSpeed > 0) {
      carSpeed -= 22 * delta;
    } else {
      carSpeed -= 8 * delta;
    }
  } else {
    carSpeed *= Math.pow(0.94, delta * 60);
  }

  carSpeed = THREE.MathUtils.clamp(carSpeed, -9, 25);

  const forwardX = -Math.sin(vehicle.rot);
  const forwardZ = -Math.cos(vehicle.rot);

  vehicle.x += forwardX * carSpeed * delta;
  vehicle.z += forwardZ * carSpeed * delta;

  car.group.position.set(vehicle.x, 0, vehicle.z);
  car.group.rotation.y = vehicle.rot;

  for (const wheel of car.wheels) {
    wheel.rotation.x += carSpeed * delta * 0.8;
  }

  me.group.position.set(vehicle.x, 0, vehicle.z);
  rotation = vehicle.rot;

  return Math.abs(carSpeed) > 0.5;
}

function animate() {
  if (!inWorld) return;

  requestAnimationFrame(animate);

  const delta = Math.min(clock.getDelta(), 0.05);

  let moving = false;

  if (currentVehicle) {
    moving = updateDriving(delta);
  } else {
    moving = updateOnFoot(delta);
  }

  const targetObject = currentVehicle
    ? cars[currentVehicle].group
    : me.group;

  const distance = currentVehicle ? 11 : 8;

  const cameraPosition = new THREE.Vector3(
    targetObject.position.x + Math.sin(cameraYaw) * distance,
    targetObject.position.y + 2 + cameraPitch * 5,
    targetObject.position.z + Math.cos(cameraYaw) * distance
  );

  camera.position.lerp(cameraPosition, 0.12);

  const look = targetObject.position.clone();
  look.y += currentVehicle ? 1.2 : 1.3;

  camera.lookAt(look);

  for (const character of Object.values(characters)) {
    animateCharacter(character, false, delta);
  }

  networkTimer += delta;

  if (socket?.connected && networkTimer >= 0.08) {
    networkTimer = 0;

    socket.emit("worldUpdate", {
      x: me.group.position.x,
      y: me.group.position.y,
      z: me.group.position.z,
      rot: rotation,
      moving,
      vehicle: currentVehicle
    });
  }

  renderer.render(scene, camera);
}

// Keyboard
window.addEventListener("keydown", e => {
  keys[e.code] = true;

  if (e.code === "ShiftLeft" || e.code === "ShiftRight") {
    running = true;
  }

  if (e.code === "Space") {
    jumpRequested = true;
  }
});

window.addEventListener("keyup", e => {
  keys[e.code] = false;

  if (e.code === "ShiftLeft" || e.code === "ShiftRight") {
    running = false;
  }
});

// Joystick
const joystickElement = $("joystick");
const knob = $("joystickKnob");

let pointerId = null;

j
