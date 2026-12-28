import { io } from "https://cdn.socket.io/4.8.1/socket.io.esm.min.js";

const socket = io(window.SERVER_URL, {
  transports: ["websocket", "polling"]
});

socket.on("connect", () => {
  alert("SERVER TERHUBUNG!");
  console.log("Socket ID:", socket.id);
});

socket.on("connect_error", (error) => {
  alert("KONEKSI GAGAL: " + error.message);
});

document.getElementById("createRoom").addEventListener("click", () => {
  alert("TOMBOL BERFUNGSI!");
});
