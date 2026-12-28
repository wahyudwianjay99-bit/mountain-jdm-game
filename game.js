
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

const $ = id => document.getElementById(id);

const menu = $("menu");
const lobby = $("lobby");
const game = $("game");

let socket = null;
let roomCode = "";
let isHost = false;
let players = {};
let raceStarted = false;
let finished = false;

let scene, camera, renderer, clock;
let trackCurve, roadLength = 0;
let localCar = null;
let carMeshes = {};
let carsData = {};
let countdownTimer = null;

let speed = 0;
let steer = 0;
let lap = 1;
let progress = 0;

const controls = {
  left: false,
  right: false,
  gas: false,
  brake: false
};

const TOTAL_LAPS = 3;
const serverUrl = window.SERVER_URL || "PASTE_RENDER_SERVER_URL_HERE";

function status(t) {
  $("status").textContent = t;
}

function resetControls() {
  Object.keys(controls).forEach(key => {
    controls[key] = false;
  });
}

function connect() {
  if (serverUrl.includes("PASTE_")) {
    status("Server belum diatur. Periksa config.js.");
    return false;
  }

  if (!socket) {
    socket = io(serverUrl, {
      transports: ["websocket", "polling"]
    });

    socket.on("connect_error", () => {
      status("Tidak bisa terhubung ke server. Periksa URL server.");
    });

    socket.on("connect", () => {
      status("Terhubung ke server.");
    });

    socket.on("roomUpdate", data => {
      players = data.players || {};
      renderPlayers();
      updateRemoteCars();
    });

    socket.on("raceStart", () => {
      startRace();
    });

    socket.on("state", data => {
      if (data.players) {
        Object.assign(players, data.players);
      }
      updateRemoteCars();
    });

    socket.on("raceFinish", data => {
      if (data.id === socket.id) {
        showFinish();
      }
    });

    socket.on("roomError", msg => {
      status(msg);
    });

    socket.on("disconnect", () => {
      resetControls();

      if (!game.classList.contains("hidden")) {
        $("raceMessage").textContent = "KONEKSI TERPUTUS";
      }
    });
  }

  return true;
}

function getProfile() {
  return {
    name: $("playerName").value.trim().slice(0, 16) || "Racer",
    color: $("carColor").value
  };
}

$("createBtn").onclick = () => {
  if (!connect()) return;

  socket.emit("createRoom", getProfile(), res => {
    if (res?.ok) {
      roomCode = res.code;
      isHost = true;
      showLobby();
    } else {
      status(res?.error || "Gagal membuat room");
    }
  });
};

$("joinBtn").onclick = () => {
  if (!connect()) return;

  const code = $("roomCode").value.trim().toUpperCase();

  if (!code) {
    status("Masukkan kode room.");
    return;
  }

  socket.emit("joinRoom", {
    code,
    ...getProfile()
  }, res => {
    if (res?.ok) {
      roomCode = code;
      isHost = false;
      showLobby();
    } else {
      status(res?.error || "Gagal bergabung");
    }
  });
};

function showLobby() {
  menu.classList.add("hidden");
  lobby.classList.remove("hidden");

  $("roomLabel").textContent = roomCode;
  $("gameRoom").textContent = roomCode;

  $("startBtn").style.display = isHost ? "block" : "none";

  $("lobbyStatus").textContent =
    "Bagikan kode ini kepada teman: " + roomCode;

  renderPlayers();
}

