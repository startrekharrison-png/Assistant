const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-20b';
const WORKER_URL = 'https://jarvis.startrekharrison.workers.dev';
const VOICE_MATCH_THRESHOLD = 0.88;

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

let eqInterval = null;
let currentAudio = null;
let isListening = false;
let recognition = null;
let savedVoiceprint = null;
let activeMicStream = null;
let liveAnalyser = null;
let liveAudioCtx = null;
let sampleFrames = [];
let sampleTimer = null;

const conversationHistory = [
    {
        role: 'system',
        content: `You are J.A.R.V.I.S., Tony Stark's refined, witty, British-mannered AI assistant. Address the user as "sir" occasionally. Keep responses concise, helpful, and natural for spoken voice output (no markdown formatting or asterisks).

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

// Load saved voiceprint from Cloudflare KV on startup
async function loadVoiceprint() {
    try {
        const res = await fetch(`${WORKER_URL}/api/voiceprint`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'get' }),
        });
        if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data.profile) && data.profile.length > 0) {
                savedVoiceprint = data.profile;
                updateVoiceBadge('Voice ID: Ready', 'ok');
                enrollBtn.textContent = 'Re-Enroll Voice';
            }
        }
    } catch (e) {
        console.warn('Could not load voiceprint:', e);
    }
}
loadVoiceprint();

// Compress a frequency spectrum into 16 normalized voice bands
function extractVoiceBands(analyser) {
    const bins = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(bins);
    const bands = [];
    const usableBins = Math.min(128, bins.length);
    const step = Math.floor(usableBins / 16);
    let total = 0;
    for (let i = 0; i < 16; i++) {
        let sum = 0;
        for (let j = 0; j < step; j++) sum += bins[i * step + j];
        const avg = sum / step;
        bands.push(avg);
        total += avg;
    }
    if (total < 180) return null; // Ignore silence
    return bands.map(v => v / (total || 1));
}

function averageProfiles(frames) {
    if (!frames.length) return null;
    const out = new Array(16).fill(0);
    for (const f of frames) {
        for (let i = 0; i < 16; i++) out[i] += f[i];
    }
    return out.map(v => v / frames.length);
}

function cosineSimilarity(a, b) {
    if (!a || !b || a.length !== b.length) return 0;
    let dot = 0, magA = 0, magB = 0;
    for (let i = 0; i < a.length; i++) {
        dot += a[i] * b[i];
        magA += a[i] * a[i];
        magB += b[i] * b[i];
    }
    if (!magA || !magB) return 0;
    return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

async function startVoiceSampling() {
    try {
        sampleFrames = [];
        activeMicStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        liveAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const source = liveAudioCtx.createMediaStreamSource(activeMicStream);
        liveAnalyser = liveAudioCtx.createAnalyser();
        liveAnalyser.fftSize = 512;
        source.connect(liveAnalyser);
        sampleTimer = setInterval(() => {
            const frame = extractVoiceBands(liveAnalyser);
            if (frame) sampleFrames.push(frame);
        }, 100);
    } catch (e) {
        console.warn('Mic sampling unavailable:', e);
    }
}

function stopVoiceSampling() {
    if (sampleTimer) { clearInterval(sampleTimer); sampleTimer = null; }
    if (activeMicStream) { activeMicStream.getTracks().forEach(t => t.stop()); activeMicStream = null; }
    if (liveAudioCtx) { liveAudioCtx.close().catch(() => {}); liveAudioCtx = null; }
    return averageProfiles(sampleFrames);
}

// Enroll Voice button (3-second sample saved to Cloudflare KV)
enrollBtn.addEventListener('click', async () => {
    setState('listening', 'Enrolling Voice (3s)...');
    enrollBtn.disabled = true;
    enrollBtn.textContent = 'Recording...';
    appendMessage('JARVIS', 'Please speak naturally for three seconds, sir, so I can register your voiceprint.');
    await startVoiceSampling();
    setTimeout(async () => {
        const profile = stopVoiceSampling();
        enrollBtn.disabled = false;
        if (!profile) {
            setState('idle');
            enrollBtn.textContent = savedVoiceprint ? 'Re-Enroll Voice' : 'Enroll Voice';
            appendMessage('JARVIS', 'I did not hear enough speech to create a voiceprint, sir. Please try again.');
            return;
        }
        savedVoiceprint = profile;
        try {
            await fetch(`${WORKER_URL}/api/voiceprint`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'save', profile }),
            });
            updateVoiceBadge('Voice ID: Ready', 'ok');
            enrollBtn.textContent = 'Re-Enroll Voice';
            appendMessage('JARVIS', 'Voiceprint registered and saved to my memory, sir. I will now recognise you when you speak.');
        } catch (e) {
            appendMessage('JARVIS', 'Voiceprint captured locally, though I could not save it to KV.');
        }
        setState('idle');
    }, 3200);
});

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
        statusDot.className = 'w-3 h-3 rounded-full bg-cyan-300 shadow-[0_0_14px_#67e8f9]';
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
        if (savedVoiceprint) startVoiceSampling();
    };

    recognition.onresult = (event) => {
        const transcript = event.results[0][0].transcript;
        if (savedVoiceprint) {
            const liveProfile = stopVoiceSampling();
            if (liveProfile) {
                const score = cosineSimilarity(savedVoiceprint, liveProfile);
                const pct = Math.round(score * 100);
                if (score >= VOICE_MATCH_THRESHOLD) {
                    updateVoiceBadge(`Verified (${pct}%)`, 'ok');
                } else {
                    updateVoiceBadge(`Unrecognised (${pct}%)`, 'warn');
                    appendMessage('JARVIS', `Voice verification check did not match your profile (${pct}% similarity), sir. Proceeding with caution.`);
                }
            }
        }
        handleUserInput(transcript);
    };

    recognition.onerror = () => {
        stopVoiceSampling();
        isListening = false;
        micLabel.textContent = 'Speak';
        setState('idle');
    };

    recognition.onend = () => {
        stopVoiceSampling();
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
