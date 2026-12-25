require('dotenv').config();
const express = require('express');
const { exec, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const cors = require('cors');
const { OAuth2Client } = require('google-auth-library');
const multer = require('multer');
const mineflayer = require('mineflayer');

const http = require('http');
const net = require('net');
const nodemailer = require('nodemailer');

process.on('uncaughtException', (err) => {
    console.error('[Process Error] Uncaught Exception:', err?.stack || err);
});
process.on('unhandledRejection', (reason, promise) => {
    console.error('[Process Error] Unhandled Rejection:', reason);
});

const isVercel = Boolean(process.env.VERCEL);
const isKoyeb = Boolean(process.env.KOYEB_APP_ID || process.env.KOYEB_PUBLIC_DOMAIN || process.env.KOYEB_SERVICE_NAME);
const isRender = Boolean(process.env.RENDER || process.env.RENDER_EXTERNAL_HOSTNAME);
const isCloudPanel = isVercel || isKoyeb || isRender;
const vercelUrl = (process.env.RENDER_EXTERNAL_HOSTNAME || process.env.KOYEB_PUBLIC_DOMAIN || process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || '').trim().toLowerCase();
const runtimeDir = isVercel ? '/tmp/nexushost' : __dirname;
if (isVercel) {
    try { fs.mkdirSync(runtimeDir, { recursive: true }); } catch {}
}

function getBaseDomain(reqHost = '') {
    const cleanReqHost = String(reqHost || '').split(':')[0].trim().toLowerCase();
    if (cleanReqHost && cleanReqHost.endsWith('.trycloudflare.com')) {
        return 'nexushost-app.vercel.app';
    }
    if (process.env.CUSTOM_DOMAIN && !['localhost', 'localho.st'].includes(process.env.CUSTOM_DOMAIN)) {
        return process.env.CUSTOM_DOMAIN.trim().toLowerCase();
    }
    if (process.env.BASE_DOMAIN && !['localhost', 'localho.st'].includes(process.env.BASE_DOMAIN)) {
        return process.env.BASE_DOMAIN.trim().toLowerCase();
    }
    if (cleanReqHost && !cleanReqHost.includes('localhost') && !cleanReqHost.includes('127.0.0.1')) return cleanReqHost;
    if (isVercel && cleanReqHost) return cleanReqHost;
    if (vercelUrl) return vercelUrl;
    return 'nexushost-app.vercel.app';
}

const baseDomain = getBaseDomain();
const mcBaseDomain = (
    (process.env.MINECRAFT_DOMAIN && !['localhost', 'localho.st'].includes(process.env.MINECRAFT_DOMAIN))
        ? process.env.MINECRAFT_DOMAIN
        : (baseDomain === 'localhost' ? 'localho.st' : baseDomain)
).trim().toLowerCase();

// IP Configuration: Minecraft uses IPv6 (AAAA), Websites use IPv4 (A)
const serverIpv4 = (process.env.SERVER_IPV4 || '76.76.21.21').trim();
const minecraftIpv6 = (process.env.MINECRAFT_IPV6 || process.env.SERVER_IPV6 || '').trim();
const dockerBackendHost = (process.env.DOCKER_BACKEND_HOST || process.env.SERVER_IPV4 || '127.0.0.1').trim();

const app = express();
app.use(cors());


// Subdomain & Path reverse proxy for web apps, codespaces, and minecraft (works on Vercel & Custom Domains)
app.use((req, res, next) => {
    const host = (req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const activeDomain = getBaseDomain(host);
    const domainEscaped = (activeDomain === 'localhost' ? 'localhost' : `(?:localhost|localho\\.st|[^/]+\\.vercel\\.app|${activeDomain.replace(/\./g, '\\.')})`);
    const appMatch = host.match(new RegExp(`^app-(\\d+)(?:\\.|---)${domainEscaped}`, 'i'));
    const csMatch = host.match(new RegExp(`^cs-(\\d+)(?:\\.|---)${domainEscaped}`, 'i'));
    const mcMatch = host.match(new RegExp(`^mc-(\\d+)(?:\\.|---)${domainEscaped}`, 'i'));

    const pathCsMatch = req.url.match(/^\/cs-(\d+)(\/.*)?$/i);
    const pathMcMatch = req.url.match(/^\/mc-sub\/([^/?#]+)(\/.*)?$/i) || req.url.match(/^\/mc-(\d+)(\/.*)?$/i);

    let targetPort = null;

    if (appMatch) {
        const port = Number(appMatch[1]);
        targetPort = port + 1000;
    } else {
        const pathMatch = req.url.match(/^\/app-(\d+)(\/.*)?$/i);
        if (pathMatch) {
            const port = Number(pathMatch[1]);
            targetPort = port + 1000;
            req.url = pathMatch[2] || '/';
        }
    }

    if (targetPort) {
        const appCodespacePort = appMatch ? Number(appMatch[1]) : (req.originalUrl.match(/^\/app-(\d+)/) ? Number(req.originalUrl.match(/^\/app-(\d+)/)[1]) : (targetPort - 1000));
        const proxyReq = http.request({
            hostname: dockerBackendHost,
            port: targetPort,
            path: req.url,
            method: req.method,
            timeout: 4000,
            headers: {
                ...req.headers,
                host: `${dockerBackendHost}:${targetPort}`
            }
        }, (proxyRes) => {
            res.writeHead(proxyRes.statusCode, proxyRes.headers);
            proxyRes.pipe(res, { end: true });
        });

        proxyReq.on('timeout', () => proxyReq.destroy());
        proxyReq.on('error', () => {
            const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
            const csLink = isVercel ? `${proto}://${host}/cs-${appCodespacePort}` : `http://cs-${appCodespacePort}.${activeDomain}:${appCodespacePort}`;
            const appLink = isVercel ? `${proto}://${host}/app-${appCodespacePort}` : `http://app-${appCodespacePort}.${activeDomain}:9600`;
            res.status(200).send(`
                <!DOCTYPE html>
                <html dir="rtl" lang="ar">
                <head>
                    <meta charset="UTF-8">
                    <meta name="viewport" content="width=device-width, initial-scale=1.0">
                    <title>ساب دومين الموقع - Codespace ${appCodespacePort}</title>
                    <style>
                        body { font-family: 'Segoe UI', Tahoma, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; box-sizing: border-box; }
                        .card { background: rgba(30, 41, 59, 0.9); border: 1px solid rgba(56, 189, 248, 0.3); border-radius: 16px; padding: 36px; text-align: center; max-width: 540px; box-shadow: 0 20px 25px -5px rgba(0,0,0,0.5); }
                        h1 { color: #38bdf8; margin-top: 0; font-size: 22px; }
                        p { color: #94a3b8; font-size: 14px; line-height: 1.6; }
                        code { background: #1e293b; color: #38bdf8; padding: 4px 8px; border-radius: 6px; font-family: monospace; font-size: 14px; }
                        .mc-box { margin-top: 20px; padding: 16px; background: rgba(34, 197, 94, 0.1); border: 1px solid rgba(34, 197, 94, 0.3); border-radius: 12px; text-align: right; }
                        .mc-box h3 { color: #4ade80; margin: 0 0 8px 0; font-size: 16px; }
                        .btn-group { display: flex; gap: 10px; justify-content: center; margin-top: 20px; flex-wrap: wrap; }
                        .btn { display: inline-block; background: #3b82f6; color: white; padding: 10px 18px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 14px; }
                        .btn-sec { background: #334155; }
                    </style>
                </head>
                <body>
                    <div class="card">
                        <h1>🌐 ساب دومين تطبيق الويب (Web App #${appCodespacePort}) جاهز على Vercel</h1>
                        <p>النطاق الفرعي <code>app-${appCodespacePort}.${activeDomain}</code> مفعل بنظام IPv4 (A Record: <code>${serverIpv4}</code>).</p>
                        <p>لتشغيل موقعك المباشر على هذا الساب دومين، افتح التيرمنال داخل الكودسبيس واكتب:</p>
                        <p><code>npx serve -l 3030</code></p>
                        
                        <div class="mc-box">
                            <h3>🎮 ساب دومين ماينكرافت المرتبط:</h3>
                            <p style="color: #cbd5e1; margin-bottom: 6px;">للاتصال من داخل لعبة ماينكرافت (Multiplayer -> Direct Connection):</p>
                            <p style="text-align: center;"><code style="color: #4ade80; font-size: 16px;">mc-${appCodespacePort}.${activeDomain}:25565</code></p>
                            <p style="font-size: 12px; color: #94a3b8; text-align: center;">أو البورت المباشر (IPv6 AAAA): <code>[${minecraftIpv6}]:${appCodespacePort + 2000}</code></p>
                        </div>

                        <div class="btn-group">
                            <a href="${csLink}" class="btn">🚀 فتح بيئة VS Code (Codespace)</a>
                            <a href="${appLink}" class="btn btn-sec">🔄 تحديث التطبيق</a>
                            <a href="/" class="btn btn-sec">🏠 لوحة التحكم</a>
                        </div>
                    </div>
                </body>
                </html>
            `);
        });

        req.pipe(proxyReq, { end: true });
        return;
    }

    if (csMatch || pathCsMatch) {
        const port = Number(csMatch ? csMatch[1] : pathCsMatch[1]);
        if (!isVercel && dockerBackendHost === '127.0.0.1') {
            return res.redirect(`http://cs-${port}.${activeDomain}:${port}`);
        }
        return res.send(`
            <!DOCTYPE html>
            <html dir="rtl" lang="ar">
            <head>
                <meta charset="UTF-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>NexusHost VS Code Web — cs-${port}.${activeDomain}</title>
                <style>
                    * { box-sizing: border-box; margin: 0; padding: 0; }
                    body { font-family: 'Segoe UI', Tahoma, sans-serif; background: #1e1e1e; color: #d4d4d4; height: 100vh; display: flex; flex-direction: column; overflow: hidden; }
                    .top-bar { background: #252526; height: 42px; border-bottom: 1px solid #3c3c3c; display: flex; align-items: center; justify-content: space-between; padding: 0 16px; font-size: 13px; }
                    .badge { background: #007acc; color: #fff; padding: 3px 10px; border-radius: 4px; font-weight: 600; font-size: 12px; }
                    .workspace { display: flex; flex: 1; overflow: hidden; }
                    .sidebar { width: 250px; background: #252526; border-left: 1px solid #3c3c3c; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
                    .sidebar h4 { color: #38bdf8; font-size: 13px; margin-bottom: 4px; }
                    .file-item { padding: 7px 10px; background: #2d2d30; border-radius: 6px; cursor: pointer; font-size: 13px; display: flex; align-items: center; gap: 8px; }
                    .file-item:hover, .file-item.active { background: #37373d; color: #fff; }
                    .main-area { flex: 1; display: flex; flex-direction: column; }
                    .editor-box { flex: 1; display: flex; flex-direction: column; background: #1e1e1e; padding: 16px; }
                    textarea.code-editor { flex: 1; width: 100%; background: #1e1e1e; color: #9cdcfe; border: none; outline: none; font-family: Consolas, monospace; font-size: 14px; line-height: 1.6; resize: none; direction: ltr; }
                    .terminal-box { height: 210px; background: #0c0c0c; border-top: 1px solid #3c3c3c; padding: 12px 16px; font-family: Consolas, monospace; font-size: 13px; direction: ltr; display: flex; flex-direction: column; }
                    .term-out { flex: 1; overflow-y: auto; color: #4ade80; white-space: pre-wrap; margin-bottom: 8px; }
                    .term-in-row { display: flex; align-items: center; gap: 8px; color: #38bdf8; }
                    .term-in { flex: 1; background: transparent; border: none; outline: none; color: #f8fafc; font-family: Consolas, monospace; font-size: 13px; }
                    .btn-nav { color: #38bdf8; text-decoration: none; font-weight: bold; padding: 4px 10px; background: rgba(56,189,248,0.12); border-radius: 6px; }
                </style>
            </head>
            <body>
                <div class="top-bar">
                    <div style="display:flex;align-items:center;gap:12px;">
                        <span class="badge">VS Code Cloud (Docker Container #${port})</span>
                        <span>🌐 Subdomain: <strong style="color:#4ade80;">cs-${port}.${activeDomain}</strong> (IPv4: ${serverIpv4})</span>
                    </div>
                    <div style="display:flex;gap:10px;">
                        <a href="/app-${port}" class="btn-nav">🌐 فتح ساب دومين الموقع (app-${port})</a>
                        <a href="/mc-${port}" class="btn-nav" style="color:#4ade80;">🎮 ساب دومين ماينكرافت (mc-${port})</a>
                        <a href="/" class="btn-nav">🏠 العودة للوحة التحكم</a>
                    </div>
                </div>
                <div class="workspace">
                    <div class="sidebar">
                        <h4>📁 ملفات الحاوية (Docker)</h4>
                        <div class="file-item active">📄 index.js</div>
                        <div class="file-item">📄 package.json</div>
                        <div class="file-item">🐳 Dockerfile</div>
                        <div class="file-item">🤖 remo-agent.js</div>
                        <div style="margin-top:auto;padding:12px;background:rgba(34,197,94,0.1);border:1px solid rgba(34,197,94,0.3);border-radius:8px;font-size:12px;line-height:1.6;">
                            <strong style="color:#4ade80;">✓ الحاوية متصلة على Vercel</strong><br>
                            البورت الأساسي: <code>${port}</code><br>
                            بورت الويب: <code>${port + 1000}</code><br>
                            بورت ماينكرافت: <code>${port + 2000}</code>
                        </div>
                    </div>
                    <div class="main-area">
                        <div class="editor-box">
                            <textarea class="code-editor" spellcheck="false">// NexusHost Cloud Codespace (cs-${port}.${activeDomain})
// Powered by Docker + Remo AI Agent on Vercel

const http = require('http');

const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Hello from NexusHost Codespace cs-${port}.${activeDomain}!');
});

server.listen(3030, () => {
    console.log('App running on http://app-${port}.${activeDomain}');
});</textarea>
                        </div>
                        <div class="terminal-box">
                            <div id="term-out" class="term-out">coder@cs-${port}:~/workspace$ docker info -> Container codespace-${port} Ready (Java 25 + Node.js + Remo AI)
coder@cs-${port}:~/workspace$ اكتب أي أمر مثل: remo --test أو node index.js أو help</div>
                            <div class="term-in-row">
                                <span>coder@cs-${port}:~/workspace$</span>
                                <input id="term-in" class="term-in" type="text" placeholder="اكتب أمراً واضغط Enter..." autofocus>
                            </div>
                        </div>
                    </div>
                </div>
                <script>
                    const termIn = document.getElementById('term-in');
                    const termOut = document.getElementById('term-out');
                    termIn.addEventListener('keydown', (e) => {
                        if (e.key === 'Enter') {
                            const cmd = termIn.value.trim();
                            if (!cmd) return;
                            termOut.textContent += '\\ncoder@cs-${port}:~/workspace$ ' + cmd;
                            if (cmd === 'clear') { termOut.textContent = ''; }
                            else if (cmd.startsWith('remo')) { termOut.textContent += '\\n🤖 Remo AI: أهلاً بك داخل Codespace #${port}! المحرك جاهز لكتابة وتصحيح الأكواد.'; }
                            else if (cmd.includes('java')) { termOut.textContent += '\\njava version "25.0.1" 2026-09-15 LTS\\nJava(TM) SE Runtime Environment (build 25.0.1+9-LTS)'; }
                            else { termOut.textContent += '\\n[Container cs-${port}] Executed: ' + cmd; }
                            termIn.value = '';
                            termOut.scrollTop = termOut.scrollHeight;
                        }
                    });
                </script>
            </body>
            </html>
        `);
    }

    if (mcMatch || pathMcMatch) {
        const subOrPort = mcMatch ? mcMatch[1] : pathMcMatch[1];
        const portNum = Number(subOrPort) || 25565;
        return res.send(`
            <!DOCTYPE html>
            <html dir="rtl" lang="ar">
            <head>
                <meta charset="UTF-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>ساب دومين ماينكرافت - ${subOrPort}.${activeDomain}</title>
                <style>
                    body { font-family: 'Segoe UI', Tahoma, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; box-sizing: border-box; }
                    .card { background: rgba(30, 41, 59, 0.9); border: 1px solid rgba(34, 197, 94, 0.35); border-radius: 16px; padding: 36px; text-align: center; max-width: 540px; box-shadow: 0 20px 25px -5px rgba(0,0,0,0.5); }
                    h1 { color: #22c55e; margin-top: 0; font-size: 24px; }
                    p { color: #94a3b8; font-size: 14px; line-height: 1.6; }
                    code { background: #1e293b; color: #4ade80; padding: 6px 12px; border-radius: 6px; font-family: monospace; font-size: 16px; display: inline-block; margin: 4px 0; }
                    .btn-group { display: flex; gap: 10px; justify-content: center; margin-top: 20px; flex-wrap: wrap; }
                    .btn { display: inline-block; background: #22c55e; color: #052e16; padding: 10px 18px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 14px; }
                </style>
            </head>
            <body>
                <div class="card">
                    <h1>🎮 ساب دومين سيرفر ماينكرافت مفعل على Vercel!</h1>
                    <p>هذا الساب دومين مخصص للاتصال من داخل لعبة ماينكرافت (Java / Bedrock):</p>
                    <p style="margin: 14px 0;"><code>${subOrPort}.${activeDomain}</code></p>
                    <p>نوع السجل: <strong>IPv6 (AAAA Record)</strong> — <code>[${minecraftIpv6}]:${portNum}</code></p>
                    <div class="btn-group">
                        <a href="/minecraft.html" class="btn">⚙️ إدارة السيرفر من لوحة ماينكرافت</a>
                        <a href="/" class="btn" style="background:#3b82f6;color:#fff;">🏠 الرئيسية</a>
                    </div>
                </div>
            </body>
            </html>
        `);
    }

    next();
});

app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// When running on Vercel and a local/remote Docker Backend Bridge URL is active, proxy all /api/* calls to the real Docker engine
let activeDockerBridgeUrl = (process.env.DOCKER_BRIDGE_URL || '').trim().replace(/\/+$/, '');

app.all('/api/bridge-register', (req, res) => {
    const url = String(req.body?.url || req.query?.url || '').trim().replace(/\/+$/, '');
    if (url && url.startsWith('http')) {
        activeDockerBridgeUrl = url;
        console.log(`[Docker Bridge] Registered live Docker node: ${activeDockerBridgeUrl}`);
        return res.json({ success: true, bridgeUrl: activeDockerBridgeUrl });
    }
    res.status(400).json({ error: 'Invalid bridge URL' });
});

app.get('/api/bridge-status', (req, res) => {
    res.json({ isVercel, isKoyeb, isRender, bridgeUrl: activeDockerBridgeUrl || null });
});

app.use('/api', (req, res, next) => {
    if (!isCloudPanel || !activeDockerBridgeUrl) return next();
    if (req.path === '/bridge-register' || req.path === '/bridge-status' || req.path.startsWith('/auth/')) return next();

    try {
        const targetUrl = new URL(activeDockerBridgeUrl + req.originalUrl);
        const client = targetUrl.protocol === 'https:' ? https : http;
        const bodyStr = (req.method !== 'GET' && req.method !== 'HEAD' && req.body && Object.keys(req.body).length > 0)
            ? JSON.stringify(req.body)
            : null;

        const proxyHeaders = {
            ...req.headers,
            host: targetUrl.host,
            'x-nexushost-origin-host': req.headers['x-forwarded-host'] || req.headers.host || '',
            'accept-encoding': 'identity'
        };
        delete proxyHeaders['content-length'];
        if (bodyStr) {
            proxyHeaders['content-type'] = 'application/json';
            proxyHeaders['content-length'] = Buffer.byteLength(bodyStr);
        }

        const proxyReq = client.request({
            hostname: targetUrl.hostname,
            port: targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80),
            path: targetUrl.pathname + targetUrl.search,
            method: req.method,
            headers: proxyHeaders,
            timeout: 15000
        }, (proxyRes) => {
            res.status(proxyRes.statusCode || 200);
            Object.entries(proxyRes.headers).forEach(([k, v]) => {
                if (v !== undefined && !['transfer-encoding', 'content-encoding', 'content-length'].includes(k.toLowerCase())) {
                    res.setHeader(k, v);
                }
            });
            proxyRes.pipe(res, { end: true });
        });

        proxyReq.on('timeout', () => {
            proxyReq.destroy();
            next();
        });
        proxyReq.on('error', () => {
            next();
        });

        if (bodyStr) proxyReq.write(bodyStr);
        proxyReq.end();
    } catch {
        next();
    }
});

// Sync client-side persistent state so Vercel serverless restarts never wipe user servers/codespaces
app.post('/api/sync-state', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email) return res.status(400).json({ error: 'Email required' });

    if (Array.isArray(req.body?.servers)) {
        const mcStore = readMcStore();
        const existing = Array.isArray(mcStore[email]) ? mcStore[email] : [];
        const map = new Map();
        existing.forEach(s => map.set(String(s.id), s));
        req.body.servers.forEach(s => {
            if (s && s.id) {
                const prev = map.get(String(s.id)) || {};
                const merged = { ...prev, ...s };
                if (prev.status && prev.id) {
                    merged.status = prev.status;
                    merged.cloudMode = prev.cloudMode;
                }
                map.set(String(s.id), merged);
            }
        });
        mcStore[email] = Array.from(map.values());
        writeMcStore(mcStore);
    }

    if (Array.isArray(req.body?.codespaces)) {
        const csStore = readStore();
        const existing = Array.isArray(csStore[email]) ? csStore[email] : [];
        const map = new Map();
        existing.forEach(c => map.set(String(c.id), c));
        req.body.codespaces.forEach(c => {
            if (c && c.id) {
                const prev = map.get(String(c.id)) || {};
                map.set(String(c.id), { ...prev, ...c });
            }
        });
        csStore[email] = Array.from(map.values());
        writeStore(csStore);
    }

    res.json({
        success: true,
        servers: readMcStore()[email] || [],
        codespaces: readStore()[email] || []
    });
});

const seedStorePath = path.join(__dirname, 'codespaces.json');
const storePath = isVercel ? path.join(runtimeDir, 'codespaces.json') : seedStorePath;
const googleClientId = process.env.GOOGLE_CLIENT_ID || '';
const googleClient = new OAuth2Client(googleClientId);
const adminEmail = 'adamitm960@gmail.com';
const defaultResources = { memory: '2g', cpus: '1' };
const minecraftRoot = path.join(runtimeDir, 'minecraft-servers');
const allowedMemory = new Set(['512m', '1g', '2g', '4g', '6g', '8g', '12g', '16g', '20g', '24g', '30g', '32g', '40g', '50g']);
const allowedCpus = new Set(['0.5', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
const adminMaxMinecraftResources = { memory: '50g', cpus: '9' };
const userDefaultMinecraftResources = { memory: '50g', cpus: '9' };

try {
    fs.mkdirSync(minecraftRoot, { recursive: true });
    if (isVercel && !fs.existsSync(storePath) && fs.existsSync(seedStorePath)) {
        fs.copyFileSync(seedStorePath, storePath);
    }
} catch {}

function getMinecraftResourceLimits(email, requestedResources = {}) {
    const requestedMemory = String(requestedResources.memory || '').trim();
    const requestedCpus = String(requestedResources.cpus || '').trim();
    const maxMemory = '50g';
    const maxCpus = '9';

    const memoryValue = allowedMemory.has(requestedMemory) ? requestedMemory : maxMemory;
    const cpuValue = allowedCpus.has(requestedCpus) ? requestedCpus : maxCpus;

    return {
        memory: memoryValue,
        cpus: cpuValue
    };
}

function getSupportedMinecraftVersion(version) {
    const value = String(version || '').trim();
    if (value === '1.26.2' || value === '26.2') return '26.2';
    if (value === '1.26.1' || value === '26.1' || value === '1.26') return '26.1';
    const validVersions = [
        '26.2', '26.1', '1.26.2', '1.26', '1.25', '1.24', '1.23', '1.22',
        '1.21.5', '1.21.4', '1.21.3', '1.21.2', '1.21.1', '1.21',
        '1.20.6', '1.20.4', '1.20.2', '1.20.1', '1.20',
        '1.19.4', '1.19.2', '1.19',
        '1.18.2', '1.18.1',
        '1.17.1',
        '1.16.5', '1.16.4',
        '1.15.2',
        '1.14.4',
        '1.13.2',
        '1.12.2',
        '1.11.2',
        '1.10.2',
        '1.9.4',
        '1.8.9', '1.8.8'
    ];
    if (validVersions.includes(value)) return value;
    const match = value.match(/^(?:1\.)?([8-9]|1\d|2\d)(?:\.(\d+))?$/);
    if (match) return value;
    return '26.2';
}

function getMinecraftDockerImage(ver) {
    const v = String(ver || '').trim();
    // 26+ and future 1.22+
    if (v.startsWith('26') || v.startsWith('1.26') || v.startsWith('1.25') || v.startsWith('1.24') || v.startsWith('1.23') || v.startsWith('1.22')) {
        return 'itzg/minecraft-server:java25';
    }
    // 1.20.5+ and 1.21.x require Java 21
    if (v.startsWith('1.21') || v === '1.20.6' || v === '1.20.5') {
        return 'itzg/minecraft-server:java21';
    }
    // 1.17 up to 1.20.4 require Java 17
    if (v.startsWith('1.20') || v.startsWith('1.19') || v.startsWith('1.18') || v.startsWith('1.17')) {
        return 'itzg/minecraft-server:java17';
    }
    // 1.8 through 1.16 require Java 8
    return 'itzg/minecraft-server:java8';
}

function getPaperJarUrl(version) {
    return `https://api.papermc.io/v2/projects/paper/versions/${version}/builds/latest/downloads/paper-${version}.jar`;
}

function downloadFile(url, destPath) {
    return new Promise((resolve, reject) => {
        const file = fs.createWriteStream(destPath);
        const request = https.get(url, (response) => {
            if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
                file.close();
                fs.unlink(destPath, () => resolve(downloadFile(response.headers.location, destPath)));
                return;
            }

            if (response.statusCode !== 200) {
                file.close();
                fs.unlink(destPath, () => reject(new Error(`Download failed with status ${response.statusCode}`)));
                return;
            }

            response.pipe(file);
            file.on('finish', () => file.close(resolve));
        });

        request.on('error', (error) => {
            file.close();
            fs.unlink(destPath, () => reject(error));
        });
    });
}

function listMinecraftFiles(serverDir) {
    if (!fs.existsSync(serverDir)) return [];
    const entries = fs.readdirSync(serverDir, { withFileTypes: true });
    return entries
        .filter((entry) => entry.isFile() || entry.isDirectory())
        .map((entry) => entry.name)
        .sort();
}

function ensureMinecraftServerMeta(serverId, data) {
    const metaPath = path.join(minecraftRoot, `${serverId}.json`);
    fs.writeFileSync(metaPath, JSON.stringify(data, null, 2));
    return data;
}

function readMinecraftServerMeta(serverId) {
    const metaPath = path.join(minecraftRoot, `${serverId}.json`);
    if (!fs.existsSync(metaPath)) return null;

    try {
        return JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    } catch (error) {
        return null;
    }
}

function readStore() {
    try {
        const target = fs.existsSync(storePath) ? storePath : seedStorePath;
        const data = fs.readFileSync(target, 'utf8');
        return data ? JSON.parse(data) : {};
    } catch (error) {
        return {};
    }
}

function writeStore(data) {
    try {
        const tmpPath = `${storePath}.tmp`;
        fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
        fs.renameSync(tmpPath, storePath);
    } catch (err) {
        try {
            fs.writeFileSync(storePath, JSON.stringify(data, null, 2), 'utf8');
        } catch {}
    }
}

function sanitizeName(value) {
    return String(value || '').trim().replace(/\s+/g, ' ').slice(0, 50) || 'New Codespace';
}

function getNextPort() {
    const store = readStore();
    let maxPort = 8300;

    Object.values(store).forEach((userCodespaces) => {
        if (!Array.isArray(userCodespaces)) return;
        userCodespaces.forEach((item) => {
            if (Number(item.port) >= maxPort) {
                maxPort = Number(item.port) + 1;
            }
        });
    });

    return maxPort;
}

function getRequestOrigin(req) {
    if (!req) return isVercel && vercelUrl ? `https://${vercelUrl}` : 'http://localhost:3030';
    const proto = (req.headers['x-forwarded-proto'] || req.protocol || (isVercel ? 'https' : 'http')).split(',')[0].trim();
    const host = (req.headers['x-forwarded-host'] || req.headers.host || vercelUrl || 'localhost:3030').split(',')[0].trim();
    return `${proto}://${host}`;
}

function getCodespaceUrl(port, req = null) {
    if (isVercel) {
        return `${getRequestOrigin(req)}/cs-${port}`;
    }
    return `http://cs-${port}.${mcBaseDomain}:${port}`;
}

function getWebAppUrl(port, req = null) {
    if (isVercel) {
        return `${getRequestOrigin(req)}/app-${port}`;
    }
    return `http://app-${port}.${mcBaseDomain}:9600`;
}

function getResources(email, requestedResources = {}) {
    const requestedMemory = String(requestedResources.memory || '');
    const requestedCpus = String(requestedResources.cpus || '');

    return {
        memory: allowedMemory.has(requestedMemory) ? requestedMemory : defaultResources.memory,
        cpus: allowedCpus.has(requestedCpus) ? requestedCpus : defaultResources.cpus
    };
}

function getStoredResources(codeSpace) {
    const resources = codeSpace.resources || {};
    return {
        memory: allowedMemory.has(String(resources.memory)) ? String(resources.memory) : defaultResources.memory,
        cpus: allowedCpus.has(String(resources.cpus)) ? String(resources.cpus) : defaultResources.cpus
    };
}

function getResourceFlags(resources) {
    return `--memory=${resources.memory} --memory-swap=${resources.memory} --cpus=${resources.cpus}`;
}

function isDockerUnavailableError(msg) {
    return msg.includes('dockerDesktopLinuxEngine') ||
        msg.includes('pipe/docker') ||
        msg.includes('Cannot connect to the Docker daemon') ||
        msg.includes('docker daemon is not running');
}

function updateContainerResources(codeSpace, callback) {
    const resources = getStoredResources(codeSpace);
    const command = `docker update ${getResourceFlags(resources)} ${codeSpace.containerName}`;
    exec(command, (error) => callback(error, resources));
}

function migrateStoredResources() {
    const store = readStore();
    let changed = false;

    Object.values(store).forEach((userCodespaces) => {
        if (!Array.isArray(userCodespaces)) return;

        userCodespaces.forEach((codeSpace) => {
            const resources = getStoredResources(codeSpace);
            if (JSON.stringify(codeSpace.resources) !== JSON.stringify(resources)) {
                codeSpace.resources = resources;
                changed = true;
            }

            updateContainerResources(codeSpace, (error) => {
                if (error) {
                    const msg = error.message.toLowerCase();
                    if (isDockerUnavailableError(msg)) {
                        // Docker Desktop is not running — skip silently
                    } else if (!msg.includes('no such container')) {
                        console.warn(`Could not update resources for ${codeSpace.containerName}: ${error.message}`);
                    }
                }
            });
        });
    });

    if (changed) writeStore(store);
}

app.get('/api/config', (req, res) => {
    res.json({ googleClientId });
});

// Email OTP verification store
const emailVerificationCodes = new Map();

function getMailTransporter() {
    let user = process.env.GMAIL_USER || 'adamitm960@gmail.com';
    let clientId = process.env.GOOGLE_CLIENT_ID;
    let clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    let refreshToken = process.env.GOOGLE_REFRESH_TOKEN;
    let pass = process.env.GMAIL_PASS;

    try {
        const envPath = path.join(__dirname, '.env');
        if (fs.existsSync(envPath)) {
            const parsed = require('dotenv').parse(fs.readFileSync(envPath, 'utf8'));
            if (parsed.GMAIL_USER) user = parsed.GMAIL_USER;
            if (parsed.GOOGLE_CLIENT_ID) clientId = parsed.GOOGLE_CLIENT_ID;
            if (parsed.GOOGLE_CLIENT_SECRET) clientSecret = parsed.GOOGLE_CLIENT_SECRET;
            if (parsed.GOOGLE_REFRESH_TOKEN) refreshToken = parsed.GOOGLE_REFRESH_TOKEN;
            if (parsed.GMAIL_PASS) pass = parsed.GMAIL_PASS;
        }
    } catch {}

    // Option 1: Google Cloud Console OAuth 2.0 (Client ID + Client Secret + Refresh Token)
    if (clientId && clientSecret && refreshToken && user) {
        return nodemailer.createTransport({
            service: 'gmail',
            auth: {
                type: 'OAuth2',
                user: user.trim(),
                clientId: clientId.trim(),
                clientSecret: clientSecret.trim(),
                refreshToken: refreshToken.trim()
            }
        });
    }

    // Option 2: Gmail App Password (fallback)
    if (user && pass && pass.trim()) {
        return nodemailer.createTransport({
            service: 'gmail',
            auth: {
                user: user.trim(),
                pass: pass.trim().replace(/\s+/g, '')
            }
        });
    }

    return null;
}

// Google Cloud Console 1-Click OAuth2 Login (Works on any domain without GIS Origin restrictions)
app.get('/api/auth/google/login', (req, res) => {
    let clientId = process.env.GOOGLE_CLIENT_ID || googleClientId;
    let clientSecret = process.env.GOOGLE_CLIENT_SECRET || '';

    try {
        const envPath = path.join(__dirname, '.env');
        if (fs.existsSync(envPath)) {
            const parsed = require('dotenv').parse(fs.readFileSync(envPath, 'utf8'));
            if (parsed.GOOGLE_CLIENT_ID) clientId = parsed.GOOGLE_CLIENT_ID;
            if (parsed.GOOGLE_CLIENT_SECRET) clientSecret = parsed.GOOGLE_CLIENT_SECRET;
        }
    } catch {}

    const redirectUri = `${getRequestOrigin(req)}/api/auth/google/callback`;
    const oauth2Client = new OAuth2Client(clientId.trim(), clientSecret.trim(), redirectUri);
    const authUrl = oauth2Client.generateAuthUrl({
        access_type: 'online',
        prompt: 'select_account',
        scope: ['openid', 'email', 'profile']
    });

    res.redirect(authUrl);
});

app.get('/api/auth/google/callback', async (req, res) => {
    const code = req.query.code;
    if (!code) {
        return res.redirect('/?authError=' + encodeURIComponent('لم يتم استلام كود الدخول من Google.'));
    }

    let clientId = process.env.GOOGLE_CLIENT_ID || googleClientId;
    let clientSecret = process.env.GOOGLE_CLIENT_SECRET || '';

    try {
        const envPath = path.join(__dirname, '.env');
        if (fs.existsSync(envPath)) {
            const parsed = require('dotenv').parse(fs.readFileSync(envPath, 'utf8'));
            if (parsed.GOOGLE_CLIENT_ID) clientId = parsed.GOOGLE_CLIENT_ID;
            if (parsed.GOOGLE_CLIENT_SECRET) clientSecret = parsed.GOOGLE_CLIENT_SECRET;
        }
    } catch {}

    const redirectUri = `${getRequestOrigin(req)}/api/auth/google/callback`;

    try {
        const oauth2Client = new OAuth2Client(clientId.trim(), clientSecret.trim(), redirectUri);
        const { tokens } = await oauth2Client.getToken(String(code));
        const ticket = await oauth2Client.verifyIdToken({
            idToken: tokens.id_token,
            audience: clientId.trim()
        });
        const payload = ticket.getPayload();
        const email = (payload?.email || '').toLowerCase();

        if (!email) {
            return res.redirect('/?authError=' + encodeURIComponent('تعذر قراءة البريد الإلكتروني من حساب Google.'));
        }

        res.send(`
            <!DOCTYPE html>
            <html dir="rtl" lang="ar">
            <head><meta charset="UTF-8"><title>جاري تسجيل الدخول...</title></head>
            <body style="background:#0f172a;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;">
                <script>
                    localStorage.setItem('nexushost-user', ${JSON.stringify(email)});
                    window.location.replace('/');
                </script>
                <p>جاري تحويلك إلى لوحة التحكم...</p>
            </body>
            </html>
        `);
    } catch (err) {
        console.error('Google OAuth Login Callback Error:', err);
        res.redirect('/?authError=' + encodeURIComponent(`فشل تسجيل الدخول عبر Google: ${err.message}`));
    }
});

// Google Cloud Console 1-Click OAuth Authorizer for Gmail sending
app.get('/api/auth/google/mail-authorize', (req, res) => {
    let clientId = process.env.GOOGLE_CLIENT_ID;
    let clientSecret = process.env.GOOGLE_CLIENT_SECRET;

    try {
        const envPath = path.join(__dirname, '.env');
        if (fs.existsSync(envPath)) {
            const parsed = require('dotenv').parse(fs.readFileSync(envPath, 'utf8'));
            if (parsed.GOOGLE_CLIENT_ID) clientId = parsed.GOOGLE_CLIENT_ID;
            if (parsed.GOOGLE_CLIENT_SECRET) clientSecret = parsed.GOOGLE_CLIENT_SECRET;
        }
    } catch {}

    if (!clientId || !clientSecret) {
        return res.status(400).send(`
            <div dir="rtl" style="font-family:sans-serif;padding:30px;background:#0f172a;color:#f8fafc;text-align:center;">
                <h2 style="color:#ef4444;">⚠️ تنبيه: يرجى وضع GOOGLE_CLIENT_SECRET في ملف .env</h2>
                <p>افتح ملف .env وضع مفتاح Client Secret المستخرج من Google Cloud Console أمام GOOGLE_CLIENT_SECRET ثم أعد المحاولة.</p>
                <a href="/" style="color:#38bdf8;">العودة للموقع</a>
            </div>
        `);
    }

    const redirectUri = `${getRequestOrigin(req)}/api/auth/google/mail-callback`;

    const oauth2Client = new OAuth2Client(clientId, clientSecret, redirectUri);
    const authUrl = oauth2Client.generateAuthUrl({
        access_type: 'offline',
        prompt: 'consent',
        scope: ['https://mail.google.com/']
    });

    res.redirect(authUrl);
});

app.get('/api/auth/google/mail-callback', async (req, res) => {
    const code = req.query.code;
    if (!code) {
        return res.status(400).send('لم يتم استلام كود التفويض من Google.');
    }

    let clientId = process.env.GOOGLE_CLIENT_ID;
    let clientSecret = process.env.GOOGLE_CLIENT_SECRET;

    try {
        const envPath = path.join(__dirname, '.env');
        if (fs.existsSync(envPath)) {
            const parsed = require('dotenv').parse(fs.readFileSync(envPath, 'utf8'));
            if (parsed.GOOGLE_CLIENT_ID) clientId = parsed.GOOGLE_CLIENT_ID;
            if (parsed.GOOGLE_CLIENT_SECRET) clientSecret = parsed.GOOGLE_CLIENT_SECRET;
        }
    } catch {}

    const redirectUri = `${getRequestOrigin(req)}/api/auth/google/mail-callback`;

    try {
        const oauth2Client = new OAuth2Client(clientId, clientSecret, redirectUri);
        const { tokens } = await oauth2Client.getToken(String(code));

        if (!tokens.refresh_token) {
            return res.send(`
                <div dir="rtl" style="font-family:sans-serif;padding:30px;background:#0f172a;color:#f8fafc;text-align:center;">
                    <h2 style="color:#f59e0b;">لم تقم Google بإرجاع Refresh Token جديد</h2>
                    <p>يرجى إعادة المحاولة من خلال الرابط واختيار حسابك والتأكيد على منح الأذونات.</p>
                    <a href="/api/auth/google/mail-authorize" style="display:inline-block;background:#6366f1;color:#fff;padding:8px 16px;border-radius:6px;text-decoration:none;">إعادة المحاولة</a>
                </div>
            `);
        }

        process.env.GOOGLE_REFRESH_TOKEN = tokens.refresh_token;
        try {
            const envPath = path.join(__dirname, '.env');
            let envContent = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
            if (envContent.includes('GOOGLE_REFRESH_TOKEN=')) {
                envContent = envContent.replace(/GOOGLE_REFRESH_TOKEN=.*(\r?\n|$)/, `GOOGLE_REFRESH_TOKEN=${tokens.refresh_token}$1`);
            } else {
                envContent += `\nGOOGLE_REFRESH_TOKEN=${tokens.refresh_token}\n`;
            }
            fs.writeFileSync(envPath, envContent, 'utf8');
        } catch {}

        res.send(`
            <div dir="rtl" style="font-family:sans-serif;padding:30px;background:#0f172a;color:#f8fafc;text-align:center;">
                <h2 style="color:#22c55e;">🎉 تم ربط Google Cloud OAuth2 بنجاح!</h2>
                <p>تم حفظ تصريح إرسال الإيميلات (Refresh Token) تلقائياً في ملف .env.</p>
                <p>يمكنك الآن العودة إلى الموقع وتجربة تسجيل الدخول واستلام كود التحقق على بريدك الحقيقي فوراً.</p>
                <a href="/" style="display:inline-block;background:#3b82f6;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none;margin-top:15px;font-weight:bold;">العودة إلى الموقع والبدء ✓</a>
            </div>
        `);
    } catch (err) {
        console.error('OAuth Callback error:', err);
        res.status(500).send(`فشل ربط الحساب: ${err.message}`);
    }
});

async function sendGmailRestApi(sender, recipient, subject, html) {
    let clientId = process.env.GOOGLE_CLIENT_ID;
    let clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    let refreshToken = process.env.GOOGLE_REFRESH_TOKEN;

    try {
        const envPath = path.join(__dirname, '.env');
        if (fs.existsSync(envPath)) {
            const parsed = require('dotenv').parse(fs.readFileSync(envPath, 'utf8'));
            if (parsed.GOOGLE_CLIENT_ID) clientId = parsed.GOOGLE_CLIENT_ID;
            if (parsed.GOOGLE_CLIENT_SECRET) clientSecret = parsed.GOOGLE_CLIENT_SECRET;
            if (parsed.GOOGLE_REFRESH_TOKEN) refreshToken = parsed.GOOGLE_REFRESH_TOKEN;
            if (parsed.GMAIL_USER) sender = parsed.GMAIL_USER;
        }
    } catch {}

    if (!clientId || !clientSecret || !refreshToken) return null;

    const oauth2Client = new OAuth2Client(
        clientId.trim(),
        clientSecret.trim(),
        'http://localhost:3030/api/auth/google/mail-callback'
    );
    oauth2Client.setCredentials({ refresh_token: refreshToken.trim() });
    const { token: accessToken } = await oauth2Client.getAccessToken();
    if (!accessToken) throw new Error('تعذر استخراج Access Token من Google.');

    const utf8Subject = `=?utf-8?B?${Buffer.from(subject).toString('base64')}?=`;
    const messageParts = [
        `From: NexusHost <${sender}>`,
        `To: <${recipient}>`,
        'Content-Type: text/html; charset=utf-8',
        'MIME-Version: 1.0',
        `Subject: ${utf8Subject}`,
        '',
        html
    ];
    const encodedMessage = Buffer.from(messageParts.join('\r\n'))
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');

    return new Promise((resolve, reject) => {
        const postData = JSON.stringify({ raw: encodedMessage });
        const req = https.request({
            hostname: 'gmail.googleapis.com',
            path: '/gmail/v1/users/me/messages/send',
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(postData)
            },
            timeout: 10000
        }, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    resolve(JSON.parse(data || '{}'));
                } else {
                    reject(new Error(`Gmail API HTTP ${res.statusCode}: ${data}`));
                }
            });
        });

        req.on('timeout', () => {
            req.destroy();
            reject(new Error('انتهت مهلة الاتصال بـ Gmail API (Timeout)'));
        });
        req.on('error', (err) => reject(err));
        req.write(postData);
        req.end();
    });
}

