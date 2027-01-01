const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-20b';
const WORKER_URL = 'https://jarvis.startrekharrison.workers.dev';

const coreStage = document.getElementById('coreStage');
const statusDot = document.getElementById('statusDot');
const statusText = document.getElementById('statusText');
const chatLog = document.getElementById('chatLog');
const promptForm = document.getElementById('promptForm');
const promptInput = document.getElementById('promptInput');
const micBtn = document.getElementById('micBtn');
const micLabel = document.getElementById('micLabel');
const enrollBtn = document.getElementById('enrollBtn');
const voiceBadge = document.getElementById('voiceBadge');
const eqBars = Array.from(document.querySelectorAll('.eq-bar'));

// =========================================================================
// 3D Iron Man J.A.R.V.I.S. Holographic Neural Orb Renderer (Canvas)
// =========================================================================
const orbCanvas = document.getElementById('jarvisOrbCanvas');
let orbState = 'idle'; // 'idle' | 'listening' | 'thinking' | 'speaking'

if (orbCanvas) {
    const ctx = orbCanvas.getContext('2d');
    const NODE_COUNT = 165;
    const nodes = [];

    // Multi-shell 3D Fibonacci sphere nodes (inner core + outer neural web)
    for (let i = 0; i < NODE_COUNT; i++) {
        const phi = Math.acos(1 - (2 * (i + 0.5)) / NODE_COUNT);
        const theta = Math.PI * (1 + Math.sqrt(5)) * i;
        const isInner = i % 3 === 0;
        const r = isInner ? 0.42 + (i % 5) * 0.05 : 0.78 + (i % 6) * 0.045;
        nodes.push({
            x: r * Math.sin(phi) * Math.cos(theta),
            y: r * Math.sin(phi) * Math.sin(theta),
            z: r * Math.cos(phi),
            size: isInner ? 1.1 + (i % 3) * 0.5 : 0.8 + (i % 4) * 0.5,
            phase: Math.random() * Math.PI * 2,
            isInner
        });
    }

    // Orbiting energy sparks / data packets around the neural matrix
    const particles = Array.from({ length: 48 }, () => ({
        angle: Math.random() * Math.PI * 2,
        tilt: (Math.random() - 0.5) * Math.PI,
        radius: 0.92 + Math.random() * 0.34,
        speed: (Math.random() > 0.5 ? 1 : -1) * (0.008 + Math.random() * 0.018),
        size: 0.8 + Math.random() * 1.6
    }));

    // Fractured Iron Man outer HUD ring arcs
    const ringArcs = Array.from({ length: 24 }, (_, i) => ({
        radiusScale: 0.86 + (i % 6) * 0.058,
        start: (i * Math.PI * 2) / 24,
        span: 0.16 + (i % 5) * 0.18,
        speed: (i % 2 === 0 ? 1 : -1) * (0.002 + (i % 6) * 0.0013),
        width: 0.7 + (i % 3) * 0.85,
        dashed: i % 4 === 0
    }));

    // 3D tilted gyroscopic orbital rings
    const gyroRings = [
        { radius: 0.98, tiltX: 0.95, tiltY: 0.35, speed: 0.012, width: 1.2 },
        { radius: 1.08, tiltX: -0.75, tiltY: 0.85, speed: -0.009, width: 0.9 },
        { radius: 0.68, tiltX: 1.15, tiltY: -0.6, speed: 0.017, width: 1.4 }
    ];

    // Live synaptic light pulses that travel between random nodes
    const pulses = Array.from({ length: 14 }, () => ({
        from: Math.floor(Math.random() * NODE_COUNT),
        to: Math.floor(Math.random() * NODE_COUNT),
        progress: Math.random(),
        speed: 0.01 + Math.random() * 0.014
    }));

    function resizeOrbCanvas() {
        const rect = orbCanvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        orbCanvas.width = Math.max(1, Math.floor(rect.width * dpr));
        orbCanvas.height = Math.max(1, Math.floor(rect.height * dpr));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    resizeOrbCanvas();
    window.addEventListener('resize', resizeOrbCanvas);
    window.addEventListener('load', resizeOrbCanvas);

    let rotY = 0;
    let rotX = 0.25;
    let t = 0;

    function draw3DGyroRing(cx, cy, R, ring, colorRgb, alpha, time) {
        const segments = 64;
        ctx.beginPath();
        for (let i = 0; i <= segments; i++) {
            const a = (i / segments) * Math.PI * 2 + time * ring.speed * 40;
            let x = Math.cos(a) * ring.radius;
            let y = Math.sin(a) * ring.radius;
            let z = 0;

            // Tilt X
            const y1 = y * Math.cos(ring.tiltX) - z * Math.sin(ring.tiltX);
            const z1 = y * Math.sin(ring.tiltX) + z * Math.cos(ring.tiltX);
            // Tilt Y
            const x2 = x * Math.cos(ring.tiltY + rotY * 0.5) - z1 * Math.sin(ring.tiltY + rotY * 0.5);

            const px = cx + x2 * R;
            const py = cy + y1 * R;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = `rgba(${colorRgb}, ${alpha})`;
        ctx.lineWidth = ring.width;
        ctx.stroke();
    }

    function renderJarvisOrb() {
        const w = orbCanvas.clientWidth;
        const h = orbCanvas.clientHeight;
        const cx = w / 2;
        const cy = h / 2 - 6;
        const baseRadius = Math.min(w, h) * 0.41;

        ctx.globalCompositeOperation = 'source-over';
        ctx.clearRect(0, 0, w, h);

        const isSpeaking = orbState === 'speaking';
        const isListening = orbState === 'listening';
        const isThinking = orbState === 'thinking';

        const speedMult = isSpeaking ? 1.45 : isThinking ? 1.35 : isListening ? 1.2 : 0.75;
        t += 0.018 * speedMult;
        rotY += 0.005 * speedMult;
        rotX = 0.28 + Math.sin(t * 0.28) * 0.14;

        // Fiery Iron Man amber/gold palette (emerald-cyan shift while listening)
        const deepGlow = isListening ? '16, 185, 129' : '234, 88, 12';
        const primary = isListening ? '52, 211, 153' : isSpeaking ? '255, 205, 65' : '245, 158, 11';
        const coreHot = isListening ? '209, 250, 229' : '255, 245, 195';

        const pulse = isSpeaking
            ? 1 + Math.sin(t * 2.1) * 0.038 + Math.cos(t * 3.4) * 0.015
            : 1 + Math.sin(t * 1.1) * 0.018;
        const R = baseRadius * pulse;

        // Switch to additive blending so overlapping holograms glow like real light
        ctx.globalCompositeOperation = 'lighter';

        // 1. Volumetric plasma aura
        const glow = ctx.createRadialGradient(cx, cy, R * 0.04, cx, cy, R * 1.42);
        glow.addColorStop(0, `rgba(${coreHot}, ${isSpeaking ? 0.58 : 0.34})`);
        glow.addColorStop(0.22, `rgba(${primary}, ${isSpeaking ? 0.36 : 0.2})`);
        glow.addColorStop(0.55, `rgba(${deepGlow}, ${isSpeaking ? 0.16 : 0.08})`);
        glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(cx, cy, R * 1.42, 0, Math.PI * 2);
        ctx.fill();

        // 2. Outer HUD precision tick-dial & radial audio spectrum spikes
        ctx.save();
        ctx.translate(cx, cy);
        const tickCount = 72;
        for (let i = 0; i < tickCount; i++) {
            const angle = (i / tickCount) * Math.PI * 2 + t * 0.06;
            const isMajor = i % 6 === 0;
            const waveAmp = isSpeaking
                ? (Math.sin(t * 2.8 + i * 0.65) * 0.5 + 0.5) * 11
                : isThinking
                ? (Math.sin(t * 2.2 + i * 0.45) * 0.5 + 0.5) * 6
                : 0;
            const rInner = R * 1.07;
            const rOuter = rInner + (isMajor ? 9 : 4) + waveAmp;

            ctx.beginPath();
            ctx.strokeStyle = `rgba(${primary}, ${isMajor ? 0.6 : 0.28})`;
            ctx.lineWidth = isMajor ? 1.5 : 0.8;
            ctx.moveTo(Math.cos(angle) * rInner, Math.sin(angle) * rInner);
            ctx.lineTo(Math.cos(angle) * rOuter, Math.sin(angle) * rOuter);
            ctx.stroke();
        }

        // Fractured Iron Man outer arcs
        for (const arc of ringArcs) {
            arc.start += arc.speed * speedMult;
            ctx.beginPath();
            ctx.strokeStyle = `rgba(${primary}, ${isSpeaking ? 0.65 : 0.36})`;
            ctx.lineWidth = arc.width;
            ctx.setLineDash(arc.dashed ? [4, 5] : []);
            ctx.arc(0, 0, R * arc.radiusScale, arc.start, arc.start + arc.span);
            ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.restore();

        // 3. Tilted 3D gyroscopic rings
        for (const gRing of gyroRings) {
            draw3DGyroRing(cx, cy, R, gRing, primary, isSpeaking ? 0.42 : 0.24, t);
        }

        // 4. Project 3D neural nodes & synaptic web
        const cosY = Math.cos(rotY), sinY = Math.sin(rotY);
        const cosX = Math.cos(rotX), sinX = Math.sin(rotX);
        const projected = [];

        for (let i = 0; i < nodes.length; i++) {
            const n = nodes[i];
            const jitter = isSpeaking ? 1 + Math.sin(t * 2.4 + n.phase) * 0.045 : 1;
            const x1 = n.x * cosY - n.z * sinY;
            const z1 = n.x * sinY + n.z * cosY;
            const y2 = n.y * cosX - z1 * sinX;
            const z2 = n.y * sinX + z1 * cosX;

            const depth = (z2 + 1.5) / 2.5;
            projected.push({
                px: cx + x1 * R * jitter,
                py: cy + y2 * R * jitter,
                z: z2,
                alpha: Math.max(0.12, Math.min(1, depth)),
                size: n.size * (0.65 + depth * 0.8),
                isInner: n.isInner
            });
        }

        // Draw synaptic filaments
        const maxDist = R * 0.34;
        ctx.lineWidth = 0.7;
        for (let i = 0; i < projected.length; i++) {
            const a = projected[i];
            for (let j = i + 1; j < projected.length; j++) {
                const b = projected[j];
                const dx = a.px - b.px;
                const dy = a.py - b.py;
                const dist = Math.hypot(dx, dy);
                if (dist < maxDist) {
                    const lineAlpha = (1 - dist / maxDist) * Math.min(a.alpha, b.alpha) * (isSpeaking ? 0.62 : 0.38);
                    ctx.strokeStyle = a.isInner && b.isInner
                        ? `rgba(${coreHot}, ${lineAlpha.toFixed(3)})`
                        : `rgba(${primary}, ${lineAlpha.toFixed(3)})`;
                    ctx.beginPath();
                    ctx.moveTo(a.px, a.py);
                    ctx.lineTo(b.px, b.py);
                    ctx.stroke();
                }
            }
        }

        // Draw live firing synaptic pulses traveling across the neural core
        for (const p of pulses) {
            p.progress += p.speed * speedMult;
            if (p.progress >= 1) {
                p.progress = 0;
                p.from = p.to;
                p.to = Math.floor(Math.random() * NODE_COUNT);
            }
            const a = projected[p.from];
            const b = projected[p.to];
            const px = a.px + (b.px - a.px) * p.progress;
            const py = a.py + (b.py - a.py) * p.progress;

            ctx.fillStyle = `rgba(${coreHot}, ${isSpeaking ? 0.95 : 0.7})`;
            ctx.beginPath();
            ctx.arc(px, py, isSpeaking ? 2.6 : 1.9, 0, Math.PI * 2);
            ctx.fill();
        }

        // Draw glowing neural nodes
        for (const p of projected) {
            ctx.fillStyle = p.z > 0.32 || p.isInner
                ? `rgba(${coreHot}, ${p.alpha.toFixed(3)})`
                : `rgba(${primary}, ${(p.alpha * 0.85).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(p.px, p.py, p.size, 0, Math.PI * 2);
            ctx.fill();
        }

        // 5. Orbiting holographic sparks
        for (const pt of particles) {
            pt.angle += pt.speed * speedMult;
            const px = cx + Math.cos(pt.angle) * R * pt.radius;
            const py = cy + Math.sin(pt.angle) * Math.cos(pt.tilt) * R * pt.radius;
            ctx.fillStyle = `rgba(${coreHot}, ${isSpeaking ? 0.85 : 0.5})`;
            ctx.beginPath();
            ctx.arc(px, py, pt.size, 0, Math.PI * 2);
            ctx.fill();
        }

        // 6. Molten inner reactor core & counter-rotating precision reticles
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(-t * 0.75);
        ctx.strokeStyle = `rgba(${coreHot}, ${isSpeaking ? 0.95 : 0.7})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([16, 8, 4, 8]);
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.36, 0, Math.PI * 2);
        ctx.stroke();

        ctx.rotate(t * 1.55);
        ctx.strokeStyle = `rgba(${primary}, 0.9)`;
        ctx.lineWidth = 2.4;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.22, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // White-hot plasma core
        const coreDot = ctx.createRadialGradient(0, 0, 1, 0, 0, R * 0.2);
        coreDot.addColorStop(0, '#ffffff');
        coreDot.addColorStop(0.35, `rgba(${coreHot}, 0.95)`);
        coreDot.addColorStop(0.7, `rgba(${primary}, 0.45)`);
        coreDot.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = coreDot;
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // 7. Subtle Iron Man HUD telemetry micro-labels (top-right & bottom-left)
        ctx.globalCompositeOperation = 'source-over';
        ctx.font = '600 9px Orbitron, sans-serif';
        ctx.fillStyle = `rgba(${primary}, 0.55)`;
        ctx.textAlign = 'right';
        ctx.fillText(`SYNAPSE MATRIX // ${orbState.toUpperCase()}`, w - 24, 28);
        ctx.fillStyle = `rgba(${primary}, 0.38)`;
        ctx.fillText(`CORE SYNC ${(98.4 + Math.sin(t) * 1.2).toFixed(1)}%`, w - 24, 41);

        ctx.textAlign = 'left';
        ctx.fillText(`MK-LXXXV NEURAL INTERFACE`, 24, h - 22);

        requestAnimationFrame(renderJarvisOrb);
    }

    requestAnimationFrame(renderJarvisOrb);
}

let eqInterval = null;
let currentAudio = null;
let isListening = false;
let recognition = null;
let voiceIdConfigured = false;
let mediaRecorder = null;
let recordedChunks = [];
let lastVoiceResult = null;

const BASE_SYSTEM_PROMPT = `You are J.A.R.V.I.S., Tony Stark's refined, witty, British-mannered AI assistant. Address the user as "sir" occasionally. Keep responses concise, helpful, and natural for spoken voice output (no markdown formatting or asterisks).

You DO have live integrations connected through the user's Cloudflare Worker:
- Google Workspace (Gmail inbox & Google Calendar)
- Local Weather
- VirusTotal security scanning
- Biometric Voice ID

Whenever live data from these tools is included below under LIVE CONTEXT, ALWAYS use it directly to answer the user. Never claim you lack access to their inbox, calendar, weather, or voice ID when LIVE CONTEXT is provided. If LIVE CONTEXT contains an authError, gmailError, calendarError, or fetch error, report that exact error clearly so the user knows what to fix.

You can also perform two actions by outputting ONLY a single valid JSON object (with no extra text):
1. To create a Google Calendar event:
{"action":"calendar_create","account":1,"summary":"Event title","start":"YYYY-MM-DDTHH:mm:ssZ","end":"YYYY-MM-DDTHH:mm:ssZ","description":"Optional notes"}
2. To send a Gmail message:
{"action":"gmail_send","account":1,"to":"recipient@example.com","subject":"Email subject","body":"Email body text"}
Use "account":2 if the user specifies their second account, otherwise default to 1. Only output JSON when the user explicitly asks you to create/add/schedule a calendar event or send an email.`;

const conversationHistory = [
    { role: 'system', content: BASE_SYSTEM_PROMPT }
];

function updateVoiceBadge(text, type = 'neutral') {
    voiceBadge.textContent = text;
    if (type === 'ok') {
        voiceBadge.className = 'hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-hud tracking-wider uppercase border border-emerald-500/50 bg-emerald-500/15 text-emerald-300';
    } else if (type === 'warn') {
        voiceBadge.className = 'hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-hud tracking-wider uppercase border border-amber-500/50 bg-amber-500/15 text-amber-300';
    } else {
        voiceBadge.className = 'hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-hud tracking-wider uppercase border border-slate-700 bg-slate-900/70 text-slate-400';
    }
}

// Check if a biometric voiceprint is saved in Cloudflare KV on startup
async function loadVoiceIdStatus() {
    try {
        const res = await fetch(`${WORKER_URL}/api/voice-id/status`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
        });
        if (res.ok) {
            const data = await res.json();
            if (data.configured) {
                voiceIdConfigured = true;
                updateVoiceBadge('Voice ID: Ready', 'ok');
                enrollBtn.textContent = 'Re-Enroll Voice';
            } else {
                enrollBtn.textContent = 'Enroll Voice';
            }
        }
    } catch (e) {
        console.warn('Could not load Voice ID status:', e);
    }
}
loadVoiceIdStatus();

// Record a short audio clip using MediaRecorder for biometric speaker ID
async function recordAudioClip(durationMs = 4000) {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    return new Promise((resolve, reject) => {
        const chunks = [];
        const recorder = new MediaRecorder(stream);
        recorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) chunks.push(e.data);
        };
        recorder.onstop = () => {
            stream.getTracks().forEach(t => t.stop());
            resolve(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }));
        };
        recorder.onerror = (err) => {
            stream.getTracks().forEach(t => t.stop());
            reject(err);
        };
        recorder.start();
        setTimeout(() => {
            if (recorder.state !== 'inactive') recorder.stop();
        }, durationMs);
    });
}

