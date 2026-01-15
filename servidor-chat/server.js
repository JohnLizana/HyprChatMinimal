const { WebSocketServer } = require('ws');
const sqlite3 = require('sqlite3');
const { open } = require('sqlite');

let db;

async function init() {
    // 1. Conexión a la Base de Datos
    db = await open({ 
        filename: './chat.db', 
        driver: sqlite3.Database 
    });

    // 2. Creación de Tablas (Añadida tabla 'rooms')
    await db.exec(`
        CREATE TABLE IF NOT EXISTS users (
            username TEXT PRIMARY KEY, 
            password TEXT
        );
        CREATE TABLE IF NOT EXISTS rooms (
            name TEXT PRIMARY KEY
        );
        CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT, 
            room TEXT, 
            user TEXT, 
            text TEXT, 
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
        );
    `);

    // Insertar salas por defecto si no existen
    await db.run('INSERT OR IGNORE INTO rooms (name) VALUES (?), (?)', ['general', 'dev']);

    const wss = new WebSocketServer({ port: 8080 });
    console.log("🚀 Servidor Hypr-Chat corriendo en puerto 8080");

    wss.on('connection', (ws) => {
        console.log("🌐 Nueva conexión establecida");

        ws.on('message', async (data) => {
            try {
                const msg = JSON.parse(data);
                console.log("📩 Recibido:", msg);

                // --- LÓGICA DE LOGIN / REGISTRO ---
                if (msg.type === 'login') {
                    let user = await db.get('SELECT * FROM users WHERE username = ?', [msg.user]);
                    let loginSuccess = false;

                    if (!user) {
                        // REGISTRO
                        await db.run('INSERT INTO users (username, password) VALUES (?, ?)', [msg.user, msg.password]);
                        loginSuccess = true;
                        console.log(`🆕 Usuario registrado: ${msg.user}`);
                    } else if (user.password === msg.password) {
                        // LOGIN
                        loginSuccess = true;
                        console.log(`✅ Login exitoso: ${msg.user}`);
                    }

                    if (loginSuccess) {
                        ws.username = msg.user;
                        ws.send(JSON.stringify({ type: 'auth', status: 'success' }));

                        // --- SINCRONIZACIÓN DE SALAS AL ENTRAR ---
                        const savedRooms = await db.all('SELECT name FROM rooms');
                        const roomNames = savedRooms.map(r => r.name);
                        ws.send(JSON.stringify({ type: 'rooms_list', rooms: roomNames }));
                    } else {
                        ws.send(JSON.stringify({ 
                            type: 'auth', 
                            status: 'error', 
                            message: 'Contraseña incorrecta.' 
                        }));
                    }
                }

                // --- LÓGICA DE CREAR SALA (NUEVO) ---
                else if (msg.type === 'create_room') {
                    // Guardar en DB para que sea permanente
                    await db.run('INSERT OR IGNORE INTO rooms (name) VALUES (?)', [msg.room]);
                    console.log(`🏠 Sala creada permanentemente: ${msg.room}`);

                    // Notificar a TODOS los usuarios conectados (Global Broadcast)
                    const roomNotify = JSON.stringify({ type: 'room_created', room: msg.room });
                    wss.clients.forEach((client) => {
                        if (client.readyState === 1) {
                            client.send(roomNotify);
                        }
                    });
                }

                // --- LÓGICA DE UNIRSE A SALA ---
                else if (msg.type === 'join') {
                    ws.room = msg.room;
                    console.log(`👥 ${ws.username} entró a: ${msg.room}`);

                    const history = await db.all(
                        'SELECT user, text FROM messages WHERE room = ? ORDER BY timestamp ASC LIMIT 50', 
                        [msg.room]
                    );
                    ws.send(JSON.stringify({ type: 'history', data: history }));

                    broadcast(msg.room, { 
                        type: 'chat', 
                        user: 'system', 
                        text: `${ws.username || 'Un usuario'} se unió al canal.` 
                    });
                }

                // --- LÓGICA DE MENSAJES ---
                else if (msg.type === 'chat') {
                    await db.run(
                        'INSERT INTO messages (room, user, text) VALUES (?, ?, ?)', 
                        [msg.room, msg.user, msg.text]
                    );

                    broadcast(msg.room, { 
                        type: 'chat', 
                        user: msg.user, 
                        text: msg.text 
                    });
                }
                // --- LÓGICA DE ELIMINAR SALA (Añadir en el servidor) ---
                    // --- DENTRO DE ws.on('message') ---
                        else if (msg.type === 'delete_room') {
                            try {
                                // 1. Borrar de la base de datos
                                await db.run('DELETE FROM rooms WHERE name = ?', [msg.room]);
                                // 2. Borrar los mensajes de esa sala para no dejar basura
                                await db.run('DELETE FROM messages WHERE room = ?', [msg.room]);
                                
                                console.log(`🗑️ Sala eliminada de la DB: ${msg.room}`);

                                // 3. AVISO GLOBAL: Avisar a TODOS los conectados
                                const deleteMsg = JSON.stringify({ type: 'room_deleted', room: msg.room });
                                wss.clients.forEach((client) => {
                                    if (client.readyState === 1) { // 1 significa OPEN
                                        client.send(deleteMsg);
                                    }
                                });
                            } catch (err) {
                                console.error("Error al borrar sala:", err);
                            }
                        }

            } catch (err) {
                console.error("⚠️ Error procesando mensaje:", err);
            }
        });

        ws.on('close', () => console.log("🔌 Cliente desconectado"));
    });

    function broadcast(room, payload) {
        const message = JSON.stringify(payload);
        wss.clients.forEach((client) => {
            if (client.readyState === 1 && client.room === room) {
                client.send(message);
            }
        });
    }
}

init().catch(console.error);