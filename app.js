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

// HUD Date, Clock, Calendar Strip & Weather Elements
const calendarStrip = document.getElementById('calendarStrip');
const hudMonth = document.getElementById('hudMonth');
const hudDayNum = document.getElementById('hudDayNum');
const hudWeekday = document.getElementById('hudWeekday');
const hudClock = document.getElementById('hudClock');
const hudFullDate = document.getElementById('hudFullDate');
const weatherTemp = document.getElementById('weatherTemp');
const weatherDesc = document.getElementById('weatherDesc');
const weatherHiLo = document.getElementById('weatherHiLo');
const weatherRain = document.getElementById('weatherRain');
const weatherWind = document.getElementById('weatherWind');

// Populate top calendar day strip (1..daysInMonth) highlighting today
function renderCalendarStrip() {
    if (!calendarStrip) return;
    const now = new Date();
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const today = now.getDate();
    calendarStrip.innerHTML = '';
    for (let d = 1; d <= daysInMonth; d++) {
        const span = document.createElement('span');
        span.className = `calendar-day${d === today ? ' today' : ''}`;
        span.textContent = String(d).padStart(2, '0');
        calendarStrip.appendChild(span);
    }
}

// Live HUD Clock & Date
function updateHudClock() {
    const now = new Date();
    if (hudMonth) hudMonth.textContent = now.toLocaleDateString('en-GB', { month: 'short' }).toUpperCase();
    if (hudDayNum) hudDayNum.textContent = String(now.getDate()).padStart(2, '0');
    if (hudWeekday) hudWeekday.textContent = now.toLocaleDateString('en-GB', { weekday: 'long' });
    if (hudClock) hudClock.textContent = now.toLocaleTimeString('en-GB', { hour12: false });
    if (hudFullDate) hudFullDate.textContent = now.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

renderCalendarStrip();
updateHudClock();
setInterval(updateHudClock, 1000);

// Weather code helper for Open-Meteo
function describeWeatherCode(code) {
    const map = {
        0: 'Clear sky', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast',
        45: 'Foggy', 48: 'Rime fog', 51: 'Light drizzle', 53: 'Drizzle',
        61: 'Light rain', 63: 'Moderate rain', 65: 'Heavy rain',
        71: 'Light snow', 73: 'Snow', 80: 'Rain showers', 95: 'Thunderstorm'
    };
    return map[code] || 'Conditions steady';
}

// Fetch live weather into the right HUD panel on load (and every 15 mins)
async function loadHudWeather() {
    try {
        const res = await fetch(`${WORKER_URL}/api/weather`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
        });
        if (!res.ok) return;
        const data = await res.json();
        const cur = data.current_weather;
        const daily = data.daily;
        if (cur) {
            if (weatherTemp) weatherTemp.textContent = `${Math.round(cur.temperature)}°C`;
            if (weatherDesc) weatherDesc.textContent = describeWeatherCode(cur.weathercode);
            if (weatherWind) weatherWind.textContent = `${Math.round(cur.windspeed)} km/h`;
        }
        if (daily) {
            const hi = Math.round(daily.temperature_2m_max?.[0] ?? 0);
            const lo = Math.round(daily.temperature_2m_min?.[0] ?? 0);
            const rain = daily.precipitation_probability_max?.[0] ?? 0;
            if (weatherHiLo) weatherHiLo.textContent = `${hi}° / ${lo}°`;
            if (weatherRain) weatherRain.textContent = `${rain}%`;
        }
    } catch (e) {
        if (weatherDesc) weatherDesc.textContent = 'Offline';
    }
}
loadHudWeather();
setInterval(loadHudWeather, 15 * 60 * 1000);

// Quick Directive buttons
document.querySelectorAll('.quick-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        const prompt = btn.getAttribute('data-prompt');
        if (prompt) handleUserInput(prompt);
    });
});

let eqInterval = null;
let currentAudio = null;
let isListening = false;
let recognition = null;
let voiceIdConfigured = false;
let mediaRecorder = null;
let recordedChunks = [];
let lastVoiceResult = null;