// Enroll Voice button: records 4 seconds and sends to Render via Cloudflare Worker
enrollBtn.addEventListener('click', async () => {
    enrollBtn.disabled = true;
    enrollBtn.textContent = 'Recording (4s)...';
    setState('listening', 'Recording voiceprint...');
    appendMessage('JARVIS', 'Please speak naturally for 4 seconds so I can learn your voice, sir.');

    try {
        const blob = await recordAudioClip(4000);
        setState('thinking', 'Enrolling Voiceprint...');
        const formData = new FormData();
        formData.append('file', blob, 'enroll.webm');

        const res = await fetch(`${WORKER_URL}/api/voice-id/enroll`, {
            method: 'POST',
            body: formData,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw new Error(data.error || `HTTP ${res.status}`);
        }
        voiceIdConfigured = true;
        updateVoiceBadge('Voice ID: Ready', 'ok');
        enrollBtn.textContent = 'Re-Enroll Voice';
        appendMessage('JARVIS', `Biometric voiceprint saved (${data.dimensions} dimensions), sir. I'll now verify your voice whenever you speak.`);
    } catch (e) {
        console.error('Voice enroll error:', e);
        enrollBtn.textContent = voiceIdConfigured ? 'Re-Enroll Voice' : 'Enroll Voice';
        appendMessage('JARVIS', `Could not enroll voiceprint: ${e.message}`);
    } finally {
        enrollBtn.disabled = false;
        setState('idle');
    }
});

// Start/stop background audio recording alongside SpeechRecognition for live verification
async function startVerifyRecording() {
    if (!voiceIdConfigured) return;
    try {
        recordedChunks = [];
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaRecorder = new MediaRecorder(stream);
        mediaRecorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) recordedChunks.push(e.data);
        };
        mediaRecorder.start();
    } catch (e) {
        console.warn('Could not start verify recorder:', e);
    }
}

