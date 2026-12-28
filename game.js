import { io } from "https://cdn.socket.io/4.8.1/socket.io.esm.min.js";

const socket = io(window.SERVER_URL, {
  transports: ["websocket", "polling"]
});

const status = document.getElementById("menuStatus");

socket.on("connect", () => {
  status.textContent = "Server terhubung!";
});

socket.on("connect_error", (error) => {
  status.textContent = "Koneksi gagal: " + error.message;
});

document.getElementById("createRoom").addEventListener("click", () => {
  const name =
    document.getElementById("playerName").value || "Player";

  status.textContent = "Membuat dunia...";

  socket.emit("createRoom", {
    name,
    color: "#ff4444"
  }, (result) => {
    console.log("HASIL CREATE ROOM:", result);

    if (result?.ok) {
      status.textContent = "Dunia berhasil dibuat! Kode: " + result.code;
    } else {
      status.textContent =
        "Gagal membuat dunia: " + JSON.stringify(result);
    }
  });
});