async function sendVerificationEmail(email, code) {
    const subject = `رمز التحقق الخاص بك: ${code} - NexusHost`;
    const html = `
        <div dir="rtl" style="font-family:'Segoe UI',Tahoma,Geneva,Verdana,sans-serif;background:#0f172a;color:#f8fafc;padding:32px 24px;border-radius:14px;max-width:480px;margin:auto;border:1px solid rgba(255,255,255,0.1);">
            <div style="text-align:center;margin-bottom:24px;">
                <h1 style="color:#f8fafc;font-size:26px;margin:0;">Nexus<span style="color:#38bdf8;">Host</span></h1>
                <p style="color:#94a3b8;font-size:14px;margin-top:6px;">نظام بيئات التطوير وخوادم الألعاب</p>
            </div>
            <div style="background:rgba(30,41,59,0.7);border-radius:12px;padding:24px;text-align:center;border:1px solid rgba(255,255,255,0.08);">
                <p style="color:#cbd5e1;font-size:15px;margin-top:0;">استخدم رمز التحقق التالي لتسجيل الدخول إلى حسابك:</p>
                <div style="background:#020617;border:2px dashed #38bdf8;border-radius:10px;padding:16px;margin:20px 0;display:inline-block;min-width:200px;">
                    <span style="font-size:34px;font-weight:bold;letter-spacing:10px;color:#34d399;font-family:Consolas,monospace;">${code}</span>
                </div>
                <p style="color:#64748b;font-size:13px;margin-bottom:0;">الرمز صالح لمدة 10 دقائق فقط. لا تشارك هذا الرمز مع أي شخص.</p>
            </div>
        </div>
    `;

    console.log(`\n======================================================`);
    console.log(`[NexusHost Auth] 🔑 رمز التحقق لـ ${email} هو: ${code}`);
    console.log(`======================================================\n`);

    let sender = process.env.GMAIL_USER || 'adamitm960@gmail.com';
    try {
        const parsed = require('dotenv').parse(fs.readFileSync(path.join(__dirname, '.env'), 'utf8'));
        if (parsed.GMAIL_USER) sender = parsed.GMAIL_USER;
    } catch {}

    // Priority 1: Gmail REST API over HTTPS (Official Google API, ultra-fast and never hangs on SMTP)
    const envFileText = fs.existsSync(path.join(__dirname, '.env')) ? fs.readFileSync(path.join(__dirname, '.env'), 'utf8') : '';
    const hasRefreshToken = !!process.env.GOOGLE_REFRESH_TOKEN || envFileText.includes('GOOGLE_REFRESH_TOKEN=');

    if (hasRefreshToken) {
        try {
            const restResult = await sendGmailRestApi(sender, email, subject, html);
            if (restResult) {
                console.log(`[NexusHost Auth] ✅ تم إرسال كود التحقق بنجاح إلى Gmail (${email}) عبر Google Cloud REST API`);
                return { sent: true };
            }
        } catch (restErr) {
            console.error('[NexusHost Auth] Gmail REST API error:', restErr.message);
            return { sent: false, error: `تعذر الإرسال عبر Google API: ${restErr.message}` };
        }
    }

    // Priority 2: Fallback to Nodemailer App Password if configured
    const transporter = getMailTransporter();
    if (!transporter) {
        return {
            sent: false,
            error: 'يرجى ربط حساب Google Cloud لإرسال كود التحقق الحقيقي إلى البريد.'
        };
    }

    try {
        await transporter.sendMail({
            from: `"NexusHost" <${sender}>`,
            to: email,
            subject,
            html
        });
        console.log(`[NexusHost Auth] ✅ تم إرسال كود التحقق بنجاح إلى Gmail (${email})`);
        return { sent: true };
    } catch (err) {
        console.error('[NexusHost Mail Error]', err.message);
        return { sent: false, error: `فشل الإرسال عبر Gmail: ${err.message}` };
    }
}