async function stopAndVerifyRecording() {
    if (!mediaRecorder || mediaRecorder.state === 'inactive') return;
    const rec = mediaRecorder;
    mediaRecorder = null;
    await new Promise((resolve) => {
        rec.onstop = () => {
            rec.stream.getTracks().forEach(t => t.stop());
            resolve();
        };
        rec.stop();
    });
    if (!recordedChunks.length) return;
    const blob = new Blob(recordedChunks, { type: rec.mimeType || 'audio/webm' });
    recordedChunks = [];

    try {
        const formData = new FormData();
        formData.append('file', blob, 'verify.webm');
        const res = await fetch(`${WORKER_URL}/api/voice-id/verify`, {
            method: 'POST',
            body: formData,
        });
        if (res.ok) {
            const data = await res.json();
            if (data.configured) {
                const pct = Math.round((data.confidence || 0) * 100);
                lastVoiceResult = { verified: Boolean(data.verified), confidencePct: pct };
                if (data.verified) {
                    updateVoiceBadge(`Verified (${pct}%)`, 'ok');
                } else {
                    updateVoiceBadge(`Unverified (${pct}%)`, 'warn');
                }
            }
        }
    } catch (e) {
        console.warn('Voice verify error:', e);
    }
}

function setState(state, label) {
    orbState = state || 'idle';
    coreStage.classList.remove('state-listening', 'state-thinking', 'state-speaking');
    if (eqInterval) {
        clearInterval(eqInterval);
        eqInterval = null;
    }
    eqBars.forEach(bar => bar.style.height = '6px');

    if (state === 'listening') {
        coreStage.classList.add('state-listening');
        statusDot.className = 'w-3 h-3 rounded-full bg-emerald-400 shadow-[0_0_12px_#10b981]';
        statusText.textContent = label || 'Listening...';
        animateEq(18);
    } else if (state === 'thinking') {
        coreStage.classList.add('state-thinking');
        statusDot.className = 'w-3 h-3 rounded-full bg-amber-400 shadow-[0_0_12px_#f59e0b]';
        statusText.textContent = label || 'Processing...';
        animateEq(14);
    } else if (state === 'speaking') {
        coreStage.classList.add('state-speaking');
        statusDot.className = 'w-3 h-3 rounded-full bg-yellow-300 shadow-[0_0_14px_#fde047]';
        statusText.textContent = label || 'Speaking...';
        animateEq(26);
    } else {
        statusDot.className = 'w-3 h-3 rounded-full bg-amber-400 shadow-[0_0_12px_#fbbf24]';
        statusText.textContent = label || 'Online & Standing By';
    }
}