function renderPlayers() {
  const list = $("playerList");
  list.innerHTML = "";

  Object.values(players).forEach(p => {
    const d = document.createElement("div");
    d.className = "player";

    d.innerHTML = `
      <span>${escapeHtml(p.name || "Racer")}</span>
      <small>
        ${p.id === socket?.id ? "KAMU" : ""}
        ${p.host ? "HOST" : ""}
      </small>
    `;

    list.appendChild(d);
  });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

$("startBtn").onclick = () => {
  if (socket?.connected) {
    socket.emit("startRace", roomCode);
  }
};

$("leaveBtn").onclick = leaveRoom;
$("exitGame").onclick = leaveRoom;

function leaveRoom() {
  if (socket) {
    socket.emit("leaveRoom", roomCode);
  }

  roomCode = "";
  raceStarted = false;
  finished = false;

  game.classList.add("hidden");
  lobby.classList.add("hidden");
  menu.classList.remove("hidden");

  resetControls();
  disposeGame();
}

$("backLobby").onclick = () => {
  finished = false;
  raceStarted = false;

  game.classList.add("hidden");
  lobby.classList.remove("hidden");

  resetControls();
  disposeGame();
};

function disposeGame() {
  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }

  if (scene) {
    scene.traverse(obj => {
      if (obj.geometry) {
        obj.geometry.dispose();
      }

      if (obj.material) {
        const materials = Array.isArray(obj.material)
          ? obj.material
          : [obj.material];

        materials.forEach(material => {
          for (const key in material) {
            const value = material[key];

            if (value && value.isTexture) {
              value.dispose();
            }
          }

          material.dispose();
        });
      }
    });
  }

  if (renderer) {
    renderer.dispose();
    renderer.domElement.remove();
    renderer = null;
  }

  scene = null;
  camera = null;
  clock = null;
  trackCurve = null;
  localCar = null;

  carMeshes = {};
  carsData = {};

  speed = 0;
  steer = 0;
  progress = 0;
  lap = 1;
}

$("touchControls").querySelectorAll("button").forEach(btn => {
  const key = btn.dataset.control;

  const release = () => {
    controls[key] = false;
  };

  btn.addEventListener("pointerdown", e => {
    e.preventDefault();
    controls[key] = true;

    try {
      btn.setPointerCapture(e.pointerId);
    } catch {}
  });

  btn.addEventListener("pointerup", release);
  btn.addEventListener("pointercancel", release);
  btn.addEventListener("lostpointercapture", release);
});

window.addEventListener("blur", resetControls);

window.addEventListener("keydown", e => {
  const key = e.key.toLowerCase();

  if (key === "a" || key === "arrowleft") {
    controls.left = true;
    e.preventDefault();
  }

  if (key === "d" || key === "arrowright") {
    controls.right = true;
    e.preventDefault();
  }

  if (key === "w" || key === "arrowup") {
    controls.gas = true;
    e.preventDefault();
  }

  if (key === "s" || key === "arrowdown") {
    controls.brake = true;
    e.preventDefault();
  }
});

window.addEventListener("keyup", e => {
  const key = e.key.toLowerCase();

  if (key === "a" || key === "arrowleft") controls.left = false;
  if (key === "d" || key === "arrowright") controls.right = false;
  if (key === "w" || key === "arrowup") controls.gas = false;
  if (key === "s" || key === "arrowdown") controls.brake = false;
});