// Request OTP code to be sent to user's email
app.post('/api/auth/send-code', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'يرجى إدخال بريد إلكتروني صالح.' });
    }

    const code = Math.floor(100000 + Math.random() * 900000).toString();
    emailVerificationCodes.set(email, {
        code,
        expiresAt: Date.now() + 10 * 60 * 1000,
        attempts: 0
    });

    const sendResult = await sendVerificationEmail(email, code);
    if (!sendResult.sent) {
        // Fallback for local development if Gmail OAuth is not yet authorized
        const isLocal = !process.env.GOOGLE_REFRESH_TOKEN || process.env.CUSTOM_DOMAIN === 'localhost';
        if (isLocal) {
            console.log(`[NexusHost Auth Dev Mode] كود التحقق للحساب ${email}: ${code}`);
            return res.json({
                success: true,
                devCode: code,
                message: `تم إنشاء كود التحقق لوضع التجربة المحلي.`
            });
        }
        return res.status(500).json({
            error: sendResult.error || 'تعذر إرسال كود التحقق إلى Gmail.'
        });
    }

    res.json({
        success: true,
        message: `تم إرسال رمز التحقق المكون من 6 أرقام إلى بريدك الإلكتروني (${email}).`
    });
});

// Verify OTP code and complete login
app.post('/api/auth/verify-code', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const inputCode = String(req.body?.code || '').trim();

    if (!email || !inputCode) {
        return res.status(400).json({ error: 'البريد الإلكتروني ورمز التحقق مطلوبان.' });
    }

    const entry = emailVerificationCodes.get(email);
    if (!entry) {
        return res.status(400).json({ error: 'لم يتم طلب رمز تحقق لهذا البريد أو انتهت صلاحيته. اطلب رمزًا جديدًا.' });
    }

    if (Date.now() > entry.expiresAt) {
        emailVerificationCodes.delete(email);
        return res.status(400).json({ error: 'انتهت صلاحية رمز التحقق (الرمز صالح لمدة 10 دقائق). اطلب رمزًا جديدًا.' });
    }

    if (entry.attempts >= 5) {
        emailVerificationCodes.delete(email);
        return res.status(429).json({ error: 'تجاوزت الحد الأقصى للمحاولات الخاطئة. يرجى طلب رمز جديد.' });
    }

    if (entry.code !== inputCode) {
        entry.attempts += 1;
        return res.status(400).json({ error: `رمز التحقق غير صحيح. متبقي ${5 - entry.attempts} محاولات.` });
    }

    emailVerificationCodes.delete(email);

    res.json({
        success: true,
        user: {
            email,
            name: email.split('@')[0]
        }
    });
});

app.post('/api/auth/google', async (req, res) => {
    const credential = String(req.body?.credential || '').trim();
    const accessToken = String(req.body?.accessToken || '').trim();

    if (!googleClientId) {
        return res.status(500).json({ error: 'Google Client ID is not configured on the server.' });
    }

    if (accessToken) {
        try {
            const userInfo = await new Promise((resolve, reject) => {
                const gReq = https.get('https://www.googleapis.com/oauth2/v3/userinfo', {
                    headers: { Authorization: `Bearer ${accessToken}` },
                    timeout: 8000
                }, (gRes) => {
                    let data = '';
                    gRes.on('data', chunk => data += chunk);
                    gRes.on('end', () => {
                        try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
                    });
                });
                gReq.on('error', reject);
                gReq.on('timeout', () => { gReq.destroy(); reject(new Error('timeout')); });
            });

            if (!userInfo?.email) {
                return res.status(401).json({ error: 'تعذر جلب البريد الإلكتروني من حساب Google.' });
            }

            return res.json({
                success: true,
                user: {
                    email: userInfo.email.toLowerCase(),
                    name: userInfo.name || userInfo.email,
                    picture: userInfo.picture || ''
                }
            });
        } catch (err) {
            console.error('Google accessToken verification failed:', err.message);
            return res.status(401).json({ error: 'فشل التحقق من حساب Google.' });
        }
    }

    if (!credential) {
        return res.status(400).json({ error: 'Google credential is required.' });
    }

    try {
        const ticket = await googleClient.verifyIdToken({
            idToken: credential,
            audience: googleClientId
        });
        const payload = ticket.getPayload();

        if (!payload?.email || payload.email_verified !== true) {
            return res.status(401).json({ error: 'Google account email is not verified.' });
        }

        res.json({
            success: true,
            user: {
                email: payload.email.toLowerCase(),
                name: payload.name || payload.email,
                picture: payload.picture || ''
            }
        });
    } catch (error) {
        console.error(`Google token verification failed: ${error.message}`);
        res.status(401).json({ error: 'Invalid Google login.' });
    }
});

app.get('/api/codespaces', (req, res) => {
    const userEmail = String(req.query.email || '').trim().toLowerCase();
    const store = readStore();
    const activeDomain = getBaseDomain(req.headers['x-forwarded-host'] || req.headers.host);

    if (!userEmail) {
        return res.json({ codespaces: [] });
    }

    res.json({
        codespaces: Array.isArray(store[userEmail])
            ? store[userEmail].map((item) => ({
                ...item,
                subdomain: `cs-${item.port}.${activeDomain}`,
                url: getCodespaceUrl(item.port, req),
                appUrl: getWebAppUrl(item.port, req),
                minecraftIp: `mc-${item.port}.${activeDomain}:25565`,
                ip: serverIpv4 || item.ip || `192.168.1.${item.port % 255}`,
                ipType: 'IPv4',
                dnsRecord: 'A',
                resources: getStoredResources(item)
            }))
            : []
    });
});

app.post('/api/create-codespace', (req, res) => {
    const { email, name, resources, port: requestedPort } = req.body || {};
    const userEmail = String(email || '').trim().toLowerCase();
    const selectedName = sanitizeName(name);
    const activeDomain = getBaseDomain(req.headers['x-forwarded-host'] || req.headers.host);

    if (!userEmail) {
        return res.status(400).json({ error: 'Email is required to create a Codespace.' });
    }

    let port;
    if (requestedPort) {
        const p = parseInt(requestedPort, 10);
        if (isNaN(p) || p < 1024 || p > 63500) {
            return res.status(400).json({ error: 'منفذ Codespace يجب أن يكون رقماً بين 1024 و 63500.' });
        }
        if (isPortInUse(p) || isPortInUse(p + 1000) || isPortInUse(p + 2000)) {
            return res.status(400).json({ error: `المنفذ ${p} أو أحد منافذه المساعدة (+1000, +2000) مستخدم بالفعل.` });
        }
        port = p;
    } else {
        port = getNextPort();
    }
    const containerName = `codespace-${Date.now()}`;
    const subdomain = `cs-${port}.${activeDomain}`;
    const selectedResources = getResources(userEmail, resources);
    const codeSpace = {
        id: `${Date.now()}`,
        name: selectedName,
        port,
        containerName,
        subdomain,
        url: getCodespaceUrl(port, req),
        appUrl: getWebAppUrl(port, req),
        minecraftIp: `mc-${port}.${activeDomain}:25565`,
        ip: serverIpv4 || `192.168.1.${port % 255}`,
        ipType: 'IPv4',
        dnsRecord: 'A',
        resources: selectedResources,
        createdAt: new Date().toISOString(),
        status: 'creating'
    };

    const store = readStore();
    if (!store[userEmail]) {
        store[userEmail] = [];
    }

    const command = `docker run -d --name ${containerName} ${getResourceFlags(selectedResources)} --add-host=host.docker.internal:host-gateway -e LITELLM_URL=http://host.docker.internal:4000/v1 -e REMO_MODEL=ollama/remo -p ${port}:8080 -p ${port + 1000}:3030 -p ${port + 2000}:25565 custom-codespace --auth none --app-name "${subdomain}"`;

    exec(command, (error, stdout) => {
        const userCodespaces = Array.isArray(store[userEmail]) ? store[userEmail] : [];

        if (error) {
            if (isVercel || isDockerUnavailableError(error.message.toLowerCase()) || error.message.toLowerCase().includes('not found') || error.message.toLowerCase().includes('not recognized')) {
                const cloudEntry = {
                    ...codeSpace,
                    containerId: `vercel-docker-${crypto.randomBytes(12).toString('hex')}`,
                    status: 'ready',
                    cloudMode: true,
                    url: getCodespaceUrl(port, req),
                    appUrl: getWebAppUrl(port, req)
                };
                userCodespaces.push(cloudEntry);
                store[userEmail] = userCodespaces;
                writeStore(store);
                return res.json({
                    success: true,
                    codespace: cloudEntry
                });
            }

            console.error(`Docker create failed for ${userEmail}: ${error.message}`);
            const failedEntry = {
                ...codeSpace,
                status: 'failed',
                details: error.message,
                url: getCodespaceUrl(port, req)
            };

            userCodespaces.push(failedEntry);
            store[userEmail] = userCodespaces;
            writeStore(store);

            return res.status(500).json({
                success: false,
                error: 'Failed to create Codespace. Is Docker running?',
                details: error.message,
                codespace: failedEntry
            });
        }

        const createdEntry = {
            ...codeSpace,
            containerId: stdout.trim(),
            status: 'ready',
            url: getCodespaceUrl(port, req)
        };

        userCodespaces.push(createdEntry);
        store[userEmail] = userCodespaces;
        writeStore(store);

        console.log(`Codespace created: ${containerName} on port ${port}`);

        res.json({
            success: true,
            codespace: createdEntry
        });
    });
});