function animateEq(maxHeight) {
    eqInterval = setInterval(() => {
        eqBars.forEach(bar => {
            const h = Math.floor(Math.random() * maxHeight) + 5;
            bar.style.height = `${h}px`;
        });
    }, 190);
}

function appendMessage(sender, text) {
    const wrapper = document.createElement('div');
    const isUser = sender === 'YOU';
    wrapper.className = isUser
        ? 'self-end max-w-[85%] bg-zinc-900/95 border border-zinc-700/70 text-zinc-100 rounded-2xl rounded-tr-sm px-4 py-2.5 text-sm leading-relaxed'
        : 'self-start max-w-[85%] bg-amber-950/35 border border-amber-500/30 text-amber-100 rounded-2xl rounded-tl-sm px-4 py-2.5 text-sm leading-relaxed';

    const tag = document.createElement('div');
    tag.className = `text-[10px] font-hud tracking-widest mb-1 ${isUser ? 'text-zinc-400 text-right' : 'text-amber-400'}`;
    tag.textContent = isUser ? 'YOU' : 'J.A.R.V.I.S.';

    const body = document.createElement('div');
    body.textContent = text;

    wrapper.appendChild(tag);
    wrapper.appendChild(body);
    chatLog.appendChild(wrapper);
    chatLog.scrollTop = chatLog.scrollHeight;
}

