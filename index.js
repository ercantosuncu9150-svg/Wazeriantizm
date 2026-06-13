const express = require('express');
const fetch = require('node-fetch');
const app = express();
app.use(express.json());

const state = {
  tokens: [],
  messages: [],
  chatId: '',
  running: false,
  logs: [],
  delay: 1000,
  typingDelay: 2000,
  stats: { sent: 0, errors: 0, loops: 0 }
};

let spamLoop = null;

function addLog(msg, type = 'info') {
  const entry = { msg, type, time: new Date().toLocaleTimeString('tr-TR') };
  state.logs.unshift(entry);
  if (state.logs.length > 300) state.logs.pop();
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function sendTyping(token, chatId) {
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendChatAction`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, action: 'typing' })
    });
  } catch (_) {}
}

async function sendMessage(token, chatId, text) {
  try {
    const url = `https://api.telegram.org/bot${token}/sendMessage`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text })
    });
    const json = await res.json();
    return { ok: res.ok, json };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

async function runSpam() {
  while (state.running) {
    if (state.tokens.length === 0 || state.messages.length === 0 || !state.chatId) {
      addLog('Token, mesaj veya Chat ID eksik — 3sn bekleyip tekrar deneniyor...', 'warn');
      await sleep(3000);
      continue;
    }

    state.stats.loops++;

    for (let i = 0; i < state.messages.length; i++) {
      if (!state.running) return;

      const msg = state.messages[i];

      for (let t = 0; t < state.tokens.length; t++) {
        if (!state.running) return;

        const token = state.tokens[t];

        try {
          // Typing göster
          await sendTyping(token, state.chatId);
          addLog(`⌨️ Bot ${t + 1} yazıyor...`, 'info');

          // Typing süresi bekle
          if (state.typingDelay > 0) await sleep(state.typingDelay);
          if (!state.running) return;

          // Mesaj gönder
          const result = await sendMessage(token, state.chatId, msg);

          if (result.ok) {
            state.stats.sent++;
            addLog(`✓ Bot ${t + 1} → "${msg.substring(0, 35)}${msg.length > 35 ? '...' : ''}"`, 'success');
          } else {
            state.stats.errors++;
            const errMsg = result.json?.description || result.error || 'Bilinmeyen hata';
            addLog(`✗ Bot ${t + 1} → ${errMsg}`, 'error');
            // Hata olsa bile devam et — hiç durma
          }
        } catch (e) {
          state.stats.errors++;
          addLog(`✗ Bot ${t + 1} → Ağ hatası: ${e.message}`, 'error');
          // Ağ hatası olsa bile devam et
        }

        if (state.delay > 0 && state.running) await sleep(state.delay);
      }
    }

    addLog(`🔄 Döngü ${state.stats.loops} tamamlandı — yeniden başlıyor...`, 'info');
  }
}

app.get('/api/state', (req, res) => {
  res.json({
    tokens: state.tokens.map((t, i) => ({ id: i, preview: t.substring(0, 10) + '...' + t.slice(-5) })),
    messages: state.messages,
    chatId: state.chatId,
    running: state.running,
    logs: state.logs.slice(0, 60),
    delay: state.delay,
    typingDelay: state.typingDelay,
    stats: state.stats
  });
});

app.post('/api/tokens/add', (req, res) => {
  const { token } = req.body;
  if (!token || !token.includes(':')) return res.json({ ok: false, error: 'Geçersiz token formatı' });
  if (state.tokens.includes(token)) return res.json({ ok: false, error: 'Token zaten ekli' });
  state.tokens.push(token.trim());
  addLog(`Token eklendi: ...${token.slice(-8)}`, 'info');
  res.json({ ok: true });
});

app.post('/api/tokens/remove', (req, res) => {
  const { index } = req.body;
  state.tokens.splice(index, 1);
  addLog('Token silindi', 'info');
  res.json({ ok: true });
});

app.post('/api/messages/set', (req, res) => {
  const { messages } = req.body;
  state.messages = messages.filter(m => m.trim() !== '');
  addLog(`${state.messages.length} mesaj güncellendi`, 'info');
  res.json({ ok: true });
});

app.post('/api/chatid/set', (req, res) => {
  const { chatId } = req.body;
  state.chatId = chatId.trim();
  addLog(`Chat ID: ${state.chatId}`, 'info');
  res.json({ ok: true });
});