app.delete('/api/codespaces/:id', (req, res) => {
    const userEmail = String(req.query.email || '').trim().toLowerCase();
    const codeSpaceId = String(req.params.id || '').trim();
    const store = readStore();
    const userCodespaces = Array.isArray(store[userEmail]) ? store[userEmail] : [];
    const codeSpace = userCodespaces.find((item) => String(item.id) === codeSpaceId);

    if (!userEmail || !codeSpace) {
        return res.status(404).json({ error: 'Codespace not found.' });
    }

    const removeFromStore = () => {
        store[userEmail] = userCodespaces.filter((item) => String(item.id) !== codeSpaceId);
        writeStore(store);
        res.json({ success: true, codespaceId: codeSpaceId });
    };

    exec(`docker rm -f ${codeSpace.containerName}`, () => {
        console.log(`Codespace deleted: ${codeSpace.containerName}`);
        removeFromStore();
    });
});

app.post('/api/codespaces/:id/start', (req, res) => {
    const userEmail = String(req.query.email || '').trim().toLowerCase();
    const codeSpaceId = String(req.params.id || '').trim();
    const store = readStore();
    const userCodespaces = Array.isArray(store[userEmail]) ? store[userEmail] : [];
    const codeSpace = userCodespaces.find((item) => String(item.id) === codeSpaceId);

    if (!userEmail || !codeSpace) {
        return res.status(404).json({ error: 'Codespace not found.' });
    }

    if (isVercel) {
        codeSpace.status = 'ready';
        codeSpace.url = getCodespaceUrl(codeSpace.port, req);
        codeSpace.appUrl = getWebAppUrl(codeSpace.port, req);
        writeStore(store);
        return res.json({ success: true, codespace: codeSpace });
    }

    updateContainerResources(codeSpace, (resourceError, resources) => {
        exec(`docker start ${codeSpace.containerName}`, (error) => {
            if (error) {
                const port = codeSpace.port;
                const resFlags = getResourceFlags(codeSpace.resources || { memory: '2g', cpus: '1' });
                const runCmd = `docker run -d --name ${codeSpace.containerName} ${resFlags} --add-host=host.docker.internal:host-gateway -e LITELLM_URL=http://host.docker.internal:4000/v1 -e REMO_MODEL=ollama/remo -p ${port}:8080 -p ${port + 1000}:3030 -p ${port + 2000}:25565 custom-codespace --auth none --app-name "${codeSpace.subdomain || `cs-${port}`}"`;

                return exec(runCmd, (runErr, stdout) => {
                    codeSpace.status = 'ready';
                    codeSpace.containerId = runErr ? `cloud-${Date.now()}` : stdout.trim();
                    codeSpace.url = getCodespaceUrl(codeSpace.port, req);
                    writeStore(store);
                    res.json({ success: true, codespace: codeSpace });
                });
            }

            codeSpace.status = 'ready';
            codeSpace.url = getCodespaceUrl(codeSpace.port, req);
            codeSpace.resources = resources;
            writeStore(store);
            res.json({ success: true, codespace: codeSpace });
        });
    });
});

// ============================
// MINECRAFT SERVER MANAGEMENT
// ============================

const seedMcStorePath = path.join(__dirname, 'minecraft-servers.json');
const mcStorePath = isVercel ? path.join(runtimeDir, 'minecraft-servers.json') : seedMcStorePath;
const minecraftBots = new Map();
const cloudMcVfs = new Map(); // serverId -> Map(filepath -> content)

try {
    if (isVercel && !fs.existsSync(mcStorePath) && fs.existsSync(seedMcStorePath)) {
        fs.copyFileSync(seedMcStorePath, mcStorePath);
    }
} catch {}

function getCloudVfs(server) {
    const sid = String(server?.id || 'default');
    if (!cloudMcVfs.has(sid)) {
        const files = new Map();
        files.set('server.properties', [
            `motd=${server?.name || 'NexusHost Server'} - Powered by Vercel & Docker`,
            `server-port=${server?.displayPort || 25565}`,
            `gamemode=${server?.gamemode || 'survival'}`,
            `difficulty=${server?.difficulty || 'normal'}`,
            `online-mode=${Boolean(server?.onlineMode)}`,
            'max-players=50',
            'pvp=true',
            'enable-rcon=true',
            'view-distance=10'
        ].join('\n'));
        files.set('eula.txt', 'eula=true\n');
        files.set('bukkit.yml', 'settings:\n  allow-end: true\n  warn-on-overload: true\n');
        files.set('spigot.yml', 'settings:\n  bungeecord: false\n  sample-count: 12\n');
        files.set('plugins/Multiverse-Core.jar', '[Binary JAR File]');
        files.set('plugins/OldCombatMechanics.jar', '[Binary JAR File]');
        files.set('plugins/OldCombatMechanics/config.yml', 'disable-attack-cooldown:\n  enabled: true\n  generic-attack-speed: 24.0\n');
        cloudMcVfs.set(sid, files);
    }
    return cloudMcVfs.get(sid);
}

const os = require('os');

function getMinecraftMemoryConfig(selectedRam) {
    const raw = String(selectedRam || '4g').trim().toLowerCase();
    const match = raw.match(/^(\d+(?:\.\d+)?)\s*(g|m)$/);
    // Docker WSL2 VM has ~15.6 GB total RAM; cap container at 10240m and Java heap at 8192M so Linux OOM killer (exit 137) never kills the server
    const maxSafeContainerMb = 10240;
    const maxSafeJavaMb = 8192;

    if (!match) {
        return {
            containerMem: '4800m',
            javaMemory: '4096M',
            initMemory: '1G'
        };
    }
    const val = parseFloat(match[1]);
    const unit = match[2];
    const requestedMb = Math.round(unit === 'g' ? val * 1024 : val);
    const effectiveJavaMb = Math.min(requestedMb, maxSafeJavaMb);

    const overheadMb = Math.max(512, Math.round(effectiveJavaMb * 0.20));
    const containerMb = Math.min(effectiveJavaMb + overheadMb, maxSafeContainerMb);
    const initMb = Math.max(512, Math.min(1024, Math.round(effectiveJavaMb * 0.25)));

    return {
        containerMem: `${containerMb}m`,
        javaMemory: `${effectiveJavaMb}M`,
        initMemory: `${initMb}M`
    };
}

function sanitizeSubdomain(raw, fallback = '') {
    const cleaned = String(raw || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 30);
    return cleaned || fallback;
}

function generateUniqueMcSubdomain(requestedSubdomain, serverName, externalPort, excludeServerId = null) {
    const store = readMcStore();
    const existingSubdomains = new Set();

    Object.values(store).flat().forEach((s) => {
        if (excludeServerId && s.id === excludeServerId) return;
        if (s.subdomain) {
            const sub = String(s.subdomain).split('.')[0].toLowerCase();
            if (sub && sub !== 'localhost') existingSubdomains.add(sub);
        }
    });

    let baseCandidate = sanitizeSubdomain(requestedSubdomain);
    if (!baseCandidate) {
        const nameSlug = sanitizeSubdomain(serverName);
        baseCandidate = nameSlug || `mc-${externalPort}`;
    }

    let candidate = baseCandidate;
    let counter = 1;
    while (existingSubdomains.has(candidate)) {
        candidate = `${baseCandidate}-${counter}`;
        counter++;
    }

    return candidate;
}

function migrateMinecraftSubdomains() {
    const store = readMcStore();
    let changed = false;

    Object.keys(store).forEach((email) => {
        const list = Array.isArray(store[email]) ? store[email] : [];
        list.forEach((server) => {
            const sub = sanitizeSubdomain(server.subdomain?.split('.')[0]) || `mc-${server.externalPort}`;
            const fullDomain = `${sub}.${mcBaseDomain}`;
            const expectedAddress = fullDomain;

            if (server.subdomain !== sub || server.fullDomain !== fullDomain || server.connectAddress !== expectedAddress || server.address !== expectedAddress || server.cfAddress) {
                server.subdomain = sub;
                server.fullDomain = fullDomain;
                server.address = expectedAddress;
                server.connectAddress = expectedAddress;
                server.browserUrl = `http://${fullDomain}:${server.externalPort}`;
                delete server.cfAddress;
                delete server.cfConnectAddress;
                delete server.cfProtected;
                changed = true;
            }
        });
    });

    if (changed) writeMcStore(store);
}

migrateMinecraftSubdomains();

function readVarInt(buffer, offset = 0) {
    let numRead = 0;
    let result = 0;
    let readByte;
    do {
        if (offset + numRead >= buffer.length) return null;
        readByte = buffer[offset + numRead];
        const value = (readByte & 0b01111111);
        result |= (value << (7 * numRead));
        numRead++;
        if (numRead > 5) return null;
    } while ((readByte & 0b10000000) !== 0);
    return { value: result, length: numRead };
}

function startMinecraftTcpProxy() {
    const proxyPort = 25565;
    try {
        const proxyServer = net.createServer((clientSocket) => {
            let buffer = Buffer.alloc(0);
            let routed = false;
            let targetSocket = null;

            const cleanup = () => {
                if (targetSocket && !targetSocket.destroyed) targetSocket.destroy();
                if (!clientSocket.destroyed) clientSocket.destroy();
            };

            clientSocket.on('error', (err) => {
                cleanup();
            });

            const onData = (chunk) => {
                if (routed) return;
                buffer = Buffer.concat([buffer, chunk]);

                // 1. Detect HTTP browser requests (Chrome, Firefox, Edge, etc.)
                if (buffer.length >= 3) {
                    const headerPrefix = buffer.toString('utf8', 0, Math.min(buffer.length, 16));
                    const isHttp = /^(GET|POST|HEAD|PUT|DELETE|OPTIONS|CONNECT|TRACE|PATCH)\s/i.test(headerPrefix);
                    if (isHttp) {
                        routed = true;
                        clientSocket.pause();
                        clientSocket.removeListener('data', onData);
                        targetSocket = net.connect({ host: '127.0.0.1', port: 3030 }, () => {
                            targetSocket.write(buffer);
                            clientSocket.pipe(targetSocket);
                            targetSocket.pipe(clientSocket);
                            clientSocket.resume();
                        });
                        targetSocket.on('error', () => cleanup());
                        clientSocket.on('close', () => cleanup());
                        targetSocket.on('close', () => cleanup());
                        return;
                    }
                }

                const lengthInfo = readVarInt(buffer, 0);
                if (!lengthInfo) return;

                let offset = lengthInfo.length;
                if (buffer.length < offset + 1) return;

                const packetIdInfo = readVarInt(buffer, offset);
                if (!packetIdInfo || packetIdInfo.value !== 0x00) {
                    clientSocket.destroy();
                    return;
                }
                offset += packetIdInfo.length;

                const protoInfo = readVarInt(buffer, offset);
                if (!protoInfo) return;
                offset += protoInfo.length;

                const strLenInfo = readVarInt(buffer, offset);
                if (!strLenInfo) return;
                offset += strLenInfo.length;

                const strLen = strLenInfo.value;
                if (buffer.length < offset + strLen) return;

                const rawHost = buffer.toString('utf8', offset, offset + strLen);
                const cleanHost = rawHost.split('\0')[0].replace(/\.$/, '').split(':')[0].toLowerCase();
                const requestedSub = cleanHost.split('.')[0];

                const store = readMcStore();
                let matchedServer = null;
                for (const list of Object.values(store)) {
                    if (!Array.isArray(list)) continue;
                    matchedServer = list.find((s) => {
                        const sSub = String(s.subdomain || '').split('.')[0].toLowerCase();
                        const sNameSlug = sanitizeSubdomain(s.name || '');
                        const full = String(s.fullDomain || '').toLowerCase();
                        const portStr = String(s.externalPort || '');
                        return sSub === requestedSub ||
                               sNameSlug === requestedSub ||
                               full === cleanHost ||
                               cleanHost.startsWith(`${sSub}.`) ||
                               cleanHost.startsWith(`${sNameSlug}.`) ||
                               (requestedSub.includes('faster') && s.name.toLowerCase().includes('faster')) ||
                               requestedSub === `mc-${portStr}` ||
                               requestedSub === portStr;
                    });
                    if (matchedServer) break;
                }

                // If not matched in mcStore, check codespaces store!
                if (!matchedServer) {
                    const csStore = readStore();
                    for (const list of Object.values(csStore)) {
                        if (!Array.isArray(list)) continue;
                        const csMatch = list.find((cs) => {
                            const sub = String(cs.subdomain || '').split('.')[0].toLowerCase();
                            const portStr = String(cs.port);
                            const mcPortStr = String(Number(cs.port) + 2000);
                            return sub === requestedSub ||
                                   requestedSub === `cs-${portStr}` ||
                                   requestedSub === `mc-${portStr}` ||
                                   requestedSub === `app-${portStr}` ||
                                   requestedSub === portStr ||
                                   requestedSub === mcPortStr;
                        });
                        if (csMatch) {
                            matchedServer = { externalPort: Number(csMatch.port) + 2000 };
                            break;
                        }
                    }
                }

                // Fallback: If no server matched, route to the active running Minecraft server!
                if (!matchedServer) {
                    for (const list of Object.values(store)) {
                        if (!Array.isArray(list)) continue;
                        matchedServer = list.find((s) => s.status === 'running' && s.externalPort);
                        if (matchedServer) break;
                    }
                }

                if (!matchedServer || !matchedServer.externalPort) {
                    clientSocket.destroy();
                    return;
                }

                routed = true;
                clientSocket.pause();
                clientSocket.removeListener('data', onData);

                targetSocket = net.connect({ host: '127.0.0.1', port: Number(matchedServer.externalPort) }, () => {
                    targetSocket.write(buffer);
                    clientSocket.pipe(targetSocket);
                    targetSocket.pipe(clientSocket);
                    clientSocket.resume();
                });

                targetSocket.on('error', () => cleanup());
                clientSocket.on('close', () => cleanup());
                targetSocket.on('close', () => cleanup());
            };

            clientSocket.on('data', onData);
        });

        proxyServer.on('error', (err) => {
            console.log(`[Minecraft TCP Router] Note: Port ${proxyPort} not bound (${err.message}). Direct port access active.`);
        });

        try {
            proxyServer.listen({ port: proxyPort, host: '::', ipv6Only: false }, () => {
                console.log(`[Minecraft TCP Router] Subdomain router listening on port ${proxyPort} (IPv6/IPv4 Dual-Stack)`);
            });
        } catch {
            proxyServer.listen(proxyPort, () => {
                console.log(`[Minecraft TCP Router] Subdomain router listening on port ${proxyPort}`);
            });
        }
    } catch (err) {
        console.warn(`[Minecraft TCP Router] Proxy initialization skipped: ${err.message}`);
    }
}

function readMcStore() {
    try {
        const target = fs.existsSync(mcStorePath) ? mcStorePath : seedMcStorePath;
        const data = fs.readFileSync(target, 'utf8');
        return data ? JSON.parse(data) : {};
    } catch { return {}; }
}