async function askGroq(userMessage) {
    conversationHistory.push({ role: 'user', content: userMessage });
    setState('thinking', 'Consulting Groq Core...');

    let extraSystemContext = '';
    if (lastVoiceResult) {
        extraSystemContext += `\n[Biometric Voice ID]: verified=${lastVoiceResult.verified}, confidence=${lastVoiceResult.confidencePct}%. If verified is true, confirm you recognize sir's voice.`;
        lastVoiceResult = null;
    }

    if (/\b(email|emails|inbox|mail|gmail|unread|messages?|calendar|schedule|meeting|meetings|event|events|appointment)\b/i.test(userMessage)) {
        try {
            setState('thinking', 'Checking Google Accounts...');
            const gRes = await fetch(`${WORKER_URL}/api/google`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
            });
            if (gRes.ok) {
                const gData = await gRes.json();
                extraSystemContext += `\n[Google Workspace Data]: ${JSON.stringify(gData.accounts)}`;
            } else {
                const errText = await gRes.text().catch(() => '');
                extraSystemContext += `\n[Google Workspace Error]: Worker returned HTTP ${gRes.status} ${errText.slice(0, 200)}`;
            }
        } catch (e) {
            console.warn('Google Worker check failed:', e);
            extraSystemContext += `\n[Google Workspace Error]: Fetch failed (${e.message})`;
        }
    }

    if (/\b(weather|forecast|temperature|rain|wind|cold|warm|sunny|umbrella)\b/i.test(userMessage)) {
        try {
            setState('thinking', 'Checking Local Weather...');
            const wRes = await fetch(`${WORKER_URL}/api/weather`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
            });
            if (wRes.ok) {
                const wData = await wRes.json();
                extraSystemContext += `\n[Local Weather Data]: ${JSON.stringify(wData)}`;
            } else {
                extraSystemContext += `\n[Weather Error]: HTTP ${wRes.status}`;
            }
        } catch (e) {
            console.warn('Weather Worker check failed:', e);
        }
    }

    // VirusTotal security scan when user asks to scan/check a URL, domain, IP, or hash
    const vtMatch = userMessage.match(/(https?:\/\/[^\s]+|[a-f0-9]{64}|[a-f0-9]{40}|[a-f0-9]{32}|(?:\d{1,3}\.){3}\d{1,3}|[a-z0-9-]+(?:\.[a-z0-9-]+)+)/i);
    if (vtMatch && /\b(scan|virustotal|virus|malware|safe|phishing|suspicious|check\s+(?:this|link|url|site|domain|ip|hash|file))\b/i.test(userMessage)) {
        try {
            setState('thinking', 'Scanning with VirusTotal...');
            const vtRes = await fetch(`${WORKER_URL}/api/virustotal`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ target: vtMatch[0] }),
            });
            if (vtRes.ok) {
                const vtData = await vtRes.json();
                extraSystemContext += `\n[VirusTotal Scan Result]: ${JSON.stringify(vtData)}`;
            } else {
                const vtErr = await vtRes.json().catch(() => ({}));
                extraSystemContext += `\n[VirusTotal Error]: ${vtErr.error || 'Unable to scan target'}`;
            }
        } catch (e) {
            console.warn('VirusTotal Worker check failed:', e);
        }
    }

    // Merge LIVE CONTEXT directly into the primary system prompt (index 0) so Groq always respects it
    const messagesToSend = extraSystemContext
        ? [
            { role: 'system', content: `${BASE_SYSTEM_PROMPT}\n\nLIVE CONTEXT (use this to answer the user's latest message):${extraSystemContext}` },
            ...conversationHistory.slice(1)
        ]
        : conversationHistory;

    try {
        const response = await fetch(`${WORKER_URL}/api/groq`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: DEFAULT_GROQ_MODEL,
                messages: messagesToSend,
                temperature: 0.7,
                max_tokens: 350
            })
        });

        if (!response.ok) {
            const errData = await response.json().catch(() => ({}));
            const errMsg = errData?.error?.message || `HTTP ${response.status}`;
            throw new Error(errMsg);
        }

        const data = await response.json();
        let reply = data?.choices?.[0]?.message?.content?.trim() || 'I received an empty response, sir.';

        if (reply.startsWith('{') && reply.endsWith('}')) {
            try {
                const cmd = JSON.parse(reply);
                if (cmd.action === 'calendar_create') {
                    setState('thinking', 'Creating Calendar Event...');
                    const calRes = await fetch(`${WORKER_URL}/api/calendar/create`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(cmd),
                    });
                    if (!calRes.ok) {
                        const err = await calRes.json().catch(() => ({}));
                        throw new Error(err?.error?.message || `HTTP ${calRes.status}`);
                    }
                    reply = `Done, sir. I've added "${cmd.summary}" to Account ${cmd.account || 1}'s calendar.`;
                } else if (cmd.action === 'gmail_send') {
                    setState('thinking', 'Sending Email...');
                    const mailRes = await fetch(`${WORKER_URL}/api/gmail/send`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(cmd),
                    });
                    if (!mailRes.ok) {
                        const err = await mailRes.json().catch(() => ({}));
                        throw new Error(err?.error?.message || `HTTP ${mailRes.status}`);
                    }
                    reply = `Email sent to ${cmd.to} from Account ${cmd.account || 1}, sir.`;
                }
            } catch (actionErr) {
                reply = `My apologies, sir. I couldn't complete that action: ${actionErr.message}`;
            }
        }

        conversationHistory.push({ role: 'assistant', content: reply });
        return reply;
    } catch (err) {
        const msg = err.message === 'Failed to fetch'
            ? 'Network request blocked (Failed to fetch). If running inside a sandboxed preview, please open this file from your GitHub Pages URL.'
            : err.message;
        return `My apologies, sir. I encountered an error communicating with the Groq servers: ${msg}`;
    }
}