app.post('/api/delay/set', (req, res) => {
  const { delay, typingDelay } = req.body;
  state.delay = Math.max(0, parseInt(delay) || 0);
  state.typingDelay = Math.max(0, parseInt(typingDelay) || 0);
  addLog(`Gecikme: ${state.delay}ms | Typing süresi: ${state.typingDelay}ms`, 'info');
  res.json({ ok: true });
});

app.post('/api/start', (req, res) => {
  if (state.running) return res.json({ ok: false, error: 'Zaten çalışıyor' });
  if (state.tokens.length === 0) return res.json({ ok: false, error: 'En az 1 token ekleyin' });
  if (state.messages.length === 0) return res.json({ ok: false, error: 'En az 1 mesaj girin' });
  if (!state.chatId) return res.json({ ok: false, error: 'Chat ID girin' });
  state.running = true;
  state.stats = { sent: 0, errors: 0, loops: 0 };
  addLog('🚀 Spam başlatıldı! Hiç durmayacak.', 'success');
  runSpam();
  res.json({ ok: true });
});

app.post('/api/stop', (req, res) => {
  state.running = false;
  addLog('⛔ Spam durduruldu', 'warn');
  res.json({ ok: true });
});

app.get('/', (req, res) => {
  res.send(`<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Wazer Spammer Lux</title>
<style>
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800;900&display=swap');
  :root {
    --bg:#050508;--surface:#0d0d14;--surface2:#12121e;--border:#1e1e30;
    --accent:#7c3aed;--accent2:#a855f7;--gold:#f59e0b;--gold2:#fbbf24;
    --success:#10b981;--error:#ef4444;--warn:#f59e0b;
    --text:#e2e8f0;--text2:#94a3b8;--text3:#64748b;
  }
  *{margin:0;padding:0;box-sizing:border-box;}
  body{
    font-family:'Inter',sans-serif;background:var(--bg);color:var(--text);min-height:100vh;
    background-image:radial-gradient(ellipse 80% 50% at 50% -20%,rgba(124,58,237,.12) 0%,transparent 70%),
      radial-gradient(ellipse 40% 30% at 80% 80%,rgba(168,85,247,.05) 0%,transparent 60%);
  }
  .header{text-align:center;padding:48px 20px 32px;}
  .logo-badge{
    display:inline-flex;align-items:center;gap:6px;
    background:linear-gradient(135deg,rgba(124,58,237,.2),rgba(168,85,247,.1));
    border:1px solid rgba(124,58,237,.3);border-radius:100px;
    padding:6px 16px;font-size:11px;font-weight:600;letter-spacing:2px;
    text-transform:uppercase;color:var(--accent2);margin-bottom:20px;
  }
  .logo-badge::before{content:"⬡";}
  h1{
    font-size:clamp(36px,6vw,72px);font-weight:900;letter-spacing:-2px;line-height:1;
    background:linear-gradient(135deg,#fff 0%,var(--accent2) 40%,var(--gold2) 100%);
    -webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;margin-bottom:12px;
  }
  .subtitle{color:var(--text3);font-size:14px;}
  .stats-bar{display:flex;justify-content:center;gap:24px;margin-top:24px;padding:16px;flex-wrap:wrap;}
  .stat{text-align:center;min-width:70px;}
  .stat-value{
    font-size:26px;font-weight:800;
    background:linear-gradient(135deg,var(--accent2),var(--gold2));
    -webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;
  }
  .stat-label{font-size:10px;color:var(--text3);text-transform:uppercase;letter-spacing:1px;margin-top:2px;}
  .container{max-width:1200px;margin:0 auto;padding:0 20px 60px;display:grid;grid-template-columns:1fr 1fr;gap:20px;}
  @media(max-width:768px){.container{grid-template-columns:1fr;}}
  .card{background:var(--surface);border:1px solid var(--border);border-radius:20px;padding:24px;position:relative;overflow:hidden;}
  .card::before{content:'';position:absolute;top:0;left:0;right:0;height:1px;background:linear-gradient(90deg,transparent,rgba(124,58,237,.4),transparent);}
  .card-full{grid-column:1/-1;}
  .card-title{font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:2px;color:var(--text3);margin-bottom:20px;display:flex;align-items:center;gap:8px;}
  .card-title .icon{width:28px;height:28px;border-radius:8px;background:linear-gradient(135deg,rgba(124,58,237,.3),rgba(168,85,247,.2));display:flex;align-items:center;justify-content:center;font-size:14px;}
  input,textarea{width:100%;background:var(--surface2);border:1px solid var(--border);border-radius:12px;padding:12px 16px;color:var(--text);font-size:14px;font-family:'Inter',sans-serif;outline:none;transition:border-color .2s,box-shadow .2s;}
  input:focus,textarea:focus{border-color:var(--accent);box-shadow:0 0 0 3px rgba(124,58,237,.15);}
  input::placeholder,textarea::placeholder{color:var(--text3);}
  textarea{resize:vertical;min-height:180px;line-height:1.8;font-size:13px;}
  .input-row{display:flex;gap:8px;margin-bottom:12px;}
  .input-row input{flex:1;}
  .row2{display:grid;grid-template-columns:1fr 1fr;gap:8px;}
  button{border:none;border-radius:12px;padding:12px 20px;font-size:13px;font-weight:600;cursor:pointer;transition:all .2s;font-family:'Inter',sans-serif;}
  .btn-primary{background:linear-gradient(135deg,var(--accent),var(--accent2));color:#fff;box-shadow:0 4px 20px rgba(124,58,237,.3);}
  .btn-primary:hover{transform:translateY(-1px);box-shadow:0 6px 30px rgba(124,58,237,.4);}
  .btn-danger{background:rgba(239,68,68,.15);color:var(--error);border:1px solid rgba(239,68,68,.2);padding:6px 12px;font-size:12px;border-radius:8px;}
  .btn-danger:hover{background:rgba(239,68,68,.25);}
  .btn-start{width:100%;padding:18px;font-size:16px;font-weight:800;letter-spacing:1px;text-transform:uppercase;border-radius:16px;background:linear-gradient(135deg,var(--success),#059669);color:#fff;box-shadow:0 4px 30px rgba(16,185,129,.3);}
  .btn-start:hover{transform:translateY(-2px);box-shadow:0 8px 40px rgba(16,185,129,.4);}
  .btn-stop{width:100%;padding:18px;font-size:16px;font-weight:800;letter-spacing:1px;text-transform:uppercase;border-radius:16px;background:linear-gradient(135deg,var(--error),#dc2626);color:#fff;box-shadow:0 4px 30px rgba(239,68,68,.3);}
  .btn-stop:hover{transform:translateY(-2px);box-shadow:0 8px 40px rgba(239,68,68,.4);}
  .token-list{margin-top:12px;display:flex;flex-direction:column;gap:8px;}
  .token-item{display:flex;align-items:center;justify-content:space-between;background:var(--surface2);border:1px solid var(--border);border-radius:10px;padding:10px 14px;font-size:13px;font-family:monospace;color:var(--text2);}
  .token-num{font-size:10px;font-weight:700;background:linear-gradient(135deg,var(--accent),var(--accent2));-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;margin-right:8px;}
  .status-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:8px;animation:pulse 2s infinite;}
  .status-running{background:var(--success);box-shadow:0 0 10px var(--success);}
  .status-stopped{background:var(--text3);animation:none;}
  @keyframes pulse{0%,100%{opacity:1;transform:scale(1);}50%{opacity:.6;transform:scale(.9);}}
  .status-bar{display:flex;align-items:center;gap:12px;padding:16px 20px;border-radius:14px;margin-bottom:16px;border:1px solid var(--border);}
  .status-running-bar{background:linear-gradient(135deg,rgba(16,185,129,.1),rgba(5,150,105,.05));border-color:rgba(16,185,129,.2);}
  .status-stopped-bar{background:var(--surface2);}
  .status-text{font-size:13px;font-weight:600;}
  .log-container{background:var(--surface2);border:1px solid var(--border);border-radius:14px;height:300px;overflow-y:auto;padding:12px;font-family:'Courier New',monospace;font-size:12px;display:flex;flex-direction:column;gap:4px;}
  .log-container::-webkit-scrollbar{width:4px;}
  .log-container::-webkit-scrollbar-thumb{background:var(--border);border-radius:2px;}
  .log-entry{display:flex;gap:8px;padding:4px 8px;border-radius:6px;align-items:flex-start;line-height:1.4;}
  .log-time{color:var(--text3);font-size:10px;white-space:nowrap;padding-top:1px;}
  .log-success{color:var(--success);background:rgba(16,185,129,.05);}
  .log-error{color:var(--error);background:rgba(239,68,68,.05);}
  .log-warn{color:var(--warn);background:rgba(245,158,11,.05);}
  .log-info{color:var(--text2);}
  .divider{height:1px;background:var(--border);margin:16px 0;}
  .label{font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:1.5px;color:var(--text3);margin-bottom:8px;display:block;}
  .hint{font-size:11px;color:var(--text3);margin-top:6px;}
  .msg-count{display:inline-flex;align-items:center;gap:4px;background:rgba(124,58,237,.15);border:1px solid rgba(124,58,237,.2);border-radius:100px;padding:2px 10px;font-size:11px;color:var(--accent2);margin-left:auto;}
  .typing-badge{display:inline-flex;align-items:center;gap:4px;background:rgba(16,185,129,.1);border:1px solid rgba(16,185,129,.2);border-radius:6px;padding:3px 8px;font-size:11px;color:var(--success);margin-top:8px;}
</style>
</head>
<body>
<div class="header">
  <div class="logo-badge">Lux Edition v3.0</div>
  <h1>Wazer Spammer</h1>
  <p class="subtitle">Telegram Çoklu Bot Spam Paneli · Typing + Sonsuz Döngü</p>
  <div class="stats-bar">
    <div class="stat"><div class="stat-value" id="statSent">0</div><div class="stat-label">Gönderildi</div></div>
    <div class="stat"><div class="stat-value" id="statErr">0</div><div class="stat-label">Hata</div></div>
    <div class="stat"><div class="stat-value" id="statLoops">0</div><div class="stat-label">Döngü</div></div>
    <div class="stat"><div class="stat-value" id="statTokens">0</div><div class="stat-label">Bot</div></div>
    <div class="stat"><div class="stat-value" id="statMsgs">0</div><div class="stat-label">Mesaj</div></div>
  </div>
</div>
<div class="container">
  <div class="card">
    <div class="card-title"><div class="icon">🤖</div>Bot Tokenları</div>
    <div class="input-row">
      <input type="password" id="tokenInput" placeholder="Bot token girin (123456:ABC...)" />
      <button class="btn-primary" onclick="addToken()">Ekle</button>
    </div>
    <div class="token-list" id="tokenList">
      <div style="color:var(--text3);font-size:12px;text-align:center;padding:20px 0;">Henüz token eklenmedi</div>
    </div>
  </div>
  <div class="card">
    <div class="card-title"><div class="icon">⚙️</div>Ayarlar</div>
    <label class="label">Chat ID / Grup ID</label>
    <input type="text" id="chatId" placeholder="-100xxxxxxxxxx veya @kullaniciadi" />
    <div class="hint">Sayısal ID veya @username</div>
    <div class="divider"></div>
    <div class="row2">
      <div>
        <label class="label">Mesaj Arası Gecikme (ms)</label>
        <input type="number" id="delay" value="1000" min="0" max="60000" />
        <div class="hint">0 = Max hız</div>
      </div>
      <div>
        <label class="label">Typing Süresi (ms)</label>
        <input type="number" id="typingDelay" value="2000" min="0" max="10000" />
        <div class="hint">Kaç ms "yazıyor" göstersin</div>
      </div>
    </div>
    <div class="typing-badge">⌨️ Typing efekti aktif — gerçekçi görünüm</div>
    <div class="divider"></div>
    <button class="btn-primary" style="width:100%" onclick="saveSettings()">Ayarları Kaydet</button>
  </div>
  <div class="card card-full">
    <div class="card-title">
      <div class="icon">💬</div>Mesaj Listesi
      <div class="msg-count" id="msgCount">0 mesaj</div>
    </div>
    <label class="label">Her satır bir mesaj · Sonsuz döngüde yukarıdan aşağıya · Hata olsa bile devam eder</label>
    <textarea id="messages" placeholder="Buraya mesajlarınızı yazın
Her satır ayrı bir mesaj olarak gönderilir
Örnek mesaj 1
Örnek mesaj 2
Örnek mesaj 3"></textarea>
    <div style="margin-top:8px;display:flex;gap:8px;">
      <button class="btn-primary" onclick="saveMessages()">Mesajları Kaydet</button>
      <div class="hint" style="display:flex;align-items:center;">↑ Başlatmadan önce kaydedin</div>
    </div>
  </div>
  <div class="card">
    <div class="card-title"><div class="icon">🚀</div>Kontrol Paneli</div>
    <div class="status-bar status-stopped-bar" id="statusBar">
      <div class="status-dot status-stopped" id="statusDot"></div>
      <span class="status-text" id="statusText">Durdu</span>
    </div>
    <div style="display:flex;flex-direction:column;gap:10px;">
      <button class="btn-start" id="btnStart" onclick="startSpam()">▶ BAŞLAT</button>
      <button class="btn-stop" id="btnStop" onclick="stopSpam()" style="display:none">⬛ DURDUR</button>
    </div>
  </div>
  <div class="card">
    <div class="card-title"><div class="icon">📋</div>Canlı Loglar</div>
    <div class="log-container" id="logs">
      <div class="log-entry log-info"><span class="log-time">--:--:--</span><span>Panel hazır. Typing efekti aktif.</span></div>
    </div>
  </div>
</div>
<script>
async function api(path, body) {
  const opts = body !== undefined ? { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) } : {};
  const r = await fetch(path, opts);
  return r.json();
}
async function addToken() {
  const v = document.getElementById('tokenInput').value.trim();
  if (!v) return;
  const r = await api('/api/tokens/add', { token: v });
  if (r.ok) { document.getElementById('tokenInput').value = ''; await refresh(); }
  else alert(r.error);
}
async function removeToken(i) { await api('/api/tokens/remove', { index: i }); await refresh(); }
async function saveSettings() {
  await api('/api/chatid/set', { chatId: document.getElementById('chatId').value.trim() });
  await api('/api/delay/set', {
    delay: parseInt(document.getElementById('delay').value) || 0,
    typingDelay: parseInt(document.getElementById('typingDelay').value) || 0
  });
  alert('Ayarlar kaydedildi!');
}
async function saveMessages() {
  const messages = document.getElementById('messages').value.split('\n').filter(m => m.trim());
  await api('/api/messages/set', { messages });
  document.getElementById('msgCount').textContent = messages.length + ' mesaj';
  alert(messages.length + ' mesaj kaydedildi!');
}
async function startSpam() {
  const r = await api('/api/start', {});
  if (!r.ok) alert(r.error);
  await refresh();
}
async function stopSpam() { await api('/api/stop', {}); await refresh(); }
function renderTokens(tokens) {
  const el = document.getElementById('tokenList');
  if (!tokens.length) { el.innerHTML = '<div style="color:var(--text3);font-size:12px;text-align:center;padding:20px 0;">Henüz token eklenmedi</div>'; return; }
  el.innerHTML = tokens.map((t, i) => '<div class="token-item"><span><span class="token-num">BOT ' + (i+1) + ' </span>' + t.preview + '</span><button class="btn-danger" onclick="removeToken(' + i + ')">Sil</button></div>').join('');
}
function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
function renderLogs(logs) {
  const el = document.getElementById('logs');
  if (!logs.length) return;
  el.innerHTML = logs.map(l => '<div class="log-entry log-' + l.type + '"><span class="log-time">' + esc(l.time) + '</span><span>' + esc(l.msg) + '</span></div>').join('');
}
async function refresh() {
  try {
    const data = await api('/api/state');
    document.getElementById('statSent').textContent = data.stats.sent.toLocaleString();
    document.getElementById('statErr').textContent = data.stats.errors;
    document.getElementById('statLoops').textContent = data.stats.loops;
    document.getElementById('statTokens').textContent = data.tokens.length;
    document.getElementById('statMsgs').textContent = data.messages.length;
    document.getElementById('msgCount').textContent = data.messages.length + ' mesaj';
    renderTokens(data.tokens);
    renderLogs(data.logs);
    const running = data.running;
    document.getElementById('statusDot').className = 'status-dot ' + (running ? 'status-running' : 'status-stopped');
    document.getElementById('statusText').textContent = running ? 'Çalışıyor — Sonsuz Döngü + Typing Aktif' : 'Durdu';
    document.getElementById('statusBar').className = 'status-bar ' + (running ? 'status-running-bar' : 'status-stopped-bar');
    document.getElementById('btnStart').style.display = running ? 'none' : 'block';
    document.getElementById('btnStop').style.display = running ? 'block' : 'none';
  } catch(_) {}
}
setInterval(refresh, 1500);
refresh();
document.getElementById('messages').addEventListener('input', function() {
  document.getElementById('msgCount').textContent = this.value.split('\n').filter(m => m.trim()).length + ' mesaj';
});
document.getElementById('tokenInput').addEventListener('keydown', function(e) {
  if (e.key === 'Enter') addToken();
});
</script>
</body>
</html>`);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('Wazer Spammer Lux v3 calisiyor -> http://localhost:' + PORT);
});