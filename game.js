
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

const $ = (id) => document.getElementById(id);

const menu = $("menu");
const lobby = $("lobby");
const game = $("game");
const status = $("menuStatus");

let socket = null;
let roomCode = "";

function setStatus(message) {
  if (status) status.textContent = message;
}

function connectServer() {
  return new Promise((resolve, reject) => {
    if (typeof io === "undefined") {
      reject(new Error("Socket.IO belum dimuat."));
      return;
    }

    socket = io(window.SERVER_URL, {
      transports: ["websocket", "polling"],
      reconnection: false,
      timeout: 10000
    });

    socket.once("connect", () => resolve());
    socket.once("connect_error", (error) => {
      reject(new Error(error.message));
    });
  });
}

async function createWorld() {
  try {
    setStatus("Menghubungkan ke server...");

    await connectServer();

    socket.emit("createRoom", {
      name: $("playerName").value.trim() || "Player",
      color: "#ffad54"
    }, (result) => {
      if (!result?.ok) {
        setStatus(result?.error || "Gagal membuat dunia.");
        return;
      }

      roomCode = result.code;
      $("roomCodeDisplay").textContent = roomCode;
      $("playerCount").textContent = "1/10";

      menu.classList.add("hidden");
      lobby.classList.remove("hidden");

      setStatus("Dunia berhasil dibuat.");
    });

  } catch (error) {
    setStatus("Koneksi gagal: " + error.message);
  }
}

async function joinWorld() {
  try {
    setStatus("Menghubungkan ke server...");

    await connectServer();

    socket.emit("joinRoom", {
      code: $("roomCode").value.trim(),
      name: $("playerName").value.trim() || "Player"
    }, (result) => {
      if (!result?.ok) {
        setStatus(result?.error || "Gagal bergabung.");
        return;
      }

      roomCode = $("roomCode").value.trim().toUpperCase();

      $("roomCodeDisplay").textContent = roomCode;

      menu.classList.add("hidden");
      lobby.classList.remove("hidden");
    });

  } catch (error) {
    setStatus("Koneksi gagal: " + error.message);
  }
}

$("createRoom").addEventListener("click", createWorld);
$("joinRoom").addEventListener("click", joinWorld);

$("leaveLobby").addEventListener("click", () => {
  if (socket) {
    socket.emit("leaveRoom", roomCode);
    socket.disconnect();
    socket = null;
  }

  lobby.classList.add("hidden");
  menu.classList.remove("hidden");
});

$("enterWorld").addEventListener("click", () => {
  lobby.classList.add("hidden");
  game.classList.remove("hidden");

  const oldCanvas = game.querySelector("canvas");
  if (oldCanvas) oldCanvas.remove();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87ceeb);

  const camera = new THREE.PerspectiveCamera(
    70,
    window.innerWidth / window.innerHeight,
    0.1,
    1000
  );

  camera.position.set(0, 5, 10);
  camera.lookAt(0, 0, 0);

  const renderer = new THREE.WebGLRenderer({
    antialias: true
  });

  renderer.setSize(window.innerWidth, window.innerHeight);
  game.appendChild(renderer.domElement);

  const light = new THREE.HemisphereLight(0xffffff, 0x777777, 2);
  scene.add(light);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200),
    new THREE.MeshStandardMaterial({ color: 0x459b45 })
  );

  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const car = new THREE.Mesh(
    new THREE.BoxGeometry(2, 1, 4),
    new THREE.MeshStandardMaterial({ color: 0xe53935 })
  );

  car.position.y = 0.6;
  scene.add(car);

  function animate() {
    requestAnimationFrame(animate);
    renderer.render(scene, camera);
  }

  animate();

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
});

window.onerror = (message, source, line) => {
  setStatus("Error: " + message + " (baris " + line + ")");
};

console.log("Mountain City game loaded.");