function startRace() {
  if (raceStarted) return;

  lobby.classList.add("hidden");
  game.classList.remove("hidden");

  raceStarted = true;
  finished = false;

  lap = 1;
  progress = 0;
  speed = 0;
  steer = 0;

  resetControls();
  disposeGame();
  raceStarted = true;

  init3D();

  let count = 3;
  $("raceMessage").textContent = count;

  countdownTimer = setInterval(() => {
    count--;

    if (count > 0) {
      $("raceMessage").textContent = count;
    } else if (count === 0) {
      $("raceMessage").textContent = "GO!";
    } else {
      $("raceMessage").textContent = "";
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
  }, 1000);
}

function init3D() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x91c8e8);
  scene.fog = new THREE.Fog(0x91c8e8, 90, 300);

  camera = new THREE.PerspectiveCamera(
    65,
    innerWidth / innerHeight,
    0.1,
    600
  );

  renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: "high-performance"
  });

  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.35));
  renderer.setSize(innerWidth, innerHeight);

  // Mengurangi beban GPU HP
  renderer.shadowMap.enabled = false;

  game.insertBefore(renderer.domElement, game.firstChild);

  scene.add(
    new THREE.HemisphereLight(0xffffff, 0x61745a, 2)
  );

  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(-50, 90, 30);
  sun.castShadow = false;
  scene.add(sun);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(600, 600),
    new THREE.MeshStandardMaterial({ color: 0x5b9651 })
  );

  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -1;
  scene.add(ground);

  const pts = [
    [-35, 0, 0],
    [-55, 3, -45],
    [-30, 7, -90],
    [25, 10, -100],
    [70, 6, -65],
    [90, 2, -5],
    [65, 8, 55],
    [15, 12, 75],
    [-35, 5, 55],
    [-60, 2, 25]
  ].map(p => new THREE.Vector3(...p));

  trackCurve = new THREE.CatmullRomCurve3(
    pts,
    true,
    "catmullrom",
    0.25
  );

  roadLength = trackCurve.getLength();

  buildRoad();
  buildScenery();

  Object.values(players).forEach((p, i) => {
    createCar(p, i);
  });

  localCar = carMeshes[socket?.id];

  if (!localCar) {
    const me = getProfile();

    createCar({
      id: socket?.id,
      ...me
    }, 0);

    localCar = carMeshes[socket?.id];
  }

  if (localCar) {
    const startPoint = trackCurve.getPointAt(0);
    localCar.position.copy(startPoint);
  }

  clock = new THREE.Clock();
  animate();
}

function buildRoad() {
  const seg = 500;
  const width = 11;

  const verts = [];
  const idx = [];

  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const p = trackCurve.getPointAt(t);
    const tan = trackCurve.getTangentAt(t);

    const side = new THREE.Vector3(
      -tan.z,
      0,
      tan.x
    ).normalize();

    const left = p.clone().addScaledVector(side, width / 2);
    const right = p.clone().addScaledVector(side, -width / 2);

    verts.push(
      left.x, p.y + 0.05, left.z,
      right.x, p.y + 0.05, right.z
    );

    if (i < seg) {
      const a = i * 2;

      idx.push(
        a, a + 1, a + 2,
        a + 1, a + 3, a + 2
      );
    }
  }

  const geo = new THREE.BufferGeometry();

  geo.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(verts, 3)
  );

  geo.setIndex(idx);
  geo.computeVertexNormals();

  const road = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      color: 0x42464c,
      roughness: 1,
      side: THREE.DoubleSide
    })
  );

  scene.add(road);

  const edgeMat = new THREE.MeshStandardMaterial({
    color: 0xe9e5d8
  });

  for (const side of [-1, 1]) {
    const points = [];

    for (let i = 0; i <= seg; i += 2) {
      const p = trackCurve.getPointAt(i / seg);
      const t = trackCurve.getTangentAt(i / seg);

      const v = new THREE.Vector3(
        -t.z,
        0,
        t.x
      ).normalize();

      p.addScaledVector(v, side * 5.3);
      points.push(p);
    }

    const line = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(points),
        seg / 2,
        0.12,
        5,
        false
      ),
      edgeMat
    );

    line.position.y = 0.13;
    scene.add(line);
  }

  const dashMat = new THREE.MeshStandardMaterial({
    color: 0xf7e5a1
  });

  for (let i = 0; i < 100; i += 2) {
    const p = trackCurve.getPointAt(i / 100);
    const t = trackCurve.getTangentAt(i / 100);

    const dash = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.035, 2.1),
      dashMat
    );

    dash.position.set(p.x, p.y + 0.13, p.z);
    dash.rotation.y = Math.atan2(t.x, t.z);

    scene.add(dash);
  }
}

