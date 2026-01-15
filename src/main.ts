//import { invoke } from "@tauri-apps/api/core";

// --- Estado Global ---
let currentUser = "";
let currentRoom = "general";
let socket: WebSocket | null = null;

const getEl = (id: string) => document.getElementById(id);

// --- Comunicación ---

function conectarAlServidor(ip: string, pass: string) {
    if (socket) socket.close();
    
    const url = ip.includes(':') ? `ws://${ip}` : `ws://${ip}:8080`;
    socket = new WebSocket(url);

    socket.onopen = () => {
        socket?.send(JSON.stringify({ type: 'login', user: currentUser, password: pass }));
    };

    socket.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        console.log("Servidor dice:", msg); // Revisa esto en la consola (F12)

        switch (msg.type) {
            case 'auth':
                if (msg.status === 'success') {
                    mostrarChat();
                } else {
                    alert("ACCESO DENEGADO");
                    socket?.close();
                }
                break;

            case 'history':
                const chatBox = getEl('chat-box');
                if (chatBox) {
                    chatBox.innerHTML = ""; 
                    msg.data.forEach((m: any) => renderizarMensaje(m.user, m.text));
                }
                break;

            case 'chat':
                renderizarMensaje(msg.user, msg.text);
                break;
            
            case 'room_deleted':
                const roomEl = document.querySelector(`[data-room="${msg.room}"]`);
                if (roomEl) {
                    roomEl.remove();
                    // Si el usuario estaba en esa sala, lo mandamos a general
                    if (currentRoom === msg.room) {
                        cambiarSala('general');
                    }
                }
                break;

            // EL SERVIDOR TE ENVÍA LAS SALAS EXISTENTES
            case 'rooms_list':
                const listaRooms = getEl('rooms-list');
                if (listaRooms) {
                    // Mantenemos las básicas y añadimos las del servidor
                    msg.rooms.forEach((r: string) => añadirSalaVisual(r));
                }
                break;

            // ALGUIEN MÁS CREÓ UNA SALA
            case 'room_created':
                añadirSalaVisual(msg.room);
                break;
        }
    };

    socket.onerror = () => alert("Error de conexión");
}

// --- Interfaz ---

function añadirSalaVisual(nombre: string) {
    const lista = getEl('rooms-list');
    if (lista && !document.querySelector(`[data-room="${nombre}"]`)) {
        const li = document.createElement('li');
        li.className = 'room-item';
        li.setAttribute('data-room', nombre);
        li.textContent = `# ${nombre}`;
        lista.appendChild(li);
    }
}

function mostrarChat() {
    getEl('login-screen')!.style.display = 'none';
    getEl('chat-container')!.style.display = 'flex';
    // Pedimos entrar a general
    socket?.send(JSON.stringify({ type: 'join', room: "general" }));
}

function cambiarSala(nuevaSala: string) {
    if (nuevaSala === currentRoom || !socket) return;
    currentRoom = nuevaSala;
    getEl('current-room-display')!.textContent = nuevaSala;

    document.querySelectorAll('.room-item').forEach(el => {
        el.classList.toggle('active', el.getAttribute('data-room') === nuevaSala);
    });

    const chatBox = getEl('chat-box');
    if (chatBox) chatBox.innerHTML = "";
    socket.send(JSON.stringify({ type: 'join', room: currentRoom }));
}

function renderizarMensaje(usuario: string, texto: string) {
    const chatBox = getEl('chat-box');
    if (!chatBox) return;
    const msgDiv = document.createElement('div');
    msgDiv.className = 'message';
    const hora = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    
    const isSystem = usuario === 'system';
    const colorUser = isSystem ? 'var(--text-dim)' : (usuario === currentUser ? 'var(--border-color)' : 'var(--accent)');
    
    msgDiv.innerHTML = `
        <span class="time">[${hora}]</span> 
        <span class="user" style="color: ${colorUser}">#${usuario}:</span> 
        <span class="text">${texto}</span>
    `;
    chatBox.appendChild(msgDiv);
    chatBox.scrollTop = chatBox.scrollHeight;
}

// --- Eventos ---