function fallbackSpeak(text) {
    if (!('speechSynthesis' in window)) {
        setState('idle');
        return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-GB';
    utterance.rate = 0.98;
    utterance.pitch = 0.95;

    utterance.onstart = () => setState('speaking', 'Speaking (Browser Voice)...');
    utterance.onend = () => setState('idle');
    utterance.onerror = () => setState('idle');

    window.speechSynthesis.speak(utterance);
}

async function speakText(text) {
    if (currentAudio) {
        currentAudio.pause();
        currentAudio = null;
    }

    try {
        setState('thinking', 'Synthesizing Voice...');
        const response = await fetch(`${WORKER_URL}/api/tts`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text })
        });

        if (!response.ok) {
            const errText = await response.text().catch(() => '');
            throw new Error(`Fish Audio HTTP ${response.status}${errText ? ': ' + errText.slice(0, 120) : ''}`);
        }

        const audioBlob = await response.blob();
        const audioUrl = URL.createObjectURL(audioBlob);
        currentAudio = new Audio(audioUrl);

        currentAudio.onplay = () => setState('speaking', 'Speaking...');
        currentAudio.onended = () => {
            URL.revokeObjectURL(audioUrl);
            setState('idle');
        };
        currentAudio.onerror = () => {
            URL.revokeObjectURL(audioUrl);
            setState('idle');
        };

        await currentAudio.play();
    } catch (err) {
        console.warn('Fish Audio failed or blocked by CORS, falling back to Web Speech API:', err);
        appendMessage('JARVIS', `[Voice Notice: Fish Audio failed (${err.message}). Using browser voice fallback.]`);
        fallbackSpeak(text);
    }
}

