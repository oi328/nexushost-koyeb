document.addEventListener('DOMContentLoaded', () => {
    let user = localStorage.getItem('nexushost-user');
    const app = document.getElementById('minecraft-app');
    const login = document.getElementById('minecraft-login');
    const select = document.getElementById('page-server-select');
    const fileSelect = document.getElementById('page-file-select');
    const fileContent = document.getElementById('page-file-content');
    const fileBrowser = document.getElementById('page-file-browser');
    const status = document.getElementById('page-status');
    let servers = [];

    function checkAuth() {
        user = localStorage.getItem('nexushost-user');
        if (!user || !user.trim()) {
            app.classList.add('hidden');
            login.classList.remove('hidden');
            servers = [];
            select.innerHTML = '<option value="">لا توجد خوادم</option>';
            renderServerAddress(null);
            document.getElementById('page-overview-status').textContent = 'غير محدد';
            document.getElementById('page-overview-address').textContent = '-';
            const directEl = document.getElementById('page-overview-direct-ip');
            if (directEl) directEl.textContent = '-';
            const logEl = document.getElementById('page-logs');
            if (logEl) logEl.value = '';
            if (fileBrowser) fileBrowser.innerHTML = '';
            return false;
        }
        app.classList.remove('hidden');
        login.classList.add('hidden');
        document.getElementById('minecraft-user').textContent = user;
        return true;
    }

    if (!checkAuth()) return;

    const setStatus = (message, error = false) => {
        status.textContent = message;
        status.style.color = error ? '#f87171' : '#34d399';
    };
    const cleanConsoleText = (value) => String(value || '').replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '');
    const current = () => servers.find((server) => String(server.id) === String(select.value));
    const json = async (url, options) => { const response = await fetch(url, options); const data = await response.json().catch(() => ({})); return { response, data }; };

    let currentBaseDomain = 'localho.st';
    let currentDirectHost = '127.0.0.1';

    function getServerPrimaryAddress(server) {
        if (!server) return '-';
        if (server.fullDomain) return server.fullDomain;
        if (server.connectAddress) return server.connectAddress;
        const sub = server.subdomain || `mc-${server.externalPort}`;
        const domain = currentBaseDomain || 'localho.st';
        return `${sub}.${domain}`;
    }

    function getServerDirectAddress(server) {
        if (!server) return '-';
        if (server.directAddress) return server.directAddress;
        const host = currentDirectHost || '127.0.0.1';
        return `${host}:${server.externalPort}`;
    }

    // Fetch server info
    async function loadServerInfo() {
        try {
            const result = await json('/api/server-info');
            if (result.data.baseDomain) currentBaseDomain = result.data.baseDomain;
            if (result.data.directHost) currentDirectHost = result.data.directHost;
        } catch {}
    }

    function renderServerAddress(server) {
        const addrEl = document.getElementById('page-server-address');
        if (!addrEl) return;
        if (!server) {
            addrEl.textContent = 'لا يوجد سيرفر محدد';
            return;
        }
        addrEl.textContent = getServerPrimaryAddress(server);
    }

    const MC_CACHE_KEY = () => `nexushost-mc-servers-${user}`;
    const MC_DELETED_KEY = () => `nexushost-mc-deleted-${user}`;

    function getLocalCachedServers() {
        try { return JSON.parse(localStorage.getItem(MC_CACHE_KEY()) || '[]'); } catch { return []; }
    }
    function setLocalCachedServers(list) {
        try { localStorage.setItem(MC_CACHE_KEY(), JSON.stringify(list || [])); } catch {}
    }
    function getDeletedIds() {
        try { return new Set(JSON.parse(localStorage.getItem(MC_DELETED_KEY()) || '[]')); } catch { return new Set(); }
    }
    function markIdDeleted(id) {
        try {
            const s = getDeletedIds();
            s.add(String(id));
            localStorage.setItem(MC_DELETED_KEY(), JSON.stringify([...s]));
        } catch {}
    }

    async function loadServers() {
        const prevSelectedId = select.value;
        await loadServerInfo();
        const result = await json(`/api/minecraft?email=${encodeURIComponent(user)}`);
        let apiServers = Array.isArray(result.data.servers) ? result.data.servers : [];
        const cachedServers = getLocalCachedServers();
        const deletedIds = getDeletedIds();

        // Merge cached servers that may have been lost on a Vercel cold start, while always trusting live API status & addresses
        const activeBase = result.data.baseDomain || currentBaseDomain || window.location.hostname || 'nexushost-app.vercel.app';
        const mergedMap = new Map();
        apiServers.forEach(s => { if (!deletedIds.has(String(s.id))) mergedMap.set(String(s.id), s); });
        let needsResync = false;
        cachedServers.forEach(s => {
            if (s && s.id && !deletedIds.has(String(s.id)) && !mergedMap.has(String(s.id))) {
                const sub = (s.subdomain || `mc-${s.externalPort}`).split('.')[0];
                s.subdomain = sub;
                s.fullDomain = `${sub}.${activeBase}`;
                s.address = s.fullDomain;
                s.connectAddress = s.fullDomain;
                s.directAddress = `localhost:${s.externalPort}`;
                mergedMap.set(String(s.id), s);
                needsResync = true;
            }
        });

        servers = Array.from(mergedMap.values());
        setLocalCachedServers(servers);

        if (needsResync && servers.length > 0) {
            await json('/api/sync-state', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: user, servers })
            }).catch(() => {});
        }

        currentBaseDomain = result.data.baseDomain || currentBaseDomain;
        currentDirectHost = result.data.directHost || currentDirectHost;
        const suffixEl = document.getElementById('page-subdomain-domain-suffix');
        if (suffixEl) suffixEl.textContent = `.${currentBaseDomain}`;

        ['page-ram', 'page-cpu'].forEach((id) => {
            document.querySelectorAll(`#${id} option`).forEach((option) => {
                option.hidden = false;
                option.disabled = false;
            });
        });
        select.innerHTML = servers.length ? servers.map((server) => {
            const addr = getServerPrimaryAddress(server);
            return `<option value="${server.id}">${server.name} — ${addr} (${server.status})</option>`;
        }).join('') : '<option value="">لا توجد خوادم</option>';

        if (prevSelectedId && servers.some(s => String(s.id) === String(prevSelectedId))) {
            select.value = prevSelectedId;
        } else if (servers.length > 0) {
            select.value = servers[servers.length - 1].id;
        }

        const server = current();
        renderServerAddress(server);
        const primaryAddr = getServerPrimaryAddress(server);
        const directAddr = getServerDirectAddress(server);
        document.getElementById('page-overview-status').textContent = server?.status || 'غير محدد';
        document.getElementById('page-overview-address').textContent = primaryAddr;
        const directEl = document.getElementById('page-overview-direct-ip');
        if (directEl) directEl.textContent = directAddr;
        document.getElementById('page-overview-version').textContent = server?.serverVersion || '-';
        document.getElementById('page-overview-resources').textContent = server ? `${server.ram} RAM / ${server.cpus} CPU` : '-';
        await loadFiles();
        await loadLogs();
        await loadWorlds();
    }


    let currentFilePath = '';

    async function loadFiles() {
        const server = current();
        if (!server) { fileSelect.innerHTML = '<option value="">لا توجد ملفات</option>'; fileContent.value = ''; return; }
        const result = await json(`/api/minecraft/files?email=${encodeURIComponent(user)}&serverId=${server.id}`);
        const filter = document.getElementById('page-file-filter').value.trim().toLowerCase();
        
        const allEntries = result.data.entries || [];
        let visibleEntries = [];
        
        if (filter) {
            visibleEntries = allEntries.filter((entry) => entry.path.toLowerCase().includes(filter));
        } else {
            visibleEntries = allEntries.filter(entry => {
                if (!entry.path.startsWith(currentFilePath)) return false;
                const relativePath = entry.path.slice(currentFilePath.length);
                if (relativePath === '') return false; // self
                const parts = relativePath.split('/');
                return parts.length === 1; // directly inside
            });
            if (currentFilePath !== '') {
                visibleEntries.unshift({ type: 'back', path: '..' });
            }
        }

        const files = allEntries.filter((entry) => entry.type === 'file');
        
        fileBrowser.innerHTML = visibleEntries.length ? visibleEntries.map((entry) => {
            if (entry.type === 'back') {
                return `<div class="file-row folder-row">
                    <span class="file-icon">🔙</span>
                    <strong class="file-name">.. (رجوع)</strong>
                    <span class="file-kind">رجوع</span>
                    <button class="file-enter-btn" type="button" data-path="..">فتح</button>
                </div>`;
            }
            const isFolder = entry.type === 'folder';
            const name = entry.path.split('/').pop();
            return `<div class="file-row ${isFolder ? 'folder-row' : ''}">
                <span class="file-icon">${isFolder ? '📁' : '📄'}</span>
                <strong class="file-name">${name}${isFolder ? '/' : ''}</strong>
                <span class="file-kind">${isFolder ? 'مجلد' : 'ملف'}</span>
                <div class="file-actions">
                    ${isFolder
                        ? `<button class="file-enter-btn file-btn" type="button" data-path="${entry.path}">📂 فتح</button>`
                        : `<button class="file-open-btn file-btn" type="button" data-file="${entry.path}">✏️ تعديل</button>
                           <button class="file-download-btn file-btn" type="button" data-path="${entry.path}">⬇️ تحميل</button>`}
                    <button class="file-rename-btn file-btn" type="button" data-path="${entry.path}" data-name="${name}">✏️ إعادة تسمية</button>
                    <button class="file-delete-btn file-btn" type="button" data-path="${entry.path}" data-name="${name}">🗑️ حذف</button>
                </div>
            </div>`;
        }).join('') : '<div class="file-empty">لا توجد ملفات أو مجلدات</div>';

        // Upload button bar
        const uploadBarId = 'page-file-upload-bar';
        let uploadBar = document.getElementById(uploadBarId);
        if (!uploadBar) {
            uploadBar = document.createElement('div');
            uploadBar.id = uploadBarId;
            uploadBar.style.cssText = 'margin:8px 0;display:flex;gap:8px;align-items:center;';
            uploadBar.innerHTML = `
                <label style="cursor:pointer;background:rgba(99,102,241,0.2);border:1px solid rgba(99,102,241,0.4);color:#a5b4fc;padding:5px 12px;border-radius:6px;font-size:0.8rem;">
                    ⬆️ رفع ملف
                    <input type="file" id="page-upload-file-input" style="display:none;">
                </label>
                <span id="page-upload-status" style="font-size:0.75rem;color:#94a3b8;"></span>`;
            fileBrowser.parentElement.insertBefore(uploadBar, fileBrowser);

            document.getElementById('page-upload-file-input').addEventListener('change', async (e) => {
                const file = e.target.files[0];
                if (!file) return;
                const server = current();
                if (!server) return;
                const statusEl = document.getElementById('page-upload-status');
                statusEl.textContent = `جاري رفع ${file.name}…`;
                const form = new FormData();
                form.append('email', user);
                form.append('serverId', server.id);
                form.append('folder', currentFilePath.replace(/\/$/, ''));
                form.append('file', file);
                const result = await fetch('/api/minecraft/upload-file', { method: 'POST', body: form }).then(r => r.json());
                e.target.value = '';
                if (result.file) {
                    statusEl.textContent = `✅ تم رفع: ${result.file}`;
                    await loadFiles();
                } else {
                    statusEl.textContent = `❌ ${result.error || 'خطأ في الرفع'}`;
                }
            });
        }

        fileSelect.innerHTML = allEntries.length
            ? allEntries.map((entry) => entry.type === 'folder'
                ? `<option value="" disabled>📁 ${entry.path}/</option>`
                : `<option value="${entry.path}">📄 ${entry.path}</option>`).join('')
            : '<option value="">لا توجد ملفات أو مجلدات</option>';
            
        fileBrowser.querySelectorAll('.file-open-btn').forEach((button) => button.addEventListener('click', async () => {
            fileSelect.value = button.dataset.file;
            await loadFile();
            fileContent.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }));

        fileBrowser.querySelectorAll('.file-enter-btn').forEach((button) => button.addEventListener('click', async () => {
            const path = button.dataset.path;
            if (path === '..') {
                const parts = currentFilePath.split('/');
                parts.pop(); // remove trailing empty/current dir
                parts.pop(); // remove parent dir
                currentFilePath = parts.length > 0 ? parts.join('/') + '/' : '';
            } else {
                currentFilePath = path + '/';
            }
            document.getElementById('page-file-filter').value = '';
            await loadFiles();
        }));

        // Rename
        fileBrowser.querySelectorAll('.file-rename-btn').forEach((button) => button.addEventListener('click', async () => {
            const oldPath = button.dataset.path;
            const oldName = button.dataset.name;
            const newName = prompt(`إعادة تسمية "${oldName}" إلى:`, oldName);
            if (!newName || newName === oldName) return;
            const server = current();
            const result = await json('/api/minecraft/rename', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: user, serverId: server.id, oldPath, newName })
            });
            if (result.data.success) { setStatus(`✅ تمت إعادة التسمية إلى: ${newName}`); await loadFiles(); }
            else setStatus(`❌ ${result.data.error}`, true);
        }));

        // Delete
        fileBrowser.querySelectorAll('.file-delete-btn').forEach((button) => button.addEventListener('click', async () => {
            const targetPath = button.dataset.path;
            const targetName = button.dataset.name;
            if (!confirm(`هل أنت متأكد من حذف "${targetName}"؟ هذا الإجراء لا يمكن التراجع عنه!`)) return;
            const server = current();
            const result = await json('/api/minecraft/delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: user, serverId: server.id, path: targetPath })
            });
            if (result.data.success) { setStatus(`✅ تم حذف: ${targetName}`); await loadFiles(); }
            else setStatus(`❌ ${result.data.error}`, true);
        }));

        // Download
        fileBrowser.querySelectorAll('.file-download-btn').forEach((button) => button.addEventListener('click', () => {
            const server = current();
            if (!server) return;
            const url = `/api/minecraft/download-file?email=${encodeURIComponent(user)}&serverId=${server.id}&file=${encodeURIComponent(button.dataset.path)}`;
            const a = document.createElement('a'); a.href = url; a.download = ''; document.body.appendChild(a); a.click(); a.remove();
        }));
    }

    async function loadFile() {
        const server = current();
        if (!server || !fileSelect.value) return;
        const result = await json(`/api/minecraft/file-content?email=${encodeURIComponent(user)}&serverId=${server.id}&file=${encodeURIComponent(fileSelect.value)}`);
        fileContent.value = result.data.content || '';
    }

    let customLogAppends = '';

    async function loadLogs() {
        const server = current();
        if (!server) return;
        const result = await json(`/api/minecraft/${server.id}/logs?email=${encodeURIComponent(user)}`);
        const logs = cleanConsoleText(result.data.logs || result.data.error || '');
        document.getElementById('page-logs').value = logs + (customLogAppends ? '\n\n--- أوامرك المُرسلة ---\n' + customLogAppends.trim() : '');
        if (server.status === 'running' && /Done \(/.test(logs)) {
            setStatus('السيرفر جاهز ويمكن تنفيذ الأوامر الآن.');
        }
        await loadBotStatus();
    }

    async function loadBotStatus() {
        const server = current();
        if (!server) return;
        const result = await json(`/api/minecraft/${server.id}/bot?email=${encodeURIComponent(user)}`);
        document.getElementById('page-bot-status').textContent = result.data.connected
            ? `البوت متصل: ${result.data.username}`
            : 'البوت غير متصل';
    }

    async function action(actionName) {
        const server = current();
        if (!server) return setStatus('اختر سيرفرًا أولًا.', true);
        setStatus(actionName === 'start' ? 'جاري تشغيل السيرفر... انتظر حتى يكتمل الإقلاع.' : 'جاري تحديث حالة السيرفر...');
        const result = await json(`/api/minecraft/${server.id}/action`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: user, action: actionName }) });
        setStatus(result.data.error || 'تم تحديث حالة السيرفر.', !result.response.ok);
        await loadServers();
        if (actionName === 'start' && result.response.ok) {
            setStatus('جاري تجهيز Minecraft...');
            window.setTimeout(async () => {
                await loadServers();
                await loadLogs();
            }, 5000);
        }
    }

    document.getElementById('page-create').addEventListener('click', async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        button.textContent = 'جاري الإنشاء...';
        const subdomainInput = document.getElementById('page-server-subdomain');
        const requestedSubdomain = subdomainInput ? subdomainInput.value.trim() : '';
        const portInput = document.getElementById('page-server-port');
        const requestedPort = portInput && portInput.value ? parseInt(portInput.value.trim(), 10) : undefined;

        const result = await json('/api/minecraft/create', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
            email: user,
            name: document.getElementById('page-server-name').value || 'Nexus Server',
            subdomain: requestedSubdomain,
            port: requestedPort,
            softwareVersion: document.getElementById('page-software').value,
            serverVersion: document.getElementById('page-version').value,
            ram: document.getElementById('page-ram').value,
            cpus: document.getElementById('page-cpu').value,
            onlineMode: false,
            gamemode: 'survival',
            difficulty: 'normal'
        }) });

        if (result.response.ok && result.data.server) {
            if (subdomainInput) subdomainInput.value = '';
            if (portInput) portInput.value = '';
            const created = result.data.server;
            const cached = getLocalCachedServers().filter(s => String(s.id) !== String(created.id));
            cached.push(created);
            setLocalCachedServers(cached);
        }

        setStatus(result.data.error || (result.data.server ? `تم إنشاء ${result.data.server.name}` : 'فشل الإنشاء.'), !result.response.ok);
        button.disabled = false;
        button.textContent = 'إنشاء السيرفر';
        await loadServers();
        if (result.data?.server?.id) {
            select.value = result.data.server.id;
            select.dispatchEvent(new Event('change'));
        }
    });

    select.addEventListener('change', async () => {
        const server = current();
        renderServerAddress(server);
        const primaryAddr = getServerPrimaryAddress(server);
        const directAddr = getServerDirectAddress(server);
        document.getElementById('page-overview-status').textContent = server?.status || 'غير محدد';
        document.getElementById('page-overview-address').textContent = primaryAddr;
        const directEl = document.getElementById('page-overview-direct-ip');
        if (directEl) directEl.textContent = directAddr;
        document.getElementById('page-overview-version').textContent = server?.serverVersion || '-';
        document.getElementById('page-overview-resources').textContent = server ? `${server.ram} RAM / ${server.cpus} CPU` : '-';
        currentFilePath = '';
        customLogAppends = '';
        await loadFiles();
        await loadLogs();
        await loadWorlds();
    });

    async function copyToClipboard(text) {
        if (!text) return false;
        if (navigator.clipboard && window.isSecureContext) {
            try {
                await navigator.clipboard.writeText(text);
                return true;
            } catch (e) {
                console.warn('navigator.clipboard failed:', e);
            }
        }
        try {
            const textarea = document.createElement('textarea');
            textarea.value = text;
            textarea.style.position = 'fixed';
            textarea.style.left = '-9999px';
            textarea.style.top = '-9999px';
            textarea.style.opacity = '0';
            document.body.appendChild(textarea);
            textarea.focus();
            textarea.select();
            const success = document.execCommand('copy');
            document.body.removeChild(textarea);
            return success;
        } catch (err) {
            console.error('execCommand copy fallback failed:', err);
            return false;
        }
    }

    const copyAddrBtn = document.getElementById('page-copy-address');
    if (copyAddrBtn) copyAddrBtn.addEventListener('click', async () => {
        const server = current();
        if (!server) return setStatus('اختر سيرفرًا أولًا.', true);
        const addressToCopy = getServerPrimaryAddress(server);
        const ok = await copyToClipboard(addressToCopy);
        if (ok) {
            const original = copyAddrBtn.textContent;
            copyAddrBtn.textContent = '✓ تم النسخ!';
            setStatus(`تم نسخ العنوان: ${addressToCopy}`);
            setTimeout(() => { copyAddrBtn.textContent = original; }, 2000);
        } else {
            setStatus('تعذر نسخ العنوان إلى الحافظة.', true);
        }
    });

    const copySubBtn = document.getElementById('page-copy-subdomain');
    if (copySubBtn) copySubBtn.addEventListener('click', async () => {
        const server = current();
        if (!server) return setStatus('اختر سيرفرًا أولًا.', true);
        const addr = getServerPrimaryAddress(server);
        const ok = await copyToClipboard(addr);
        if (ok) {
            const original = copySubBtn.textContent;
            copySubBtn.textContent = '✓ تم النسخ!';
            setStatus(`تم نسخ ساب دومين السيرفر: ${addr}`);
            setTimeout(() => { copySubBtn.textContent = original; }, 2000);
        } else {
            setStatus('تعذر نسخ ساب دومين السيرفر.', true);
        }
    });

    const copyIpBtn = document.getElementById('page-copy-direct-ip');
    if (copyIpBtn) copyIpBtn.addEventListener('click', async () => {
        const server = current();
        if (!server) return setStatus('اختر سيرفرًا أولًا.', true);
        const addr = getServerDirectAddress(server);
        const ok = await copyToClipboard(addr);
        if (ok) {
            const original = copyIpBtn.textContent;
            copyIpBtn.textContent = '✓ تم النسخ!';
            setStatus(`تم نسخ الآيبي المباشر: ${addr}`);
            setTimeout(() => { copyIpBtn.textContent = original; }, 2000);
        } else {
            setStatus('تعذر نسخ الآيبي المباشر.', true);
        }
    });

    const subInput = document.getElementById('page-server-subdomain');
    if (subInput) {
        subInput.addEventListener('input', (e) => {
            e.target.value = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '');
        });
    }
    fileSelect.addEventListener('change', loadFile);
    document.getElementById('page-file-filter').addEventListener('input', loadFiles);
    document.getElementById('page-refresh-files').addEventListener('click', loadFiles);
    document.getElementById('page-content-search-btn').addEventListener('click', async () => {
        const server = current();
        const query = document.getElementById('page-content-search').value.trim();
        const resultsBox = document.getElementById('page-content-results');
        if (!server || !query) return setStatus('اختر سيرفرًا واكتب كلمة للبحث.', true);

        const result = await json(`/api/minecraft/search?email=${encodeURIComponent(user)}&serverId=${encodeURIComponent(server.id)}&q=${encodeURIComponent(query)}`);
        resultsBox.innerHTML = (result.data.results || []).map((item) => `<button class="content-result" type="button" data-file="${item.file}"><strong>${item.file}:${item.line}</strong><span>${item.content}</span></button>`).join('') || '<p>لا توجد نتائج.</p>';
        resultsBox.querySelectorAll('.content-result').forEach((button) => button.addEventListener('click', async () => {
            fileSelect.value = button.dataset.file;
            await loadFile();
        }));
    });

    document.querySelectorAll('.mc-tab').forEach((tab) => tab.addEventListener('click', () => {
        document.querySelectorAll('.mc-tab').forEach((item) => item.classList.toggle('active', item === tab));
        document.querySelectorAll('.mc-tab-panel').forEach((panel) => panel.classList.toggle('active', panel.dataset.panel === tab.dataset.tab));
        if (tab.dataset.tab === 'worlds') {
            loadWorlds();
        }
        if (tab.dataset.tab === 'plugins') {
            const resultsBox = document.getElementById('page-plugin-results');
            if (resultsBox && !resultsBox.children.length) {
                searchPlugins('LuckPerms');
            }
        }
    }));
    document.getElementById('page-load-file').addEventListener('click', loadFile);
    document.getElementById('page-save-file').addEventListener('click', async () => {
        const server = current();
        if (!server || !fileSelect.value) return setStatus('اختر ملفًا أولًا.', true);
        const result = await json('/api/minecraft/save-file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: user, serverId: server.id, file: fileSelect.value, content: fileContent.value }) });
        setStatus(result.data.error || 'تم حفظ الملف داخل السيرفر.', !result.response.ok);
    });
    document.getElementById('page-start').addEventListener('click', () => action('start'));
    document.getElementById('page-stop').addEventListener('click', () => action('stop'));
    document.getElementById('page-refresh').addEventListener('click', loadServers);

    document.getElementById('page-delete').addEventListener('click', async () => {
        const server = current();
        if (!server || !window.confirm(`حذف ${server.name} نهائيًا؟`)) return;
        markIdDeleted(server.id);
        setLocalCachedServers(getLocalCachedServers().filter(s => String(s.id) !== String(server.id)));
        const result = await json(`/api/minecraft/${server.id}?email=${encodeURIComponent(user)}`, { method: 'DELETE' });
        setStatus(result.data.error || 'تم حذف السيرفر.', !result.response.ok);
        await loadServers();
    });

    async function botRequest(path, body = {}) {
        const server = current();
        if (!server) return setStatus('اختر سيرفرًا أولًا.', true);
        const result = await json(`/api/minecraft/${server.id}/bot/${path}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: user, ...body })
        });
        setStatus(result.data.error || 'تم تنفيذ أمر البوت.', !result.response.ok);
        await loadBotStatus();
    }

    document.getElementById('page-bot-connect').addEventListener('click', () => botRequest('connect', { username: document.getElementById('page-bot-name').value }));
    document.getElementById('page-bot-disconnect').addEventListener('click', () => botRequest('disconnect'));
    document.getElementById('page-bot-chat-send').addEventListener('click', async () => {
        const input = document.getElementById('page-bot-chat');
        await botRequest('chat', { message: input.value });
        input.value = '';
    });

    document.getElementById('page-console-send').addEventListener('click', async () => {
        const server = current();
        const input = document.getElementById('page-console-command');
        if (!server || !input.value.trim()) return setStatus('اختر سيرفرًا واكتب أمرًا.', true);
        if (server.status !== 'running') {
            return setStatus('السيرفر متوقف. اضغط تشغيل أولًا وانتظر حتى يصبح جاهزًا.', true);
        }
        if (input.value.trim().toLowerCase() === 'tab') {
            input.value = '';
            return setStatus('Tab اختصار للإكمال داخل اللعبة، وليس أمرًا في Console. اكتب أمرًا مثل list أو say Hello.', true);
        }
        const result = await json(`/api/minecraft/${server.id}/command`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: user, command: input.value.trim() })
        });
        setStatus(result.data.error || result.data.output || 'تم تنفيذ الأمر.', !result.response.ok);
        if (result.response.ok) {
            const newLog = `> ${result.data.command || input.value.trim()}\n${result.data.output || ''}`.trim();
            customLogAppends += `\n${newLog}\n`;
            
            const logs = document.getElementById('page-logs');
            logs.value = `${logs.value}\n${newLog}`.trim();
            logs.scrollTop = logs.scrollHeight;
            input.value = '';
        }
    });

    document.getElementById('page-console-command').addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            document.getElementById('page-console-send').click();
        }
    });

    function formatPluginDownloads(count) {
        if (!count || count <= 0) return '0';
        if (count >= 1000000) return (count / 1000000).toFixed(1) + 'M';
        if (count >= 1000) return (count / 1000).toFixed(1) + 'K';
        return String(count);
    }

    async function searchPlugins(queryText) {
        const inputEl = document.getElementById('page-plugin-search');
        if (queryText !== undefined && inputEl) inputEl.value = queryText;
        const query = (inputEl ? inputEl.value : (queryText || '')).trim();
        const source = document.getElementById('page-plugin-source')?.value || 'aternos';
        const server = current();
        const resultsEl = document.getElementById('page-plugin-results');
        const searchBtn = document.getElementById('page-plugin-search-btn');

        if (!query) {
            if (resultsEl) resultsEl.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:16px;">يرجى كتابة اسم بلوجين للبحث أو النقر على أحد البلوجينات الشائعة أعلاه.</p>';
            return;
        }

        if (searchBtn) {
            searchBtn.disabled = true;
            searchBtn.textContent = '⏳ جاري البحث...';
        }
        if (resultsEl) resultsEl.innerHTML = '<div style="text-align:center;padding:24px;color:var(--text-muted);">جاري البحث في مستودع أترنوس (SpigotMC)...</div>';

        try {
            const result = await json(`/api/minecraft/plugins/search?email=${encodeURIComponent(user)}&serverId=${encodeURIComponent(server?.id || '')}&q=${encodeURIComponent(query)}&source=${encodeURIComponent(source)}`);
            const plugins = result?.data?.results || [];

            if (!plugins.length) {
                if (resultsEl) resultsEl.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:20px;">لم يتم العثور على أي بلوجين مطابق في مستودع أترنوس. جرب كتابة اسم آخر أو اختيار أحد البلوجينات الشائعة أعلاه.</p>';
                return;
            }

            if (resultsEl) {
                resultsEl.innerHTML = plugins.map((plugin) => {
                    const isAternos = plugin.sourceType === 'aternos';
                    const sourceBadge = isAternos 
                        ? '<span class="plugin-source-badge source-aternos">🟢 مستودع اتيرنوس (SpigotMC)</span>'
                        : '<span class="plugin-source-badge source-modrinth">🔵 Modrinth</span>';
                    
                    const safeName = String(plugin.name || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                    const safeAuthor = String(plugin.author || 'مطور').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                    const safeDesc = String(plugin.description || (isAternos ? 'بلوجين متوافق مع خوادم Spigot / Paper' : 'إضافة متوافقة مع الخادم')).replace(/</g, '&lt;').replace(/>/g, '&gt;');
                    const safeFilename = String(plugin.filename || '').replace(/"/g, '&quot;');
                    const safeUrl = String(plugin.url || '').replace(/"/g, '&quot;');
                    const safeProjectUrl = String(plugin.projectUrl || '').replace(/"/g, '&quot;');

                    const iconHtml = plugin.icon 
                        ? `<img class="plugin-card-icon" src="${plugin.icon.replace(/"/g, '&quot;')}" alt="" onerror="this.style.display='none'">`
                        : '<div class="plugin-card-icon-fallback">🧩</div>';

                    const ratingHtml = plugin.rating ? `<span class="plugin-badge-stat">⭐ ${plugin.rating}</span>` : '';
                    const downloadsHtml = `<span class="plugin-badge-stat">📥 ${formatPluginDownloads(plugin.downloads)}</span>`;
                    const canInstall = Boolean(plugin.isDirectDownload || (plugin.url && !plugin.url.startsWith('https://modrinth.com/')));

                    return `
                        <div class="plugin-card">
                            <div class="plugin-card-main">
                                <div class="plugin-card-header">
                                    ${iconHtml}
                                    <div class="plugin-card-heading">
                                        <div class="plugin-card-title-row">
                                            <strong class="plugin-title">${safeName}</strong>
                                            ${sourceBadge}
                                        </div>
                                        <div class="plugin-card-meta">
                                            <span class="plugin-author">بواسطة: ${safeAuthor}</span>
                                            ${downloadsHtml}
                                            ${ratingHtml}
                                        </div>
                                    </div>
                                </div>
                                <div class="plugin-card-desc" title="${safeDesc}">${safeDesc}</div>
                            </div>
                            <div class="plugin-card-actions">
                                ${safeProjectUrl ? `<a href="${safeProjectUrl}" target="_blank" rel="noopener" class="plugin-btn-link">🔗 تفاصيل</a>` : ''}
                                <button type="button" class="plugin-btn-install" data-url="${safeUrl}" data-name="${safeName.replace(/"/g, '&quot;')}" data-filename="${safeFilename}" ${canInstall ? '' : 'disabled title="يتطلب التحميل اليدوي"'}>
                                    ${canInstall ? '⬇️ تثبيت بالسيرفر' : '⚠️ لا يوجد JAR مباشر'}
                                </button>
                            </div>
                        </div>
                    `;
                }).join('');

                resultsEl.querySelectorAll('.plugin-btn-install:not([disabled])').forEach((btn) => {
                    btn.addEventListener('click', async () => {
                        const activeServer = current();
                        if (!activeServer) return setStatus('اختر سيرفرًا أولًا لتثبيت البلوجين عليه.', true);
                        const originalText = btn.innerHTML;
                        btn.disabled = true;
                        btn.innerHTML = '⏳ جاري التنزيل...';

                        try {
                            const install = await json(`/api/minecraft/${activeServer.id}/plugins/install-url`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                    email: user,
                                    url: btn.dataset.url,
                                    name: btn.dataset.name,
                                    filename: btn.dataset.filename
                                })
                            });

                            if (install.response.ok) {
                                btn.classList.add('plugin-btn-installed');
                                btn.innerHTML = '✅ تم التثبيت!';
                                setStatus(`تم تثبيت البلوجين [${btn.dataset.name}] بنجاح في مجلد /plugins!`, false);
                            } else {
                                btn.disabled = false;
                                btn.innerHTML = originalText;
                                setStatus(install.data?.error || 'فشل تثبيت البلوجين.', true);
                            }
                        } catch (err) {
                            btn.disabled = false;
                            btn.innerHTML = originalText;
                            setStatus('حدث خطأ أثناء تنزيل البلوجين.', true);
                        }
                    });
                });
            }

        } catch (err) {
            if (resultsEl) resultsEl.innerHTML = '<p style="color:#f87171;text-align:center;padding:16px;">حدث خطأ أثناء الاتصال بمحرك بحث البلوجينات. حاول مجدداً.</p>';
        } finally {
            if (searchBtn) {
                searchBtn.disabled = false;
                searchBtn.textContent = '🔍 بحث';
            }
        }
    }

    const pluginSearchBtn = document.getElementById('page-plugin-search-btn');
    if (pluginSearchBtn) {
        pluginSearchBtn.addEventListener('click', () => searchPlugins());
    }

    const pluginSearchInput = document.getElementById('page-plugin-search');
    if (pluginSearchInput) {
        pluginSearchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                searchPlugins();
            }
        });
    }

    const pluginSourceSelect = document.getElementById('page-plugin-source');
    if (pluginSourceSelect) {
        pluginSourceSelect.addEventListener('change', () => {
            const val = document.getElementById('page-plugin-search')?.value.trim();
            if (val) searchPlugins();
        });
    }

    // Handle Quick Tag buttons
    document.querySelectorAll('.quick-tag-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const query = btn.dataset.query;
            searchPlugins(query);
        });
    });

    // Custom JAR URL installation
    const pluginInstallBtn = document.getElementById('page-plugin-install');
    if (pluginInstallBtn) {
        pluginInstallBtn.addEventListener('click', async () => {
            const server = current();
            const url = document.getElementById('page-plugin-url')?.value.trim();
            if (!server || !url) return setStatus('اختر سيرفرًا وأدخل رابط ملف JAR مباشر.', true);
            pluginInstallBtn.disabled = true;
            pluginInstallBtn.textContent = '⏳ جاري التثبيت...';
            try {
                const result = await json(`/api/minecraft/${server.id}/plugins/install-url`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email: user, url })
                });
                setStatus(result.data.error || 'تم تثبيت ملف الـ JAR بنجاح داخل السيرفر.', !result.response.ok);
                if (result.response.ok) {
                    const urlInput = document.getElementById('page-plugin-url');
                    if (urlInput) urlInput.value = '';
                }
            } catch {
                setStatus('حدث خطأ أثناء تنزيل ملف JAR.', true);
            } finally {
                pluginInstallBtn.disabled = false;
                pluginInstallBtn.textContent = 'تثبيت الرابط';
            }
        });
    }

    // ============================================
    // WORLDS & COMBAT SYSTEM LOGIC
    // ============================================
    const combatDescriptions = {
        '1.8.8': '<strong>⚔️ كومبات 1.8.8:</strong> إلغاء مؤقت الضربة (No Cooldown)، ضرب سريع متتالي، إلغاء ضرر الـ Sweep الجماعي، والصد بالسيف الكلاسيكي.',
        '1.21.11': '<strong>🛡️ كومبات 1.21.11:</strong> نظام سرعة الضربات والـ Cooldown، استخدام الدرع لصد الضربات، سلاح الـ Mace، وتأثير Sweep Attack بالسيف.',
        '26.2': '<strong>⚡ كومبات 26.2:</strong> موازنات التحديث الأحدث (Chaos Cubed)، تفاعلات مكعبات السلفور وخصائص القتال والمعدات المطورة لـ 26.2.'
    };

    const combatDescEl = document.getElementById('page-world-combat-desc');
    const combatSelectEl = document.getElementById('page-world-combat');
    if (combatSelectEl && combatDescEl) {
        combatSelectEl.addEventListener('change', () => {
            combatDescEl.innerHTML = combatDescriptions[combatSelectEl.value] || combatDescriptions['1.8.8'];
        });
    }

    async function loadWorlds() {
        const server = current();
        const container = document.getElementById('page-worlds-list');
        if (!container) return;
        if (!server) {
            container.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:20px;">اختر سيرفرًا لعرض العوالم ونظام الكومبات.</p>';
            return;
        }

        container.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:20px;">جاري جلب العوالم...</p>';
        const result = await json(`/api/minecraft/${server.id}/worlds?email=${encodeURIComponent(user)}`);
        const worlds = result.data.worlds || [];

        if (!worlds.length) {
            container.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:20px;">لا توجد عوالم مضافة. يمكنك إنشاء عالمك الأول أعلاه.</p>';
            return;
        }

        container.innerHTML = worlds.map((w) => {
            const combatTagClass = w.combatMode === '1.8.8' ? 'combat-tag-18' : w.combatMode === '26.2' ? 'combat-tag-26' : 'combat-tag-121';
            const combatTitle = w.combatMode === '1.8.8' ? '⚔️ 1.8.8 (Spam Click)' : w.combatMode === '26.2' ? '⚡ 26.2 (Chaos)' : '🛡️ 1.21.11 (Cooldown / Mace)';
            const envArabic = w.environment === 'NETHER' ? 'نذر' : w.environment === 'THE_END' ? 'إند' : w.environment === 'FLAT' ? 'مسطح' : 'عادي';

            return `
            <div class="world-card" data-world="${w.name}">
                <div class="world-card-header">
                    <div>
                        <strong>🌍 ${w.name}</strong>
                        ${w.isDefault ? '<small style="display:block;color:#64748b;font-size:0.75rem;">(عالم افتراضي)</small>' : ''}
                    </div>
                    <span class="world-env-tag">${envArabic}</span>
                </div>

                <div class="world-combat-status">
                    <span class="combat-tag ${combatTagClass}">${combatTitle}</span>
                </div>

                <div class="world-card-controls">
                    <label style="font-size:0.78rem;color:var(--text-muted)">تغيير نظام الكومبات:</label>
                    <select class="world-combat-change-select" data-world="${w.name}">
                        <option value="1.8.8" ${w.combatMode === '1.8.8' ? 'selected' : ''}>⚔️ كومبات 1.8.8 (Spam Click)</option>
                        <option value="1.21.11" ${w.combatMode === '1.21.11' ? 'selected' : ''}>🛡️ كومبات 1.21.11 (Cooldown)</option>
                        <option value="26.2" ${w.combatMode === '26.2' ? 'selected' : ''}>⚡ كومبات 26.2 (Chaos)</option>
                    </select>

                    <div class="world-card-btns">
                        <button class="btn-primary apply-combat-btn" type="button" data-world="${w.name}">تطبيق الكومبات</button>
                        <button class="btn-secondary tp-world-btn" type="button" data-world="${w.name}" title="نقل اللاعب/البوت إلى هذا العالم">🚀 نقل</button>
                        ${!w.isDefault ? `<button class="delete-btn delete-world-btn" type="button" data-world="${w.name}">🗑️</button>` : ''}
                    </div>
                </div>
            </div>
            `;
        }).join('');

        // Attach event listeners to world buttons
        container.querySelectorAll('.apply-combat-btn').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const worldName = btn.dataset.world;
                const selectEl = container.querySelector(`.world-combat-change-select[data-world="${worldName}"]`);
                const newCombat = selectEl ? selectEl.value : '1.8.8';

                btn.disabled = true;
                btn.textContent = 'جاري التطبيق...';
                const res = await json(`/api/minecraft/${server.id}/worlds/set-combat`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email: user, worldName, combatMode: newCombat })
                });
                btn.disabled = false;
                btn.textContent = 'تطبيق الكومبات';
                setStatus(res.data.error || res.data.message || 'تم تحديث نظام الكومبات للعالم.', !res.response.ok);
                await loadWorlds();
            });
        });

        container.querySelectorAll('.tp-world-btn').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const worldName = btn.dataset.world;
                const botName = document.getElementById('page-bot-name')?.value || 'NexusBot';
                btn.disabled = true;
                const res = await json(`/api/minecraft/${server.id}/worlds/teleport`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email: user, worldName, target: botName })
                });
                btn.disabled = false;
                setStatus(res.data.error || res.data.output || `تم إرسال أمر الانتقال إلى ${worldName}.`, !res.response.ok);
            });
        });

        container.querySelectorAll('.delete-world-btn').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const worldName = btn.dataset.world;
                if (!confirm(`هل أنت متأكد من رغبتك في حذف العالم "${worldName}" نهائيًا؟`)) return;
                btn.disabled = true;
                const res = await json(`/api/minecraft/${server.id}/worlds/delete`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email: user, worldName })
                });
                setStatus(res.data.error || res.data.message || `تم حذف العالم "${worldName}".`, !res.response.ok);
                await loadWorlds();
            });
        });
    }

    const createWorldBtn = document.getElementById('page-create-world-btn');
    if (createWorldBtn) {
        createWorldBtn.addEventListener('click', async () => {
            const server = current();
            if (!server) return setStatus('اختر سيرفرًا أولًا.', true);
            const nameInput = document.getElementById('page-world-name');
            const envInput = document.getElementById('page-world-env');
            const combatInput = document.getElementById('page-world-combat');
            const worldName = nameInput ? nameInput.value.trim() : '';
            if (!worldName) return setStatus('يرجى كتابة اسم العالم.', true);

            createWorldBtn.disabled = true;
            createWorldBtn.textContent = 'جاري إنشاء العالم وتطبيق الكومبات...';
            const res = await json(`/api/minecraft/${server.id}/worlds/create`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email: user,
                    worldName,
                    environment: envInput ? envInput.value : 'NORMAL',
                    combatMode: combatInput ? combatInput.value : '1.8.8'
                })
            });
            createWorldBtn.disabled = false;
            createWorldBtn.textContent = '🚀 إنشاء العالم وتطبيق الكومبات';

            if (res.response.ok) {
                if (nameInput) nameInput.value = '';
                setStatus(res.data.message || `تم إنشاء العالم ${worldName} بنجاح!`);
            } else {
                setStatus(res.data.error || 'تعذر إنشاء العالم.', true);
            }
            await loadWorlds();
        });
    }

    const refreshWorldsBtn = document.getElementById('page-refresh-worlds-btn');
    if (refreshWorldsBtn) {
        refreshWorldsBtn.addEventListener('click', loadWorlds);
    }

    document.getElementById('minecraft-logout').addEventListener('click', () => { 
        localStorage.removeItem('nexushost-user'); 
        window.location.href = '/'; 
    });

    window.addEventListener('storage', (e) => {
        if (e.key === 'nexushost-user') {
            if (!checkAuth()) return;
            loadServers();
        }
    });

    loadServers();
    setInterval(async () => {
        if (current() && user) {
            await loadLogs();
        }
    }, 3000);
});