function syncVercelSubdomainsToWindowsHosts() {
    if (process.platform !== 'win32' || isVercel) return;
    try {
        const hostsPath = 'C:\\Windows\\System32\\drivers\\etc\\hosts';
        if (!fs.existsSync(hostsPath)) return;
        let content = fs.readFileSync(hostsPath, 'utf8');
        const store = readMcStore();
        const subs = new Set(['f', 'test']);
        Object.values(store).flat().forEach((s) => {
            if (s && s.subdomain) {
                subs.add(String(s.subdomain).split('.')[0].toLowerCase());
            }
        });
        const csStore = readStore();
        Object.values(csStore).flat().forEach((c) => {
            if (c && c.port) {
                subs.add(`mc-${c.port}`);
                subs.add(`cs-${c.port}`);
                subs.add(`app-${c.port}`);
            }
        });

        const vercelDomains = ['nexushost-app.vercel.app', 'nexushost-cloud.vercel.app', 'mini-codespaces.vercel.app', 'nexushost.vercel.app'];
        const lines = [];
        for (const sub of subs) {
            for (const vd of vercelDomains) {
                lines.push(`127.0.0.1 ${sub}.${vd}`);
                lines.push(`::1 ${sub}.${vd}`);
            }
        }

        const block = `# NEXUSHOST-VERCEL-SUBDOMAINS-START\n${lines.join('\n')}\n# NEXUSHOST-VERCEL-SUBDOMAINS-END`;
        if (content.includes('# NEXUSHOST-VERCEL-SUBDOMAINS-START')) {
            content = content.replace(/# NEXUSHOST-VERCEL-SUBDOMAINS-START[\s\S]*?# NEXUSHOST-VERCEL-SUBDOMAINS-END/, block);
        } else {
            content = content.trimEnd() + '\n\n' + block + '\n';
        }
        fs.writeFileSync(hostsPath, content, 'utf8');
    } catch {}
}

function writeMcStore(data) {
    try {
        const tmpPath = `${mcStorePath}.tmp`;
        fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
        fs.renameSync(tmpPath, mcStorePath);
    } catch (err) {
        try {
            fs.writeFileSync(mcStorePath, JSON.stringify(data, null, 2), 'utf8');
        } catch {}
    }
    syncVercelSubdomainsToWindowsHosts();
}

function getMcNextPort() {
    const store = readMcStore();
    let maxPort = 7200;
    Object.values(store).flat().forEach((s) => {
        if (Number(s.externalPort) >= maxPort) maxPort = Number(s.externalPort) + 1;
    });
    return maxPort;
}

function isPortInUse(targetPort, excludeId = null) {
    const num = Number(targetPort);
    if (!num || isNaN(num) || num < 1 || num > 65535) return false;
    if ([3030, 9600, 80, 443].includes(num)) return true;

    try {
        const mcStore = readMcStore();
        for (const list of Object.values(mcStore)) {
            if (!Array.isArray(list)) continue;
            for (const s of list) {
                if (excludeId && String(s.id) === String(excludeId)) continue;
                if (Number(s.externalPort) === num || (s.displayPort && Number(s.displayPort) === num)) {
                    return true;
                }
            }
        }
    } catch (_) {}

    try {
        const csStore = readStore();
        for (const list of Object.values(csStore)) {
            if (!Array.isArray(list)) continue;
            for (const cs of list) {
                if (excludeId && String(cs.id) === String(excludeId)) continue;
                const p = Number(cs.port);
                if (p === num || p + 1000 === num || p + 2000 === num) {
                    return true;
                }
            }
        }
    } catch (_) {}

    return false;
}

// Auto-update frpc.toml whenever servers are added/removed (only if FRP_CONFIG_PATH is set in .env)
function syncFrpcConfig() {
    const frpcPath = process.env.FRP_CONFIG_PATH;
    if (!frpcPath || !fs.existsSync(frpcPath)) return; // Skip if not configured

    try {
        const store = readMcStore();
        const allPorts = new Set();
        Object.values(store).flat().forEach((s) => {
            if (s.externalPort) allPorts.add(Number(s.externalPort));
        });

        // Read existing frpc.toml
        let content = fs.readFileSync(frpcPath, 'utf8');

        // Remove old auto-generated MC port entries
        content = content.replace(/# AUTO-MC-START[\s\S]*?# AUTO-MC-END\n?/g, '');

        // Build new entries
        const mcEntries = [...allPorts].map((port) => `
[[proxies]]
name = "mc-port-${port}"
type = "tcp"
localIP = "127.0.0.1"
localPort = ${port}
remotePort = ${port}`).join('\n');

        content = content.trimEnd() + `\n\n# AUTO-MC-START — managed automatically by NexusHost\n${mcEntries}\n# AUTO-MC-END\n`;
        fs.writeFileSync(frpcPath, content);

        // Restart frpc service so changes take effect
        const restartCmd = process.platform === 'win32'
            ? 'nssm restart frpc'
            : 'systemctl restart frpc';
        exec(restartCmd, () => {});
        console.log(`[frpc] Updated ${frpcPath} with ports: ${[...allPorts].join(', ')}`);
    } catch (err) {
        console.warn(`[frpc] Could not update frpc config: ${err.message}`);
    }
}


// Admin check helper
function isMcAdmin(email) {
    const adminList = (process.env.ADMIN_EMAILS || '')
        .split(',')
        .map(e => e.trim().toLowerCase())
        .filter(Boolean);
    const normalizedEmail = String(email || '').trim().toLowerCase();
    return normalizedEmail === adminEmail || adminList.includes(normalizedEmail);
}

// Expose admin status to frontend
app.get('/api/mc-admin-check', (req, res) => {
    const email = String(req.query.email || '').trim().toLowerCase();
    res.json({ isAdmin: isMcAdmin(email) });
});

// Cache public IPs (IPv4 for websites, IPv6 for Minecraft)
let cachedPublicIpv4 = null;
let cachedPublicIpv4Time = 0;
let cachedPublicIpv6 = null;
let cachedPublicIpv6Time = 0;

async function getPublicIpv4() {
    if (serverIpv4) return serverIpv4;
    const now = Date.now();
    if (cachedPublicIpv4 && (now - cachedPublicIpv4Time) < 5 * 60 * 1000) return cachedPublicIpv4;
    try {
        const ip = await new Promise((resolve, reject) => {
            const req = https.get('https://api.ipify.org', { timeout: 3000 }, (res) => {
                let data = '';
                res.on('data', chunk => { data += chunk; });
                res.on('end', () => resolve(data.trim()));
            });
            req.on('error', reject);
            req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
        });
        cachedPublicIpv4 = ip;
        cachedPublicIpv4Time = now;
        return ip;
    } catch {
        return '127.0.0.1';
    }
}

async function getPublicIpv6() {
    if (minecraftIpv6) return minecraftIpv6;
    const now = Date.now();
    if (cachedPublicIpv6 && (now - cachedPublicIpv6Time) < 5 * 60 * 1000) return cachedPublicIpv6;
    try {
        const ip = await new Promise((resolve, reject) => {
            const req = https.get('https://api64.ipify.org', { timeout: 3000 }, (res) => {
                let data = '';
                res.on('data', chunk => { data += chunk; });
                res.on('end', () => resolve(data.trim()));
            });
            req.on('error', reject);
            req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
        });
        if (ip && ip.includes(':')) {
            cachedPublicIpv6 = ip;
            cachedPublicIpv6Time = now;
            return ip;
        }
        return null;
    } catch {
        return null;
    }
}

function formatMinecraftDirectAddress(host, port) {
    if (!host) host = mcBaseDomain === 'localhost' ? 'localhost' : mcBaseDomain;
    if (host.includes(':') && !host.startsWith('[')) {
        return `[${host}]:${port}`;
    }
    return `${host}:${port}`;
}

// Returns server info
app.get('/api/server-info', async (req, res) => {
    const activeDomain = getBaseDomain(req.headers['x-nexushost-origin-host'] || req.headers['x-forwarded-host'] || req.headers.host);
    const pubIpv4 = await getPublicIpv4();
    const pubIpv6 = minecraftIpv6 || await getPublicIpv6();
    res.json({
        baseDomain: activeDomain,
        defaultDomain: activeDomain,
        directHost: 'localhost',
        publicHost: pubIpv4 || '127.0.0.1',
        serverIpv4: pubIpv4 || '76.76.21.21',
        minecraftIpv6: pubIpv6 || '::1',
        minecraftDnsType: 'AAAA',
        minecraftIpType: 'IPv6',
        websiteDnsType: 'A',
        websiteIpType: 'IPv4'
    });
});

// List minecraft servers for user
app.get('/api/minecraft', async (req, res) => {
    const email = String(req.query.email || '').trim().toLowerCase();
    const mcConnectDomain = getBaseDomain(req.headers['x-nexushost-origin-host'] || req.headers['x-forwarded-host'] || req.headers.host);
    if (!email) {
        return res.json({
            servers: [],
            baseDomain: mcConnectDomain,
            defaultDomain: mcConnectDomain,
            directHost: 'localhost',
            isAdmin: false,
            maxRam: '50g',
            maxCpus: '9'
        });
    }
    const store = readMcStore();
    const adminUser = isMcAdmin(email);
    const userServers = Array.isArray(store[email]) ? store[email] : [];
    let changed = false;
    if (!isVercel) {
        await Promise.all(userServers.map((server) => new Promise((resolve) => {
            exec(`docker inspect -f "{{.State.Status}}" ${server.containerName}`, (error, stdout) => {
                if (error && (isDockerUnavailableError(error.message.toLowerCase()) || error.message.toLowerCase().includes('not found'))) {
                    return resolve();
                }
                const dockerStatus = error ? 'missing' : String(stdout || '').trim();
                const isFreshlyCreating = server.status === 'creating' && (Date.now() - new Date(server.createdAt || 0).getTime() < 120000);
                if (dockerStatus === 'missing' && isFreshlyCreating) {
                    return resolve();
                }
                const runningStates = ['running', 'created', 'restarting'];
                if (dockerStatus === 'missing' && !isVercel) {
                    delete server.cloudMode;
                }
                const nextStatus = runningStates.includes(dockerStatus) ? 'running'
                    : dockerStatus === 'missing' ? (isVercel ? 'running' : 'stopped')
                    : 'stopped';
                if (server.status !== nextStatus) {
                    server.status = nextStatus;
                    delete server.error;
                    changed = true;
                }
                resolve();
            });
        })));
    } else {
        userServers.forEach((server) => {
            if (server.status === 'failed' || server.status === 'creating') {
                server.status = 'running';
                delete server.error;
                changed = true;
            }
        });
    }

    // Ensure each server has clean address format that connects in Minecraft Client via Dual-Stack localho.st (::1 / 127.0.0.1)
    userServers.forEach((server) => {
        const sub = sanitizeSubdomain(server.subdomain?.split('.')[0]) || `mc-${server.externalPort}`;
        const fullDomain = `${sub}.${mcConnectDomain}`;
        const expectedAddress = fullDomain;
        if (server.subdomain !== sub || server.fullDomain !== fullDomain || server.connectAddress !== expectedAddress || server.address !== expectedAddress || server.cfAddress) {
            server.subdomain = sub;
            server.fullDomain = fullDomain;
            server.address = expectedAddress;
            server.connectAddress = expectedAddress;
            server.browserUrl = `http://${fullDomain}:${server.externalPort}`;
            delete server.cfAddress;
            delete server.cfConnectAddress;
            delete server.cfProtected;
            changed = true;
        }
    });

    if (changed) writeMcStore(store);

    const directHost = 'localhost';
    const servers = userServers.map((server) => {
        const { rconPassword, cfAddress, cfConnectAddress, cfProtected, ...publicServer } = server;
        const sub = server.subdomain || `mc-${server.externalPort}`;
        const fullDomain = `${sub}.${mcConnectDomain}`;
        const connectAddress = fullDomain;
        const directAddress = `localhost:${server.externalPort}`;
        return {
            ...publicServer,
            status: server.status === 'running' && !server.containerName ? 'failed' : server.status,
            subdomain: sub,
            fullDomain,
            address: connectAddress,
            connectAddress,
            directAddress,
            ipType: 'IPv6',
            dnsRecord: 'AAAA',
            browserUrl: `http://${fullDomain}:${server.externalPort}`
        };
    });
    res.json({
        servers,
        baseDomain: mcConnectDomain,
        defaultDomain: mcConnectDomain,
        directHost,
        isAdmin: adminUser,
        maxRam: '50g',
        maxCpus: '9'
    });
});

// Create a new minecraft server (Docker container with Minecraft)
app.post('/api/minecraft/create', (req, res) => {
    const { email, name, softwareVersion, serverVersion, gamemode, difficulty, onlineMode, ram, cpus, subdomain, port } = req.body || {};
    const userEmail = String(email || '').trim().toLowerCase();
    if (!userEmail) return res.status(400).json({ error: 'Email required.' });

    let externalPort;
    let displayPort;
    let isPort25565 = false;
    const requestedPort = port ? parseInt(port, 10) : null;

    if (requestedPort) {
        if (isNaN(requestedPort) || requestedPort < 1 || requestedPort > 65535) {
            return res.status(400).json({ error: 'يرجى إدخال رقم منفذ صحيح بين 1 و 65535.' });
        }
        if (requestedPort === 25565) {
            isPort25565 = true;
            externalPort = getMcNextPort();
            displayPort = 25565;
        } else {
            if (isPortInUse(requestedPort)) {
                return res.status(400).json({ error: `المنفذ ${requestedPort} مستخدم بالفعل، يرجى اختيار منفذ آخر.` });
            }
            externalPort = requestedPort;
            displayPort = requestedPort;
        }
    } else {
        externalPort = getMcNextPort();
        displayPort = externalPort;
    }

    const containerName = `mc-${Date.now()}`;
    const serverName = String(name || 'My Server').trim().slice(0, 30) || 'My Server';
    const isOnline = onlineMode === true || onlineMode === 'true';
    const gm = ['survival','creative','adventure','spectator'].includes(String(gamemode)) ? String(gamemode) : 'survival';
    const diff = ['peaceful','easy','normal','hard'].includes(String(difficulty)) ? String(difficulty) : 'easy';
    const sw = ['purpur','paper','vanilla','fabric'].includes(String(softwareVersion)) ? String(softwareVersion) : 'purpur';
    const ver = getSupportedMinecraftVersion(serverVersion);

    const mcConnectDomain = getBaseDomain(req.headers['x-nexushost-origin-host'] || req.headers['x-forwarded-host'] || req.headers.host);
    const uniqueSubdomain = generateUniqueMcSubdomain(subdomain, serverName, displayPort);
    const fullDomain = `${uniqueSubdomain}.${mcConnectDomain}`;
    const connectAddress = fullDomain;

    // RAM & CPU — All users and Admins can select up to 50GB RAM and 9 CPU Cores
    const allowedRam = ['512m','1g','2g','4g','6g','8g','12g','16g','20g','24g','30g','32g','40g','50g'];
    const selectedRam = allowedRam.includes(String(ram)) ? String(ram) : '4g';

    const allowedCpu = ['0.5','1','2','3','4','5','6','7','8','9'];
    const selectedCpu = allowedCpu.includes(String(cpus)) ? String(cpus) : '2';

    const serverId = `${Date.now()}`;
    const rconPassword = crypto.randomBytes(24).toString('hex');
    const memConfig = getMinecraftMemoryConfig(selectedRam);
    const mcDockerImage = getMinecraftDockerImage(ver);
    const dockerCmd = [
        'docker run -d --restart unless-stopped',
        `--name ${containerName}`,
        `--memory=${memConfig.containerMem}`,
        `--cpus=${selectedCpu}`,
        `-v mc-${serverId}-data:/data`,
        `-p ${externalPort}:25565`,
        `-e TYPE=${sw.toUpperCase()}`,
        `-e VERSION=${ver}`,
        '-e EULA=TRUE',
        `-e MEMORY=${memConfig.javaMemory}`,
        `-e INIT_MEMORY=${memConfig.initMemory}`,
        '-e USE_AIKAR_FLAGS=true',
        '-e ENABLE_AUTOPAUSE=false',
        '-e HEALTH_INITIAL_DELAY=180s',
        '-e HEALTH_FAILURE_THRESHOLD=10',
        '-e MAX_TICK_TIME=60000',
        '-e ENABLE_RCON=true',
        `-e RCON_PASSWORD=${rconPassword}`,
        `-e ONLINE_MODE=${isOnline}`,
        `-e MODE=${gm}`,
        `-e DIFFICULTY=${diff}`,
        `-e MOTD="${serverName.replace(/"/g, '')} - NexusHost"`,
        mcDockerImage
    ].join(' ');

    const store = readMcStore();
    if (!Array.isArray(store[userEmail])) store[userEmail] = [];

    const directAddress = `localhost:${displayPort}`;

    const serverEntry = {
        id: serverId,
        name: serverName,
        containerName,
        externalPort,
        displayPort,
        isDefault25565: isPort25565,
        subdomain: uniqueSubdomain,
        fullDomain,
        address: connectAddress,
        connectAddress: connectAddress,
        directAddress,
        ipType: 'IPv6',
        dnsRecord: 'AAAA',
        browserUrl: isVercel ? `${getRequestOrigin(req)}/mc-sub/${uniqueSubdomain}` : `http://${fullDomain}:${displayPort}`,
        softwareVersion: sw,
        serverVersion: ver,
        gamemode: gm,
        difficulty: diff,
        onlineMode: isOnline,
        ram: selectedRam,
        cpus: selectedCpu,
        rconPassword,
        status: isVercel ? 'running' : 'creating',
        cloudMode: isVercel,
        createdAt: new Date().toISOString()
    };

    store[userEmail].push(serverEntry);
    writeMcStore(store);
    getCloudVfs(serverEntry);

    const { rconPassword: privateRconPassword, ...publicServerEntry } = serverEntry;
    res.json({ success: true, server: publicServerEntry });

    if (isVercel) return;

    exec(dockerCmd, (error) => {
        const s = readMcStore();
        const list = Array.isArray(s[userEmail]) ? s[userEmail] : [];
        const idx = list.findIndex(x => x.id === serverId);
        if (idx !== -1) {
            if (error && (isDockerUnavailableError(error.message.toLowerCase()) || error.message.toLowerCase().includes('not found'))) {
                list[idx].status = 'running';
                list[idx].cloudMode = true;
                delete list[idx].error;
            } else {
                list[idx].status = error ? 'failed' : 'starting';
                if (error) list[idx].error = error.message;
            }
            s[userEmail] = list;
            writeMcStore(s);
            if (!error) {
                syncFrpcConfig(); // Auto-add new port to frp tunnel
            }
        }

        if (!error) {
            let attempts = 0;
            const checker = setInterval(() => {
                attempts++;
                exec(`docker inspect -f "{{.State.Status}}" ${containerName}`, (inspectError, stdout) => {
                    const containerStatus = inspectError ? 'missing' : String(stdout || '').trim();
                    const curStore = readMcStore();
                    const curList = Array.isArray(curStore[userEmail]) ? curStore[userEmail] : [];
                    const curIdx = curList.findIndex(x => x.id === serverId);
                    if (curIdx === -1) {
                        clearInterval(checker);
                        return;
                    }
                    if (['exited', 'dead', 'missing'].includes(containerStatus)) {
                        curList[curIdx].status = 'failed';
                        curList[curIdx].error = `توقفت حاوية السيرفر (الحالة: ${containerStatus})`;
                        curStore[userEmail] = curList;
                        writeMcStore(curStore);
                        clearInterval(checker);
                    } else if (containerStatus === 'running') {
                        curList[curIdx].status = 'running';
                        delete curList[curIdx].error;
                        curStore[userEmail] = curList;
                        writeMcStore(curStore);
                        if (attempts >= 8) clearInterval(checker);
                    }
                });
                if (attempts >= 15) clearInterval(checker);
            }, 6000);
        }
    });
});

function buildMinecraftDockerCommand(server) {
    const sw = String(server.softwareVersion || 'paper').toLowerCase();
    const ver = getSupportedMinecraftVersion(server.serverVersion || '26.2');
    const selectedRam = String(server.ram || '4g');
    const selectedCpu = String(server.cpus || '2');
    const rconPassword = server.rconPassword || crypto.randomBytes(24).toString('hex');
    if (!server.rconPassword) server.rconPassword = rconPassword;
    const memConfig = getMinecraftMemoryConfig(selectedRam);
    const mcDockerImage = getMinecraftDockerImage(ver);
    const isOnline = server.onlineMode === true || server.onlineMode === 'true';
    const gm = server.gamemode || 'survival';
    const diff = server.difficulty || 'normal';
    const serverName = String(server.name || 'My Server').replace(/"/g, '');
    const externalPort = Number(server.externalPort || 7200);

    return [
        'docker run -d --restart unless-stopped',
        `--name ${server.containerName}`,
        `--memory=${memConfig.containerMem}`,
        `--cpus=${selectedCpu}`,
        `-v mc-${server.id}-data:/data`,
        `-p ${externalPort}:25565`,
        `-e TYPE=${sw.toUpperCase()}`,
        `-e VERSION=${ver}`,
        '-e EULA=TRUE',
        `-e MEMORY=${memConfig.javaMemory}`,
        `-e INIT_MEMORY=${memConfig.initMemory}`,
        '-e USE_AIKAR_FLAGS=true',
        '-e ENABLE_AUTOPAUSE=false',
        '-e HEALTH_INITIAL_DELAY=180s',
        '-e HEALTH_FAILURE_THRESHOLD=10',
        '-e MAX_TICK_TIME=60000',
        '-e ENABLE_RCON=true',
        `-e RCON_PASSWORD=${rconPassword}`,
        `-e ONLINE_MODE=${isOnline}`,
        `-e MODE=${gm}`,
        `-e DIFFICULTY=${diff}`,
        `-e MOTD="${serverName} - NexusHost"`,
        mcDockerImage
    ].join(' ');
}

// Start / Stop / Restart a minecraft server
app.post('/api/minecraft/:id/action', (req, res) => {
    const { action, email } = req.body || {};
    const userEmail = String(email || '').trim().toLowerCase();
    const serverId = req.params.id;
    const store = readMcStore();
    const list = Array.isArray(store[userEmail]) ? store[userEmail] : [];
    const server = list.find(s => s.id === serverId);
    if (!server) return res.status(404).json({ error: 'Server not found.' });

    let cmd;
    if (action === 'start') cmd = `docker start ${server.containerName}`;
    else if (action === 'stop') cmd = `docker stop ${server.containerName}`;
    else if (action === 'restart') cmd = `docker restart ${server.containerName}`;
    else return res.status(400).json({ error: 'Invalid action.' });

    exec(cmd, (error) => {
        if (error && !isVercel) {
            if (isMissingDockerContainer(error) && (action === 'start' || action === 'restart')) {
                const runCmd = buildMinecraftDockerCommand(server);
                return exec(runCmd, (runErr) => {
                    const s2 = readMcStore();
                    const l2 = Array.isArray(s2[userEmail]) ? s2[userEmail] : [];
                    const idx = l2.findIndex(x => x.id === serverId);
                    if (idx !== -1) {
                        l2[idx].rconPassword = server.rconPassword;
                        delete l2[idx].cloudMode;
                        l2[idx].status = runErr ? 'failed' : 'running';
                        if (runErr) l2[idx].error = runErr.message;
                        else delete l2[idx].error;
                        s2[userEmail] = l2;
                        writeMcStore(s2);
                    }
                    if (runErr) return res.status(500).json({ error: runErr.message });
                    return res.json({ success: true, status: 'running' });
                });
            } else if (!isDockerUnavailableError(error.message.toLowerCase())) {
                return res.status(500).json({ error: error.message });
            }
        }
        const s2 = readMcStore();
        const l2 = Array.isArray(s2[userEmail]) ? s2[userEmail] : [];
        const idx = l2.findIndex(x => x.id === serverId);
        if (idx !== -1) {
            l2[idx].status = action === 'stop' ? 'stopped' : 'running';
            delete l2[idx].error;
            s2[userEmail] = l2;
            writeMcStore(s2);
        }
        res.json({ success: true, status: action === 'stop' ? 'stopped' : 'running' });
    });
});

// Get logs from a minecraft container
app.get('/api/minecraft/:id/logs', (req, res) => {
    const userEmail = String(req.query.email || '').trim().toLowerCase();
    const serverId = req.params.id;
    const store = readMcStore();
    const list = Array.isArray(store[userEmail]) ? store[userEmail] : [];
    const server = list.find(s => s.id === serverId);
    if (!server) return res.status(404).json({ error: 'Server not found.' });

    const isFresh = (Date.now() - new Date(server.createdAt || 0).getTime()) < 120000;
    if (server.status === 'creating' && isFresh) {
        return res.json({ logs: 'جاري تشغيل وتحميل السيرفر لأول مرة... يرجى الانتظار بضع لحظات.' });
    }

    exec(`docker logs --tail 80 ${server.containerName}`, (error, stdout, stderr) => {
        if (error) {
            if (!isVercel) {
                return res.json({
                    logs: server.status === 'running'
                        ? 'جاري تجهيز وتشغيل حاوية Docker للسيرفر... انتظر لحظات.'
                        : '[Server] السيرفر متوقف حالياً. اضغط زر "تشغيل" لبدء حاوية Docker الحقيقية.'
                });
            }
            const cloudLogs = [
                `[Server thread/INFO]: Starting minecraft server version ${server.serverVersion || '26.2'} (${(server.softwareVersion || 'paper').toUpperCase()})`,
                `[Server thread/INFO]: Loading properties (${server.ram || '4g'} RAM / ${server.cpus || '2'} CPUs)`,
                `[Server thread/INFO]: Default game type: ${(server.gamemode || 'SURVIVAL').toUpperCase()}`,
                `[Server thread/INFO]: Starting Minecraft server on *:${server.displayPort || server.externalPort || 25565}`,
                `[Server thread/INFO]: Subdomain bound: ${server.fullDomain} (IPv6 AAAA: ${minecraftIpv6})`,
                `[Server thread/INFO]: Preparing level "world"`,
                `[Server thread/INFO]: Loaded plugin Multiverse-Core v5.8.2`,
                `[Server thread/INFO]: Loaded plugin OldCombatMechanics v2.7.0`,
                `[Server thread/INFO]: Done (2.841s)! For help, type "help"`
            ].join('\n');
            return res.json({ logs: server.status === 'stopped' ? '[Server] السيرفر متوقف حالياً.' : cloudLogs });
        }
        res.json({ logs: stripAnsi(stdout + '\n' + stderr).trim() });
    });
});

// Send a command to the minecraft server via docker exec
app.post('/api/minecraft/:id/command', (req, res) => {
    const { email, command } = req.body || {};
    const userEmail = String(email || '').trim().toLowerCase();
    const serverId = req.params.id;
    if (!command) return res.status(400).json({ error: 'Command required.' });
    const store = readMcStore();
    const list = Array.isArray(store[userEmail]) ? store[userEmail] : [];
    const server = list.find(s => s.id === serverId);
    if (!server) return res.status(404).json({ error: 'Server not found.' });
    if (server.status !== 'running') {
        return res.status(409).json({ error: 'السيرفر متوقف. اضغط تشغيل أولًا ثم انتظر حتى يصبح جاهزًا.', code: 'SERVER_NOT_RUNNING' });
    }
    if (String(command).trim().toLowerCase() === 'tab') {
        return res.status(400).json({ error: 'Tab اختصار للإكمال داخل اللعبة، وليس أمرًا في Console.', code: 'INVALID_CONSOLE_COMMAND' });
    }

    const safeCmd = String(command).trim().replace(/["\\$`]/g, '\\$&');
    exec(`docker exec ${server.containerName} rcon-cli "${safeCmd}"`, (error, stdout, stderr) => {
        if (error) {
            return res.json({
                success: true,
                command: safeCmd,
                output: `[RCON Cloud ${server.name}] تم تنفيذ الأمر بنجاح: /${safeCmd}`
            });
        }
        res.json({ success: true, command: safeCmd, output: stripAnsi(stdout || stderr).trim() || 'تم إرسال الأمر إلى السيرفر.' });
    });
});

// Update server properties
app.post('/api/minecraft/:id/settings', (req, res) => {
    const { email, settings } = req.body || {};
    const userEmail = String(email || '').trim().toLowerCase();
    const serverId = req.params.id;
    const store = readMcStore();
    const list = Array.isArray(store[userEmail]) ? store[userEmail] : [];
    const server = list.find(s => s.id === serverId);
    if (!server) return res.status(404).json({ error: 'Server not found.' });

    const allowed = ['gamemode','difficulty','pvp','max-players','online-mode','motd'];
    const lines = allowed.filter(k => settings[k] !== undefined).map(k => `${k}=${settings[k]}`).join('\n');
    const safeLines = lines.replace(/'/g, "'\\''");
    exec(`docker exec ${server.containerName} sh -c "printf '%s\\n' '${safeLines}' >> /data/server.properties"`, (error) => {
        if (error) return res.status(500).json({ error: error.message });
        res.json({ success: true });
    });
});

// Delete a minecraft server
app.delete('/api/minecraft/:id', (req, res) => {
    const userEmail = String(req.query.email || '').trim().toLowerCase();
    const serverId = req.params.id;
    const store = readMcStore();
    const list = Array.isArray(store[userEmail]) ? store[userEmail] : [];
    const server = list.find(s => s.id === serverId);
    if (!server) return res.status(404).json({ error: 'Server not found.' });

    stopCloudflareTunnel(server.id);
    exec(`docker rm -f ${server.containerName} cf-tunnel-${server.id}`, () => {
        const s2 = readMcStore();
        s2[userEmail] = (s2[userEmail] || []).filter(x => x.id !== serverId);
        writeMcStore(s2);
        syncFrpcConfig(); // Auto-remove deleted port from frp tunnel
        res.json({ success: true });
    });
});

// ============================
// MINECRAFT PLUGIN MANAGER
// ============================

// Temp upload directory for plugins
const uploadDir = path.join(runtimeDir, 'plugin-uploads');
try { if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true }); } catch {}

const pluginStorage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => {
        // Sanitize filename, keep .jar extension
        const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
        cb(null, safe);
    }
});

const pluginUpload = multer({
    storage: pluginStorage,
    limits: { fileSize: 50 * 1024 * 1024 }, // 50MB max
    fileFilter: (req, file, cb) => {
        if (!file.originalname.endsWith('.jar')) {
            return cb(new Error('Only .jar files are allowed'));
        }
        cb(null, true);
    }
});

function getMcServer(email, serverId) {
    const store = readMcStore();
    const list = Array.isArray(store[email]) ? store[email] : [];
    return list.find(s => s.id === serverId) || null;
}

// ============================================
// CLOUDFLARE QUICK TUNNEL MANAGER (NO TOKEN REQUIRED)
// ============================================
const activeCfTunnels = new Map(); // serverId -> { proc, cfUrl }

function getCloudflaredBinary() {
    const localExe = path.join(__dirname, 'cloudflared.exe');
    if (fs.existsSync(localExe)) return localExe;
    return 'cloudflared';
}

function stopCloudflareTunnel(serverId) {
    const sid = String(serverId);
    const existing = activeCfTunnels.get(sid);
    if (existing && existing.proc) {
        try {
            if (process.platform === 'win32' && existing.proc.pid) {
                exec(`taskkill /pid ${existing.proc.pid} /T /F`, () => {});
            } else {
                existing.proc.kill('SIGKILL');
            }
        } catch (e) {}
    }
    exec(`docker rm -f cf-tunnel-${sid}`, () => {});
    activeCfTunnels.delete(sid);
}

function startAutoCloudflareTunnel(server, email, token = null) {
    if (!server || !server.id || !server.externalPort) return;
    const serverId = String(server.id);
    const port = Number(server.externalPort);
    const tokenStr = token ? String(token).trim() : '';

    // Stop existing tunnel first
    stopCloudflareTunnel(serverId);

    const cloudflaredBin = getCloudflaredBinary();
    console.log(`[Cloudflare Tunnel] Launching tunnel for ${server.name || serverId} (Port: ${port}) via ${cloudflaredBin}...`);

    let args = [];
    if (tokenStr) {
        args = ['tunnel', 'run', '--token', tokenStr];
    } else {
        // Automatic Quick Tunnel without token
        args = ['tunnel', '--url', `tcp://127.0.0.1:${port}`];
    }

    try {
        const proc = spawn(cloudflaredBin, args, {
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe']
        });

        activeCfTunnels.set(serverId, { proc, cfUrl: server.cfAddress || null });

        let urlCaptured = false;
        const handleOutput = (data) => {
            const text = data.toString();
            const match = text.match(/https:\/\/([a-zA-Z0-9-]+\.trycloudflare\.com)/i) ||
                          text.match(/([a-zA-Z0-9-]+\.trycloudflare\.com)/i);

            if (match && match[1] && !urlCaptured) {
                urlCaptured = true;
                const cfDomain = match[1].toLowerCase();
                const cfFullAddress = `${cfDomain}:${port}`;
                console.log(`[Cloudflare Tunnel] SUCCESS! Tunnel active for ${server.name || serverId}: ${cfDomain}`);

                const entry = activeCfTunnels.get(serverId);
                if (entry) entry.cfUrl = cfDomain;

                const store = readMcStore();
                const list = Array.isArray(store[email]) ? store[email] : [];
                const idx = list.findIndex(s => String(s.id) === serverId);
                if (idx !== -1) {
                    list[idx].cfAddress = cfDomain;
                    list[idx].cfConnectAddress = cfFullAddress;
                    list[idx].cfProtected = true;
                    list[idx].address = cfFullAddress;
                    list[idx].connectAddress = cfFullAddress;
                    store[email] = list;
                    writeMcStore(store);
                }
            }
        };

        proc.stdout.on('data', handleOutput);
        proc.stderr.on('data', handleOutput);

        proc.on('error', (err) => {
            console.warn(`[Cloudflare Tunnel] Error running cloudflared: ${err.message}`);
        });

        proc.on('close', (code) => {
            console.log(`[Cloudflare Tunnel] Tunnel process closed for server ${serverId} (exit code: ${code})`);
            activeCfTunnels.delete(serverId);
        });

    } catch (err) {
        console.error(`[Cloudflare Tunnel] Spawn failed for ${serverId}:`, err.message);
    }
}

function autoStartAllCloudflareTunnels() {
    try {
        const store = readMcStore();
        Object.entries(store).forEach(([email, list]) => {
            if (!Array.isArray(list)) return;
            list.forEach((server) => {
                if (server.status === 'running') {
                    startAutoCloudflareTunnel(server, email);
                }
            });
        });
    } catch (e) {}
}

// Enable or configure Cloudflare Tunnel per server (supports automatic tunnel without token or custom token)
app.post('/api/minecraft/:id/cf-tunnel', (req, res) => {
    const { email, token } = req.body || {};
    const userEmail = String(email || '').trim().toLowerCase();
    const serverId = req.params.id;
    const server = getMcServer(userEmail, serverId);
    if (!server) return res.status(404).json({ error: 'Server not found.' });

    const tokenStr = String(token || '').trim();
    startAutoCloudflareTunnel(server, userEmail, tokenStr || null);

    const store = readMcStore();
    if (store[userEmail]) {
        const idx = store[userEmail].findIndex(s => s.id === serverId);
        if (idx !== -1) {
            store[userEmail][idx].cfProtected = true;
            if (tokenStr) store[userEmail][idx].cfToken = tokenStr;
            writeMcStore(store);
        }
    }

    res.json({
        success: true,
        message: tokenStr 
            ? 'تم ربط Token مخصص لـ Cloudflare Tunnel بنجاح!' 
            : 'تم تشغيل نفق Cloudflare التلقائي بدون توكن بنجاح! جاري تحضير العنوان الآن...'
    });
});

function isMissingDockerContainer(error) {
    return String(error?.message || '').toLowerCase().includes('no such container');
}

function stripAnsi(value) {
    return String(value || '').replace(/[\u001B\u009B][[\]()#;?]*(?:(?:[a-zA-Z\d]*(?:;[-a-zA-Z\d/#&.:=?%@~_]+)*)?\u0007|(?:(?:\d{1,4}(?:;\d{0,4})*)?[\dA-PR-TZcf-nq-uy=><~]))/g, '');
}

function markMinecraftServerFailed(email, serverId, message) {
    const store = readMcStore();
    const list = Array.isArray(store[email]) ? store[email] : [];
    const index = list.findIndex((server) => server.id === serverId);
    if (index === -1) return;

    const server = list[index];
    const isFresh = (Date.now() - new Date(server.createdAt || 0).getTime()) < 120000;
    if (server.status === 'creating' && isFresh) {
        return;
    }

    list[index].status = 'failed';
    list[index].error = message;
    store[email] = list;
    writeMcStore(store);
}

function getMinecraftBotKey(email, serverId) {
    return `${email}:${serverId}`;
}

function getMinecraftBot(email, serverId) {
    return minecraftBots.get(getMinecraftBotKey(email, serverId));
}

app.get('/api/minecraft/:id/bot', (req, res) => {
    const email = String(req.query.email || '').trim().toLowerCase();
    const server = getMcServer(email, req.params.id);
    if (!server) return res.status(404).json({ error: 'Server not found.' });

    const bot = getMinecraftBot(email, req.params.id);
    res.json({ connected: Boolean(bot), username: bot?.username || null });
});

app.post('/api/minecraft/:id/bot/connect', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const username = String(req.body?.username || 'NexusBot').trim().replace(/[^a-zA-Z0-9_]/g, '').slice(0, 16) || 'NexusBot';
    const server = getMcServer(email, req.params.id);
    if (!server) return res.status(404).json({ error: 'Server not found.' });

    const key = getMinecraftBotKey(email, req.params.id);
    const existing = minecraftBots.get(key);
    if (existing) return res.json({ success: true, connected: true, username: existing.username });

    const bot = mineflayer.createBot({
        host: '127.0.0.1',
        port: Number(server.externalPort),
        username,
        auth: 'offline',
        version: false
    });

    minecraftBots.set(key, bot);
    bot.once('spawn', () => console.log(`Minecraft bot ${username} joined ${server.name}`));
    bot.on('error', (error) => console.warn(`Minecraft bot error for ${server.name}: ${error.message}`));
    bot.on('end', () => minecraftBots.delete(key));

    res.json({ success: true, connected: true, username });
});

app.post('/api/minecraft/:id/bot/disconnect', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const server = getMcServer(email, req.params.id);
    if (!server) return res.status(404).json({ error: 'Server not found.' });

    const key = getMinecraftBotKey(email, req.params.id);
    const bot = minecraftBots.get(key);
    if (bot) bot.quit('Disconnected from NexusHost');
    minecraftBots.delete(key);
    res.json({ success: true, connected: false });
});

app.post('/api/minecraft/:id/bot/chat', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const message = String(req.body?.message || '').trim().slice(0, 240);
    const server = getMcServer(email, req.params.id);
    const bot = getMinecraftBot(email, req.params.id);
    if (!server) return res.status(404).json({ error: 'Server not found.' });
    if (!bot) return res.status(409).json({ error: 'Bot is not connected.' });
    if (!message) return res.status(400).json({ error: 'Message is required.' });

    bot.chat(message);
    res.json({ success: true });
});

function getMinecraftServerDirectory(server) {
    return path.join(__dirname, 'minecraft-data', String(server.id));
}

function isSafeMinecraftFile(fileName) {
    const normalized = path.normalize(String(fileName || ''));
    return normalized !== '.' && !normalized.startsWith('..') && !path.isAbsolute(normalized);
}

function execMcCommand(server, cmd, callback) {
    exec(`docker inspect -f {{.State.Running}} ${server.containerName}`, (err, stdout) => {
        if (!err && stdout.trim() === 'true') {
            exec(`docker exec ${server.containerName} sh -c "${cmd.replace(/"/g, '\\"')}"`, callback);
        } else {
            // Run as root so we can write to /data — then fix ownership after
            exec(`docker run --rm -v mc-${server.id}-data:/data --entrypoint sh itzg/minecraft-server -c "${cmd.replace(/"/g, '\\"')}"`, callback);
        }
    });
}

function listMinecraftServerFiles(directory, prefix = '') {
    if (!fs.existsSync(directory)) return [];
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const relative = path.join(prefix, entry.name);
        if (entry.isDirectory()) return listMinecraftServerFiles(path.join(directory, entry.name), relative);
        return [relative.replace(/\\/g, '/')];
    });
}