window.onload = () => {
    const modal = getEl('delete-modal');
    const confirmBtn = getEl('confirm-delete-btn');
    const cancelBtn = getEl('cancel-delete-btn');
    let roomToDelete = "";

    // Clic derecho para abrir nuestro Modal personalizado
    getEl('rooms-list')?.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const item = (e.target as HTMLElement).closest('.room-item');
        if (item) {
            const room = item.getAttribute('data-room');
            if (room === 'general' || room === 'dev') return;

            roomToDelete = room || "";
            if (modal) {
                const title = getEl('modal-title');
                if (title) title.textContent = `¿ELIMINAR #${roomToDelete}?`;
                modal.style.display = 'flex';
            }
        }
    });

    // Acción de Confirmar Eliminación
    confirmBtn?.addEventListener('click', () => {
        if (roomToDelete && socket) {
            socket.send(JSON.stringify({ type: 'delete_room', room: roomToDelete }));
            if (modal) modal.style.display = 'none';
        }
    });

    // Acción de Cancelar
    cancelBtn?.addEventListener('click', () => {
        if (modal) modal.style.display = 'none';
    });
    // 1. Login
    getEl('login-btn')?.addEventListener('click', () => {
        currentUser = (getEl('username-input') as HTMLInputElement).value.trim();
        const pass = (getEl('password-input') as HTMLInputElement).value.trim();
        const ip = (getEl('server-ip') as HTMLInputElement).value.trim();
        if (currentUser && pass && ip) conectarAlServidor(ip, pass);
    });

    // 2. Enviar mensaje
    getEl('message-input')?.addEventListener('keydown', (e) => {
        const input = e.target as HTMLInputElement;
        if (e.key === 'Enter' && input.value.trim() !== "") {
            socket?.send(JSON.stringify({ type: 'chat', user: currentUser, text: input.value.trim(), room: currentRoom }));
            input.value = "";
        }
    });

    // 3. Clic izquierdo para cambiar de sala
    getEl('rooms-list')?.addEventListener('click', (e) => {
        const item = (e.target as HTMLElement).closest('.room-item');
        if (item) {
            const room = item.getAttribute('data-room');
            if (room) cambiarSala(room);
        }
    });

    // --- NUEVO: Clic derecho para eliminar sala ---
    getEl('rooms-list')?.addEventListener('contextmenu', (e) => {
        e.preventDefault(); // Evita el menú aburrido del navegador
        
        const item = (e.target as HTMLElement).closest('.room-item');
        if (item) {
            const room = item.getAttribute('data-room');
            
            // Seguridad: No borrar salas base
            if (room === 'general' || room === 'dev') return;

            if (confirm(`¿Eliminar sala #${room} para todos?`)) {
                socket?.send(JSON.stringify({ 
                    type: 'delete_room', 
                    room: room 
                }));
            }
        }
    });

    // 4. Lógica de creación de sala
    const btnCrear = getEl('add-room-btn');
    const containerInput = getEl('new-room-container');
    const inputSala = getEl('new-room-input') as HTMLInputElement;

    btnCrear?.addEventListener('click', () => {
        containerInput!.style.display = 'block';
        btnCrear!.style.display = 'none';
        inputSala.focus();
    });

    inputSala?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            const nombre = inputSala.value.trim().toLowerCase().replace(/\s+/g, '-');
            if (nombre && socket?.readyState === WebSocket.OPEN) {
                // Dibujamos local para velocidad
                añadirSalaVisual(nombre);
                // Avisamos al servidor para persistencia global
                socket.send(JSON.stringify({ type: 'create_room', room: nombre }));
                
                cambiarSala(nombre);
                inputSala.value = "";
                containerInput!.style.display = 'none';
                btnCrear!.style.display = 'block';
            }
        } else if (e.key === 'Escape') {
            containerInput!.style.display = 'none';
            btnCrear!.style.display = 'block';
        }
    });

    // 5. Logout
    getEl('logout-btn')?.addEventListener('click', () => {
        socket?.close();
        location.reload(); 
    });

    // 6. Color Picker / Tema
    const picker = getEl('color-picker') as HTMLInputElement;
    const savedColor = localStorage.getItem('hypr_theme_color') || '#cba6f7';
    document.documentElement.style.setProperty('--border-color', savedColor);
    
    if (picker) {
        picker.value = savedColor;
        picker.addEventListener('input', (e) => {
            const color = (e.target as HTMLInputElement).value;
            document.documentElement.style.setProperty('--border-color', color);
            localStorage.setItem('hypr_theme_color', color);
        });
    }
};

document.documentElement.style.setProperty('--border-color', '#cba6f7');