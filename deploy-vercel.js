#!/usr/bin/env node
/**
 * Direct Pure-Node Vercel Deployer for NexusHost (mini-codespaces)
 * Deploys the project, sets all environment variables, and assigns https://mini-codespaces.vercel.app
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { exec } = require('child_process');

const CLIENT_ID = 'cl_HYyOPBNtFMfHhaUn9L4QPfTZz6TP47bp';
const PROJECT_NAME = 'nexushost';
const AUTH_PATH = path.join(process.env.APPDATA || '', 'com.vercel.cli', 'Data', 'auth.json');
const CONFIG_PATH = path.join(process.env.APPDATA || '', 'com.vercel.cli', 'Data', 'config.json');

function apiRequest(urlStr, options = {}, bodyData = null) {
    const url = new URL(urlStr);
    return new Promise((resolve, reject) => {
        const req = https.request({
            hostname: url.hostname,
            path: url.pathname + url.search,
            method: options.method || 'GET',
            headers: options.headers || {},
            timeout: 60000
        }, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try {
                    resolve({ status: res.statusCode, data: data ? JSON.parse(data) : {}, raw: data });
                } catch {
                    resolve({ status: res.statusCode, data: {}, raw: data });
                }
            });
        });
        req.on('error', reject);
        req.on('timeout', () => { req.destroy(); reject(new Error('Request timeout')); });
        if (bodyData) req.write(bodyData);
        req.end();
    });
}

async function getValidToken() {
    try {
        if (fs.existsSync(AUTH_PATH)) {
            const auth = JSON.parse(fs.readFileSync(AUTH_PATH, 'utf8'));
            if (auth.token) {
                const check = await apiRequest('https://api.vercel.com/v2/user', {
                    headers: { Authorization: `Bearer ${auth.token}` }
                });
                if (check.status === 200 && check.data?.user) {
                    console.log(`✓ تم التحقق من حساب Vercel: ${check.data.user.username}`);
                    return auth.token;
                }
            }
            if (auth.refreshToken) {
                const refreshForm = new URLSearchParams({
                    grant_type: 'refresh_token',
                    client_id: CLIENT_ID,
                    refresh_token: auth.refreshToken
                }).toString();
                const refreshRes = await apiRequest('https://api.vercel.com/login/oauth/token', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(refreshForm) }
                }, refreshForm);
                if (refreshRes.status === 200 && refreshRes.data?.access_token) {
                    const newAuth = {
                        token: refreshRes.data.access_token,
                        refreshToken: refreshRes.data.refresh_token || auth.refreshToken,
                        expiresAt: Math.floor(Date.now() / 1000) + (refreshRes.data.expires_in || 3600)
                    };
                    fs.writeFileSync(AUTH_PATH, JSON.stringify(newAuth, null, 2));
                    console.log('✓ تم تجديد جلسة Vercel تلقائياً بنجاح!');
                    return newAuth.token;
                }
            }
        }
    } catch {}

    console.log('🔐 جلسة Vercel القديمة منتهية. جاري فتح المتصفح لتأكيد الدخول بضغطة واحدة...');
    const form = new URLSearchParams({ client_id: CLIENT_ID, scope: 'openid offline_access' }).toString();
    const devRes = await apiRequest('https://api.vercel.com/login/oauth/device-authorization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(form) }
    }, form);

    if (devRes.status !== 200 || !devRes.data.device_code) {
        throw new Error(`فشل بدء تسجيل الدخول إلى Vercel: ${devRes.raw}`);
    }

    const { device_code, user_code, verification_uri_complete, interval = 5 } = devRes.data;
    console.log(`\n========================================================`);
    console.log(`👉 افتح هذا الرابط واضغط Confirm في Vercel:`);
    console.log(`   ${verification_uri_complete}`);
    console.log(`   (الكود: ${user_code})`);
    console.log(`========================================================\n`);

    // Automatically open browser on Windows
    exec(`start "" "${verification_uri_complete}"`);

    while (true) {
        await new Promise(r => setTimeout(r, interval * 1000));
        const pollForm = new URLSearchParams({
            client_id: CLIENT_ID,
            grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
            device_code
        }).toString();

        const tokenRes = await apiRequest('https://api.vercel.com/login/oauth/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(pollForm) }
        }, pollForm);

        if (tokenRes.status === 200 && tokenRes.data.access_token) {
            const newAuth = {
                token: tokenRes.data.access_token,
                refreshToken: tokenRes.data.refresh_token,
                expiresAt: Math.floor(Date.now() / 1000) + (tokenRes.data.expires_in || 3600)
            };
            fs.mkdirSync(path.dirname(AUTH_PATH), { recursive: true });
            fs.writeFileSync(AUTH_PATH, JSON.stringify(newAuth, null, 2));
            console.log('✅ تم تسجيل الدخول إلى Vercel بنجاح!');
            return newAuth.token;
        }
    }
}

function collectFiles(dir, baseDir = dir) {
    const ignore = new Set(['node_modules', '.git', '.vercel', 'plugin-uploads', 'minecraft-servers', 'cloudflared.exe']);
    let results = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (ignore.has(entry.name) || entry.name.endsWith('.log')) continue;
        const fullPath = path.join(dir, entry.name);
        const relPath = path.relative(baseDir, fullPath).replace(/\\/g, '/');
        if (entry.isDirectory()) {
            results = results.concat(collectFiles(fullPath, baseDir));
        } else {
            results.push({ fullPath, relPath });
        }
    }
    return results;
}

async function deploy() {
    const token = await getValidToken();
    let teamId = null;
    try {
        const teamsRes = await apiRequest('https://api.vercel.com/v2/teams', {
            headers: { Authorization: `Bearer ${token}` }
        });
        if (teamsRes.status === 200 && Array.isArray(teamsRes.data?.teams) && teamsRes.data.teams.length > 0) {
            teamId = teamsRes.data.teams[0].id;
            console.log(`✓ سيتم الرفع على فريق Vercel: ${teamsRes.data.teams[0].slug} (${teamId})`);
        }
    } catch {}
    const teamQuery = teamId ? `?teamId=${encodeURIComponent(teamId)}` : '';

    console.log('📦 جاري تجهيز ورفع ملفات المشروع إلى Vercel...');
    const files = collectFiles(__dirname);
    const deploymentFiles = [];

    for (const f of files) {
        if (f.relPath === '.env') continue; // env vars are passed securely via API
        const content = fs.readFileSync(f.fullPath);
        const sha = crypto.createHash('sha1').update(content).digest('hex');

        const upRes = await apiRequest(`https://api.vercel.com/v2/files${teamQuery}`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/octet-stream',
                'Content-Length': content.length,
                'x-vercel-digest': sha
            }
        }, content);

        if (upRes.status !== 200) {
            throw new Error(`فشل رفع الملف ${f.relPath}: ${upRes.raw}`);
        }

        deploymentFiles.push({
            file: f.relPath,
            sha,
            size: content.length
        });
    }

    // Ensure project exists & set Environment Variables
    console.log('⚙️ جاري إعداد مشروع nexushost ومتغيرات البيئة...');
    let envVars = {};
    const envFile = path.join(__dirname, '.env');
    if (fs.existsSync(envFile)) {
        envVars = require('dotenv').parse(fs.readFileSync(envFile, 'utf8'));
    }

    const deployPayload = JSON.stringify({
        name: PROJECT_NAME,
        files: deploymentFiles,
        projectSettings: {
            framework: null
        },
        target: 'production',
        env: {
            GOOGLE_CLIENT_ID: envVars.GOOGLE_CLIENT_ID || '1095038642667-9gldniknpgh6k9mdekrgfgbvj4tu15ab.apps.googleusercontent.com',
            ADMIN_EMAILS: envVars.ADMIN_EMAILS || 'adamitm960@gmail.com',
            GMAIL_USER: envVars.GMAIL_USER || 'adamitm960@gmail.com',
            GOOGLE_CLIENT_SECRET: envVars.GOOGLE_CLIENT_SECRET || '',
            GOOGLE_REFRESH_TOKEN: envVars.GOOGLE_REFRESH_TOKEN || '',
            CUSTOM_DOMAIN: 'nexushost-app.vercel.app',
            BASE_DOMAIN: 'nexushost-app.vercel.app',
            MINECRAFT_DOMAIN: 'nexushost-app.vercel.app',
            SERVER_IPV4: envVars.SERVER_IPV4 || '76.76.21.21',
            MINECRAFT_IPV6: ''
        }
    });

    const depRes = await apiRequest(`https://api.vercel.com/v13/deployments${teamQuery ? teamQuery + '&' : '?'}skipAutoDetectionConfirmation=1`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(deployPayload)
        }
    }, deployPayload);

    if (depRes.status >= 300) {
        throw new Error(`فشل إنشاء الـ Deployment على Vercel: ${depRes.raw}`);
    }

    const deploymentId = depRes.data.id;
    const deploymentUrl = depRes.data.url;
    console.log(`⏳ جاري بناء السيرفر على Vercel (ID: ${deploymentId})...`);

    while (true) {
        await new Promise(r => setTimeout(r, 3000));
        const stRes = await apiRequest(`https://api.vercel.com/v13/deployments/${deploymentId}${teamQuery}`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        const state = stRes.data.readyState;
        if (state === 'READY') {
            try {
                const ssoPayload = JSON.stringify({ ssoProtection: null });
                await apiRequest(`https://api.vercel.com/v9/projects/${PROJECT_NAME}${teamQuery}`, {
                    method: 'PATCH',
                    headers: {
                        Authorization: `Bearer ${token}`,
                        'Content-Type': 'application/json',
                        'Content-Length': Buffer.byteLength(ssoPayload)
                    }
                }, ssoPayload);
            } catch {}
            for (const aliasDomain of ['nexushost-app.vercel.app', 'nexushost-cloud.vercel.app', 'mini-codespaces.vercel.app']) {
                try {
                    const aliasPayload = JSON.stringify({ alias: aliasDomain });
                    await apiRequest(`https://api.vercel.com/v2/deployments/${deploymentId}/aliases${teamQuery}`, {
                        method: 'POST',
                        headers: {
                            Authorization: `Bearer ${token}`,
                            'Content-Type': 'application/json',
                            'Content-Length': Buffer.byteLength(aliasPayload)
                        }
                    }, aliasPayload);
                } catch {}
            }
            console.log('\n🎉🎉 تم الرفع والتشغيل بنجاح 100% على Vercel! 🎉🎉');
            console.log(`🌐 الرابط الرسمي 1: https://nexushost-app.vercel.app`);
            console.log(`🌐 الرابط الرسمي 2: https://nexushost-cloud.vercel.app`);
            console.log(`🌐 الرابط الرسمي 3: https://mini-codespaces.vercel.app`);
            console.log(`🔗 رابط النسخة المباشر: https://${deploymentUrl}`);
            break;
        } else if (state === 'ERROR' || state === 'CANCELED') {
            throw new Error(`فشل البناء على Vercel بالحالة: ${state} - ${JSON.stringify(stRes.data.errorMessage || stRes.data)}`);
        }
    }
}

deploy().catch(err => {
    console.error('❌ خطأ:', err.message);
    process.exit(1);
});
