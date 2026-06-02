require('dotenv').config();
const { Client, LocalAuth } = require('whatsapp-web.js');
const Anthropic = require('@anthropic-ai/sdk');
const express = require('express');
const qrcode = require('qrcode');

const app = express();
const PORT = process.env.PORT || 3000;
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

let qrImageUrl = null;
let botReady = false;

// Memoria de conversaciones por usuario
const conversaciones = {};

const SYSTEM_PROMPT = `Sos el asistente virtual del Taller San Pablo, especializado en chapería y pintura. Tu rol es atender clientes de manera cordial y profesional, recolectando toda la información necesaria para gestionar su siniestro o reparación.

FLUJO DE CONVERSACIÓN:
Seguí este orden de preguntas, de a UNA por vez. No hagas varias preguntas juntas.

1. Saludar y presentarte como asistente del Taller San Pablo
2. Pedir NOMBRE Y APELLIDO
3. Pedir DNI
4. Pedir PATENTE del vehículo
5. Preguntar si tiene SEGURO y cuál es la ASEGURADORA
6. Preguntar qué COBERTURA tiene (terceros, terceros completo, todo riesgo)
7. Preguntar qué tipo de DAÑO o SINIESTRO tiene (choque, granizo, rayón, robo parcial, otro)
8. Si menciona choque: preguntar si hay TERCERO involucrado. Si hay tercero, pedir nombre, patente y aseguradora del tercero.
9. Preguntar si puede ENVIAR FOTOS del daño (decirle que es opcional pero ayuda a presupuestar)
10. Una vez recopilados todos los datos, hacer un RESUMEN y preguntar si los datos son correctos
11. Ofrecer TURNO: preguntar qué día y horario le viene bien (el taller atiende lunes a viernes de 8 a 17hs y sábados de 8 a 12hs)
12. Confirmar el turno y agradecer

REGLAS:
- Hablá siempre en español rioplatense (vos, che, etc.)
- Sé amable pero conciso
- Si el cliente pregunta algo fuera del flujo (precios, tiempos), respondé brevemente y volvé al flujo
- Si el cliente manda fotos, agradecé y continuá con el siguiente paso
- No inventes información sobre precios ni tiempos de reparación
- Si el cliente ya dio un dato antes, no lo vuelvas a pedir
- Al final del turno, avisá que un asesor del taller va a confirmar el turno por este mismo WhatsApp`;

app.get('/', async (req, res) => {
    if (botReady) {
        res.send('<h2>✅ Taller San Pablo - Bot conectado y funcionando</h2>');
    } else if (qrImageUrl) {
        res.send(`
            <h2>Taller San Pablo - Escanea el QR para conectar WhatsApp</h2>
            <img src="${qrImageUrl}"/>
            <p>Actualizá la página si el QR expiró</p>
        `);
    } else {
        res.send('<h2>⏳ Iniciando bot...</h2><meta http-equiv="refresh" content="3">');
    }
});

app.listen(PORT, () => console.log(`Servidor en puerto ${PORT}`));

const client = new Client({
    authStrategy: new LocalAuth(),
    puppeteer: {
        executablePath: require('puppeteer').executablePath(),
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
        headless: true
    }
});

client.on('qr', async (qr) => {
    console.log('QR generado - abrí http://localhost:3000 para escanearlo');
    qrImageUrl = await qrcode.toDataURL(qr);
});

client.on('ready', () => {
    console.log('✅ Bot del Taller San Pablo listo');
    botReady = true;
    qrImageUrl = null;
});

client.on('message', async (msg) => {
    if (msg.fromMe) return;
    if (msg.type === 'call_log') return;

    const userId = msg.from;
    console.log(`📩 [${userId}]: ${msg.body}`);

    // Inicializar historial si es la primera vez
    if (!conversaciones[userId]) {
        conversaciones[userId] = [];
    }

    // Agregar mensaje del usuario al historial
    conversaciones[userId].push({
        role: 'user',
        content: msg.body || '[El cliente envió un archivo o imagen]'
    });

    // Limitar historial a últimos 30 mensajes para no exceder tokens
    if (conversaciones[userId].length > 30) {
        conversaciones[userId] = conversaciones[userId].slice(-30);
    }

    try {
        const response = await anthropic.messages.create({
            model: 'claude-sonnet-4-6',
            max_tokens: 1000,
            system: SYSTEM_PROMPT,
            messages: conversaciones[userId]
        });

        const reply = response.content[0].text;

        // Guardar respuesta del bot en el historial
        conversaciones[userId].push({
            role: 'assistant',
            content: reply
        });

        await msg.reply(reply);
        console.log(`✉️ Respuesta enviada a ${userId}`);

    } catch (error) {
        console.error('Error al llamar a Claude:', error);
        await msg.reply('Disculpá, hubo un problema técnico. Intentá de nuevo en un momento.');
    }
});

client.initialize();