async function handleUserInput(text) {
    const trimmed = text.trim();
    if (!trimmed) return;
    appendMessage('YOU', trimmed);
    promptInput.value = '';

    const reply = await askGroq(trimmed);
    appendMessage('JARVIS', reply);
    await speakText(reply);
}

promptForm.addEventListener('submit', (e) => {
    e.preventDefault();
    handleUserInput(promptInput.value);
});

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (SpeechRecognition) {
    recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.lang = 'en-GB';
    recognition.interimResults = false;

    recognition.onstart = () => {
        isListening = true;
        micLabel.textContent = 'Listening...';
        setState('listening');
        startVerifyRecording();
    };

    recognition.onresult = async (event) => {
        const transcript = event.results[0][0].transcript.trim();
        await stopAndVerifyRecording();
        handleUserInput(transcript);
    };

    recognition.onerror = () => {
        stopAndVerifyRecording();
        isListening = false;
        micLabel.textContent = 'Speak';
        setState('idle');
    };

    recognition.onend = () => {
        stopAndVerifyRecording();
        isListening = false;
        micLabel.textContent = 'Speak';
        if (coreStage.classList.contains('state-listening')) {
            setState('idle');
        }
    };
}

micBtn.addEventListener('click', () => {
    if (!recognition) {
        appendMessage('JARVIS', 'Speech recognition is not supported in this browser, sir. Please type your command instead.');
        return;
    }
    if (isListening) {
        recognition.stop();
    } else {
        recognition.start();
    }
});
