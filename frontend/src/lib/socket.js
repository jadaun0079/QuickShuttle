import { io } from 'socket.io-client';

const normalizeSocketUrl = (value) =>
    String(value || '').trim().replace(/\/api\/?$/, '').replace(/\/+$/, '');

const apiSocketUrl = normalizeSocketUrl(import.meta.env.VITE_API_BASE_URL);
const localApi = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(apiSocketUrl);
const SOCKET_URL =
    (import.meta.env.DEV && localApi ? apiSocketUrl : '') ||
    normalizeSocketUrl(import.meta.env.VITE_SOCKET_URL) ||
    apiSocketUrl ||
    (import.meta.env.DEV ? 'http://localhost:5000' : window.location.origin);

const resolveSocketAuth = () => {
    try {
        const token = localStorage.getItem('token');
        return token ? { token } : {};
    } catch {
        return {};
    }
};

const socket = io(SOCKET_URL, {
    autoConnect: false,
    auth: resolveSocketAuth(),
    reconnection: true,
    reconnectionAttempts: 15,
    reconnectionDelay: 2000,
    reconnectionDelayMax: 10000,
});

const rawConnect = socket.connect.bind(socket);
socket.connect = (...args) => {
    socket.auth = resolveSocketAuth();
    return rawConnect(...args);
};

socket.io.on('reconnect_attempt', () => {
    socket.auth = resolveSocketAuth();
});

export default socket;
