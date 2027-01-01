export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const normalizedPath = path.replace(/\/+$/, '') || '/';
    const origin = request.headers.get('Origin') || '';

    const primaryAllowedOrigin = (env.ALLOWED_ORIGIN || 'https://jarvis.ily3000.uk').replace(/\/+$/, '');
    const ALLOWED_ORIGINS = [
      primaryAllowedOrigin,
      'https://jarvis.ily3000.uk',
      'https://startrekharrison.github.io',
      'http://localhost:8787',
      'http://localhost:3000',
      'http://127.0.0.1:5500',
    ];

    const corsOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : primaryAllowedOrigin;
    const corsHeaders = {
      'Access-Control-Allow-Origin': corsOrigin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Strict-Lock, X-Voice-Token',
      'Vary': 'Origin',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    function jsonResponse(data, status = 200) {
      return new Response(JSON.stringify(data), {
        status,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const kv = env.JARVIS_MEMORY || env.JARVIS_KV || null;
    const VOICE_SERVICE_URL = (env.VOICE_ID_URL || env.RENDER_VOICE_URL || 'https://jarvis-voice-id.onrender.com').replace(/\/+$/, '');

    function getVoiceServiceHeaders() {
      const headers = {};
      if (env.VOICE_ID_SECRET) {
        headers['X-Voice-Secret'] = env.VOICE_ID_SECRET;
        headers['Authorization'] = `Bearer ${env.VOICE_ID_SECRET}`;
      }
      return headers;
    }

    async function requireStrictVoiceToken() {
      if (request.headers.get('X-Strict-Lock') !== 'true') return null;
      if (!kv) {
        return jsonResponse({ error: 'Strict Lock Mode: KV binding JARVIS_MEMORY missing.', strictLockBlocked: true }, 403);
      }
      const token = (request.headers.get('X-Voice-Token') || '').trim();
      if (!token) {
        return jsonResponse({ error: 'Strict Lock Mode: Biometric voice verification (>=75%) required.', strictLockBlocked: true }, 403);
      }
      const valid = await kv.get(`voice_token_${token}`);
      if (!valid) {
        return jsonResponse({ error: 'Strict Lock Mode: Voice verification token invalid or expired.', strictLockBlocked: true }, 403);
      }
      return null;
    }

    async function getSavedVoiceEmbedding() {
      if (!kv) return null;
      const candidateKeys = [
        'voice_embedding',
        'jarvis_voice_embedding',
        'owner_voice_embedding',
        'voiceprint',
        'voice_id',
      ];

      for (const key of candidateKeys) {
        const val = await kv.get(key);
        if (val) return { key, value: val };
      }

      try {
        const listed = await kv.list({ limit: 100 });
        for (const k of listed.keys || []) {
          const name = k.name.toLowerCase();
          if (name.startsWith('voice_token_')) continue;
          if (name.includes('voice') || name.includes('embed')) {
            const val = await kv.get(k.name);
            if (val) return { key: k.name, value: val };
          }
        }
      } catch {}

      return null;
    }

    async function loadAllMemories() {
      if (!kv) return [];
      const items = [];
      const seen = new Set();

      function pushValue(val) {
        if (!val) return;
        let parsed = val;
        if (typeof val === 'string') {
          const trimmed = val.trim();
          if (!trimmed) return;
          if ((trimmed.startsWith('[') && trimmed.endsWith(']')) || (trimmed.startsWith('{') && trimmed.endsWith('}'))) {
            try {
              parsed = JSON.parse(trimmed);
            } catch {
              parsed = trimmed;
            }
          } else {
            parsed = trimmed;
          }
        }

        if (Array.isArray(parsed)) {
          for (const el of parsed) {
            const str = typeof el === 'string' ? el.trim() : JSON.stringify(el);
            if (str && !seen.has(str)) {
              seen.add(str);
              items.push(str);
            }
          }
        } else if (typeof parsed === 'object' && parsed !== null) {
          if (Array.isArray(parsed.memories)) {
            pushValue(parsed.memories);
          } else {
            const str = JSON.stringify(parsed);
            if (!seen.has(str)) {
              seen.add(str);
              items.push(str);
            }
          }
        } else {
          const str = String(parsed).trim();
          if (str && !seen.has(str)) {
            seen.add(str);
            items.push(str);
          }
        }
      }

      const primaryKeys = ['memories', 'jarvis_memories', 'personal_memories', 'memory', 'conversation_history', 'chat_history'];
      const checked = new Set();
      for (const key of primaryKeys) {
        checked.add(key);
        const raw = await kv.get(key);
        if (raw) pushValue(raw);
      }

      try {
        const listed = await kv.list({ limit: 100 });
        for (const k of listed.keys || []) {
          if (checked.has(k.name)) continue;
          const lower = k.name.toLowerCase();
          if (lower.startsWith('voice_token_') || lower.includes('voice') || lower.includes('embed')) continue;
          const raw = await kv.get(k.name);
          if (raw) pushValue(raw);
        }
      } catch {}

      return items;
    }

    function getGoogleCreds(accountNum) {
      const acc = Number(accountNum) === 2 ? 2 : 1;
      const clientId = env.GOOGLE_CLIENT_ID;
      const clientSecret = env.GOOGLE_CLIENT_SECRET;
      const refreshToken = acc === 2
        ? env.GOOGLE_REFRESH_TOKEN_2
        : env.GOOGLE_REFRESH_TOKEN_1;
      return { clientId, clientSecret, refreshToken };
    }

    async function getGoogleAccessToken(accountNum) {
      const { clientId, clientSecret, refreshToken } = getGoogleCreds(accountNum);
      if (!clientId || !clientSecret || !refreshToken) {
        return { token: null, error: `Missing Google OAuth secrets for Account ${accountNum}` };
      }

      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: refreshToken,
          grant_type: 'refresh_token',
        }),
      });

      const tokenData = await tokenRes.json().catch(() => ({}));
      if (!tokenRes.ok || !tokenData.access_token) {
        return {
          token: null,
          error: tokenData.error_description || tokenData.error || `OAuth HTTP ${tokenRes.status}`,
        };
      }
      return { token: tokenData.access_token, error: null };
    }

    function encodeBase64Url(str) {
      const bytes = new TextEncoder().encode(str);
      let binary = '';
      for (const b of bytes) binary += String.fromCharCode(b);
      return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }

    try {
      // ------------------------------------------------------------------
      // DIAGNOSTICS
      // ------------------------------------------------------------------
      if (normalizedPath === '/api/kv-keys' && request.method === 'GET') {
        if (!kv) return jsonResponse({ kvBound: false, keys: [] }, 500);
        const listed = await kv.list({ limit: 100 });
        return jsonResponse({
          kvBound: true,
          bindingName: env.JARVIS_MEMORY ? 'JARVIS_MEMORY' : 'JARVIS_KV',
          aiBound: Boolean(env.AI),
          keys: (listed.keys || []).map((k) => k.name),
        });
      }

      if (normalizedPath === '/api/google-test' && request.method === 'GET') {
        const report = [];
        for (const acc of [1, 2]) {
          const { token, error } = await getGoogleAccessToken(acc);
          if (!token) {
            report.push({ account: acc, authOk: false, error });
            continue;
          }
          const profRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
            headers: { Authorization: `Bearer ${token}` },
          });
          const calRes = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=1', {
            headers: { Authorization: `Bearer ${token}` },
          });
          report.push({
            account: acc,
            authOk: true,
            gmailProfileStatus: profRes.status,
            calendarStatus: calRes.status,
          });
        }
        return jsonResponse({ accounts: report });
      }

      // ------------------------------------------------------------------
      // 0. CLOUDFLARE WORKERS AI IMAGE GENERATION (Flux-1-Schnell)
      // ------------------------------------------------------------------
      if (normalizedPath === '/api/image' && request.method === 'POST') {
        const lockErr = await requireStrictVoiceToken();
        if (lockErr) return lockErr;

        if (!env.AI) {
          return jsonResponse({
            error: 'Workers AI binding "AI" is missing. Add it in Cloudflare Worker Settings -> Bindings -> Workers AI (Variable name: AI).',
          }, 500);
        }

        const body = await request.json().catch(() => ({}));
        const prompt = String(body.prompt || '').trim();
        if (!prompt) {
          return jsonResponse({ error: 'Image prompt is required.' }, 400);
        }

        const num_steps = Math.min(8, Math.max(1, Number(body.steps) || 4));
        const aiResult = await env.AI.run('@cf/black-forest-labs/flux-1-schnell', {
          prompt,
          num_steps,
        });

        let dataUrl = '';
        if (aiResult && typeof aiResult.image === 'string') {
          dataUrl = aiResult.image.startsWith('data:')
            ? aiResult.image
            : `data:image/jpeg;base64,${aiResult.image}`;
        } else if (aiResult instanceof ReadableStream || aiResult instanceof Uint8Array || aiResult instanceof ArrayBuffer) {
          const buf = aiResult instanceof ReadableStream
            ? await new Response(aiResult).arrayBuffer()
            : (aiResult instanceof Uint8Array ? aiResult.buffer : aiResult);
          const bytes = new Uint8Array(buf);
          let binary = '';
          const chunkSize = 0x8000;
          for (let i = 0; i < bytes.length; i += chunkSize) {
            binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
          }
          dataUrl = `data:image/png;base64,${btoa(binary)}`;
        } else {
          return jsonResponse({ error: 'Unexpected response format from Workers AI.' }, 502);
        }

        return jsonResponse({
          image: dataUrl,
          prompt,
          model: '@cf/black-forest-labs/flux-1-schnell',
        });
      }

      // ------------------------------------------------------------------
      // 1. GROQ CHAT COMPLETIONS
      // ------------------------------------------------------------------
      if (normalizedPath === '/api/groq' && request.method === 'POST') {
        const lockErr = await requireStrictVoiceToken();
        if (lockErr) return lockErr;

        if (!env.GROQ_API_KEY) {
          return jsonResponse({ error: 'GROQ_API_KEY secret is not configured.' }, 500);
        }

        const body = await request.json();
        let groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.GROQ_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        });

        let data = await groqRes.json().catch(() => ({}));

        const errMessage = String(data?.error?.message || '');
        if (!groqRes.ok && (errMessage.includes('Tool choice is none') || data?.error?.code === 'tool_use_failed')) {
          const retryBody = {
            ...body,
            model: body.model || 'openai/gpt-oss-20b',
            tool_choice: 'none',
          };
          groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${env.GROQ_API_KEY}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(retryBody),
          });
          data = await groqRes.json().catch(() => ({}));
        }

        return jsonResponse(data, groqRes.status);
      }

      // ------------------------------------------------------------------
      // 2. FISH AUDIO TEXT-TO-SPEECH
      // ------------------------------------------------------------------
      if (normalizedPath === '/api/tts' && request.method === 'POST') {
        const apiKey = env.FISH_API_KEY || env.FISH_AUDIO_API_KEY;
        const voiceId = env.FISH_MODEL_ID || env.FISH_AUDIO_VOICE_ID || env.FISH_VOICE_ID || env.FISH_REFERENCE_ID;
        if (!apiKey) {
          return jsonResponse({ error: 'FISH_API_KEY secret is not configured.' }, 500);
        }

        const { text } = await request.json().catch(() => ({}));
        if (!text) return jsonResponse({ error: 'Text is required.' }, 400);

        const ttsPayload = {
          text: String(text),
          format: 'mp3',
          latency: 'balanced',
        };
        if (voiceId) ttsPayload.reference_id = voiceId;

        const ttsRes = await fetch('https://api.fish.audio/v1/tts', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            model: 's1',
          },
          body: JSON.stringify(ttsPayload),
        });

        if (!ttsRes.ok) {
          const errText = await ttsRes.text().catch(() => '');
          return jsonResponse({ error: `Fish Audio HTTP ${ttsRes.status}: ${errText.slice(0, 200)}` }, ttsRes.status);
        }

        return new Response(ttsRes.body, {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'audio/mpeg' },
        });
      }

      // ------------------------------------------------------------------
      // 3. BIOMETRIC VOICE ID
      // ------------------------------------------------------------------
      if (normalizedPath === '/api/voice-id/status' && request.method === 'GET') {
        const saved = await getSavedVoiceEmbedding();
        return jsonResponse({
          configured: Boolean(saved),
          kvBound: Boolean(kv),
          key: saved ? saved.key : null,
        });
      }

      if (normalizedPath === '/api/voice-id/enroll' && request.method === 'POST') {
        if (!kv) return jsonResponse({ error: 'KV binding JARVIS_MEMORY missing.' }, 500);

        const incomingForm = await request.formData();
        const file = incomingForm.get('file') || incomingForm.get('audio');
        if (!file) return jsonResponse({ error: 'Audio file is required.' }, 400);

        const outForm = new FormData();
        outForm.append('file', file, file.name || 'enroll.webm');

        const renderRes = await fetch(`${VOICE_SERVICE_URL}/enroll`, {
          method: 'POST',
          headers: getVoiceServiceHeaders(),
          body: outForm,
        });

        const data = await renderRes.json().catch(() => ({}));
        if (!renderRes.ok) {
          return jsonResponse({ error: data.detail || data.error || `Enrollment failed (HTTP ${renderRes.status})` }, renderRes.status);
        }

        const embedding = data.embedding || data.voiceprint || data;
        await kv.put('voice_embedding', JSON.stringify(embedding));

        return jsonResponse({ ok: true, configured: true });
      }

      if (normalizedPath === '/api/voice-id/verify' && request.method === 'POST') {
        const saved = await getSavedVoiceEmbedding();
        if (!saved) {
          return jsonResponse({ configured: false, verified: false, confidence: 0 });
        }

        const incomingForm = await request.formData();
        const file = incomingForm.get('file') || incomingForm.get('audio');
        if (!file) return jsonResponse({ error: 'Audio file is required.' }, 400);

        const outForm = new FormData();
        outForm.append('file', file, file.name || 'verify.webm');
        outForm.append('embedding', saved.value);

        const renderRes = await fetch(`${VOICE_SERVICE_URL}/verify`, {
          method: 'POST',
          headers: getVoiceServiceHeaders(),
          body: outForm,
        });

        const data = await renderRes.json().catch(() => ({}));
        if (!renderRes.ok) {
          return jsonResponse({ error: data.detail || data.error || `Verification failed (HTTP ${renderRes.status})` }, renderRes.status);
        }

        const STRICT_THRESHOLD = 0.75;
        const rawScore = data.confidence ?? data.score ?? data.similarity ?? 0;
        const confidence = Number(rawScore) > 1 ? Number(rawScore) / 100 : Number(rawScore);
        const verified = Boolean(data.verified ?? true) && confidence >= STRICT_THRESHOLD;

        let voiceToken = null;
        if (verified && kv) {
          voiceToken = crypto.randomUUID();
          await kv.put(`voice_token_${voiceToken}`, '1', { expirationTtl: 120 });
        }

        return jsonResponse({
          configured: true,
          ...data,
          confidence,
          verified,
          threshold: STRICT_THRESHOLD,
          voiceToken,
        });
      }

      // ------------------------------------------------------------------
      // 4. PERSISTENT LONG-TERM MEMORY (JARVIS_MEMORY KV)
      // ------------------------------------------------------------------
      if (normalizedPath === '/api/memory' && request.method === 'GET') {
        const memories = await loadAllMemories();
        return jsonResponse({ memories });
      }

      if (normalizedPath === '/api/memory' && request.method === 'POST') {
        const lockErr = await requireStrictVoiceToken();
        if (lockErr) return lockErr;

        if (!kv) return jsonResponse({ error: 'KV binding JARVIS_MEMORY missing.' }, 500);
        const body = await request.json().catch(() => ({}));
        let memories = await loadAllMemories();

        if (body.action === 'forget' && body.query) {
          const q = String(body.query).toLowerCase().trim();
          memories = memories.filter((m) => !m.toLowerCase().includes(q));
          await kv.put('memories', JSON.stringify(memories));
          return jsonResponse({ ok: true, memories });
        }

        const fact = String(body.fact || '').trim();
        if (!fact) return jsonResponse({ error: 'Fact is required.' }, 400);

        if (!memories.some((m) => m.toLowerCase() === fact.toLowerCase())) {
          memories.push(fact);
        }
        await kv.put('memories', JSON.stringify(memories));
        return jsonResponse({ ok: true, memories });
      }

      // ------------------------------------------------------------------
      // 5. GOOGLE WORKSPACE (Gmail & Calendar — Account 1 & Account 2)
      // ------------------------------------------------------------------
      if (normalizedPath === '/api/google' && request.method === 'POST') {
        const lockErr = await requireStrictVoiceToken();
        if (lockErr) return lockErr;

        const accounts = [];
        const timeMin = new Date().toISOString();

        for (const acc of [1, 2]) {
          const entry = { account: acc, emailAddress: null, emails: [], events: [] };
          const { token, error } = await getGoogleAccessToken(acc);
          if (!token) {
            entry.authError = error;
            accounts.push(entry);
            continue;
          }

          try {
            const profRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
              headers: { Authorization: `Bearer ${token}` },
            });
            if (profRes.ok) {
              const prof = await profRes.json();
              entry.emailAddress = prof.emailAddress || null;
            } else {
              entry.profileError = `Profile HTTP ${profRes.status}`;
            }
          } catch (e) {
            entry.profileError = e.message;
          }

          try {
            let listRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=5&labelIds=INBOX', {
              headers: { Authorization: `Bearer ${token}` },
            });
            if (!listRes.ok) {
              listRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=5', {
                headers: { Authorization: `Bearer ${token}` },
              });
            }
            if (listRes.ok) {
              const listData = await listRes.json();
              const ids = (listData.messages || []).slice(0, 5);
              for (const m of ids) {
                const msgRes = await fetch(
                  `https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
                  { headers: { Authorization: `Bearer ${token}` } }
                );
                if (msgRes.ok) {
                  const msgData = await msgRes.json();
                  const headers = msgData.payload?.headers || [];
                  const getH = (name) => headers.find((h) => h.name.toLowerCase() === name)?.value || '';
                  entry.emails.push({
                    from: getH('from'),
                    subject: getH('subject'),
                    date: getH('date'),
                    snippet: msgData.snippet || '',
                  });
                }
              }
            } else {
              entry.gmailError = `Gmail HTTP ${listRes.status}`;
            }
          } catch (e) {
            entry.gmailError = e.message;
          }

          try {
            const calRes = await fetch(
              `https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=10&singleEvents=true&orderBy=startTime&timeMin=${encodeURIComponent(timeMin)}`,
              { headers: { Authorization: `Bearer ${token}` } }
            );
            if (calRes.ok) {
              const calData = await calRes.json();
              entry.events = (calData.items || []).map((ev) => ({
                summary: ev.summary || '(No title)',
                start: ev.start?.dateTime || ev.start?.date || '',
                end: ev.end?.dateTime || ev.end?.date || '',
                location: ev.location || '',
              }));
            } else {
              entry.calendarError = `Calendar HTTP ${calRes.status}`;
            }
          } catch (e) {
            entry.calendarError = e.message;
          }

          accounts.push(entry);
        }

        return jsonResponse({ accounts });
      }

      if (normalizedPath === '/api/calendar/create' && request.method === 'POST') {
        const lockErr = await requireStrictVoiceToken();
        if (lockErr) return lockErr;

        const body = await request.json().catch(() => ({}));
        const { token, error } = await getGoogleAccessToken(body.account || 1);
        if (!token) return jsonResponse({ error }, 401);

        const calRes = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            summary: body.summary || 'J.A.R.V.I.S. Event',
            description: body.description || '',
            start: { dateTime: body.start, timeZone: 'Europe/London' },
            end: { dateTime: body.end, timeZone: 'Europe/London' },
          }),
        });
        const calData = await calRes.json().catch(() => ({}));
        return jsonResponse(calData, calRes.status);
      }

      if (normalizedPath === '/api/gmail/send' && request.method === 'POST') {
        const lockErr = await requireStrictVoiceToken();
        if (lockErr) return lockErr;

        const body = await request.json().catch(() => ({}));
        const { token, error } = await getGoogleAccessToken(body.account || 1);
        if (!token) return jsonResponse({ error }, 401);

        const rawEmail = [
          `To: ${body.to}`,
          `Subject: ${body.subject || '(No subject)'}`,
          'Content-Type: text/plain; charset="UTF-8"',
          '',
          body.body || '',
        ].join('\r\n');

        const sendRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ raw: encodeBase64Url(rawEmail) }),
        });
        const sendData = await sendRes.json().catch(() => ({}));
        return jsonResponse(sendData, sendRes.status);
      }

      // ------------------------------------------------------------------
      // 6. LOCAL WEATHER (Open-Meteo) & VIRUSTOTAL SCANNER
      // ------------------------------------------------------------------
      if (normalizedPath === '/api/weather' && request.method === 'POST') {
        const lat = 57.609;
        const lon = -3.613;
        const wRes = await fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,precipitation,wind_speed_10m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Europe%2FLondon&forecast_days=3`
        );
        const wData = await wRes.json().catch(() => ({}));
        return jsonResponse(wData, wRes.status);
      }

      if (normalizedPath === '/api/virustotal' && request.method === 'POST') {
        if (!env.VIRUSTOTAL_API_KEY) {
          return jsonResponse({ error: 'VIRUSTOTAL_API_KEY secret is not configured.' }, 500);
        }
        const body = await request.json().catch(() => ({}));
        const target = String(body.target || '').trim();
        if (!target) return jsonResponse({ error: 'Target is required.' }, 400);

        let endpoint = '';
        if (/^https?:\/\//i.test(target)) {
          const urlId = encodeBase64Url(target);
          endpoint = `https://www.virustotal.com/api/v3/urls/${urlId}`;
        } else if (/^[a-f0-9]{32}$|^[a-f0-9]{40}$|^[a-f0-9]{64}$/i.test(target)) {
          endpoint = `https://www.virustotal.com/api/v3/files/${target}`;
        } else if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(target)) {
          endpoint = `https://www.virustotal.com/api/v3/ip_addresses/${target}`;
        } else {
          endpoint = `https://www.virustotal.com/api/v3/domains/${encodeURIComponent(target)}`;
        }

        const vtRes = await fetch(endpoint, {
          headers: { 'x-apikey': env.VIRUSTOTAL_API_KEY },
        });
        const vtData = await vtRes.json().catch(() => ({}));
        if (!vtRes.ok) {
          return jsonResponse({ error: vtData?.error?.message || `VirusTotal HTTP ${vtRes.status}` }, vtRes.status);
        }

        const stats = vtData?.data?.attributes?.last_analysis_stats || {};
        return jsonResponse({
          target,
          stats,
          reputation: vtData?.data?.attributes?.reputation ?? null,
        });
      }

      // ------------------------------------------------------------------
      // 7. TWILIO PHONE LINE WEBHOOKS & OUTBOUND CALL (Fish Audio Voice)
      // ------------------------------------------------------------------
      if (normalizedPath === '/api/call' && request.method === 'POST') {
        const lockErr = await requireStrictVoiceToken();
        if (lockErr) return lockErr;

        if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN || !env.TWILIO_FROM_NUMBER || !env.TWILIO_TO_NUMBER) {
          return jsonResponse({ error: 'Twilio secrets are not fully configured.' }, 500);
        }

        const authHeader = 'Basic ' + btoa(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`);
        const callRes = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Calls.json`,
          {
            method: 'POST',
            headers: {
              Authorization: authHeader,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: new URLSearchParams({
              To: env.TWILIO_TO_NUMBER,
              From: env.TWILIO_FROM_NUMBER,
              Url: `${url.origin}/api/twilio/voice`,
            }),
          }
        );

        const callData = await callRes.json().catch(() => ({}));
        return jsonResponse(callData, callRes.status);
      }

      if ((normalizedPath === '/twilio/tts' || normalizedPath === '/api/twilio/tts') && request.method === 'GET') {
        const apiKey = env.FISH_API_KEY || env.FISH_AUDIO_API_KEY;
        const voiceId = env.FISH_MODEL_ID || env.FISH_AUDIO_VOICE_ID || env.FISH_VOICE_ID || env.FISH_REFERENCE_ID;
        const text = String(url.searchParams.get('text') || 'Good day, sir.').trim();
        if (!apiKey) {
          return new Response('FISH_API_KEY not configured', { status: 500 });
        }

        const ttsPayload = {
          text: text,
          format: 'mp3',
          latency: 'balanced',
        };
        if (voiceId) ttsPayload.reference_id = voiceId;

        const ttsRes = await fetch('https://api.fish.audio/v1/tts', {
          method: 'POST',
          headers: {
            'Authorization': 'Bearer ' + apiKey,
            'Content-Type': 'application/json',
            'model': 's1',
          },
          body: JSON.stringify(ttsPayload),
        });

        if (!ttsRes.ok) {
          return new Response('Fish Audio HTTP ' + ttsRes.status, { status: ttsRes.status });
        }

        return new Response(ttsRes.body, {
          status: 200,
          headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' },
        });
      }

      if ((normalizedPath === '/twilio/voice' || normalizedPath === '/api/twilio/voice') && (request.method === 'POST' || request.method === 'GET')) {
        const greeting = 'Good day, sir. J.A.R.V.I.S. online. How may I assist you?';
        const goodbye = 'Standing by, sir. Goodbye.';
        const greetingUrl = (url.origin + '/api/twilio/tts?text=' + encodeURIComponent(greeting)).replace(/&/g, '&amp;');
        const goodbyeUrl = (url.origin + '/api/twilio/tts?text=' + encodeURIComponent(goodbye)).replace(/&/g, '&amp;');
        const twiml = [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<Response>',
          '  <Gather input="speech" action="' + url.origin + '/api/twilio/respond" method="POST" speechTimeout="auto" language="en-GB">',
          '    <Play>' + greetingUrl + '</Play>',
          '  </Gather>',
          '  <Play>' + goodbyeUrl + '</Play>',
          '</Response>',
        ].join('\n');
        return new Response(twiml, { status: 200, headers: { 'Content-Type': 'text/xml; charset=utf-8' } });
      }

      if ((normalizedPath === '/twilio/respond' || normalizedPath === '/api/twilio/respond') && (request.method === 'POST' || request.method === 'GET')) {
        let speech = '';
        if (request.method === 'POST') {
          const form = await request.formData().catch(() => null);
          speech = String((form && form.get('SpeechResult')) || '').trim();
        }
        let replyText = 'I did not catch that, sir. Could you repeat?';

        if (speech && env.GROQ_API_KEY) {
          const gRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Authorization': 'Bearer ' + env.GROQ_API_KEY,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              model: 'openai/gpt-oss-20b',
              messages: [
                {
                  role: 'system',
                  content: 'You are J.A.R.V.I.S., a concise British AI assistant answering a phone call from sir. Keep replies to 1-2 short sentences.',
                },
                { role: 'user', content: speech },
              ],
              max_tokens: 160,
            }),
          });
          if (gRes.ok) {
            const gData = await gRes.json();
            replyText = (gData && gData.choices && gData.choices[0] && gData.choices[0].message && gData.choices[0].message.content || '').trim() || replyText;
          }
        }

        const goodbye = 'Very well, sir. Goodbye.';
        const replyUrl = (url.origin + '/api/twilio/tts?text=' + encodeURIComponent(replyText)).replace(/&/g, '&amp;');
        const goodbyeUrl = (url.origin + '/api/twilio/tts?text=' + encodeURIComponent(goodbye)).replace(/&/g, '&amp;');
        const twiml = [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<Response>',
          '  <Gather input="speech" action="' + url.origin + '/api/twilio/respond" method="POST" speechTimeout="auto" language="en-GB">',
          '    <Play>' + replyUrl + '</Play>',
          '  </Gather>',
          '  <Play>' + goodbyeUrl + '</Play>',
          '</Response>',
        ].join('\n');
        return new Response(twiml, { status: 200, headers: { 'Content-Type': 'text/xml; charset=utf-8' } });
      }

      return jsonResponse({ error: 'Not Found', path }, 404);
    } catch (err) {
      return jsonResponse({ error: err.message || 'Internal Worker Error' }, 500);
    }
  },
};
