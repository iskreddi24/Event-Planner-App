import { io } from "socket.io-client";
import { getAccessToken } from "./axiosClient";

const socketUrl = import.meta.env.VITE_SOCKET_URL || (typeof window !== "undefined" ? window.location.origin : "");

export const socket = io(socketUrl, {
  autoConnect: false,
  withCredentials: true,
  transports: ["websocket", "polling"],
});

export function connectAuthenticatedSocket(token) {
  const activeToken = token || getAccessToken();
  socket.auth = activeToken ? { token: activeToken } : {};
  if (socket.connected) {
    socket.disconnect();
  }
  socket.connect();
}

export function disconnectSocket() {
  if (socket.connected) {
    socket.disconnect();
  }
}
