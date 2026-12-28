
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
let characters = {};
let scene, camera, renderer, clock;
let me;
let running = false;
let inWorld = false;

const keys = {};
const joystick = { x: 0, y: 0 };
let rotation = 0;

let cameraYaw = 0;
let cameraPitch = 0.35;

let verticalVelocity = 0;
let grounded = true;
let jumpRequested = false;

let cameraPointer = null;
let lastPointerX = 0;
let lastPointerY = 0;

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
      updateLobby();
      syncCharacters();
    });

    socket.on("worldUpdate", data => {
      if (!data || data.id === myId) return;

      if (!players[data.id]) {
        players[data.id] = data;
      } else {
        Object.assign(players[data.id], data);
      }

      syncCharacters();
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

  const sun = new THREE.HemisphereLight(0xffffff, 0x78966a, 2);
  scene.add(sun);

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

  // Bangunan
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

    const building = box(
      scene, x, height / 2, z,
      width, height, depth,
      colors[i % colors.length]
    );

    box(
      building,
      0, 0.5, 0,
      0.2, 0.2, 0.2,
      0xffffff
    );

    // Jendela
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

  const skin = material(0xffc28d);
  const shirt = material(color);
  const pants = material(0x263d62);
  const shoes = material(0x252525);

  // Kepala
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 12, 10),
    skin
  );
  head.position.y = 1.75;
  group.add(head);

  // Rambut
  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.33, 10, 8),
    material(0x29211d)
  );
  hair.position.set(0, 1.94, 0);
  hair.scale.y = 0.55;
  group.add(hair);

  // Badan
  box(group, 0, 1.15, 0, 0.75, 0.85, 0.4, color);

  // Kaki
  const leftLeg = box(group, -0.2, 0.48, 0, 0.25, 0.65, 0.28, 0x263d62);
  const rightLeg = box(group, 0.2, 0.48, 0, 0.25, 0.65, 0.28, 0x263d62);

  // Tangan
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

  clock = new THREE.Clock();

  createCity();

  me = createCharacter(0xffad54);
  scene.add(me.group);

  me.group.position.set(0, 0, 5);

  camera.position.set(0, 5, 11);

  syncCharacters();

  animate();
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

function animate() {
  if (!inWorld) return;

  requestAnimationFrame(animate);

  const delta = Math.min(clock.getDelta(), 0.05);

  const forward =
    (keys["KeyW"] || keys["ArrowUp"] ? 1 : 0) -
    (keys["KeyS"] || keys["ArrowDown"] ? 1 : 0) -
    joystick.y;

  const sideways =
    (keys["KeyD"] || keys["ArrowRight"] ? 1 : 0) -
    (keys["KeyA"] || keys["ArrowLeft"] ? 1 : 0) +
    joystick.x;

  const moving = Math.abs(forward) > 0.1 ||
                 Math.abs(sideways) > 0.1;

  const speed = running ? 9 : 5;

  if (moving) {
    rotation += sideways * delta * 2.5;
    me.group.rotation.y = rotation;

    const direction = new THREE.Vector3(
      -Math.sin(rotation),
      0,
      -Math.cos(rotation)
    );

    me.group.position.addScaledVector(
      direction,
      forward * speed * delta
    );
  }

  animateCharacter(me, moving, delta);

  const target = new THREE.Vector3(
    me.group.position.x + Math.sin(rotation) * 7,
    5,
    me.group.position.z + Math.cos(rotation) * 7
  );

  camera.position.lerp(target, 0.08);

  const look = me.group.position.clone();
  look.y += 1.2;
  camera.lookAt(look);

  for (const character of Object.values(characters)) {
    animateCharacter(character, false, delta);
  }

  if (socket?.connected && Math.random() < 0.35) {
    socket.emit("worldUpdate", {
      x: me.group.position.x,
      y: me.group.position.y,
      z: me.group.position.z,
      rot: rotation,
      moving,
      vehicle: null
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

joystickElement.addEventListener("pointerdown", e => {
  pointerId = e.pointerId;
  joystickElement.setPointerCapture(pointerId);
  moveJoystick(e);
});

joystickElement.addEventListener("pointermove", e => {
  if (e.pointerId === pointerId) moveJoystick(e);
});

function moveJoystick(e) {
  const rect = joystickElement.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;

  let dx = (e.clientX - cx) / (rect.width / 2);
  let dy = (e.clientY - cy) / (rect.height / 2);

  const length = Math.hypot(dx, dy);

  if (length > 1) {
    dx /= length;
    dy /= length;
  }

  joystick.x = dx;
  joystick.y = dy;

  knob.style.left = (50 + dx * 35) + "%";
  knob.style.top = (50 + dy * 35) + "%";
}

function resetJoystick() {
  pointerId = null;
  joystick.x = 0;
  joystick.y = 0;
  knob.style.left = "50%";
  knob.style.top = "50%";
}

joystickElement.addEventListener("pointerup", resetJoystick);
joystickElement.addEventListener("pointercancel", resetJoystick);
joystickElement.addEventListener("lostpointercapture", resetJoystick);

$("runButton").addEventListener("pointerdown", () => {
  running = true;
});

$("runButton").addEventListener("pointerup", () => {
  running = false;
});

$("runButton").addEventListener("pointercancel", () => {
  running = false;
});

$("exitButton").onclick = () => {
  inWorld = false;

  if (renderer) {
    renderer.dispose();
    renderer.domElement.remove();
    renderer = null;
  }

  if (socket && roomCode) {
    socket.emit("leaveRoom", roomCode);
  }

  roomCode = "";
  players = {};
  characters = {};
  showScreen(menu);
};

$("interactButton").onclick = () => {
  // Fitur interaksi kendaraan akan ditambahkan berikutnya.
};

window.addEventListener("resize", () => {
  if (!camera || !renderer) return;

  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();

  renderer.setSize(window.innerWidth, window.innerHeight);
});
