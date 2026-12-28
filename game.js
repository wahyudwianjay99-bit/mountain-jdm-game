import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";
import { io } from "https://cdn.socket.io/4.8.1/socket.io.esm.min.js";

const $ = id => document.getElementById(id);

const menu = $("menu");
const lobby = $("lobby");
const game = $("game");

let socket = null;
let roomCode = "";
let myId = null;
let players = {};
let scene, camera, renderer, clock;
let character;
let worldStarted = false;

function showScreen(screen) {
  menu.classList.add("hidden");
  lobby.classList.add("hidden");
  game.classList.add("hidden");
  screen.classList.remove("hidden");
}

function connectServer() {
  return new Promise((resolve, reject) => {
    if (socket?.connected) return resolve();

    socket = io(window.SERVER_URL, {
      transports: ["websocket", "polling"]
    });

    socket.once("connect", () => {
      myId = socket.id;
      resolve();
    });

    socket.once("connect_error", error => {
      reject(error);
    });

    socket.on("roomUpdate", data => {
      updateLobby(data);
    });

    socket.on("worldUpdate", data => {
      updatePlayers(data);
    });
  });
}

async function createRoom() {
  try {
    $("menuStatus").textContent = "Menghubungkan...";
    await connectServer();

    const name = $("playerName").value.trim() || "Player";

    socket.emit("createRoom", {
      name,
      color: "#ff4444"
    }, result => {
      if (!result?.ok) {
        $("menuStatus").textContent = "Gagal membuat dunia.";
        return;
      }

      roomCode = result.code;
      showLobby();
    });
  } catch (error) {
    $("menuStatus").textContent = "Server gagal terhubung.";
    console.error(error);
  }
}

async function joinRoom() {
  try {
    $("menuStatus").textContent = "Menghubungkan...";
    await connectServer();

    const name = $("playerName").value.trim() || "Player";
    const code = $("roomCode").value.trim().toUpperCase();

    if (!code) {
      $("menuStatus").textContent = "Masukkan kode dunia.";
      return;
    }

    socket.emit("joinRoom", {
      code,
      name,
      color: "#4488ff"
    }, result => {
      if (!result?.ok) {
        $("menuStatus").textContent = "Kode dunia tidak ditemukan.";
        return;
      }

      roomCode = code;
      showLobby();
    });
  } catch (error) {
    $("menuStatus").textContent = "Server gagal terhubung.";
    console.error(error);
  }
}

function showLobby() {
  $("roomCodeDisplay").textContent = roomCode;
  showScreen(lobby);

  $("playerList").innerHTML = "<p>Memuat pemain...</p>";
}

function updateLobby(data) {
  if (!data) return;

  const list = Array.isArray(data.players)
    ? data.players
    : Object.values(data.players || {});

  $("playerCount").textContent = `${list.length}/10`;

  $("playerList").innerHTML = "";

  list.forEach(player => {
    const item = document.createElement("div");
    item.className = "player-item";
    item.textContent = player.name || "Player";
    $("playerList").appendChild(item);
  });
}

function leaveLobby() {
  if (socket && roomCode) {
    socket.emit("leaveRoom", roomCode);
  }

  roomCode = "";
  players = {};
  showScreen(menu);
}

function enterWorld() {
  showScreen(game);

  if (!worldStarted) {
    createWorld();
    worldStarted = true;
  }
}

function createWorld() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87ceeb);
  scene.fog = new THREE.Fog(0x87ceeb, 40, 180);

  camera = new THREE.PerspectiveCamera(
    70,
    window.innerWidth / window.innerHeight,
    0.1,
    500
  );

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));

  game.appendChild(renderer.domElement);

  clock = new THREE.Clock();

  const sunlight = new THREE.DirectionalLight(0xffffff, 2);
  sunlight.position.set(30, 50, 20);
  scene.add(sunlight);
  scene.add(new THREE.AmbientLight(0xffffff, 1));

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(500, 500),
    new THREE.MeshStandardMaterial({ color: 0x398b45 })
  );

  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(12, 300),
    new THREE.MeshStandardMaterial({ color: 0x333333 })
  );

  road.rotation.x = -Math.PI / 2;
  road.position.y = 0.03;
  scene.add(road);

  character = new THREE.Group();

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.8, 1.2, 0.5),
    new THREE.MeshStandardMaterial({ color: 0xff3333 })
  );

  body.position.y = 1;
  character.add(body);

  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.35, 16, 16),
    new THREE.MeshStandardMaterial({ color: 0xffcc99 })
  );

  head.position.y = 1.85;
  character.add(head);

  scene.add(character);

  camera.position.set(0, 5, 9);

  animate();
}