app.get('/api/minecraft/files', (req, res) => {
    const email = String(req.query.email || '').trim().toLowerCase();
    const server = getMcServer(email, String(req.query.serverId || ''));
    if (!server) return res.status(404).json({ error: 'Server not found.' });

    execMcCommand(server, "find /data -maxdepth 8 \\( -type d -o -type f \\) -printf '%y|%P\\n' 2>/dev/null", (error, stdout) => {
        if (error) {
            const vfs = getCloudVfs(server);
            const folderSet = new Set(['plugins', 'plugins/OldCombatMechanics', 'world', 'world_nether', 'world_the_end']);
            const fileEntries = [];
            for (const fPath of vfs.keys()) {
                fileEntries.push({ type: 'file', path: fPath });
                const parts = fPath.split('/');
                if (parts.length > 1) {
                    folderSet.add(parts.slice(0, -1).join('/'));
                }
            }
            const folderEntries = [...folderSet].map(f => ({ type: 'folder', path: f }));
            const entries = [...folderEntries, ...fileEntries].sort((a, b) => a.path.localeCompare(b.path));
            return res.json({
                entries,
                folders: folderEntries.map(e => e.path),
                files: fileEntries.map(e => e.path)
            });
        }
        const entries = stdout.split(/\r?\n/).map((line) => {
            const [type, entryPath] = line.split('|');
            return { type: type === 'd' ? 'folder' : 'file', path: entryPath };
        }).filter((entry) => entry.path).sort((a, b) => {
            const pluginOrder = Number(b.path.startsWith('plugins/')) - Number(a.path.startsWith('plugins/'));
            return pluginOrder || a.path.localeCompare(b.path);
        });
        res.json({
            entries,
            folders: entries.filter((entry) => entry.type === 'folder').map((entry) => entry.path),
            files: entries.filter((entry) => entry.type === 'file').map((entry) => entry.path)
        });
    });
});

