document.addEventListener('DOMContentLoaded', () => {
    const authForm = document.getElementById('auth-form');
    const googleSignin = document.getElementById('google-signin');
    const authScreen = document.getElementById('auth-screen');
    const dashboardScreen = document.getElementById('dashboard-screen');
    const createBtn = document.getElementById('create-codespace-btn');
    const btnText = createBtn.querySelector('.btn-text');
    const loader = createBtn.querySelector('.loader');
    const statusMsg = document.getElementById('status-message');
    const instanceView = document.getElementById('instance-view');
    const codespaceNameInput = document.getElementById('codespace-name');
    const codespacePortInput = document.getElementById('codespace-port');
    const codespaceSelect = document.getElementById('codespace-select');
    const codespaceSelector = document.getElementById('codespace-selector');
    const openSelectedBtn = document.getElementById('open-selected-btn');
    const deleteSelectedBtn = document.getElementById('delete-selected-btn');
    const copySelectedUrlBtn = document.getElementById('copy-selected-url-btn');
    const refreshCodespacesBtn = document.getElementById('refresh-codespaces-btn');
    const adminResources = document.getElementById('admin-resources');
    const memoryLimit = document.getElementById('memory-limit');
    const cpuLimit = document.getElementById('cpu-limit');
    const welcomeUser = document.getElementById('welcome-user');
    const clearStorageBtn = document.getElementById('clear-storage-btn');
    const logoutBtn = document.getElementById('logout-btn');
    const codespaceList = document.getElementById('codespace-list');
    const statsTotal = document.getElementById('stats-total');
    const statsReady = document.getElementById('stats-ready');
    const statsRunning = document.getElementById('stats-running');

    // Email OTP Auth Elements
    const emailStepForm = document.getElementById('email-step-form');
    const authEmailInput = document.getElementById('auth-email-input');
    const sendOtpBtn = document.getElementById('send-otp-btn');
    const otpStepForm = document.getElementById('otp-step-form');
    const authOtpInput = document.getElementById('auth-otp-input');
    const verifyOtpBtn = document.getElementById('verify-otp-btn');
    const otpTargetEmail = document.getElementById('otp-target-email');
    const devOtpBanner = document.getElementById('dev-otp-banner');
    const resendOtpBtn = document.getElementById('resend-otp-btn');
    const changeEmailBtn = document.getElementById('change-email-btn');
    const authStatusMsg = document.getElementById('auth-status-message');

    let pendingOtpEmail = '';
    let cachedUserCodespaces = [];

    const USER_KEY = 'nexushost-user';
    const ADMIN_EMAIL = 'adamitm960@gmail.com';
    let currentUser = localStorage.getItem(USER_KEY) || null;

    function setStatus(message, isSuccess = true) {
        statusMsg.textContent = message;
        statusMsg.style.color = isSuccess ? '#4ade80' : '#ef4444';
    }

    function setAuthStatus(message, isSuccess = true) {
        if (!authStatusMsg) return;
        authStatusMsg.textContent = message;
        authStatusMsg.style.color = isSuccess ? '#4ade80' : '#ef4444';
    }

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

    const minecraftNameInput = document.getElementById('minecraft-name');
    const minecraftSubdomainInput = document.getElementById('minecraft-subdomain');
    const minecraftPortInput = document.getElementById('minecraft-port');
    const minecraftVersionSelect = document.getElementById('minecraft-version');
    const minecraftSoftwareSelect = document.getElementById('minecraft-software');
    const minecraftRamSelect = document.getElementById('minecraft-ram');
    const minecraftCpuSelect = document.getElementById('minecraft-cpu');
    const createMinecraftBtn = document.getElementById('create-minecraft-btn');
    const minecraftSelect = document.getElementById('minecraft-select');
    const startMinecraftBtn = document.getElementById('start-minecraft-btn');
    const stopMinecraftBtn = document.getElementById('stop-minecraft-btn');
    const restartMinecraftBtn = document.getElementById('restart-minecraft-btn');
    const deleteMinecraftBtn = document.getElementById('delete-minecraft-btn');
    const minecraftLog = document.getElementById('minecraft-log');
    const minecraftCommandInput = document.getElementById('minecraft-command');
    const sendMinecraftCommandBtn = document.getElementById('send-minecraft-command-btn');
    const minecraftFileList = document.getElementById('minecraft-file-list');
    const minecraftFileContent = document.getElementById('minecraft-file-content');
    const loadMinecraftFileBtn = document.getElementById('load-minecraft-file-btn');
    const saveMinecraftFileBtn = document.getElementById('save-minecraft-file-btn');
    const minecraftPluginFile = document.getElementById('minecraft-plugin-file');
    const uploadMinecraftPluginBtn = document.getElementById('upload-minecraft-plugin-btn');
    const minecraftPluginUrl = document.getElementById('minecraft-plugin-url');
    const installMinecraftPluginBtn = document.getElementById('install-minecraft-plugin-btn');
    const minecraftRamAdminOptions = minecraftRamSelect.querySelectorAll('[data-admin-only]');
    const minecraftCpuAdminOptions = minecraftCpuSelect.querySelectorAll('[data-admin-only]');



    async function fetchJson(url, options = {}) {
        const response = await fetch(url, options);
        const data = await response.json().catch(() => ({}));
        return { response, data };
    }

    function formatResources(resources = {}) {
        const memory = String(resources.memory || '2g').replace('g', ' GB');
        const cpus = resources.cpus || '1';
        return `${memory} RAM / ${cpus} Core${cpus === '1' ? '' : 's'}`;
    }

    function setMinecraftAdminOptions() {
        [...minecraftRamAdminOptions, ...minecraftCpuAdminOptions].forEach((option) => {
            option.hidden = false;
            option.disabled = false;
        });
    }

    function getReadableDate(value) {
        if (!value) return 'غير محدد';
        return new Date(value).toLocaleString('ar-EG', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    }

    function getCodespaceUrl(item) {
        return item.url || `http://localhost:${item.port || 8080}`;
    }

    function getAppUrl(item) {
        return item.appUrl || item.url || `http://localhost:${item.port || 8080}`;
    }

    function renderStats(codespaces) {
        const ready = codespaces.filter((item) => String(item.status || 'ready').toLowerCase() === 'ready').length;
        const running = codespaces.filter((item) => String(item.status || 'ready').toLowerCase() === 'creating').length;

        statsTotal.textContent = String(codespaces.length);
        statsReady.textContent = String(ready);
        statsRunning.textContent = String(running);
    }

    function renderCodespaceList(codespaces) {
        if (!codespaces.length) {
            codespaceList.innerHTML = `
                <div class="empty-state">
                    <div class="empty-icon">+</div>
                    <h4>لا توجد بيئات بعد</h4>
                    <p>أنشئ أول Codespace لك الآن وقم بتخصيص الموارد حسب احتياجك.</p>
                </div>
            `;
            return;
        }

        const sorted = [...codespaces].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

        codespaceList.innerHTML = sorted.map((item) => {
            const status = String(item.status || 'ready').toLowerCase();
            const chipClass = status === 'failed' ? 'danger' : status === 'creating' ? 'warning' : 'success';
            const statusLabel = status === 'failed' ? 'فشل' : status === 'creating' ? 'قيد الإنشاء' : 'جاهز';
            const resourceText = formatResources(item.resources || { memory: '2g', cpus: '1' });
            const itemUrl = getCodespaceUrl(item);
            const mcIp = item.minecraftIp || `mc-${item.port}.${window.location.hostname}:25565`;
            const mcDirectPort = Number(item.port) + 2000;

            return `
                <article class="codespace-card ${chipClass}">
                    <div class="card-top">
                        <div>
                            <h4>${item.name || 'Codespace'}</h4>
                            <span class="status-chip ${chipClass}">${statusLabel}</span>
                        </div>
                        <span class="card-time">${getReadableDate(item.createdAt)}</span>
                    </div>
                    <div class="card-meta">
                        <span>المورد: ${resourceText}</span>
                        <span>بورت VS Code: ${item.port || 'N/A'}</span>
                        <span style="color: #4ade80; font-weight: 500;">🎮 آي بي ماينكرافت: <code>${mcIp}</code></span>
                    </div>
                    <div class="card-actions" style="flex-wrap: wrap;">
                        <button type="button" class="mini-btn primary" data-open-id="${item.id}">فتح الكودسبيس</button>
                        <button type="button" class="mini-btn secondary copy-card-btn" data-copy-url="${getAppUrl(item)}" data-copy-id="${item.id}">نسخ رابط الويب</button>
                        <button type="button" class="mini-btn info copy-mc-btn" data-mc-ip="${mcIp}">نسخ آي بي ماينكرافت 🎮</button>
                    </div>
                </article>
            `;
        }).join('');

        codespaceList.querySelectorAll('[data-open-id]').forEach((button) => {
            button.addEventListener('click', () => openCodespaceById(button.dataset.openId));
        });

        codespaceList.querySelectorAll('.copy-card-btn').forEach((button) => {
            button.addEventListener('click', async () => {
                const url = button.dataset.copyUrl;
                const originalText = button.textContent;
                const ok = await copyToClipboard(url);
                if (ok) {
                    button.textContent = '✓ تم النسخ!';
                    setStatus(`تم نسخ رابط تطبيق الويب: ${url}`);
                    setTimeout(() => {
                        button.textContent = originalText;
                    }, 2000);
                } else {
                    button.textContent = 'فشل النسخ';
                    setStatus('تعذر نسخ الرابط إلى الحافظة.', false);
                    setTimeout(() => {
                        button.textContent = originalText;
                    }, 2000);
                }
            });
        });

        codespaceList.querySelectorAll('.copy-mc-btn').forEach((button) => {
            button.addEventListener('click', async () => {
                const ip = button.dataset.mcIp;
                const originalText = button.textContent;
                const ok = await copyToClipboard(ip);
                if (ok) {
                    button.textContent = '✓ تم نسخ آي بي اللعبة!';
                    setStatus(`تم نسخ آي بي ماينكرافت: ${ip} (للعب داخل لعبة Minecraft)`);
                    setTimeout(() => {
                        button.textContent = originalText;
                    }, 2000);
                } else {
                    button.textContent = 'فشل النسخ';
                    setStatus('تعذر نسخ الآي بي إلى الحافظة.', false);
                    setTimeout(() => {
                        button.textContent = originalText;
                    }, 2000);
                }
            });
        });
    }

    function showDashboard(userEmail) {
        currentUser = userEmail;
        welcomeUser.textContent = `مرحباً ${userEmail}`;
        if (adminResources) adminResources.classList.remove('hidden');
        authScreen.classList.add('hidden');
        authScreen.classList.remove('active');
        dashboardScreen.classList.remove('hidden');
        dashboardScreen.classList.add('active');

        // Reset previous user's data completely before loading
        cachedUserCodespaces = [];
        codespaceList.innerHTML = '';
        if (codespaceSelect) codespaceSelect.innerHTML = '<option value="">لا توجد بيئات محفوظة</option>';
        if (minecraftSelect) minecraftSelect.innerHTML = '<option value="">جاري تحميل الخوادم...</option>';
        if (minecraftLog) minecraftLog.value = '';
        if (minecraftFileList) minecraftFileList.innerHTML = '<option value="">لا توجد ملفات</option>';
        const mcContent = document.getElementById('minecraft-file-content');
        if (mcContent) mcContent.value = '';

        loadUserCodespaces(userEmail);
        loadMinecraftServers();
    }

    async function loadUserCodespaces(email) {
        const csCacheKey = `nexushost-cs-${email}`;
        const csDelKey = `nexushost-cs-del-${email}`;
        try {
            const response = await fetch(`/api/codespaces?email=${encodeURIComponent(email)}`);
            const data = await response.json();
            let codespaces = Array.isArray(data.codespaces) ? data.codespaces : [];
            const cachedCs = JSON.parse(localStorage.getItem(csCacheKey) || '[]');
            const deletedIds = new Set(JSON.parse(localStorage.getItem(csDelKey) || '[]'));

            const map = new Map();
            codespaces.forEach(c => { if (!deletedIds.has(String(c.id))) map.set(String(c.id), c); });
            let needsSync = false;
            cachedCs.forEach(c => {
                if (c && c.id && !deletedIds.has(String(c.id)) && !map.has(String(c.id))) {
                    map.set(String(c.id), c);
                    needsSync = true;
                }
            });
            codespaces = Array.from(map.values());
            localStorage.setItem(csCacheKey, JSON.stringify(codespaces));

            if (needsSync && codespaces.length > 0) {
                fetch('/api/sync-state', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email, codespaces })
                }).catch(() => {});
            }

            cachedUserCodespaces = codespaces;

            renderStats(codespaces);
            renderCodespaceList(codespaces);

            if (!codespaces.length) {
                codespaceSelector.classList.add('hidden');
                codespaceSelect.innerHTML = '<option value="">لا توجد بيئات محفوظة</option>';
                return;
            }

            codespaceSelector.classList.remove('hidden');
            codespaceSelect.innerHTML = '';

            codespaces.forEach((item) => {
                const option = document.createElement('option');
                option.value = item.id;
                option.textContent = `${item.name} (${item.status || 'ready'})`;
                codespaceSelect.appendChild(option);
            });

            const selected = codespaces[codespaces.length - 1];
            codespaceSelect.value = selected.id;
        } catch (error) {
            console.error('Failed to load codespaces:', error);
        }
    }

    async function handleGoogleCredential(response) {
        try {
            const result = await fetch('/api/auth/google', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ credential: response.credential })
            });
            const data = await result.json();

            if (!result.ok || !data.success || !data.user?.email) {
                setStatus(data.error || 'فشل تسجيل الدخول بحساب Google.', false);
                return;
            }

            currentUser = data.user.email;
            localStorage.setItem(USER_KEY, currentUser);
            showDashboard(currentUser);
        } catch (error) {
            console.error('Google sign-in failed:', error);
            setStatus('فشل الاتصال بخادم تسجيل الدخول.', false);
        }
    }

    let googleTokenClient = null;

    async function handleGoogleAccessToken(tokenResponse) {
        if (!tokenResponse || !tokenResponse.access_token) {
            setAuthStatus('لم يتم استلام تصريح الدخول من Google.', false);
            return;
        }
        try {
            setAuthStatus('جاري التحقق من حساب Google ...');
            const result = await fetch('/api/auth/google', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ accessToken: tokenResponse.access_token })
            });
            const data = await result.json();
            if (!result.ok || !data.success || !data.user?.email) {
                setAuthStatus(data.error || 'فشل تسجيل الدخول بحساب Google.', false);
                return;
            }
            currentUser = data.user.email;
            localStorage.setItem(USER_KEY, currentUser);
            showDashboard(currentUser);
        } catch (error) {
            console.error('Google token sign-in failed:', error);
            setAuthStatus('فشل الاتصال بخادم تسجيل الدخول.', false);
        }
    }

    const googleDirectLoginBtn = document.getElementById('google-direct-login-btn');
    if (googleDirectLoginBtn) {
        googleDirectLoginBtn.addEventListener('click', () => {
            if (googleTokenClient) {
                googleTokenClient.requestAccessToken({ prompt: 'select_account' });
            } else if (window.google?.accounts?.id) {
                window.google.accounts.id.prompt();
            } else {
                window.location.href = '/api/auth/google/login';
            }
        });
    }

    async function initializeGoogleSignin() {
        try {
            const configResponse = await fetch('/api/config');
            const config = await configResponse.json();

            if (!config.googleClientId) {
                setStatus('لم يتم إعداد Google Client ID على الخادم.', false);
                return;
            }

            let attempts = 0;
            while (!window.google?.accounts?.id && attempts < 20) {
                await new Promise((resolve) => setTimeout(resolve, 250));
                attempts += 1;
            }

            if (!window.google?.accounts?.id) {
                setStatus('تعذر تحميل تسجيل الدخول من Google.', false);
                return;
            }

            window.google.accounts.id.initialize({
                client_id: config.googleClientId,
                callback: handleGoogleCredential
            });
            window.google.accounts.id.renderButton(googleSignin, {
                theme: 'outline',
                size: 'large',
                width: 320,
                text: 'signin_with',
                shape: 'rectangular'
            });

            if (window.google?.accounts?.oauth2) {
                googleTokenClient = window.google.accounts.oauth2.initTokenClient({
                    client_id: config.googleClientId,
                    scope: 'openid email profile',
                    callback: handleGoogleAccessToken
                });
            }
        } catch (error) {
            console.error('Google sign-in initialization failed:', error);
            setStatus('تعذر تجهيز تسجيل الدخول من Google.', false);
        }
    }

    initializeGoogleSignin();

    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('authError')) {
        setAuthStatus(urlParams.get('authError'), false);
        window.history.replaceState({}, document.title, '/');
    }

    function returnToHome(clearAllStorage = false) {
        if (clearAllStorage) {
            localStorage.clear();
        } else {
            localStorage.removeItem(USER_KEY);
        }

        currentUser = null;
        pendingOtpEmail = '';
        if (emailStepForm) emailStepForm.reset();
        if (otpStepForm) otpStepForm.reset();
        if (emailStepForm) emailStepForm.classList.remove('hidden');
        if (otpStepForm) otpStepForm.classList.add('hidden');
        if (devOtpBanner) {
            devOtpBanner.textContent = '';
            devOtpBanner.classList.add('hidden');
        }
        setAuthStatus('');
        authScreen.classList.remove('hidden');
        authScreen.classList.add('active');
        dashboardScreen.classList.add('hidden');
        dashboardScreen.classList.remove('active');
        instanceView.classList.add('hidden');
        codespaceList.innerHTML = '';
        cachedUserCodespaces = [];
        if (codespaceSelect) codespaceSelect.innerHTML = '<option value="">لا توجد بيئات محفوظة</option>';
        if (codespaceSelector) codespaceSelector.classList.add('hidden');
        if (minecraftSelect) minecraftSelect.innerHTML = '<option value="">لا توجد خوادم Minecraft</option>';
        if (minecraftLog) minecraftLog.value = '';
        if (minecraftFileList) minecraftFileList.innerHTML = '<option value="">لا توجد ملفات</option>';
        const mcContent = document.getElementById('minecraft-file-content');
        if (mcContent) mcContent.value = '';
        setStatus('');
    }

    clearStorageBtn.addEventListener('click', () => {
        returnToHome(true);
    });

    logoutBtn.addEventListener('click', () => {
        returnToHome(false);
    });

    // --- OTP Email Verification Event Listeners ---
    if (emailStepForm) {
        emailStepForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const email = authEmailInput.value.trim().toLowerCase();
            if (!email) {
                setAuthStatus('يرجى إدخال البريد الإلكتروني.', false);
                return;
            }

            const sendBtnText = sendOtpBtn.querySelector('.btn-text');
            const sendBtnLoader = sendOtpBtn.querySelector('.loader');
            sendOtpBtn.disabled = true;
            if (sendBtnText) sendBtnText.classList.add('hidden');
            if (sendBtnLoader) sendBtnLoader.classList.remove('hidden');
            setAuthStatus('جاري إرسال كود التحقق إلى بريدك ...');

            try {
                const timeoutSignal = (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function')
                    ? AbortSignal.timeout(15000)
                    : undefined;

                const res = await fetch('/api/auth/send-code', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email }),
                    signal: timeoutSignal
                });
                const data = await res.json();

                if (!res.ok || !data.success) {
                    setAuthStatus(data.error || 'تعذر إرسال كود التحقق. حاول مرة أخرى.', false);
                    return;
                }

                pendingOtpEmail = email;
                otpTargetEmail.textContent = email;
                emailStepForm.classList.add('hidden');
                otpStepForm.classList.remove('hidden');
                authOtpInput.value = '';
                authOtpInput.focus();

                if (data.devCode) {
                    if (devOtpBanner) {
                        devOtpBanner.textContent = `🔑 كود التحقق التجريبي (للتطوير المحلي): ${data.devCode}`;
                        devOtpBanner.classList.remove('hidden');
                    }
                    authOtpInput.value = data.devCode;
                    setAuthStatus(`✓ تم إنشاء كود الدخول بنجاح: ${data.devCode}`);
                } else {
                    if (devOtpBanner) {
                        devOtpBanner.textContent = '';
                        devOtpBanner.classList.add('hidden');
                    }
                    setAuthStatus('✉️ تم إرسال رمز التحقق إلى بريدك على Gmail بنجاح! تفقد صندوق الوارد أو البريد غير الهام (Spam).');
                }
            } catch (err) {
                console.error('Send OTP failed:', err);
                setAuthStatus('فشل الاتصال بالخادم لإرسال الرمز.', false);
            } finally {
                sendOtpBtn.disabled = false;
                if (sendBtnText) sendBtnText.classList.remove('hidden');
                if (sendBtnLoader) sendBtnLoader.classList.add('hidden');
            }
        });
    }

    if (otpStepForm) {
        otpStepForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const code = authOtpInput.value.trim();
            if (!code || code.length !== 6) {
                setAuthStatus('يرجى إدخال رمز التحقق المكون من 6 أرقام.', false);
                return;
            }

            if (!pendingOtpEmail) {
                setAuthStatus('حدث خطأ غير متوقع. يرجى إعادة إدخال البريد.', false);
                otpStepForm.classList.add('hidden');
                emailStepForm.classList.remove('hidden');
                return;
            }

            const verifyBtnText = verifyOtpBtn.querySelector('.btn-text');
            const verifyBtnLoader = verifyOtpBtn.querySelector('.loader');
            verifyOtpBtn.disabled = true;
            if (verifyBtnText) verifyBtnText.classList.add('hidden');
            if (verifyBtnLoader) verifyBtnLoader.classList.remove('hidden');
            setAuthStatus('جاري التحقق من الرمز ...');

            try {
                const res = await fetch('/api/auth/verify-code', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email: pendingOtpEmail, code })
                });
                const data = await res.json();

                if (!res.ok || !data.success || !data.user?.email) {
                    setAuthStatus(data.error || 'رمز التحقق غير صحيح أو منتهي الصلاحية.', false);
                    return;
                }

                currentUser = data.user.email;
                localStorage.setItem(USER_KEY, currentUser);
                showDashboard(currentUser);
                setStatus(`مرحباً بك! تم تسجيل الدخول بنجاح: ${currentUser}`);
            } catch (err) {
                console.error('Verify OTP failed:', err);
                setAuthStatus('فشل الاتصال بالخادم للتحقق من الرمز.', false);
            } finally {
                verifyOtpBtn.disabled = false;
                if (verifyBtnText) verifyBtnText.classList.remove('hidden');
                if (verifyBtnLoader) verifyBtnLoader.classList.add('hidden');
            }
        });
    }

    if (resendOtpBtn) {
        resendOtpBtn.addEventListener('click', async () => {
            if (!pendingOtpEmail) {
                otpStepForm.classList.add('hidden');
                emailStepForm.classList.remove('hidden');
                return;
            }

            resendOtpBtn.disabled = true;
            resendOtpBtn.textContent = 'جاري الإرسال...';
            setAuthStatus('جاري إعادة إرسال الكود...');

            try {
                const timeoutSignal = (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function')
                    ? AbortSignal.timeout(15000)
                    : undefined;

                const res = await fetch('/api/auth/send-code', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email: pendingOtpEmail }),
                    signal: timeoutSignal
                });
                const data = await res.json();

                if (!res.ok || !data.success) {
                    setAuthStatus(data.error || 'تعذر إعادة إرسال الكود.', false);
                    return;
                }

                if (devOtpBanner) {
                    devOtpBanner.textContent = '';
                    devOtpBanner.classList.add('hidden');
                }

                authOtpInput.value = '';
                authOtpInput.focus();
                setAuthStatus('✉️ تمت إعادة إرسال كود التحقق إلى بريدك على Gmail بنجاح!');
            } catch (err) {
                console.error('Resend OTP failed:', err);
                setAuthStatus('فشل الاتصال بالخادم لإعادة الإرسال.', false);
            } finally {
                setTimeout(() => {
                    resendOtpBtn.disabled = false;
                    resendOtpBtn.textContent = '🔄 إعادة إرسال';
                }, 3000);
            }
        });
    }

    if (changeEmailBtn) {
        changeEmailBtn.addEventListener('click', () => {
            otpStepForm.classList.add('hidden');
            emailStepForm.classList.remove('hidden');
            if (devOtpBanner) {
                devOtpBanner.textContent = '';
                devOtpBanner.classList.add('hidden');
            }
            setAuthStatus('');
            authEmailInput.focus();
        });
    }

    if (authOtpInput) {
        authOtpInput.addEventListener('input', (e) => {
            e.target.value = e.target.value.replace(/\D/g, '');
            if (e.target.value.length === 6 && otpStepForm) {
                otpStepForm.requestSubmit();
            }
        });
    }

    async function openCodespaceById(id) {
        if (!currentUser) return;

        let match = cachedUserCodespaces.find((item) => String(item.id) === String(id));
        if (!match) {
            try {
                const response = await fetch(`/api/codespaces?email=${encodeURIComponent(currentUser)}`);
                const data = await response.json();
                cachedUserCodespaces = Array.isArray(data.codespaces) ? data.codespaces : [];
                match = cachedUserCodespaces.find((item) => String(item.id) === String(id));
            } catch (err) {
                console.error('Failed to find codespace:', err);
            }
        }

        if (!match) {
            setStatus('لم يتم العثور على هذا Codespace.', false);
            return;
        }

        try {
            setStatus(`جاري تشغيل ${match.name} ...`);
            const startResponse = await fetch(`/api/codespaces/${encodeURIComponent(match.id)}/start?email=${encodeURIComponent(currentUser)}`, {
                method: 'POST'
            });
            const startData = await startResponse.json();

            if (!startResponse.ok || !startData.success) {
                setStatus(startData.error || 'تعذر تشغيل Codespace.', false);
                return;
            }

            const targetUrl = getCodespaceUrl(startData.codespace || match);
            window.open(targetUrl, '_blank');
            setStatus(`تم فتح ${match.name}`);
        } catch (error) {
            console.error('Failed to open codespace:', error);
            setStatus('فشل فتح Codespace.', false);
        }
    }

    async function copyCodespaceUrl(id) {
        if (!currentUser) return;

        let match = cachedUserCodespaces.find((item) => String(item.id) === String(id));
        if (!match) {
            try {
                const response = await fetch(`/api/codespaces?email=${encodeURIComponent(currentUser)}`);
                const data = await response.json();
                cachedUserCodespaces = Array.isArray(data.codespaces) ? data.codespaces : [];
                match = cachedUserCodespaces.find((item) => String(item.id) === String(id));
            } catch (err) {
                console.error('Failed to find codespace:', err);
            }
        }

        if (!match) {
            setStatus('لم يتم العثور على هذا Codespace.', false);
            return;
        }

        const url = getAppUrl(match);
        const ok = await copyToClipboard(url);
        if (ok) {
            setStatus(`تم نسخ رابط ${match.name}: ${url}`);
        } else {
            setStatus('تعذر نسخ الرابط إلى الحافظة. حاول مرة أخرى.', false);
        }
    }

    createBtn.addEventListener('click', async () => {
        if (!currentUser) {
            setStatus('يرجى تسجيل الدخول أولاً.', false);
            return;
        }

        const name = codespaceNameInput.value.trim() || `Codespace ${new Date().toLocaleDateString('en-GB')}`;
        createBtn.disabled = true;
        btnText.classList.add('hidden');
        loader.classList.remove('hidden');
        setStatus('جاري إنشاء Codespace جديد ...');

        try {
            const response = await fetch('/api/create-codespace', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email: currentUser,
                    name,
                    port: codespacePortInput?.value ? parseInt(codespacePortInput.value.trim(), 10) : undefined,
                    resources: {
                        memory: memoryLimit.value,
                        cpus: cpuLimit.value
                    }
                })
            });

            const data = await response.json();

            if (data.success && data.codespace) {
                const item = data.codespace;
                codespaceNameInput.value = '';
                if (codespacePortInput) codespacePortInput.value = '';
                setStatus(`تم إنشاء Codespace بنجاح: ${item.name}`);
                instanceView.classList.remove('hidden');
                document.getElementById('val-name').textContent = item.name;
                document.getElementById('val-ip').textContent = item.ip;
                document.getElementById('val-subdomain').textContent = item.subdomain;
                document.getElementById('val-resources').textContent = formatResources(item.resources);
                document.getElementById('val-url').href = getCodespaceUrl(item);
                await loadUserCodespaces(currentUser);
                window.location.assign(getCodespaceUrl(item));
                return;
            }

            setStatus(data.error || 'حدث خطأ أثناء إنشاء Codespace.', false);
        } catch (error) {
            console.error(error);
            setStatus('فشل الاتصال بالخادم. تأكد من تشغيل السيرفر و Docker.', false);
        } finally {
            createBtn.disabled = false;
            btnText.classList.remove('hidden');
            loader.classList.add('hidden');
        }
    });

    openSelectedBtn.addEventListener('click', async () => {
        if (!currentUser) return;

        const selectedValue = codespaceSelect.value;
        if (!selectedValue) {
            setStatus('لا يوجد Codespace محدد.', false);
            return;
        }

        await openCodespaceById(selectedValue);
    });

    refreshCodespacesBtn.addEventListener('click', async () => {
        if (!currentUser) return;
        setStatus('جاري تحديث قائمة البيئات ...');
        await loadUserCodespaces(currentUser);
        setStatus('تم تحديث قائمة البيئات.');
    });

    copySelectedUrlBtn.addEventListener('click', async () => {
        if (!currentUser || !codespaceSelect.value) {
            setStatus('لا يوجد Codespace محدد.', false);
            return;
        }

        const originalText = copySelectedUrlBtn.textContent;
        await copyCodespaceUrl(codespaceSelect.value);
        copySelectedUrlBtn.textContent = '✓ تم النسخ!';
        setTimeout(() => {
            copySelectedUrlBtn.textContent = originalText;
        }, 2000);
    });

    deleteSelectedBtn.addEventListener('click', async () => {
        if (!currentUser || !codespaceSelect.value) {
            setStatus('لا يوجد Codespace محدد للحذف.', false);
            return;
        }

        const selectedId = codespaceSelect.value;
        const selectedName = codespaceSelect.options[codespaceSelect.selectedIndex].textContent;

        if (!window.confirm(`هل تريد حذف ${selectedName} نهائيًا؟`)) {
            return;
        }

        deleteSelectedBtn.disabled = true;
        setStatus('جاري حذف Codespace ...');

        try {
            const response = await fetch(`/api/codespaces/${encodeURIComponent(selectedId)}?email=${encodeURIComponent(currentUser)}`, {
                method: 'DELETE'
            });
            const data = await response.json();

            if (!response.ok || !data.success) {
                setStatus(data.error || 'فشل حذف Codespace.', false);
                return;
            }

            instanceView.classList.add('hidden');
            setStatus('تم حذف Codespace بنجاح.');
            await loadUserCodespaces(currentUser);
        } catch (error) {
            console.error('Failed to delete codespace:', error);
            setStatus('فشل الاتصال بالخادم أثناء الحذف.', false);
        } finally {
            deleteSelectedBtn.disabled = false;
        }
    });

    async function loadMinecraftServers() {
        if (!currentUser) return;
        const mcCacheKey = `nexushost-mc-servers-${currentUser}`;
        const mcDelKey = `nexushost-mc-deleted-${currentUser}`;

        try {
            const { response, data } = await fetchJson(`/api/minecraft?email=${encodeURIComponent(currentUser)}`);
            if (!response.ok) {
                throw new Error('Failed to load servers');
            }

            setMinecraftAdminOptions(data.isAdmin === true);

            let srvList = Array.isArray(data.servers) ? data.servers : [];
            const cachedSrv = JSON.parse(localStorage.getItem(mcCacheKey) || '[]');
            const deletedIds = new Set(JSON.parse(localStorage.getItem(mcDelKey) || '[]'));

            const map = new Map();
            srvList.forEach(s => { if (!deletedIds.has(String(s.id))) map.set(String(s.id), s); });
            let needsSync = false;
            cachedSrv.forEach(s => {
                if (s && s.id && !deletedIds.has(String(s.id)) && !map.has(String(s.id))) {
                    map.set(String(s.id), s);
                    needsSync = true;
                }
            });
            srvList = Array.from(map.values());
            localStorage.setItem(mcCacheKey, JSON.stringify(srvList));

            if (needsSync && srvList.length > 0) {
                fetch('/api/sync-state', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email: currentUser, servers: srvList })
                }).catch(() => {});
            }

            minecraftSelect.innerHTML = '';
            if (!srvList.length) {
                minecraftSelect.innerHTML = '<option value="">لا توجد خوادم Minecraft</option>';
                minecraftLog.value = '';
                minecraftFileList.innerHTML = '<option value="">لا توجد ملفات</option>';
                return;
            }

            srvList.forEach((server) => {
                const option = document.createElement('option');
                option.value = server.id;
                option.textContent = `${server.name} — ${server.subdomain || server.connectAddress} (${server.status || 'stopped'})`;
                minecraftSelect.appendChild(option);
            });

            const selected = srvList[srvList.length - 1];
            if (selected) {
                minecraftSelect.value = selected.id;
                await loadMinecraftLogs(selected.id);
                await loadMinecraftFiles(selected.id);
            }
        } catch (error) {
            console.error('loadMinecraftServers failed:', error);
        }
    }

    async function loadMinecraftLogs(serverId) {
        if (!serverId) {
            minecraftLog.value = '';
            return;
        }

        try {
            const { response, data } = await fetchJson(`/api/minecraft/${encodeURIComponent(serverId)}/logs?email=${encodeURIComponent(currentUser)}`);
            if (!response.ok) return;
            minecraftLog.value = data.logs || 'لا توجد سجلات بعد.';
        } catch (error) {
            console.error('Failed to load logs:', error);
        }
    }

    async function loadMinecraftFiles(serverId) {
        if (!serverId) {
            minecraftFileList.innerHTML = '<option value="">لا توجد ملفات</option>';
            minecraftFileContent.value = '';
            return;
        }

        try {
            const { response, data } = await fetchJson(`/api/minecraft/files?email=${encodeURIComponent(currentUser)}&serverId=${encodeURIComponent(serverId)}`);
            if (!response.ok) return;

            minecraftFileList.innerHTML = '';
            const files = Array.isArray(data.files) ? data.files : [];
            if (!files.length) {
                minecraftFileList.innerHTML = '<option value="">لا توجد ملفات</option>';
                minecraftFileContent.value = '';
                return;
            }

            files.forEach((file) => {
                const option = document.createElement('option');
                option.value = file;
                option.textContent = file;
                minecraftFileList.appendChild(option);
            });

            minecraftFileList.value = files[0];
            await loadMinecraftFileContent(serverId, files[0]);
        } catch (error) {
            console.error('loadMinecraftFiles failed:', error);
        }
    }

    async function loadMinecraftFileContent(serverId, fileName) {
        if (!serverId || !fileName) {
            minecraftFileContent.value = '';
            return;
        }

        try {
            const { response, data } = await fetchJson(`/api/minecraft/file-content?email=${encodeURIComponent(currentUser)}&serverId=${encodeURIComponent(serverId)}&file=${encodeURIComponent(fileName)}`);
            if (!response.ok) {
                minecraftFileContent.value = '';
                return;
            }
            minecraftFileContent.value = data.content || '';
        } catch (error) {
            console.error('Failed to read file:', error);
        }
    }

    createMinecraftBtn.addEventListener('click', async () => {
        if (!currentUser) {
            setStatus('يرجى تسجيل الدخول أولاً.', false);
            return;
        }

        const payload = {
            email: currentUser,
            name: minecraftNameInput.value.trim() || 'Nexus Survival',
            subdomain: (minecraftSubdomainInput?.value || '').trim(),
            port: minecraftPortInput?.value ? parseInt(minecraftPortInput.value.trim(), 10) : undefined,
            softwareVersion: minecraftSoftwareSelect.value,
            serverVersion: minecraftVersionSelect.value,
            ram: minecraftRamSelect.value,
            cpus: minecraftCpuSelect.value,
            onlineMode: false,
            gamemode: 'survival',
            difficulty: 'normal'
        };

        createMinecraftBtn.disabled = true;
        const originalCreateText = createMinecraftBtn.textContent;
        createMinecraftBtn.textContent = 'جاري إنشاء خادم Minecraft ...';

        try {
            setStatus('جاري إنشاء خادم Minecraft ...');
            const { response, data } = await fetchJson('/api/minecraft/create', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (!response.ok || !data.success) {
                setStatus(data.error || 'فشل إنشاء خادم Minecraft.', false);
                return;
            }

            setStatus(`تم إنشاء الخادم: ${data.server.name}`);
            try {
                const mcCacheKey = `nexushost-mc-servers-${currentUser}`;
                const list = JSON.parse(localStorage.getItem(mcCacheKey) || '[]').filter(s => String(s.id) !== String(data.server.id));
                list.push(data.server);
                localStorage.setItem(mcCacheKey, JSON.stringify(list));
            } catch {}
            minecraftNameInput.value = '';
            if (minecraftSubdomainInput) minecraftSubdomainInput.value = '';
            if (minecraftPortInput) minecraftPortInput.value = '';
            await loadMinecraftServers();
        } catch (error) {
            console.error('Minecraft creation failed:', error);
            setStatus(`فشل إنشاء خادم Minecraft: ${error.message || 'تحقق من تشغيل Docker.'}`, false);
        } finally {
            createMinecraftBtn.disabled = false;
            createMinecraftBtn.textContent = originalCreateText;
        }
    });

    async function controlMinecraft(action) {
        const serverId = minecraftSelect.value;
        if (!serverId || !currentUser) {
            setStatus('يرجى اختيار خادم أولاً.', false);
            return;
        }

        try {
            setStatus(`جاري ${action} الخادم ...`);
            const { response, data } = await fetchJson(`/api/minecraft/${encodeURIComponent(serverId)}/action`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: currentUser, action })
            });

            if (!response.ok || !data.success) {
                setStatus(data.error || 'تعذر تنفيذ الأمر.', false);
                return;
            }

            setStatus(`تم ${action === 'start' ? 'تشغيل' : action === 'stop' ? 'إيقاف' : 'إعادة تشغيل'} الخادم.`);
            await loadMinecraftServers();
        } catch (error) {
            console.error('Minecraft action failed:', error);
            setStatus('فشل تنفيذ الأمر على الخادم.', false);
        }
    }

    startMinecraftBtn.addEventListener('click', () => controlMinecraft('start'));
    stopMinecraftBtn.addEventListener('click', () => controlMinecraft('stop'));
    restartMinecraftBtn.addEventListener('click', () => controlMinecraft('restart'));

    deleteMinecraftBtn.addEventListener('click', async () => {
        const serverId = minecraftSelect.value;
        if (!serverId || !currentUser) {
            setStatus('اختر خادمًا ليتم حذفه.', false);
            return;
        }

        if (!window.confirm('هل تريد حذف الخادم نهائيًا؟')) return;

        try {
            setStatus('جاري حذف خادم Minecraft ...');
            try {
                const mcCacheKey = `nexushost-mc-servers-${currentUser}`;
                const mcDelKey = `nexushost-mc-deleted-${currentUser}`;
                const delSet = new Set(JSON.parse(localStorage.getItem(mcDelKey) || '[]'));
                delSet.add(String(serverId));
                localStorage.setItem(mcDelKey, JSON.stringify([...delSet]));
                const list = JSON.parse(localStorage.getItem(mcCacheKey) || '[]').filter(s => String(s.id) !== String(serverId));
                localStorage.setItem(mcCacheKey, JSON.stringify(list));
            } catch {}
            const { response, data } = await fetchJson(`/api/minecraft/${encodeURIComponent(serverId)}?email=${encodeURIComponent(currentUser)}`, { method: 'DELETE' });
            if (!response.ok || !data.success) {
                setStatus(data.error || 'فشل حذف الخادم.', false);
                return;
            }
            setStatus('تم حذف خادم Minecraft بنجاح.');
            await loadMinecraftServers();
        } catch (error) {
            console.error('Delete server failed:', error);
            setStatus('فشل حذف الخادم.', false);
        }
    });

    sendMinecraftCommandBtn.addEventListener('click', async () => {
        const serverId = minecraftSelect.value;
        const command = minecraftCommandInput.value.trim();
        if (!serverId || !command || !currentUser) {
            setStatus('اختر خادمًا وأدخل أمرًا صالحًا.', false);
            return;
        }

        try {
            const { response, data } = await fetchJson(`/api/minecraft/${encodeURIComponent(serverId)}/command`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: currentUser, command })
            });

            if (!response.ok || !data.success) {
                setStatus(data.error || 'فشل إرسال الأمر.', false);
                return;
            }

            minecraftCommandInput.value = '';
            setStatus('تم إرسال الأمر إلى الخادم.');
            await loadMinecraftLogs(serverId);
        } catch (error) {
            console.error('Send command failed:', error);
            setStatus('فشل إرسال الأمر.', false);
        }
    });

    minecraftFileList.addEventListener('change', async () => {
        const serverId = minecraftSelect.value;
        const file = minecraftFileList.value;
        if (!serverId || !file) return;
        await loadMinecraftFileContent(serverId, file);
    });

    loadMinecraftFileBtn.addEventListener('click', async () => {
        const serverId = minecraftSelect.value;
        const file = minecraftFileList.value;
        if (!serverId || !file) {
            setStatus('اختر ملفًا أولاً.', false);
            return;
        }
        await loadMinecraftFileContent(serverId, file);
    });

    saveMinecraftFileBtn.addEventListener('click', async () => {
        const serverId = minecraftSelect.value;
        const file = minecraftFileList.value;
        if (!serverId || !file || !currentUser) {
            setStatus('اختر ملفًا صالحًا قبل الحفظ.', false);
            return;
        }

        try {
            const { response, data } = await fetchJson('/api/minecraft/save-file', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: currentUser, serverId, file, content: minecraftFileContent.value })
            });

            if (!response.ok || !data.success) {
                setStatus(data.error || 'فشل حفظ الملف.', false);
                return;
            }

            setStatus('تم حفظ الملف بنجاح.');
        } catch (error) {
            console.error('Save file failed:', error);
            setStatus('فشل حفظ الملف.', false);
        }
    });

    uploadMinecraftPluginBtn.addEventListener('click', async () => {
        const serverId = minecraftSelect.value;
        const file = minecraftPluginFile.files[0];
        if (!serverId || !file || !currentUser) {
            setStatus('اختر خادمًا وملف .jar صالحًا.', false);
            return;
        }

        try {
            const formData = new FormData();
            formData.append('email', currentUser);
            formData.append('plugin', file);
            const response = await fetch(`/api/minecraft/${encodeURIComponent(serverId)}/plugins/upload`, { method: 'POST', body: formData });
            const data = await response.json();
            if (!response.ok || !data.success) {
                setStatus(data.error || 'فشل رفع البلوجين.', false);
                return;
            }
            setStatus('تم رفع البلوجين بنجاح.');
            minecraftPluginFile.value = '';
        } catch (error) {
            console.error('Upload plugin failed:', error);
            setStatus('فشل رفع البلوجين.', false);
        }
    });

    installMinecraftPluginBtn.addEventListener('click', async () => {
        const serverId = minecraftSelect.value;
        const url = minecraftPluginUrl.value.trim();
        if (!serverId || !url || !currentUser) {
            setStatus('حدد خادمًا وأدخل رابط البلوجين.', false);
            return;
        }

        try {
            const { response, data } = await fetchJson(`/api/minecraft/${encodeURIComponent(serverId)}/plugins/install-url`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: currentUser, url })
            });

            if (!response.ok || !data.success) {
                setStatus(data.error || 'فشل تحميل البلوجين.', false);
                return;
            }

            minecraftPluginUrl.value = '';
            setStatus('تم تنزيل البلوجين بنجاح.');
        } catch (error) {
            console.error('Install plugin failed:', error);
            setStatus('فشل تنزيل البلوجين.', false);
        }
    });

    if (currentUser) {
        showDashboard(currentUser);
    }

    window.addEventListener('storage', (e) => {
        if (e.key === USER_KEY) {
            const newUser = localStorage.getItem(USER_KEY);
            if (!newUser) {
                returnToHome(false);
            } else if (newUser !== currentUser) {
                currentUser = newUser;
                showDashboard(currentUser);
            }
        }
    });

});