const movement = {
  forward: false,
  backward: false,
  left: false,
  right: false
};

function animate() {
  requestAnimationFrame(animate);

  if (!worldStarted) return;

  const delta = Math.min(clock.getDelta(), 0.05);

  if (movement.forward) character.position.z -= 5 * delta;
  if (movement.backward) character.position.z += 5 * delta;
  if (movement.left) character.position.x -= 5 * delta;
  if (movement.right) character.position.x += 5 * delta;

  camera.position.x = character.position.x;
  camera.position.z = character.position.z + 9;
  camera.lookAt(character.position.x, 1, character.position.z);

  renderer.render(scene, camera);
}

function updatePlayers(data) {
  if (!data) return;
  // Sinkronisasi pemain lain akan ditambahkan pada tahap berikutnya.
}

$("createRoom").addEventListener("click", createRoom);
$("joinRoom").addEventListener("click", joinRoom);
$("enterWorld").addEventListener("click", enterWorld);
$("leaveLobby").addEventListener("click", leaveLobby);

$("runButton").addEventListener("click", () => {
  movement.forward = !movement.forward;
});

window.addEventListener("keydown", event => {
  if (event.key === "w" || event.key === "ArrowUp") movement.forward = true;
  if (event.key === "s" || event.key === "ArrowDown") movement.backward = true;
  if (event.key === "a" || event.key === "ArrowLeft") movement.left = true;
  if (event.key === "d" || event.key === "ArrowRight") movement.right = true;
});

window.addEventListener("keyup", event => {
  if (event.key === "w" || event.key === "ArrowUp") movement.forward = false;
  if (event.key === "s" || event.key === "ArrowDown") movement.backward = false;
  if (event.key === "a" || event.key === "ArrowLeft") movement.left = false;
  if (event.key === "d" || event.key === "ArrowRight") movement.right = false;
});

window.addEventListener("resize", () => {
  if (!renderer || !camera) return;

  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
// ===== JOYSTICK ANTI MACET =====

const joystick = document.getElementById("joystick");
const knob = document.getElementById("joystickKnob");

let joyPointer = null;

function resetJoy() {
  joyPointer = null;

  if (knob) {
    knob.style.transform = "translate3d(0px,0px,0px)";
  }

  movement.forward = false;
  movement.backward = false;
  movement.left = false;
  movement.right = false;
}

function moveJoy(e) {
  if (!joystick || !knob) return;

  const rect = joystick.getBoundingClientRect();
  const max = Math.min(rect.width, rect.height) * 0.32;

  let dx = e.clientX - (rect.left + rect.width / 2);
  let dy = e.clientY - (rect.top + rect.height / 2);

  const distance = Math.hypot(dx, dy);

  if (distance > max) {
    dx = dx / distance * max;
    dy = dy / distance * max;
  }

  const x = dx / max;
  const y = dy / max;

  knob.style.transform = `translate3d(${dx}px,${dy}px,0)`;

  movement.forward = y < -0.2;
  movement.backward = y > 0.2;
  movement.left = x < -0.2;
  movement.right = x > 0.2;
}

if (joystick && knob) {
  joystick.style.touchAction = "none";

  joystick.addEventListener("pointerdown", e => {
    if (joyPointer !== null) return;

    joyPointer = e.pointerId;
    joystick.setPointerCapture(e.pointerId);
    moveJoy(e);
  });

  joystick.addEventListener("pointermove", e => {
    if (e.pointerId === joyPointer) moveJoy(e);
  });

  joystick.addEventListener("pointerup", e => {
    if (e.pointerId === joyPointer) resetJoy();
  });

  joystick.addEventListener("pointercancel", resetJoy);
  joystick.addEventListener("lostpointercapture", resetJoy);
}

window.addEventListener("blur", resetJoy);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) resetJoy();
});