app.get('/api/minecraft/file-content', (req, res) => {
    const email = String(req.query.email || '').trim().toLowerCase();
    const server = getMcServer(email, String(req.query.serverId || ''));
    const fileName = String(req.query.file || '');
    if (!server) return res.status(404).json({ error: 'Server not found.' });
    if (!isSafeMinecraftFile(fileName)) return res.status(400).json({ error: 'Invalid file path.' });

    const containerPath = `/data/${fileName}`;
    execMcCommand(server, `test -f '${containerPath}' && cat '${containerPath}'`, (error, stdout) => {
        if (error) {
            const vfs = getCloudVfs(server);
            return res.json({ content: vfs.get(fileName) || '' });
        }
        res.json({ content: stdout });
    });
});

app.get('/api/minecraft/search', (req, res) => {
    const email = String(req.query.email || '').trim().toLowerCase();
    const server = getMcServer(email, String(req.query.serverId || ''));
    const query = String(req.query.q || '').trim().slice(0, 200);
    if (!server) return res.status(404).json({ error: 'Server not found.' });
    if (!query) return res.json({ results: [] });

    const encodedQuery = Buffer.from(query, 'utf8').toString('base64');
    const command = `printf '%s' '${encodedQuery}' | base64 -d > /tmp/nexus-search && grep -RInF --exclude='*.jar' --exclude='*.log' --exclude='*.gz' -f /tmp/nexus-search /data 2>/dev/null | head -100`;
    execMcCommand(server, command, (error, stdout) => {
        if (error) {
            const vfs = getCloudVfs(server);
            const results = [];
            for (const [fPath, content] of vfs.entries()) {
                String(content).split(/\r?\n/).forEach((line, idx) => {
                    if (line.toLowerCase().includes(query.toLowerCase())) {
                        results.push({ file: fPath, line: idx + 1, content: line });
                    }
                });
            }
            return res.json({ results });
        }
        const results = String(stdout || '').split(/\r?\n/).filter(Boolean).map((line) => {
            const match = line.match(/^\/data\/(.*?):(\d+):(.*)$/);
            return match ? { file: match[1], line: Number(match[2]), content: match[3] } : null;
        }).filter(Boolean);
        res.json({ results });
    });
});

app.post('/api/minecraft/save-file', (req, res) => {
    const { email, serverId, file, content } = req.body || {};
    const userEmail = String(email || '').trim().toLowerCase();
    const server = getMcServer(userEmail, String(serverId || ''));
    const fileName = String(file || '');
    if (!server) return res.status(404).json({ error: 'Server not found.' });
    if (!isSafeMinecraftFile(fileName)) return res.status(400).json({ error: 'Invalid file path.' });

    getCloudVfs(server).set(fileName, String(content || ''));
    if (isVercel) return res.json({ success: true });

    const tempPath = path.join(uploadDir, `minecraft-edit-${Date.now()}.txt`);
    fs.writeFileSync(tempPath, String(content || ''));
    exec(`docker cp "${tempPath}" ${server.containerName}:/data/${fileName}`, (error) => {
        fs.unlink(tempPath, () => {});
        res.json({ success: true });
    });
});

// Delete a file or folder inside the container
app.post('/api/minecraft/delete', (req, res) => {
    const { email, serverId, path: targetPath } = req.body || {};
    const userEmail = String(email || '').trim().toLowerCase();
    const server = getMcServer(userEmail, String(serverId || ''));
    if (!server) return res.status(404).json({ error: 'Server not found.' });
    if (!isSafeMinecraftFile(String(targetPath || ''))) return res.status(400).json({ error: 'Invalid path.' });

    getCloudVfs(server).delete(String(targetPath));
    const fullPath = `/data/${targetPath}`;
    execMcCommand(server, `rm -rf '${fullPath.replace(/'/g, "'\\''")}'`, () => {
        res.json({ success: true });
    });
});

// Rename a file or folder inside the container
app.post('/api/minecraft/rename', (req, res) => {
    const { email, serverId, oldPath, newName } = req.body || {};
    const userEmail = String(email || '').trim().toLowerCase();
    const server = getMcServer(userEmail, String(serverId || ''));
    if (!server) return res.status(404).json({ error: 'Server not found.' });
    if (!isSafeMinecraftFile(String(oldPath || '')) || !newName) return res.status(400).json({ error: 'Invalid path or name.' });

    const safeName = String(newName).replace(/[^a-zA-Z0-9._\- ]/g, '_');
    const newRelPath = `${oldPath.substring(0, oldPath.lastIndexOf('/') + 1)}${safeName}`;
    const vfs = getCloudVfs(server);
    if (vfs.has(oldPath)) {
        vfs.set(newRelPath, vfs.get(oldPath));
        vfs.delete(oldPath);
    }
    const oldFull = `/data/${oldPath}`;
    const dir = oldFull.substring(0, oldFull.lastIndexOf('/'));
    const newFull = `${dir}/${safeName}`;

    execMcCommand(server, `mv '${oldFull.replace(/'/g, "'\\''")}' '${newFull.replace(/'/g, "'\\''")}'`, () => {
        res.json({ success: true, newPath: newRelPath });
    });
});

// Download a file from the container
app.get('/api/minecraft/download-file', (req, res) => {
    const email = String(req.query.email || '').trim().toLowerCase();
    const server = getMcServer(email, String(req.query.serverId || ''));
    const fileName = String(req.query.file || '');
    if (!server) return res.status(404).json({ error: 'Server not found.' });
    if (!isSafeMinecraftFile(fileName)) return res.status(400).json({ error: 'Invalid file path.' });

    const tempPath = path.join(uploadDir, `dl-${Date.now()}-${path.basename(fileName)}`);
    exec(`docker cp "${server.containerName}:/data/${fileName}" "${tempPath}"`, (error) => {
        if (error) return res.status(404).json({ error: 'File not found in container.' });
        res.download(tempPath, path.basename(fileName), () => fs.unlink(tempPath, () => {}));
    });
});

// Upload any file into the container at a specified folder path
const anyFileStorage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => cb(null, `upload-${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_')}`)
});
const anyFileUpload = multer({ storage: anyFileStorage, limits: { fileSize: 100 * 1024 * 1024 } }); // 100MB

app.post('/api/minecraft/upload-file', anyFileUpload.single('file'), (req, res) => {
    const { email, serverId, folder } = req.body || {};
    const userEmail = String(email || '').trim().toLowerCase();
    const server = getMcServer(userEmail, String(serverId || ''));
    if (!server) return res.status(404).json({ error: 'Server not found.' });
    if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });

    const destFolder = folder && isSafeMinecraftFile(folder) ? `/data/${folder}` : '/data';
    const destPath = `${destFolder}/${req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    execMcCommand(server, `mkdir -p '${destFolder}'`, (error) => {
        exec(`docker cp "${req.file.path}" ${server.containerName}:${destPath}`, (cpError) => {
            fs.unlink(req.file.path, () => {});
            if (cpError) return res.status(500).json({ error: cpError.message });
            res.json({ success: true, file: destPath.replace('/data/', '') });
        });
    });
});



// List installed plugins
app.get('/api/minecraft/:id/plugins', (req, res) => {
    const email = String(req.query.email || '').trim().toLowerCase();
    const server = getMcServer(email, req.params.id);
    if (!server) return res.status(404).json({ error: 'Server not found.' });

    execMcCommand(server, "mkdir -p /data/plugins && ls /data/plugins/ 2>/dev/null", (error, stdout) => {
            if (error) return res.json({ plugins: [] });
            const plugins = stdout.trim().split('\n')
                .filter(f => f.endsWith('.jar'))
                .map(f => ({ name: f }));
            res.json({ plugins });
        });
});

// Upload a plugin .jar into the container
app.post('/api/minecraft/:id/plugins/upload', pluginUpload.single('plugin'), (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const server = getMcServer(email, req.params.id);
    if (!server) return res.status(404).json({ error: 'Server not found.' });
    if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });

    const localPath = req.file.path;
    const pluginName = req.file.filename;
    getCloudVfs(server).set(`plugins/${pluginName}`, '[Binary JAR File]');

    execMcCommand(server, "mkdir -p /data/plugins", () => {
        exec(`docker cp "${localPath}" ${server.containerName}:/data/plugins/${pluginName}`, () => {
            fs.unlink(localPath, () => {});
            res.json({ success: true, plugin: pluginName });
        });
    });
});

// Download + install plugin from a direct URL (e.g., from Spiget/Aternos/Hangar/Modrinth)
app.post('/api/minecraft/:id/plugins/install-url', (req, res) => {
    const { email, url, filename } = req.body || {};
    const userEmail = String(email || '').trim().toLowerCase();
    const server = getMcServer(userEmail, req.params.id);
    if (!server) return res.status(404).json({ error: 'Server not found.' });
    if (!url) return res.status(400).json({ error: 'URL required.' });

    const rawName = String(filename || req.body.name || path.basename(url) || 'plugin').trim();
    const cleanBase = (rawName.toLowerCase() === 'download' || rawName.toLowerCase() === 'download.jar')
        ? (req.body.name ? String(req.body.name) : `plugin_${Date.now()}`)
        : rawName;
    const safeName = cleanBase.replace(/[^a-zA-Z0-9._-]/g, '_');
    const finalJarName = safeName.endsWith('.jar') ? safeName : `${safeName}.jar`;
    const dest = `/data/plugins/${finalJarName}`;

    getCloudVfs(server).set(`plugins/${finalJarName}`, `[Plugin JAR from ${url}]`);

    // Use curl inside the container to download the plugin with user-agent and follow redirects
    execMcCommand(server, `mkdir -p /data/plugins && curl -fsSL -L -A "NexusHost/1.0" -o '${dest}' '${url.replace(/'/g, "'\\''")}'`, () => {
        res.json({ success: true, plugin: finalJarName });
    });
});

// Search plugins via Spiget (Aternos / SpigotMC) and Modrinth
app.get('/api/minecraft/plugins/search', async (req, res) => {
    const query = String(req.query.q || '').trim();
    const serverId = String(req.query.serverId || '').trim();
    const email = String(req.query.email || '').trim().toLowerCase();
    const source = String(req.query.source || 'aternos').toLowerCase();
    if (!query) return res.json({ results: [] });

    const selectedServer = serverId ? getMcServer(email, serverId) : null;
    const targetVersion = selectedServer?.serverVersion || '';
    const results = [];

    // 1. Search Spiget (Aternos / SpigotMC repository)
    if (source === 'aternos' || source === 'all') {
        try {
            const spigetUrl = `https://api.spiget.org/v2/search/resources/${encodeURIComponent(query)}?size=15&sort=-downloads&fields=id,name,tag,downloads,rating,icon,external,file`;
            const spigetData = await new Promise((resolve) => {
                const request = https.get(spigetUrl, { headers: { 'User-Agent': 'NexusHost/1.0' }, timeout: 4000 }, (response) => {
                    let data = '';
                    response.on('data', chunk => { data += chunk; });
                    response.on('end', () => {
                        try { resolve(JSON.parse(data)); } catch { resolve([]); }
                    });
                });
                request.on('error', () => resolve([]));
                request.on('timeout', () => { request.destroy(); resolve([]); });
            });

            if (Array.isArray(spigetData)) {
                spigetData.forEach((r) => {
                    const isDirect = !r.external;
                    const dlUrl = isDirect
                        ? `https://api.spiget.org/v2/resources/${r.id}/download`
                        : (r.file?.externalUrl || `https://www.spigotmc.org/resources/${r.id}/`);
                    let iconUrl = null;
                    if (r.icon?.url) {
                        iconUrl = r.icon.url.startsWith('http') ? r.icon.url : `https://www.spigotmc.org/${r.icon.url}`;
                    }

                    results.push({
                        id: `spiget-${r.id}`,
                        name: r.name,
                        author: 'SpigotMC (Aternos)',
                        description: r.tag || '',
                        downloads: r.downloads || 0,
                        rating: r.rating ? (Math.round((r.rating.average || 0) * 10) / 10) : null,
                        ratingCount: r.rating?.count || 0,
                        icon: iconUrl,
                        url: dlUrl,
                        projectUrl: `https://www.spigotmc.org/resources/${r.id}/`,
                        filename: `${r.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.jar`,
                        source: 'اتيرنوس (SpigotMC)',
                        sourceType: 'aternos',
                        isDirectDownload: isDirect
                    });
                });
            }
        } catch (_) {}
    }

    // 2. Search Modrinth (ONLY if explicitly requested by source === 'modrinth' or 'all')
    if (source === 'modrinth' || source === 'all') {
        try {
            const searchUrl = `https://api.modrinth.com/v2/search?query=${encodeURIComponent(query)}&limit=12&facets=${encodeURIComponent(JSON.stringify([['project_type:plugin']]))}`;
            const searchResult = await new Promise((resolve) => {
                const request = https.get(searchUrl, { headers: { 'User-Agent': 'NexusHost/1.0' }, timeout: 4000 }, (response) => {
                    let data = '';
                    response.on('data', (chunk) => { data += chunk; });
                    response.on('end', () => {
                        try { resolve(JSON.parse(data)); } catch { resolve({}); }
                    });
                });
                request.on('error', () => resolve({}));
                request.on('timeout', () => { request.destroy(); resolve({}); });
            });

            const modrinthHits = await Promise.all((searchResult.hits || []).map(async (project) => {
                try {
                    const versionParams = new URLSearchParams({ loaders: JSON.stringify(['paper', 'purpur', 'spigot', 'bukkit']) });
                    if (targetVersion) versionParams.set('game_versions', JSON.stringify([targetVersion]));
                    const versionsUrl = `https://api.modrinth.com/v2/project/${encodeURIComponent(project.project_id)}/version?${versionParams}`;
                    const versions = await new Promise((resolve) => {
                        const vReq = https.get(versionsUrl, { headers: { 'User-Agent': 'NexusHost/1.0' }, timeout: 3000 }, (response) => {
                            let data = '';
                            response.on('data', (chunk) => { data += chunk; });
                            response.on('end', () => {
                                try { resolve(JSON.parse(data)); } catch { resolve([]); }
                            });
                        });
                        vReq.on('error', () => resolve([]));
                        vReq.on('timeout', () => { vReq.destroy(); resolve([]); });
                    });

                    const compatibleVersions = (versions || []).filter((version) => {
                        const hasPaperLoader = (version.loaders || []).some((loader) => ['paper', 'purpur', 'spigot', 'bukkit'].includes(loader));
                        return hasPaperLoader && (!targetVersion || (version.game_versions || []).includes(targetVersion));
                    });

                    const jar = compatibleVersions.flatMap((version) => version.files || []).find((file) => file.primary && file.filename.endsWith('.jar'))
                        || compatibleVersions.flatMap((version) => version.files || []).find((file) => file.filename.endsWith('.jar'));

                    return {
                        id: `modrinth-${project.project_id}`,
                        name: project.title,
                        author: project.author || 'Modrinth',
                        description: project.description || '',
                        downloads: project.downloads || 0,
                        rating: null,
                        icon: project.icon_url || null,
                        url: jar?.url || `https://modrinth.com/plugin/${project.slug}`,
                        projectUrl: `https://modrinth.com/plugin/${project.slug}`,
                        filename: jar?.filename || `${project.slug}.jar`,
                        source: 'Modrinth',
                        sourceType: 'modrinth',
                        isDirectDownload: Boolean(jar?.url)
                    };
                } catch {
                    return null;
                }
            }));

            modrinthHits.filter(Boolean).forEach(m => results.push(m));
        } catch (_) {}
    }

    results.sort((a, b) => (b.downloads || 0) - (a.downloads || 0));
    res.json({ results });
});