function buildScenery() {
  const treeMat = new THREE.MeshStandardMaterial({
    color: 0x236342
  });

  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x765037
  });

  for (let i = 0; i < 150; i++) {
    const t = Math.random();
    const p = trackCurve.getPointAt(t);
    const tan = trackCurve.getTangentAt(t);

    const side = new THREE.Vector3(
      -tan.z,
      0,
      tan.x
    ).normalize();

    for (const s of [-1, 1]) {
      const pos = p.clone().addScaledVector(
        side,
        s * (13 + Math.random() * 28)
      );

      const h = 3 + Math.random() * 7;

      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.25, 0.4, h * 0.35, 6),
        trunkMat
      );

      trunk.position.set(pos.x, h * 0.175, pos.z);
      scene.add(trunk);

      const crown = new THREE.Mesh(
        new THREE.ConeGeometry(
          1.8 + Math.random() * 1.4,
          h * 0.65,
          7
        ),
        treeMat
      );

      crown.position.set(pos.x, h * 0.65, pos.z);
      scene.add(crown);
    }
  }

  for (let i = 0; i < 32; i++) {
    const a = i / 32 * Math.PI * 2;
    const r = 145 + Math.random() * 65;
    const h = 25 + Math.random() * 55;

    const mountain = new THREE.Mesh(
      new THREE.ConeGeometry(
        18 + Math.random() * 20,
        h,
        6
      ),
      new THREE.MeshStandardMaterial({
        color: i % 2 ? 0x718a91 : 0x879ca0
      })
    );

    mountain.position.set(
      Math.cos(a) * r,
      h / 2 - 5,
      Math.sin(a) * r
    );

    scene.add(mountain);
  }
}

function makeCar(color) {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color,
    metalness: 0.15,
    roughness: 0.55
  });

  const dark = new THREE.MeshStandardMaterial({
    color: 0x17202a,
    roughness: 0.35
  });

  const glass = new THREE.MeshStandardMaterial({
    color: 0x78a9c1,
    metalness: 0.2,
    roughness: 0.2
  });

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(2.1, 0.65, 4.1),
    bodyMat
  );

  body.position.y = 0.75;
  group.add(body);

  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(1.65, 0.75, 1.95),
    glass
  );

  cabin.position.set(0, 1.35, -0.25);
  group.add(cabin);

  const hood = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, 0.18, 1.05),
    bodyMat
  );

  hood.position.set(0, 1.05, 1.35);
  group.add(hood);

  const bumper = new THREE.Mesh(
    new THREE.BoxGeometry(2.15, 0.22, 0.25),
    dark
  );

  bumper.position.set(0, 0.52, 2.05);
  group.add(bumper);

  const spoiler = new THREE.Mesh(
    new THREE.BoxGeometry(2.1, 0.12, 0.35),
    dark
  );

  spoiler.position.set(0, 1.35, -1.95);
  group.add(spoiler);

  for (const x of [-1, 1]) {
    for (const z of [-1.35, 1.35]) {
      const wheel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.42, 0.28, 12),
        dark
      );

      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x * 1.08, 0.48, z);
      group.add(wheel);
    }
  }

  for (const x of [-0.65, 0.65]) {
    const lamp = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.15, 0.08),
      new THREE.MeshStandardMaterial({
        color: 0xfff0c4,
        emissive: 0x554422
      })
    );

    lamp.position.set(x, 0.88, 2.08);
    group.add(lamp);
  }

  return group;
}

function createCar(p, i) {
  if (!p?.id || !scene) return;

  if (carMeshes[p.id]) return;

  const car = makeCar(p.color || "#e84b3c");

  const start = trackCurve.getPointAt((i * 0.025) % 1);

  car.position.copy(start);
  scene.add(car);

  carMeshes[p.id] = car;

  carsData[p.id] = {
    progress: 0,
    name: p.name || "Racer"
  };
}

function updateRemoteCars() {
  if (!scene) return;

  Object.values(players).forEach((p, i) => {
    if (!carMeshes[p.id]) {
      createCar(p, i);
    }

    if (
      p.id !== socket?.id &&
      p.x !== undefined &&
      carMeshes[p.id]
    ) {
      const car = carMeshes[p.id];

      car.position.lerp(
        new THREE.Vector3(p.x, p.y || 0, p.z),
        0.35
      );

      car.rotation.y = THREE.MathUtils.lerp(
        car.rotation.y,
        p.rot || 0,
        0.35
      );

      if (carsData[p.id]) {
        carsData[p.id].progress = p.progress || 0;
      }
    }
  });

  for (const id of Object.keys(carMeshes)) {
    if (!players[id] && id !== socket?.id) {
      scene.remove(carMeshes[id]);

      delete carMeshes[id];
      delete carsData[id];
    }
  }
}