const conversationHistory = [
    {
        role: 'system',
        content: `You are J.A.R.V.I.S., Tony Stark's refined, witty, British-mannered AI assistant. Address the user as "sir" occasionally. Keep responses concise, helpful, and natural for spoken voice output (no markdown formatting or asterisks).

You DO have a live biometric speaker-verification (Voice ID) system connected. When live Voice ID context is provided, use it to confirm whether you recognize the speaker's voice and their confidence score.

You can also perform two actions by outputting ONLY a single valid JSON object (with no extra text):
1. To create a Google Calendar event:
{"action":"calendar_create","account":1,"summary":"Event title","start":"YYYY-MM-DDTHH:mm:ssZ","end":"YYYY-MM-DDTHH:mm:ssZ","description":"Optional notes"}
2. To send a Gmail message:
{"action":"gmail_send","account":1,"to":"recipient@example.com","subject":"Email subject","body":"Email body text"}
Use "account":2 if the user specifies their second account, otherwise default to 1. Only output JSON when the user explicitly asks you to create/add/schedule a calendar event or send an email.`
    }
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
        statusDot.className = 'w-3 h-3 rounded-full bg-yellow-400 shadow-[0_0_14px_#facc15]';
        statusText.textContent = label || 'Speaking...';
        animateEq(26);
    } else {
        statusDot.className = 'w-3 h-3 rounded-full bg-cyan-400 shadow-[0_0_10px_#22d3ee]';
        statusText.textContent = label || 'Online & Standing By';
    }
}

function animateEq(maxHeight) {
    eqInterval = setInterval(() => {
        eqBars.forEach(bar => {
            const h = Math.floor(Math.random() * maxHeight) + 5;
            bar.style.height = `${h}px`;
        });
    }, 120);
}

function appendMessage(sender, text) {
    const wrapper = document.createElement('div');
    const isUser = sender === 'YOU';
    wrapper.className = isUser
        ? 'self-end max-w-[85%] bg-slate-800/90 border border-slate-600/50 text-slate-100 rounded-2xl rounded-tr-sm px-4 py-2.5 text-sm leading-relaxed'
        : 'self-start max-w-[85%] bg-cyan-950/40 border border-cyan-500/30 text-cyan-100 rounded-2xl rounded-tl-sm px-4 py-2.5 text-sm leading-relaxed';

    const tag = document.createElement('div');
    tag.className = `text-[10px] font-hud tracking-widest mb-1 ${isUser ? 'text-slate-400 text-right' : 'text-cyan-400'}`;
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
        extraSystemContext += `\nLive biometric Voice ID result for this spoken message: verified=${lastVoiceResult.verified}, confidence=${lastVoiceResult.confidencePct}%. If verified is true, the speaker is confirmed to be your authorized user (sir). If false, the voice did not match your enrolled voiceprint.`;
        lastVoiceResult = null;
    }

    if (/\b(email|emails|inbox|mail|gmail|calendar|schedule|meeting|meetings|event|events|appointment)\b/i.test(userMessage)) {
        try {
            setState('thinking', 'Checking Google Accounts...');
            const gRes = await fetch(`${WORKER_URL}/api/google`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
            });
            if (gRes.ok) {
                const gData = await gRes.json();
                extraSystemContext += `\nLive Google Workspace data for both accounts (summarize naturally for voice):\n${JSON.stringify(gData.accounts)}`;
            }
        } catch (e) {
            console.warn('Google Worker check failed:', e);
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
                extraSystemContext += `\nLive Weather data (summarize naturally for voice):\n${JSON.stringify(wData)}`;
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
                extraSystemContext += `\nLive VirusTotal scan result (give a concise security verdict):\n${JSON.stringify(vtData)}`;
            } else {
                const vtErr = await vtRes.json().catch(() => ({}));
                extraSystemContext += `\nVirusTotal scan error: ${vtErr.error || 'Unable to scan target'}`;
            }
        } catch (e) {
            console.warn('VirusTotal Worker check failed:', e);
        }
    }

    const messagesToSend = extraSystemContext
        ? [...conversationHistory, { role: 'system', content: extraSystemContext }]
        : conversationHistory;

    try {
        const response = await fetch(`${WORKER_URL}/api/groq`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: DEFAULT_GROQ_MODEL,
                messages: messagesToSend,
                temperature: 0.7,
                max_tokens: 300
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