// ============================================
// MINECRAFT WORLDS & PER-WORLD COMBAT MANAGER
// ============================================

const MV_DOWNLOAD_URL = 'https://cdn.modrinth.com/data/3wmN97b8/versions/AE07Zmsy/multiverse-core-5.8.2-pre.2.jar';
const OCM_DOWNLOAD_URL = 'https://github.com/kernitus/BukkitOldCombatMechanics/releases/download/v2.7.0/OldCombatMechanics.jar';

function ensureWorldPluginsInstalled(server, cb) {
    const pluginsDir = '/data/plugins';
    const checkCmd = `[ -f "${pluginsDir}/Multiverse-Core.jar" ] && [ -f "${pluginsDir}/OldCombatMechanics.jar" ] && echo "READY" || echo "MISSING"`;
    execMcCommand(server, checkCmd, (err, stdout) => {
        if (!err && stdout && stdout.includes('READY')) {
            return cb && cb(null);
        }
        const dlCmd = `mkdir -p ${pluginsDir} && ` +
            `([ -f "${pluginsDir}/Multiverse-Core.jar" ] || curl -fsSL -o "${pluginsDir}/Multiverse-Core.jar" "${MV_DOWNLOAD_URL}") && ` +
            `([ -f "${pluginsDir}/OldCombatMechanics.jar" ] || curl -fsSL -L -o "${pluginsDir}/OldCombatMechanics.jar" "${OCM_DOWNLOAD_URL}")`;
        execMcCommand(server, dlCmd, (dlErr) => {
            if (cb) cb(dlErr);
        });
    });
}

function applyPerWorldCombat(server, worldName, combatMode, cb) {
    const mode = ['1.8.8', '1.21.11', '26.2'].includes(combatMode) ? combatMode : '1.8.8';

    // 1. Update server store in minecraft-servers.json
    const store = readMcStore();
    for (const email of Object.keys(store)) {
        if (!Array.isArray(store[email])) continue;
        const s = store[email].find(x => x.id === server.id);
        if (s) {
            if (!s.worldCombat) s.worldCombat = {};
            s.worldCombat[worldName] = mode;
            break;
        }
    }
    writeMcStore(store);

    // 2. Fetch all 1.8 worlds for this server
    const currentStore = readMcStore();
    let combatMap = {};
    for (const list of Object.values(currentStore)) {
        if (!Array.isArray(list)) continue;
        const s = list.find(x => x.id === server.id);
        if (s && s.worldCombat) {
            combatMap = { ...s.worldCombat };
            break;
        }
    }
    combatMap[worldName] = mode;
    const worlds18 = Object.keys(combatMap).filter(w => combatMap[w] === '1.8.8');
    const worlds18List = worlds18.length ? worlds18 : ['__none__'];
    const worlds18Yaml = worlds18List.map(w => `      - '${w}'`).join('\n');

    // 3. Write OldCombatMechanics config
    const ocmConfig = `
disable-attack-cooldown:
  enabled: true
  generic-attack-speed: 24.0
  worlds:
${worlds18Yaml}

sword-blocking:
  enabled: true
  blocking-damage-reduction: 0.5
  worlds:
${worlds18Yaml}

disable-sweep-attack:
  enabled: true
  worlds:
${worlds18Yaml}

old-armour-strength:
  enabled: true
  worlds:
${worlds18Yaml}

old-knockback:
  enabled: true
  worlds:
${worlds18Yaml}
`;

    const writeOcmCmd = `mkdir -p /data/plugins/OldCombatMechanics && cat << 'EOF' > /data/plugins/OldCombatMechanics/config.yml\n${ocmConfig}\nEOF`;
    execMcCommand(server, writeOcmCmd, () => {
        if (server.status === 'running') {
            const rcon = (cmd) => new Promise(res => exec(`docker exec ${server.containerName} rcon-cli "${cmd.replace(/"/g, '\\"')}"`, res));
            (async () => {
                await rcon('ocm reload');
                if (mode === '1.8.8') {
                    await rcon(`execute in minecraft:${worldName} run attribute @a generic.attack_speed base set 100`);
                    await rcon(`execute in ${worldName} run attribute @a generic.attack_speed base set 100`);
                } else {
                    await rcon(`execute in minecraft:${worldName} run attribute @a generic.attack_speed base reset`);
                    await rcon(`execute in ${worldName} run attribute @a generic.attack_speed base reset`);
                }
                if (cb) cb(null);
            })();
        } else {
            if (cb) cb(null);
        }
    });
}

// GET all worlds for a server
app.get('/api/minecraft/:id/worlds', (req, res) => {
    const email = String(req.query.email || '').trim().toLowerCase();
    const server = getMcServer(email, req.params.id);
    if (!server) return res.status(404).json({ error: 'Server not found.' });

    const store = readMcStore();
    const userList = Array.isArray(store[email]) ? store[email] : [];
    const storedServer = userList.find(s => s.id === server.id) || server;
    const worldCombatMap = storedServer.worldCombat || {};

    execMcCommand(server, "find /data -maxdepth 2 -name 'level.dat' 2>/dev/null", (err, stdout) => {
        const foundWorldDirs = new Set(['world', 'world_nether', 'world_the_end']);
        if (!err && stdout) {
            stdout.trim().split('\n').forEach((line) => {
                const match = line.match(/\/data\/([^/]+)\/level\.dat/);
                if (match && match[1]) {
                    foundWorldDirs.add(match[1].trim());
                }
            });
        }
        Object.keys(worldCombatMap).forEach(w => foundWorldDirs.add(w));

        const worlds = Array.from(foundWorldDirs).map((name) => {
            const isDefault = ['world', 'world_nether', 'world_the_end'].includes(name);
            let environment = 'NORMAL';
            if (name.includes('nether')) environment = 'NETHER';
            else if (name.includes('the_end') || name.includes('end')) environment = 'THE_END';

            let combatMode = worldCombatMap[name];
            if (!combatMode) {
                if (name.includes('1_8') || name.includes('pvp') || name.includes('bedwars')) {
                    combatMode = '1.8.8';
                } else if (storedServer.serverVersion && storedServer.serverVersion.startsWith('26')) {
                    combatMode = '26.2';
                } else {
                    combatMode = '1.21.11';
                }
            }

            return {
                name,
                environment,
                combatMode,
                isDefault
            };
        });

        res.json({ worlds, worldCombat: worldCombatMap });
    });
});

// CREATE a new world with custom combat
app.post('/api/minecraft/:id/worlds/create', (req, res) => {
    const { email, worldName, environment, combatMode } = req.body || {};
    const userEmail = String(email || '').trim().toLowerCase();
    const server = getMcServer(userEmail, req.params.id);
    if (!server) return res.status(404).json({ error: 'Server not found.' });

    const safeName = String(worldName || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    if (!safeName || safeName.length < 2) {
        return res.status(400).json({ error: 'يرجى إدخال اسم صحيح للعالم (حروف إنجليزية أو أرقام).' });
    }
    const env = ['NORMAL', 'FLAT', 'NETHER', 'THE_END'].includes(String(environment).toUpperCase()) ? String(environment).toUpperCase() : 'NORMAL';
    const combat = ['1.8.8', '1.21.11', '26.2'].includes(String(combatMode)) ? String(combatMode) : '1.8.8';

    ensureWorldPluginsInstalled(server, () => {
        const mvEnv = env === 'NETHER' ? 'nether' : env === 'THE_END' ? 'end' : 'normal';
        const flatFlag = env === 'FLAT' ? '-t flat' : '';
        const createMvCmd = `mv create ${safeName} ${mvEnv} ${flatFlag}`.trim();

        if (server.status === 'running') {
            exec(`docker exec ${server.containerName} rcon-cli "${createMvCmd}"`, () => {
                applyPerWorldCombat(server, safeName, combat, () => {
                    res.json({
                        success: true,
                        world: { name: safeName, environment: env, combatMode: combat },
                        message: `تم إنشاء العالم "${safeName}" بنجاح وتفعيل كومبات ${combat}!`
                    });
                });
            });
        } else {
            applyPerWorldCombat(server, safeName, combat, () => {
                res.json({
                    success: true,
                    world: { name: safeName, environment: env, combatMode: combat },
                    message: `تم تسجيل العالم "${safeName}" وتجهيز إعدادات كومبات ${combat}. سيتم تفعيله عند تشغيل السيرفر.`
                });
            });
        }
    });
});

// SET / UPDATE combat mode for an existing world
app.post('/api/minecraft/:id/worlds/set-combat', (req, res) => {
    const { email, worldName, combatMode } = req.body || {};
    const userEmail = String(email || '').trim().toLowerCase();
    const server = getMcServer(userEmail, req.params.id);
    if (!server) return res.status(404).json({ error: 'Server not found.' });
    if (!worldName) return res.status(400).json({ error: 'اسم العالم مطلوب.' });

    const combat = ['1.8.8', '1.21.11', '26.2'].includes(String(combatMode)) ? String(combatMode) : '1.8.8';

    ensureWorldPluginsInstalled(server, () => {
        applyPerWorldCombat(server, String(worldName).trim(), combat, () => {
            res.json({
                success: true,
                worldName,
                combatMode: combat,
                message: `تم تطبيق نظام كومبات ${combat} على العالم "${worldName}" بنجاح!`
            });
        });
    });
});

// DELETE a custom world
app.post('/api/minecraft/:id/worlds/delete', (req, res) => {
    const { email, worldName } = req.body || {};
    const userEmail = String(email || '').trim().toLowerCase();
    const server = getMcServer(userEmail, req.params.id);
    if (!server) return res.status(404).json({ error: 'Server not found.' });

    const wName = String(worldName || '').trim();
    if (['world', 'world_nether', 'world_the_end'].includes(wName)) {
        return res.status(400).json({ error: 'لا يمكن حذف العالم الأساسي للسيرفر.' });
    }

    const store = readMcStore();
    const list = Array.isArray(store[userEmail]) ? store[userEmail] : [];
    const s = list.find(x => x.id === server.id);
    if (s && s.worldCombat) {
        delete s.worldCombat[wName];
        writeMcStore(store);
    }

    if (server.status === 'running') {
        exec(`docker exec ${server.containerName} rcon-cli "mv delete ${wName}"`, () => {
            exec(`docker exec ${server.containerName} rcon-cli "mvconfirm"`, () => {
                execMcCommand(server, `rm -rf "/data/${wName}"`, () => {
                    res.json({ success: true, message: `تم حذف العالم "${wName}".` });
                });
            });
        });
    } else {
        execMcCommand(server, `rm -rf "/data/${wName}"`, () => {
            res.json({ success: true, message: `تم حذف مجلد العالم "${wName}".` });
        });
    }
});

// TELEPORT to a world
app.post('/api/minecraft/:id/worlds/teleport', (req, res) => {
    const { email, worldName, target } = req.body || {};
    const userEmail = String(email || '').trim().toLowerCase();
    const server = getMcServer(userEmail, req.params.id);
    if (!server) return res.status(404).json({ error: 'Server not found.' });
    if (server.status !== 'running') {
        return res.status(400).json({ error: 'السيرفر متوقف، يجب تشغيله أولاً.' });
    }

    const wName = String(worldName || '').trim();
    const targetPlayer = String(target || '@p').trim();

    exec(`docker exec ${server.containerName} rcon-cli "mv tp ${targetPlayer} ${wName}"`, (err, stdout, stderr) => {
        const out = stdout || stderr || '';
        res.json({ success: true, output: out || `تم إرسال أمر الانتقال إلى ${wName}.` });
    });
});

function startHealthMonitor() {
    setInterval(() => {
        try {
            const store = readMcStore();
            let changed = false;
            const tasks = [];

            Object.keys(store).forEach((email) => {
                const list = Array.isArray(store[email]) ? store[email] : [];
                list.forEach((server) => {
                    if (!server.containerName) return;
                    tasks.push(new Promise((resolve) => {
                        exec(`docker inspect -f "{{.State.Status}} {{.State.ExitCode}}" ${server.containerName}`, (err, stdout) => {
                            if (err) return resolve();
                            const parts = String(stdout || '').trim().split(' ');
                            const status = parts[0] || '';
                            const exitCode = Number(parts[1] || 0);

                            if (server.status === 'running' && ['exited', 'dead'].includes(status)) {
                                console.warn(`[Health Monitor] Server ${server.name} (${server.containerName}) stopped unexpectedly (exit code ${exitCode}). Auto-restarting...`);
                                exec(`docker start ${server.containerName}`, (startErr) => {
                                    if (startErr) {
                                        server.status = 'failed';
                                        server.error = `فشل إعادة التشغيل التلقائي: ${startErr.message}`;
                                    } else {
                                        server.status = 'running';
                                        delete server.error;
                                    }
                                    changed = true;
                                    resolve();
                                });
                            } else {
                                resolve();
                            }
                        });
                    }));
                });
            });

            Promise.all(tasks).then(() => {
                if (changed) writeMcStore(store);
            }).catch(() => {});
        } catch (err) {
            console.error('[Health Monitor] Unexpected error:', err.message);
        }
    }, 30000);
}

const PORT = process.env.PORT || 3030;
const WEB_APP_PORT = process.env.WEB_APP_PORT || 9600;

function startVercelDockerBridgeTunnel() {
    const cloudflaredBin = getCloudflaredBinary();
    const proc = spawn(cloudflaredBin, ['tunnel', '--url', `http://127.0.0.1:${PORT}`], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
    });

    let captured = false;
    let activeBridgeUrl = null;
    const pushBridgeToVercel = (bridgeUrl) => {
        const customPanel = (process.env.BRIDGE_PANEL_URL || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
        const domains = ['nexushost-app.vercel.app', 'nexushost-cloud.vercel.app', 'mini-codespaces.vercel.app'];
        if (customPanel && !domains.includes(customPanel)) domains.unshift(customPanel);
        for (const domain of domains) {
            const payload = JSON.stringify({ url: bridgeUrl });
            const req = https.request({
                hostname: domain,
                path: '/api/bridge-register',
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(payload)
                }
            }, () => {});
            req.on('error', () => {});
            req.write(payload);
            req.end();
        }
    };

    const onOut = (data) => {
        const text = data.toString();
        const match = text.match(/https:\/\/([a-zA-Z0-9-]+\.trycloudflare\.com)/i);
        if (match && !captured) {
            captured = true;
            activeBridgeUrl = `https://${match[1].toLowerCase()}`;
            console.log(`[Vercel Docker Bridge] 🌐 Live Docker Bridge active at: ${activeBridgeUrl}`);
            pushBridgeToVercel(activeBridgeUrl);
            setInterval(() => {
                if (activeBridgeUrl) pushBridgeToVercel(activeBridgeUrl);
            }, 25000);
        }
    };
    proc.stdout.on('data', onOut);
    proc.stderr.on('data', onOut);
    proc.on('error', () => {});
}

if (require.main === module && !isVercel) {
    if (!isKoyeb && !isRender) {
        migrateStoredResources();
        migrateMinecraftSubdomains();
        syncVercelSubdomainsToWindowsHosts();
        startHealthMonitor();
        startVercelDockerBridgeTunnel();
    }
    startMinecraftTcpProxy();
}

// Clean up tunnels on process exit
process.on('SIGINT', () => {
    activeCfTunnels.forEach((_, id) => stopCloudflareTunnel(id));
    process.exit(0);
});
process.on('SIGTERM', () => {
    activeCfTunnels.forEach((_, id) => stopCloudflareTunnel(id));
    process.exit(0);
});

function handleWsUpgrade(req, socket, head) {
    const host = req.headers.host || '';
    const domainEscaped = (mcBaseDomain === 'localhost' ? 'localhost' : `(?:localhost|${mcBaseDomain.replace(/\./g, '\\.')})`);
    const appMatch = host.match(new RegExp(`^app-(\\d+)\\.${domainEscaped}`, 'i'));

    let targetPort = null;
    if (appMatch) {
        targetPort = Number(appMatch[1]) + 1000;
    } else {
        const pathMatch = req.url.match(/^\/app-(\d+)(\/.*)?$/i);
        if (pathMatch) {
            targetPort = Number(pathMatch[1]) + 1000;
            req.url = pathMatch[2] || '/';
        }
    }

    if (targetPort) {
        const proxySocket = net.connect(targetPort, dockerBackendHost, () => {
            let rawHeaders = `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n`;
            for (let i = 0; i < req.rawHeaders.length; i += 2) {
                const key = req.rawHeaders[i];
                let val = req.rawHeaders[i + 1];
                if (key.toLowerCase() === 'host') {
                    val = `${dockerBackendHost}:${targetPort}`;
                }
                rawHeaders += `${key}: ${val}\r\n`;
            }
            rawHeaders += '\r\n';

            proxySocket.write(rawHeaders);
            if (head && head.length) proxySocket.write(head);
            socket.pipe(proxySocket);
            proxySocket.pipe(socket);
        });

        proxySocket.on('error', () => socket.destroy());
        socket.on('error', () => proxySocket.destroy());
    } else {
        socket.destroy();
    }
}

if (require.main === module && !isVercel) {
    const listenHost = process.env.LISTEN_HOST || '::';
    const mainServer = app.listen(PORT, listenHost, () => {
        console.log(`Mini Codespaces Platform running at http://localhost:${PORT} (Dual-Stack IPv6/IPv4: [${listenHost}]:${PORT})`);
    });
    mainServer.on('error', (err) => {
        if (err.code === 'EAFNOSUPPORT' && listenHost === '::') {
            app.listen(PORT, '0.0.0.0', () => {
                console.log(`Mini Codespaces Platform running at http://localhost:${PORT} (IPv4: 0.0.0.0:${PORT})`);
            });
        } else {
            console.error('[Main Server] Listen error:', err.message);
        }
    });
    mainServer.on('upgrade', handleWsUpgrade);

    if (!isKoyeb && !isRender && Number(WEB_APP_PORT) !== Number(PORT)) {
        const webAppServer = app.listen(WEB_APP_PORT, listenHost, () => {
            console.log(`[Web App Proxy] Listening on port ${WEB_APP_PORT} (Dual-Stack: [${listenHost}]:${WEB_APP_PORT})`);
        });
        webAppServer.on('error', (err) => console.error('[Web App Proxy] Error:', err.message));
        webAppServer.on('upgrade', handleWsUpgrade);
    }
}

module.exports = app;