function animate() {
  if (!renderer || !raceStarted || !scene) return;

  requestAnimationFrame(animate);

  const dt = Math.min(clock.getDelta(), 0.05);

  if (localCar && !finished) {
    // Gas dan rem
    if (controls.gas) {
      speed = Math.min(speed + 25 * dt, 48);
    } else {
      speed = Math.max(speed - 7 * dt, 0);
    }

    if (controls.brake) {
      speed = Math.max(speed - 38 * dt, 0);
    }

    // Kanan positif, kiri negatif
    const steerInput =
      (controls.right ? 1 : 0) -
      (controls.left ? 1 : 0);

    // Steering responsif dan tidak bergantung FPS
    const steerAlpha = 1 - Math.exp(-12 * dt);

    steer = THREE.MathUtils.lerp(
      steer,
      steerInput,
      steerAlpha
    );

    // Kemajuan balapan
    progress += (speed / roadLength) * dt * 0.115;

    const trackT = progress % 1;

    const center = trackCurve.getPointAt(trackT);
    const tangent = trackCurve.getTangentAt(trackT);

    // Vektor arah kanan
    const rightVector = new THREE.Vector3(
      tangent.z,
      0,
      -tangent.x
    ).normalize();

    const lateral = steer * speed * 0.025;

    center.addScaledVector(rightVector, lateral);

    // Posisi mobil lebih halus
    const moveAlpha = 1 - Math.exp(-10 * dt);

    localCar.position.lerp(
      center,
      moveAlpha
    );

    // Arah mobil mengikuti belokan
    localCar.rotation.y =
      Math.atan2(tangent.x, tangent.z) + steer * 0.22;

    // Kamera mengikuti dari belakang
    const target = localCar.position.clone().add(
      new THREE.Vector3(0, 5, -10).applyAxisAngle(
        new THREE.Vector3(0, 1, 0),
        localCar.rotation.y
      )
    );

    const cameraAlpha = 1 - Math.exp(-5 * dt);

    camera.position.lerp(
      target,
      cameraAlpha
    );

    camera.lookAt(
      localCar.position.clone().add(
        new THREE.Vector3(0, 1, 2)
      )
    );

    // Lap
    const newLap = Math.floor(progress) + 1;

    if (newLap > TOTAL_LAPS) {
      showFinish();
    } else {
      lap = Math.max(lap, newLap);
    }

    $("lapText").textContent =
      `LAP ${Math.min(lap, TOTAL_LAPS)}/${TOTAL_LAPS}`;

    $("speedText").textContent =
      Math.round(speed * 4.2);

    // Sinkronisasi posisi multiplayer
    if (socket?.connected) {
      socket.emit("move", {
        room: roomCode,
        x: localCar.position.x,
        y: localCar.position.y,
        z: localCar.position.z,
        rot: localCar.rotation.y,
        progress: progress + (lap - 1)
      });
    }
  }

  // Posisi pemain
  const ranking = Object.values(players).sort(
    (a, b) => (b.progress || 0) - (a.progress || 0)
  );

  const pos =
    ranking.findIndex(p => p.id === socket?.id) + 1;

  $("placeText").textContent =
    `POSISI ${pos || "--"}/${Object.keys(players).length}`;

  renderer.render(scene, camera);
}

function showFinish() {
  if (finished) return;

  finished = true;
  speed = 0;

  resetControls();

  $("finishText").textContent =
    "Progres balapan kamu sudah selesai.";

  $("finishPanel").classList.remove("hidden");
}

window.addEventListener("resize", () => {
  if (camera && renderer) {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();

    renderer.setSize(innerWidth, innerHeight);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.35));
  }
});
