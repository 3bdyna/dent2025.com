const API_BASE = (function() {
    let p = window.location.pathname;
    if (p.endsWith('.html') || p.endsWith('.php')) {
        p = p.substring(0, p.lastIndexOf('/'));
    }
    if (p.endsWith('/')) {
        p = p.substring(0, p.length - 1);
    }
    return p;
})();

const AI_API_BASE = `${API_BASE || ''}/backend/api_ai_exam.php`;
window.AdminApp = {
    pass: null,
    permissions: {},
    passkeyInfo: null,
    currentTab: 'subjects',
    
    // Cached data for modals & lists
    passwordsData: [],
    eventsData: [],
    subjectsData: [],
    classesData: [],
    announcementsData: [],
    historyData: [],
    quizzesData: [],
    geminiData: null,
    cacheStatsData: null,
    backupsOverviewData: null,
    _backupsShowAllRuns: false,
    _classesCohort: null,
    _quillLoadingPromise: null,
    _prefetchScheduled: false,
    visibleKeys: {}, // To track visible passkeys in passwords tab
    portalMultiSpecialtyMode: null,

    selectedClassDay: 'الأحد',

    // Universal Focus Mode (Active Academic Track)
    focusMode: {
        enabled: true,
        specialty: 'dentistry',
        year: '3',
        semester: '1'
    },

    init() {
        if (this._initialized) return;
        this._initialized = true;

        try {
            this.pass = localStorage.getItem('dent2025_admin_pass') || sessionStorage.getItem('dent2025_admin_pass');
            const storedPerms = localStorage.getItem('dent2025_permissions') || sessionStorage.getItem('dent2025_permissions');
            if (storedPerms) {
                try { this.permissions = JSON.parse(storedPerms); } catch(e) { this.permissions = {}; }
            }
            const storedInfo = localStorage.getItem('dent2025_passkey_info') || sessionStorage.getItem('dent2025_passkey_info');
            if (storedInfo) {
                try { this.passkeyInfo = JSON.parse(storedInfo); } catch(e) { this.passkeyInfo = null; }
            }
        } catch(e) {
            this.pass = null;
        }

        const loginBtn = document.getElementById('login-btn');
        if (loginBtn) {
            loginBtn.onclick = () => this.login();
        }

        const passInput = document.getElementById('admin-password');
        if (passInput) {
            passInput.onkeydown = (e) => {
                if (e.key === 'Enter') this.login();
            };
        }

        // Close focus popover on outside click
        document.addEventListener('click', (e) => {
            const wrapper = document.getElementById('focus-popover-wrapper');
            const popover = document.getElementById('focus-track-popover');
            if (popover && !popover.classList.contains('hidden')) {
                if (wrapper && !wrapper.contains(e.target)) {
                    this.closeFocusPopover();
                }
            }
        });

        this.initFocusMode();
        this.initSidebar();

        if (this.pass) {
            const overlay = document.getElementById('login-overlay');
            if (overlay) overlay.classList.add('hidden');
            this.applyPermissionsUI();
            this.showMain();
            this.verifyAuth(this.pass);
        } else {
            const overlay = document.getElementById('login-overlay');
            if (overlay) overlay.classList.remove('hidden');
        }
    },

    verifyAuth(pass) {
        const primaryUrl = (API_BASE ? API_BASE : '.') + '/dent2025_api.php?action=check_auth';
        const doAuthRequest = (endpoint) => {
            return fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ password: pass })
            }).then(async r => {
                const data = await r.json().catch(() => null);
                if (!r.ok && r.status !== 429) throw new Error('HTTP ' + r.status);
                return data || {};
            });
        };

        doAuthRequest(primaryUrl)
        .catch(() => doAuthRequest('./dent2025_api.php?action=check_auth'))
        .then(res => {
            if (res.success && res.data) {
                this.pass = pass;
                this.passkeyInfo = res.data;
                this.permissions = res.data.permissions || {};
                try {
                    localStorage.setItem('dent2025_admin_pass', pass);
                    localStorage.setItem('dent2025_permissions', JSON.stringify(this.permissions));
                    localStorage.setItem('dent2025_passkey_info', JSON.stringify(res.data));
                } catch(e) {}
                sessionStorage.setItem('dent2025_admin_pass', pass);
                sessionStorage.setItem('dent2025_permissions', JSON.stringify(this.permissions));
                sessionStorage.setItem('dent2025_passkey_info', JSON.stringify(res.data));
                const overlay = document.getElementById('login-overlay');
                if (overlay) overlay.classList.add('hidden');
                const err = document.getElementById('login-error');
                if (err) err.classList.add('hidden');
                this.applyPermissionsUI();
                this.initFocusMode();
                const masterOnlyTabs = ['passwords', 'gemini', 'cache', 'history', 'backups', 'analytics'];
                if (masterOnlyTabs.includes(this.currentTab) && !(this.permissions && this.permissions.manage_passwords)) {
                    this.switchTab('subjects');
                }
            } else {
                const lockedMsg = res && res.locked
                    ? (res.message || 'تم حظر محاولات الدخول مؤقتاً. يرجى الانتظار قبل إعادة المحاولة.')
                    : (res.message || 'انتهت صلاحية جلسة المشرف، يرجى إعادة تسجيل الدخول');
                this.logout();
                const err = document.getElementById('login-error');
                if (err) {
                    err.innerText = lockedMsg;
                    err.classList.remove('hidden');
                }
                this.showToast(lockedMsg, true);
            }
        })
        .catch(e => {
            console.warn('Auth verify background check error (using cached credentials):', e);
            if (this.pass) {
                const overlay = document.getElementById('login-overlay');
                if (overlay) overlay.classList.add('hidden');
                this.applyPermissionsUI();
            }
        });
    },

    login() {
        const passInput = document.getElementById('admin-password');
        const pass = passInput ? passInput.value.trim() : '';
        if (!pass) {
            const err = document.getElementById('login-error');
            if (err) { err.innerText = 'يرجى إدخال كلمة المرور أولاً'; err.classList.remove('hidden'); }
            if (passInput) passInput.focus();
            return;
        }

        const btn = document.querySelector('#login-overlay button') || document.getElementById('login-btn');
        const oldText = btn ? btn.innerText : 'دخول';
        if (btn) {
            btn.innerText = 'جاري التحقق...';
            btn.disabled = true;
        }

        const primaryUrl = (API_BASE ? API_BASE : '.') + '/dent2025_api.php?action=check_auth';
        
        const doAuthRequest = (endpoint) => {
            return fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ password: pass })
            }).then(async r => {
                const data = await r.json().catch(() => null);
                if (!r.ok && r.status !== 429) throw new Error('HTTP ' + r.status);
                return data || {};
            });
        };

        doAuthRequest(primaryUrl)
        .catch(() => doAuthRequest('./dent2025_api.php?action=check_auth'))
        .then(res => {
            if (btn) {
                btn.innerText = oldText;
                btn.disabled = false;
            }
            if (res.success && res.data) {
                this.pass = pass;
                this.passkeyInfo = res.data;
                this.permissions = res.data.permissions || {};
                try {
                    localStorage.setItem('dent2025_admin_pass', pass);
                    localStorage.setItem('dent2025_permissions', JSON.stringify(this.permissions));
                    localStorage.setItem('dent2025_passkey_info', JSON.stringify(res.data));
                } catch(e) {}
                sessionStorage.setItem('dent2025_admin_pass', pass);
                sessionStorage.setItem('dent2025_permissions', JSON.stringify(this.permissions));
                sessionStorage.setItem('dent2025_passkey_info', JSON.stringify(res.data));
                const overlay = document.getElementById('login-overlay');
                if (overlay) overlay.classList.add('hidden');
                const err = document.getElementById('login-error');
                if (err) err.classList.add('hidden');
                this.applyPermissionsUI();
                this.showMain();
            } else {
                const err = document.getElementById('login-error');
                if (err) {
                    err.innerText = res.message || 'كلمة المرور غير صحيحة';
                    err.classList.remove('hidden');
                }
            }
        })
        .catch(e => {
            if (btn) {
                btn.innerText = oldText;
                btn.disabled = false;
            }
            const err = document.getElementById('login-error');
            if (err) {
                err.innerText = 'خطأ في الاتصال بالخادم (Network Error: ' + (e.message || '') + ')';
                err.classList.remove('hidden');
            }
            console.error('Login error:', e);
        });
    },

    logout() {
        this.pass = null;
        this.permissions = {};
        this.passkeyInfo = null;
        this.currentTab = 'subjects';
        this._prefetchScheduled = false;
        this._isScopedLeader = false;
        this._leaderAllowedContexts = [];
        this.quill = null;
        this.passwordsData = [];
        this.eventsData = [];
        this.subjectsData = [];
        this.classesData = [];
        this.announcementsData = [];
        this.historyData = [];
        this.quizzesData = [];
        this.trashedQuizzesData = [];
        this.adminPollsData = [];
        this.geminiData = null;
        this.geminiKeysData = [];
        this.cacheStatsData = null;
        this.lastCacheData = null;
        this.backupsOverviewData = null;
        this.analyticsData = null;
        this._classesCohort = null;
        try {
            localStorage.removeItem('dent2025_admin_pass');
            localStorage.removeItem('dent2025_permissions');
            localStorage.removeItem('dent2025_passkey_info');
            sessionStorage.removeItem('dent2025_admin_tab');
        } catch(e) {}
        sessionStorage.removeItem('dent2025_admin_pass');
        sessionStorage.removeItem('dent2025_permissions');
        sessionStorage.removeItem('dent2025_passkey_info');
        const contentDiv = document.getElementById('tab-content');
        if (contentDiv) contentDiv.innerHTML = '';
        ['focus-track-btn', 'mobile-header-track-btn'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.disabled = false;
        });
        ['focus-toggle-btn', 'mobile-sheet-toggle-btn'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.classList.remove('hidden');
        });
        const overlay = document.getElementById('login-overlay');
        if (overlay) overlay.classList.remove('hidden');
        if (document.getElementById('admin-password')) {
            document.getElementById('admin-password').value = '';
        }
    },

    toggleMobileDrawer() {
        const drawer = document.getElementById('mobile-drawer');
        const overlay = document.getElementById('mobile-drawer-overlay');
        if (!drawer || !overlay) return;
        const isOpen = !drawer.classList.contains('translate-x-full');
        if (isOpen) {
            this.closeMobileDrawer();
        } else {
            overlay.classList.remove('hidden');
            setTimeout(() => {
                overlay.classList.remove('opacity-0');
                overlay.classList.add('opacity-100');
            }, 10);
            drawer.classList.remove('translate-x-full');
            document.body.classList.add('overflow-hidden');
        }
    },

    closeMobileDrawer() {
        const drawer = document.getElementById('mobile-drawer');
        const overlay = document.getElementById('mobile-drawer-overlay');
        if (drawer) {
            drawer.classList.add('translate-x-full');
        }
        if (overlay) {
            overlay.classList.remove('opacity-100');
            overlay.classList.add('opacity-0');
            setTimeout(() => {
                overlay.classList.add('hidden');
            }, 300);
        }
        const hasOpenModal = document.querySelector('[id$="-modal"]:not(.hidden)');
        if (!hasOpenModal) {
            document.body.classList.remove('overflow-hidden');
        }
    },

    initSidebar() {
        const aside = document.getElementById('desktop-sidebar');
        if (aside) {
            let collapsed = false;
            try { collapsed = localStorage.getItem('dent2025_sidebar_collapsed') === '1'; } catch(e) {}
            aside.classList.toggle('sidebar-collapsed', collapsed);
        }

        let groupState = {};
        try {
            const raw = localStorage.getItem('dent2025_sidebar_groups');
            if (raw) groupState = JSON.parse(raw) || {};
        } catch(e) { groupState = {}; }

        ['monitoring', 'system'].forEach(groupId => {
            this._applySidebarGroupState(groupId, !!groupState[groupId]);
        });
    },

    toggleSidebarCollapse() {
        const aside = document.getElementById('desktop-sidebar');
        if (!aside) return;
        const next = !aside.classList.contains('sidebar-collapsed');
        aside.classList.toggle('sidebar-collapsed', next);
        try { localStorage.setItem('dent2025_sidebar_collapsed', next ? '1' : '0'); } catch(e) {}
    },

    _applySidebarGroupState(groupId, isCollapsed) {
        const header = document.querySelector(`[data-group-toggle="${groupId}"]`);
        const body = document.querySelector(`[data-group-body="${groupId}"]`);
        if (header) header.classList.toggle('is-collapsed', isCollapsed);
        if (body) body.classList.toggle('hidden', isCollapsed);
    },

    toggleSidebarGroup(groupId) {
        const body = document.querySelector(`[data-group-body="${groupId}"]`);
        if (!body) return;
        const nextCollapsed = !body.classList.contains('hidden');
        this._applySidebarGroupState(groupId, nextCollapsed);
        try {
            const raw = localStorage.getItem('dent2025_sidebar_groups');
            const st = raw ? (JSON.parse(raw) || {}) : {};
            st[groupId] = nextCollapsed;
            localStorage.setItem('dent2025_sidebar_groups', JSON.stringify(st));
        } catch(e) {}
    },

    expandSidebarGroupForTab(tabId) {
        const btn = document.querySelector(`#sidebar-nav .tab-btn[data-tab="${tabId}"]`);
        const groupWrap = btn ? btn.closest('[data-sidebar-group]') : null;
        if (!groupWrap) return;
        const groupId = groupWrap.dataset.sidebarGroup;
        const body = document.querySelector(`[data-group-body="${groupId}"]`);
        if (body && body.classList.contains('hidden')) {
            this._applySidebarGroupState(groupId, false);
        }
    },

    applyPermissionsUI() {
        const canManageMaster = !!(this.permissions && this.permissions.manage_passwords);
        const masterOnlyTabs = ['passwords', 'gemini', 'cache', 'history', 'backups', 'analytics'];
        masterOnlyTabs.forEach(tabName => {
            document.querySelectorAll(`[data-tab="${tabName}"]`).forEach(el => {
                el.classList.toggle('hidden', !canManageMaster);
            });
        });
        document.querySelectorAll('[data-master-only="true"]').forEach(el => {
            el.classList.toggle('hidden', !canManageMaster);
        });
        const roleLabel = (this.passkeyInfo && (this.passkeyInfo.label || this.passkeyInfo.name))
            ? `${this.passkeyInfo.label || this.passkeyInfo.name}${canManageMaster ? ' · Master' : ''}`
            : (canManageMaster ? 'صلاحية Master' : 'مشرف أكاديمي');
        ['sidebar-user-role', 'mobile-user-role'].forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                el.textContent = roleLabel;
                el.classList.toggle('hidden', !this.pass);
            }
        });
        const topPortalControl = document.getElementById('portal-mode-top-control');
        if (topPortalControl) {
            topPortalControl.classList.toggle('hidden', !canManageMaster);
            topPortalControl.classList.toggle('flex', canManageMaster);
        }
        const mobileToggle = document.getElementById('portal-mode-mobile-toggle');
        if (mobileToggle) {
            mobileToggle.classList.toggle('hidden', !canManageMaster);
            mobileToggle.classList.toggle('flex', canManageMaster);
        }
    },

    loadQuill() {
        if (typeof window.Quill !== 'undefined') return Promise.resolve(window.Quill);
        if (this._quillLoadingPromise) return this._quillLoadingPromise;
        this._quillLoadingPromise = new Promise((resolve, reject) => {
            if (!document.getElementById('quill-css')) {
                const link = document.createElement('link');
                link.id = 'quill-css';
                link.rel = 'stylesheet';
                link.href = 'https://cdn.quilljs.com/1.3.7/quill.snow.css';
                document.head.appendChild(link);
            }
            const s = document.createElement('script');
            s.src = 'https://cdn.quilljs.com/1.3.7/quill.min.js';
            s.async = true;
            s.onload = () => resolve(window.Quill);
            s.onerror = (err) => {
                this._quillLoadingPromise = null;
                reject(err);
            };
            document.body.appendChild(s);
        });
        return this._quillLoadingPromise;
    },

    scheduleBackgroundPrefetch() {
        if (this._prefetchScheduled) return;
        this._prefetchScheduled = true;

        const runTask = (fn, delayMs) => {
            if (typeof window.requestIdleCallback === 'function') {
                setTimeout(() => window.requestIdleCallback(fn, { timeout: 3000 }), delayMs);
            } else {
                setTimeout(fn, delayMs);
            }
        };

        // Step 1: Preload Quill assets quietly in background (600ms)
        runTask(() => this.loadQuill().catch(() => {}), 600);

        // Step 2: Prefetch Timetable Classes for active track (1000ms)
        runTask(() => this.prefetchClasses(), 1000);

        // Step 3: Prefetch Calendar Events (1600ms)
        runTask(() => this.prefetchEvents(), 1600);

        // Step 4: Prefetch Announcements (2200ms)
        runTask(() => this.prefetchAnnouncements(), 2200);

        // Step 5: Prefetch Quizzes list (2800ms)
        runTask(() => this.prefetchQuizzes(), 2800);

        // Step 6: Master-only datasets (if authorized)
        const canManageMaster = !!(this.permissions && this.permissions.manage_passwords);
        if (canManageMaster) {
            runTask(() => this.prefetchPasswords(), 3400);
            runTask(() => this.prefetchGemini(), 4000);
            runTask(() => this.prefetchHistory(), 4600);
            runTask(() => this.prefetchCacheStats(), 5200);
            runTask(() => this.prefetchBackupsOverview(), 5500);
            runTask(() => this.prefetchAnalytics(), 5800);
        }
    },

    prefetchClasses() {
        if (this.classesData && this.classesData.length) return;
        let spec = (this.focusMode && this.focusMode.specialty) || 'dentistry';
        let year = (this.focusMode && String(this.focusMode.year)) || '3';
        let sem = (this.focusMode && String(this.focusMode.semester)) || '1';
        fetch(`${API_BASE}/dent2025_api.php?action=get_classes&specialty=${spec}&year=${year}&semester=${sem}&_t=${Date.now()}&nocache=1`)
        .then(r => r.json())
        .then(res => {
            if (res.success && Array.isArray(res.data)) {
                this.classesData = res.data;
                this._classesCohort = `${spec}_${year}_${sem}`;
            }
        }).catch(() => {});
    },

    prefetchEvents() {
        if (this.eventsData && this.eventsData.length) return;
        fetch(`${API_BASE}/schedule_backend.php?schedule_id=all&_t=${Date.now()}`)
        .then(r => r.json())
        .then(res => {
            if (res.success && Array.isArray(res.data)) {
                this.eventsData = res.data;
            }
        }).catch(() => {});
    },

    prefetchAnnouncements() {
        if (this.announcementsData && this.announcementsData.length) return;
        fetch(API_BASE + '/announcements_api.php?action=get_all&_t=' + Date.now())
        .then(r => r.json())
        .then(res => {
            if (res.success && res.data) {
                this.announcementsData = res.data;
            }
        }).catch(() => {});
    },

    prefetchQuizzes() {
        if (this.quizzesData && this.quizzesData.length) return;
        const pass = this.pass || localStorage.getItem('dent2025_admin_pass') || sessionStorage.getItem('dent2025_admin_pass') || '';
        let url = API_BASE + '/backend/api_ai_exam.php?action=list_quizzes&include_hidden=1';
        if (pass) url += '&password=' + encodeURIComponent(pass);
        fetch(url, { headers: { 'X-Admin-Pass': pass } })
        .then(r => r.json())
        .then(res => {
            if (res.success && Array.isArray(res.data)) {
                this.quizzesData = res.data;
            }
        }).catch(() => {});
    },

    prefetchPasswords() {
        if (this.passwordsData && this.passwordsData.length) return;
        fetch(API_BASE + '/dent2025_api.php?action=get_passwords', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password: this.pass })
        })
        .then(r => r.json())
        .then(res => {
            if (res.success && Array.isArray(res.data)) {
                this.passwordsData = res.data;
            }
        }).catch(() => {});
    },

    prefetchGemini() {
        if (this.geminiData) return;
        this.fetchGeminiApi('action=gemini_status')
        .then(res => {
            if (res && res.success && res.data) {
                this.geminiData = res.data;
            }
        }).catch(() => {});
    },

    prefetchHistory() {
        if (this.historyData && this.historyData.length) return;
        fetch(API_BASE + '/history_api.php?action=get_history', { headers: { 'X-Admin-Pass': this.pass || '' } })
        .then(r => r.json())
        .then(res => {
            if (res.success && Array.isArray(res.data)) {
                this.historyData = res.data.filter(h => h.action_type !== 'manual_save');
            }
        }).catch(() => {});
    },

    prefetchCacheStats() {
        if (this.cacheStatsData) return;
        fetch(this.aiExamUrl('get_cache_stats'), { headers: { 'X-Admin-Pass': this.pass || '' } })
        .then(r => r.json())
        .then(res => {
            if (res.success && res.data) {
                this.cacheStatsData = res.data;
            }
        }).catch(() => {});
    },

    showMain() {
        this.initFocusMode();
        this.loadPortalSettings();
        let savedTab = null;
        try { savedTab = sessionStorage.getItem('dent2025_admin_tab'); } catch(e) {}
        let initialTab = savedTab || this.currentTab || 'subjects';
        this.switchTab(initialTab && initialTab !== 'dashboard' ? initialTab : 'subjects');
        this.scheduleBackgroundPrefetch();
    },

    switchTab(tabId) {
        const masterOnlyTabs = ['passwords', 'gemini', 'cache', 'history', 'backups', 'analytics'];
        if (masterOnlyTabs.includes(tabId)) {
            const canManageMaster = !!(this.permissions && this.permissions.manage_passwords);
            if (!canManageMaster) {
                this.showToast('غير مصرح لك بالوصول لهذا القسم (صلاحية Master مطلوبة)', true);
                return;
            }
        }

        this.currentTab = tabId;
        try { sessionStorage.setItem('dent2025_admin_tab', tabId); } catch(e) {}

        // Desktop sidebar tabs
        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.classList.toggle('is-active', btn.dataset.tab === tabId);
        });
        this.expandSidebarGroupForTab(tabId);

        // Mobile drawer tabs
        document.querySelectorAll('.mobile-tab-btn').forEach(btn => {
            btn.classList.toggle('is-active', btn.dataset.tab === tabId);
        });

        // Mobile pills tabs
        document.querySelectorAll('.pill-tab-btn').forEach(btn => {
            if (btn.dataset.tab === tabId) {
                btn.classList.add('bg-white/10', 'text-white', 'font-medium', 'border-white/10');
                btn.classList.remove('bg-white/5', 'text-gray-400', 'border-white/5');
                if (typeof btn.scrollIntoView === 'function') {
                    btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
                }
            } else {
                btn.classList.remove('bg-white/10', 'text-white', 'font-medium', 'border-white/10');
                btn.classList.add('bg-white/5', 'text-gray-400', 'border-white/5');
            }
        });

        // Mobile bottom navigation bar items
        const bottomTabs = new Set(['subjects', 'classes', 'quizzes', 'events']);
        document.querySelectorAll('#mobile-bottom-nav .mobile-nav-item').forEach(btn => {
            const isMore = btn.id === 'mobile-nav-more';
            const active = btn.dataset.tab === tabId || (isMore && !bottomTabs.has(tabId));
            if (active) {
                btn.className = 'mobile-nav-item flex flex-col items-center justify-center gap-0.5 py-1 text-white font-medium';
            } else if (btn.dataset.tab || isMore) {
                btn.className = 'mobile-nav-item flex flex-col items-center justify-center gap-0.5 py-1 text-gray-400 hover:text-white';
            }
        });



        this.closeMobileDrawer();

        const contentDiv = document.getElementById('tab-content');
        const tpl = document.getElementById(`tpl-${tabId}`);
        
        if (tpl) {
            contentDiv.innerHTML = tpl.innerHTML;
            if (tabId === 'passwords') {
                this.loadPasswords();
            } else if (tabId === 'events') {
                this.loadEvents();
            } else if (tabId === 'subjects') {
                this.loadSubjects();
            } else if (tabId === 'classes') {
                this.loadClasses();
            } else if (tabId === 'announcements') {
                this.quill = null;
                this._annFilterOverride = false;
                const initEditor = () => {
                    if (typeof window.Quill !== 'undefined' && document.getElementById('ann-editor-container')) {
                        if (!this.quill) {
                            this.quill = new window.Quill('#ann-editor-container', {
                                theme: 'snow',
                                placeholder: 'اكتب الإعلان هنا...',
                                modules: {
                                    toolbar: [
                                        ['bold', 'italic', 'underline', 'strike'],
                                        [{ 'list': 'ordered'}, { 'list': 'bullet' }],
                                        [{ 'color': [] }, { 'background': [] }],
                                        ['link', 'clean']
                                    ]
                                }
                            });
                        }
                    }
                };
                if (typeof window.Quill !== 'undefined') {
                    initEditor();
                } else {
                    this.loadQuill().then(() => initEditor()).catch(console.error);
                }
                this.loadAnnouncements();
            } else if (tabId === 'history') {
                this.loadHistory();
                this.loadManualSnapshots();
            } else if (tabId === 'backups') {
                this.loadBackupsDashboard();
            } else if (tabId === 'gemini') {
                this.loadGeminiStatus();
            } else if (tabId === 'quizzes') {
                this.quizSubTab = 'active';
                this.loadQuizzes();
            } else if (tabId === 'cache') {
                this.cacheSubjectFilter = 'all';
                this.cacheSearchQuery = '';
                this.loadCacheStats();
            } else if (tabId === 'analytics') {
                this.loadAnalytics();
            }
        } else {
            contentDiv.innerHTML = `<div class="p-8 text-center text-gray-400 glass rounded-2xl">
                <h2 class="text-2xl mb-2">قريباً</h2>
                <p>هذا القسم قيد التطوير...</p>
            </div>`;
        }
    },

    async loadPortalSettings() {
        if (!this.permissions || !this.permissions.manage_passwords) return;
        const topToggle = document.getElementById('portal-mode-top-toggle');
        const topLabel = document.getElementById('portal-mode-top-label');
        const mobileToggle = document.getElementById('portal-mode-mobile-toggle');
        const mobileLabel = document.getElementById('portal-mode-mobile-label');
        if (!topToggle && !mobileToggle) return;

        if (topToggle) topToggle.disabled = true;
        if (topLabel) topLabel.innerText = 'جاري التحميل';
        if (mobileToggle) mobileToggle.disabled = true;
        if (mobileLabel) mobileLabel.innerText = 'جاري التحميل';

        try {
            const response = await fetch(`${API_BASE}/dent2025_api.php?action=portal_settings&_t=${Date.now()}`, {
                cache: 'no-store',
                credentials: 'same-origin'
            });
            const result = await response.json();
            if (!result.success || !result.data || typeof result.data.multi_specialty_mode !== 'boolean') {
                throw new Error(result.message || 'Invalid portal settings response');
            }

            this.portalMultiSpecialtyMode = result.data.multi_specialty_mode;
            this.updatePortalModeSaveState();
        } catch (e) {
            if (topLabel) topLabel.innerText = 'تعذر التحميل';
            if (mobileLabel) mobileLabel.innerText = 'تعذر التحميل';
            this.showToast('تعذر تحميل إعداد الموقع', true);
        } finally {
            if (topToggle) topToggle.disabled = false;
            if (mobileToggle) mobileToggle.disabled = false;
        }
    },

    updatePortalModeSaveState() {
        const topToggle = document.getElementById('portal-mode-top-toggle');
        const topLabel = document.getElementById('portal-mode-top-label');
        const mobileToggle = document.getElementById('portal-mode-mobile-toggle');
        const mobileLabel = document.getElementById('portal-mode-mobile-label');
        const mobileDot = document.getElementById('portal-mode-mobile-dot');
        if (this.portalMultiSpecialtyMode === null) return;

        const enabled = !!this.portalMultiSpecialtyMode;
        if (topLabel) topLabel.innerText = enabled ? 'مفعّل' : 'معطّل';
        if (topToggle) {
            topToggle.classList.toggle('bg-emerald-500/20', enabled);
            topToggle.classList.toggle('text-emerald-300', enabled);
            topToggle.classList.toggle('bg-white/10', !enabled);
            topToggle.classList.toggle('text-gray-200', !enabled);
        }

        if (mobileLabel) mobileLabel.innerText = enabled ? 'تعدد: مفعّل' : 'تعدد: معطّل';
        if (mobileDot) {
            mobileDot.className = enabled ? 'w-2 h-2 rounded-full bg-emerald-400 shrink-0' : 'w-2 h-2 rounded-full bg-amber-400 shrink-0';
        }
        if (mobileToggle) {
            mobileToggle.classList.toggle('bg-emerald-500/15', enabled);
            mobileToggle.classList.toggle('border-emerald-500/30', enabled);
            mobileToggle.classList.toggle('text-emerald-300', enabled);
            mobileToggle.classList.toggle('bg-white/10', !enabled);
            mobileToggle.classList.toggle('border-white/20', !enabled);
            mobileToggle.classList.toggle('text-gray-200', !enabled);
        }
    },

    async togglePortalModeFromTop() {
        if (!this.permissions.manage_passwords) {
            this.showToast('غير مصرح لك بتغيير هذا الإعداد (صلاحية Master مطلوبة)', true);
            return;
        }
        if (this.portalMultiSpecialtyMode === null) {
            await this.loadPortalSettings();
        }
        if (this.portalMultiSpecialtyMode === null) {
            this.showToast('لم يتم تحميل إعداد الموقع بعد', true);
            return;
        }
        this.savePortalMode(!this.portalMultiSpecialtyMode);
    },

    async savePortalMode(desiredValue) {
        const topToggle = document.getElementById('portal-mode-top-toggle');
        const topLabel = document.getElementById('portal-mode-top-label');
        const mobileToggle = document.getElementById('portal-mode-mobile-toggle');
        const mobileLabel = document.getElementById('portal-mode-mobile-label');
        if (!this.permissions.manage_passwords) return;

        const nextValue = !!desiredValue;
        const confirmation = nextValue
            ? 'سيتم السماح للطلاب باختيار جميع التخصصات. هل تريد المتابعة؟'
            : 'سيتم تثبيت الموقع على طب الأسنان، السنة الثالثة، الترم الأول. هل تريد المتابعة؟';
        if (!window.confirm(confirmation)) {
            this.updatePortalModeSaveState();
            return;
        }

        if (topToggle) topToggle.disabled = true;
        if (topLabel) topLabel.innerText = 'جاري الحفظ...';
        if (mobileToggle) mobileToggle.disabled = true;
        if (mobileLabel) mobileLabel.innerText = 'جاري الحفظ...';
        try {
            const response = await fetch(`${API_BASE}/dent2025_api.php?action=save_portal_settings`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    password: this.pass,
                    multi_specialty_mode: nextValue
                })
            });
            const result = await response.json();
            if (!result.success) throw new Error(result.message || 'Save failed');

            this.portalMultiSpecialtyMode = nextValue;
            this.updatePortalModeSaveState();
            this.showToast(nextValue ? 'تم تفعيل وضع تعدد التخصصات للموقع بنجاح' : 'تم تفعيل وضع المسار الثابت بنجاح');
        } catch (e) {
            this.updatePortalModeSaveState();
            this.showToast('فشل حفظ إعداد الموقع: ' + (e.message || ''), true);
        } finally {
            if (topToggle) topToggle.disabled = false;
            if (mobileToggle) mobileToggle.disabled = false;
            this.updatePortalModeSaveState();
        }
    },

    showLoading(show) {
        const loader = document.getElementById('loading');
        if (loader) {
            if (show) {
                loader.classList.remove('hidden');
                loader.classList.add('flex');
            } else {
                loader.classList.add('hidden');
                loader.classList.remove('flex');
            }
        }
    },

    showToast(msg, isError = false) {
        const toast = document.getElementById('toast');
        if (!toast) return;
        if (this._toastTimer) {
            clearTimeout(this._toastTimer);
        }
        document.getElementById('toast-msg').innerText = msg;
        document.getElementById('toast-icon').innerText = isError ? '' : '';
        
        if (isError) {
            toast.classList.remove('glass');
            toast.classList.add('bg-red-500');
        } else {
            toast.classList.add('glass');
            toast.classList.remove('bg-red-500');
        }
        
        toast.classList.remove('opacity-0', 'pointer-events-none');
        toast.style.transform = 'translate(-50%, 20px)';
        
        this._toastTimer = setTimeout(() => {
            toast.classList.add('opacity-0', 'pointer-events-none');
            toast.style.transform = 'translate(-50%, 0)';
        }, 3000);
    },

    openModal(modalId) {
        const el = document.getElementById(modalId);
        if (el) {
            el.classList.remove('hidden');
            document.body.classList.add('overflow-hidden');
        }
    },

    closeModal(modalId) {
        const el = document.getElementById(modalId);
        if (el) {
            el.classList.add('hidden');
            const hasOtherOpenModal = document.querySelector('[id$="-modal"]:not(.hidden)');
            if (!hasOtherOpenModal) {
                document.body.classList.remove('overflow-hidden');
            }
        }
    },

    escapeHtml(str) {
        if (str === null || str === undefined) return '';
        return String(str).replace(/[&<>"']/g, function(m) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[m];
        });
    },

    sanitizeUrl(url) {
        if (!url) return '#';
        const trimmed = String(url).trim();
        if (/^(https?:\/\/|mailto:|\/)/i.test(trimmed)) {
            return this.escapeHtml(trimmed);
        }
        return '#blocked';
    },

    getRiyadhTodayStr() {
        try {
            return new Intl.DateTimeFormat('en-CA', {
                timeZone: 'Asia/Riyadh',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit'
            }).format(new Date());
        } catch (e) {
            const ksa = new Date(Date.now() + 3 * 3600 * 1000);
            return ksa.toISOString().split('T')[0];
        }
    },

    normalizeArabic(str) {
        if (!str) return '';
        return String(str)
            .replace(/[أإآ]/g, 'ا')
            .replace(/ة/g, 'ه')
            .replace(/ى/g, 'ي')
            .toLowerCase()
            .trim();
    },

    updateYearOptions(specId, yearId) {
        const specEl = document.getElementById(specId);
        const yearEl = document.getElementById(yearId);
        if (!specEl || !yearEl) return;

        const spec = specEl.value;
        const prevYear = yearEl.value;

        let options = [];

        const hasAllOption = specId.startsWith('ann-');
        
        if (spec === 'pre-med') {
            if (hasAllOption) {
                options = [
                    { val: 'all', label: 'الكل' },
                    { val: 1, label: 'سنة 1 (تحضيري)' }
                ];
            } else {
                options = [
                    { val: 1, label: 'سنة 1 (تحضيري)' }
                ];
            }
        } else if (spec === 'all') {
            options = [
                { val: 'all', label: 'الكل' },
                { val: 1, label: 'سنة 1' },
                { val: 2, label: 'سنة 2' },
                { val: 3, label: 'سنة 3' },
                { val: 4, label: 'سنة 4' },
                { val: 5, label: 'سنة 5' },
                { val: 6, label: 'سنة 6' }
            ];
        } else {
            // dentistry or medicine (Years 2 to 6)
            if (hasAllOption) {
                options = [{ val: 'all', label: 'الكل' }];
            } else {
                options = [];
            }
            for (let y = 2; y <= 6; y++) {
                options.push({ val: y, label: `سنة ${y}` });
            }
        }

        yearEl.innerHTML = options.map(o => `<option value="${o.val}">${o.label}</option>`).join('');

        const normalizedPrev = (spec === 'pre-med' && String(prevYear) === '0') ? '1' : String(prevYear);
        if (options.some(o => String(o.val) === normalizedPrev)) {
            yearEl.value = normalizedPrev;
        } else {
            yearEl.value = options[0].val;
        }
    },

    onSubjectSpecChange() {
        this.updateYearOptions('sub-spec', 'sub-year');
        if (this.focusMode && this.focusMode.enabled) {
            this.focusMode.specialty = document.getElementById('sub-spec').value;
            this.focusMode.year = document.getElementById('sub-year').value;
            this.saveFocusMode();
            this.renderFocusBar();
        }
        this.loadSubjects();
    },

    onSubjectFilterChange() {
        if (this.focusMode && this.focusMode.enabled) {
            const yEl = document.getElementById('sub-year');
            const sEl = document.getElementById('sub-sem');
            if (yEl) this.focusMode.year = yEl.value;
            if (sEl) this.focusMode.semester = sEl.value;
            this.saveFocusMode();
            this.renderFocusBar();
        }
        this.loadSubjects();
    },

    onClassSpecChange() {
        this.updateYearOptions('cls-spec', 'cls-year');
        if (this.focusMode && this.focusMode.enabled) {
            this.focusMode.specialty = document.getElementById('cls-spec').value;
            this.focusMode.year = document.getElementById('cls-year').value;
            this.saveFocusMode();
            this.renderFocusBar();
        }
        this.loadClasses();
    },

    onClassFilterChange() {
        if (this.focusMode && this.focusMode.enabled) {
            const yEl = document.getElementById('cls-year');
            const sEl = document.getElementById('cls-sem');
            if (yEl) this.focusMode.year = yEl.value;
            if (sEl) this.focusMode.semester = sEl.value;
            this.saveFocusMode();
            this.renderFocusBar();
        }
        this.loadClasses();
    },

    onAnnouncementSpecChange() {
        this.updateYearOptions('ann-spec', 'ann-year');
    },

    // --- UNIVERSAL FOCUS MODE (ACTIVE TRACK) METHODS ---

    initFocusMode() {
        const STORAGE_KEY = 'dent2025_admin_focus_v2';
        let saved = null;
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (raw) saved = JSON.parse(raw);
        } catch(e) {
            console.warn('Error reading saved focusMode:', e);
        }

        // Check URL search parameters (e.g. ?track=dentistry_3_1 or ?specialty=dentistry&year=3&semester=1 or ?focus=0)
        const urlParams = new URLSearchParams(window.location.search);
        const urlTrack = urlParams.get('track');
        const urlSpec = urlParams.get('specialty');
        const urlYear = urlParams.get('year');
        const urlSem = urlParams.get('semester');
        const urlFocus = urlParams.get('focus');

        if (urlTrack) {
            const parts = urlTrack.split('_');
            if (parts.length >= 3) {
                this.focusMode = {
                    enabled: true,
                    specialty: parts[0],
                    year: String(parts[1]),
                    semester: String(parts[2])
                };
            }
        } else if (urlSpec && urlYear && urlSem) {
            this.focusMode = {
                enabled: true,
                specialty: urlSpec,
                year: String(urlYear),
                semester: String(urlSem)
            };
        } else if (urlFocus === '0' || urlFocus === 'false') {
            this.focusMode = {
                enabled: false,
                specialty: (saved && saved.specialty) ? saved.specialty : 'dentistry',
                year: (saved && saved.year) ? String(saved.year) : '3',
                semester: (saved && saved.semester) ? String(saved.semester) : '1'
            };
        } else if (saved && saved.specialty && saved.year && saved.semester) {
            this.focusMode = {
                enabled: saved.enabled !== undefined ? !!saved.enabled : true,
                specialty: saved.specialty,
                year: String(saved.year),
                semester: String(saved.semester)
            };
        } else {
            // Default on entry: Dentistry Year 3 Semester 1, enabled = true
            this.focusMode = {
                enabled: true,
                specialty: 'dentistry',
                year: '3',
                semester: '1'
            };
        }

        this.enforceLeaderContext();
        this.renderFocusBar();
    },

    enforceLeaderContext() {
        this._isScopedLeader = false;
        this._leaderAllowedContexts = [];
        if (!this.passkeyInfo) return;
        const perms = this.permissions || {};
        const allowed = Array.isArray(this.passkeyInfo.allowed_contexts) ? this.passkeyInfo.allowed_contexts : [];
        const isMaster = !!perms.manage_passwords || allowed.includes('*');
        if (!isMaster && allowed.length > 0) {
            this._isScopedLeader = true;
            this._leaderAllowedContexts = allowed.slice();
            const curCtx = `${this.focusMode.specialty}_${this.focusMode.specialty === 'pre-med' ? '1' : this.focusMode.year}_${this.focusMode.semester}`;
            const targetCtx = allowed.includes(curCtx) ? curCtx : allowed[0];
            const parts = targetCtx.split('_');
            if (parts.length >= 3) {
                this.focusMode = {
                    enabled: true,
                    specialty: parts[0],
                    year: parts[0] === 'pre-med' ? '1' : String(parts[1]),
                    semester: String(parts[2])
                };
            }
            const lockTrackPicker = allowed.length <= 1;
            const popBtn = document.getElementById('focus-track-btn');
            if (popBtn) popBtn.disabled = lockTrackPicker;
            const mobileTrackBtn = document.getElementById('mobile-header-track-btn');
            if (mobileTrackBtn) mobileTrackBtn.disabled = lockTrackPicker;
            const toggleBtn = document.getElementById('focus-toggle-btn');
            if (toggleBtn) toggleBtn.classList.add('hidden');
            const mobileToggleBtn = document.getElementById('mobile-sheet-toggle-btn');
            if (mobileToggleBtn) mobileToggleBtn.classList.add('hidden');
        } else {
            const popBtn = document.getElementById('focus-track-btn');
            if (popBtn) popBtn.disabled = false;
            const mobileTrackBtn = document.getElementById('mobile-header-track-btn');
            if (mobileTrackBtn) mobileTrackBtn.disabled = false;
            const toggleBtn = document.getElementById('focus-toggle-btn');
            if (toggleBtn) toggleBtn.classList.remove('hidden');
            const mobileToggleBtn = document.getElementById('mobile-sheet-toggle-btn');
            if (mobileToggleBtn) mobileToggleBtn.classList.remove('hidden');
        }
    },

    isContextAllowedForLeader(specialty, year, semester) {
        if (!this._isScopedLeader) return true;
        const normYear = specialty === 'pre-med' ? '1' : String(year);
        return this._leaderAllowedContexts.includes(`${specialty}_${normYear}_${semester}`);
    },

    applyTabContextLocks(specId, yearId, semId) {
        const lockSingle = !!(this._isScopedLeader && this._leaderAllowedContexts.length <= 1);
        [specId, yearId, semId].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.disabled = lockSingle;
        });
    },

    saveFocusMode() {
        try {
            localStorage.setItem('dent2025_admin_focus_v2', JSON.stringify(this.focusMode));
        } catch(e) {
            console.warn('Failed to save focusMode to localStorage:', e);
        }
    },

    toggleFocusMode() {
        if (this._isScopedLeader) {
            this.showToast('حسابك مقيد بالمسار المخصص له فقط', true);
            return;
        }
        this.focusMode.enabled = !this.focusMode.enabled;
        this.saveFocusMode();
        this.renderFocusBar();
        this.showToast(this.focusMode.enabled ? 'تم تفعيل وضع التركيز الأكاديمي' : 'تم تفعيل عرض الكل');
        this.refreshCurrentTab();
    },

    setFocusTrack(specialty, year, semester) {
        const allowedSpecialties = ['dentistry', 'medicine', 'pre-med'];
        const normalizedSpecialty = allowedSpecialties.includes(String(specialty)) ? String(specialty) : 'dentistry';
        const normalizedYear = normalizedSpecialty === 'pre-med' ? '1' : String(year);
        const normalizedSem = ['1', '2'].includes(String(semester)) ? String(semester) : '1';
        if (!this.isContextAllowedForLeader(normalizedSpecialty, normalizedYear, normalizedSem)) {
            this.showToast('غير مصرح لك بالانتقال إلى مسار خارج نطاق صلاحيتك', true);
            return;
        }
        this.focusMode.specialty = normalizedSpecialty;
        this.focusMode.year = normalizedYear;
        this.focusMode.semester = normalizedSem;
        this.focusMode.enabled = true;
        this.saveFocusMode();
        this.renderFocusBar();
        this.showToast(`تم تغيير وضع التركيز إلى: ${this.getTrackLabel(normalizedSpecialty, normalizedYear, normalizedSem)}`);
        this.refreshCurrentTab();
    },

    getTrackLabel(spec, year, sem) {
        const specNames = {
            'dentistry': 'طب الأسنان',
            'medicine': 'الطب البشري',
            'pre-med': 'السنة التحضيرية'
        };
        const sName = specNames[spec] || spec;
        const yName = (spec === 'pre-med') ? 'سنة 1 (تحضيري)' : `سنة ${year}`;
        const semName = `الترم ${sem}`;
        return `${sName} - ${yName} - ${semName}`;
    },

    renderFocusBar() {
        const trackBtn = document.getElementById('focus-track-btn');
        const trackText = document.getElementById('focus-track-text');
        const toggleBtn = document.getElementById('focus-toggle-btn');
        const toggleText = document.getElementById('focus-toggle-text');
        const barLabel = document.getElementById('focus-bar-label');

        // Mobile header elements
        const mobileTrackText = document.getElementById('mobile-header-track-text');
        const mobileSheetToggleText = document.getElementById('mobile-sheet-toggle-text');

        const isEnabled = this.focusMode && this.focusMode.enabled;
        const label = this.getTrackLabel(this.focusMode.specialty, this.focusMode.year, this.focusMode.semester);

        if (mobileTrackText) {
            if (isEnabled) {
                const spec = this.focusMode.specialty;
                const shortSpec = spec === 'dentistry' ? 'طب الأسنان' : (spec === 'medicine' ? 'الطب البشري' : 'تحضيري');
                if (spec === 'pre-med') {
                    mobileTrackText.innerText = `تحضيري - ت${this.focusMode.semester}`;
                } else {
                    mobileTrackText.innerText = `${shortSpec} - س${this.focusMode.year} - ت${this.focusMode.semester}`;
                }
            } else {
                mobileTrackText.innerText = 'عرض شامل (الكل)';
            }
        }
        if (mobileSheetToggleText) {
            mobileSheetToggleText.innerText = isEnabled ? 'عرض شامل (الكل)' : `تفعيل (${label})`;
        }
        if (!trackText || !toggleBtn) return;

        if (isEnabled) {
            if (barLabel) barLabel.innerText = 'التركيز:';
            trackText.innerText = label;
            if (trackBtn) {
                trackBtn.className = 'px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 border border-white/20 text-white font-medium flex items-center gap-1.5 transition text-xs';
            }
            if (toggleText) toggleText.innerText = 'عرض الكل';
            toggleBtn.className = `px-2.5 py-1 rounded-lg bg-transparent hover:bg-white/5 border border-white/10 text-gray-400 hover:text-white text-xs transition${this._isScopedLeader ? ' hidden' : ''}`;
        } else {
            if (barLabel) barLabel.innerText = 'التركيز:';
            trackText.innerText = 'عرض شامل (الكل)';
            if (trackBtn) {
                trackBtn.className = 'px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-gray-400 font-medium flex items-center gap-1.5 transition text-xs';
            }
            if (toggleText) toggleText.innerText = `تفعيل التركيز (${label})`;
            toggleBtn.className = `px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 border border-white/20 text-gray-200 hover:text-white text-xs transition${this._isScopedLeader ? ' hidden' : ''}`;
        }
        const mobileToggleBtn = document.getElementById('mobile-sheet-toggle-btn');
        if (mobileToggleBtn) mobileToggleBtn.classList.toggle('hidden', !!this._isScopedLeader);
    },

    refreshCurrentTab() {
        this._evtFilterOverride = false;
        this._annFilterOverride = false;
        if (!this.currentTab) return;
        if (this.currentTab === 'subjects') {
            this.loadSubjects();
        } else if (this.currentTab === 'classes') {
            this.loadClasses();
        } else if (this.currentTab === 'events') {
            if (this.eventsData && Array.isArray(this.eventsData)) {
                if (this.focusMode && this.focusMode.enabled) {
                    const scopeEl = document.getElementById('evt-filter-scope');
                    const yearEl = document.getElementById('evt-filter-year');
                    if (scopeEl) scopeEl.value = this.focusMode.specialty;
                    if (yearEl) yearEl.value = this.focusMode.year;
                } else {
                    const scopeEl = document.getElementById('evt-filter-scope');
                    const yearEl = document.getElementById('evt-filter-year');
                    if (scopeEl) scopeEl.value = 'all';
                    if (yearEl) yearEl.value = 'all';
                }
                this.renderEvents();
            } else {
                this.loadEvents();
            }
        } else if (this.currentTab === 'announcements') {
            if (this.announcementsData && Array.isArray(this.announcementsData)) {
                if (this.focusMode && this.focusMode.enabled) {
                    const filterSpec = document.getElementById('ann-filter-spec');
                    const filterYear = document.getElementById('ann-filter-year');
                    const filterSem = document.getElementById('ann-filter-sem');
                    if (filterSpec) {
                        filterSpec.value = this.focusMode.specialty;
                        this.updateYearOptions('ann-filter-spec', 'ann-filter-year');
                    }
                    if (filterYear) filterYear.value = this.focusMode.year;
                    if (filterSem) filterSem.value = this.focusMode.semester;
                } else {
                    const filterSpec = document.getElementById('ann-filter-spec');
                    const filterYear = document.getElementById('ann-filter-year');
                    const filterSem = document.getElementById('ann-filter-sem');
                    if (filterSpec) {
                        filterSpec.value = 'all';
                        this.updateYearOptions('ann-filter-spec', 'ann-filter-year');
                    }
                    if (filterYear) filterYear.value = 'all';
                    if (filterSem) filterSem.value = 'all';
                }
                this.renderAnnouncements();
            } else {
                this.loadAnnouncements();
            }
        } else if (this.currentTab === 'quizzes') {
            this.updateQuizTrashBadge();
            this.updateAdminPollsBadge();
            if (this.quizSubTab === 'trash') {
                if (Array.isArray(this.trashedQuizzesData)) {
                    this.filterTrashedQuizzesTable();
                } else {
                    this.loadTrashedQuizzes();
                }
            } else if (this.quizSubTab === 'polls') {
                if (Array.isArray(this.adminPollsData)) {
                    this.renderAdminPollsTable(this.adminPollsData);
                } else {
                    this.loadAdminPolls();
                }
            } else {
                if (this.quizzesData && Array.isArray(this.quizzesData)) {
                    this.filterQuizzesTable();
                } else {
                    this.loadQuizzes();
                }
            }
        } else if (this.currentTab === 'cache') {
            this.cacheSubjectFilter = 'all';
            this.cacheSearchQuery = '';
            // Reload from the server so a focus change also picks up repaired
            // subject metadata and freshly scanned pending files.
            this.loadCacheStats();
        } else if (this.currentTab === 'analytics') {
            this.loadAnalytics(null, true);
        }
    },

    toggleFocusPopover() {
        const pop = document.getElementById('focus-track-popover');
        if (!pop) return;
        const isHidden = pop.classList.contains('hidden');
        if (isHidden) {
            this.openFocusPopover();
        } else {
            this.closeFocusPopover();
        }
    },

    openFocusPopover() {
        const pop = document.getElementById('focus-track-popover');
        const caret = document.getElementById('focus-caret-icon');
        if (!pop) return;

        const specEl = document.getElementById('pop-focus-spec');
        const semEl = document.getElementById('pop-focus-sem');
        if (specEl) specEl.value = this.focusMode.specialty;
        this.updateYearOptions('pop-focus-spec', 'pop-focus-year');
        const yearEl = document.getElementById('pop-focus-year');
        if (yearEl) yearEl.value = this.focusMode.year;
        if (semEl) semEl.value = this.focusMode.semester;

        pop.classList.remove('hidden');
        if (caret) caret.classList.add('rotate-180');
    },

    closeFocusPopover() {
        const pop = document.getElementById('focus-track-popover');
        const caret = document.getElementById('focus-caret-icon');
        if (pop) pop.classList.add('hidden');
        if (caret) caret.classList.remove('rotate-180');
    },

    onFocusPopoverSpecChange() {
        this.updateYearOptions('pop-focus-spec', 'pop-focus-year');
    },

    quickSetFocusPreset(spec, year, sem) {
        this.setFocusTrack(spec, year, sem);
        this.closeFocusPopover();
    },

    applyFocusFromPopover() {
        const specEl = document.getElementById('pop-focus-spec');
        const yearEl = document.getElementById('pop-focus-year');
        const semEl = document.getElementById('pop-focus-sem');
        if (!specEl || !yearEl || !semEl) return;
        const spec = specEl.value;
        const year = yearEl.value;
        const sem = semEl.value;
        this.setFocusTrack(spec, year, sem);
        this.closeFocusPopover();
    },

    openMobileTrackSheet() {
        const sheet = document.getElementById('mobile-track-sheet');
        if (!sheet) return;
        const specEl = document.getElementById('mobile-sheet-spec');
        const semEl = document.getElementById('mobile-sheet-sem');
        if (specEl) specEl.value = this.focusMode.specialty;
        this.updateYearOptions('mobile-sheet-spec', 'mobile-sheet-year');
        const yearEl = document.getElementById('mobile-sheet-year');
        if (yearEl) yearEl.value = this.focusMode.year;
        if (semEl) semEl.value = this.focusMode.semester;

        const toggleText = document.getElementById('mobile-sheet-toggle-text');
        if (toggleText) {
            const isEnabled = this.focusMode && this.focusMode.enabled;
            const label = this.getTrackLabel(this.focusMode.specialty, this.focusMode.year, this.focusMode.semester);
            toggleText.innerText = isEnabled ? 'عرض شامل (الكل)' : `تفعيل (${label})`;
        }

        sheet.classList.remove('hidden');
        document.body.classList.add('overflow-hidden');
    },

    closeMobileTrackSheet() {
        const sheet = document.getElementById('mobile-track-sheet');
        if (sheet) sheet.classList.add('hidden');
        const hasOpenModal = document.querySelector('[id$="-modal"]:not(.hidden)');
        const drawerOpen = !document.getElementById('mobile-drawer')?.classList.contains('translate-x-full');
        if (!hasOpenModal && !drawerOpen) {
            document.body.classList.remove('overflow-hidden');
        }
    },

    onMobileTrackSheetSpecChange() {
        this.updateYearOptions('mobile-sheet-spec', 'mobile-sheet-year');
    },

    applyMobileTrackSheet() {
        const specEl = document.getElementById('mobile-sheet-spec');
        const yearEl = document.getElementById('mobile-sheet-year');
        const semEl = document.getElementById('mobile-sheet-sem');
        if (!specEl || !yearEl || !semEl) return;
        this.setFocusTrack(specEl.value, yearEl.value, semEl.value);
        this.closeMobileTrackSheet();
    },

    // --- TAB 1: PASSWORDS & ACCESS ---

    loadPasswords() {
        const hasCached = Array.isArray(this.passwordsData) && this.passwordsData.length > 0;
        if (hasCached) {
            this.renderPasswords();
        } else {
            this.showLoading(true);
        }

        fetch(API_BASE + '/dent2025_api.php?action=get_passwords', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password: this.pass })
        })
        .then(r => r.json())
        .then(res => {
            if (!hasCached) this.showLoading(false);
            if (res.success && Array.isArray(res.data)) {
                this.passwordsData = res.data;
                this.renderPasswords();
            } else {
                this.showToast(res.message || 'فشل تحميل كلمات المرور', true);
            }
        })
        .catch(e => {
            if (!hasCached) this.showLoading(false);
            console.error('loadPasswords error:', e);
            this.showToast(hasCached ? 'تعذر تحديث قائمة المفاتيح، يتم عرض النسخة المؤقتة' : 'خطأ في الاتصال بالخادم', true);
        });
    },

    copyPasskeyById(id) {
        const entry = (this.passwordsData || []).find(item => item.id === id);
        if (entry && entry.passkey) {
            this.copyToClipboard(entry.passkey, 'تم نسخ كلمة المرور');
        }
    },

    toggleKeyVisibility(id) {
        this.visibleKeys[id] = !this.visibleKeys[id];
        this.renderPasswords();
    },

    renderPasswords() {
        const container = document.getElementById('passwords-list');
        if (!container) return;
        if (!this.passwordsData || this.passwordsData.length === 0) {
            container.innerHTML = '<p class="text-gray-400">لا توجد كلمات مرور مسجلة حالياً.</p>';
            return;
        }

        const permLabels = {
            add_subject: 'إضافة مواد',
            delete_subject: 'حذف مواد',
            edit_core_subject: 'تعديل الأساسيات',
            edit_basic_subject: 'تعديل المحاضر/الروابط',
            global_events: 'أحداث عامة',
            semester_events: 'أحداث الترم',
            global_announcements: 'إعلانات عامة',
            semester_announcements: 'إعلانات الترم',
            timetable: 'الجداول الدراسية',
            manage_passwords: 'إدارة الصلاحيات'
        };

        let html = '';
        this.passwordsData.forEach(p => {
            const isVisible = !!this.visibleKeys[p.id];
            const passDisplay = isVisible ? p.passkey : '••••••••••••';
            const allowedCtx = Array.isArray(p.allowed_contexts) ? p.allowed_contexts.join(', ') : '*';
            
            const safeId = this.escapeHtml(p.id);
            const safeLabel = this.escapeHtml(p.label || 'بدون عنوان');
            const safePassDisplay = this.escapeHtml(passDisplay);
            const safeAllowedCtx = this.escapeHtml(allowedCtx);
            
            let permBadges = '';
            const perms = p.permissions || {};
            const isFullMaster = !!perms.manage_passwords;
            
            if (isFullMaster) {
                permBadges = `<span class="bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 px-2.5 py-0.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5"><svg class="w-3.5 h-3.5 text-indigo-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"/></svg><span>كامل الصلاحيات (Full Master Access)</span></span>`;
            } else {
                let grantedCount = 0;
                for (let [k, label] of Object.entries(permLabels)) {
                    if (perms[k]) {
                        grantedCount++;
                        permBadges += `<span class="bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 px-2 py-0.5 rounded text-xs font-medium">${this.escapeHtml(label)}</span> `;
                    }
                }
                if (grantedCount === 0) {
                    permBadges = '<span class="text-gray-500 text-xs">لا توجد صلاحيات ممنوحة</span>';
                }
            }

            html += `
                <div class="glass p-4 sm:p-5 rounded-2xl border border-white/10 hover:border-white/20 transition-all duration-300 relative shadow-lg shadow-black/20 min-w-0 overflow-hidden">
                    <div class="flex flex-col md:flex-row justify-between items-start md:items-center gap-3.5 mb-3.5 border-b border-white/5 pb-3.5">
                        <div class="min-w-0 flex-1">
                            <div class="flex items-center gap-2.5 flex-wrap">
                                <h3 class="text-base sm:text-lg font-bold text-white break-words">${safeLabel}</h3>
                                <span class="bg-primary/20 text-accent font-mono text-xs px-2.5 py-0.5 rounded-lg border border-primary/30 select-all">${safeId}</span>
                                ${isFullMaster ? '<span class="bg-purple-500/20 text-purple-300 text-[11px] px-2 py-0.5 rounded-lg border border-purple-500/30 font-semibold">مفتاح إشراف رئيسي</span>' : '<span class="bg-sky-500/15 text-sky-300 text-[11px] px-2 py-0.5 rounded-lg border border-sky-500/25">مشرف مسار محدد</span>'}
                            </div>
                            <div class="flex items-center gap-2 mt-2.5 flex-wrap">
                                <span class="text-xs text-gray-400">كلمة المرور:</span>
                                <div class="inline-flex items-center gap-1.5 bg-black/50 px-2.5 py-1 rounded-lg border border-white/10" dir="ltr">
                                    <code class="text-gray-200 text-sm font-mono tracking-wider font-semibold select-all">${safePassDisplay}</code>
                                    <button onclick="AdminApp.toggleKeyVisibility('${safeId}')" class="text-gray-400 hover:text-white p-1 rounded hover:bg-white/10 transition" title="${isVisible ? 'إخفاء' : 'إظهار'}">
                                        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/></svg>
                                    </button>
                                    <button onclick="AdminApp.copyPasskeyById('${safeId}')" class="text-gray-400 hover:text-white p-1 rounded hover:bg-white/10 transition" title="نسخ كلمة المرور">
                                        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"/></svg>
                                    </button>
                                </div>
                            </div>
                        </div>
                        <div class="flex items-center gap-2 self-start md:self-center shrink-0 pt-1 md:pt-0">
                            <button onclick="AdminApp.editPassword('${safeId}')" class="btn btn-secondary !min-h-0 !h-8 !py-0 !px-3 text-xs flex items-center gap-1.5 transition">
                                <svg class="w-3.5 h-3.5 opacity-80" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
                                <span>تعديل</span>
                            </button>
                            <button onclick="AdminApp.deletePassword('${safeId}')" class="btn btn-danger !min-h-0 !h-8 !py-0 !px-3 text-xs flex items-center gap-1.5 transition">
                                <svg class="w-3.5 h-3.5 opacity-80" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                                <span>حذف</span>
                            </button>
                        </div>
                    </div>
                    
                    <div class="space-y-2.5 text-xs">
                        <div class="flex items-center gap-2 flex-wrap">
                            <span class="text-gray-400 font-medium shrink-0">السياقات المسموحة:</span>
                            <span class="bg-white/10 text-gray-200 px-2.5 py-0.5 rounded-md font-mono border border-white/15 select-all" dir="ltr">${safeAllowedCtx}</span>
                        </div>
                        <div>
                            <span class="text-gray-400 block mb-1.5 font-medium">الصلاحيات الممنوحة:</span>
                            <div class="flex flex-wrap gap-1.5">${permBadges}</div>
                        </div>
                    </div>
                </div>
            `;
        });

        container.innerHTML = html;
    },

    openPasswordModal() {
        document.getElementById('pass-id').value = '';
        document.getElementById('pass-label').value = '';
        document.getElementById('pass-key').value = '';
        document.getElementById('pass-contexts').value = '*';
        document.getElementById('pass-modal-title').innerText = 'إضافة كلمة مرور جديدة';

        const permKeys = ['add_subject', 'delete_subject', 'edit_core_subject', 'edit_basic_subject', 'global_events', 'semester_events', 'global_announcements', 'semester_announcements', 'timetable', 'manage_passwords'];
        permKeys.forEach(k => {
            const chk = document.getElementById(`perm-${k}`);
            if (chk) chk.checked = false;
        });

        this.openModal('password-modal');
    },

    editPassword(id) {
        const p = (this.passwordsData || []).find(item => item.id === id);
        if (!p) return;

        document.getElementById('pass-id').value = p.id;
        document.getElementById('pass-label').value = p.label || '';
        document.getElementById('pass-key').value = p.passkey || '';
        document.getElementById('pass-contexts').value = Array.isArray(p.allowed_contexts) ? p.allowed_contexts.join(', ') : (p.allowed_contexts || '*');
        document.getElementById('pass-modal-title').innerText = `تعديل كلمة المرور: ${p.label || p.id}`;

        const perms = p.permissions || {};
        const permKeys = ['add_subject', 'delete_subject', 'edit_core_subject', 'edit_basic_subject', 'global_events', 'semester_events', 'global_announcements', 'semester_announcements', 'timetable', 'manage_passwords'];
        permKeys.forEach(k => {
            const chk = document.getElementById(`perm-${k}`);
            if (chk) chk.checked = !!perms[k];
        });

        this.openModal('password-modal');
    },

    savePassword() {
        const id = document.getElementById('pass-id').value.trim();
        const label = document.getElementById('pass-label').value.trim();
        const passkey = document.getElementById('pass-key').value.trim();
        const contextsRaw = document.getElementById('pass-contexts').value.trim();

        if (!passkey) {
            this.showToast('يرجى إدخال رمز كلمة المرور (Passkey)', true);
            return;
        }

        let allowed_contexts = ['*'];
        if (contextsRaw && contextsRaw !== '*') {
            allowed_contexts = contextsRaw.split(',').map(s => s.trim()).filter(Boolean);
        }

        const permissions = {};
        const permKeys = ['add_subject', 'delete_subject', 'edit_core_subject', 'edit_basic_subject', 'global_events', 'semester_events', 'global_announcements', 'semester_announcements', 'timetable', 'manage_passwords'];
        permKeys.forEach(k => {
            const chk = document.getElementById(`perm-${k}`);
            permissions[k] = chk ? chk.checked : false;
        });

        const entry = {
            id: id || ('pass_' + Math.random().toString(36).substring(2, 9)),
            label: label || 'كلمة مرور جديدة',
            passkey: passkey,
            allowed_contexts: allowed_contexts,
            permissions: permissions
        };

        const origEntry = id ? (this.passwordsData || []).find(item => item.id === id) : null;
        const rotatedOwnKey = !!(origEntry && origEntry.passkey === this.pass && entry.passkey !== this.pass);

        this.showLoading(true);
        fetch(API_BASE + '/dent2025_api.php?action=save_password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                password: this.pass,
                entry: entry
            })
        })
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (res.success) {
                if (rotatedOwnKey) {
                    this.pass = entry.passkey;
                    try {
                        if (localStorage.getItem('dent2025_admin_pass')) localStorage.setItem('dent2025_admin_pass', entry.passkey);
                        if (sessionStorage.getItem('dent2025_admin_pass')) sessionStorage.setItem('dent2025_admin_pass', entry.passkey);
                    } catch (err) {}
                }
                this.showToast('تم حفظ كلمة المرور والصلاحيات بنجاح');
                this.closeModal('password-modal');
                this.loadPasswords();
            } else {
                this.showToast(res.message || 'فشل حفظ كلمة المرور', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('savePassword error:', e);
            this.showToast('خطأ في الاتصال بالخادم', true);
        });
    },

    deletePassword(id) {
        const target = (this.passwordsData || []).find(item => item.id === id);
        if (target && target.passkey === this.pass) {
            this.showToast('لا يمكنك حذف كلمة المرور التي تستخدمها حالياً', true);
            return;
        }
        const masterCount = (this.passwordsData || []).filter(item => item.permissions && item.permissions.manage_passwords).length;
        if (target && target.permissions && target.permissions.manage_passwords && masterCount <= 1) {
            this.showToast('لا يمكن حذف آخر مفتاح إشراف رئيسي في النظام', true);
            return;
        }
        if (!confirm('هل أنت متأكد من حذف كلمة المرور هذه؟ سيؤدي ذلك لقطع صلاحيات صاحب المفتاح.')) return;

        this.showLoading(true);
        fetch(API_BASE + '/dent2025_api.php?action=delete_password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                password: this.pass,
                id: id
            })
        })
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (res.success) {
                this.showToast('تم حذف كلمة المرور');
                this.loadPasswords();
            } else {
                this.showToast(res.message || 'فشل حذف كلمة المرور', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('deletePassword error:', e);
            this.showToast('خطأ في الاتصال بالخادم', true);
        });
    },

    // --- TAB 2: EVENTS ---

    onEventFilterChange(isUserFilter = false) {
        if (isUserFilter && !this._isScopedLeader && this.focusMode && this.focusMode.enabled) {
            this._evtFilterOverride = true;
        }
        this.renderEvents();
    },

    toggleEventTargetFields() {
        const isGlobal = document.getElementById('evt-is-global') ? document.getElementById('evt-is-global').checked : false;
        const targetFields = document.getElementById('evt-target-fields');
        if (targetFields) {
            if (isGlobal) {
                targetFields.classList.add('hidden');
            } else {
                targetFields.classList.remove('hidden');
            }
        }
        this.updateEventAudiencePreview();
    },

    updateEventAudiencePreview() {
        const audienceText = document.getElementById('evt-audience-text');
        const audiencePill = document.getElementById('evt-audience-pill');
        if (!audienceText) return;

        const isGlobal = document.getElementById('evt-is-global') ? document.getElementById('evt-is-global').checked : false;

        if (isGlobal) {
            audienceText.innerText = 'الفئة المستهدفة: جميع الدفعات والتخصصات (حدث عام)';
            if (audiencePill) {
                audiencePill.className = 'text-xs bg-gray-500/10 border border-gray-500/30 text-gray-200 px-3 py-1.5 rounded-lg flex items-center gap-2';
            }
        } else {
            const specEl = document.getElementById('evt-entry-spec');
            const yearEl = document.getElementById('evt-entry-year');
            const semEl = document.getElementById('evt-entry-sem');

            const specNames = { 'dentistry': 'طب الأسنان', 'medicine': 'الطب البشري', 'pre-med': 'السنة التحضيرية' };
            const spec = specEl ? specEl.value : 'dentistry';
            const year = yearEl ? yearEl.value : '2';
            const sem = semEl ? semEl.value : '1';

            const name = specNames[spec] || spec;
            const yearLabel = (spec === 'pre-med') ? 'سنة 1 (تحضيري)' : `سنة ${year}`;
            
            audienceText.innerText = `الفئة المستهدفة: ${name} | ${yearLabel} | الترم ${sem}`;
            if (audiencePill) {
                audiencePill.className = 'text-xs bg-gray-500/10 border border-gray-500/30 text-gray-200 px-3 py-1.5 rounded-lg flex items-center gap-2';
            }
        }
    },

    loadEvents() {
        if (!this._evtFilterOverride) {
            if (this.focusMode && this.focusMode.enabled) {
                const scopeEl = document.getElementById('evt-filter-scope');
                const yearEl = document.getElementById('evt-filter-year');
                if (scopeEl) scopeEl.value = this.focusMode.specialty;
                if (yearEl) yearEl.value = this.focusMode.year;
            } else {
                const scopeEl = document.getElementById('evt-filter-scope');
                const yearEl = document.getElementById('evt-filter-year');
                if (scopeEl) scopeEl.value = 'all';
                if (yearEl) yearEl.value = 'all';
            }
        }
        if (this._isScopedLeader && this._leaderAllowedContexts && this._leaderAllowedContexts.length === 1) {
            this.applyTabContextLocks('evt-filter-scope', 'evt-filter-year', null);
        }

        const hasCached = Array.isArray(this.eventsData) && this.eventsData.length > 0;
        if (hasCached) {
            this.renderEvents();
        } else {
            this.showLoading(true);
        }

        fetch(`${API_BASE}/schedule_backend.php?schedule_id=all&_t=${Date.now()}&nocache=1`)
        .then(r => r.json())
        .then(res => {
            if (!hasCached) this.showLoading(false);
            if (res.success && Array.isArray(res.data)) {
                this.eventsData = res.data;
                this.renderEvents();
            } else {
                this.showToast(res.message || 'فشل تحميل الأحداث', true);
            }
        })
        .catch(e => {
            if (!hasCached) this.showLoading(false);
            console.error('loadEvents error:', e);
            this.showToast(hasCached ? 'تعذر تحديث الأحداث، يتم عرض النسخة المؤقتة' : 'خطأ في الاتصال بالخادم', true);
        });
    },

    renderEvents() {
        const container = document.getElementById('events-list');
        if (!container) return;

        const rawEvents = this.eventsData || [];
        const todayStr = this.getRiyadhTodayStr();

        // 1. Calculate Stats
        let totalCount = rawEvents.length;
        let globalCount = 0;
        let examCount = 0;
        let holidayCount = 0;
        let upcomingCount = 0;

        rawEvents.forEach(ev => {
            if (ev.is_global) globalCount++;
            if (['exam', 'midterm', 'quiz', 'final'].includes(ev.type)) examCount++;
            if (ev.type === 'holiday') holidayCount++;

            const end = ev.end_date || ev.date;
            if (end >= todayStr) upcomingCount++;
        });

        if (document.getElementById('evt-stat-total')) document.getElementById('evt-stat-total').innerText = totalCount;
        if (document.getElementById('evt-stat-global')) document.getElementById('evt-stat-global').innerText = globalCount;
        if (document.getElementById('evt-stat-exams')) document.getElementById('evt-stat-exams').innerText = examCount;
        if (document.getElementById('evt-stat-holidays')) document.getElementById('evt-stat-holidays').innerText = holidayCount;
        if (document.getElementById('evt-stat-upcoming')) document.getElementById('evt-stat-upcoming').innerText = upcomingCount;

        // 2. Read Filter Values
        const scopeFilter = document.getElementById('evt-filter-scope') ? document.getElementById('evt-filter-scope').value : 'all';
        const yearFilter = document.getElementById('evt-filter-year') ? document.getElementById('evt-filter-year').value : 'all';
        const typeFilter = document.getElementById('evt-filter-type') ? document.getElementById('evt-filter-type').value : 'all';
        const searchQuery = document.getElementById('evt-search-input') ? document.getElementById('evt-search-input').value.trim().toLowerCase() : '';

        // 3. Filter Events
        const useFocusFilter = this.focusMode && this.focusMode.enabled && (this._isScopedLeader || !this._evtFilterOverride);
        const filteredEvents = rawEvents.filter(ev => {
            if (useFocusFilter) {
                // Keep all global events
                if (ev.is_global) {
                    if (typeFilter !== 'all' && ev.type !== typeFilter) return false;
                    if (searchQuery) {
                        const titleStr = (ev.title || '').toLowerCase();
                        const dateStr = (ev.date || '').toLowerCase();
                        const hijriStr = (ev.hijri || '').toLowerCase();
                        if (!titleStr.includes(searchQuery) && !dateStr.includes(searchQuery) && !hijriStr.includes(searchQuery)) {
                            return false;
                        }
                    }
                    return true;
                }

                // Non-global events: specialty must match
                if (ev.specialty && ev.specialty !== this.focusMode.specialty) return false;

                // Year must match
                const fYear = String(this.focusMode.year);
                const isPreMed = (this.focusMode.specialty === 'pre-med');
                const matchesYear = String(ev.year) === fYear || 
                    (isPreMed && (ev.specialty === 'pre-med' || ev.year === 0 || ev.year === 1));
                if (!matchesYear) return false;

                // Semester match if specified
                if (ev.semester && String(ev.semester) !== String(this.focusMode.semester)) return false;

                // Type Filter
                if (typeFilter !== 'all' && ev.type !== typeFilter) return false;

                // Search Query
                if (searchQuery) {
                    const titleStr = (ev.title || '').toLowerCase();
                    const dateStr = (ev.date || '').toLowerCase();
                    const hijriStr = (ev.hijri || '').toLowerCase();
                    if (!titleStr.includes(searchQuery) && !dateStr.includes(searchQuery) && !hijriStr.includes(searchQuery)) {
                        return false;
                    }
                }
                return true;
            }

            // Normal Filtering (when Focus Mode is OFF)
            // Scope Filter
            if (scopeFilter === 'global' && !ev.is_global) return false;
            if (scopeFilter === 'dentistry' && ev.specialty !== 'dentistry' && !ev.is_global) return false;
            if (scopeFilter === 'medicine' && ev.specialty !== 'medicine' && !ev.is_global) return false;
            if (scopeFilter === 'pre-med' && ev.specialty !== 'pre-med' && !ev.is_global) return false;

            // Year Filter
            if (yearFilter !== 'all' && !ev.is_global) {
                const matchesYear = String(ev.year) === String(yearFilter) || 
                    ((yearFilter === '0' || yearFilter === '1') && (ev.specialty === 'pre-med' || ev.year === 0 || ev.year === 1));
                if (!matchesYear) return false;
            }

            // Type Filter
            if (typeFilter !== 'all' && ev.type !== typeFilter) return false;

            // Search Query
            if (searchQuery) {
                const titleStr = (ev.title || '').toLowerCase();
                const dateStr = (ev.date || '').toLowerCase();
                const hijriStr = (ev.hijri || '').toLowerCase();
                if (!titleStr.includes(searchQuery) && !dateStr.includes(searchQuery) && !hijriStr.includes(searchQuery)) {
                    return false;
                }
            }

            return true;
        });

        if (filteredEvents.length === 0) {
            container.innerHTML = `
                <div class="p-12 text-center text-gray-400 glass rounded-2xl">
                    <span class="text-4xl block mb-3"></span>
                    <h3 class="text-xl font-bold mb-1 text-white">لا توجد أحداث مطابقة</h3>
                    <p class="text-xs">جرب تغيير خيارات التصفية أو كلمة البحث للأحداث.</p>
                </div>
            `;
            return;
        }

        // 4. Categorize Events
        const categories = {
            global: { title: 'الأحداث العامة (Global Events)', events: [], icon: '' },
            'pre-med': { title: 'السنة التحضيرية (Pre-Med)', events: [], icon: '' },
            dentistry: { title: 'طب الأسنان (Dentistry)', events: [], icon: '' },
            medicine: { title: 'الطب البشري (Medicine)', events: [], icon: '' },
            other_batches: { title: 'أحداث الدفعات الأخرى', events: [], icon: '' }
        };

        filteredEvents.forEach(ev => {
            if (ev.is_global || ev.schedule_id === 'global') {
                categories.global.events.push(ev);
            } else if (ev.specialty === 'pre-med') {
                categories['pre-med'].events.push(ev);
            } else if (ev.specialty === 'dentistry') {
                categories.dentistry.events.push(ev);
            } else if (ev.specialty === 'medicine') {
                categories.medicine.events.push(ev);
            } else {
                categories.other_batches.events.push(ev);
            }
        });

        const typeBadges = {
            start: '<span class="text-sky-300 border border-sky-500/20 px-2 py-0.5 rounded-lg text-xs">بداية ترم</span>',
            exam: '<span class="text-rose-300 border border-rose-500/20 px-2 py-0.5 rounded-lg text-xs font-semibold">اختبارات</span>',
            midterm: '<span class="text-rose-300 border border-rose-500/20 px-2 py-0.5 rounded-lg text-xs font-semibold">اختبار منتصف</span>',
            quiz: '<span class="text-amber-300 border border-amber-500/20 px-2 py-0.5 rounded-lg text-xs font-semibold">كويز</span>',
            final: '<span class="text-rose-300 border border-rose-500/20 px-2 py-0.5 rounded-lg text-xs font-semibold">اختبار نهائي</span>',
            holiday: '<span class="text-emerald-300 border border-emerald-500/20 px-2 py-0.5 rounded-lg text-xs">إجازة رسمية</span>',
            payment: '<span class="text-amber-300 border border-amber-500/20 px-2 py-0.5 rounded-lg text-xs">مكافآت / رسوم</span>',
            research: '<span class="text-sky-300 border border-sky-500/20 px-2 py-0.5 rounded-lg text-xs">أبحاث</span>',
            deadline: '<span class="text-amber-300 border border-amber-500/20 px-2 py-0.5 rounded-lg text-xs">موعد تسليم</span>',
            other: '<span class="text-gray-300 border border-gray-500/20 px-2 py-0.5 rounded-lg text-xs">حدث آخر</span>'
        };

        let html = '';

        for (let [catKey, catObj] of Object.entries(categories)) {
            if (catObj.events.length === 0) continue;

            html += `
                <div class="space-y-3">
                    <div class="flex items-center gap-3 border-b border-white/10 pb-2">
                        <h3 class="text-lg font-bold text-white flex items-center gap-2">
                            <span>${catObj.title}</span>
                            <span class="bg-white/10 text-gray-300 text-xs px-2.5 py-0.5 rounded-lg font-mono">${catObj.events.length}</span>
                        </h3>
                    </div>
                    <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            `;

            catObj.events.forEach(ev => {
                const dateStr = ev.date || '';
                const endDateStr = ev.end_date || '';

                let statusBadge = '<span class="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2 py-0.5 rounded text-xs">قادم</span>';

                if (endDateStr) {
                    if (todayStr < dateStr) {
                        statusBadge = '<span class="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2 py-0.5 rounded text-xs">قادم</span>';
                    } else if (todayStr >= dateStr && todayStr <= endDateStr) {
                        statusBadge = '<span class="bg-amber-500/20 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded text-xs font-bold animate-pulse">اليوم / جاري</span>';
                    } else {
                        statusBadge = '<span class="bg-gray-500/20 text-gray-400 border border-gray-500/30 px-2 py-0.5 rounded text-xs">منتهي</span>';
                    }
                } else {
                    if (todayStr < dateStr) {
                        statusBadge = '<span class="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2 py-0.5 rounded text-xs">قادم</span>';
                    } else if (todayStr === dateStr) {
                        statusBadge = '<span class="bg-gray-500/20 text-gray-300 border border-gray-500/30 px-2 py-0.5 rounded text-xs font-bold animate-pulse">اليوم</span>';
                    } else {
                        statusBadge = '<span class="bg-gray-500/20 text-gray-400 border border-gray-500/30 px-2 py-0.5 rounded text-xs">منتهي</span>';
                    }
                }

                const isGlobal = !!ev.is_global || ev.schedule_id === 'global';

                let targetBadge = '';
                if (isGlobal) {
                    targetBadge = '<span class="bg-gray-500/20 text-gray-300 border border-gray-500/30 px-2 py-0.5 rounded text-xs">عام (Global)</span>';
                } else {
                    const specNames = { 'dentistry': 'أسنان', 'medicine': 'بشري', 'pre-med': 'تحضيري' };
                    const specTxt = this.escapeHtml(specNames[ev.specialty] || ev.specialty || '');
                    const yearTxt = this.escapeHtml(ev.specialty === 'pre-med' ? 'سنة 1' : (ev.year ? `سنة ${ev.year}` : ''));
                    const semTxt = this.escapeHtml(ev.semester ? `ترم ${ev.semester}` : '');
                    targetBadge = `<span class="bg-white/10 text-gray-200 border border-white/20 px-2 py-0.5 rounded text-xs font-semibold">${specTxt} | ${yearTxt} | ${semTxt}</span>`;
                }

                const schedIdAttr = ev.schedule_id || (isGlobal ? 'global' : '');
                const safeEvId = this.escapeHtml(ev.id);
                const safeSchedId = this.escapeHtml(schedIdAttr);
                const safeTitle = this.escapeHtml(ev.title || 'بدون عنوان');
                const safeDateStr = this.escapeHtml(dateStr);
                const safeEndDateStr = endDateStr ? this.escapeHtml(endDateStr) : '';
                const safeHijri = ev.hijri ? this.escapeHtml(ev.hijri) : '';

                html += `
                    <div class="glass p-4 rounded-2xl border border-white/10 flex flex-col justify-between hover:border-white/20 transition-all duration-300 min-w-0 overflow-hidden shadow-lg shadow-black/20">
                        <div>
                            <div class="flex justify-between items-start mb-2 gap-2 flex-wrap">
                                ${typeBadges[ev.type] || (ev.type_label ? `<span class="text-gray-300 border border-gray-500/20 px-2 py-0.5 rounded-lg text-xs">${this.escapeHtml(ev.type_label)}</span>` : typeBadges['other'])}
                                <div class="flex items-center gap-1 flex-wrap">
                                    ${targetBadge}
                                    ${statusBadge}
                                </div>
                            </div>
                            <h4 class="text-base font-bold text-white mb-2 break-words">${safeTitle}</h4>
                            <div class="text-xs text-gray-400 space-y-1 mb-4">
                                <div>التاريخ: <span class="text-gray-200 font-mono">${safeDateStr}${safeEndDateStr ? ' إلى ' + safeEndDateStr : ''}</span></div>
                                ${safeHijri ? `<div> الهجري: <span class="text-gray-300 font-mono">${safeHijri}</span></div>` : ''}
                            </div>
                        </div>
                        <div class="grid grid-cols-2 gap-2 border-t border-white/5 pt-2.5 w-full">
                            <button onclick="AdminApp.editEvent('${safeEvId}')" class="btn btn-secondary !min-h-0 !h-8 !py-0 !px-2 text-xs flex items-center justify-center gap-1.5 transition text-gray-300 hover:text-white font-medium">
                                <svg class="w-3.5 h-3.5 opacity-80 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
                                <span>تعديل</span>
                            </button>
                            <button onclick="AdminApp.deleteEvent('${safeEvId}', '${safeSchedId}')" class="btn btn-danger !min-h-0 !h-8 !py-0 !px-2 text-xs flex items-center justify-center gap-1.5 transition font-medium">
                                <svg class="w-3.5 h-3.5 opacity-80 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                                <span>حذف</span>
                            </button>
                        </div>
                    </div>
                `;
            });

            html += `
                    </div>
                </div>
            `;
        }

        container.innerHTML = html;
    },

    openEventModal() {
        this._editingEventOriginalScheduleId = null;
        document.getElementById('evt-id').value = '';
        document.getElementById('evt-title').value = '';
        document.getElementById('evt-type').value = 'start';
        document.getElementById('evt-date').value = this.getRiyadhTodayStr();
        document.getElementById('evt-end-date').value = '';
        document.getElementById('evt-hijri').value = '';
        
        const scopeSelect = document.getElementById('evt-filter-scope');
        const scope = scopeSelect ? scopeSelect.value : 'all';
        const canGlobal = !!(this.permissions && (this.permissions.global_events || this.permissions.manage_passwords));

        const isGlobalChk = document.getElementById('evt-is-global');
        if (isGlobalChk) {
            isGlobalChk.disabled = !canGlobal;
            isGlobalChk.checked = canGlobal && (scope === 'global');
        }

        if (this.focusMode && this.focusMode.enabled) {
            if (isGlobalChk) isGlobalChk.checked = false;
            if (document.getElementById('evt-entry-spec')) {
                document.getElementById('evt-entry-spec').value = this.focusMode.specialty;
                this.updateYearOptions('evt-entry-spec', 'evt-entry-year');
            }
            if (document.getElementById('evt-entry-year')) {
                document.getElementById('evt-entry-year').value = this.focusMode.year;
            }
            if (document.getElementById('evt-entry-sem')) {
                document.getElementById('evt-entry-sem').value = this.focusMode.semester;
            }
        } else if (document.getElementById('evt-entry-spec')) {
            if (scope === 'dentistry' || scope === 'medicine' || scope === 'pre-med') {
                document.getElementById('evt-entry-spec').value = scope;
            } else {
                document.getElementById('evt-entry-spec').value = 'dentistry';
            }
            this.updateYearOptions('evt-entry-spec', 'evt-entry-year');
            if (document.getElementById('evt-entry-sem')) {
                document.getElementById('evt-entry-sem').value = '1';
            }
        }
        this.applyTabContextLocks('evt-entry-spec', 'evt-entry-year', 'evt-entry-sem');

        this.toggleEventTargetFields();
        document.getElementById('event-modal-title').innerText = 'إضافة حدث جديد';
        this.openModal('event-modal');
    },

    editEvent(id) {
        const ev = (this.eventsData || []).find(item => item.id === id);
        if (!ev) return;

        const isGlobal = !!ev.is_global || ev.schedule_id === 'global';
        this._editingEventOriginalScheduleId = isGlobal ? 'global' : (ev.schedule_id || `${ev.specialty || 'dentistry'}_y${ev.specialty === 'pre-med' ? 1 : (ev.year || 2)}_s${ev.semester || 1}`);

        document.getElementById('evt-id').value = ev.id;
        document.getElementById('evt-title').value = ev.title || '';
        document.getElementById('evt-type').value = ev.type || 'other';
        document.getElementById('evt-date').value = ev.date || '';
        document.getElementById('evt-end-date').value = ev.end_date || '';
        document.getElementById('evt-hijri').value = ev.hijri || '';

        const canGlobal = !!(this.permissions && (this.permissions.global_events || this.permissions.manage_passwords));
        const isGlobalChk = document.getElementById('evt-is-global');
        if (isGlobalChk) {
            isGlobalChk.disabled = !canGlobal;
            isGlobalChk.checked = isGlobal;
        }

        if (!isGlobal) {
            const spec = ev.specialty || 'dentistry';
            const rawYr = (spec === 'pre-med' && (ev.year === 0 || ev.year === '0')) ? 1 : ev.year;
            const year = rawYr || (spec === 'pre-med' ? 1 : 2);
            const sem = ev.semester || 1;

            if (document.getElementById('evt-entry-spec')) document.getElementById('evt-entry-spec').value = spec;
            this.updateYearOptions('evt-entry-spec', 'evt-entry-year');
            if (document.getElementById('evt-entry-year')) document.getElementById('evt-entry-year').value = year;
            if (document.getElementById('evt-entry-sem')) document.getElementById('evt-entry-sem').value = sem;
        }
        this.applyTabContextLocks('evt-entry-spec', 'evt-entry-year', 'evt-entry-sem');

        this.toggleEventTargetFields();
        document.getElementById('event-modal-title').innerText = `تعديل الحدث: ${ev.title || ev.id}`;
        this.openModal('event-modal');
    },

    saveEvent() {
        const id = document.getElementById('evt-id').value.trim();
        const title = document.getElementById('evt-title').value.trim();
        const type = document.getElementById('evt-type').value;
        const date = document.getElementById('evt-date').value;
        const endDate = document.getElementById('evt-end-date').value;
        const hijri = document.getElementById('evt-hijri').value.trim();
        const isGlobal = document.getElementById('evt-is-global').checked;

        if (!title || !date) {
            this.showToast('يرجى إدخال عنوان الحدث وتاريخ البداية', true);
            return;
        }
        if (endDate && endDate < date) {
            this.showToast('تاريخ النهاية يجب أن يكون بعد أو يساوي تاريخ البداية', true);
            return;
        }

        let scheduleId = 'global';

        let payload = {
            password: this.pass,
            action: id ? 'edit' : 'add',
            id: id || ('evt_' + Math.random().toString(36).substring(2, 9)),
            title: title,
            type: type,
            date: date,
            end_date: endDate || null,
            hijri: hijri,
            is_global: isGlobal
        };
        if (id && this._editingEventOriginalScheduleId) {
            payload.original_schedule_id = this._editingEventOriginalScheduleId;
        }

        if (!isGlobal) {
            const spec = document.getElementById('evt-entry-spec').value;
            const year = document.getElementById('evt-entry-year').value;
            const sem = document.getElementById('evt-entry-sem').value;
            scheduleId = `${spec}_y${year}_s${sem}`;
            payload.specialty = spec;
            payload.year = parseInt(year);
            payload.semester = parseInt(sem);
        }
        payload.schedule_id = scheduleId;

        this.showLoading(true);
        fetch(API_BASE + '/schedule_backend.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        })
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (res.success) {
                this._editingEventOriginalScheduleId = null;
                Object.keys(sessionStorage).forEach(k => {
                    if (k.startsWith('dent2025_schedule_') || k.startsWith('dent2025_dashboard_data_')) {
                        sessionStorage.removeItem(k);
                    }
                });
                this.showToast('تم حفظ الحدث بنجاح');
                this.closeModal('event-modal');
                this.loadEvents();
            } else {
                this.showToast(res.message || 'فشل حفظ الحدث', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('saveEvent error:', e);
            this.showToast('خطأ في الاتصال بالخادم', true);
        });
    },

    deleteEvent(id, scheduleId) {
        if (!confirm('هل أنت متأكد من حذف هذا الحدث؟')) return;

        const isGlobal = (scheduleId === 'global' || !scheduleId);
        let payload = {
            password: this.pass,
            id: id,
            is_global: isGlobal,
            schedule_id: scheduleId || 'global'
        };

        this.showLoading(true);
        fetch(API_BASE + '/schedule_backend.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...payload, action: 'delete' })
        })
        .then(async r => {
            const res = await r.json().catch(() => ({ success: false, message: `HTTP ${r.status}` }));
            if (r.status === 403 || r.status === 429) {
                return res;
            }
            if (!res.success) {
                return fetch(API_BASE + '/schedule_backend.php', {
                    method: 'DELETE',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                }).then(r2 => r2.json());
            }
            return res;
        })
        .then(res => {
            this.showLoading(false);
            if (res.success) {
                Object.keys(sessionStorage).forEach(k => {
                    if (k.startsWith('dent2025_schedule_') || k.startsWith('dent2025_dashboard_data_')) {
                        sessionStorage.removeItem(k);
                    }
                });
                this.showToast('تم حذف الحدث');
                this.loadEvents();
            } else {
                this.showToast(res.message || 'فشل حذف الحدث', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('deleteEvent error:', e);
            this.showToast('خطأ في الاتصال بالخادم', true);
        });
    },

    // --- TAB 3: SUBJECTS & LINKS ---

    loadSubjects() {
        let spec = 'dentistry';
        let year = '3';
        let sem = '1';

        if (this.focusMode && this.focusMode.enabled) {
            spec = this.focusMode.specialty;
            year = String(this.focusMode.year);
            sem = String(this.focusMode.semester);

            const specEl = document.getElementById('sub-spec');
            const yearEl = document.getElementById('sub-year');
            const semEl = document.getElementById('sub-sem');
            if (specEl) {
                specEl.value = spec;
                this.updateYearOptions('sub-spec', 'sub-year');
            }
            if (yearEl) yearEl.value = year;
            if (semEl) semEl.value = sem;
        } else {
            this.updateYearOptions('sub-spec', 'sub-year');
            const specEl = document.getElementById('sub-spec');
            const yearEl = document.getElementById('sub-year');
            const semEl = document.getElementById('sub-sem');
            if (specEl) spec = specEl.value;
            if (yearEl) year = yearEl.value;
            if (semEl) sem = semEl.value;
        }
        this.applyTabContextLocks('sub-spec', 'sub-year', 'sub-sem');

        this.showLoading(true);
        fetch(`${API_BASE}/dent2025_api.php?action=data&specialty=${spec}&year=${year}&semester=${sem}&nocache=1`)
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (res.success && res.data && Array.isArray(res.data.subjects)) {
                this.subjectsData = res.data.subjects;
                this.renderSubjects();
            } else {
                this.showToast(res.message || 'فشل تحميل المواد', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('loadSubjects error:', e);
            this.showToast('خطأ في الاتصال بالخادم', true);
        });
    },

    renderSubjects() {
        const container = document.getElementById('subjects-list');
        if (!container) return;

        if (!this.subjectsData || this.subjectsData.length === 0) {
            container.innerHTML = `
                <div class="p-8 text-center text-gray-400">
                    <span class="text-3xl block mb-2"></span>
                    <h3 class="text-lg font-bold mb-1 text-white">لا توجد مواد مسجلة</h3>
                    <p class="text-xs text-gray-400">انقر على "إضافة مادة جديدة" لإضافة أول مادة في هذا الترم.</p>
                </div>
            `;
            return;
        }

        let html = '';

        this.subjectsData.forEach(sub => {
            const links = sub.links || [];
            let linksHtml = '';

            if (links.length > 0) {
                linksHtml = links.map(l => {
                    let icon = '';
                    
                    
                    

                    const safeUrl = this.sanitizeUrl(l.url);
                    const safeTitle = this.escapeHtml(l.title || l.url);
                    const safeLinkId = parseInt(l.id, 10) || 0;

                    return `
                        <div class="flex justify-between items-start sm:items-center bg-black/30 p-2 rounded-lg border border-white/5 text-xs gap-2 min-w-0">
                            <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="text-gray-300 hover:text-white flex items-start gap-1.5 min-w-0 flex-1">
                                <span class="shrink-0">${icon}</span>
                                <span class="break-words [overflow-wrap:anywhere] min-w-0 leading-snug">${safeTitle}</span>
                            </a>
                            <button onclick="AdminApp.deleteLink(${safeLinkId})" class="text-red-400 hover:text-red-300 text-[11px] px-2 py-0.5 bg-red-500/10 hover:bg-red-500/20 rounded border border-red-500/20 shrink-0">حذف</button>
                        </div>
                    `;
                }).join('');
            } else {
                linksHtml = '<p class="text-[11px] text-gray-500 py-1">لا توجد روابط مساعدة مضافة بعد.</p>';
            }

            const safeSubId = parseInt(sub.id, 10) || 0;
            const safeSubName = this.escapeHtml(sub.name);
            const safeHours = this.escapeHtml(sub.hours || '0');
            const safeMarks = this.escapeHtml(sub.marks || 'غير محدد');
            const safeChapId = this.escapeHtml(sub.chapters_folder_id || 'غير مرتبط');
            const safeMatId = this.escapeHtml(sub.materials_folder_id || 'غير مرتبط');

            html += `
                <div class="bg-black/30 p-3 sm:p-4 rounded-xl border border-white/10 relative hover:border-white/20 transition max-w-full overflow-hidden">
                    <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2.5 mb-3 border-b border-white/5 pb-2.5 w-full min-w-0">
                        <div class="min-w-0 flex-1 w-full">
                            <h3 class="text-base sm:text-lg font-bold text-white leading-snug mb-1.5 break-words max-w-full">${safeSubName}</h3>
                            <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-gray-400 max-w-full">
                                <span class="shrink-0">الساعات: <strong class="text-gray-200 font-mono">${safeHours}</strong></span>
                                <span class="text-gray-600 shrink-0">•</span>
                                <span class="break-words min-w-0">توزيع الدرجات: <strong class="text-gray-200 font-medium break-words">${safeMarks}</strong></span>
                            </div>
                        </div>
                        <div class="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5 w-full sm:w-auto shrink-0 pt-1 sm:pt-0">
                            ${sub.chapters_folder_id ? `<button onclick="AdminApp.openChapterOrderModal(${safeSubId})" class="btn btn-secondary text-xs py-1.5 px-2.5 flex items-center justify-center gap-1" title="ترتيب الشباتر وإخفاء المكرر"><svg class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h10"></path></svg><span>الترتيب</span></button>` : ''}
                            <button onclick="AdminApp.openAddLinkModal(${safeSubId})" class="btn btn-secondary text-xs py-1.5 px-2.5 flex items-center justify-center gap-1">+ رابط</button>
                            <button onclick="AdminApp.openEditSubjectModal(${safeSubId})" class="btn btn-primary text-xs py-1.5 px-2.5 flex items-center justify-center gap-1">تعديل</button>
                            <button onclick="AdminApp.deleteSubject(${safeSubId})" class="btn btn-danger text-xs py-1.5 px-2.5 flex items-center justify-center gap-1">حذف</button>
                        </div>
                    </div>

                    <!-- Mobile Details Accordion Toggle Button -->
                    <button type="button" onclick="AdminApp.toggleSubjectDetails(${safeSubId})" class="text-[11px] text-gray-400 hover:text-white flex items-center justify-between sm:hidden w-full pt-1.5 transition select-none" aria-label="عرض التفاصيل والروابط">
                        <span class="font-medium">التفاصيل والروابط (${links.length})</span>
                        <svg class="w-3.5 h-3.5 transform transition-transform" id="sub-arrow-${safeSubId}" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path>
                        </svg>
                    </button>

                    <!-- Details Container: Collapsible on phone, always visible on tablet/desktop -->
                    <div id="sub-details-${safeSubId}" class="hidden sm:block space-y-2.5 mt-2.5 max-w-full overflow-hidden">
                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                            <div class="bg-black/25 p-2 rounded-lg border border-white/5 flex items-center justify-between gap-2 min-w-0 overflow-hidden">
                                <span class="text-gray-400 text-[11px] shrink-0 font-medium">الشباتر:</span>
                                <code class="text-gray-300 font-mono text-[11px] bg-black/40 px-2 py-0.5 rounded select-all truncate border border-white/5 min-w-0 flex-1 text-left" dir="ltr">${safeChapId}</code>
                            </div>
                            <div class="bg-black/25 p-2 rounded-lg border border-white/5 flex items-center justify-between gap-2 min-w-0 overflow-hidden">
                                <span class="text-gray-400 text-[11px] shrink-0 font-medium">التجميعات:</span>
                                <code class="text-gray-300 font-mono text-[11px] bg-black/40 px-2 py-0.5 rounded select-all truncate border border-white/5 min-w-0 flex-1 text-left" dir="ltr">${safeMatId}</code>
                            </div>
                        </div>

                        <div class="max-w-full min-w-0">
                            <h4 class="text-[11px] font-semibold text-gray-400 mb-1.5">الروابط المساعدة والمصادر:</h4>
                            <div class="space-y-1.5 max-w-full min-w-0">${linksHtml}</div>
                        </div>
                    </div>
                </div>
            `;
        });

        container.innerHTML = html;
    },

    toggleSubjectDetails(id) {
        const el = document.getElementById(`sub-details-${id}`);
        const arrow = document.getElementById(`sub-arrow-${id}`);
        if (!el) return;
        const isHidden = el.classList.contains('hidden');
        if (isHidden) {
            el.classList.remove('hidden');
            if (arrow) arrow.classList.add('rotate-180');
        } else {
            el.classList.add('hidden');
            if (arrow) arrow.classList.remove('rotate-180');
        }
    },

    openAddSubjectModal() {
        document.getElementById('add-sub-name').value = '';
        document.getElementById('add-sub-hours').value = '';
        document.getElementById('add-sub-marks').value = '';

        if (this.focusMode && this.focusMode.enabled) {
            const specEl = document.getElementById('sub-spec');
            const yearEl = document.getElementById('sub-year');
            const semEl = document.getElementById('sub-sem');
            if (specEl) {
                specEl.value = this.focusMode.specialty;
                this.updateYearOptions('sub-spec', 'sub-year');
            }
            if (yearEl) yearEl.value = this.focusMode.year;
            if (semEl) semEl.value = this.focusMode.semester;
        }

        const badge = document.getElementById('add-sub-target-badge');
        if (badge) {
            const s = document.getElementById('sub-spec') ? document.getElementById('sub-spec').value : 'dentistry';
            const y = document.getElementById('sub-year') ? document.getElementById('sub-year').value : '3';
            const m = document.getElementById('sub-sem') ? document.getElementById('sub-sem').value : '1';
            badge.innerText = `يضاف إلى: ${this.getTrackLabel(s, y, m)}`;
        }

        this.openModal('add-subject-modal');
    },

    saveNewSubject() {
        const spec = document.getElementById('sub-spec').value;
        const year = parseInt(document.getElementById('sub-year').value);
        const sem = parseInt(document.getElementById('sub-sem').value);

        const name = document.getElementById('add-sub-name').value.trim();
        const hours = document.getElementById('add-sub-hours').value.trim();
        const marks = document.getElementById('add-sub-marks').value.trim();

        if (!name) {
            this.showToast('يرجى إدخال اسم المادة بالإنجليزية', true);
            return;
        }

        this.showLoading(true);
        fetch(API_BASE + '/dent2025_api.php?action=add', {
            method: 'POST',
            body: JSON.stringify({
                password: this.pass,
                specialty: spec,
                year: year,
                semester: sem,
                name: name,
                doctor: '',
                hours: hours,
                marks: marks
            })
        })
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (res.success) {
                this.showToast('تمت إضافة المادة وإنشاء مجلدات قوقل درايف بنجاح');
                this.closeModal('add-subject-modal');
                this.loadSubjects();
            } else {
                this.showToast(res.message || 'فشل إضافة المادة', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('saveNewSubject error:', e);
            this.showToast('خطأ في الاتصال بالخادم', true);
        });
    },

    _chapterOrderState: { subId: null, folderId: '', subjectName: '', items: [], dragIdx: null },

    openChapterOrderModal(subId) {
        const sub = (this.subjectsData || []).find(item => item.id == subId);
        if (!sub || !sub.chapters_folder_id) {
            this.showToast('لا يوجد مجلد شباتر مرتبط بهذه المادة', true);
            return;
        }
        this._chapterOrderState = {
            subId: sub.id,
            folderId: String(sub.chapters_folder_id).trim(),
            subjectName: sub.name || '',
            items: [],
            dragIdx: null
        };
        const titleEl = document.getElementById('chapter-order-subject-name');
        if (titleEl) titleEl.textContent = sub.name || '';
        this.openModal('chapter-order-modal');
        this.reloadChapterOrderModal(false);
    },

    reloadChapterOrderModal(forceRefresh = false) {
        const st = this._chapterOrderState;
        const listEl = document.getElementById('chapter-order-list');
        if (!st || !st.folderId || !listEl) return;

        listEl.innerHTML = `<div class="p-6 text-center text-xs text-gray-400">جاري تحميل قائمة الشباتر من Google Drive...</div>`;
        const url = this.aiExamUrl('list_chapters') +
            `&folder_id=${encodeURIComponent(st.folderId)}&include_hidden=1` +
            (forceRefresh ? '&refresh=1' : '');

        fetch(url, { headers: { 'X-Admin-Pass': this.pass || '' } })
            .then(r => r.json())
            .then(res => {
                if (!res || !res.success || !Array.isArray(res.data)) {
                    listEl.innerHTML = `<div class="p-6 text-center text-xs text-red-400">${this.escapeHtml((res && res.message) || 'تعذر تحميل الشباتر')}</div>`;
                    return;
                }
                st.items = res.data.map(f => ({
                    file_id: String(f.id || ''),
                    name: String(f.name || ''),
                    display_name: String(f.display_name || ''),
                    hidden: !!f.hidden,
                    is_new: !!f.is_new
                }));
                this.renderChapterOrderList();
            })
            .catch(err => {
                console.error('reloadChapterOrderModal error:', err);
                listEl.innerHTML = `<div class="p-6 text-center text-xs text-red-400">خطأ في الاتصال بالخادم</div>`;
            });
    },

    renderChapterOrderList() {
        const st = this._chapterOrderState;
        const listEl = document.getElementById('chapter-order-list');
        if (!listEl) return;
        if (!st.items.length) {
            listEl.innerHTML = `<div class="p-6 text-center text-xs text-gray-400">المجلد فارغ حالياً.</div>`;
            return;
        }
        listEl.innerHTML = st.items.map((it, idx) => {
            const num = String(idx + 1).padStart(2, '0');
            const origClean = it.name.replace(/\.[^/.]{1,6}$/, '');
            const rowOpacity = it.hidden ? 'opacity-50 border-dashed border-zinc-700' : 'border-white/10';
            const newBadge = it.is_new
                ? `<span class="px-1.5 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 text-[10px] shrink-0">جديد</span>`
                : '';
            const aiConfMap = {
                high: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25',
                medium: 'bg-amber-500/15 text-amber-300 border-amber-500/25',
                low: 'bg-red-500/15 text-red-300 border-red-500/25'
            };
            const aiBadge = it.ai_confidence
                ? `<span class="px-1.5 py-0.5 rounded-lg border text-[10px] shrink-0 ${aiConfMap[it.ai_confidence] || aiConfMap.medium}" title="${this.escapeHtml(it.ai_reason || '')}">AI: ${this.escapeHtml(it.ai_confidence)}</span>`
                : '';
            const hiddenBadge = it.hidden
                ? `<span class="px-1.5 py-0.5 rounded-lg bg-zinc-700/60 text-zinc-300 border border-zinc-600/50 text-[10px] shrink-0">مخفي</span>`
                : '';
            return `
                <div class="flex items-center gap-2 p-2.5 rounded-lg bg-black/35 border ${rowOpacity} transition"
                     draggable="true"
                     data-idx="${idx}"
                     ondragstart="AdminApp._onChapterDragStart(event, ${idx})"
                     ondragover="AdminApp._onChapterDragOver(event)"
                     ondrop="AdminApp._onChapterDrop(event, ${idx})">
                    <div class="cursor-grab text-zinc-500 hover:text-zinc-200 px-1 shrink-0 select-none" title="اسحب لإعادة الترتيب">
                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 9h8M8 15h8"></path></svg>
                    </div>
                    <span class="font-mono text-xs text-zinc-400 bg-zinc-800/80 border border-white/10 rounded-lg px-2 py-1 shrink-0">${num}</span>
                    <div class="flex-1 min-w-0 space-y-1">
                        <div class="flex items-center gap-1.5 min-w-0">
                            <span class="text-[11px] text-zinc-400 truncate" dir="ltr" title="${this.escapeHtml(it.name)}">${this.escapeHtml(it.name)}</span>
                            ${newBadge}${aiBadge}${hiddenBadge}
                        </div>
                        <input type="text"
                               value="${this.escapeHtml(it.display_name)}"
                               placeholder="${this.escapeHtml(origClean)}"
                               oninput="AdminApp.updateChapterDisplayName(${idx}, this.value)"
                               class="input-field text-xs py-1 px-2 w-full"
                               dir="auto" />
                    </div>
                    <div class="flex items-center gap-1 shrink-0">
                        <button type="button" onclick="AdminApp.moveChapterOrderItem(${idx}, -1)" ${idx === 0 ? 'disabled' : ''} class="p-1.5 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 text-zinc-200 disabled:opacity-30 border border-white/10" title="أعلى">
                            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 15l7-7 7 7"></path></svg>
                        </button>
                        <button type="button" onclick="AdminApp.moveChapterOrderItem(${idx}, 1)" ${idx === st.items.length - 1 ? 'disabled' : ''} class="p-1.5 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 text-zinc-200 disabled:opacity-30 border border-white/10" title="أسفل">
                            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path></svg>
                        </button>
                        <button type="button" onclick="AdminApp.toggleChapterHidden(${idx})" class="p-1.5 rounded-lg ${it.hidden ? 'bg-zinc-700 text-white' : 'bg-zinc-800/80 text-zinc-400 hover:text-white'} border border-white/10" title="${it.hidden ? 'إظهار للطلاب' : 'إخفاء عن الطلاب'}">
                            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="${it.hidden ? 'M15 12a3 3 0 11-6 0 3 3 0 016 0z M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z' : 'M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21'}"></path></svg>
                        </button>
                    </div>
                </div>
            `;
        }).join('');
    },

    _onChapterDragStart(e, idx) {
        this._chapterOrderState.dragIdx = idx;
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    },

    _onChapterDragOver(e) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    },

    _onChapterDrop(e, targetIdx) {
        e.preventDefault();
        const fromIdx = this._chapterOrderState.dragIdx;
        this._chapterOrderState.dragIdx = null;
        if (fromIdx === null || fromIdx === targetIdx) return;
        const arr = this._chapterOrderState.items;
        const [moved] = arr.splice(fromIdx, 1);
        arr.splice(targetIdx, 0, moved);
        this.renderChapterOrderList();
    },

    moveChapterOrderItem(idx, delta) {
        const arr = this._chapterOrderState.items;
        const target = idx + delta;
        if (target < 0 || target >= arr.length) return;
        const [moved] = arr.splice(idx, 1);
        arr.splice(target, 0, moved);
        this.renderChapterOrderList();
    },

    updateChapterDisplayName(idx, val) {
        if (this._chapterOrderState.items[idx]) {
            this._chapterOrderState.items[idx].display_name = String(val || '');
        }
    },

    toggleChapterHidden(idx) {
        if (this._chapterOrderState.items[idx]) {
            this._chapterOrderState.items[idx].hidden = !this._chapterOrderState.items[idx].hidden;
            this.renderChapterOrderList();
        }
    },

    aiSuggestChapterOrder() {
        const st = this._chapterOrderState;
        if (!st || !st.folderId) return;
        const sub = (this.subjectsData || []).find(item => item.id == st.subId);
        const spec = document.getElementById('sub-specialty')?.value || '';
        const year = document.getElementById('sub-year')?.value || '';
        const sem = document.getElementById('sub-sem')?.value || '';
        const btn = document.getElementById('chapter-order-ai-btn');
        if (btn) btn.disabled = true;
        this.showLoading(true);

        fetch(this.aiExamUrl('ai_suggest_chapter_order'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Admin-Pass': this.pass || '' },
            body: JSON.stringify({
                password: this.pass,
                folder_id: st.folderId,
                materials_folder_id: (sub && sub.materials_folder_id) || '',
                subject_name: st.subjectName || '',
                specialty: spec,
                year: year,
                semester: sem
            })
        })
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (btn) btn.disabled = false;
            if (!res || !res.success || !res.data || !Array.isArray(res.data.ordered)) {
                this.showToast((res && res.message) || 'فشل الترتيب التلقائي', true);
                return;
            }
            const byId = new Map(st.items.map(it => [it.file_id, it]));
            const nextItems = [];
            for (const row of res.data.ordered) {
                const existing = byId.get(row.file_id);
                if (existing) {
                    nextItems.push({
                        ...existing,
                        ai_confidence: row.confidence || 'medium',
                        ai_reason: row.reason || ''
                    });
                    byId.delete(row.file_id);
                }
            }
            for (const leftover of byId.values()) {
                nextItems.push(leftover);
            }
            st.items = nextItems;
            this.renderChapterOrderList();
            this.showToast('تم اقتراح الترتيب بالذكاء الاصطناعي — راجعه ثم اضغط حفظ الترتيب');
        })
        .catch(err => {
            this.showLoading(false);
            if (btn) btn.disabled = false;
            console.error('aiSuggestChapterOrder error:', err);
            this.showToast('خطأ في الاتصال بالخادم', true);
        });
    },

    saveChapterOrder() {
        const st = this._chapterOrderState;
        if (!st || !st.folderId) return;
        const spec = document.getElementById('sub-specialty')?.value || '';
        const year = document.getElementById('sub-year')?.value || '';
        const sem = document.getElementById('sub-sem')?.value || '';

        this.showLoading(true);
        fetch(this.aiExamUrl('save_chapter_order'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Admin-Pass': this.pass || '' },
            body: JSON.stringify({
                password: this.pass,
                folder_id: st.folderId,
                specialty: spec,
                year: year,
                semester: sem,
                items: st.items.map(it => ({
                    file_id: it.file_id,
                    display_name: (it.display_name || '').trim(),
                    hidden: !!it.hidden
                }))
            })
        })
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (res && res.success) {
                try { sessionStorage.removeItem(`dent2025_drive_folder_${st.folderId}`); } catch (e) {}
                this.showToast('تم حفظ ترتيب الشباتر بنجاح');
                this.closeModal('chapter-order-modal');
            } else {
                this.showToast((res && res.message) || 'فشل حفظ الترتيب', true);
            }
        })
        .catch(err => {
            this.showLoading(false);
            console.error('saveChapterOrder error:', err);
            this.showToast('خطأ في الاتصال بالخادم', true);
        });
    },

    openEditSubjectModal(subId) {
        const sub = (this.subjectsData || []).find(item => item.id == subId);
        if (!sub) return;

        const hasCore = (this.permissions && (this.permissions.edit_core_subject || this.permissions.manage_passwords));

        const nameEl = document.getElementById('edit-sub-name');
        const chapEl = document.getElementById('edit-sub-chap-folder');
        const matEl = document.getElementById('edit-sub-mat-folder');

        if (nameEl) {
            nameEl.value = sub.name || '';
            nameEl.readOnly = !hasCore;
            if (!hasCore) nameEl.title = 'تعديل اسم المادة متاح لحسابات الماستر والصلاحيات الأساسية فقط';
        }
        if (chapEl) {
            chapEl.value = sub.chapters_folder_id || '';
            chapEl.readOnly = !hasCore;
        }
        if (matEl) {
            matEl.value = sub.materials_folder_id || '';
            matEl.readOnly = !hasCore;
        }

        document.getElementById('edit-sub-id').value = sub.id;
        const hoursEl = document.getElementById('edit-sub-hours');
        if (hoursEl) hoursEl.value = sub.hours || '';
        const marksEl = document.getElementById('edit-sub-marks');
        if (marksEl) marksEl.value = sub.marks || '';

        this.openModal('edit-subject-modal');
    },

    saveEditedSubject() {
        const id = document.getElementById('edit-sub-id').value;
        const nameEl = document.getElementById('edit-sub-name');
        const name = nameEl ? nameEl.value.trim() : '';
        const hoursEl = document.getElementById('edit-sub-hours');
        const hours = hoursEl ? hoursEl.value.trim() : '';
        const marksEl = document.getElementById('edit-sub-marks');
        const marks = marksEl ? marksEl.value.trim() : '';
        const extractId = (str) => {
            if (!str) return '';
            str = str.trim();
            let m = str.match(/folders\/([a-zA-Z0-9_-]+)/);
            if (m) return m[1];
            m = str.match(/id=([a-zA-Z0-9_-]+)/);
            if (m) return m[1];
            m = str.match(/\/d\/([a-zA-Z0-9_-]+)/);
            if (m) return m[1];
            return str;
        };

        const chapEl = document.getElementById('edit-sub-chap-folder');
        const chapters_folder_id = chapEl ? extractId(chapEl.value) : '';
        const matEl = document.getElementById('edit-sub-mat-folder');
        const materials_folder_id = matEl ? extractId(matEl.value) : '';

        if (!id) return;

        this.showLoading(true);
        fetch(API_BASE + '/dent2025_api.php?action=edit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                password: this.pass,
                id: id,
                name: name,
                hours: hours,
                marks: marks,
                chapters_folder_id: chapters_folder_id,
                materials_folder_id: materials_folder_id
            })
        })
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (res.success) {
                this.showToast('تم تحديث بيانات المادة بنجاح');
                this.closeModal('edit-subject-modal');
                this.loadSubjects();
            } else {
                this.showToast(res.message || 'فشل تحديث بيانات المادة', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('saveEditedSubject error:', e);
            this.showToast('خطأ في الاتصال بالخادم', true);
        });
    },

    deleteSubject(subId) {
        if (!confirm('هل أنت متأكد من حذف هذه المادة وجميع روابطها؟')) return;

        this.showLoading(true);
        fetch(API_BASE + '/dent2025_api.php?action=delete', {
            method: 'POST',
            body: JSON.stringify({
                password: this.pass,
                id: subId
            })
        })
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (res.success) {
                this.showToast('تم حذف المادة بنجاح');
                this.loadSubjects();
            } else {
                this.showToast(res.message || 'فشل حذف المادة', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('deleteSubject error:', e);
            this.showToast('خطأ في الاتصال بالخادم', true);
        });
    },

    openAddLinkModal(subjectId) {
        document.getElementById('link-sub-id').value = subjectId;
        document.getElementById('link-title').value = '';
        document.getElementById('link-url').value = '';

        this.openModal('add-link-modal');
    },

    saveNewLink() {
        const subject_id = document.getElementById('link-sub-id').value;
        const title = document.getElementById('link-title').value.trim();
        const url = document.getElementById('link-url').value.trim();

        if (!title || !url) {
            this.showToast('يرجى إدخال عنوان الرابط ورابط URL', true);
            return;
        }

        this.showLoading(true);
        fetch(API_BASE + '/dent2025_api.php?action=add_link', {
            method: 'POST',
            body: JSON.stringify({
                password: this.pass,
                subject_id: subject_id,
                title: title,
                url: url
            })
        })
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (res.success) {
                this.showToast('تمت إضافة الرابط بنجاح');
                this.closeModal('add-link-modal');
                this.loadSubjects();
            } else {
                this.showToast(res.message || 'فشل إضافة الرابط', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('saveNewLink error:', e);
            this.showToast('خطأ في الاتصال بالخادم', true);
        });
    },

    deleteLink(linkId) {
        if (!confirm('هل أنت متأكد من حذف هذا الرابط؟')) return;

        this.showLoading(true);
        fetch(API_BASE + '/dent2025_api.php?action=delete_link', {
            method: 'POST',
            body: JSON.stringify({
                password: this.pass,
                link_id: linkId
            })
        })
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (res.success) {
                this.showToast('تم حذف الرابط');
                this.loadSubjects();
            } else {
                this.showToast(res.message || 'فشل حذف الرابط', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('deleteLink error:', e);
            this.showToast('خطأ في الاتصال بالخادم', true);
        });
    },

    // --- TAB 4: CLASSES TIMETABLE ---

    loadClasses() {
        let spec = 'dentistry';
        let year = '3';
        let sem = '1';

        if (this.focusMode && this.focusMode.enabled) {
            spec = this.focusMode.specialty;
            year = String(this.focusMode.year);
            sem = String(this.focusMode.semester);

            const specEl = document.getElementById('cls-spec');
            const yearEl = document.getElementById('cls-year');
            const semEl = document.getElementById('cls-sem');
            if (specEl) {
                specEl.value = spec;
                this.updateYearOptions('cls-spec', 'cls-year');
            }
            if (yearEl) yearEl.value = year;
            if (semEl) semEl.value = sem;
        } else {
            this.updateYearOptions('cls-spec', 'cls-year');
            const specEl = document.getElementById('cls-spec');
            const yearEl = document.getElementById('cls-year');
            const semEl = document.getElementById('cls-sem');
            if (specEl) spec = specEl.value;
            if (yearEl) year = yearEl.value;
            if (semEl) sem = semEl.value;
        }
        this.applyTabContextLocks('cls-spec', 'cls-year', 'cls-sem');

        const targetCohort = `${spec}_${year}_${sem}`;
        const hasCached = Array.isArray(this.classesData) && this.classesData.length > 0 && this._classesCohort === targetCohort;
        if (hasCached) {
            this.renderClasses();
        } else {
            this.showLoading(true);
        }

        fetch(`${API_BASE}/dent2025_api.php?action=get_classes&specialty=${spec}&year=${year}&semester=${sem}&_t=${Date.now()}&nocache=1`)
        .then(r => r.json())
        .then(res => {
            if (!hasCached) this.showLoading(false);
            if (res.success && Array.isArray(res.data)) {
                this.classesData = res.data;
                this._classesCohort = targetCohort;
                this.renderClasses();
            } else {
                this.showToast(res.message || 'فشل تحميل الجدول الدراسي', true);
            }
        })
        .catch(e => {
            if (!hasCached) this.showLoading(false);
            console.error('loadClasses error:', e);
            this.showToast(hasCached ? 'تعذر تحديث الجدول، يتم عرض النسخة المؤقتة' : 'خطأ في الاتصال بالخادم', true);
        });
    },

    renderClasses() {
        const container = document.getElementById('classes-timetable');
        if (!container) return;

        if (!this.selectedClassDay) {
            this.selectedClassDay = 'الأحد';
        }

        const isAllWeek = Boolean(this.isAllWeekView);

        // Sync day tab buttons
        document.querySelectorAll('#classes-day-tabs .day-tab-btn').forEach(btn => {
            const isSelected = !isAllWeek && (btn.dataset.day === this.selectedClassDay);
            if (isSelected) {
                btn.className = 'day-tab-btn flex-1 min-w-[68px] py-1.5 px-2.5 rounded-lg text-xs font-semibold bg-white/20 text-white shadow border border-white/20 transition text-center whitespace-nowrap';
            } else {
                btn.className = 'day-tab-btn flex-1 min-w-[68px] py-1.5 px-2.5 rounded-lg text-xs font-medium text-gray-400 hover:text-white transition text-center whitespace-nowrap';
            }
        });

        const toggleBtn = document.getElementById('btn-toggle-all-week');
        const toggleText = document.getElementById('all-week-btn-text');
        if (toggleBtn && toggleText) {
            if (isAllWeek) {
                toggleBtn.classList.add('bg-sky-500/20', 'text-sky-300', 'border-sky-500/30');
                toggleText.innerText = 'عرض باليوم';
            } else {
                toggleBtn.classList.remove('bg-sky-500/20', 'text-sky-300', 'border-sky-500/30');
                toggleText.innerText = 'عرض كامل الأسبوع';
            }
        }

        const groupFilter = document.getElementById('cls-group') ? document.getElementById('cls-group').value : 'all';
        const days = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس'];

        const renderClassCards = (classes) => {
            if (!classes || classes.length === 0) {
                return '<div class="p-8 text-center text-xs text-gray-500 glass rounded-xl border border-white/5">لا توجد محاضرات مسجلة لهذا اليوم</div>';
            }

            return classes.map(c => {
                const safeClassId = this.escapeHtml(c.id);
                const safeStartTime = this.escapeHtml(c.start_time);
                const safeEndTime = this.escapeHtml(c.end_time);
                const safeSubject = this.escapeHtml(c.subject);
                const safeType = this.escapeHtml(c.type || 'نظري');
                const safeGroupName = this.escapeHtml(c.group_name || 'كل المجموعات');

                const isPractical = (safeType.includes('عملي') || safeType.includes('إكلينيكي'));
                const typeBadgeClass = isPractical
                    ? 'bg-amber-500/15 text-amber-300 border border-amber-500/25'
                    : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25';

                return `
                    <div class="glass p-3.5 rounded-xl border border-white/10 hover:border-white/25 transition-all duration-200 flex flex-col justify-between gap-2.5 relative group shadow-sm min-w-0">
                        <div class="flex flex-wrap items-center justify-between gap-1.5 border-b border-white/5 pb-2">
                            <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-white/10 text-gray-200 font-mono text-xs font-semibold whitespace-nowrap shrink-0" dir="ltr">
                                <svg class="w-3 h-3 text-sky-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
                                <span>${safeStartTime} - ${safeEndTime}</span>
                            </span>
                            <button onclick="AdminApp.deleteClass('${safeClassId}')" class="text-rose-400 hover:text-rose-300 hover:bg-rose-500/15 border border-rose-500/20 px-2 py-0.5 rounded-md text-xs transition inline-flex items-center gap-1 font-medium whitespace-nowrap shrink-0" title="حذف الحصة">
                                <svg class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                                <span>حذف</span>
                            </button>
                        </div>
                        <div class="min-w-0">
                            <h5 class="font-bold text-white text-sm sm:text-base leading-snug break-words">${safeSubject}</h5>
                        </div>
                        <div class="flex flex-wrap items-center justify-between text-xs pt-1.5 border-t border-white/5 gap-1.5">
                            <span class="px-2 py-0.5 rounded-lg text-[11px] font-medium whitespace-nowrap ${typeBadgeClass}">
                                ${safeType}
                            </span>
                            <span class="text-gray-400 text-[11px] font-medium break-words leading-snug">${safeGroupName}</span>
                        </div>
                    </div>
                `;
            }).join('');
        };

        const matchesGroupFilter = (c) => {
            if (groupFilter === 'all') return true;
            return c.group_name === groupFilter || c.group_name === 'كل المجموعات' || c.group_name === 'الدفعة كاملة';
        };
        const sortByStart = (a, b) => String(a.start_time || '').localeCompare(String(b.start_time || ''));

        if (isAllWeek) {
            // Responsive Full Week Grid View: adapts columns cleanly without horizontal overflow
            let weekColsHtml = days.map(day => {
                const dayClasses = (this.classesData || []).filter(c => c.day === day && matchesGroupFilter(c)).sort(sortByStart);

                return `
                    <div class="bg-black/30 rounded-2xl p-3 border border-white/10 flex flex-col min-w-0">
                        <div class="text-sm font-bold text-center text-primary bg-primary/10 py-2 rounded-xl mb-3 border border-primary/20 flex items-center justify-center gap-1.5">
                            <span>${day}</span>
                            <span class="bg-black/40 text-xs px-1.5 py-0.5 rounded-lg font-mono text-gray-300">(${dayClasses.length})</span>
                        </div>
                        <div class="space-y-2.5 flex-1">${renderClassCards(dayClasses)}</div>
                    </div>
                `;
            }).join('');

            container.innerHTML = `
                <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5 gap-3.5 w-full">
                    ${weekColsHtml}
                </div>
            `;
        } else {
            // Day View: full spacious width, beautiful responsive grid of cards
            const targetDay = this.selectedClassDay;
            const dayClasses = (this.classesData || []).filter(c => c.day === targetDay && matchesGroupFilter(c)).sort(sortByStart);

            container.innerHTML = `
                <div class="space-y-3">
                    <div class="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
                        <h3 class="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                            <span>محاضرات يوم ${targetDay}</span>
                            <span class="bg-primary/20 text-accent text-xs px-2.5 py-0.5 rounded-lg font-mono font-bold">${dayClasses.length} حصص</span>
                        </h3>
                    </div>
                    <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                        ${renderClassCards(dayClasses)}
                    </div>
                </div>
            `;
        }
    },

    switchClassDay(day) {
        this.selectedClassDay = day;
        this.isAllWeekView = false;
        this.renderClasses();
    },

    toggleAllWeekView() {
        this.isAllWeekView = !this.isAllWeekView;
        this.renderClasses();
    },

    updateClassTargetBadge() {
        const badge = document.getElementById('class-modal-target-badge');
        if (!badge) return;
        const spec = document.getElementById('cls-entry-spec')?.value || 'dentistry';
        const year = document.getElementById('cls-entry-year')?.value || '3';
        const sem = document.getElementById('cls-entry-sem')?.value || '1';
        badge.innerText = `يضاف إلى: ${this.getTrackLabel(spec, year, sem)}`;
    },

    openClassModal() {
        this.updateYearOptions('cls-entry-spec', 'cls-entry-year');
        let spec = 'dentistry';
        let year = '3';
        let sem = '1';

        if (this.focusMode && this.focusMode.enabled) {
            spec = this.focusMode.specialty;
            year = this.focusMode.year;
            sem = this.focusMode.semester;
        } else {
            spec = document.getElementById('cls-spec') ? document.getElementById('cls-spec').value : 'dentistry';
            year = document.getElementById('cls-year') ? document.getElementById('cls-year').value : '2';
            sem = document.getElementById('cls-sem') ? document.getElementById('cls-sem').value : '1';
        }

        const entrySpec = document.getElementById('cls-entry-spec');
        if (entrySpec) {
            entrySpec.value = spec;
            this.updateYearOptions('cls-entry-spec', 'cls-entry-year');
        }
        if (document.getElementById('cls-entry-year')) document.getElementById('cls-entry-year').value = year;
        if (document.getElementById('cls-entry-sem')) document.getElementById('cls-entry-sem').value = sem;
        this.applyTabContextLocks('cls-entry-spec', 'cls-entry-year', 'cls-entry-sem');

        const dayEl = document.getElementById('cls-entry-day');
        if (dayEl && this.selectedClassDay) {
            dayEl.value = this.selectedClassDay;
        }
        this.updateClassTargetBadge();

        document.getElementById('cls-entry-subject').value = '';
        document.getElementById('cls-entry-start').value = '08:00';
        document.getElementById('cls-entry-end').value = '10:00';

        this.openModal('class-modal');
    },

    saveNewClass() {
        const spec = document.getElementById('cls-entry-spec').value;
        const year = parseInt(document.getElementById('cls-entry-year').value);
        const sem = parseInt(document.getElementById('cls-entry-sem').value);
        const day = document.getElementById('cls-entry-day').value;
        const group_name = document.getElementById('cls-entry-group').value;
        const subject = document.getElementById('cls-entry-subject').value.trim();
        const start_time = document.getElementById('cls-entry-start').value.trim();
        const end_time = document.getElementById('cls-entry-end').value.trim();
        const type = document.getElementById('cls-entry-type').value;

        if (!subject) {
            this.showToast('يرجى إدخال اسم المادة / المحاضرة', true);
            return;
        }

        this.showLoading(true);
        fetch(API_BASE + '/dent2025_api.php?action=save_classes', {
            method: 'POST',
            body: JSON.stringify({
                password: this.pass,
                sub_action: 'add',
                specialty: spec,
                year: year,
                semester: sem,
                day: day,
                group_name: group_name,
                subject: subject,
                start_time: start_time,
                end_time: end_time,
                type: type
            })
        })
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (res.success) {
                this.showToast('تمت إضافة المحاضرة إلى الجدول بنجاح');
                this.closeModal('class-modal');
                this.loadClasses();
            } else {
                this.showToast(res.message || 'فشل إضافة المحاضرة', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('saveNewClass error:', e);
            this.showToast('خطأ في الاتصال بالخادم', true);
        });
    },

    deleteClass(classId) {
        if (!confirm('هل أنت متأكد من حذف هذه المحاضرة من الجدول؟')) return;

        const spec = document.getElementById('cls-spec').value;
        const year = parseInt(document.getElementById('cls-year').value);
        const sem = parseInt(document.getElementById('cls-sem').value);

        this.showLoading(true);
        fetch(API_BASE + '/dent2025_api.php?action=save_classes', {
            method: 'POST',
            body: JSON.stringify({
                password: this.pass,
                sub_action: 'delete',
                class_id: classId,
                specialty: spec,
                year: year,
                semester: sem
            })
        })
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (res.success) {
                this.showToast('تم حذف المحاضرة من الجدول');
                this.loadClasses();
            } else {
                this.showToast(res.message || 'فشل حذف المحاضرة', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('deleteClass error:', e);
            this.showToast('خطأ في الاتصال بالخادم', true);
        });
    },

    // --- TAB 5: ANNOUNCEMENTS ---

    onAnnouncementFilterChange(isUserFilter = false) {
        if (isUserFilter && !this._isScopedLeader && this.focusMode && this.focusMode.enabled) {
            this._annFilterOverride = true;
        }
        this.renderAnnouncements();
    },

    clearStudentAnnouncementCache() {
        try {
            Object.keys(sessionStorage).forEach(k => {
                if (k.startsWith('dent_ann_cache_') || k.startsWith('dent2025_announcements_') || k.startsWith('dent2025_dashboard_data_')) {
                    sessionStorage.removeItem(k);
                }
            });
            Object.keys(localStorage).forEach(k => {
                if (k.startsWith('dent_ann_cache_') || k.startsWith('dent2025_announcements_')) {
                    localStorage.removeItem(k);
                }
            });
        } catch (e) {}
    },

    loadAnnouncements() {
        if (this.focusMode && this.focusMode.enabled) {
            const formSpec = document.getElementById('ann-spec');
            const formYear = document.getElementById('ann-year');
            const formSem = document.getElementById('ann-sem');
            if (formSpec) {
                formSpec.value = this.focusMode.specialty;
                this.updateYearOptions('ann-spec', 'ann-year');
            }
            if (formYear) formYear.value = this.focusMode.year;
            if (formSem) formSem.value = this.focusMode.semester;

            if (!this._annFilterOverride) {
                const filterSpec = document.getElementById('ann-filter-spec');
                const filterYear = document.getElementById('ann-filter-year');
                const filterSem = document.getElementById('ann-filter-sem');
                if (filterSpec) {
                    filterSpec.value = this.focusMode.specialty;
                    this.updateYearOptions('ann-filter-spec', 'ann-filter-year');
                }
                if (filterYear) filterYear.value = this.focusMode.year;
                if (filterSem) filterSem.value = this.focusMode.semester;
            }
        } else if (!this._annFilterOverride) {
            const filterSpec = document.getElementById('ann-filter-spec');
            const filterYear = document.getElementById('ann-filter-year');
            const filterSem = document.getElementById('ann-filter-sem');
            if (filterSpec) {
                filterSpec.value = 'all';
                this.updateYearOptions('ann-filter-spec', 'ann-filter-year');
            }
            if (filterYear) filterYear.value = 'all';
            if (filterSem) filterSem.value = 'all';
        }
        this.applyTabContextLocks('ann-spec', 'ann-year', 'ann-sem');
        if (this._isScopedLeader && this._leaderAllowedContexts && this._leaderAllowedContexts.length === 1) {
            this.applyTabContextLocks('ann-filter-spec', 'ann-filter-year', 'ann-filter-sem');
        }

        const hasCached = Array.isArray(this.announcementsData) && this.announcementsData.length > 0;
        if (hasCached) {
            this.renderAnnouncements();
        } else {
            this.showLoading(true);
        }

        fetch(API_BASE + '/announcements_api.php?action=get_all&_t=' + Date.now() + '&nocache=1')
        .then(r => r.json())
        .then(res => {
            if (!hasCached) this.showLoading(false);
            if (res.success && res.data) {
                this.announcementsData = res.data;
                this.renderAnnouncements();
            } else {
                this.showToast(res.message || 'فشل تحميل الإعلانات', true);
            }
        })
        .catch(e => {
            if (!hasCached) this.showLoading(false);
            console.error('Announcements load error:', e);
            this.showToast(hasCached ? 'تعذر تحديث الإعلانات، يتم عرض النسخة المؤقتة' : 'خطأ في تحميل الإعلانات', true);
        });
    },

    renderAnnouncements() {
        const list = document.getElementById('announcements-list');
        if (!list) return;

        const specFilter = document.getElementById('ann-filter-spec') ? document.getElementById('ann-filter-spec').value : 'all';
        const yearFilter = document.getElementById('ann-filter-year') ? document.getElementById('ann-filter-year').value : 'all';
        const semFilter = document.getElementById('ann-filter-sem') ? document.getElementById('ann-filter-sem').value : 'all';
        const searchFilter = document.getElementById('ann-filter-search') ? document.getElementById('ann-filter-search').value.toLowerCase().trim() : '';

        const specNames = { 'dentistry': 'طب الأسنان', 'medicine': 'الطب البشري', 'pre-med': 'تحضيري', 'global': 'إعلان عام لجميع المسارات' };
        const useFocusFilter = this.focusMode && this.focusMode.enabled && (this._isScopedLeader || !this._annFilterOverride);

        let hasActive = false;
        let html = '';

        (this.announcementsData || []).forEach((ann, index) => {
            if (!ann.content || ann.content.trim() === '') return;

            // Apply Filters
            if (useFocusFilter) {
                const isGeneral = !ann.specialty || ann.specialty === 'all' || ann.specialty === 'global';
                if (!isGeneral) {
                    if (ann.specialty !== this.focusMode.specialty) return;
                    if (ann.year && ann.year !== 'all' && String(ann.year) !== String(this.focusMode.year) && !(ann.specialty === 'pre-med' && (ann.year === 0 || ann.year === 1))) return;
                    if (ann.semester && ann.semester !== 'all' && String(ann.semester) !== String(this.focusMode.semester)) return;
                }
            } else {
                const isGlobalAnn = ann.specialty === 'global' || ann.specialty === 'all';
                if (specFilter !== 'all' && ann.specialty !== specFilter && !isGlobalAnn) return;
                if (yearFilter !== 'all' && !isGlobalAnn && String(ann.year) !== String(yearFilter) && ann.year !== 'all' && !((yearFilter === '1' || yearFilter === '0') && ann.specialty === 'pre-med' && (ann.year === 0 || ann.year === 1))) return;
                if (semFilter !== 'all' && !isGlobalAnn && String(ann.semester) !== String(semFilter) && ann.semester !== 'all') return;
            }

            if (searchFilter) {
                const plainContent = String(ann.content).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
                if (!this.normalizeArabic(plainContent).includes(this.normalizeArabic(searchFilter))) return;
            }

            hasActive = true;
            const d = new Date(ann.last_updated * 1000);
            const dateStr = d.toLocaleString('ar-SA');
            const safeSpecLabel = this.escapeHtml(specNames[ann.specialty] || ann.specialty);
            const safeSpec = this.escapeHtml(ann.specialty);
            const safeYear = parseInt(ann.year, 10) || 0;
            const safeSem = parseInt(ann.semester, 10) || 0;
            const safeDateStr = this.escapeHtml(dateStr);
            const safeIndex = parseInt(index, 10) || 0;
            const cohortHeader = (ann.specialty === 'global')
                ? safeSpecLabel
                : `${safeSpecLabel} | سنة ${ann.specialty === 'pre-med' ? 1 : safeYear} | ترم ${safeSem}`;
            
            html += `
                <div class="glass p-5 rounded-xl border border-white/10 hover:border-white/20 transition relative group">
                    <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 mb-3 border-b border-white/5 pb-3">
                        <span class="bg-primary/20 text-accent px-3 py-1 rounded text-xs sm:text-sm font-semibold flex items-center gap-2 border border-primary/30 break-words">
                            ${cohortHeader}
                        </span>
                        <div class="flex items-center gap-2.5 flex-wrap">
                            <span class="text-xs text-gray-500 font-mono">${safeDateStr}</span>
                            <div class="flex items-center gap-1.5 shrink-0">
                                <button onclick="AdminApp.editAnnouncement(${safeIndex})" class="btn btn-secondary !min-h-0 !h-8 !py-0 !px-2.5 text-xs flex items-center gap-1 font-medium">
                                    <svg class="w-3.5 h-3.5 opacity-80" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
                                    <span>تعديل</span>
                                </button>
                                <button onclick="AdminApp.deleteAnnouncement('${safeSpec}', ${safeYear}, ${safeSem})" class="btn btn-danger !min-h-0 !h-8 !py-0 !px-2.5 text-xs flex items-center gap-1 font-medium">
                                    <svg class="w-3.5 h-3.5 opacity-80" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                                    <span>حذف</span>
                                </button>
                            </div>
                        </div>
                    </div>
                    <div class="text-gray-300 text-sm list-disc list-inside quill-render prose prose-invert max-w-none">
                        ${ann.content}
                    </div>
                </div>
            `;
        });
        
        if (!hasActive) {
            list.innerHTML = `
                <div class="p-12 text-center text-gray-400 glass rounded-2xl">
                    <span class="text-4xl block mb-3"></span>
                    <h3 class="text-xl font-bold mb-1 text-white">لا توجد إعلانات</h3>
                    <p class="text-xs">جرب تغيير خيارات التصفية أو أضف إعلاناً جديداً.</p>
                </div>
            `;
        } else {
            list.innerHTML = html;
        }
    },

    editAnnouncement(index) {
        if (!this.announcementsData || !this.announcementsData[index]) return;
        const ann = this.announcementsData[index];

        const specEl = document.getElementById('ann-spec');
        const yearEl = document.getElementById('ann-year');
        const semEl = document.getElementById('ann-sem');
        if (specEl && ann.specialty !== 'global') {
            specEl.value = ann.specialty;
            this.updateYearOptions('ann-spec', 'ann-year');
        }
        if (yearEl && ann.specialty !== 'global') {
            yearEl.value = (ann.specialty === 'pre-med' && (ann.year === 0 || ann.year === '0')) ? 1 : ann.year;
        }
        if (semEl && ann.specialty !== 'global') semEl.value = ann.semester;
        
        if (this.quill) {
            this.quill.clipboard.dangerouslyPasteHTML(ann.content || '');
        }
        
        const editorCard = document.querySelector('#ann-editor-container');
        if (editorCard) editorCard.scrollIntoView({ behavior: 'smooth' });
    },

    deleteAnnouncement(spec, year, sem) {
        if (!confirm('هل أنت متأكد من حذف هذا الإعلان؟ يمكنك التراجع لاحقاً.')) return;
        this.showLoading(true);
        fetch(API_BASE + '/announcements_api.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                password: this.pass,
                action: 'update',
                specialty: spec,
                year: year,
                semester: sem,
                content: ''
            })
        })
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (res.success) {
                this.clearStudentAnnouncementCache();
                this.showToast('تم حذف الإعلان');
                this.loadAnnouncements();
            } else {
                this.showToast(res.message || 'فشل حذف الإعلان', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('deleteAnnouncement error:', e);
            this.showToast('خطأ في الاتصال بالخادم', true);
        });
    },

    saveAnnouncements() {
        const spec = document.getElementById('ann-spec').value;
        const year = document.getElementById('ann-year').value;
        const sem = document.getElementById('ann-sem').value;
        
        let content = '';
        if (this.quill) {
            content = this.quill.root.innerHTML;
            if (content === '<p><br></p>') content = '';
        }

        if (!content.trim() && (spec === 'all' || year === 'all' || sem === 'all')) {
            if (!confirm('المحتوى فارغ وسيتم مسح إعلانات جميع الدفعات المحددة! هل أنت متأكد من المتابعة؟')) {
                return;
            }
        }

        this.showLoading(true);

        let action = 'update';
        let payload = { password: this.pass, content: content };

        if (spec === 'all' || year === 'all' || sem === 'all') {
            action = 'bulk_update';
            let contexts = [];
            let specs = spec === 'all' ? ['dentistry', 'medicine', 'pre-med'] : [spec];
            
            for (let s of specs) {
                let years = [];
                if (year === 'all') {
                    if (s === 'pre-med') {
                        years = [1];
                    } else {
                        years = [2, 3, 4, 5, 6];
                    }
                } else {
                    years = [parseInt(year)];
                }
                let sems = sem === 'all' ? [1, 2] : [parseInt(sem)];
                
                for (let y of years) {
                    if (s === 'pre-med' && y !== 1 && y !== 0) continue;
                    if (s !== 'pre-med' && (y === 0 || y === 1)) continue;

                    for (let sm of sems) {
                        contexts.push({ specialty: s, year: (s === 'pre-med' ? 1 : y), semester: sm });
                    }
                }
            }
            payload.contexts = contexts;
            payload.action = action;
        } else {
            payload.action = 'update';
            payload.specialty = spec;
            payload.year = (spec === 'pre-med' && (parseInt(year) === 0 || parseInt(year) === 1)) ? 1 : parseInt(year);
            payload.semester = parseInt(sem);
        }

        fetch(API_BASE + '/announcements_api.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        })
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (res.success) {
                this.clearStudentAnnouncementCache();
                this.showToast(res.message);
                if (this.quill) this.quill.root.innerHTML = '';
                this.loadAnnouncements();
            } else {
                this.showToast(res.message || 'فشل حفظ الإعلان', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('saveAnnouncements error:', e);
            this.showToast('خطأ في الاتصال بالخادم', true);
        });
    },

    clearAllAnnouncements() {
        if (!confirm('هل أنت متأكد من مسح جميع الإعلانات؟ يمكنك التراجع لاحقاً.')) return;
        
        this.showLoading(true);
        fetch(API_BASE + '/announcements_api.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password: this.pass, action: 'bulk_clear' })
        })
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (res.success) {
                this.clearStudentAnnouncementCache();
                this.showToast(res.message);
                this.loadAnnouncements();
            } else {
                this.showToast(res.message || 'فشل مسح الإعلانات', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('clearAllAnnouncements error:', e);
            this.showToast('خطأ في الاتصال بالخادم', true);
        });
    },

    undoAnnouncements() {
        if (!confirm('هل ترغب بالتراجع عن آخر تعديل للإعلانات واستعادة الحالة السابقة؟')) return;
        this.showLoading(true);
        fetch(API_BASE + '/announcements_api.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password: this.pass, action: 'undo' })
        })
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (res.success) {
                this.clearStudentAnnouncementCache();
                this.showToast(res.message || 'تم التراجع بنجاح');
                this.loadAnnouncements();
            } else {
                this.showToast(res.message || 'فشل التراجع', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            this.showToast('خطأ في الاتصال بالخادم', true);
        });
    },

    // --- HISTORY & ROLLBACK ENGINE METHODS ---

    saveManualSnapshot() {
        const noteEl = document.getElementById('manual-snapshot-note');
        const note = noteEl ? noteEl.value.trim() : '';
        if (!note) {
            this.showToast('اكتب ملاحظة أولاً', true);
            return;
        }

        const btn = document.querySelector('[onclick="AdminApp.saveManualSnapshot()"]');
        if (btn) btn.disabled = true;

        fetch(API_BASE + '/history_api.php', {
            method: 'POST',
            body: JSON.stringify({
                password: this.pass,
                action: 'save_manual_snapshot',
                note: note,
                passkey_label: this.passkeyInfo?.label || 'الأدمن'
            })
        })
        .then(r => r.json())
        .then(res => {
            if (btn) btn.disabled = false;
            if (res.success) {
                this.showToast('تم حفظ النقطة المرجعية');
                if (noteEl) noteEl.value = '';
                this.loadManualSnapshots();
                this.loadHistory();
            } else {
                this.showToast(res.message || 'فشل الحفظ', true);
            }
        })
        .catch(() => {
            if (btn) btn.disabled = false;
            this.showToast('خطأ في الاتصال', true);
        });
    },

    loadManualSnapshots() {
        fetch(API_BASE + '/history_api.php?action=get_manual_snapshots', { headers: { 'X-Admin-Pass': this.pass || '' } })
            .then(r => r.json())
            .then(res => {
                const list = document.getElementById('manual-snapshots-list');
                if (!list) return;
                const items = res.data || [];
                if (items.length === 0) {
                    list.innerHTML = '<p class="text-xs text-zinc-500">لا توجد نقاط مرجعية محفوظة حتى الآن.</p>';
                    return;
                }
                list.innerHTML = `<div class="grid grid-cols-1 md:grid-cols-2 gap-2">` + items.map(item => `
                    <div class="bg-black/30 border border-white/8 rounded-lg px-3 py-2 flex justify-between items-center gap-2.5">
                        <div class="min-w-0">
                            <p class="text-xs text-white font-medium truncate">${this.escapeHtml(item.description)}</p>
                            <p class="text-[11px] text-zinc-500 font-mono mt-0.5">${this.escapeHtml(item.date_formatted)}</p>
                        </div>
                        <button onclick="AdminApp.previewSnapshot('${this.escapeHtml(item.snapshot_id)}')" class="text-xs text-zinc-300 hover:text-white border border-white/10 hover:bg-white/5 px-2.5 py-1 rounded-lg shrink-0 transition">عرض</button>
                    </div>
                `).join('') + `</div>`;
            })
            .catch(() => {});
    },

    formatArabicRelativeTime(dateStrOrTs) {
        if (!dateStrOrTs) return '';
        let timeMs = 0;
        if (typeof dateStrOrTs === 'number') {
            timeMs = dateStrOrTs > 10000000000 ? dateStrOrTs : dateStrOrTs * 1000;
        } else {
            // Replace space with T for valid ISO parsing
            const clean = String(dateStrOrTs).replace(' ', 'T');
            const d = new Date(clean);
            timeMs = isNaN(d.getTime()) ? 0 : d.getTime();
        }
        if (!timeMs) return dateStrOrTs;

        const diffSec = Math.floor((Date.now() - timeMs) / 1000);
        if (diffSec < 45) return 'الآن';
        if (diffSec < 90) return 'منذ دقيقة';
        if (diffSec < 3600) {
            const min = Math.floor(diffSec / 60);
            if (min === 2) return 'منذ دقيقتين';
            if (min >= 3 && min <= 10) return `منذ ${min} دقائق`;
            return `منذ ${min} دقيقة`;
        }
        if (diffSec < 7200) return 'منذ ساعة';
        if (diffSec < 86400) {
            const hours = Math.floor(diffSec / 3600);
            if (hours === 2) return 'منذ ساعتين';
            if (hours >= 3 && hours <= 10) return `منذ ${hours} ساعات`;
            return `منذ ${hours} ساعة`;
        }
        if (diffSec < 172800) return 'أمس';
        if (diffSec < 604800) {
            const days = Math.floor(diffSec / 86400);
            if (days === 2) return 'منذ يومين';
            if (days >= 3 && days <= 10) return `منذ ${days} أيام`;
            return `منذ ${days} يوم`;
        }
        if (diffSec < 2592000) {
            const weeks = Math.floor(diffSec / 604800);
            if (weeks === 1) return 'منذ أسبوع';
            if (weeks === 2) return 'منذ أسبوعين';
            return `منذ ${weeks} أسابيع`;
        }
        const months = Math.floor(diffSec / 2592000);
        if (months === 1) return 'منذ شهر';
        if (months === 2) return 'منذ شهرين';
        return `منذ ${months} أشهر`;
    },

    copyToClipboard(text, successMsg = 'تم النسخ إلى الحافظة بنجاح') {
        if (!text) return;
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text)
                .then(() => this.showToast(successMsg))
                .catch(() => this.fallbackCopyText(text, successMsg));
        } else {
            this.fallbackCopyText(text, successMsg);
        }
    },

    fallbackCopyText(text, successMsg) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
            document.execCommand('copy');
            this.showToast(successMsg || 'تم النسخ بنجاح');
        } catch (e) {
            this.showToast('تعذر النسخ التلقائي', true);
        }
        document.body.removeChild(ta);
    },

    loadBackupStatus() {
        const badge = document.getElementById('backup-health-badge');
        const timeEl = document.getElementById('backup-last-time');
        const sizeEl = document.getElementById('backup-total-size');
        const countEl = document.getElementById('backup-archive-count');
        const gdriveEl = document.getElementById('backup-gdrive-status');
        if (!badge || !timeEl) return;

        fetch(API_BASE + '/history_api.php?action=backup_status', { headers: { 'X-Admin-Pass': this.pass || '' } })
            .then(r => r.json())
            .then(res => {
                if (res && res.success) {
                    this.backupsOverviewData = res;
                    this.updateSidebarBackupDot(res);
                }
                const d = res && res.success ? res.data : null;
                if (!d || !d.last_backup_unix) {
                    badge.textContent = 'لا توجد بيانات بعد';
                    badge.className = 'inline-flex items-center px-2 py-0.5 rounded-lg text-[11px] font-medium bg-white/5 text-zinc-400 border border-white/10';
                    return;
                }

                const ageHours = Math.max(0, (Date.now() / 1000 - d.last_backup_unix) / 3600);
                if (ageHours <= 26) {
                    badge.textContent = 'محدّث وسليم';
                    badge.className = 'inline-flex items-center px-2 py-0.5 rounded-lg text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30';
                } else {
                    badge.textContent = `متأخر (${Math.round(ageHours)} ساعة)`;
                    badge.className = 'inline-flex items-center px-2 py-0.5 rounded-lg text-[11px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30';
                }

                const dt = new Date(d.last_backup_unix * 1000);
                timeEl.textContent = dt.toLocaleString('ar-SA', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

                if (sizeEl) {
                    const totalMB = (((d.db_size_bytes || 0) + (d.data_size_bytes || 0)) / (1024 * 1024)).toFixed(2);
                    const dbKB = Math.round((d.db_size_bytes || 0) / 1024);
                    sizeEl.textContent = `${totalMB} MB (DB ${dbKB} KB)`;
                }

                if (countEl) {
                    countEl.textContent = `${d.total_archives || 0} ملف (${d.retention_days || 14} يوم)`;
                }

                if (gdriveEl) {
                    if (d.gdrive_status === 'synced') {
                        gdriveEl.innerHTML = '<span class="text-emerald-300 font-medium">متصل ومزامن</span>';
                    } else if (d.gdrive_status === 'failed') {
                        gdriveEl.innerHTML = '<span class="text-red-400 font-medium">فشل آخر رفع</span>';
                    } else {
                        gdriveEl.innerHTML = '<span class="text-amber-300 font-medium">بانتظار الربط</span>';
                    }
                }
            })
            .catch(() => {
                badge.textContent = 'تعذر الفحص';
            });
    },

    prefetchBackupsOverview() {
        if (this.backupsOverviewData) {
            this.updateSidebarBackupDot(this.backupsOverviewData);
            return;
        }
        fetch(`${API_BASE}/history_api.php?action=backup_status&_t=${Date.now()}`, {
            headers: { 'X-Admin-Pass': this.pass || '' }
        })
            .then(r => r.json())
            .then(res => {
                if (res && res.success) {
                    this.backupsOverviewData = res;
                    this.updateSidebarBackupDot(res);
                }
            })
            .catch(() => {});
    },

    _evaluateBackupsHealth(res) {
        const d = (res && res.data) || {};
        const ov = (res && res.overview) || {};
        const vps = ov.vps_archives || {};
        const infra = ov.infra || {};
        const tel = ov.telemetry || {};
        const pcSync = tel.local_pc_sync || null;
        const pdfsBak = tel.pdfs_backup || null;

        const nowSec = Date.now() / 1000;
        const issues = [];

        // 1. PDFs / Chapters (Drive)
        const pdfUnix = pdfsBak && pdfsBak.reported_unix ? Number(pdfsBak.reported_unix) : null;
        const pdfAgeH = pdfUnix ? Math.max(0, (nowSec - pdfUnix) / 3600) : null;
        const pdfHasItems = !!(pdfsBak && ((pdfsBak.files_count || 0) > 0 || (pdfsBak.folders_count || 0) > 0));
        let pdfTone = 'info', pdfStatus = 'بانتظار التقرير';
        if (pdfsBak && pdfsBak.status && pdfsBak.status !== 'ok') {
            pdfTone = 'err';
            pdfStatus = 'فشل آخر تشغيل';
            issues.push({ label: 'ملفات المواد (PDFs)', tone: 'err', detail: 'فشل آخر نسخ' });
        } else if (pdfAgeH !== null) {
            if (pdfAgeH <= 26 && pdfHasItems) {
                pdfTone = 'ok';
                pdfStatus = 'محدّث وسليم';
            } else if (!pdfHasItems) {
                pdfTone = 'warn';
                pdfStatus = 'لا توجد ملفات';
                issues.push({ label: 'ملفات المواد (PDFs)', tone: 'warn', detail: '0 ملف في آخر نسخة' });
            } else {
                pdfTone = 'warn';
                pdfStatus = `متأخر (${Math.round(pdfAgeH)} س)`;
                issues.push({ label: 'ملفات المواد (PDFs)', tone: 'warn', detail: `متأخر منذ ${Math.round(pdfAgeH)} س` });
            }
        } else {
            issues.push({ label: 'ملفات المواد (PDFs)', tone: 'warn', detail: 'لم يصل تقرير بعد' });
        }

        // 2. Database (SQL archive)
        const latestDb = vps.latest_db || (d.db_file ? { file: d.db_file, size_bytes: d.db_size_bytes || 0, mtime_unix: d.last_backup_unix || null } : null);
        const dbUnix = (latestDb && latestDb.mtime_unix) || d.last_backup_unix || null;
        const dbSize = latestDb ? (Number(latestDb.size_bytes) || 0) : (Number(d.db_size_bytes) || 0);
        const dbAgeH = dbUnix ? Math.max(0, (nowSec - dbUnix) / 3600) : null;
        let dbTone = 'neutral', dbStatus = 'لا توجد بيانات';
        if (dbUnix) {
            if (dbSize <= 0) {
                dbTone = 'err';
                dbStatus = 'ملف فارغ';
                issues.push({ label: 'قاعدة البيانات', tone: 'err', detail: 'حجم الملف 0' });
            } else if (dbAgeH <= 26) {
                dbTone = 'ok';
                dbStatus = 'محدّث وسليم';
            } else {
                dbTone = 'warn';
                dbStatus = `متأخر (${Math.round(dbAgeH)} س)`;
                issues.push({ label: 'قاعدة البيانات', tone: 'warn', detail: `متأخر منذ ${Math.round(dbAgeH)} س` });
            }
        } else {
            issues.push({ label: 'قاعدة البيانات', tone: 'err', detail: 'لا توجد نسخة' });
        }

        // 3. Server Files & Runtime Data (TAR archive)
        const latestData = vps.latest_data || (d.data_file ? { file: d.data_file, size_bytes: d.data_size_bytes || 0, mtime_unix: d.last_backup_unix || null } : null);
        const dataUnix = (latestData && latestData.mtime_unix) || d.last_backup_unix || null;
        const dataSize = latestData ? (Number(latestData.size_bytes) || 0) : (Number(d.data_size_bytes) || 0);
        const dataAgeH = dataUnix ? Math.max(0, (nowSec - dataUnix) / 3600) : null;
        let dataTone = 'neutral', dataStatus = 'لا توجد بيانات';
        if (dataUnix) {
            if (dataSize <= 0) {
                dataTone = 'err';
                dataStatus = 'ملف فارغ';
                issues.push({ label: 'ملفات السيرفر', tone: 'err', detail: 'حجم الملف 0' });
            } else if (dataAgeH <= 26) {
                dataTone = 'ok';
                dataStatus = 'محدّث وسليم';
            } else {
                dataTone = 'warn';
                dataStatus = `متأخر (${Math.round(dataAgeH)} س)`;
                issues.push({ label: 'ملفات السيرفر', tone: 'warn', detail: `متأخر منذ ${Math.round(dataAgeH)} س` });
            }
        } else {
            issues.push({ label: 'ملفات السيرفر', tone: 'err', detail: 'لا توجد نسخة' });
        }

        // 4. Mirrors for DB + Server Data (VPS, Google Drive, Local PC)
        const vpsUnix = d.last_backup_unix || vps.newest_unix || null;
        const vpsAgeH = vpsUnix ? Math.max(0, (nowSec - vpsUnix) / 3600) : null;
        const vpsTone = vpsUnix ? (vpsAgeH <= 26 ? 'ok' : 'warn') : 'err';
        const vpsStatus = vpsUnix ? (vpsAgeH <= 26 ? 'محدّث' : `متأخر (${Math.round(vpsAgeH)} س)`) : 'غير متوفر';

        const gdStatusRaw = d.gdrive_status || 'not_configured';
        const gdUnix = d.gdrive_last_sync_iso ? Math.floor(Date.parse(d.gdrive_last_sync_iso) / 1000) : null;
        const gdAgeH = gdUnix ? Math.max(0, (nowSec - gdUnix) / 3600) : null;
        let gdTone = 'warn', gdStatus = 'غير مربوط';
        if (gdStatusRaw === 'synced') {
            if (gdAgeH !== null && gdAgeH > 26) {
                gdTone = 'warn';
                gdStatus = `متأخر (${Math.round(gdAgeH)} س)`;
                issues.push({ label: 'نسخة Drive للسيرفر', tone: 'warn', detail: `متأخرة منذ ${Math.round(gdAgeH)} س` });
            } else {
                gdTone = 'ok';
                gdStatus = 'مرفوع ومزامن';
            }
        } else if (gdStatusRaw === 'failed') {
            gdTone = 'err';
            gdStatus = 'فشل آخر رفع';
            issues.push({ label: 'نسخة Drive للسيرفر', tone: 'err', detail: 'فشل آخر رفع' });
        } else {
            issues.push({ label: 'نسخة Drive للسيرفر', tone: 'warn', detail: 'غير مربوط' });
        }

        const pcUnix = pcSync && pcSync.reported_unix ? Number(pcSync.reported_unix) : null;
        const pcAgeH = pcUnix ? Math.max(0, (nowSec - pcUnix) / 3600) : null;
        let pcTone = 'neutral', pcStatus = 'بانتظار المزامنة';
        if (pcSync) {
            if (pcSync.status !== 'ok') {
                pcTone = 'warn';
                pcStatus = 'تعذر الاتصال';
                issues.push({ label: 'نسخة الجهاز الشخصي', tone: 'warn', detail: 'تعذر آخر مزامنة' });
            } else if (pcAgeH !== null && pcAgeH <= 48) {
                pcTone = 'ok';
                pcStatus = 'محدّث';
            } else {
                pcTone = 'warn';
                pcStatus = pcAgeH !== null ? `منذ ${Math.round(pcAgeH)} س` : 'غير معروف';
                issues.push({ label: 'نسخة الجهاز الشخصي', tone: 'warn', detail: pcAgeH !== null ? `متأخرة (${Math.round(pcAgeH)} س)` : 'توقيت غير معروف' });
            }
        }

        const safeRmOk = !!infra.safe_rm_active;
        if (!safeRmOk) {
            issues.push({ label: 'حماية الحذف safe-rm', tone: 'warn', detail: 'غير مفعّلة' });
        }

        const hasErr = issues.some(i => i.tone === 'err');
        const overallTone = hasErr ? 'err' : (issues.length > 0 ? 'warn' : 'ok');

        return {
            overallTone, issues,
            pdf: { unix: pdfUnix, ageH: pdfAgeH, tone: pdfTone, status: pdfStatus, raw: pdfsBak },
            db: { unix: dbUnix, ageH: dbAgeH, size: dbSize, file: latestDb && latestDb.file, tone: dbTone, status: dbStatus },
            data: { unix: dataUnix, ageH: dataAgeH, size: dataSize, file: latestData && latestData.file, tone: dataTone, status: dataStatus },
            vps: { unix: vpsUnix, ageH: vpsAgeH, tone: vpsTone, status: vpsStatus },
            gdrive: { unix: gdUnix, ageH: gdAgeH, tone: gdTone, status: gdStatus },
            pc: { unix: pcUnix, ageH: pcAgeH, tone: pcTone, status: pcStatus, raw: pcSync },
            safeRmOk
        };
    },

    updateSidebarBackupDot(res) {
        if (!res || !res.success) return;
        const h = this._evaluateBackupsHealth(res);
        const dotColor = h.overallTone === 'ok'
            ? 'bg-emerald-400'
            : (h.overallTone === 'err' ? 'bg-rose-400' : 'bg-amber-400');
        const tip = h.overallTone === 'ok'
            ? 'جميع النسخ الاحتياطية سليمة'
            : `يحتاج متابعة: ${h.issues.map(i => i.label).join('، ')}`;
        document.querySelectorAll('.sidebar-backup-dot').forEach(dot => {
            dot.className = `sidebar-backup-dot w-2 h-2 rounded-full ${dotColor} shrink-0`;
            dot.title = tip;
        });
    },

    loadBackupsDashboard(force = false) {
        const root = document.getElementById('bk-categories-root');
        if (!root) return;

        if (!force && this.backupsOverviewData) {
            this.renderBackupsDashboard(this.backupsOverviewData);
        }

        fetch(`${API_BASE}/history_api.php?action=backup_status&_t=${Date.now()}`, {
            headers: { 'X-Admin-Pass': this.pass || '' }
        })
            .then(r => r.json())
            .then(res => {
                if (res && res.success) {
                    this.backupsOverviewData = res;
                    this.updateSidebarBackupDot(res);
                    this.renderBackupsDashboard(res);
                } else if (!this.backupsOverviewData) {
                    root.innerHTML = '<div class="glass p-6 rounded-xl border border-white/10 text-center text-rose-400 text-xs">تعذر تحميل بيانات النسخ الاحتياطي</div>';
                }
            })
            .catch(() => {
                if (!this.backupsOverviewData) {
                    root.innerHTML = '<div class="glass p-6 rounded-xl border border-white/10 text-center text-rose-400 text-xs">خطأ في الاتصال بالخادم</div>';
                }
            });
    },

    toggleBackupsArchivesList() {
        this._backupsShowAllRuns = !this._backupsShowAllRuns;
        if (this.backupsOverviewData) {
            this._renderBackupsArchivesTable(this.backupsOverviewData);
        }
    },

    _renderBackupsArchivesTable(res) {
        const tbody = document.getElementById('bk-archives-tbody');
        if (!tbody) return;

        const ov = (res && res.overview) || {};
        const vps = ov.vps_archives || {};
        const runs = Array.isArray(vps.runs) ? vps.runs : [];

        const fmtBytes = (bytes) => {
            const b = Number(bytes) || 0;
            if (b <= 0) return '0 B';
            if (b >= 1024 * 1024 * 1024) return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
            if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
            return `${Math.round(b / 1024)} KB`;
        };
        const fmtDate = (unixSec) => {
            if (!unixSec) return '--';
            return new Date(unixSec * 1000).toLocaleString('ar-SA', {
                month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
            });
        };

        const summaryEl = document.getElementById('bk-archives-summary');
        const toggleBtn = document.getElementById('bk-archives-toggle-btn');
        const totalRuns = vps.runs_count || runs.length;
        if (summaryEl) {
            summaryEl.textContent = vps.readable
                ? `${totalRuns} نسخة يومية (${fmtBytes(vps.total_bytes)})`
                : 'تعذر قراءة مجلد النسخ';
        }

        if (runs.length === 0) {
            if (toggleBtn) toggleBtn.classList.add('hidden');
            tbody.innerHTML = '<tr><td colspan="5" class="p-6 text-center text-zinc-500 font-sans">لا توجد أرشيفات متاحة للعرض حالياً</td></tr>';
            return;
        }

        const visibleRuns = this._backupsShowAllRuns ? runs : runs.slice(0, 5);
        if (toggleBtn) {
            if (runs.length > 5) {
                toggleBtn.classList.remove('hidden');
                toggleBtn.textContent = this._backupsShowAllRuns ? 'عرض أقل' : `عرض الكل (${runs.length})`;
            } else {
                toggleBtn.classList.add('hidden');
            }
        }

        tbody.innerHTML = visibleRuns.map(r => {
            const complete = !!(r.db_file && (r.db_size_bytes || 0) > 0 && r.data_file && (r.data_size_bytes || 0) > 0);
            const statusPill = complete
                ? '<span class="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-sans font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">مكتمل</span>'
                : '<span class="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-sans font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">ناقص</span>';
            return `
                <tr class="hover:bg-white/[0.02] transition">
                    <td class="p-2.5 sm:px-4 text-zinc-200">
                        <div class="font-sans text-xs">${this.escapeHtml(fmtDate(r.mtime_unix))}</div>
                        <div class="text-[10px] text-zinc-500">${this.escapeHtml(r.timestamp_key || '')}</div>
                    </td>
                    <td class="p-2.5 text-center text-zinc-300">${r.db_file ? fmtBytes(r.db_size_bytes) : '--'}</td>
                    <td class="p-2.5 text-center text-zinc-300">${r.data_file ? fmtBytes(r.data_size_bytes) : '--'}</td>
                    <td class="p-2.5 text-center text-white font-semibold">${fmtBytes(r.total_bytes)}</td>
                    <td class="p-2.5 sm:px-4 text-center">${statusPill}</td>
                </tr>
            `;
        }).join('');
    },

    renderBackupsDashboard(res) {
        const root = document.getElementById('bk-categories-root');
        if (!root) return;

        const d = (res && res.data) || {};
        const ov = (res && res.overview) || {};
        const vps = ov.vps_archives || {};
        const snaps = ov.in_app_snapshots || {};
        const infra = ov.infra || {};
        const tel = ov.telemetry || {};
        const codeDep = tel.code_deploy || null;
        const h = this._evaluateBackupsHealth(res);

        const fmtBytes = (bytes) => {
            const b = Number(bytes) || 0;
            if (b <= 0) return '0 B';
            if (b >= 1024 * 1024 * 1024) return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
            if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
            return `${Math.round(b / 1024)} KB`;
        };

        const fmtDate = (unixSec) => {
            if (!unixSec) return '--';
            return new Date(unixSec * 1000).toLocaleString('ar-SA', {
                month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
            });
        };

        const fmtAge = (unixSec) => {
            if (!unixSec) return '';
            const mins = Math.max(1, Math.round((Date.now() / 1000 - unixSec) / 60));
            if (mins < 60) return `منذ ${mins} د`;
            const hrs = Math.round(mins / 60);
            if (hrs < 48) return `منذ ${hrs} س`;
            return `منذ ${Math.round(hrs / 24)} يوم`;
        };

        const fmtDuration = (sec) => {
            const s = Number(sec) || 0;
            if (s <= 0) return '';
            if (s < 60) return `${Math.round(s)} ث`;
            return `${(s / 60).toFixed(1)} دقيقة`;
        };

        const statusBadge = (text, tone) => {
            const map = {
                ok: { pill: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30', dot: 'bg-emerald-400' },
                warn: { pill: 'bg-amber-500/15 text-amber-300 border-amber-500/30', dot: 'bg-amber-400' },
                err: { pill: 'bg-rose-500/15 text-rose-400 border-rose-500/30', dot: 'bg-rose-400' },
                info: { pill: 'bg-sky-500/15 text-sky-300 border-sky-500/30', dot: 'bg-sky-400' },
                neutral: { pill: 'bg-white/5 text-zinc-300 border-white/10', dot: 'bg-zinc-400' }
            };
            const st = map[tone] || map.neutral;
            return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium border whitespace-nowrap ${st.pill}"><span class="w-1.5 h-1.5 rounded-full ${st.dot}"></span>${this.escapeHtml(text)}</span>`;
        };

        const chipList = (items) => items.map(label =>
            `<span class="inline-flex items-center px-2 py-0.5 rounded-lg text-[11px] bg-white/[0.04] text-zinc-300 border border-white/[0.07]">${this.escapeHtml(label)}</span>`
        ).join('');

        // Update Overall Health Banner
        const bannerDot = document.getElementById('bk-overall-dot');
        const bannerTitle = document.getElementById('bk-overall-title');
        const bannerSub = document.getElementById('bk-overall-sub');
        const bannerMeta = document.getElementById('bk-overall-meta');

        if (bannerDot) {
            const dotCls = h.overallTone === 'ok' ? 'bg-emerald-400' : (h.overallTone === 'err' ? 'bg-rose-400' : 'bg-amber-400');
            bannerDot.className = `w-2.5 h-2.5 rounded-full ${dotCls} shrink-0`;
        }
        if (bannerTitle) {
            if (h.overallTone === 'ok') {
                bannerTitle.textContent = 'جميع النسخ الاحتياطية تعمل بشكل سليم';
                bannerTitle.className = 'text-sm font-semibold text-emerald-300';
            } else if (h.overallTone === 'err') {
                bannerTitle.textContent = `تنبيه: ${h.issues.map(i => i.label).join(' · ')}`;
                bannerTitle.className = 'text-sm font-semibold text-rose-400';
            } else {
                bannerTitle.textContent = `يحتاج متابعة: ${h.issues.map(i => i.label).join(' · ')}`;
                bannerTitle.className = 'text-sm font-semibold text-amber-300';
            }
        }
        if (bannerSub) {
            bannerSub.textContent = h.overallTone === 'ok'
                ? 'ملفات المواد (PDFs)، قاعدة البيانات، السيرفر، وجميع النسخ الخارجية محدّثة وسليمة'
                : h.issues.map(i => `${i.label}: ${i.detail}`).join(' · ');
        }
        if (bannerMeta) {
            const totalRuns = vps.runs_count || (Array.isArray(vps.runs) ? vps.runs.length : 0);
            const totalStorage = (vps.total_bytes || 0) + (snaps.total_bytes || 0);
            bannerMeta.innerHTML = `
                <span class="px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/10">${totalRuns} نسخة يومية</span>
                <span class="px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/10">${fmtBytes(totalStorage)} بالسيرفر</span>
            `;
        }

        // Category 1: PDFs & Chapters (Google Drive)
        const pdfRaw = h.pdf.raw || null;
        const pdfDuration = pdfRaw && pdfRaw.elapsed_sec ? fmtDuration(pdfRaw.elapsed_sec) : '';
        const pdfActionHtml = pdfRaw && pdfRaw.snapshot_url
            ? `<a href="${this.sanitizeUrl(pdfRaw.snapshot_url)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs text-white font-medium transition">
                <span>فتح مجلد النسخة في Drive</span>
                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"></path></svg>
               </a>`
            : `<span class="text-[11px] text-zinc-500">ينشط الرابط بعد وصول تقرير Google Apps Script</span>`;

        const pdfsSectionHtml = `
            <section class="glass rounded-xl border border-white/10 overflow-hidden">
                <div class="p-4 flex items-start justify-between gap-3 flex-wrap border-b border-white/5 bg-white/[0.015]">
                    <div class="flex items-center gap-2.5 min-w-0">
                        <div class="w-8 h-8 rounded-lg bg-white/[0.05] border border-white/10 flex items-center justify-center text-zinc-200 shrink-0">
                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z"></path></svg>
                        </div>
                        <div class="min-w-0">
                            <h3 class="text-sm sm:text-base font-bold text-white leading-snug">1. ملفات المواد والشابترات (PDFs)</h3>
                            <p class="text-[11px] text-zinc-400 mt-0.5">Google Drive · dent2025 backups / subjects pdfs</p>
                        </div>
                    </div>
                    ${statusBadge(h.pdf.status, h.pdf.tone)}
                </div>
                <div class="p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div class="p-3 rounded-lg bg-white/[0.025] border border-white/5">
                        <div class="text-[11px] text-zinc-400">آخر نسخة مكتملة</div>
                        <div class="text-xs sm:text-sm font-semibold text-white mt-1">${h.pdf.unix ? this.escapeHtml(fmtDate(h.pdf.unix)) : '--'}</div>
                        <div class="text-[11px] text-zinc-500 mt-0.5">${h.pdf.unix ? this.escapeHtml(fmtAge(h.pdf.unix)) : 'بانتظار أول تقرير'}${pdfDuration ? ` · المدة ${this.escapeHtml(pdfDuration)}` : ''}</div>
                    </div>
                    <div class="p-3 rounded-lg bg-white/[0.025] border border-white/5">
                        <div class="text-[11px] text-zinc-400">المحتوى المحفوظ</div>
                        <div class="text-xs sm:text-sm font-semibold text-white mt-1 font-mono">${pdfRaw ? `${pdfRaw.files_count || 0} ملف · ${pdfRaw.folders_count || 0} مجلد` : '--'}</div>
                        <div class="text-[11px] text-zinc-500 mt-0.5 truncate">${pdfRaw && pdfRaw.snapshot_name ? this.escapeHtml(pdfRaw.snapshot_name) : 'مجلد المحاضرات بالكامل'}</div>
                    </div>
                    <div class="p-3 rounded-lg bg-white/[0.025] border border-white/5">
                        <div class="text-[11px] text-zinc-400">الجدول ومدة الحفظ</div>
                        <div class="text-xs sm:text-sm font-semibold text-white mt-1">يومياً 04:15 صباحاً</div>
                        <div class="text-[11px] text-zinc-500 mt-0.5">يحفظ آخر 4 أسابيع تلقائياً</div>
                    </div>
                </div>
                <div class="px-4 py-2.5 border-t border-white/5 flex items-center justify-between gap-2 flex-wrap bg-white/[0.01]">
                    <span class="text-[11px] text-zinc-400">محاضرات وشابترات الطلاب على Drive (منفصلة عن السيرفر)</span>
                    ${pdfActionHtml}
                </div>
            </section>
        `;

        // Category 2: Database + Server Data + 3-Copy Mirror Strip
        const dbRunsCount = vps.db_count || (h.db.unix ? 1 : 0);
        const dataRunsCount = vps.data_count || (h.data.unix ? 1 : 0);
        const dbTotalBytes = vps.db_total_bytes || h.db.size || 0;
        const dataTotalBytes = vps.data_total_bytes || h.data.size || 0;
        const pcRaw = h.pc.raw || null;

        const mirrorTile = ({ name, sub, statusText, statusTone, detail }) => `
            <div class="p-3 rounded-lg bg-white/[0.025] border border-white/5 flex flex-col justify-between gap-2">
                <div class="flex items-center justify-between gap-2">
                    <div class="min-w-0">
                        <div class="text-xs font-semibold text-white truncate">${this.escapeHtml(name)}</div>
                        <div class="text-[10px] text-zinc-500 truncate">${this.escapeHtml(sub)}</div>
                    </div>
                    ${statusBadge(statusText, statusTone)}
                </div>
                <div class="text-[11px] text-zinc-400 font-mono truncate">${this.escapeHtml(detail)}</div>
            </div>
        `;

        const serverAndDbSectionHtml = `
            <section class="glass rounded-xl border border-white/10 overflow-hidden">
                <div class="p-4 flex items-center justify-between gap-3 flex-wrap border-b border-white/5 bg-white/[0.015]">
                    <div class="flex items-center gap-2.5 min-w-0">
                        <div class="w-8 h-8 rounded-lg bg-white/[0.05] border border-white/10 flex items-center justify-center text-zinc-200 shrink-0">
                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2"></path></svg>
                        </div>
                        <div class="min-w-0">
                            <h3 class="text-sm sm:text-base font-bold text-white leading-snug">2. قاعدة البيانات والسيرفر</h3>
                            <p class="text-[11px] text-zinc-400 mt-0.5">تُحفظ تلقائياً كل يوم 06:30 صباحاً في 3 أماكن مستقلة</p>
                        </div>
                    </div>
                    <span class="text-[11px] text-zinc-400 font-mono">3-2-1 Backup</span>
                </div>

                <!-- Split Cards: Database vs Server Data -->
                <div class="p-4 grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                    <!-- Database Card -->
                    <div class="p-3.5 rounded-xl bg-white/[0.025] border border-white/8 flex flex-col justify-between gap-3">
                        <div class="flex items-start justify-between gap-2">
                            <div>
                                <div class="text-sm font-bold text-white">قاعدة البيانات (Database)</div>
                                <div class="text-[11px] text-zinc-400 mt-0.5">MariaDB · WordPress SQL Dump</div>
                            </div>
                            ${statusBadge(h.db.status, h.db.tone)}
                        </div>
                        <div class="flex flex-wrap gap-1.5">
                            ${chipList(['المواد والروابط', 'صفحات WordPress', 'إعدادات الموقع'])}
                        </div>
                        <div class="grid grid-cols-2 gap-2 pt-2 border-t border-white/5 text-xs">
                            <div>
                                <div class="text-[10px] text-zinc-500">آخر نسخة</div>
                                <div class="text-zinc-200 font-medium mt-0.5">${h.db.unix ? `${this.escapeHtml(fmtDate(h.db.unix))} (${this.escapeHtml(fmtAge(h.db.unix))})` : '--'}</div>
                            </div>
                            <div>
                                <div class="text-[10px] text-zinc-500">الحجم والأرشيف</div>
                                <div class="text-zinc-200 font-mono mt-0.5">${fmtBytes(h.db.size)} · ${dbRunsCount} نسخة (${fmtBytes(dbTotalBytes)})</div>
                            </div>
                        </div>
                    </div>

                    <!-- Server Runtime Data Card -->
                    <div class="p-3.5 rounded-xl bg-white/[0.025] border border-white/8 flex flex-col justify-between gap-3">
                        <div class="flex items-start justify-between gap-2">
                            <div>
                                <div class="text-sm font-bold text-white">ملفات وبيانات السيرفر (Server Data)</div>
                                <div class="text-[11px] text-zinc-400 mt-0.5">أرشيف كامل لملفات البيانات والإعدادات (.tar.gz)</div>
                            </div>
                            ${statusBadge(h.data.status, h.data.tone)}
                        </div>
                        <div class="flex flex-wrap gap-1.5">
                            ${chipList(['الجداول', 'التقويم', 'الاختبارات', 'الإعلانات', 'الاستطلاعات', 'الإحصائيات', 'الصلاحيات', 'مفاتيح الذكاء'])}
                        </div>
                        <div class="grid grid-cols-2 gap-2 pt-2 border-t border-white/5 text-xs">
                            <div>
                                <div class="text-[10px] text-zinc-500">آخر نسخة</div>
                                <div class="text-zinc-200 font-medium mt-0.5">${h.data.unix ? `${this.escapeHtml(fmtDate(h.data.unix))} (${this.escapeHtml(fmtAge(h.data.unix))})` : '--'}</div>
                            </div>
                            <div>
                                <div class="text-[10px] text-zinc-500">الحجم والأرشيف</div>
                                <div class="text-zinc-200 font-mono mt-0.5">${fmtBytes(h.data.size)} · ${dataRunsCount} نسخة (${fmtBytes(dataTotalBytes)})</div>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- 3-Copy Mirror Bar -->
                <div class="px-4 pb-4">
                    <div class="text-[11px] font-semibold text-zinc-400 mb-2">أماكن حفظ نسخ قاعدة البيانات والسيرفر (3 نسخ)</div>
                    <div class="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                        ${mirrorTile({
                            name: 'السيرفر (Azure VPS)',
                            sub: `حفظ ${d.retention_days || 14} يوم · 06:30 ص`,
                            statusText: h.vps.status,
                            statusTone: h.vps.tone,
                            detail: `${vps.runs_count || 0} نسخة (${fmtBytes(vps.total_bytes || 0)})`
                        })}
                        ${mirrorTile({
                            name: 'سحابة Google Drive',
                            sub: 'حفظ 15 يوم · website server backups',
                            statusText: h.gdrive.status,
                            statusTone: h.gdrive.tone,
                            detail: h.gdrive.unix ? `${fmtDate(h.gdrive.unix)} (${fmtAge(h.gdrive.unix)})` : 'لم يتم الرفع بعد'
                        })}
                        ${mirrorTile({
                            name: 'جهازك الشخصي (PC)',
                            sub: `حفظ ${pcRaw ? (pcRaw.retention_days || 14) : 14} يوم · 07:00 ص${pcRaw && pcRaw.host ? ` · ${pcRaw.host}` : ''}`,
                            statusText: h.pc.status,
                            statusTone: h.pc.tone,
                            detail: pcRaw
                                ? `${pcRaw.archive_count || 0} أرشيف (${fmtBytes(pcRaw.total_bytes)})${pcRaw.uploads_files_count ? ` + ${pcRaw.uploads_files_count} وسائط (${fmtBytes(pcRaw.uploads_total_bytes)})` : ''} · ${fmtAge(h.pc.unix)}`
                                : 'بانتظار أول مزامنة'
                        })}
                    </div>
                </div>
            </section>
        `;

        // Category 3: Code & Quick Undo
        const snapCount = snaps.snapshots_count || 0;
        const snapTone = snapCount > 0 ? 'ok' : 'neutral';
        const depUnix = codeDep && codeDep.reported_unix ? Number(codeDep.reported_unix) : null;
        const codeTone = h.safeRmOk ? 'ok' : 'warn';

        const codeAndUndoSectionHtml = `
            <section class="glass rounded-xl border border-white/10 overflow-hidden">
                <div class="p-4 flex items-center justify-between gap-3 flex-wrap border-b border-white/5 bg-white/[0.015]">
                    <div class="flex items-center gap-2.5 min-w-0">
                        <div class="w-8 h-8 rounded-lg bg-white/[0.05] border border-white/10 flex items-center justify-center text-zinc-200 shrink-0">
                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"></path></svg>
                        </div>
                        <div class="min-w-0">
                            <h3 class="text-sm sm:text-base font-bold text-white leading-snug">3. الكود والاستعادة السريعة</h3>
                            <p class="text-[11px] text-zinc-400 mt-0.5">التراجع الفوري عن التعديلات + حفظ الكود على GitHub وحماية السيرفر</p>
                        </div>
                    </div>
                </div>
                <div class="p-4 grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                    <!-- Quick Undo Snapshots -->
                    <div class="p-3.5 rounded-xl bg-white/[0.025] border border-white/8 flex flex-col justify-between gap-3">
                        <div class="flex items-start justify-between gap-2">
                            <div>
                                <div class="text-sm font-bold text-white">نقاط التراجع الفوري</div>
                                <div class="text-[11px] text-zinc-400 mt-0.5">لقطة تلقائية قبل أي تعديل في لوحة التحكم</div>
                            </div>
                            ${statusBadge(snapCount > 0 ? 'جاهز' : 'فارغ', snapTone)}
                        </div>
                        <div class="flex items-center justify-between gap-2 pt-2 border-t border-white/5 text-xs flex-wrap">
                            <span class="text-zinc-300 font-mono">${snapCount} نقطة (${fmtBytes(snaps.total_bytes || 0)})${snaps.manual_count ? ` · ${snaps.manual_count} يدوية` : ''}</span>
                            <button type="button" onclick="AdminApp.switchTab('history')" class="text-xs px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-white transition">فتح الاستعادة</button>
                        </div>
                    </div>

                    <!-- Code + Server Protection -->
                    <div class="p-3.5 rounded-xl bg-white/[0.025] border border-white/8 flex flex-col justify-between gap-3">
                        <div class="flex items-start justify-between gap-2">
                            <div>
                                <div class="text-sm font-bold text-white">كود الموقع وحماية السيرفر</div>
                                <div class="text-[11px] text-zinc-400 mt-0.5">GitHub SafeDeploy · حماية الحذف safe-rm · تنبيهات تيليجرام</div>
                            </div>
                            ${statusBadge(h.safeRmOk ? 'محمي ونشط' : 'يحتاج مراجعة', codeTone)}
                        </div>
                        <div class="flex items-center justify-between gap-2 pt-2 border-t border-white/5 text-xs flex-wrap">
                            <span class="text-zinc-300 truncate">${depUnix ? `آخر رفع #${this.escapeHtml(codeDep.commit_hash || '')} (${this.escapeHtml(fmtAge(depUnix))})` : 'GitHub متصل'}</span>
                            <div class="flex items-center gap-2 text-[11px]">
                                <span class="${h.safeRmOk ? 'text-emerald-300' : 'text-amber-300'}">${h.safeRmOk ? 'safe-rm مفعّل' : 'safe-rm غير مفعّل'}</span>
                                <span class="text-zinc-600">·</span>
                                <span class="${infra.telegram_alerts_active ? 'text-emerald-300' : 'text-zinc-400'}">${infra.telegram_alerts_active ? 'تيليجرام مفعّل' : 'تيليجرام غير مربوط'}</span>
                            </div>
                        </div>
                    </div>
                </div>
            </section>
        `;

        root.innerHTML = pdfsSectionHtml + serverAndDbSectionHtml + codeAndUndoSectionHtml;

        // Populate Latest Server Archives Table
        this._renderBackupsArchivesTable(res);
    },

    loadHistory() {
        this.loadBackupStatus();
        const hasCached = Array.isArray(this.historyData) && this.historyData.length > 0;
        const canUndoLastRollback = (logs) => {
            if (!Array.isArray(logs)) return false;
            const lastOp = logs.find(h => h.action_type === 'rollback' || h.action_type === 'undo_rollback');
            if (lastOp) return lastOp.action_type === 'rollback';
            return logs.some(h => h.action_type === 'safety_backup');
        };
        if (hasCached) {
            const undoBtn = document.getElementById('btn-undo-rollback');
            if (undoBtn) {
                undoBtn.classList.toggle('hidden', !canUndoLastRollback(this.historyData));
            }
            this.filterHistory();
        } else {
            this.showLoading(true);
        }

        fetch(API_BASE + '/history_api.php?action=get_history', { headers: { 'X-Admin-Pass': this.pass || '' } })
            .then(r => {
                if (!r.ok) throw new Error('HTTP ' + r.status);
                return r.json();
            })
            .then(res => {
                if (!hasCached) this.showLoading(false);
                if (res.success) {
                    const allData = res.data || [];
                    this.historyData = allData;

                    const undoBtn = document.getElementById('btn-undo-rollback');
                    if (undoBtn) {
                        undoBtn.classList.toggle('hidden', !canUndoLastRollback(this.historyData));
                    }

                    this.filterHistory();
                } else {
                    this.showToast(res.message || 'فشل تحميل سجل التغييرات', true);
                }
            })
            .catch(e => {
                if (!hasCached) this.showLoading(false);
                console.error('History load error:', e);
                this.showToast('خطأ بالاتصال أثناء تحميل سجل التغييرات', true);
            });
    },

    filterHistory() {
        const catSelect = document.getElementById('hist-filter-category');
        const actSelect = document.getElementById('hist-filter-action');
        const periodSelect = document.getElementById('hist-filter-period');
        const searchInput = document.getElementById('hist-filter-search');

        const cat = catSelect ? catSelect.value : '';
        const act = actSelect ? actSelect.value : '';
        const period = periodSelect ? periodSelect.value : 'all';
        const query = searchInput ? searchInput.value.trim().toLowerCase() : '';

        const now = Date.now();

        const filtered = (this.historyData || []).filter(item => {
            const matchCat = !cat || item.category === cat;
            const matchAct = !act || item.action_type === act;

            let matchPeriod = true;
            if (period !== 'all' && item.timestamp) {
                const itemTime = item.timestamp * 1000;
                const diffHours = (now - itemTime) / (1000 * 3600);
                if (period === 'today') matchPeriod = diffHours <= 24;
                else if (period === 'week') matchPeriod = diffHours <= (24 * 7);
                else if (period === 'month') matchPeriod = diffHours <= (24 * 30);
            }

            const matchSearch = !query ||
                (item.description && item.description.toLowerCase().includes(query)) ||
                (item.passkey_label && item.passkey_label.toLowerCase().includes(query)) ||
                (item.snapshot_id && item.snapshot_id.toLowerCase().includes(query)) ||
                (item.date_formatted && item.date_formatted.toLowerCase().includes(query));

            return matchCat && matchAct && matchPeriod && matchSearch;
        });

        const statusEl = document.getElementById('hist-total-status');
        if (statusEl) {
            statusEl.textContent = `عرض ${filtered.length} من إجمالي ${(this.historyData || []).length} سجل مسجل`;
        }

        this.renderHistory(filtered);
    },

    renderHistory(itemsToRender = null) {
        const container = document.getElementById('history-timeline-container');
        if (!container) return;

        const items = itemsToRender !== null ? itemsToRender : this.historyData;

        if (!items || items.length === 0) {
            container.innerHTML = `
                <div class="text-center py-12 text-gray-400">
                    <p class="text-3xl mb-2"></p>
                    <p class="text-base font-semibold text-white">لا توجد سجلات تطابق الفلترة الحالية</p>
                    <p class="text-xs text-gray-500 mt-1">جرب تغيير معايير البحث أو اختيار "جميع الأقسام".</p>
                </div>
            `;
            return;
        }

        const categoryLabels = {
            subjects: 'المواد والروابط',
            classes: 'الجداول الدراسية',
            announcements: 'الإعلانات والمهام',
            events: 'التقويم والأحداث',
            passkeys: 'الصلاحيات والمفاتيح',
            rollback: 'استعادة وتراجع',
            manual: 'نقطة يدوية'
        };

        const actionLabels = {
            add: { label: 'إضافة', dot: 'bg-emerald-400' },
            edit: { label: 'تعديل', dot: 'bg-zinc-300' },
            delete: { label: 'حذف', dot: 'bg-rose-400' },
            bulk_update: { label: 'تحديث مجمع', dot: 'bg-zinc-300' },
            bulk_clear: { label: 'مسح شامل', dot: 'bg-amber-400' },
            rollback: { label: 'استعادة نظام', dot: 'bg-rose-400' },
            undo_rollback: { label: 'تراجع عن استعادة', dot: 'bg-zinc-300' },
            safety_backup: { label: 'أمان تلقائي', dot: 'bg-emerald-400' },
            manual_save: { label: 'نقطة مرجعية', dot: 'bg-zinc-200' }
        };

        const catIcons = {
            subjects: '<svg class="w-4 h-4 text-zinc-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"/></svg>',
            classes: '<svg class="w-4 h-4 text-zinc-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>',
            announcements: '<svg class="w-4 h-4 text-zinc-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z"/></svg>',
            events: '<svg class="w-4 h-4 text-zinc-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>',
            passkeys: '<svg class="w-4 h-4 text-zinc-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z"/></svg>',
            rollback: '<svg class="w-4 h-4 text-rose-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6"/></svg>',
            manual: '<svg class="w-4 h-4 text-zinc-200" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z"/></svg>'
        };

        this._renderedHistoryItems = items;
        let html = '';
        items.forEach((item, idx) => {
            const catLabel = categoryLabels[item.category] || item.category || '';
            const act = actionLabels[item.action_type] || { label: item.action_type || '', dot: 'bg-zinc-400' };
            const icon = catIcons[item.category] || '';
            const relTime = this.formatArabicRelativeTime(item.timestamp || item.date_formatted);

            const isRollback = item.action_type === 'rollback' || item.action_type === 'undo_rollback' || item.action_type === 'safety_backup';
            const cardBorder = isRollback ? 'border-rose-500/30 bg-rose-950/10' : 'border-white/8 hover:border-white/15';

            html += `
                <div class="glass px-3.5 py-2.5 rounded-xl border ${cardBorder} transition-colors duration-150">
                    <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2.5">
                        <div class="flex items-center gap-3 flex-1 min-w-0">
                            <div class="w-8 h-8 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                                ${icon}
                            </div>
                            <div class="min-w-0 flex-1">
                                <p class="text-white font-medium text-sm leading-snug break-words">${this.escapeHtml(item.description)}</p>
                                <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-400 mt-1">
                                    <span class="inline-flex items-center gap-1.5 text-zinc-300">
                                        <span class="w-1.5 h-1.5 rounded-full ${act.dot}"></span>
                                        <span>${this.escapeHtml(act.label)}</span>
                                    </span>
                                    <span class="text-zinc-600">·</span>
                                    <span>${this.escapeHtml(catLabel)}</span>
                                    <span class="text-zinc-600">·</span>
                                    <span>${this.escapeHtml(item.passkey_label || 'الأدمن')}</span>
                                    <span class="text-zinc-600">·</span>
                                    <span title="${this.escapeHtml(item.date_formatted)}">${this.escapeHtml(relTime)}</span>
                                </div>
                            </div>
                        </div>
                        <div class="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                            <button onclick="AdminApp.copyAuditItemSummary(AdminApp._renderedHistoryItems[${idx}])" class="btn btn-secondary !min-h-0 !h-8 !py-0 !px-2.5 text-xs flex items-center gap-1 text-zinc-300" title="نسخ ملخص السجل${item.snapshot_id ? ' (' + this.escapeHtml(item.snapshot_id) + ')' : ''}">
                                <svg class="w-3.5 h-3.5 opacity-75" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"/></svg>
                                <span>نسخ</span>
                            </button>
                            <button onclick="AdminApp.previewSnapshot('${this.escapeHtml(item.snapshot_id)}')" class="btn btn-secondary !min-h-0 !h-8 !py-0 !px-3 text-xs flex items-center gap-1.5 text-white border-white/15 hover:bg-white/10 font-medium">
                                <svg class="w-3.5 h-3.5 opacity-80" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/></svg>
                                <span>عرض ومقارنة</span>
                            </button>
                        </div>
                    </div>
                </div>
            `;
        });

        container.innerHTML = html;
    },

    copyAuditItemSummary(item) {
        if (!item) return;
        const text = `[Dent2025 Audit Log]
القسم: ${item.category}
الإجراء: ${item.action_type}
الوصف: ${item.description}
التاريخ: ${item.date_formatted}
المنفذ: ${item.passkey_label || 'الأدمن'}
معرف اللقطة: ${item.snapshot_id || '—'}`;
        this.copyToClipboard(text, 'تم نسخ تفاصيل السجل إلى الحافظة');
    },

    previewSnapshot(snapId) {
        if (!snapId) {
            this.showToast('معرف اللقطة غير متوفر', true);
            return;
        }
        this.showLoading(true);
        fetch(API_BASE + `/history_api.php?action=get_snapshot&snapshot_id=${snapId}`, { headers: { 'X-Admin-Pass': this.pass || '' } })
            .then(r => r.json())
            .then(res => {
                this.showLoading(false);
                if (res.success && res.summary) {
                    this.currentSnapshotData = res;
                    const sum = res.summary;
                    const snapData = res.data || {};
                    const diff = res.live_diff || {};
                    const state = snapData.state || {};

                    // Header Info
                    const subtitle = document.getElementById('snap-modal-subtitle');
                    if (subtitle) subtitle.innerText = `التاريخ الدقيق: ${snapData.date_formatted}`;

                    const relTimeEl = document.getElementById('snap-modal-rel-time');
                    if (relTimeEl) relTimeEl.innerText = this.formatArabicRelativeTime(snapData.timestamp || snapData.date_formatted);

                    const idBadge = document.getElementById('snap-modal-id-badge');
                    if (idBadge) idBadge.innerText = snapId;

                    // What happened
                    const desc = document.getElementById('snap-modal-desc');
                    if (desc) desc.innerText = snapData.description || 'لا يوجد وصف';

                    // Who did it
                    const actor = document.getElementById('snap-modal-actor');
                    if (actor) actor.innerText = ` المنفِّذ: ${snapData.passkey_label || 'الأدمن'}`;

                    // TAB 1: Metrics & Live Diff Grid
                    const grid = document.getElementById('snap-metrics-grid');
                    if (grid) {
                        const subDiff = diff.subjects || {};
                        const linkDiff = diff.links || {};
                        const clsDiff = diff.classes || {};
                        const annDiff = diff.announcements || {};
                        const evtDiff = diff.events || {};
                        const pwdDiff = diff.passwords || {};

                        const getDeltaBadge = (d) => {
                            if (!d || d.snapshot_count === undefined || d.live_count === undefined) return '';
                            const delta = d.snapshot_count - d.live_count;
                            if (delta === 0) return '<span class="text-[10px] text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20">متطابق</span>';
                            if (delta > 0) return `<span class="text-[10px] text-sky-400 bg-sky-500/10 px-1.5 py-0.5 rounded border border-sky-500/20 font-bold">+${delta} باللقطة</span>`;
                            return `<span class="text-[10px] text-rose-400 bg-rose-500/10 px-1.5 py-0.5 rounded border border-rose-500/20 font-bold">${delta} باللقطة</span>`;
                        };

                        const metrics = [
                            { icon: '', label: 'مادة دراسية', snapVal: sum.subjects_count, liveVal: subDiff.live_count ?? sum.subjects_count, delta: getDeltaBadge(subDiff) },
                            { icon: '', label: 'رابط مواد', snapVal: sum.links_count, liveVal: linkDiff.live_count ?? sum.links_count, delta: getDeltaBadge(linkDiff) },
                            { icon: '', label: 'حصة بالجدول', snapVal: sum.classes_count, liveVal: clsDiff.live_count ?? sum.classes_count, delta: getDeltaBadge(clsDiff) },
                            { icon: '', label: 'ملف إعلانات', snapVal: sum.announcements_count, liveVal: annDiff.live_count ?? sum.announcements_count, delta: getDeltaBadge(annDiff) },
                            { icon: '', label: 'ملف أحداث', snapVal: sum.events_files_count, liveVal: evtDiff.live_count ?? sum.events_files_count, delta: getDeltaBadge(evtDiff) },
                            { icon: '', label: 'مفتاح وصول', snapVal: sum.passwords_count, liveVal: pwdDiff.live_count ?? sum.passwords_count, delta: getDeltaBadge(pwdDiff) }
                        ];

                        grid.innerHTML = metrics.map(m => `
                            <div class="bg-black/30 p-2.5 rounded-xl border border-white/8 text-center flex flex-col justify-between">
                                <div>
                                    <span class="text-sm block mb-0.5">${m.icon}</span>
                                    <strong class="text-base text-white font-mono block">${m.snapVal}</strong>
                                    <span class="text-[10px] text-gray-400 leading-tight block mt-0.5">${m.label}</span>
                                </div>
                                <div class="mt-2 pt-1.5 border-t border-white/5 flex flex-col items-center gap-0.5">
                                    <span class="text-[9px] text-gray-500">حالي: ${m.liveVal}</span>
                                    ${m.delta}
                                </div>
                            </div>
                        `).join('');
                    }

                    // TAB 1: Live Diff Detailed Changes Breakdown
                    const diffContainer = document.getElementById('snap-diff-container');
                    if (diffContainer) {
                        const subDiff = diff.subjects || {};
                        const inSnapOnly = subDiff.in_snapshot_only || [];
                        const inLiveOnly = subDiff.in_live_only || [];
                        const modified = subDiff.modified || [];

                        let diffHtml = '';

                        if (inLiveOnly.length > 0) {
                            diffHtml += `
                                <div class="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30">
                                    <p class="font-bold text-rose-300 mb-1.5"> مواد أُضيفت بعد هذا التاريخ (ستُحذف عند الاستعادة): <span class="text-white font-mono font-bold">${inLiveOnly.length}</span></p>
                                    <div class="flex flex-wrap gap-1.5">
                                        ${inLiveOnly.map(s => `<span class="px-2 py-0.5 rounded text-[11px] bg-rose-950/60 text-rose-200 border border-rose-500/30 font-medium">${this.escapeHtml(s.name)} <span class="text-[10px] text-rose-400">(${s.specialty} س${s.year} ت${s.semester})</span></span>`).join('')}
                                    </div>
                                </div>
                            `;
                        }

                        if (inSnapOnly.length > 0) {
                            diffHtml += `
                                <div class="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30">
                                    <p class="font-bold text-emerald-300 mb-1.5"> مواد كانت موجودة وحُذفت لاحقاً (ستُسترجع): <span class="text-white font-mono font-bold">${inSnapOnly.length}</span></p>
                                    <div class="flex flex-wrap gap-1.5">
                                        ${inSnapOnly.map(s => `<span class="px-2 py-0.5 rounded text-[11px] bg-emerald-950/60 text-emerald-200 border border-emerald-500/30 font-medium">${this.escapeHtml(s.name)} <span class="text-[10px] text-emerald-400">(${s.specialty} س${s.year} ت${s.semester})</span></span>`).join('')}
                                    </div>
                                </div>
                            `;
                        }

                        if (modified.length > 0) {
                            diffHtml += `
                                <div class="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30">
                                    <p class="font-bold text-amber-300 mb-1.5"> مواد تم تعديل بياناتها لاحقاً (ستُعاد لقيم هذه اللحظة): <span class="text-white font-mono font-bold">${modified.length}</span></p>
                                    <div class="space-y-1.5 mt-1">
                                        ${modified.map(m => `
                                            <div class="bg-black/30 p-2 rounded border border-amber-500/20 text-[11px]">
                                                <strong class="text-white">${this.escapeHtml(m.name)}</strong>
                                                <span class="text-gray-400 text-[10px] mr-1">(${m.specialty} س${m.year} ت${m.semester})</span>
                                                <div class="flex flex-wrap gap-2 mt-1 text-gray-300">
                                                    ${(m.changed_fields || []).map(f => `<span class="text-[10px] bg-amber-500/15 text-amber-200 px-1.5 py-0.5 rounded font-mono">${f.field}: ${this.escapeHtml(String(f.snap_value || '—'))}  حالي: ${this.escapeHtml(String(f.live_value || '—'))}</span>`).join('')}
                                                </div>
                                            </div>
                                        `).join('')}
                                    </div>
                                </div>
                            `;
                        }

                        if (inLiveOnly.length === 0 && inSnapOnly.length === 0 && modified.length === 0) {
                            const otherDiffs = [];
                            if (diff.links && (diff.links.changed || diff.links.snapshot_count !== diff.links.live_count)) otherDiffs.push('الروابط');
                            if (diff.classes && (diff.classes.changed || diff.classes.snapshot_count !== diff.classes.live_count)) otherDiffs.push('الجداول الدراسية');
                            if (diff.announcements && (diff.announcements.changed || diff.announcements.snapshot_count !== diff.announcements.live_count)) otherDiffs.push('الإعلانات');
                            if (diff.events && (diff.events.changed || diff.events.snapshot_count !== diff.events.live_count)) otherDiffs.push('الأحداث');
                            if (otherDiffs.length > 0) {
                                diffHtml = `
                                    <div class="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-300 flex items-center gap-2">
                                        <span>المواد متطابقة، لكن توجد اختلافات في: <strong>${otherDiffs.join('، ')}</strong> مقارنةً بالحالة المباشرة.</span>
                                    </div>
                                `;
                            } else {
                                diffHtml = `
                                    <div class="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 flex items-center gap-2">
                                        <span><strong>حالة النظام متطابقة 100%</strong> مع الوضع الحالي المباشر بدون أي تغييرات مفقودة.</span>
                                    </div>
                                `;
                            }
                        }

                        diffContainer.innerHTML = diffHtml;
                    }

                    // TAB 2: Subjects Explorer
                    const subCountEl = document.getElementById('snap-tab-subjects-count');
                    if (subCountEl) subCountEl.innerText = (state.subjects || []).length;
                    this.renderSnapshotSubjectsList(state.subjects || [], state.subject_links || []);

                    // TAB 3: Schedules, Announcements, Events
                    this.renderSnapshotContentSubTabs(state);

                    // TAB 4: Raw JSON Preview
                    const rawBox = document.getElementById('snap-raw-json-box');
                    if (rawBox) {
                        rawBox.textContent = JSON.stringify(snapData, null, 2);
                    }

                    // Wire rollback button
                    const execBtn = document.getElementById('snap-execute-rollback-btn');
                    if (execBtn) {
                        execBtn.onclick = () => {
                            this.closeModal('snapshot-modal');
                            this.rollbackToSnapshot(snapId, snapData.date_formatted);
                        };
                    }

                    // Switch to default overview tab
                    this.switchSnapshotModalTab('overview');
                    this.openModal('snapshot-modal');
                } else {
                    this.showToast(res.message || 'فشل قراءة تفاصيل اللقطة', true);
                }
            })
            .catch(e => {
                this.showLoading(false);
                console.error('Snapshot fetch error:', e);
                this.showToast('خطأ أثناء قراءة اللقطة', true);
            });
    },

    switchSnapshotModalTab(tabName) {
        const tabs = ['overview', 'subjects', 'content', 'export'];
        tabs.forEach(t => {
            const btn = document.getElementById(`snap-nav-${t}`);
            const content = document.getElementById(`snap-tab-${t}-content`);
            if (btn) {
                if (t === tabName) {
                    btn.className = 'snap-modal-tab-btn px-3.5 py-2 text-xs font-semibold rounded-lg bg-sky-600/30 text-sky-300 border border-sky-500/30 flex items-center gap-1.5 whitespace-nowrap shadow-sm';
                } else {
                    btn.className = 'snap-modal-tab-btn px-3.5 py-2 text-xs font-semibold rounded-lg text-gray-400 hover:bg-white/5 hover:text-white border border-transparent flex items-center gap-1.5 whitespace-nowrap';
                }
            }
            if (content) {
                if (t === tabName) content.classList.remove('hidden');
                else content.classList.add('hidden');
            }
        });
    },

    renderSnapshotSubjectsList(subjects, links) {
        const list = document.getElementById('snap-subjects-list');
        if (!list) return;

        if (!subjects || subjects.length === 0) {
            list.innerHTML = '<p class="text-xs text-gray-400 py-6 text-center">لا توجد مواد مسجلة في هذه اللحظة.</p>';
            return;
        }

        // Links count map
        const linkCountMap = {};
        (links || []).forEach(l => {
            linkCountMap[l.subject_id] = (linkCountMap[l.subject_id] || 0) + 1;
        });

        // Group subjects by specialty
        const specLabels = { dentistry: ' طب الأسنان', medicine: ' الطب البشري', 'pre-med': ' المسار التحضيري' };

        list.innerHTML = subjects.map(s => {
            const specLabel = specLabels[s.specialty] || s.specialty;
            const lCount = linkCountMap[s.id] || 0;
            return `
                <div class="snap-sub-item bg-black/30 border border-white/8 rounded-xl p-3 hover:border-white/20 transition" data-spec="${s.specialty}" data-name="${(s.name || '').toLowerCase()}" data-doctor="${(s.doctor || '').toLowerCase()}">
                    <div class="flex flex-col sm:flex-row justify-between items-start gap-2">
                        <div class="min-w-0 flex-1">
                            <div class="flex flex-wrap items-center gap-1.5 mb-1">
                                <span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-white/5 text-sky-300 border border-white/10">${specLabel}</span>
                                <span class="px-2 py-0.5 rounded text-[10px] bg-white/5 text-gray-300 border border-white/10">سنة ${s.year} - ترم ${s.semester}</span>
                                <span class="px-2 py-0.5 rounded text-[10px] bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">${lCount} روابط</span>
                            </div>
                            <h4 class="text-sm font-bold text-white leading-snug">${this.escapeHtml(s.name)}</h4>
                            <div class="flex flex-wrap items-center gap-3 text-xs text-gray-400 mt-1">
                                <span>‍ ${this.escapeHtml(s.doctor || 'غير محدد')}</span>
                                <span>•</span>
                                <span>${s.hours || 0} ساعات</span>
                                <span>•</span>
                                <span> ${s.marks || 100} درجة</span>
                            </div>
                        </div>
                        <div class="flex items-center gap-1.5 shrink-0 text-xs">
                            ${s.chapters_folder_id ? `<span class="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 text-[10px]"> مجلد الشباتر</span>` : ''}
                            ${s.materials_folder_id ? `<span class="px-2 py-0.5 rounded bg-sky-500/10 text-sky-300 border border-sky-500/20 text-[10px]"> مجلد المراجع</span>` : ''}
                        </div>
                    </div>
                </div>
            `;
        }).join('');
    },

    filterSnapshotSubjects() {
        const searchInput = document.getElementById('snap-sub-search');
        const specSelect = document.getElementById('snap-sub-spec-filter');
        const q = searchInput ? searchInput.value.trim().toLowerCase() : '';
        const spec = specSelect ? specSelect.value : '';

        const items = document.querySelectorAll('.snap-sub-item');
        items.forEach(el => {
            const itemSpec = el.getAttribute('data-spec') || '';
            const itemName = el.getAttribute('data-name') || '';
            const itemDoctor = el.getAttribute('data-doctor') || '';

            const matchSpec = !spec || itemSpec === spec;
            const matchQ = !q || itemName.includes(q) || itemDoctor.includes(q);

            if (matchSpec && matchQ) el.classList.remove('hidden');
            else el.classList.add('hidden');
        });
    },

    renderSnapshotContentSubTabs(state) {
        // 1. Classes
        const clsContainer = document.getElementById('snap-subtab-classes');
        if (clsContainer) {
            const classes = state.classes || [];
            if (classes.length === 0) {
                clsContainer.innerHTML = '<p class="text-xs text-gray-400 py-6 text-center">لا توجد حصص مسجلة في هذه اللحظة.</p>';
            } else {
                clsContainer.innerHTML = classes.map(c => {
                    const timeStr = (c.start_time || c.end_time) ? `${c.start_time || ''} - ${c.end_time || ''}` : (c.time || '');
                    const grpStr = c.group_name || c.group || '';
                    const specLabel = c.specialty ? `${c.specialty}${c.year ? ` س${c.year}` : ''}${c.semester ? ` ت${c.semester}` : ''}` : '';
                    return `
                    <div class="bg-black/30 border border-white/8 rounded-lg p-2.5 text-xs">
                        <div class="flex justify-between items-center mb-1 gap-2">
                            <span class="font-bold text-white">${this.escapeHtml(c.subject || c.title || 'حصة دراسية')}</span>
                            <span class="text-gray-400 font-mono text-[11px]" dir="ltr">${this.escapeHtml(c.day || '')}${timeStr ? ' | ' + this.escapeHtml(timeStr) : ''}</span>
                        </div>
                        <p class="text-gray-400 text-[11px]">${[specLabel ? this.escapeHtml(specLabel) : '', c.type ? this.escapeHtml(c.type) : '', grpStr ? `المجموعة: ${this.escapeHtml(grpStr)}` : '', c.room ? `القاعة: ${this.escapeHtml(c.room)}` : '', c.doctor ? `الدكتور: ${this.escapeHtml(c.doctor)}` : ''].filter(Boolean).join(' · ')}</p>
                    </div>
                    `;
                }).join('');
            }
        }

        // 2. Announcements
        const annContainer = document.getElementById('snap-subtab-announcements');
        if (annContainer) {
            const annFiles = state.announcements || {};
            const keys = Object.keys(annFiles);
            if (keys.length === 0) {
                annContainer.innerHTML = '<p class="text-xs text-gray-400 py-6 text-center">لا توجد إعلانات مسجلة في هذه اللحظة.</p>';
            } else {
                annContainer.innerHTML = keys.map(k => {
                    const content = annFiles[k];
                    const contentText = typeof content === 'string' ? content : JSON.stringify(content, null, 2);
                    return `
                        <div class="bg-black/30 border border-white/8 rounded-lg p-3 text-xs space-y-1">
                            <p class="font-mono text-[11px] text-amber-300 font-bold">${this.escapeHtml(k)}</p>
                            <pre class="text-gray-300 text-xs bg-black/40 p-2 rounded border border-white/5 max-h-32 overflow-y-auto whitespace-pre-wrap break-words font-mono">${this.escapeHtml(contentText || 'إعلان فارغ')}</pre>
                        </div>
                    `;
                }).join('');
            }
        }

        // 3. Events
        const evtContainer = document.getElementById('snap-subtab-events');
        if (evtContainer) {
            const evtFiles = state.events || {};
            const keys = Object.keys(evtFiles);
            if (keys.length === 0) {
                evtContainer.innerHTML = '<p class="text-xs text-gray-400 py-6 text-center">لا توجد أحداث تقويم مسجلة في هذه اللحظة.</p>';
            } else {
                let allEvents = [];
                keys.forEach(k => {
                    const evts = evtFiles[k] || [];
                    if (Array.isArray(evts)) {
                        evts.forEach(e => allEvents.push({ ...e, sourceFile: k }));
                    }
                });
                if (allEvents.length === 0) {
                    evtContainer.innerHTML = '<p class="text-xs text-gray-400 py-6 text-center">لا توجد أحداث في ملفات التقويم.</p>';
                } else {
                    evtContainer.innerHTML = allEvents.map(e => `
                        <div class="bg-black/30 border border-white/8 rounded-lg p-2.5 text-xs flex justify-between items-center gap-2">
                            <div>
                                <h5 class="font-bold text-white">${this.escapeHtml(e.title || 'حدث')}</h5>
                                <p class="text-[11px] text-gray-400 mt-0.5"> ميلادي: ${e.date || '—'} |  هجري: ${e.hijri || '—'}</p>
                            </div>
                            <span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-sky-500/15 text-sky-300 border border-sky-500/25 shrink-0">${e.type || 'عام'}</span>
                        </div>
                    `).join('');
                }
            }
        }
    },

    switchSnapshotContentSubTab(subTab) {
        const tabs = ['classes', 'announcements', 'events'];
        tabs.forEach(t => {
            const btn = document.getElementById(`snap-subtab-btn-${t}`);
            const box = document.getElementById(`snap-subtab-${t}`);
            if (btn) {
                if (t === subTab) {
                    btn.className = 'text-xs px-3 py-1.5 rounded-md bg-emerald-500/20 text-emerald-300 font-semibold border border-emerald-500/30';
                } else {
                    btn.className = 'text-xs px-3 py-1.5 rounded-md text-gray-400 hover:text-white border border-transparent';
                }
            }
            if (box) {
                if (t === subTab) box.classList.remove('hidden');
                else box.classList.add('hidden');
            }
        });
    },

    downloadSnapshotJson() {
        if (!this.currentSnapshotData || !this.currentSnapshotData.data) {
            this.showToast('بيانات اللقطة غير متوفرة للتحميل', true);
            return;
        }
        const snap = this.currentSnapshotData.data;
        const snapId = snap.snapshot_id || 'snapshot';
        const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `dent2025_${snapId}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        this.showToast('تم تحميل ملف اللقطة بصيغة JSON بنجاح');
    },

    copySnapshotJson() {
        if (!this.currentSnapshotData || !this.currentSnapshotData.data) {
            this.showToast('بيانات اللقطة غير متوفرة', true);
            return;
        }
        const text = JSON.stringify(this.currentSnapshotData.data, null, 2);
        this.copyToClipboard(text, 'تم نسخ بيانات JSON إلى الحافظة');
    },

    rollbackToSnapshot(snapId, dateStr) {
        if (!confirm(`هل أنت متأكد تماماً من استعادة حالة النظام إلى تاريخ [${dateStr}]؟\n\nسيقوم النظام تلقائياً بحفظ نسخة أمان من الحالة الحالية، ويمكنك التراجع عن عملية الاستعادة في أي وقت.`)) {
            return;
        }

        this.showLoading(true);
        fetch(API_BASE + '/history_api.php', {
            method: 'POST',
            body: JSON.stringify({
                password: this.pass,
                action: 'rollback',
                snapshot_id: snapId
            })
        })
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (res.success) {
                this.showToast(' ' + (res.message || 'تمت استعادة النظام بنجاح!'));
                this.loadHistory();
            } else {
                this.showToast(res.message || 'فشلت عملية الاستعادة', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('Rollback error:', e);
            this.showToast('خطأ بالاتصال أثناء استعادة النظام', true);
        });
    },

    undoLastRollback() {
        if (!confirm('هل ترغب بالتراجع عن آخر عملية استعادة وإعادة النظام للحالة التي كان عليها؟')) {
            return;
        }

        this.showLoading(true);
        fetch(API_BASE + '/history_api.php', {
            method: 'POST',
            body: JSON.stringify({
                password: this.pass,
                action: 'undo_rollback'
            })
        })
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (res.success) {
                this.showToast('' + (res.message || 'تم التراجع عن الاستعادة وإعادة النظام للحالة السابقة!'));
                this.loadHistory();
            } else {
                this.showToast(res.message || 'فشلت عملية التراجع', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('Undo rollback error:', e);
            this.showToast('خطأ بالاتصال أثناء التراجع عن الاستعادة', true);
        });
    },


    fetchGeminiApi(actionQuery) {
        const base = (typeof AI_API_BASE !== 'undefined' && AI_API_BASE) ? AI_API_BASE : ((typeof API_BASE !== 'undefined' && API_BASE) ? API_BASE : '');
        const url = `${base}/backend/api_ai_exam.php?${actionQuery}&_t=${Date.now()}`;

        return fetch(url, {
            cache: 'no-store',
            headers: { 'X-Admin-Pass': this.pass || '' }
        })
        .then(r => {
            if (!r.ok) {
                return r.text().then(text => {
                    let msg = 'HTTP ' + r.status + ': ' + text.substring(0, 100);
                    try { const j = JSON.parse(text); msg = j.message || j.data?.message || msg; } catch (e) {}
                    throw new Error(msg);
                });
            }
            return r.json();
        });
    },

    loadGeminiStatus(force = false) {
        if (force) {
            this.geminiData = null;
            this.showLoading(true);
        } else {
            const hasCached = !!this.geminiData;
            if (hasCached) {
                this.renderGeminiUI(this.geminiData);
            } else {
                this.showLoading(true);
            }
        }

        this.fetchGeminiApi('action=gemini_status')
        .then(res => {
            this.showLoading(false);
            if (res.success && res.data) {
                this.geminiData = res.data;
                this.renderGeminiUI(res.data);
                if (force) {
                    this.showToast('تم تحديث بيانات المعالجة الذكية');
                }
            } else {
                this.showToast(res.message || 'فشل في تحميل حالة مفاتيح المعالجة الذكية', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('Error loading Gemini status:', e);
            this.showToast('خطأ بالاتصال أثناء جلب حالة المعالجة الذكية (' + (e.message || '') + ')', true);
        });
    },

    getGeminiStatusBadge(status) {
        if (status === 'active') {
            return '<span class="inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-lg bg-emerald-500/15 text-emerald-400 border border-emerald-500/25 whitespace-nowrap">نشط</span>';
        } else if (status === 'quota_exhausted') {
            return '<span class="inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-lg bg-amber-500/15 text-amber-400 border border-amber-500/25 whitespace-nowrap">تجاوز الكوتا (429)</span>';
        } else if (status === 'invalid') {
            return '<span class="inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-lg bg-red-500/15 text-red-400 border border-red-500/25 whitespace-nowrap">غير صالح</span>';
        }
        return '<span class="inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-lg bg-gray-500/15 text-gray-400 border border-gray-500/25 whitespace-nowrap">غير معروف</span>';
    },

    updateGeminiSummaryCounters() {
        if (!this.geminiKeysData) return;
        let active = 0, exhausted = 0, invalid = 0;
        this.geminiKeysData.forEach(k => {
            if (k.status === 'active') active++;
            else if (k.status === 'quota_exhausted') exhausted++;
            else if (k.status === 'invalid') invalid++;
        });
        if (this.geminiData && this.geminiData.summary) {
            this.geminiData.summary.active_keys = active;
            this.geminiData.summary.exhausted_keys = exhausted;
            this.geminiData.summary.invalid_keys = invalid;
            this.geminiData.summary.total_keys = this.geminiKeysData.length;
        }
        const actEl = document.getElementById('gemini-stat-active');
        if (actEl) actEl.innerText = active + ' / ' + this.geminiKeysData.length;
        const exhEl = document.getElementById('gemini-stat-exhausted');
        if (exhEl) exhEl.innerText = (exhausted + invalid);
    },

    renderGeminiUI(data) {
        if (!data) return;
        const summary = data.summary || {};
        this.geminiKeysData = data.keys || [];

        const reqEl = document.getElementById('gemini-stat-requests');
        if (reqEl) reqEl.innerText = (summary.total_requests_today || 0).toLocaleString();

        const tokEl = document.getElementById('gemini-stat-tokens');
        if (tokEl) tokEl.innerText = (summary.total_tokens_today || 0).toLocaleString();

        const actEl = document.getElementById('gemini-stat-active');
        if (actEl) actEl.innerText = (summary.active_keys || 0) + ' / ' + (summary.total_keys || 0);

        const exhEl = document.getElementById('gemini-stat-exhausted');
        if (exhEl) exhEl.innerText = ((summary.exhausted_keys || 0) + (summary.invalid_keys || 0));

        // Render Keys Grid
        const gridEl = document.getElementById('gemini-keys-grid');
        if (gridEl) {
            if (data.keys && data.keys.length > 0) {
                gridEl.innerHTML = data.keys.map(k => {
                    const statusBadge = this.getGeminiStatusBadge(k.status);

                    const rpdPct = Math.min(100, Math.round(((k.requests_today || 0) / (k.rpd_limit || 1500)) * 100));
                    let barColor = 'bg-emerald-500';
                    if (rpdPct >= 90) barColor = 'bg-red-500';
                    else if (rpdPct >= 75) barColor = 'bg-amber-500';

                    const latencyText = k.latency_ms ? (k.latency_ms + ' ms') : 'غير مختبر';

                    return `
                        <div id="gemini-key-card-${k.index}" class="glass p-4 sm:p-5 rounded-2xl border border-white/10 relative flex flex-col justify-between transition-all duration-300 hover:border-white/20 min-w-0 overflow-hidden shadow-lg shadow-black/20">
                            <div>
                                <div class="flex items-start justify-between gap-3 mb-2.5">
                                    <div class="min-w-0 flex-1">
                                        <h4 class="font-bold text-white text-sm sm:text-base leading-snug break-words" title="${this.escapeHtml(k.label)}">${this.escapeHtml(k.label)}</h4>
                                        <div class="inline-flex items-center gap-1.5 px-2 py-0.5 mt-1.5 rounded-lg bg-black/40 border border-white/5 max-w-full">
                                            <span id="gemini-key-display-${k.index}" class="text-[11px] sm:text-xs font-mono text-gray-300 select-all truncate" dir="ltr">${this.escapeHtml(k.key_masked || '')}</span>
                                            <div class="flex items-center gap-0.5 shrink-0" dir="ltr">
                                                <button onclick="AdminApp.toggleGeminiKeyMask(${k.index})" class="text-gray-400 hover:text-white p-1 rounded hover:bg-white/10 transition" title="إظهار / إخفاء المفتاح">
                                                    <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/></svg>
                                                </button>
                                                <button onclick="AdminApp.copyGeminiKey(${k.index})" class="text-gray-400 hover:text-white p-1 rounded hover:bg-white/10 transition" title="نسخ المفتاح">
                                                    <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"/></svg>
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                    <div id="gemini-key-status-${k.index}" class="shrink-0 pt-0.5">${statusBadge}</div>
                                </div>

                                <div class="mt-3.5 pt-2.5 border-t border-white/5">
                                    <div class="flex justify-between items-center text-xs text-gray-400 mb-1.5 gap-2">
                                        <span class="whitespace-nowrap font-medium">الطلبات اليوم</span>
                                        <span class="font-mono text-white whitespace-nowrap text-xs sm:text-sm font-semibold" dir="ltr">${k.requests_today} / ${k.rpd_limit} RPD</span>
                                    </div>
                                    <div class="w-full bg-black/50 h-2 rounded-full overflow-hidden border border-white/5">
                                        <div class="${barColor} h-full transition-all duration-500 rounded-full" style="width: ${rpdPct}%"></div>
                                    </div>
                                </div>
                            </div>

                            <div class="pt-3 border-t border-white/5 space-y-2.5">
                                <div class="flex justify-between items-center text-xs text-gray-400 min-w-0">
                                    <span class="inline-flex items-center gap-1.5 whitespace-nowrap">
                                        <span>الاستجابة:</span>
                                        <strong id="gemini-key-latency-${k.index}" class="font-mono text-emerald-400 font-bold" dir="ltr">${latencyText}</strong>
                                    </span>
                                    <span id="gemini-key-tested-${k.index}" class="text-[11px] font-mono text-gray-500 whitespace-nowrap" dir="ltr">${k.last_tested ? k.last_tested.split(' ')[1] : ''}</span>
                                </div>
                                <div class="grid grid-cols-3 gap-2 w-full pt-1">
                                    <button id="gemini-key-test-btn-${k.index}" onclick="AdminApp.testGeminiKeys(${k.index})" class="btn btn-secondary !min-h-0 !h-8 !py-0 !px-1.5 text-xs flex items-center justify-center gap-1 transition w-full whitespace-nowrap font-medium">
                                        <svg class="w-3.5 h-3.5 shrink-0 opacity-80" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 10V3L4 14h7v7l9-11h-7z"/></svg>
                                        <span>فحص</span>
                                    </button>
                                    <button onclick="AdminApp.openEditGeminiKeyModal(${k.index})" class="btn btn-secondary !min-h-0 !h-8 !py-0 !px-1.5 text-xs flex items-center justify-center gap-1 border-white/10 hover:border-white/30 text-white w-full whitespace-nowrap font-medium">
                                        <svg class="w-3.5 h-3.5 shrink-0 opacity-80" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
                                        <span>تعديل</span>
                                    </button>
                                    <button onclick="AdminApp.deleteGeminiKey(${k.index})" class="btn btn-danger !min-h-0 !h-8 !py-0 !px-1.5 text-xs flex items-center justify-center gap-1 w-full whitespace-nowrap font-medium" title="حذف المفتاح">
                                        <svg class="w-3.5 h-3.5 shrink-0 opacity-80" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                                        <span>حذف</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    `;
                }).join('');
            } else {
                gridEl.innerHTML = '<p class="text-gray-400 text-center py-4 col-span-3">لا توجد مفاتيح مسجلة</p>';
            }
        }

        // Render Logs Table
        const logsBody = document.getElementById('gemini-logs-body');
        if (logsBody) {
            if (data.recent_logs && data.recent_logs.length > 0) {
                logsBody.innerHTML = data.recent_logs.map(log => {
                    let statusTag = '<span class="text-emerald-400">200 OK</span>';
                    if (log.http_code === 429) {
                        statusTag = '<span class="text-amber-400">429 Exceeded</span>';
                    } else if (log.http_code >= 400) {
                        statusTag = `<span class="text-red-400">${log.http_code} Error</span>`;
                    }

                    const modelName = log.model || 'gemini-3.5-flash-lite';
                    return `
                        <tr class="hover:bg-white/5 transition">
                            <td class="p-1.5 sm:p-2 font-mono text-[11px] sm:text-xs text-gray-300 break-words">${this.escapeHtml(log.timestamp || '')}</td>
                            <td class="p-1.5 sm:p-2 font-mono text-[11px] sm:text-xs text-gray-400 break-all">${this.escapeHtml(log.key_masked || '')}</td>
                            <td class="p-1.5 sm:p-2"><span class="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] sm:text-[11px] font-mono bg-indigo-500/15 text-indigo-300 border border-indigo-500/25 break-all">${this.escapeHtml(modelName)}</span></td>
                            <td class="p-1.5 sm:p-2 font-mono text-white hidden sm:table-cell">${this.escapeHtml(String(log.num_questions || '-'))}</td>
                            <td class="p-1.5 sm:p-2 font-mono text-blue-300">${(log.total_tokens || 0).toLocaleString()}</td>
                            <td class="p-1.5 sm:p-2 font-mono text-gray-300 hidden sm:table-cell">${log.latency_ms || 0} ms</td>
                            <td class="p-1.5 sm:p-2 font-mono">${statusTag}</td>
                        </tr>
                    `;
                }).join('');
            } else {
                logsBody.innerHTML = '<tr><td colspan="7" class="p-4 text-center text-gray-500 font-sans">لا توجد سجلات طلبات حتى الآن</td></tr>';
            }
        }
    },

    testGeminiKeys(keyIndex) {
        const isSingleKey = (keyIndex !== undefined && keyIndex !== null && keyIndex >= 0);
        let query = 'action=test_keys';
        if (isSingleKey) {
            query += '&key_index=' + keyIndex;
        }

        const setKeyCardLoading = (idx, loading) => {
            const cardEl = document.getElementById('gemini-key-card-' + idx);
            const statusEl = document.getElementById('gemini-key-status-' + idx);
            const btnEl = document.getElementById('gemini-key-test-btn-' + idx);

            if (loading) {
                if (cardEl) {
                    cardEl.classList.add('border-blue-500/40', 'ring-1', 'ring-blue-500/20');
                }
                if (statusEl) {
                    statusEl.innerHTML = '<span class="px-2.5 py-1 text-xs rounded-lg bg-blue-500/10 text-blue-400 border border-blue-500/25 inline-flex items-center gap-1.5 animate-pulse"><svg class="animate-spin w-3 h-3 text-blue-400 shrink-0" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path></svg><span>جاري الفحص...</span></span>';
                }
                if (btnEl) {
                    btnEl.disabled = true;
                    btnEl.classList.add('opacity-60', 'cursor-not-allowed');
                    btnEl.innerHTML = '<svg class="animate-spin w-3 h-3 text-white shrink-0" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path></svg><span>فحص...</span>';
                }
            } else {
                if (cardEl) {
                    cardEl.classList.remove('border-blue-500/40', 'ring-1', 'ring-blue-500/20');
                }
                if (btnEl) {
                    btnEl.disabled = false;
                    btnEl.classList.remove('opacity-60', 'cursor-not-allowed');
                    btnEl.innerHTML = '<svg class="w-3.5 h-3.5 shrink-0 opacity-80" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 10V3L4 14h7v7l9-11h-7z"/></svg><span>فحص</span>';
                }
            }
        };

        const updateKeyCardResult = (item) => {
            if (!item || item.index === undefined) return;
            const idx = item.index;
            const statusEl = document.getElementById('gemini-key-status-' + idx);
            const latEl = document.getElementById('gemini-key-latency-' + idx);
            const testDateEl = document.getElementById('gemini-key-tested-' + idx);

            if (statusEl) {
                statusEl.innerHTML = this.getGeminiStatusBadge(item.status);
            }
            if (latEl) {
                latEl.innerText = item.latency_ms ? (item.latency_ms + ' ms') : '0 ms';
            }
            if (testDateEl && item.last_tested) {
                testDateEl.innerText = item.last_tested.split(' ')[1] || '';
            }

            // Update in-memory models
            if (this.geminiKeysData && this.geminiKeysData[idx]) {
                this.geminiKeysData[idx].status = item.status;
                this.geminiKeysData[idx].latency_ms = item.latency_ms;
                this.geminiKeysData[idx].last_tested = item.last_tested;
            }
            if (this.geminiData && this.geminiData.keys && this.geminiData.keys[idx]) {
                this.geminiData.keys[idx].status = item.status;
                this.geminiData.keys[idx].latency_ms = item.latency_ms;
                this.geminiData.keys[idx].last_tested = item.last_tested;
            }
        };

        const topTestBtn = document.getElementById('gemini-test-all-btn');

        if (isSingleKey) {
            // Target only the single card that was clicked - absolutely no full page loader
            setKeyCardLoading(keyIndex, true);
        } else {
            // Target all cards inline without global full-page overlay
            if (topTestBtn) {
                topTestBtn.disabled = true;
                topTestBtn.dataset.originalText = topTestBtn.innerHTML;
                topTestBtn.innerHTML = '<svg class="animate-spin w-3 h-3 text-white inline ml-1 shrink-0" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path></svg><span>جاري الاختبار...</span>';
            }
            if (this.geminiKeysData && this.geminiKeysData.length > 0) {
                this.geminiKeysData.forEach(k => setKeyCardLoading(k.index, true));
            }
        }

        this.fetchGeminiApi(query)
        .then(res => {
            this.showLoading(false);
            if (isSingleKey) {
                setKeyCardLoading(keyIndex, false);
            } else {
                if (topTestBtn) {
                    topTestBtn.disabled = false;
                    topTestBtn.innerHTML = topTestBtn.dataset.originalText || 'اختبار';
                }
                if (this.geminiKeysData && this.geminiKeysData.length > 0) {
                    this.geminiKeysData.forEach(k => setKeyCardLoading(k.index, false));
                }
            }

            if (res.success && res.data && Array.isArray(res.data.tested)) {
                res.data.tested.forEach(item => updateKeyCardResult(item));
                this.updateGeminiSummaryCounters();

                if (isSingleKey) {
                    const item = res.data.tested.find(t => t.index === keyIndex) || res.data.tested[0];
                    if (item) {
                        if (item.status === 'active') {
                            this.showToast(`المفتاح نشط وجاهز للاستخدام (${item.latency_ms || 0} ms)`);
                        } else if (item.status === 'quota_exhausted') {
                            this.showToast('المفتاح تجاوز حد الكوتا (429 Quota Exhausted)', true);
                        } else {
                            this.showToast(`المفتاح غير صالح أو ملغى (HTTP ${item.http_code || 400})`, true);
                        }
                    } else {
                        this.showToast('تم فحص المفتاح بنجاح');
                    }
                } else {
                    this.showToast('تم اختبار جميع مفاتيح المعالجة الذكية بنجاح');
                }
            } else {
                if (isSingleKey && this.geminiKeysData && this.geminiKeysData[keyIndex]) {
                    const statusEl = document.getElementById('gemini-key-status-' + keyIndex);
                    if (statusEl) statusEl.innerHTML = this.getGeminiStatusBadge(this.geminiKeysData[keyIndex].status);
                } else if (this.geminiKeysData && this.geminiKeysData.length > 0) {
                    this.geminiKeysData.forEach(k => {
                        const statusEl = document.getElementById('gemini-key-status-' + k.index);
                        if (statusEl) statusEl.innerHTML = this.getGeminiStatusBadge(k.status);
                    });
                }
                this.showToast(res.message || res.data?.message || 'فشل اختبار المفاتيح', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            if (isSingleKey) {
                setKeyCardLoading(keyIndex, false);
                if (this.geminiKeysData && this.geminiKeysData[keyIndex]) {
                    const statusEl = document.getElementById('gemini-key-status-' + keyIndex);
                    if (statusEl) statusEl.innerHTML = this.getGeminiStatusBadge(this.geminiKeysData[keyIndex].status);
                }
            } else {
                if (topTestBtn) {
                    topTestBtn.disabled = false;
                    topTestBtn.innerHTML = topTestBtn.dataset.originalText || 'اختبار';
                }
                if (this.geminiKeysData && this.geminiKeysData.length > 0) {
                    this.geminiKeysData.forEach(k => {
                        setKeyCardLoading(k.index, false);
                        const statusEl = document.getElementById('gemini-key-status-' + k.index);
                        if (statusEl) statusEl.innerHTML = this.getGeminiStatusBadge(k.status);
                    });
                }
            }
            console.error('Error testing Gemini keys:', e);
            this.showToast('خطأ بالاتصال أثناء اختبار المفاتيح (' + (e.message || '') + ')', true);
        });
    },

    openAddGeminiKeyModal() {
        const titleEl = document.getElementById('gemini-key-modal-title');
        if (titleEl) titleEl.innerText = 'إضافة مفتاح معالجة ذكية جديد';

        document.getElementById('gemini-key-index').value = '-1';
        document.getElementById('gemini-key-id').value = '';
        document.getElementById('gemini-key-label').value = '';
        const keyInput = document.getElementById('gemini-key-val');
        if (keyInput) {
            keyInput.value = '';
            keyInput.placeholder = 'AIzaSy... أو AQ...';
        }

        const saveBtn = document.getElementById('gemini-key-save-btn');
        if (saveBtn) saveBtn.innerText = 'حفظ واختبار المفتاح';

        this.openModal('gemini-key-modal');
    },

    openEditGeminiKeyModal(index) {
        if (!this.geminiKeysData || !this.geminiKeysData[index]) {
            this.showToast('تعذر العثور على بيانات المفتاح', true);
            return;
        }
        const k = this.geminiKeysData[index];

        const titleEl = document.getElementById('gemini-key-modal-title');
        if (titleEl) titleEl.innerText = 'تعديل: ' + (k.label || 'مفتاح المعالجة الذكية');

        document.getElementById('gemini-key-index').value = index;
        document.getElementById('gemini-key-id').value = k.id || '';
        document.getElementById('gemini-key-label').value = k.label || '';
        const keyInput = document.getElementById('gemini-key-val');
        if (keyInput) {
            keyInput.value = '';
            keyInput.placeholder = k.key_masked ? `المفتاح الحالي: ${k.key_masked} (اتركه فارغاً للإبقاء عليه)` : 'أدخل رمز المفتاح (AIzaSy...)';
        }

        const saveBtn = document.getElementById('gemini-key-save-btn');
        if (saveBtn) saveBtn.innerText = 'حفظ التعديلات';

        this.openModal('gemini-key-modal');
    },

    saveGeminiKey() {
        const index = parseInt(document.getElementById('gemini-key-index').value, 10);
        const id = document.getElementById('gemini-key-id').value.trim();
        const label = document.getElementById('gemini-key-label').value.trim();
        const key = document.getElementById('gemini-key-val').value.trim();

        const isAdd = (index === -1);
        if (isAdd && !key) {
            this.showToast('يرجى إدخال رمز المفتاح API Key', true);
            return;
        }

        if (key && key.length < 15) {
            this.showToast('رمز المفتاح قصير جداً وغير صالح', true);
            return;
        }

        const actionName = isAdd ? 'add_gemini_key' : 'edit_gemini_key';
        const payload = {
            password: this.pass,
            label: label,
            key: key
        };

        if (!isAdd) {
            payload.index = index;
            payload.id = id;
        }

        this.showLoading(true);
        const apiBase = (typeof AI_API_BASE !== 'undefined' && AI_API_BASE) ? AI_API_BASE : ((typeof API_BASE !== 'undefined' && API_BASE) ? API_BASE : '');
        fetch(`${apiBase}/backend/api_ai_exam.php?action=${actionName}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Admin-Pass': this.pass || ''
            },
            body: JSON.stringify(payload)
        })
        .then(async r => {
            const json = await r.json().catch(() => null);
            if (!r.ok && !json) throw new Error(`HTTP ${r.status}`);
            return json;
        })
        .then(res => {
            this.showLoading(false);
            const msg = res?.data?.message || res?.message;
            if (res && res.success) {
                this.showToast(msg || 'تم حفظ المفتاح بنجاح!');
                this.closeModal('gemini-key-modal');
                this.loadGeminiStatus();
            } else {
                this.showToast(msg || 'فشل حفظ المفتاح', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('saveGeminiKey error:', e);
            this.showToast('خطأ بالاتصال أثناء حفظ المفتاح: ' + (e.message || ''), true);
        });
    },

    deleteGeminiKey(index) {
        if (!this.geminiKeysData || !this.geminiKeysData[index]) return;
        const k = this.geminiKeysData[index];

        if (this.geminiKeysData.length <= 1) {
            this.showToast('لا يمكن حذف المفتاح الأخير! يجب الإبقاء على مفتاح واحد على الأقل.', true);
            return;
        }

        if (!confirm(`هل أنت متأكد من حذف ${k.label} (${k.key_masked})؟`)) {
            return;
        }

        this.showLoading(true);
        const apiBase = (typeof AI_API_BASE !== 'undefined' && AI_API_BASE) ? AI_API_BASE : ((typeof API_BASE !== 'undefined' && API_BASE) ? API_BASE : '');
        fetch(apiBase + '/backend/api_ai_exam.php?action=delete_gemini_key', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Admin-Pass': this.pass || ''
            },
            body: JSON.stringify({
                password: this.pass,
                index: index,
                id: k.id || ''
            })
        })
        .then(async r => {
            const json = await r.json().catch(() => null);
            if (!r.ok && !json) throw new Error(`HTTP ${r.status}`);
            return json;
        })
        .then(res => {
            this.showLoading(false);
            const msg = res?.data?.message || res?.message;
            if (res && res.success) {
                this.showToast(msg || 'تم حذف المفتاح بنجاح');
                this.loadGeminiStatus();
            } else {
                this.showToast(msg || 'فشل حذف المفتاح', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('deleteGeminiKey error:', e);
            this.showToast('خطأ بالاتصال أثناء حذف المفتاح: ' + (e.message || ''), true);
        });
    },

    toggleGeminiKeyMask(index) {
        if (!this.geminiKeysData || !this.geminiKeysData[index]) return;
        const k = this.geminiKeysData[index];
        const displayEl = document.getElementById(`gemini-key-display-${index}`);
        if (!displayEl) return;

        if (displayEl.innerText === k.key_masked) {
            displayEl.innerText = k.key_raw || k.key_masked;
            displayEl.classList.add('text-blue-300', 'font-bold');
            displayEl.classList.remove('text-gray-300');
        } else {
            displayEl.innerText = k.key_masked;
            displayEl.classList.remove('text-blue-300', 'font-bold');
            displayEl.classList.add('text-gray-300');
        }
    },

    copyGeminiKey(index) {
        if (!this.geminiKeysData || !this.geminiKeysData[index]) return;
        const k = this.geminiKeysData[index];
        const raw = k.key_raw || '';
        if (raw) {
            this.copyToClipboard(raw, 'تم نسخ مفتاح API للحافظة!');
        } else {
            this.showToast('رمز المفتاح غير متاح للنسخ', true);
        }
    },

    loadQuizzes() {
        const hasCached = Array.isArray(this.quizzesData) && this.quizzesData.length > 0;
        if (hasCached) {
            this.renderQuizzesTable(this.quizzesData);
        } else {
            this.showLoading(true);
        }

        this.loadTrashedQuizzesCount();
        this.loadAdminPollsCount();

        let params = new URLSearchParams({ action: 'list_quizzes', include_hidden: '1' });
        if (this.pass) params.append('password', this.pass);

        fetch(API_BASE + '/backend/api_ai_exam.php?' + params.toString(), {
            headers: { 'X-Admin-Pass': this.pass || '' }
        })
        .then(async r => {
            const text = await r.text();
            if (!r.ok) {
                let msg = `HTTP ${r.status}: ${r.statusText}`;
                try { const errJson = JSON.parse(text); msg = errJson.message || errJson.data?.message || msg; } catch (e) {}
                throw new Error(msg);
            }
            return text;
        })
        .then(text => {
            if (!hasCached) this.showLoading(false);
            if (!text || text.trim() === '') {
                console.error('Empty response from API');
                this.showToast('الخادم لم يرد بأي بيانات - تحقق من سجلات الخادم', true);
                return;
            }
            try {
                const res = JSON.parse(text);
                if (res.success && Array.isArray(res.data)) {
                    this.quizzesData = res.data;
                    this.filterQuizzesTable();
                } else {
                    this.showToast(res.message || 'فشل تحميل الاختبارات', true);
                }
            } catch (parseErr) {
                console.error('JSON Parse Error:', parseErr);
                this.showToast('خطأ في تحليل البيانات: ' + text.substring(0, 100), true);
            }
        })
        .catch(e => {
            if (!hasCached) this.showLoading(false);
            console.error('Error loading quizzes:', e);
            this.showToast((hasCached ? 'تعذر تحديث الاختبارات: ' : 'خطأ في الاتصال بالخادم: ') + e.message, true);
        });
    },

    matchesFocusCohort(item) {
        if (!this.focusMode || !this.focusMode.enabled) return true;
        if (!item) return true;
        if (item.specialty && item.specialty !== this.focusMode.specialty) return false;
        const fYear = String(this.focusMode.year);
        if (item.year !== null && item.year !== undefined && item.year !== '') {
            const iYear = (item.specialty === 'pre-med' && (item.year === 0 || item.year === '0')) ? '1' : String(item.year);
            if (iYear !== fYear) return false;
        }
        if (item.semester !== null && item.semester !== undefined && item.semester !== '' && String(item.semester) !== String(this.focusMode.semester)) return false;
        return true;
    },

    renderQuizzesTable(list) {
        let displayList = (list || []).filter(q => {
            if (!q || !q.id || q.id === 'exam_generation_limits') return false;
            if (!q.id.startsWith('quiz_') && (!q.num_questions || q.num_questions <= 0)) return false;
            return this.matchesFocusCohort(q);
        });
        const tbody = document.getElementById('quizzes-table-body');
        const mobileCards = document.getElementById('quizzes-mobile-cards');
        const countSpan = document.getElementById('quizzes-count');

        if (countSpan) countSpan.innerText = displayList.length;

        if (displayList.length === 0) {
            if (tbody) tbody.innerHTML = '<tr><td colspan="8" class="p-8 text-center text-gray-400">لا توجد اختبارات محفوظة حالياً في هذا النطاق.</td></tr>';
            if (mobileCards) mobileCards.innerHTML = '<div class="p-8 text-center text-xs text-gray-400">لا توجد اختبارات محفوظة حالياً في هذا النطاق.</div>';
            return;
        }

        const canDeleteQuiz = !!(this.permissions && (this.permissions.delete_subject || this.permissions.manage_passwords || this.permissions.edit_basic_subject));
        let html = '';
        let cardsHtml = '';
        displayList.forEach(q => {
            let rawChap = (q.chapter_name || '').replace(/^[📌📁\s\-\-]+/, '').trim();
            if (!rawChap || rawChap === 'عام' || rawChap === 'المحاضرة العامة' || rawChap === 'شابتر متكامل') {
                rawChap = 'ملف المحاضرة';
            }

            let chapList = [];
            if (rawChap.includes(' + ')) {
                chapList = rawChap.split(/\s+\+\s+/).map(s => s.trim()).filter(Boolean);
            } else if (rawChap.includes('\n')) {
                chapList = rawChap.split(/\n+/).map(s => s.trim()).filter(Boolean);
            } else if (rawChap.includes(' • ') || rawChap.includes(' | ')) {
                chapList = rawChap.split(/\s+[•|]\s+/).map(s => s.trim()).filter(Boolean);
            } else {
                chapList = [rawChap.trim()];
            }
            if (chapList.length === 0) chapList = ['ملف المحاضرة'];

            let chaptersDropdownHTML = '';
            if (chapList.length === 1) {
                chaptersDropdownHTML = `
                    <div class="text-gray-300 font-medium break-words leading-snug">
                        ${this.escapeHtml(chapList[0])}
                    </div>
                `;
            } else {
                chaptersDropdownHTML = `
                    <details class="group text-xs select-none min-w-0" onclick="event.stopPropagation()">
                        <summary class="list-none flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg bg-black/40 border border-white/10 text-emerald-400 font-medium cursor-pointer hover:border-emerald-500/40 hover:bg-emerald-500/5 transition">
                            <span class="whitespace-nowrap">الشابترات (${chapList.length})</span>
                            <span class="text-[10px] text-gray-400 group-open:rotate-180 transition-transform">▼</span>
                        </summary>
                        <div class="mt-1.5 p-2 bg-black/60 border border-white/10 rounded-lg max-h-40 overflow-y-auto space-y-1">
                            ${chapList.map(c => `
                                <div class="text-[11px] text-gray-200 py-1 border-b border-white/5 last:border-0 flex items-start gap-1.5">
                                    <span class="text-emerald-400 font-bold shrink-0">•</span>
                                    <span class="break-words min-w-0 flex-1 leading-snug">${this.escapeHtml(c)}</span>
                                </div>
                            `).join('')}
                        </div>
                    </details>
                `;
            }

            const scopeParts = [];
            if (q.specialty) scopeParts.push(q.specialty === 'dentistry' ? 'طب الأسنان' : (q.specialty === 'medicine' ? 'الطب البشري' : (q.specialty === 'pre-med' ? 'السنة التحضيرية' : q.specialty)));
            if (q.year !== null && q.year !== undefined && q.year !== '') scopeParts.push(`سنة ${q.specialty === 'pre-med' ? 1 : q.year}`);
            if (q.semester !== null && q.semester !== undefined && q.semester !== '') scopeParts.push(`فصل ${q.semester}`);
            const scopeLabel = scopeParts.length > 0 ? scopeParts.join(' | ') : 'غير محدد';

            const isHidden = !!(q.is_hidden || q.hidden);
            const statusBadge = isHidden
                ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium bg-amber-500/10 text-amber-400 border border-amber-500/20"><span class="w-1.5 h-1.5 rounded-full bg-amber-400"></span>مخفي</span>`
                : `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"><span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>مرئي</span>`;

            const hideShowBtn = isHidden
                ? `<button onclick="AdminApp.toggleQuizVisibility('${q.id}', false)" class="btn btn-secondary !min-h-0 !h-8 !py-0 !px-2 text-xs font-medium text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10 flex items-center gap-1" title="إظهار الاختبار للطلاب"><svg class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/></svg><span>إظهار</span></button>`
                : `<button onclick="AdminApp.toggleQuizVisibility('${q.id}', true)" class="btn btn-secondary !min-h-0 !h-8 !py-0 !px-2 text-xs font-medium text-amber-400 border-amber-500/30 hover:bg-amber-500/10 flex items-center gap-1" title="إخفاء الاختبار عن الطلاب"><svg class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18"/></svg><span>إخفاء</span></button>`;

            const mobileHideShowBtn = isHidden
                ? `<button onclick="AdminApp.toggleQuizVisibility('${q.id}', false)" class="btn btn-secondary !min-h-0 !h-8 !py-0 !px-1.5 text-xs text-emerald-400 border-emerald-500/30 flex items-center justify-center gap-1 w-full font-medium"><span>إظهار</span></button>`
                : `<button onclick="AdminApp.toggleQuizVisibility('${q.id}', true)" class="btn btn-secondary !min-h-0 !h-8 !py-0 !px-1.5 text-xs text-amber-400 border-amber-500/30 flex items-center justify-center gap-1 w-full font-medium"><span>إخفاء</span></button>`;

            html += `
                <tr class="hover:bg-white/5 transition ${isHidden ? 'bg-amber-500/[0.02]' : ''}">
                    <td class="p-2.5 font-semibold text-white break-words leading-snug">${this.escapeHtml(q.quiz_name)}</td>
                    <td class="p-2.5 text-gray-300 break-words leading-snug">${this.escapeHtml(q.subject_name || 'مادة دراسية')}</td>
                    <td class="p-2.5">${chaptersDropdownHTML}</td>
                    <td class="p-2.5 text-center text-xs text-gray-300">${this.escapeHtml(scopeLabel)}</td>
                    <td class="p-2.5 text-center font-bold text-gray-300">${q.num_questions}</td>
                    <td class="p-2.5 text-center">${statusBadge}</td>
                    <td class="p-2.5 text-center text-xs text-gray-400 font-mono">${q.created_at || 'N/A'}</td>
                    <td class="p-2.5 text-center">
                        <div class="flex flex-wrap items-center justify-center gap-1">
                            <button onclick="AdminApp.takeQuiz('${q.id}')" class="btn btn-primary !min-h-0 !h-8 !py-0 !px-2.5 text-xs font-semibold flex items-center gap-1 bg-emerald-600/30 hover:bg-emerald-600/50 text-emerald-300 border border-emerald-500/40 shadow-sm" title="خوض / تجربة الاختبار الآن">
                                <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>
                                <span>بدء</span>
                            </button>
                            <button onclick="AdminApp.exportQuizBooklet('${q.id}')" class="btn btn-secondary !min-h-0 !h-8 !py-0 !px-2 text-xs font-medium flex items-center gap-1 text-sky-400 border-sky-500/30 hover:bg-sky-500/10" title="تصدير الاختبار (PDF / طباعة)">
                                <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                                <span>تصدير</span>
                            </button>
                            <button onclick="AdminApp.openRenameQuizModal('${q.id}')" class="btn btn-secondary !min-h-0 !h-8 !py-0 !px-2 text-xs font-medium flex items-center gap-1" title="تعديل اسم الاختبار">
                                <svg class="w-3.5 h-3.5 shrink-0 opacity-80" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
                                <span>تعديل الاسم</span>
                            </button>
                            ${hideShowBtn}
                            ${canDeleteQuiz ? `
                            <button onclick="AdminApp.deleteQuiz('${q.id}')" class="btn btn-danger !min-h-0 !h-8 !py-0 !px-2 text-xs font-medium flex items-center gap-1" title="نقل إلى سلة المحذوفات">
                                <svg class="w-3.5 h-3.5 shrink-0 opacity-80" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                                <span>حذف</span>
                            </button>
                            ` : ''}
                        </div>
                    </td>
                </tr>
            `;

            cardsHtml += `
                <div class="bg-black/30 border ${isHidden ? 'border-amber-500/30' : 'border-white/10'} rounded-xl p-3 space-y-2 max-w-full overflow-hidden">
                    <div class="flex items-start justify-between gap-2">
                        <h5 class="text-white font-semibold text-sm leading-snug break-words min-w-0 flex-1">${this.escapeHtml(q.quiz_name)}</h5>
                        <div class="flex items-center gap-1.5 shrink-0">
                            ${statusBadge}
                            <span class="text-[11px] font-mono font-bold bg-primary/10 text-accent px-2 py-0.5 rounded-lg">${q.num_questions} س</span>
                        </div>
                    </div>
                    <div class="flex flex-wrap items-center gap-1.5 text-xs text-gray-400">
                        <span class="text-gray-300">${this.escapeHtml(q.subject_name || 'مادة دراسية')}</span>
                        <span>•</span>
                        <span class="text-gray-400">${this.escapeHtml(scopeLabel)}</span>
                    </div>
                    <div class="pt-1 text-xs">
                        ${chapList.length === 1
                            ? `<div class="break-words text-gray-300 leading-snug"><span class="text-gray-500">الشابتر: </span>${this.escapeHtml(chapList[0])}</div>`
                            : `<details class="group select-none" onclick="event.stopPropagation()">
                                <summary class="cursor-pointer text-emerald-400 flex items-center justify-between gap-1 py-1 px-2 rounded bg-white/5 border border-white/5">
                                    <span>الشابترات المشمولة (${chapList.length})</span>
                                    <span class="text-[10px] text-gray-400 group-open:rotate-180 transition-transform">▼</span>
                                </summary>
                                <div class="mt-1 space-y-1 p-2 bg-black/40 rounded-lg border border-white/10 max-h-40 overflow-y-auto">
                                    ${chapList.map(c => `<div class="text-[11px] text-gray-200 flex items-start gap-1.5 py-0.5 border-b border-white/5 last:border-0"><span class="text-emerald-400 font-bold">•</span><span class="break-words min-w-0 flex-1">${this.escapeHtml(c)}</span></div>`).join('')}
                                </div>
                               </details>`
                        }
                    </div>
                    <div class="pt-2 border-t border-white/5 space-y-2">
                        <div class="flex items-center justify-between text-xs">
                            <span class="text-gray-500 font-mono text-[11px]">${q.created_at || ''}</span>
                            <button onclick="AdminApp.takeQuiz('${q.id}')" class="btn btn-primary !min-h-0 !h-8 !py-0 !px-3 font-semibold flex items-center gap-1.5 bg-emerald-600/30 hover:bg-emerald-600/50 text-emerald-300 border border-emerald-500/40 text-xs shadow-sm">
                                <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>
                                <span>بدء الاختبار</span>
                            </button>
                        </div>
                        <div class="grid grid-cols-${canDeleteQuiz ? '4' : '3'} gap-1.5 w-full">
                            <button onclick="AdminApp.exportQuizBooklet('${q.id}')" class="btn btn-secondary !min-h-0 !h-8 !py-0 !px-1 text-xs text-sky-400 border-sky-500/25 flex items-center justify-center gap-1 w-full font-medium" title="تصدير">
                                <svg class="w-3 h-3 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                                <span>تصدير</span>
                            </button>
                            <button onclick="AdminApp.openRenameQuizModal('${q.id}')" class="btn btn-secondary !min-h-0 !h-8 !py-0 !px-1 text-xs flex items-center justify-center gap-1 w-full font-medium" title="تعديل الاسم">
                                <span>تعديل</span>
                            </button>
                            ${mobileHideShowBtn}
                            ${canDeleteQuiz ? `<button onclick="AdminApp.deleteQuiz('${q.id}')" class="btn btn-danger !min-h-0 !h-8 !py-0 !px-1 text-xs flex items-center justify-center gap-1 w-full font-medium">حذف</button>` : ''}
                        </div>
                    </div>
                </div>
            `;
        });

        if (tbody) tbody.innerHTML = html;
        if (mobileCards) mobileCards.innerHTML = cardsHtml;
    },

    filterQuizzesTable() {
        const input = document.getElementById('quizzes-search-input');
        const visibilityFilter = document.getElementById('quizzes-visibility-filter')?.value || 'all';
        if (!this.quizzesData) return;

        const rawQuery = input ? input.value.trim() : '';
        const query = rawQuery ? this.normalizeArabic(rawQuery) : '';

        const filtered = this.quizzesData.filter(q => {
            const isHidden = !!(q.is_hidden || q.hidden);
            if (visibilityFilter === 'visible' && isHidden) return false;
            if (visibilityFilter === 'hidden' && !isHidden) return false;

            if (!query) return true;

            const nameNorm = this.normalizeArabic(q.quiz_name);
            const chapNorm = this.normalizeArabic(q.chapter_name);
            const subjNorm = this.normalizeArabic(q.subject_name);
            return nameNorm.includes(query) || chapNorm.includes(query) || subjNorm.includes(query);
        });

        this.renderQuizzesTable(filtered);
    },

    async toggleQuizVisibility(quizId, shouldHide) {
        const quiz = (this.quizzesData || []).find(q => q.id === quizId);
        const quizName = quiz ? quiz.quiz_name : 'هذا الاختبار';
        const actionLabel = shouldHide ? 'إخفاء' : 'إظهار';

        this.showLoading(true);
        try {
            const res = await fetch(API_BASE + '/backend/api_ai_exam.php?action=toggle_hide_quiz', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Admin-Pass': this.pass || ''
                },
                body: JSON.stringify({
                    id: quizId,
                    is_hidden: shouldHide,
                    password: this.pass
                })
            });

            const data = await res.json();
            this.showLoading(false);

            if (data && data.success) {
                const serverQuiz = data.data?.quiz || data.quiz;
                const newHidden = serverQuiz?.is_hidden !== undefined ? serverQuiz.is_hidden : shouldHide;
                if (quiz) {
                    quiz.is_hidden = newHidden;
                    quiz.hidden = newHidden;
                }
                this.showToast(newHidden ? `تم إخفاء الاختبار "${quizName}" بنجاح` : `تم إظهار الاختبار "${quizName}" للطلاب بنجاح`);
                this.filterQuizzesTable();
            } else {
                this.showToast(data?.message || data?.data?.message || `فشل ${actionLabel} الاختبار`, true);
            }
        } catch (err) {
            this.showLoading(false);
            console.error(`Error toggling quiz visibility:`, err);
            this.showToast(`خطأ في الاتصال أثناء ${actionLabel} الاختبار: ${err.message}`, true);
        }
    },

    openRenameQuizModal(quizId) {
        const quiz = (this.quizzesData || []).find(q => q.id === quizId);
        if (!quiz) {
            this.showToast('لم يتم العثور على بيانات الاختبار', true);
            return;
        }
        const idInput = document.getElementById('rename-quiz-id');
        const oldNameDiv = document.getElementById('rename-quiz-old-name');
        const newNameInput = document.getElementById('rename-quiz-new-name');

        if (idInput) idInput.value = quiz.id;
        if (oldNameDiv) oldNameDiv.innerText = quiz.quiz_name || 'بدون اسم';
        if (newNameInput) {
            newNameInput.value = quiz.quiz_name || '';
            setTimeout(() => {
                newNameInput.focus();
                newNameInput.select();
            }, 100);
        }
        this.openModal('rename-quiz-modal');
    },

    async submitRenameQuiz() {
        const idInput = document.getElementById('rename-quiz-id');
        const newNameInput = document.getElementById('rename-quiz-new-name');
        const saveBtn = document.getElementById('rename-quiz-save-btn');

        if (!idInput || !newNameInput) return;
        const quizId = idInput.value.trim();
        const newName = newNameInput.value.trim();

        if (!quizId) {
            this.showToast('معرف الاختبار غير صالح', true);
            return;
        }
        if (!newName) {
            this.showToast('يرجى إدخال اسم الاختبار الجديد', true);
            newNameInput.focus();
            return;
        }

        if (saveBtn) {
            saveBtn.disabled = true;
            saveBtn.innerText = 'جاري الحفظ...';
        }

        try {
            const res = await fetch(API_BASE + '/backend/api_ai_exam.php?action=rename_quiz', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    password: this.pass,
                    id: quizId,
                    quiz_name: newName
                })
            });

            const data = await res.json();
            if (data && data.success) {
                this.showToast('تم تعديل اسم الاختبار بنجاح');
                if (Array.isArray(this.quizzesData)) {
                    const target = this.quizzesData.find(q => q.id === quizId);
                    if (target) target.quiz_name = newName;
                    this.filterQuizzesTable();
                }
                this.closeModal('rename-quiz-modal');
            } else {
                this.showToast(data?.message || data?.data?.message || 'فشل تعديل اسم الاختبار', true);
            }
        } catch (err) {
            console.error('Error renaming quiz:', err);
            this.showToast('حدث خطأ أثناء تعديل اسم الاختبار', true);
        } finally {
            if (saveBtn) {
                saveBtn.disabled = false;
                saveBtn.innerText = 'حفظ التعديل';
            }
        }
    },

    deleteQuiz(quizId) {
        if (!this.permissions?.delete_subject && !this.permissions?.manage_passwords && !this.permissions?.edit_basic_subject) {
            this.showToast('غير مصرح لك بحذف الاختبارات', true);
            return;
        }

        const quiz = (this.quizzesData || []).find(q => q.id === quizId);
        const quizName = quiz ? quiz.quiz_name : 'هذا الاختبار';
        if (!confirm(`هل أنت متأكد من نقل الاختبار "${quizName}" إلى سلة المحذوفات؟\nسيتم حفظه في لوحة التحكم لمدة 30 يوماً قبل الحذف التلقائي، ويمكنك استعادته في أي وقت.`)) {
            return;
        }

        this.showLoading(true);
        fetch(API_BASE + '/backend/api_ai_exam.php?action=delete_quiz', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: quizId, password: this.pass })
        })
        .then(async r => {
            const payload = await r.json().catch(() => null);
            if (!r.ok) throw new Error(payload?.message || payload?.data || `HTTP ${r.status}`);
            return payload;
        })
        .then(res => {
            this.showLoading(false);
            if (res.success) {
                this.showToast(`تم نقل الاختبار "${quizName}" إلى سلة المحذوفات بنجاح`);
                this.loadQuizzes();
                this.loadTrashedQuizzesCount();
        this.loadAdminPollsCount();
            } else {
                this.showToast(res.message || 'فشل نقل الاختبار إلى سلة المحذوفات', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('Error deleting quiz:', e);
            this.showToast('خطأ في حذف الاختبار: ' + e.message, true);
        });
    },

    // ==========================================
    // QUIZ TRASH (RECYCLE BIN - 30 DAYS RETENTION)
    // ==========================================

    quizSubTab: 'active',
    trashedQuizzesData: [],

    switchQuizSubTab(tab) {
        this.quizSubTab = tab;
        const btnActive = document.getElementById('btn-quiz-subtab-active');
        const btnTrash = document.getElementById('btn-quiz-subtab-trash');
        const btnPolls = document.getElementById('btn-quiz-subtab-polls');
        const activeContainer = document.getElementById('quizzes-active-container');
        const trashContainer = document.getElementById('quizzes-trash-container');
        const pollsContainer = document.getElementById('quizzes-polls-container');

        // Reset all buttons
        if (btnActive) btnActive.className = 'text-xs px-3 py-1.5 rounded-lg transition font-medium text-gray-400 hover:text-white flex items-center gap-1.5 shrink-0';
        if (btnTrash) btnTrash.className = 'text-xs px-3 py-1.5 rounded-lg transition font-medium text-gray-400 hover:text-white flex items-center gap-1.5 shrink-0';
        if (btnPolls) btnPolls.className = 'text-xs px-3 py-1.5 rounded-lg transition font-medium text-gray-400 hover:text-white flex items-center gap-1.5 shrink-0';

        // Hide all containers
        if (activeContainer) activeContainer.classList.add('hidden');
        if (trashContainer) trashContainer.classList.add('hidden');
        if (pollsContainer) pollsContainer.classList.add('hidden');

        if (tab === 'trash') {
            if (btnTrash) btnTrash.className = 'text-xs px-3 py-1.5 rounded-lg transition font-medium bg-rose-500/20 text-rose-300 border border-rose-500/30 flex items-center gap-1.5 shrink-0';
            if (trashContainer) trashContainer.classList.remove('hidden');
            this.loadTrashedQuizzes();
        } else if (tab === 'polls') {
            if (btnPolls) btnPolls.className = 'text-xs px-3 py-1.5 rounded-lg transition font-medium bg-white/10 text-gray-200 border border-white/20 flex items-center gap-1.5 shrink-0';
            if (pollsContainer) pollsContainer.classList.remove('hidden');
            this.loadAdminPolls();
        } else {
            if (btnActive) btnActive.className = 'text-xs px-3 py-1.5 rounded-lg transition font-medium bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center gap-1.5 shrink-0';
            if (activeContainer) activeContainer.classList.remove('hidden');
            if (Array.isArray(this.quizzesData) && this.quizzesData.length > 0) {
                this.filterQuizzesTable();
            } else {
                this.loadQuizzes();
            }
        }
    },

    updateAdminPollsBadge() {
        const countBadge = document.getElementById('quizzes-polls-count');
        if (!countBadge || !Array.isArray(this.adminPollsData)) return;
        const scopedCount = this.adminPollsData.filter(p => this.matchesFocusCohort(p)).length;
        countBadge.innerText = scopedCount;
    },

    loadAdminPollsCount() {
        let params = new URLSearchParams({ action: 'get_all_polls' });
        if (this.pass) params.append('pass', this.pass);

        fetch(API_BASE + '/polls_api.php?' + params.toString(), {
            headers: { 'X-Admin-Pass': this.pass || '' }
        })
        .then(r => r.ok ? r.json() : null)
        .then(res => {
            if (res && res.success && Array.isArray(res.data)) {
                this.adminPollsData = res.data;
                this.updateAdminPollsBadge();
            }
        })
        .catch(() => {});
    },

    adminPollsData: [],

    loadAdminPolls() {
        this.showLoading(true);
        let params = new URLSearchParams({ action: 'get_all_polls' });
        if (this.pass) params.append('pass', this.pass);

        fetch(API_BASE + '/polls_api.php?' + params.toString(), {
            headers: { 'X-Admin-Pass': this.pass || '' }
        })
        .then(async r => {
            const payload = await r.json().catch(() => null);
            if (!r.ok) throw new Error(payload?.error || `HTTP ${r.status}: ${r.statusText}`);
            return payload;
        })
        .then(res => {
            this.showLoading(false);
            if (res && res.success && Array.isArray(res.data)) {
                this.adminPollsData = res.data;
                this.updateAdminPollsBadge();
                this.renderAdminPollsTable(res.data);
            } else {
                this.showToast(res && res.error ? res.error : 'تعذر تحميل استطلاعات الرأي', true);
            }
        })
        .catch(err => {
            this.showLoading(false);
            this.showToast(err.message || 'فشل الاتصال بخادم الاستطلاعات', true);
            console.error('loadAdminPolls error:', err);
        });
    },

    renderAdminPollsTable(polls) {
        const tbody = document.getElementById('quizzes-polls-table-body');
        const mobileContainer = document.getElementById('quizzes-polls-mobile-cards');
        if (!tbody || !mobileContainer) return;

        const scopedPolls = (Array.isArray(polls) ? polls : []).filter(p => {
            if (!p) return false;
            if (p.specialty === 'all' || !p.year) return true;
            return this.matchesFocusCohort(p);
        });

        const countBadge = document.getElementById('quizzes-polls-count');
        if (countBadge) countBadge.innerText = scopedPolls.length;

        if (scopedPolls.length === 0) {
            tbody.innerHTML = '<tr><td colspan="6" class="p-6 text-center text-gray-400">لا توجد استطلاعات رأي مسجلة في هذا النطاق.</td></tr>';
            mobileContainer.innerHTML = '<p class="p-6 text-center text-xs text-gray-400">لا توجد استطلاعات رأي مسجلة في هذا النطاق.</p>';
            return;
        }

        const esc = (s) => this.escapeHtml(s || '');

        const formatCohort = (spec, y, s) => {
            const specMap = { dentistry: 'طب الأسنان', medicine: 'الطب البشري', 'pre-med': 'مسار صحي' };
            if (spec === 'all' || (!y && !s)) return 'كافة الدفعات (عام)';
            const sName = specMap[spec] || spec;
            const yearLabel = spec === 'pre-med' ? 1 : y;
            return `${sName} - س${yearLabel} ف${s}`;
        };

        const getStatusBadge = (status, expiresAt) => {
            const isExpired = expiresAt > 0 && Math.floor(Date.now() / 1000) > expiresAt;
            if (status === 'archived' || isExpired) {
                return '<span class="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-red-500/10 text-red-400 border border-red-500/20">مؤرشف / منتهي</span>';
            }
            if (status === 'testing') {
                return '<span class="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-yellow-500/10 text-yellow-400 border border-yellow-500/20">وضع التجربة (مخفي)</span>';
            }
            return '<span class="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">منشور للطلاب</span>';
        };

        const formatExpiry = (expiresAt) => {
            if (!expiresAt || expiresAt === 0) return 'دائم';
            const now = Math.floor(Date.now() / 1000);
            const diff = expiresAt - now;
            if (diff <= 0) return 'منتهي';
            const hours = Math.floor(diff / 3600);
            const days = Math.floor(hours / 24);
            if (days > 0) return `${days} يوم و ${hours % 24} س`;
            return `${hours} ساعة`;
        };

        let desktopHtml = '';
        let mobileHtml = '';

        scopedPolls.forEach(p => {
            const total = p.total_votes || 0;
            const cohortStr = formatCohort(p.specialty, p.year, p.semester);
            const statusBadge = getStatusBadge(p.status, p.expires_at);
            const expiryStr = formatExpiry(p.expires_at);
            const safeId = esc(p.id).replace(/[^a-zA-Z0-9_-]/g, '_');
            const createdDate = p.created_at ? new Date(p.created_at * 1000).toLocaleDateString('ar-SA') : '';
            const optionsSummary = Array.isArray(p.options) ? p.options.map((opt, i) => {
                const count = (p.votes && p.votes[i]) ? p.votes[i] : 0;
                const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                return `${esc(opt)}: ${count} (${pct}%)`;
            }).join(' | ') : '';

            const optionsBarsHtml = Array.isArray(p.options) ? p.options.map((opt, i) => {
                const count = (p.votes && p.votes[i]) ? p.votes[i] : 0;
                const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                return `
                <div class="space-y-1">
                  <div class="flex items-center justify-between gap-2 text-xs">
                    <span class="text-gray-200">${esc(opt)}</span>
                    <span class="font-mono text-gray-300 shrink-0">${count} صوت (${pct}%)</span>
                  </div>
                  <div class="w-full h-2 rounded-md bg-white/5 overflow-hidden border border-white/10">
                    <div class="h-full bg-white/30 rounded-md transition-all" style="width: ${pct}%"></div>
                  </div>
                </div>`;
            }).join('') : '';

            desktopHtml += `
            <tr class="hover:bg-white/[0.03] transition border-b border-white/5 cursor-pointer" onclick="AdminApp.toggleAdminPollDetails('${safeId}')">
              <td class="p-2.5">
                <div class="font-semibold text-white break-words leading-snug">${esc(p.question)}</div>
                <div class="text-[10px] text-gray-400 mt-0.5 break-words leading-snug">${esc(optionsSummary)}</div>
              </td>
              <td class="p-2.5 text-center text-gray-300 font-mono text-[11px]">${esc(cohortStr)}</td>
              <td class="p-2.5 text-center">
                <span class="inline-flex items-center px-2 py-0.5 rounded-lg bg-white/5 border border-white/10 text-white font-mono text-xs">
                  ${total}
                </span>
              </td>
              <td class="p-2.5 text-center">${statusBadge}</td>
              <td class="p-2.5 text-center text-gray-400 text-[11px] font-mono">${expiryStr}</td>
              <td class="p-2.5 text-center" onclick="event.stopPropagation()">
                <div class="flex flex-wrap items-center gap-1 justify-center">
                  <button type="button" onclick="AdminApp.toggleAdminPollDetails('${safeId}')" class="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-200 border border-white/10 transition text-[11px]" title="عرض تفاصيل النتائج">
                    النتائج
                  </button>
                  <button type="button" onclick="AdminApp.toggleAdminPollStatus('${p.id}', '${p.status || 'published'}')" class="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 transition text-[11px]" title="تبديل الحالة بين منشور ومخفي">
                    ${p.status === 'testing' ? 'تفعيل للطلاب' : 'جعله تجريبي'}
                  </button>
                  <button type="button" onclick="AdminApp.deleteAdminPollById('${esc(p.id)}')" class="p-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 transition" title="حذف الاستطلاع">
                    <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>
                  </button>
                </div>
              </td>
            </tr>
            <tr id="poll-details-desktop-${safeId}" class="hidden bg-white/[0.02] border-b border-white/10">
              <td colspan="6" class="p-4">
                <div class="max-w-2xl space-y-3">
                  <div class="flex items-center justify-between gap-2 border-b border-white/5 pb-2">
                    <div class="font-semibold text-white text-sm">${esc(p.question)}</div>
                    ${createdDate ? `<span class="text-[11px] text-gray-400 font-mono shrink-0">${esc(createdDate)}</span>` : ''}
                  </div>
                  <div class="space-y-2.5">${optionsBarsHtml}</div>
                </div>
              </td>
            </tr>`;

            mobileHtml += `
            <div class="glass p-3 rounded-xl border border-white/10 space-y-2">
              <div class="flex items-start justify-between gap-2 cursor-pointer" onclick="AdminApp.toggleAdminPollDetails('${safeId}')">
                <div class="font-semibold text-white text-xs">${esc(p.question)}</div>
                ${statusBadge}
              </div>
              <div id="poll-details-mobile-${safeId}" class="hidden pt-2 border-t border-white/5 space-y-2">
                ${optionsBarsHtml}
              </div>
              <div class="flex items-center justify-between text-[11px] text-gray-300 pt-2 border-t border-white/5">
                <span>${esc(cohortStr)}</span>
                <span class="font-mono text-white">${total} أصوات</span>
              </div>
              <div class="flex items-center justify-between gap-2 pt-1">
                <span class="text-[10px] text-gray-400 font-mono">${expiryStr}</span>
                <div class="flex items-center gap-1.5">
                  <button type="button" onclick="AdminApp.toggleAdminPollDetails('${safeId}')" class="text-xs px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-gray-200 border border-white/10 transition">
                    النتائج
                  </button>
                  <button type="button" onclick="AdminApp.toggleAdminPollStatus('${p.id}', '${p.status || 'published'}')" class="text-xs px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 transition">
                    ${p.status === 'testing' ? 'تفعيل للطلاب' : 'جعله تجريبي'}
                  </button>
                  <button type="button" onclick="AdminApp.deleteAdminPollById('${esc(p.id)}')" class="text-xs px-2 py-1 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 transition">
                    حذف
                  </button>
                </div>
              </div>
            </div>`;
        });

        tbody.innerHTML = desktopHtml;
        mobileContainer.innerHTML = mobileHtml;
    },

    toggleAdminPollDetails(safeId) {
        const desktopRow = document.getElementById(`poll-details-desktop-${safeId}`);
        const mobileBox = document.getElementById(`poll-details-mobile-${safeId}`);
        if (desktopRow) desktopRow.classList.toggle('hidden');
        if (mobileBox) mobileBox.classList.toggle('hidden');
    },

    deleteAdminPollById(pollId) {
        const p = (this.adminPollsData || []).find(item => item.id === pollId);
        this.deleteAdminPoll(pollId, p ? (p.question || '') : '');
    },

    deleteAdminPoll(pollId, question) {
        if (!confirm(`هل أنت متأكد من حذف هذا الاستطلاع نهائياً؟\n\n${question}`)) {
            return;
        }

        this.showLoading(true);
        fetch(API_BASE + '/polls_api.php', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Admin-Pass': this.pass || ''
            },
            body: JSON.stringify({
                action: 'delete_poll',
                id: pollId,
                pass: this.pass || ''
            })
        })
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (res && res.success) {
                this.showToast('تم حذف الاستطلاع بنجاح');
                this.loadAdminPolls();
            } else {
                this.showToast(res && res.error ? res.error : 'فشل حذف الاستطلاع', true);
            }
        })
        .catch(err => {
            this.showLoading(false);
            this.showToast('حدث خطأ أثناء حذف الاستطلاع', true);
            console.error('deleteAdminPoll error:', err);
        });
    },

    toggleAdminPollStatus(pollId, currentStatus) {
        const nextStatus = currentStatus === 'testing' ? 'published' : 'testing';
        this.showLoading(true);
        fetch(API_BASE + '/polls_api.php', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Admin-Pass': this.pass || ''
            },
            body: JSON.stringify({
                action: 'set_poll_status',
                id: pollId,
                status: nextStatus,
                pass: this.pass || ''
            })
        })
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (res && res.success) {
                this.showToast(res.message || 'تم تحديث حالة الاستطلاع');
                this.loadAdminPolls();
            } else {
                this.showToast(res && res.error ? res.error : 'فشل تغيير حالة الاستطلاع', true);
            }
        })
        .catch(err => {
            this.showLoading(false);
            this.showToast('حدث خطأ أثناء تحديث حالة الاستطلاع', true);
            console.error('toggleAdminPollStatus error:', err);
        });
    },

    updateQuizTrashBadge() {
        const countBadge = document.getElementById('quizzes-trash-count');
        if (!countBadge || !Array.isArray(this.trashedQuizzesData)) return;
        const scopedCount = this.trashedQuizzesData.filter(q => q && q.id && this.matchesFocusCohort(q)).length;
        countBadge.innerText = scopedCount;
    },

    loadTrashedQuizzesCount() {
        let params = new URLSearchParams({ action: 'list_trashed_quizzes' });
        if (this.pass) params.append('password', this.pass);

        fetch(API_BASE + '/backend/api_ai_exam.php?' + params.toString(), {
            headers: { 'X-Admin-Pass': this.pass || '' }
        })
        .then(r => r.ok ? r.json() : null)
        .then(res => {
            if (res && res.success && Array.isArray(res.data)) {
                this.trashedQuizzesData = res.data;
                this.updateQuizTrashBadge();
            }
        })
        .catch(() => {});
    },

    loadTrashedQuizzes() {
        this.showLoading(true);
        let params = new URLSearchParams({ action: 'list_trashed_quizzes' });
        if (this.pass) params.append('password', this.pass);

        fetch(API_BASE + '/backend/api_ai_exam.php?' + params.toString(), {
            headers: { 'X-Admin-Pass': this.pass || '' }
        })
        .then(async r => {
            const payload = await r.json().catch(() => null);
            if (!r.ok) throw new Error(payload?.message || payload?.data || `HTTP ${r.status}: ${r.statusText}`);
            return payload;
        })
        .then(res => {
            this.showLoading(false);
            if (res && res.success && Array.isArray(res.data)) {
                this.trashedQuizzesData = res.data;
                this.updateQuizTrashBadge();
                this.filterTrashedQuizzesTable();
            } else {
                this.showToast(res?.message || res?.data || 'فشل تحميل سلة المحذوفات', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('Error loading trashed quizzes:', e);
            this.showToast('خطأ في تحميل سلة المحذوفات: ' + e.message, true);
        });
    },

    renderTrashedQuizzesTable(list) {
        let displayList = (list || []).filter(q => q && q.id && this.matchesFocusCohort(q));

        const tbody = document.getElementById('quizzes-trash-table-body');
        const mobileCards = document.getElementById('quizzes-trash-mobile-cards');
        this.updateQuizTrashBadge();

        const canPurgeQuiz = !!(this.permissions && (this.permissions.delete_subject || this.permissions.manage_passwords));
        const emptyBtn = document.getElementById('quiz-trash-empty-btn');
        if (emptyBtn) emptyBtn.classList.toggle('hidden', !canPurgeQuiz);

        if (displayList.length === 0) {
            if (tbody) tbody.innerHTML = '<tr><td colspan="8" class="p-8 text-center text-gray-400">سلة المحذوفات فارغة حالياً. لا توجد أي اختبارات محذوفة.</td></tr>';
            if (mobileCards) mobileCards.innerHTML = '<div class="p-8 text-center text-xs text-gray-400">سلة المحذوفات فارغة حالياً.</div>';
            return;
        }

        let html = '';
        let cardsHtml = '';
        displayList.forEach(q => {
            let rawChap = (q.chapter_name || '').replace(/^[📌📁\s\-\-]+/, '').trim();
            if (!rawChap || rawChap === 'عام') rawChap = 'ملف المحاضرة';

            const daysLeft = q.days_left !== undefined ? q.days_left : 30;
            const isNearExpiry = daysLeft <= 5;
            const daysBadge = isNearExpiry
                ? `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/30 animate-pulse"><span class="w-1.5 h-1.5 rounded-full bg-rose-400"></span>متبقي ${daysLeft} يوم (سينتهي قريباً)</span>`
                : `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-medium bg-amber-500/10 text-amber-300 border border-amber-500/20"><span class="w-1.5 h-1.5 rounded-full bg-amber-400"></span>متبقي ${daysLeft} يوم</span>`;

            const scopeParts = [];
            if (q.specialty) scopeParts.push(q.specialty === 'dentistry' ? 'طب الأسنان' : (q.specialty === 'medicine' ? 'الطب البشري' : (q.specialty === 'pre-med' ? 'السنة التحضيرية' : q.specialty)));
            if (q.year !== null && q.year !== undefined && q.year !== '') scopeParts.push(`سنة ${q.specialty === 'pre-med' ? 1 : q.year}`);
            if (q.semester !== null && q.semester !== undefined && q.semester !== '') scopeParts.push(`فصل ${q.semester}`);
            const scopeLabel = scopeParts.length > 0 ? scopeParts.join(' | ') : 'غير محدد';

            html += `
                <tr class="hover:bg-white/5 transition bg-rose-500/[0.02]">
                    <td class="p-2.5 font-semibold text-white break-words leading-snug">
                        <div class="flex items-center gap-2">
                            <span class="text-rose-400 font-mono text-xs shrink-0">🗑️</span>
                            <span>${this.escapeHtml(q.quiz_name)}</span>
                        </div>
                    </td>
                    <td class="p-2.5 text-gray-300 break-words leading-snug">${this.escapeHtml(q.subject_name || 'مادة دراسية')}</td>
                    <td class="p-2.5 text-gray-400 break-words leading-snug">${this.escapeHtml(rawChap)}</td>
                    <td class="p-2.5 text-center font-bold text-gray-300">${q.num_questions}</td>
                    <td class="p-2.5 text-center text-xs text-gray-400 font-mono">${q.deleted_at || 'N/A'}</td>
                    <td class="p-2.5 text-center">${daysBadge}</td>
                    <td class="p-2.5 text-center text-xs text-gray-300">${this.escapeHtml(q.deleted_by || 'مشرف')}</td>
                    <td class="p-2.5 text-center">
                        <div class="flex flex-wrap items-center justify-center gap-1">
                            <button onclick="AdminApp.restoreQuiz('${q.id}')" class="btn btn-primary text-xs px-2.5 py-1.5 font-semibold flex items-center gap-1 bg-emerald-600/30 hover:bg-emerald-600/50 text-emerald-300 border border-emerald-500/40" title="استعادة الاختبار إلى بنك الأسئلة">
                                <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="1 4 1 10 7 10"></polyline><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path></svg>
                                <span>استعادة</span>
                            </button>
                            <button onclick="AdminApp.takeQuiz('${q.id}')" class="btn btn-secondary text-xs px-2 py-1.5 font-medium flex items-center gap-1 text-gray-300 border-white/10 hover:bg-white/10" title="معاينة الأسئلة">
                                <span>معاينة</span>
                            </button>
                            ${canPurgeQuiz ? `
                            <button onclick="AdminApp.purgeQuiz('${q.id}')" class="btn btn-danger text-xs px-2.5 py-1.5 font-medium flex items-center gap-1 bg-rose-600/20 hover:bg-rose-600/40 text-rose-300 border-rose-500/30" title="حذف نهائي فوري بلا رجعة">
                                <span>حذف نهائي</span>
                            </button>
                            ` : ''}
                        </div>
                    </td>
                </tr>
            `;

            cardsHtml += `
                <div class="bg-black/40 border border-rose-500/20 rounded-xl p-3 space-y-2.5 max-w-full overflow-hidden">
                    <div class="flex items-start justify-between gap-2">
                        <h5 class="text-white font-semibold text-sm leading-snug break-words min-w-0 flex-1">${this.escapeHtml(q.quiz_name)}</h5>
                        <div class="flex items-center gap-1.5 shrink-0">
                            <span class="text-[11px] font-mono font-bold bg-white/5 text-gray-300 px-2 py-0.5 rounded-lg">${q.num_questions} س</span>
                        </div>
                    </div>
                    <div class="flex flex-wrap items-center gap-1.5 text-xs text-gray-400">
                        <span class="text-gray-300">${this.escapeHtml(q.subject_name || 'مادة دراسية')}</span>
                        <span>•</span>
                        <span class="text-gray-400">${this.escapeHtml(scopeLabel)}</span>
                    </div>
                    <div class="flex items-center justify-between gap-2 pt-1">
                        ${daysBadge}
                        <span class="text-gray-500 text-[11px] font-mono">حُذف: ${q.deleted_at || ''}</span>
                    </div>
                    <div class="pt-2 border-t border-white/5 flex items-center justify-end gap-2 text-xs">
                        <button onclick="AdminApp.restoreQuiz('${q.id}')" class="btn btn-primary text-xs px-3 py-1 font-semibold flex items-center gap-1 bg-emerald-600/30 hover:bg-emerald-600/50 text-emerald-300 border border-emerald-500/40">
                            <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="1 4 1 10 7 10"></polyline><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path></svg>
                            <span>استعادة</span>
                        </button>
                        <button onclick="AdminApp.takeQuiz('${q.id}')" class="btn btn-secondary text-xs px-2.5 py-1 text-gray-300">معاينة</button>
                        ${canPurgeQuiz ? `<button onclick="AdminApp.purgeQuiz('${q.id}')" class="btn btn-danger text-xs px-2.5 py-1 text-rose-300">حذف نهائي</button>` : ''}
                    </div>
                </div>
            `;
        });

        if (tbody) tbody.innerHTML = html;
        if (mobileCards) mobileCards.innerHTML = cardsHtml;
    },

    filterTrashedQuizzesTable() {
        const input = document.getElementById('quizzes-trash-search-input');
        if (!this.trashedQuizzesData) return;

        const rawQuery = input ? input.value.trim() : '';
        const query = rawQuery ? this.normalizeArabic(rawQuery) : '';

        const filtered = this.trashedQuizzesData.filter(q => {
            if (!query) return true;
            const name = this.normalizeArabic(q.quiz_name || '');
            const subject = this.normalizeArabic(q.subject_name || '');
            const chapter = this.normalizeArabic(q.chapter_name || '');
            return name.includes(query) || subject.includes(query) || chapter.includes(query);
        });

        this.renderTrashedQuizzesTable(filtered);
    },

    restoreQuiz(quizId) {
        const quiz = (this.trashedQuizzesData || []).find(q => q.id === quizId);
        const quizName = quiz ? quiz.quiz_name : 'هذا الاختبار';
        if (!confirm(`هل أنت متأكد من استعادة الاختبار "${quizName}" إلى بنك الأسئلة؟`)) {
            return;
        }

        this.showLoading(true);
        fetch(API_BASE + '/backend/api_ai_exam.php?action=restore_quiz', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: quizId, password: this.pass })
        })
        .then(async r => {
            const payload = await r.json().catch(() => null);
            if (!r.ok) throw new Error(payload?.message || payload?.data || `HTTP ${r.status}`);
            return payload;
        })
        .then(res => {
            this.showLoading(false);
            if (res.success) {
                this.showToast(`تمت استعادة الاختبار "${quizName}" بنجاح إلى بنك الأسئلة`);
                this.loadTrashedQuizzes();
                // Invalidate cached quizzes so when user switches back they see fresh list
                this.quizzesData = null;
                this.loadTrashedQuizzesCount();
                this.loadAdminPollsCount();
            } else {
                this.showToast(res.message || res.data || 'فشل استعادة الاختبار', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('Error restoring quiz:', e);
            this.showToast('خطأ في استعادة الاختبار: ' + e.message, true);
        });
    },

    purgeQuiz(quizId) {
        if (!this.permissions?.delete_subject && !this.permissions?.manage_passwords) {
            this.showToast('صلاحية الحذف النهائي مقتصرة على المشرف العام', true);
            return;
        }

        const quiz = (this.trashedQuizzesData || []).find(q => q.id === quizId);
        const quizName = quiz ? quiz.quiz_name : 'هذا الاختبار';
        if (!confirm(`⚠️ تحذير: هل أنت متأكد من حذف الاختبار "${quizName}" نهائياً من السيرفر؟\nلن يمكن استعادته بعد ذلك مطلقاً.`)) {
            return;
        }

        this.showLoading(true);
        fetch(API_BASE + '/backend/api_ai_exam.php?action=purge_quiz', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: quizId, password: this.pass })
        })
        .then(async r => {
            const payload = await r.json().catch(() => null);
            if (!r.ok) throw new Error(payload?.message || payload?.data || `HTTP ${r.status}`);
            return payload;
        })
        .then(res => {
            this.showLoading(false);
            if (res.success) {
                this.showToast(`تم حذف الاختبار "${quizName}" نهائياً وبلا رجعة`);
                this.loadTrashedQuizzes();
                this.loadTrashedQuizzesCount();
                this.loadAdminPollsCount();
            } else {
                this.showToast(res.message || res.data || 'فشل الحذف النهائي', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('Error purging quiz:', e);
            this.showToast('خطأ في حذف الاختبار: ' + e.message, true);
        });
    },

    emptyQuizTrash() {
        if (!this.permissions?.delete_subject && !this.permissions?.manage_passwords) {
            this.showToast('صلاحية تفريغ السلة مقتصرة على المشرف العام', true);
            return;
        }

        const count = (this.trashedQuizzesData || []).filter(q => q && q.id && this.matchesFocusCohort(q)).length;
        if (count === 0) {
            this.showToast('سلة المحذوفات فارغة بالفعل');
            return;
        }

        if (!confirm(`⚠️ تحذير شديد: هل أنت متأكد من تفريغ سلة المحذوفات بالكامل وحذف جميع الاختبارات (${count} اختبار) نهائياً؟\nهذا الإجراء دائم ولا يمكن التراجع عنه مطلقاً.`)) {
            return;
        }

        this.showLoading(true);
        fetch(API_BASE + '/backend/api_ai_exam.php?action=empty_quiz_trash', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password: this.pass })
        })
        .then(async r => {
            const payload = await r.json().catch(() => null);
            if (!r.ok) throw new Error(payload?.message || payload?.data || `HTTP ${r.status}`);
            return payload;
        })
        .then(res => {
            this.showLoading(false);
            if (res.success) {
                const purgedCount = res.data?.purged_count ?? res.purged_count ?? count;
                this.showToast(`تم تفريغ سلة المحذوفات بنجاح (حُذف ${purgedCount} اختبار)`);
                this.loadTrashedQuizzes();
                this.loadTrashedQuizzesCount();
                this.loadAdminPollsCount();
            } else {
                this.showToast(res.message || res.data || 'فشل تفريغ السلة', true);
            }
        })
        .catch(e => {
            this.showLoading(false);
            console.error('Error emptying trash:', e);
            this.showToast('خطأ في تفريغ السلة: ' + e.message, true);
        });
    },

    // ==========================================
    // EXACT QUIZ BANK PLAYER LOGIC & ENGINE
    // ==========================================

    generatedQuestions: [],
    currentActiveQuiz: null,
    currentFocusedIndex: 0,
    currentViewMode: 'list',

    async takeQuiz(quizId) {
        if (!quizId) {
            this.showToast('معرف الاختبار غير صالح', true);
            return;
        }

        this.showLoading(true);
        try {
            const res = await fetch(API_BASE + '/backend/api_ai_exam.php?action=get&id=' + encodeURIComponent(quizId), {
                headers: { 'X-Admin-Pass': this.pass || '' }
            });
            const json = await res.json();
            this.showLoading(false);

            if (json && json.success && json.data) {
                const qData = json.data;
                const metaLabel = qData.chapter_name ? `${qData.subject_name || ''} — ${qData.chapter_name}` : (qData.subject_name || '');
                this.openPlayer(qData.quiz_name, metaLabel, qData.questions, qData);
            } else {
                this.showToast(json?.message || 'تعذر تحميل بيانات الاختبار', true);
            }
        } catch (err) {
            this.showLoading(false);
            console.error('Error fetching quiz to play:', err);
            this.showToast('خطأ أثناء تحميل بيانات الاختبار: ' + err.message, true);
        }
    },

    promptTakeQuizById() {
        const input = prompt('أدخل معرف الاختبار الذي ترغب بخوضه (مثال: quiz_6aaea8921eacb_1a7f):');
        if (!input || !input.trim()) return;
        this.takeQuiz(input.trim());
    },

    detectQuestionLanguage(q) {
        const explicit = String(q?.language || '').toLowerCase().trim();
        if (explicit === 'ar' || explicit === 'arabic' || explicit === 'العربية') return 'ar';
        if (explicit === 'en' || explicit === 'english') return 'en';

        const sample = [q?.question || '', q?.explanation || '', ...(Array.isArray(q?.options) ? q.options : [])].join(' ');
        const arabicCount = (sample.match(/[\u0600-\u06FF]/g) || []).length;
        const latinCount = (sample.match(/[A-Za-z]/g) || []).length;
        return arabicCount > latinCount ? 'ar' : 'en';
    },

    stripOptionPrefix(value) {
        let text = String(value || '').trim();
        let prev = '';
        while (text !== prev) {
            prev = text;
            text = text.replace(/^\s*(?:[\([（]\s*(?:[A-Ha-h]|[0-9]{1,2}|[أإآابجدههـوزح]|ح[A-Za-z]?)\s*[\)\]）]\s*|\s*(?:[A-Ha-h]|[0-9]{1,2}|[أإآابجدههـوزح]|ح[A-Za-z]?)\s*[\)\]）.:\-]\s*)+/u, '').trim();
        }
        return text;
    },

    stripQuestionPrefix(value) {
        let text = String(value || '').trim();
        let prev = '';
        while (text !== prev) {
            prev = text;
            text = text.replace(/^(?:(?:Q(?:uestion)?|س(?:ؤال)?)\s*\.?\s*\d+\s*(?:[:.)\-–—]\s*|\s+)|\(\d+\)\s*[:.)\-–—\s]*|\d+\s*[:.)\-–—]\s*)/iu, '').trim();
        }
        return text;
    },

    getCorrectOptionIndex(question, options) {
        if (!Array.isArray(options) || options.length === 0) return -1;

        if (question?.correctIndex !== null && question?.correctIndex !== undefined && question?.correctIndex !== '') {
            const explicitIndex = Number(question.correctIndex);
            if (Number.isInteger(explicitIndex) && explicitIndex >= 0 && explicitIndex < options.length) {
                return explicitIndex;
            }
        }

        const correct = String(question?.correctAnswer || '').trim();
        if (!correct) return -1;

        const exactIndex = options.findIndex(option => String(option).trim().toLowerCase() === correct.toLowerCase());
        if (exactIndex !== -1) return exactIndex;

        const cleanCorrect = this.stripOptionPrefix(correct).toLowerCase();
        const textIndex = options.findIndex(option => this.stripOptionPrefix(option).toLowerCase() === cleanCorrect);
        if (textIndex !== -1) return textIndex;

        const latinMatch = correct.match(/^([A-H])(?:\s*[.)\-:]*)?$/i);
        if (latinMatch) {
            const idx = latinMatch[1].toUpperCase().charCodeAt(0) - 65;
            return idx >= 0 && idx < options.length ? idx : -1;
        }

        const normalizedArabic = correct.replace(/[إأآ]/g, 'ا').replace(/[.)\-:\s]+$/u, '').trim();
        const arabicLetters = ['ا', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح'];
        const arabicIndex = arabicLetters.indexOf(normalizedArabic);
        return arabicIndex >= 0 && arabicIndex < options.length ? arabicIndex : -1;
    },

    isQuestionAnswerCorrect(question, selectedIndex, selectedValue, options) {
        const correctIndex = this.getCorrectOptionIndex(question, options);
        if (correctIndex < 0 || selectedIndex < 0) return false;
        return selectedIndex === correctIndex;
    },

    openPlayer(title, metaSub, questions, metaObj = {}) {
        if (!Array.isArray(questions)) questions = [];
        this.generatedQuestions = questions;
        this.currentActiveQuiz = {
            quiz_name: title,
            subject_name: (metaSub || '').split(' — ')[0].trim(),
            questions: questions,
            metaObj: metaObj,
            id: metaObj?.id || ''
        };
        
        let chapList = [];
        if (metaSub && metaSub.includes(' — ')) {
            const rawChap = metaSub.split(' — ')[1] || '';
            const cleanChap = rawChap.replace(/[\u{1F300}-\u{1F6FF}]|[\u{1F900}-\u{1F9FF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]/gu, '').trim();
            chapList = cleanChap.split(/[+•,|\n]/).map(s => s.trim()).filter(Boolean);
        }
        if (chapList.length === 0) {
            chapList = ['المحاضرة العامة'];
        }

        const playerView = document.getElementById('dent-player-view');
        const titleEl = document.getElementById('dp-title');
        const metaSubEl = document.getElementById('dp-meta-sub');
        const scoreEl = document.getElementById('dp-score');

        if (titleEl) titleEl.innerText = title;
        if (metaSubEl) metaSubEl.innerText = (metaSub || '').split(' — ')[0].trim();
        if (scoreEl) scoreEl.style.display = 'none';

        let noticeBanner = document.getElementById('dp-notice-banner');
        const isPastExamQuiz = (metaObj?.creation_mode === 'past_exam_filter');
        const hasAsteriskQuestions = questions.some(q => typeof q.question === 'string' && q.question.trim().startsWith('*'));
        let defaultNotice = '';
        if (hasAsteriskQuestions) {
            defaultNotice = isPastExamQuiz
                ? '<strong>تنبيه:</strong> الأسئلة المسبوقة بعلامة (*) تم تحويلها من أسئلة مقالية أو فراغات إلى خيارات متعددة مع صياغة خياراتها بدقة.'
                : '<strong>تنبيه:</strong> الأسئلة المسبوقة بعلامة (*) مأخوذة من سلايدات المحاضرات، وبقية الأسئلة من التجميعات السابقة.';
        }
        const customNotice = metaObj?.notice || defaultNotice;

        if (noticeBanner) {
            if (customNotice) {
                noticeBanner.innerHTML = customNotice;
                noticeBanner.style.cssText = 'background: rgba(255, 255, 255, 0.03); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 6px; padding: 9px 12px; margin-bottom: 14px; font-size: 0.8rem; color: #94a3b8; line-height: 1.5; text-align: right; direction: rtl;';
                noticeBanner.style.display = 'block';
            } else {
                noticeBanner.style.display = 'none';
            }
        }

        const viewSelect = document.getElementById('dp-view-mode');
        if (viewSelect) viewSelect.value = this.currentViewMode || 'list';

        const navBar = document.getElementById('dp-navigator');
        if (navBar) {
            navBar.innerHTML = '';
            navBar.style.display = 'flex';
            questions.forEach((q, idx) => {
                const pill = document.createElement('button');
                pill.className = 'dent-nav-pill';
                const isCard = (q.type === 'card' || q.type === 'info');
                pill.title = isCard ? `بطاقة دراسية ${idx + 1}` : `السؤال ${idx + 1}`;
                if (isCard) pill.classList.add('is-card-pill');
                pill.dataset.idx = idx;
                pill.addEventListener('click', () => {
                    if (this.currentViewMode === 'focused') {
                        this.currentFocusedIndex = idx;
                        this.updatePlayerViewDisplay();
                    } else {
                        const targetBlock = document.querySelector(`.dent-q-block[data-index="${idx}"]`);
                        if (targetBlock) {
                            targetBlock.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }
                    }
                });
                navBar.appendChild(pill);
            });
        }

        const container = document.getElementById('dp-questions-container');
        if (container) container.innerHTML = '';

        const isCardsQuiz = questions.every(q => q.type === 'card' || q.type === 'info');

        questions.forEach((q, index) => {
            const assignedCh = q.assignedChapter || chapList[index % chapList.length] || 'عام';
            q.assignedChapter = assignedCh;

            const qBlock = document.createElement('div');
            qBlock.className = 'dent-q-block';
            qBlock.dataset.index = index;
            const questionLanguage = this.detectQuestionLanguage(q);
            qBlock.dataset.language = questionLanguage;
            qBlock.setAttribute('dir', questionLanguage === 'ar' ? 'rtl' : 'ltr');

            if (q.type !== 'card' && q.type !== 'info') {
                const isConverted = (typeof q.question === 'string' && q.question.trim().startsWith('*'));
                const badgeLabel = isPastExamQuiz ? '* سؤال محول لخيارات' : '* من السلايدات';
                const convertedBadge = isConverted ? `<span class="dent-q-converted-badge" title="تم تحويله إلى خيارات متعددة">${badgeLabel}</span>` : '';
                const chapterBadge = (assignedCh && assignedCh !== 'عام' && assignedCh !== 'المحاضرة العامة')
                    ? `<span class="dent-q-tag" style="background: rgba(255,255,255,0.06); color: #94a3b8; font-size: 0.72rem; padding: 2px 8px; border-radius: 4px; border: 1px solid rgba(255,255,255,0.08);">${this.escapeHtml(assignedCh)}</span>`
                    : '';

                if (convertedBadge || chapterBadge) {
                    const tagRow = document.createElement('div');
                    tagRow.className = 'dent-q-badge-row';
                    tagRow.style.cssText = 'display: flex; align-items: center; gap: 8px; margin-bottom: 8px; flex-wrap: wrap;';
                    tagRow.innerHTML = convertedBadge + chapterBadge;
                    qBlock.appendChild(tagRow);
                }
            }

            const headerRow = document.createElement('div');
            headerRow.className = 'dent-q-header-row';

            const qTitle = document.createElement('div');
            qTitle.className = 'dent-q-text';
            qTitle.style.marginBottom = '0';
            let cleanQText = (q.question || '').trim();
            cleanQText = this.stripQuestionPrefix ? this.stripQuestionPrefix(cleanQText) : cleanQText;
            if (cleanQText.startsWith('*')) {
                cleanQText = cleanQText.substring(1).trim();
            }
            qTitle.innerText = `${index + 1}. ${cleanQText}`;

            headerRow.appendChild(qTitle);
            qBlock.appendChild(headerRow);

            if (q.type === 'card') {
                const toggleBtn = document.createElement('button');
                toggleBtn.type = 'button';
                toggleBtn.className = 'dent-ans-toggle';
                toggleBtn.innerText = 'إظهار الإجابة';

                const expBox = document.createElement('div');
                expBox.className = 'dent-explanation-box';
                expBox.style.direction = questionLanguage === 'ar' ? 'rtl' : 'ltr';
                expBox.style.textAlign = questionLanguage === 'ar' ? 'right' : 'left';
                expBox.innerHTML = q.answer || q.explanation || '';

                toggleBtn.addEventListener('click', () => {
                    const isHidden = window.getComputedStyle(expBox).display === 'none';
                    if (isHidden) {
                        expBox.style.display = 'block';
                        toggleBtn.innerText = 'إخفاء الإجابة';
                        toggleBtn.classList.add('active');
                    } else {
                        expBox.style.display = 'none';
                        toggleBtn.innerText = 'إظهار الإجابة';
                        toggleBtn.classList.remove('active');
                    }
                });

                qBlock.appendChild(toggleBtn);
                qBlock.appendChild(expBox);
            } else if (q.type === 'info') {
                const infoBody = document.createElement('div');
                infoBody.className = 'dent-info-body';
                infoBody.style.direction = questionLanguage === 'ar' ? 'rtl' : 'ltr';
                infoBody.style.textAlign = questionLanguage === 'ar' ? 'right' : 'left';
                infoBody.innerHTML = q.answer || q.content || '';
                qBlock.appendChild(infoBody);
            } else {
                const optList = document.createElement('div');
                optList.className = 'dent-opt-list';
                
                let opts = ["صحيح", "خاطئ"];
                if (q.options && q.options.length > 0) {
                    opts = q.options;
                }
                
                opts.forEach((opt, optIndex) => {
                    const optItem = document.createElement('label');
                    optItem.className = 'dent-opt-item';
                    const optionLetters = questionLanguage === 'ar'
                        ? ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح']
                        : ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
                    const optionLetter = optionLetters[optIndex] ? optionLetters[optIndex] + '.' : '';
                    const optionText = this.stripOptionPrefix(opt);
                    optItem.innerHTML = `
                        <input type="radio" name="admin_q_${index}" value="${this.escapeHtml(opt)}" data-option-index="${optIndex}">
                        <span class="dent-opt-letter">${optionLetter}</span>
                        <span class="dent-opt-text">${this.escapeHtml(optionText)}</span>
                    `;
                    
                    // Instant Feedback on click
                    optItem.querySelector('input').addEventListener('change', () => {
                        const siblings = optList.querySelectorAll('.dent-opt-item');
                        siblings.forEach(s => s.classList.remove('selected'));
                        optItem.classList.add('selected');

                        const userVal = opt.trim();
                        const isMatch = this.isQuestionAnswerCorrect(q, optIndex, userVal, opts);

                        if (isMatch) {
                            optItem.classList.add('correct');
                        } else {
                            optItem.classList.add('wrong');
                            siblings.forEach(s => {
                                const radio = s.querySelector('input[type="radio"]');
                                const candidateIndex = radio ? Number(radio.dataset.optionIndex) : -1;
                                if (this.isQuestionAnswerCorrect(q, candidateIndex, radio?.value || '', opts)) {
                                    s.classList.add('correct');
                                }
                            });
                        }

                        // Lock inputs for this question to prevent score tampering after seeing feedback
                        const inputs = optList.querySelectorAll('input[type="radio"]');
                        inputs.forEach(inp => { inp.disabled = true; });
                        optList.style.pointerEvents = 'none';

                        if (navBar) {
                            const pill = navBar.querySelector(`.dent-nav-pill[data-idx="${index}"]`);
                            if (pill) {
                                pill.classList.remove('answered');
                                if (isMatch) pill.classList.add('correct');
                                else pill.classList.add('wrong');
                            }
                        }
                        
                        const expBox = qBlock.querySelector('.dent-explanation-box');
                        if (expBox) expBox.style.display = 'block';

                        const totalScoredQuestions = this.generatedQuestions.filter(q => q.type !== 'card' && q.type !== 'info').length;
                        const answeredQuestions = document.querySelectorAll('.dent-q-block input[type="radio"]:checked').length;
                        if (totalScoredQuestions > 0 && answeredQuestions === totalScoredQuestions) {
                            const subBtn = document.getElementById('dp-submit-btn');
                            if (subBtn) subBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }
                    });

                    optList.appendChild(optItem);
                });
                
                qBlock.appendChild(optList);

                const expBox = document.createElement('div');
                expBox.className = 'dent-explanation-box';
                const isEnglishQuiz = questionLanguage === 'en';
                const expPrefix = isEnglishQuiz ? '<strong>Explanation:</strong> ' : '<strong>توضيح الإجابة:</strong> ';
                const expFallback = isEnglishQuiz ? ('Correct answer: ' + (q.correctAnswer || '')) : ('الإجابة الصحيحة هي: ' + (q.correctAnswer || ''));
                expBox.style.direction = isEnglishQuiz ? 'ltr' : 'rtl';
                expBox.style.textAlign = isEnglishQuiz ? 'left' : 'right';
                expBox.innerHTML = expPrefix + this.escapeHtml(q.explanation || expFallback);
                qBlock.appendChild(expBox);
            }

            container.appendChild(qBlock);
        });

        this.currentFocusedIndex = 0;
        this.updatePlayerViewDisplay();

        const submitBtn = document.getElementById('dp-submit-btn');
        if (submitBtn) submitBtn.style.display = isCardsQuiz ? 'none' : 'block';
        const modesRowEl = document.querySelector('.dent-player-modes-row');
        if (modesRowEl) modesRowEl.style.display = isCardsQuiz ? 'none' : 'flex';
        if (isCardsQuiz) {
            const navBarEl = document.getElementById('dp-navigator');
            if (navBarEl) navBarEl.style.display = 'none';
        }
        const revealAllBtn = document.getElementById('dp-reveal-all-btn');
        if (revealAllBtn) revealAllBtn.innerText = 'إظهار توضيح الإجابات';

        if (playerView) playerView.style.display = 'block';
        this.openModal('admin-quiz-player-modal');
        const modalContainer = document.getElementById('admin-quiz-player-modal');
        if (modalContainer) modalContainer.scrollTop = 0;
    },

    toggleRevealAllAnswers() {
        const expBoxes = document.querySelectorAll('.dent-explanation-box');
        const toggles = document.querySelectorAll('.dent-ans-toggle');
        const anyHidden = Array.from(expBoxes).some(b => window.getComputedStyle(b).display === 'none');
        
        expBoxes.forEach(box => {
            box.style.display = anyHidden ? 'block' : 'none';
        });
        toggles.forEach(btn => {
            btn.innerText = anyHidden ? 'إخفاء الإجابة' : 'إظهار الإجابة';
            if (anyHidden) btn.classList.add('active');
            else btn.classList.remove('active');
        });
        const revealAllBtn = document.getElementById('dp-reveal-all-btn');
        if (revealAllBtn) {
            revealAllBtn.innerText = anyHidden ? 'إخفاء توضيح الإجابات' : 'إظهار توضيح الإجابات';
        }
    },

    submitPlayerQuiz() {
        let score = 0;
        const qBlocks = document.querySelectorAll('.dent-q-block');
        const missedQuestions = [];
        const breakdown = {};
        const scoredQuestions = (this.generatedQuestions || []).filter(q => q.type !== 'card' && q.type !== 'info');
        const totalQs = scoredQuestions.length > 0 ? scoredQuestions.length : (this.generatedQuestions || []).length;
        const navBar = document.getElementById('dp-navigator');

        qBlocks.forEach((block, index) => {
            const qData = this.generatedQuestions[index];
            if (!qData) return;
            const isNonScored = (qData.type === 'card' || qData.type === 'info');

            const expBox = block.querySelector('.dent-explanation-box');
            if (expBox) expBox.style.display = 'block';

            if (isNonScored) return;

            const selectedRadio = block.querySelector(`input[name="admin_q_${index}"]:checked`);
            const assignedCh = qData.assignedChapter || 'عام';
            const opts = qData.options || ["صحيح", "خاطئ"];

            if (!breakdown[assignedCh]) {
                breakdown[assignedCh] = { correct: 0, total: 0 };
            }
            breakdown[assignedCh].total++;

            let isCorrect = false;
            if (selectedRadio) {
                const userVal = selectedRadio.value.trim();
                const selectedIndex = Number(selectedRadio.dataset.optionIndex);
                const isMatch = this.isQuestionAnswerCorrect(qData, selectedIndex, userVal, opts);
                if (isMatch) {
                    score++;
                    isCorrect = true;
                    breakdown[assignedCh].correct++;
                }
            } else {
                const optList = block.querySelector('.dent-options-list');
                if (optList) {
                    optList.querySelectorAll('.dent-opt-item').forEach(s => {
                        const radio = s.querySelector('input[type="radio"]');
                        const candidateIndex = radio ? Number(radio.dataset.optionIndex) : -1;
                        if (radio) radio.disabled = true;
                        if (this.isQuestionAnswerCorrect(qData, candidateIndex, radio?.value || '', opts)) {
                            s.classList.add('correct');
                        }
                    });
                    optList.style.pointerEvents = 'none';
                }
                if (navBar) {
                    const pill = navBar.querySelector(`.dent-nav-pill[data-idx="${index}"]`);
                    if (pill) {
                        pill.classList.remove('answered', 'correct');
                        pill.classList.add('wrong');
                    }
                }
            }

            if (!isCorrect) {
                missedQuestions.push(qData);
            }
        });

        const pct = totalQs > 0 ? Math.round((score / totalQs) * 100) : 0;
        let badge = 'نتيجة ممتازة!';
        if (pct < 60) badge = 'تحتاج لمراجعة إضافية للمادة';
        else if (pct < 85) badge = 'نتيجة جيدة جداً!';

        let retryBtnHTML = '';
        if (missedQuestions.length > 0) {
            retryBtnHTML = `<button id="dp-retry-missed-btn" class="dent-quiz-btn dent-btn-secondary" style="margin-top: 12px; width: auto; display: inline-block; padding: 8px 16px; font-size: 0.84rem; border-color: rgba(245, 158, 11, 0.3); color: #fcd34d;">إعادة الأسئلة الخاطئة فقط (${missedQuestions.length} أسئلة)</button>`;
        }

        let breakdownHTML = '';
        const chKeys = Object.keys(breakdown);
        if (chKeys.length > 1) {
            breakdownHTML = `<div style="font-size:0.82rem; color:#94a3b8; margin-top:10px; border-top:1px dashed rgba(255,255,255,0.06); padding-top:8px; text-align:right;">`;
            breakdownHTML += `<div style="font-weight:600; margin-bottom:5px; color:#cbd5e1;">مستوى أدائك حسب المحاضرة:</div>`;
            chKeys.forEach(ch => {
                const item = breakdown[ch];
                const pctCh = item.total > 0 ? Math.round((item.correct / item.total) * 100) : 0;
                let colorCh = '#a7f3d0';
                if (pctCh < 60) colorCh = '#fca5a5';
                else if (pctCh < 85) colorCh = '#fcd34d';
                
                breakdownHTML += `<div style="margin-bottom:3px;">• <span style="color:#cbd5e1;">${this.escapeHtml(ch)}:</span> <span style="color:${colorCh}; font-weight:600;">${item.correct}/${item.total} (${pctCh}%)</span></div>`;
            });
            breakdownHTML += `</div>`;
        }

        const scoreBoard = document.getElementById('dp-score');
        if (scoreBoard) {
            scoreBoard.innerHTML = `
                <div>درجتك النهائية: ${score} من ${totalQs} (${pct}%)</div>
                <div style="font-size:0.86rem; color:#cbd5e1; margin-top:6px;">
                    <span style="color:#a7f3d0;">إجابات صحيحة: ${score}</span> • 
                    <span style="color:#fca5a5;">إجابات خاطئة: ${missedQuestions.length}</span>
                </div>
                <div style="font-size:0.84rem; color:#94a3b8; margin-top:4px;">${badge}</div>
                ${breakdownHTML}
                ${retryBtnHTML}
            `;
            scoreBoard.style.display = 'block';
        }

        if (missedQuestions.length > 0) {
            const retryBtn = document.getElementById('dp-retry-missed-btn');
            if (retryBtn) {
                retryBtn.addEventListener('click', () => {
                    const currentTitle = document.getElementById('dp-title')?.innerText || '';
                    const currentMeta = document.getElementById('dp-meta-sub')?.innerText || '';
                    this.openPlayer(`${currentTitle} (مراجعة الأخطاء)`, currentMeta, missedQuestions, this.currentActiveQuiz?.metaObj);
                });
            }
        }
        
        const submitBtn = document.getElementById('dp-submit-btn');
        if (submitBtn) submitBtn.style.display = 'none';

        const modalContainer = document.getElementById('admin-quiz-player-modal');
        if (modalContainer) modalContainer.scrollTop = 0;
    },

    onPlayerViewModeChange(mode) {
        this.currentViewMode = mode;
        this.updatePlayerViewDisplay();
    },

    onPlayerPrevQuestion() {
        if (this.currentFocusedIndex > 0) {
            this.currentFocusedIndex--;
            this.updatePlayerViewDisplay();
        }
    },

    onPlayerNextQuestion() {
        if (this.currentFocusedIndex < (this.generatedQuestions?.length || 0) - 1) {
            this.currentFocusedIndex++;
            this.updatePlayerViewDisplay();
        }
    },

    updatePlayerViewDisplay() {
        const qBlocks = document.querySelectorAll('.dent-q-block');
        const navBar = document.getElementById('dp-navigator');
        const focusedNav = document.getElementById('dp-focused-nav');
        
        if (this.currentViewMode === 'focused') {
            if (focusedNav) focusedNav.style.display = 'flex';
            qBlocks.forEach((block, idx) => {
                block.style.display = (idx === this.currentFocusedIndex) ? 'block' : 'none';
            });
            
            if (navBar) {
                navBar.querySelectorAll('.dent-nav-pill').forEach(pill => {
                    pill.classList.remove('active-focused');
                });
                const activePill = navBar.querySelector(`.dent-nav-pill[data-idx="${this.currentFocusedIndex}"]`);
                if (activePill) activePill.classList.add('active-focused');
            }
            
            const prevBtn = document.getElementById('dp-prev-btn');
            const nextBtn = document.getElementById('dp-next-btn');
            
            if (prevBtn) prevBtn.disabled = (this.currentFocusedIndex === 0);
            if (nextBtn) {
                if (this.currentFocusedIndex === (this.generatedQuestions?.length || 0) - 1) {
                    nextBtn.innerText = 'نهاية الأسئلة';
                    nextBtn.disabled = true;
                } else {
                    nextBtn.innerText = 'السؤال التالي';
                    nextBtn.disabled = false;
                }
            }
        } else {
            if (focusedNav) focusedNav.style.display = 'none';
            qBlocks.forEach(block => block.style.display = 'block');
            if (navBar) {
                navBar.querySelectorAll('.dent-nav-pill').forEach(pill => {
                    pill.classList.remove('active-focused');
                });
            }
        }
    },

    exportCurrentPlayerQuiz() {
        if (this.currentActiveQuiz) {
            this.openQuizExportModal(this.currentActiveQuiz);
        }
    },

    closeAdminQuizPlayer() {
        this.closeModal('admin-quiz-player-modal');
    },

    // ==========================================
    // OPTION 1: ACADEMIC 2-COLUMN EXAM BOOKLET EXPORT (ADMIN)
    // ==========================================

    getQuizExportCss() {
        return `
            * { box-sizing: border-box; letter-spacing: normal !important; word-spacing: normal !important; }
            @page {
                size: A4 portrait;
                margin: 0;
            }
            html, body {
                margin: 0;
                padding: 0;
                background-color: #0b0b0e;
                color: #f4f4f5;
                font-family: 'Cairo', 'Outfit', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
            }
            body {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 15px;
                padding: 15px 0;
            }
            @media print {
                body { padding: 0 !important; gap: 0 !important; background: #121212 !important; }
                .a4-page-sheet {
                    box-shadow: none !important;
                    border: none !important;
                    margin: 0 !important;
                    width: 210mm !important;
                    max-width: 210mm !important;
                    height: 296mm !important;
                    max-height: 296mm !important;
                    padding: 7mm 9mm 6mm 9mm !important;
                    page-break-after: always !important;
                    break-after: page !important;
                    page-break-inside: avoid !important;
                    break-inside: avoid !important;
                    overflow: hidden !important;
                }
                .a4-page-sheet:last-child { page-break-after: avoid !important; break-after: avoid !important; }
            }
            .a4-page-sheet {
                font-family: 'Outfit', 'Noto Kufi Arabic', 'Cairo', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                background-color: #121212 !important;
                background-image: radial-gradient(rgba(255, 255, 255, 0.075) 1.2px, transparent 1.2px) !important;
                background-size: 20px 20px !important;
                color: #f4f4f5;
                direction: rtl;
                font-size: 10.5px;
                box-sizing: border-box !important;
                width: 794px !important;
                min-width: 794px !important;
                height: auto;
                min-height: 0;
                max-height: none;
                padding: 6mm 8mm 6mm 8mm !important;
                border: 1px solid #262626;
                border-radius: 4px;
                display: flex;
                flex-direction: column;
                overflow: hidden;
            }
            .page-inner-content { display: flex; flex-direction: column; min-height: 0; }
            .doc-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding-bottom: 5px;
                border-bottom: 1.5px solid #2a2a2a;
                margin-bottom: 4px;
                gap: 8px;
                flex-shrink: 0;
            }
            .doc-header-compact {
                padding-bottom: 3.5px !important;
                margin-bottom: 6px !important;
                border-bottom: 1px solid #242424;
            }
            .doc-compact-heading {
                font-size: 0.86rem !important;
                font-weight: 800 !important;
                color: #f4f4f5 !important;
                line-height: 1.25 !important;
                margin: 0 0 1px 0 !important;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .doc-compact-sub {
                font-size: 0.63rem !important;
                color: #a1a1aa !important;
                font-weight: 600 !important;
                margin: 0 !important;
                line-height: 1.2;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .doc-titles { text-align: right; flex: 1; min-width: 0; }
            .doc-main-heading {
                font-size: 1.05rem !important;
                font-weight: 900 !important;
                color: #ffffff !important;
                line-height: 1.2 !important;
                margin: 0 0 2px 0 !important;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .doc-sub-heading {
                font-size: 0.68rem !important;
                color: #a1a1aa !important;
                font-weight: 700 !important;
                margin: 0 !important;
                line-height: 1.2;
            }
            
            /* Responsive Density Scaling */
            .density-comfortable .col-half {
                gap: 8px !important;
            }
            .density-comfortable .quiz-q-block {
                padding: 6px 8px !important;
                border-radius: 4px !important;
            }
            .density-comfortable .quiz-q-title {
                font-size: 0.77rem !important;
                line-height: 1.32 !important;
                margin-bottom: 3.5px !important;
            }
            .density-comfortable .quiz-options-list {
                gap: 2.8px !important;
            }
            .density-comfortable .quiz-opt-row {
                padding: 2.8px 6px !important;
                font-size: 0.70rem !important;
                line-height: 1.25 !important;
            }
            .density-comfortable .quiz-explanation-box {
                margin-top: 3px !important;
                padding: 3.5px 6px !important;
                font-size: 0.63rem !important;
                line-height: 1.25 !important;
            }
            .density-comfortable .quiz-q-top-row {
                margin-bottom: 4px !important;
                gap: 8px !important;
                min-height: 18px !important;
            }
            .density-comfortable .quiz-q-num-badge {
                font-size: 0.74rem !important;
                gap: 6px !important;
            }
            .density-comfortable .quiz-type-badge {
                font-size: 0.52rem !important;
                padding: 2px 5.5px !important;
            }
            .density-comfortable .quiz-q-chapter {
                font-size: 0.54rem !important;
            }

            /* Compact Density Standards (Space Saver) */
            .density-compact .col-half {
                gap: 2.5px !important;
            }
            .density-compact .quiz-q-block {
                padding: 3px 5.5px !important;
                border-radius: 3px !important;
            }
            .density-compact .quiz-q-top-row {
                margin-bottom: 2.5px !important;
                gap: 5px !important;
                min-height: 14px !important;
            }
            .density-compact .quiz-q-num-badge {
                font-size: 0.66rem !important;
                gap: 4px !important;
            }
            .density-compact .quiz-type-badge {
                font-size: 0.47rem !important;
                padding: 1px 4px !important;
            }
            .density-compact .quiz-q-chapter {
                font-size: 0.50rem !important;
            }
            .density-compact .quiz-q-title {
                font-size: 0.67rem !important;
                line-height: 1.20 !important;
                margin-bottom: 2px !important;
            }
            .density-compact .quiz-options-list {
                gap: 1.2px !important;
            }
            .density-compact .quiz-opt-row {
                padding: 1.2px 3.5px !important;
                font-size: 0.62rem !important;
                line-height: 1.16 !important;
            }
            .density-compact .quiz-opt-letter {
                font-size: 0.58rem !important;
            }
            .density-compact .quiz-short-answer-box {
                padding: 2px 4px !important;
            }
            .density-compact .quiz-short-answer-label {
                font-size: 0.50rem !important;
                margin-bottom: 1px !important;
            }
            .density-compact .quiz-short-answer-content {
                font-size: 0.62rem !important;
                line-height: 1.18 !important;
            }
            .density-compact .quiz-short-answer-content ol,
            .density-compact .quiz-short-answer-content ul {
                padding-left: 0 !important;
                padding-right: 8px !important;
                margin: 0 !important;
            }
            .density-compact .quiz-short-answer-content li {
                margin-bottom: 0px !important;
            }
            .density-compact .dent-subheading {
                font-size: 0.60rem !important;
                font-weight: 700 !important;
                color: #d4d4d8 !important;
                margin-top: 1.5px !important;
                margin-bottom: 1px !important;
            }
            .density-compact .quiz-explanation-box {
                margin-top: 1.2px !important;
                padding: 2px 4px !important;
                font-size: 0.57rem !important;
                line-height: 1.18 !important;
            }
            .dent-subheading {
                font-size: 0.64rem;
                font-weight: 700;
                color: #e4e4e7;
                margin-top: 2px;
                margin-bottom: 1px;
            }
            .doc-meta-badge {
                text-align: left;
                direction: ltr;
                display: flex;
                flex-direction: column;
                align-items: flex-end;
                gap: 2px;
                flex-shrink: 0;
            }
            .doc-meta-badge .period {
                display: inline-block;
                background: #1c1c1c;
                border: 1px solid #2e2e2e;
                padding: 2px 6px;
                border-radius: 4px;
                font-size: 0.65rem;
                font-weight: 700;
                color: #ffffff;
                font-family: 'Outfit', sans-serif;
                white-space: nowrap !important;
            }
            .doc-meta-badge .subperiod {
                display: block;
                font-size: 0.58rem;
                color: #71717a;
                font-weight: 600;
                text-align: left;
                direction: rtl;
                white-space: nowrap !important;
            }
            .page-two-columns {
                display: flex;
                direction: ltr !important;
                gap: 7px;
                flex: 1;
                min-height: 0;
            }
            .col-half {
                flex: 1;
                display: flex;
                flex-direction: column;
                gap: 3.5px;
                min-width: 0;
            }
            .quiz-q-block {
                background: #181818;
                border: 1px solid #242424;
                border-radius: 4px;
                padding: 3.5px 5.5px;
                page-break-inside: avoid !important;
                break-inside: avoid !important;
            }
            .quiz-q-top-row {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 6px;
                margin-bottom: 3px;
                min-height: 15px;
            }
            .quiz-q-num-badge {
                font-family: 'Outfit', sans-serif;
                font-weight: 800;
                font-size: 0.70rem;
                color: #ffffff;
                display: inline-flex;
                align-items: center;
                gap: 5px;
                flex-shrink: 0;
                line-height: 1;
            }
            .quiz-type-badge {
                display: inline-flex;
                align-items: center;
                font-size: 0.49rem;
                font-weight: 600;
                padding: 1.5px 4.5px;
                border-radius: 3px;
                white-space: nowrap;
                background: #202023;
                color: #d4d4d8;
                border: 1px solid #333338;
                line-height: 1.15;
            }
            .quiz-q-chapter {
                font-size: 0.51rem;
                color: #8c8c96;
                font-weight: 600;
                font-family: 'Outfit', 'Cairo', sans-serif;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                text-align: right;
                flex: 1;
                min-width: 0;
                line-height: 1.2;
            }
            .quiz-q-title {
                font-size: 0.72rem;
                font-weight: 700;
                color: #ffffff;
                line-height: 1.25;
                margin-bottom: 2.5px;
                text-align: left;
                direction: ltr;
                font-family: 'Outfit', sans-serif;
            }
            .quiz-q-title.is-rtl { text-align: right; direction: rtl; font-family: 'Cairo', sans-serif; }
            .quiz-options-list {
                display: flex;
                flex-direction: column;
                gap: 1.5px;
                direction: ltr;
                text-align: left;
            }
            .quiz-options-list.is-rtl { direction: rtl; text-align: right; }
            .quiz-opt-row {
                display: flex;
                align-items: baseline;
                gap: 3.5px;
                padding: 1.5px 4px;
                background: #141414;
                border: 1px solid #1f1f1f;
                border-radius: 3px;
                font-size: 0.67rem;
                color: #a1a1aa;
                line-height: 1.20;
                font-family: 'Outfit', sans-serif;
            }
            .quiz-opt-row.is-rtl { font-family: 'Cairo', sans-serif; }
            .quiz-opt-letter { font-weight: 700; font-size: 0.62rem; color: #71717a; flex-shrink: 0; }
            .quiz-opt-row.is-correct {
                font-weight: 700 !important;
                color: #ffffff !important;
                background: #222225 !important;
                border-color: #383838 !important;
            }
            .quiz-opt-row.is-correct .quiz-opt-letter { color: #ffffff !important; }
            .quiz-opt-text { flex: 1; }
            .quiz-explanation-box {
                margin-top: 1.5px;
                background: #151515;
                border: 1px solid #222222;
                border-radius: 3px;
                padding: 2px 4px;
                font-size: 0.59rem;
                color: #a1a1aa;
                line-height: 1.20;
                direction: ltr;
                text-align: left;
                font-family: 'Outfit', sans-serif;
            }
            .quiz-explanation-box.is-rtl { direction: rtl; text-align: right; font-family: 'Cairo', sans-serif; }
            .quiz-explanation-box strong { color: #d4d4d8; }
            .quiz-short-answer-box {
                background: #141414;
                border: 1px solid #222222;
                border-radius: 3px;
                padding: 2.5px 4.5px;
                direction: ltr;
                text-align: left;
                font-family: 'Outfit', sans-serif;
            }
            .quiz-short-answer-box.is-rtl { direction: rtl; text-align: right; font-family: 'Cairo', sans-serif; }
            .quiz-short-answer-label { font-size: 0.54rem; font-weight: 700; color: #a1a1aa; margin-bottom: 2px; }
            .quiz-short-answer-content { font-size: 0.67rem; color: #f4f4f5; line-height: 1.26; }
            .quiz-short-answer-content ol, .quiz-short-answer-content ul { margin: 0; padding-left: 10px; }
            .quiz-short-answer-content.is-rtl ol, .quiz-short-answer-content.is-rtl ul { padding-left: 0; padding-right: 10px; }
            .quiz-short-answer-content li { margin-bottom: 1px; }
            .doc-footer {
                margin-top: 5px;
                padding-top: 4px;
                border-top: 1px solid #222222;
                display: flex;
                direction: ltr !important;
                justify-content: space-between;
                align-items: center;
                font-size: 0.63rem;
                color: #71717a;
                flex-shrink: 0;
                width: 100%;
                background: #121212;
                position: relative;
                z-index: 20;
                box-sizing: border-box;
            }
            .doc-footer-left {
                flex: 1;
                text-align: left;
                visibility: hidden;
                white-space: nowrap !important;
            }
            .doc-footer-center {
                font-family: 'Cairo', 'Outfit', sans-serif;
                font-weight: 600;
                color: #71717a;
                text-align: center;
                white-space: nowrap !important;
                flex: 1;
            }
            .doc-footer-right {
                font-family: 'Outfit', sans-serif;
                font-weight: 700;
                color: #a1a1aa;
                direction: ltr !important;
                text-align: right;
                white-space: nowrap !important;
                flex: 1;
            }
        `;
    },

    loadJsPdf() {
        if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
        if (window._dentJsPdfPromise) return window._dentJsPdfPromise;
        window._dentJsPdfPromise = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
            script.crossOrigin = 'anonymous';
            script.onload = () => {
                if (window.jspdf && window.jspdf.jsPDF) resolve(window.jspdf.jsPDF);
                else reject(new Error('فشل تهيئة مكتبة jsPDF.'));
            };
            script.onerror = () => {
                window._dentJsPdfPromise = null;
                reject(new Error('تعذر تحميل مكتبة إنشاء الـ PDF.'));
            };
            document.head.appendChild(script);
        });
        return window._dentJsPdfPromise;
    },

    loadHtmlToImage() {
        if (window.htmlToImage) return Promise.resolve(window.htmlToImage);
        if (window._dentHtmlToImagePromise) return window._dentHtmlToImagePromise;
        window._dentHtmlToImagePromise = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'https://cdnjs.cloudflare.com/ajax/libs/html-to-image/1.11.11/html-to-image.min.js';
            script.crossOrigin = 'anonymous';
            script.onload = () => resolve(window.htmlToImage);
            script.onerror = () => {
                window._dentHtmlToImagePromise = null;
                reject(new Error('تعذر تحميل مكتبة معالجة الصور.'));
            };
            document.head.appendChild(script);
        });
        return window._dentHtmlToImagePromise;
    },

    estimateQuestionHeight(q, includeExplanations = true, isComfortable = false) {
        // Base container overhead: padding + border + badge
        let h = isComfortable ? 28 : 24;
        const rawQuestion = String(q?.question || '').trim();
        const cleanQuestion = this.stripQuestionPrefix(rawQuestion);
        const qLen = cleanQuestion.length;
        // Characters per line in ~385px column
        const qLines = Math.max(1, Math.ceil(qLen / (isComfortable ? 46 : 52)));
        h += (qLines * (isComfortable ? 15 : 13)) + (isComfortable ? 4 : 2);

        const qType = q?.type || 'mcq';
        if (qType === 'card' || qType === 'short' || qType === 'info') {
            const rawAns = String(q?.answer || '');
            const textOnly = rawAns.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
            const brLines = (rawAns.match(/<br\s*\/?>/gi) || []).length;
            const liLines = (rawAns.match(/<li[\s>]/gi) || []).length;
            const nlLines = (rawAns.match(/\n/g) || []).length;
            const explicitLines = brLines + liLines + nlLines;
            const textWrapLines = Math.max(1, Math.ceil(textOnly.length / 48));
            const estimatedLines = Math.min(Math.max(explicitLines, textWrapLines), 16);
            h += 12 + (estimatedLines * (isComfortable ? 15 : 13));
        } else {
            const opts = Array.isArray(q?.options) ? q.options : [];
            opts.forEach(opt => {
                const cleanOpt = this.stripOptionPrefix(opt);
                const optLen = cleanOpt.length;
                const optLines = Math.max(1, Math.ceil(optLen / (isComfortable ? 42 : 46)));
                const baseH = isComfortable ? 24 : 21;
                const lineH = isComfortable ? 16 : 14;
                h += baseH + ((optLines - 1) * lineH);
            });
        }

        if (includeExplanations && q?.explanation) {
            const exp = String(q.explanation).trim();
            if (exp) {
                const expClean = exp.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
                const expLines = Math.max(1, Math.ceil(expClean.length / (isComfortable ? 46 : 50)));
                h += 8 + (expLines * (isComfortable ? 14 : 12));
            }
        }

        return h + (isComfortable ? 8 : 3);
    },

    calculateSmartPages(questions, includeExplanations = true) {
        if (!Array.isArray(questions) || questions.length === 0) return [];
        const n = questions.length;
        // Allow up to 26 questions per page for compact MCQs, or 16 with explanations
        const maxPerPage = includeExplanations ? 16 : 26;

        const estH = (q, isComfortable) => this.estimateQuestionHeight(q, includeExplanations, isComfortable);

        const pageFits = (sliceStart, sliceEnd, pIdx) => {
            const count = sliceEnd - sliceStart;
            if (count === 0) return false;
            if (count === 1) return true;
            if (count > maxPerPage) return false;
            // Maximum safe column height with 80px safety buffer above footer
            const limit = (pIdx === 0) ? 910 : 930;
            const isComfortable = (count <= 8);
            let c1 = 0, c2 = 0;
            for (let i = sliceStart; i < sliceEnd; i++) {
                const h = estH(questions[i], isComfortable);
                if (c1 <= c2) c1 += h;
                else c2 += h;
            }
            return (c1 <= limit && c2 <= limit);
        };

        for (let P = 1; P <= n; P++) {
            const memo = new Map();

            const findPartition = (startIdx, pageIdx) => {
                const key = `${startIdx}:${pageIdx}`;
                if (memo.has(key)) return memo.get(key);

                const remPages = P - pageIdx;
                const remQs = n - startIdx;

                if (remPages === 1) {
                    if (pageFits(startIdx, n, pageIdx)) {
                        const res = [remQs];
                        memo.set(key, res);
                        return res;
                    }
                    memo.set(key, null);
                    return null;
                }

                const maxCandidate = Math.min(maxPerPage, remQs - remPages + 1);
                const candidates = [];
                for (let cnt = 1; cnt <= maxCandidate; cnt++) {
                    if (pageFits(startIdx, startIdx + cnt, pageIdx)) {
                        candidates.push(cnt);
                    }
                }

                // Balance remaining questions evenly across remaining pages
                const ideal = remQs / remPages;
                candidates.sort((a, b) => Math.abs(a - ideal) - Math.abs(b - ideal));

                for (const cnt of candidates) {
                    const sub = findPartition(startIdx + cnt, pageIdx + 1);
                    if (sub !== null) {
                        const res = [cnt, ...sub];
                        memo.set(key, res);
                        return res;
                    }
                }

                memo.set(key, null);
                return null;
            };

            const part = findPartition(0, 0);
            if (part !== null) {
                const pages = [];
                let cur = 0;
                for (const cnt of part) {
                    pages.push(questions.slice(cur, cur + cnt));
                    cur += cnt;
                }
                return pages;
            }
        }

        return [questions];
    },

    renderQuizCardHtml(q, globalQIdx, includeExplanation) {
        const qType = q.type || 'mcq';
        const rawQuestion = String(q.question || '').trim();
        const cleanQuestion = this.stripQuestionPrefix ? this.stripQuestionPrefix(rawQuestion) : rawQuestion;
        const qText = this.escapeHtml(cleanQuestion);
        const chapter = this.escapeHtml(String(q.assignedChapter || '').trim());
        const isRtl = (this.detectQuestionLanguage(q) === 'ar');
        const rtlClass = isRtl ? ' is-rtl' : '';

        // Dynamic bilingual type label
        let typeLbl = 'MCQ';
        if (qType === 'tf') {
            typeLbl = isRtl ? 'صح / خطأ' : 'T / F';
        } else if (qType === 'card' || qType === 'short' || qType === 'info') {
            typeLbl = isRtl ? 'سؤال قصير' : 'Short Answer';
        }

        const chapHtml = chapter ? `<div class="quiz-q-chapter">${chapter}</div>` : '';

        const bodyLines = [`<div class="quiz-q-title${rtlClass}">${qText}</div>`];

        if (qType === 'mcq' || qType === 'tf') {
            let opts = Array.isArray(q.options) && q.options.length > 0 ? q.options : [];
            if (qType === 'tf' && opts.length === 0) {
                opts = ['صحيح', 'خاطئ'];
            }
            const cIdx = this.getCorrectOptionIndex(q, opts);
            const rtlLetters = ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح'];
            bodyLines.push(`<div class="quiz-options-list${rtlClass}">`);
            opts.forEach((opt, oIdx) => {
                const isC = (oIdx === cIdx);
                const optLetter = isRtl ? (rtlLetters[oIdx] || String.fromCharCode(65 + oIdx)) : String.fromCharCode(65 + oIdx);
                const rowCls = isC ? `quiz-opt-row is-correct${rtlClass}` : `quiz-opt-row${rtlClass}`;
                const cleanOptText = this.escapeHtml(this.stripOptionPrefix(opt));
                bodyLines.push(`
                    <div class="${rowCls}">
                        <span class="quiz-opt-letter">${optLetter}.</span>
                        <span class="quiz-opt-text">${cleanOptText}</span>
                    </div>
                `);
            });
            bodyLines.push('</div>');
        } else if (qType === 'card' || qType === 'short' || qType === 'info') {
            const ans = String(q.answer || q.content || '');
            const safeInlineHtml = (raw) => raw.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
            const ansRend = /<[a-z][\s\S]*>/i.test(ans)
                ? safeInlineHtml(ans)
                : this.escapeHtml(ans).replace(/\\n|\r?\n/g, '<br>');
            const lbl = isRtl ? 'الإجابة النموذجية:' : 'Model Answer:';
            bodyLines.push(`
                <div class="quiz-short-answer-box${rtlClass}">
                    <div class="quiz-short-answer-label">${lbl}</div>
                    <div class="quiz-short-answer-content${rtlClass}">${ansRend}</div>
                </div>
            `);
        }

        const exp = String(q.explanation || '').trim();
        if (includeExplanation && exp) {
            const expLbl = isRtl ? 'الشرح:' : 'Explanation:';
            const safeInlineHtml = (raw) => raw.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
            const expRend = /<[a-z][\s\S]*>/i.test(exp) ? safeInlineHtml(exp) : this.escapeHtml(exp);
            bodyLines.push(`
                <div class="quiz-explanation-box${rtlClass}">
                    <strong>${expLbl}</strong> ${expRend}
                </div>
            `);
        }

        return `
            <div class="quiz-q-block">
                <div class="quiz-q-top-row">
                    <div class="quiz-q-num-badge">
                        <span>Q${globalQIdx}</span>
                        <span class="quiz-type-badge">${typeLbl}</span>
                    </div>
                    ${chapHtml}
                </div>
                ${bodyLines.join('')}
            </div>
        `;
    },

    generateExamBookletHtml(quizData, includeExplanations = true) {
        const quizName = this.escapeHtml(quizData.quiz_name || quizData.title || 'اختبار تجريبي');
        const subjectName = this.escapeHtml(quizData.subject_name || 'مادة دراسية');
        const allQuestions = Array.isArray(quizData.questions) ? quizData.questions : [];
        const qCount = allQuestions.length;
        const isDocRtl = (this.detectQuestionLanguage(allQuestions[0] || {}) === 'ar');

        const pages = this.calculateSmartPages(allQuestions, includeExplanations);
        const totalPages = pages.length;

        let globalQIdx = 1;
        const renderedPages = [];

        pages.forEach((pageQs, pIdx0) => {
            const pIdx = pIdx0 + 1;
            const n = pageQs.length;

            // Dynamically check if page comfortably fits without overflowing
            let testCol1 = 0;
            let testCol2 = 0;
            pageQs.forEach((q) => {
                const h = this.estimateQuestionHeight(q, includeExplanations, true);
                if (testCol1 <= testCol2) testCol1 += h;
                else testCol2 += h;
            });
            const pageLimit = (pIdx === 1) ? 910 : 930;
            const isComfortable = (Math.max(testCol1, testCol2) <= pageLimit);
            const densityClass = isComfortable ? ' density-comfortable' : ' density-compact';

            const col1Cards = [];
            const col2Cards = [];
            let col1H = 0;
            let col2H = 0;

            pageQs.forEach((q) => {
                const cardHtml = this.renderQuizCardHtml(q, globalQIdx, includeExplanations);
                globalQIdx++;
                const h = this.estimateQuestionHeight(q, includeExplanations, isComfortable);
                if (col1H <= col2H) {
                    col1Cards.push(cardHtml);
                    col1H += h;
                } else {
                    col2Cards.push(cardHtml);
                    col2H += h;
                }
            });

            const columnsHtml = `
                <div class="page-two-columns${densityClass}">
                    <div class="col-half">${col1Cards.join('')}</div>
                    <div class="col-half">${col2Cards.join('')}</div>
                </div>
            `;

            let headerHtml = '';
            const qCountLabel = isDocRtl ? `${qCount} أسئلة` : `${qCount} Questions`;
            const continueLabel = isDocRtl ? `تابع • ${qCountLabel}` : `Cont. • ${qCountLabel}`;
            const pageOfLabel = isDocRtl ? `صفحة ${pIdx} من ${totalPages}` : `Page ${pIdx} of ${totalPages}`;

            if (pIdx === 1) {
                headerHtml = `
                    <div class="doc-header">
                        <div class="doc-titles">
                            <div class="doc-main-heading" dir="auto"><bdi>${quizName}</bdi></div>
                            <div class="doc-sub-heading" dir="auto"><bdi>${subjectName}</bdi></div>
                        </div>
                        <div class="doc-meta-badge">
                            <span class="period" dir="ltr">${qCountLabel}</span>
                        </div>
                    </div>
                `;
            } else {
                headerHtml = `
                    <div class="doc-header doc-header-compact">
                        <div class="doc-titles">
                            <div class="doc-compact-heading" dir="auto"><bdi>${quizName}</bdi></div>
                            <div class="doc-compact-sub" dir="auto"><bdi>${subjectName}</bdi></div>
                        </div>
                        <div class="doc-meta-badge">
                            <span class="period" dir="ltr">${continueLabel}</span>
                        </div>
                    </div>
                `;
            }

            const docFooterBrand = 'dent2025.com';
            const footerHtml = `
                <div class="doc-footer">
                    <span class="doc-footer-left">${docFooterBrand}</span>
                    <span class="doc-footer-center">${pageOfLabel}</span>
                    <span class="doc-footer-right">${docFooterBrand}</span>
                </div>
            `;

            renderedPages.push(`
                <div class="a4-page-sheet${densityClass}" id="quiz-page-${pIdx}" data-page="${pIdx}">
                    <div class="page-inner-content">
                        ${headerHtml}
                        ${columnsHtml}
                    </div>
                    ${footerHtml}
                </div>
            `);
        });

        return {
            pagesCount: totalPages,
            fullHtml: `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
    <meta charset="UTF-8">
    <title>${quizName}</title>
    <style>${this.getQuizExportCss()}</style>
</head>
<body>
    ${renderedPages.join('')}
</body>
</html>`,
            pagesJoinedHtml: renderedPages.join('')
        };
    },

    async exportQuizBooklet(quizId) {
        this.showLoading(true);
        try {
            const res = await fetch(API_BASE + '/backend/api_ai_exam.php?action=get&id=' + encodeURIComponent(quizId), {
                headers: { 'X-Admin-Pass': this.pass || '' }
            });
            const json = await res.json();
            this.showLoading(false);
            if (json && json.success && json.data) {
                this.openQuizExportModal(json.data);
            } else {
                this.showToast(json?.message || 'تعذر تحميل بيانات الاختبار للتصدير', true);
            }
        } catch (err) {
            this.showLoading(false);
            console.error('Error fetching quiz for export:', err);
            this.showToast('خطأ أثناء تحميل بيانات الاختبار للتصدير', true);
        }
    },

    openQuizExportModal(quizData) {
        if (!quizData || !Array.isArray(quizData.questions) || quizData.questions.length === 0) {
            this.showToast('لا توجد أسئلة متاحة في هذا الاختبار للتصدير', true);
            return;
        }
        this.currentExportQuizData = quizData;

        const questions = quizData.questions;
        const totalQ = questions.length;
        const initialIncExp = false;
        const pages = this.calculateSmartPages(questions, initialIncExp);
        const totalPages = pages.length;

        // Preload export libraries in parallel immediately
        this.loadHtmlToImage().catch(() => {});
        this.loadJsPdf().catch(() => {});

        let modal = document.getElementById('admin-quiz-export-modal');
        if (modal) modal.remove();

        modal = document.createElement('div');
        modal.id = 'admin-quiz-export-modal';
        modal.style.cssText = 'position: fixed; inset: 0; background: rgba(10, 10, 15, 0.85); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); z-index: 999999; display: flex; justify-content: center; align-items: center; direction: rtl; font-family: "Outfit", "Noto Kufi Arabic", sans-serif; padding: 16px; box-sizing: border-box;';

        const getSummaryText = (pgs) => {
            const count = pgs.length;
            if (count === 1) return 'صفحة A4 واحدة';
            if (count === 2) return 'صفحتان A4';
            if (count >= 3 && count <= 10) return `${count} صفحات A4`;
            return `${count} صفحة A4`;
        };

        modal.innerHTML = `
            <style>@keyframes adminSpin { to { transform: rotate(360deg); } }</style>
            <div style="background: #18181b; border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 18px; padding: 22px; width: 100%; max-width: 460px; box-shadow: 0 25px 60px rgba(0,0,0,0.8); color: #fff; box-sizing: border-box;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom: 14px; border-bottom: 1px solid rgba(255,255,255,0.08); padding-bottom: 12px;">
                    <div>
                        <h3 style="margin: 0; font-size: 1.05rem; font-weight: 700; color: #f8fafc; line-height: 1.3;">تصدير الاختبار (كتيب A4)</h3>
                        <div style="font-size: 0.78rem; color: #94a3b8; margin-top: 4px;">${this.escapeHtml(quizData.quiz_name || quizData.title)}</div>
                    </div>
                    <button type="button" onclick="AdminApp.closeQuizExportModal()" style="background:rgba(255,255,255,0.08); border:1px solid rgba(255,255,255,0.12); color:#e2e8f0; width:32px; height:32px; border-radius:9px; display:flex; align-items:center; justify-content:center; font-size:1.2rem; cursor:pointer; transition:all 0.2s;" onmouseover="this.style.background='rgba(255,255,255,0.18)'; this.style.color='#fff';" onmouseout="this.style.background='rgba(255,255,255,0.08)'; this.style.color='#e2e8f0';">×</button>
                </div>

                <!-- Quiz Layout Info Card -->
                <div style="background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 11px 13px; margin-bottom: 14px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                        <span style="font-size: 0.76rem; color: #a1a1aa; font-weight: 600;">عدد الأسئلة:</span>
                        <span style="font-size: 0.82rem; color: #f4f4f5; font-weight: 700;">${totalQ} سؤالاً</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                        <span style="font-size: 0.76rem; color: #a1a1aa; font-weight: 600; white-space: nowrap;">توزيع الصفحات:</span>
                        <span id="admin-export-page-summary" style="font-size: 0.82rem; color: #f4f4f5; font-weight: 700; white-space: nowrap;">${getSummaryText(pages)}</span>
                    </div>
                </div>

                <!-- Options -->
                <label style="display: flex; align-items: center; gap: 9px; padding: 9px 12px; background: rgba(255, 255, 255, 0.03); border: 1px solid rgba(255, 255, 255, 0.07); border-radius: 10px; font-size: 0.80rem; color: #cbd5e1; cursor: pointer; user-select: none; margin-bottom: 16px;">
                    <input type="checkbox" id="admin-export-inc-exp" style="accent-color: #6366f1; width: 16px; height: 16px; cursor: pointer;">
                    <span>تضمين الشروحات وتوضيح الإجابات (Explanation)</span>
                </label>

                <!-- Action Buttons Grid (PDF & Copy Image) -->
                <div id="admin-export-buttons-grid" style="display: grid; grid-template-columns: ${totalPages === 1 ? '1fr 1fr' : '1fr'}; gap: 10px; margin-bottom: 6px;">
                    <button type="button" id="admin-export-pdf-btn" style="width: 100%; height: 48px; background: #27272a; color: #ffffff; border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 12px; cursor: pointer; font-family: inherit; font-weight: 600; font-size: 0.88rem; transition: all 0.2s; display: flex; align-items: center; justify-content: center; gap: 8px; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25);" onmouseover="this.style.background='#3f3f46';" onmouseout="this.style.background='#27272a';">
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#f87171" stroke-width="2" style="flex-shrink:0;"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>
                        <span style="white-space: nowrap;">ملف PDF</span>
                    </button>

                    <button type="button" id="admin-export-img-btn" style="width: 100%; height: 48px; background: #27272a; color: #ffffff; border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 12px; cursor: pointer; font-family: inherit; font-weight: 600; font-size: 0.88rem; transition: all 0.2s; display: ${totalPages === 1 ? 'flex' : 'none'}; align-items: center; justify-content: center; gap: 8px; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25);" onmouseover="this.style.background='#3f3f46';" onmouseout="this.style.background='#27272a';">
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#60a5fa" stroke-width="2" style="flex-shrink:0;"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
                        <span style="white-space: nowrap;">نسخ كصورة</span>
                    </button>
                </div>
                <div id="admin-export-hint-text" style="font-size: 0.74rem; color: #94a3b8; text-align: center; margin: 4px 0 14px 0;">${totalPages === 1 ? 'اختر ملف PDF للإرسال أو نسخ كصورة للصق الفوري في واتساب وتيليجرام' : 'تصدير الاختبار ككتيب أكاديمي منظم بصيغة PDF'}</div>

                <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 10px;">
                    <button type="button" id="admin-export-print-btn" style="padding: 7px 14px; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.12); color: #e2e8f0; border-radius: 8px; cursor: pointer; font-family: inherit; font-size: 0.82rem; font-weight: 500; transition: all 0.2s;">طباعة مباشرة</button>
                    <button type="button" onclick="AdminApp.closeQuizExportModal()" style="padding: 7px 16px; background: #27272a; border: 1px solid rgba(255,255,255,0.1); color: #a1a1aa; border-radius: 8px; cursor: pointer; font-family: inherit; font-size: 0.82rem; font-weight: 500; transition: all 0.2s;" onmouseover="this.style.background='rgba(255,255,255,0.12)'; this.style.color='#fff';" onmouseout="this.style.background='rgba(255,255,255,0.08)'; this.style.color='#a1a1aa';">إلغاء</button>
                </div>
            </div>
        `;

        document.body.appendChild(modal);

        const expToggle = document.getElementById('admin-export-inc-exp');
        if (expToggle) {
            expToggle.addEventListener('change', () => {
                const freshPages = this.calculateSmartPages(questions, expToggle.checked);
                const sumEl = document.getElementById('admin-export-page-summary');
                if (sumEl) sumEl.innerText = getSummaryText(freshPages);
                const gridEl = document.getElementById('admin-export-buttons-grid');
                const imgBtnEl = document.getElementById('admin-export-img-btn');
                const hintEl = document.getElementById('admin-export-hint-text');
                const isSingle = (freshPages.length === 1);
                if (gridEl) gridEl.style.gridTemplateColumns = isSingle ? '1fr 1fr' : '1fr';
                if (imgBtnEl) imgBtnEl.style.display = isSingle ? 'flex' : 'none';
                if (hintEl) {
                    hintEl.innerText = isSingle
                        ? 'اختر ملف PDF للإرسال أو نسخ كصورة للصق الفوري في واتساب وتيليجرام'
                        : 'تصدير الاختبار ككتيب أكاديمي منظم بصيغة PDF';
                }
            });
        }

        document.getElementById('admin-export-pdf-btn').addEventListener('click', () => {
            const incExp = !!document.getElementById('admin-export-inc-exp')?.checked;
            let targetTab = null;
            try {
                targetTab = window.open('about:blank', '_blank');
                if (targetTab) {
                    targetTab.document.write(`
                        <!DOCTYPE html>
                        <html lang="ar" dir="rtl">
                        <head>
                            <meta charset="UTF-8">
                            <title>جاري تجهيز الاختبار...</title>
                            <style>
                                body {
                                    margin: 0;
                                    background: #121212;
                                    color: #f8fafc;
                                    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
                                    display: flex;
                                    flex-direction: column;
                                    align-items: center;
                                    justify-content: center;
                                    height: 100vh;
                                    gap: 16px;
                                    user-select: none;
                                }
                                .spinner {
                                    width: 38px;
                                    height: 38px;
                                    border: 3px solid rgba(255, 255, 255, 0.15);
                                    border-top-color: #6366f1;
                                    border-radius: 50%;
                                    animation: spin 0.8s linear infinite;
                                }
                                @keyframes spin { to { transform: rotate(360deg); } }
                            </style>
                        </head>
                        <body>
                            <div class="spinner"></div>
                            <div style="font-size: 1.05rem; font-weight: 600;">جاري إنشاء وتجهيز كتيب الاختبار (PDF)...</div>
                            <div style="font-size: 0.82rem; color: #94a3b8;">سيتم فتح ملف الاختبار تلقائياً في هذه الصفحة فور اكتماله</div>
                        </body>
                        </html>
                    `);
                    targetTab.document.close();
                }
            } catch(e) {
                targetTab = null;
            }
            this.executeSaveQuizAsPdf(quizData, incExp, document.getElementById('admin-export-pdf-btn'), targetTab);
        });

        document.getElementById('admin-export-img-btn').addEventListener('click', () => {
            const incExp = !!document.getElementById('admin-export-inc-exp')?.checked;
            this.executeSaveQuizAsImage(quizData, incExp, document.getElementById('admin-export-img-btn'));
        });

        const printBtn = document.getElementById('admin-export-print-btn');
        if (printBtn) {
            printBtn.addEventListener('click', () => {
                const incExp = !!document.getElementById('admin-export-inc-exp')?.checked;
                this.executePrintQuiz(quizData, incExp);
            });
        }
    },

    closeQuizExportModal() {
        const modal = document.getElementById('admin-quiz-export-modal');
        if (modal) modal.remove();
    },

    async executeSaveQuizAsPdf(quizData, includeExplanations, btn, targetTab = null) {
        const origHtml = btn ? btn.innerHTML : '';
        const imgBtn = document.getElementById('admin-export-img-btn');
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation: adminSpin 0.8s linear infinite; flex-shrink: 0;"><circle cx="12" cy="12" r="10" stroke-opacity="0.25"></circle><path d="M12 2a10 10 0 0 1 10 10"></path></svg>
                <span style="white-space: nowrap;">جاري إنشاء PDF...</span>
            `;
        }
        if (imgBtn) imgBtn.disabled = true;

        let sandbox = null;
        try {
            const jsPdfPromise = this.loadJsPdf();
            const htmlToImage = await this.loadHtmlToImage();

            const { pagesJoinedHtml } = this.generateExamBookletHtml(quizData, includeExplanations);

            const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
                             (window.matchMedia && window.matchMedia('(max-width: 768px)').matches);
            const pdfPixelRatio = isMobile ? 1.3 : 1.5;

            sandbox = document.createElement('div');
            sandbox.id = 'dent-admin-quiz-sandbox';
            sandbox.style.cssText = 'position: fixed; top: 0; left: -9999px; width: 794px; min-width: 794px; max-width: 794px; overflow: hidden; background: #0b0b0e; z-index: -9999; pointer-events: none; opacity: 1; -webkit-text-size-adjust: 100%; text-size-adjust: 100%;';
            const sandboxCss = this.getQuizExportCss().replace(/(^|[\s,{}])html\s*,\s*body(?=[\s,{:]|$)/gi, '$1#dent-admin-quiz-sandbox').replace(/(^|[\s,{}])body(?=[\s,{:]|$)/gi, '$1#dent-admin-quiz-sandbox');
            sandbox.innerHTML = `<style>${sandboxCss}</style>` + pagesJoinedHtml;
            document.body.appendChild(sandbox);

            if (document.fonts && document.fonts.ready) {
                await document.fonts.ready;
            }
            await new Promise(r => setTimeout(r, 40));

            const pageEls = sandbox.querySelectorAll('.a4-page-sheet');
            const pageDataList = [];

            for (let i = 0; i < pageEls.length; i++) {
                const pageEl = pageEls[i];
                if (btn && btn.querySelector('span')) {
                    btn.querySelector('span').innerText = `معالجة صفحة ${i + 1} من ${pageEls.length}...`;
                }
                const pageH = Math.max(200, Math.ceil(pageEl.getBoundingClientRect().height));
                const dataUrl = await htmlToImage.toJpeg(pageEl, {
                    quality: 0.95,
                    pixelRatio: pdfPixelRatio,
                    width: 794,
                    height: pageH,
                    canvasWidth: Math.round(794 * pdfPixelRatio),
                    canvasHeight: Math.round(pageH * pdfPixelRatio),
                    skipFonts: true,
                    backgroundColor: '#121212',
                    style: {
                        boxShadow: 'none',
                        filter: 'none'
                    }
                });
                pageDataList.push({ dataUrl, heightPx: pageH });
            }

            sandbox.remove();
            sandbox = null;

            const jsPdfClass = await jsPdfPromise;
            const firstH_mm = Math.round((pageDataList[0].heightPx / 794) * 210 * 10) / 10;
            const pdf = (firstH_mm >= 210)
                ? new jsPdfClass('p', 'mm', [210, firstH_mm])
                : new jsPdfClass('l', 'mm', [firstH_mm, 210]);

            for (let i = 0; i < pageDataList.length; i++) {
                const item = pageDataList[i];
                const h_mm = Math.round((item.heightPx / 794) * 210 * 10) / 10;
                if (i > 0) {
                    if (h_mm >= 210) {
                        pdf.addPage([210, h_mm], 'p');
                    } else {
                        pdf.addPage([h_mm, 210], 'l');
                    }
                }
                pdf.setFillColor(18, 18, 18);
                pdf.rect(0, 0, 210, h_mm, 'F');
                pdf.addImage(item.dataUrl, 'JPEG', 0, 0, 210, h_mm, undefined, 'FAST');
            }

            const safeTitle = (quizData.quiz_name || quizData.title || 'Quiz').replace(/[\\/:*?"<>|]+/g, '_').trim();
            const fileName = `${safeTitle}_Dent2025.pdf`;
            const pdfBlob = pdf.output('blob');
            const file = new File([pdfBlob], fileName, { type: 'application/pdf' });

            this.closeQuizExportModal();
            await this.deliverQuizFile(file, pdfBlob, fileName, 'pdf', false, targetTab);

        } catch (err) {
            console.error('Admin quiz PDF export error:', err);
            if (targetTab && !targetTab.closed) {
                try { targetTab.close(); } catch(e) {}
            }
            this.showToast('حدث خطأ أثناء إنشاء ملف الـ PDF: ' + (err.message || err), true);
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = origHtml;
            }
            if (imgBtn) imgBtn.disabled = false;
        } finally {
            if (sandbox && sandbox.parentNode) sandbox.remove();
        }
    },

    async executeSaveQuizAsImage(quizData, includeExplanations, btn) {
        const origHtml = btn ? btn.innerHTML : '';
        const pdfBtn = document.getElementById('admin-export-pdf-btn');
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation: adminSpin 0.8s linear infinite; flex-shrink: 0;"><circle cx="12" cy="12" r="10" stroke-opacity="0.25"></circle><path d="M12 2a10 10 0 0 1 10 10"></path></svg>
                <span style="white-space: nowrap;">جاري النسخ...</span>
            `;
        }
        if (pdfBtn) pdfBtn.disabled = true;

        let sandbox = null;
        try {
            const htmlToImage = await this.loadHtmlToImage();
            const { pagesJoinedHtml } = this.generateExamBookletHtml(quizData, includeExplanations);

            const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
                             (window.matchMedia && window.matchMedia('(max-width: 768px)').matches);

            sandbox = document.createElement('div');
            sandbox.id = 'dent-admin-quiz-sandbox';
            sandbox.style.cssText = 'position: fixed; top: 0; left: -9999px; width: 794px; min-width: 794px; max-width: 794px; overflow: hidden; background: #0b0b0e; z-index: -9999; pointer-events: none; opacity: 1; -webkit-text-size-adjust: 100%; text-size-adjust: 100%;';
            const sandboxCss = this.getQuizExportCss().replace(/(^|[\s,{}])html\s*,\s*body(?=[\s,{:]|$)/gi, '$1#dent-admin-quiz-sandbox').replace(/(^|[\s,{}])body(?=[\s,{:]|$)/gi, '$1#dent-admin-quiz-sandbox');
            sandbox.innerHTML = `<style>${sandboxCss}</style><div id="dent-admin-capture-wrapper" style="display:flex; flex-direction:column; gap:12px; background:#0b0b0e; width:794px;">${pagesJoinedHtml}</div>`;
            document.body.appendChild(sandbox);

            if (document.fonts && document.fonts.ready) {
                await document.fonts.ready;
            }
            await new Promise(r => setTimeout(r, 60));

            const captureTarget = sandbox.querySelector('#dent-admin-capture-wrapper') || sandbox.querySelector('.a4-page-sheet');
            const width = 794;
            const height = captureTarget.offsetHeight || captureTarget.scrollHeight || 1120;

            // Safe pixel ratio scaling to prevent mobile GPU canvas memory exhaustion
            let pixelRatio = 2.0;
            if (isMobile || height > 2200) {
                pixelRatio = Math.min(2.0, Math.max(1.0, 3600 / height));
            }
            const canvasWidth = Math.round(width * pixelRatio);
            const canvasHeight = Math.round(height * pixelRatio);

            const blob = await htmlToImage.toBlob(captureTarget, {
                pixelRatio: pixelRatio,
                width: width,
                height: height,
                canvasWidth: canvasWidth,
                canvasHeight: canvasHeight,
                skipFonts: true,
                backgroundColor: '#121212',
                style: {
                    boxShadow: 'none',
                    filter: 'none'
                }
            });

            sandbox.remove();
            sandbox = null;

            if (!blob) throw new Error('فشل إنشاء ملف الصورة.');

            const safeTitle = (quizData.quiz_name || quizData.title || 'Quiz').replace(/[\\/:*?"<>|]+/g, '_').trim();
            const fileName = `${safeTitle}_Dent2025.png`;
            const file = new File([blob], fileName, { type: 'image/png' });

            this.closeQuizExportModal();

            // 1. Direct copy to system clipboard (desktop priority)
            let copiedToClipboard = false;
            if (!isMobile && navigator.clipboard && window.ClipboardItem) {
                try {
                    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
                    copiedToClipboard = true;
                } catch (cErr) {
                    console.warn('Clipboard write failed:', cErr);
                }
            }

            // 2. Deliver file (uses Web Share on mobile, download on desktop if copy not supported)
            await this.deliverQuizFile(file, blob, fileName, 'png', copiedToClipboard);

        } catch (err) {
            console.error('Admin quiz image export error:', err);
            this.showToast('حدث خطأ أثناء حفظ الصورة: ' + (err.message || err), true);
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = origHtml;
            }
            if (pdfBtn) pdfBtn.disabled = false;
        } finally {
            if (sandbox && sandbox.parentNode) sandbox.remove();
        }
    },

    executePrintQuiz(quizData, includeExplanations) {
        const { fullHtml } = this.generateExamBookletHtml(quizData, includeExplanations);
        this.closeQuizExportModal();

        let iframe = document.getElementById('admin-quiz-print-iframe');
        if (iframe) iframe.remove();

        iframe = document.createElement('iframe');
        iframe.id = 'admin-quiz-print-iframe';
        iframe.style.cssText = 'position:fixed; top:-9999px; left:-9999px; width:0; height:0; border:none;';
        document.body.appendChild(iframe);

        const doc = iframe.contentWindow.document;
        doc.open();
        doc.write(fullHtml);
        doc.close();

        iframe.contentWindow.focus();
        setTimeout(() => {
            iframe.contentWindow.print();
            setTimeout(() => iframe.remove(), 2500);
        }, 600);
    },

    async deliverQuizFile(file, blob, fileName, fileType, copiedToClipboard = false, targetTab = null) {
        const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
                         (window.matchMedia && window.matchMedia('(max-width: 768px)').matches && 'ontouchstart' in window);

        const blobUrl = URL.createObjectURL(blob);

        let openedSuccessfully = false;
        if (fileType === 'pdf') {
            if (targetTab && !targetTab.closed) {
                try {
                    targetTab.location.href = blobUrl;
                    openedSuccessfully = true;
                } catch(e) {
                    openedSuccessfully = false;
                }
            }
            if (!openedSuccessfully) {
                try {
                    const fallbackTab = window.open(blobUrl, '_blank');
                    if (fallbackTab) {
                        openedSuccessfully = true;
                    }
                } catch(e) {
                    openedSuccessfully = false;
                }
            }
            // If opening tab was blocked by browser, fallback to download
            if (!openedSuccessfully) {
                try {
                    const a = document.createElement('a');
                    a.href = blobUrl;
                    a.download = fileName;
                    document.body.appendChild(a);
                    a.click();
                    setTimeout(() => document.body.removeChild(a), 500);
                } catch(dlErr) {
                    console.warn('Fallback download failed:', dlErr);
                }
            }
        } else {
            // PNG branch:
            // 1. On mobile devices, use native Web Share API
            if (isMobile && navigator.canShare && navigator.canShare({ files: [file] })) {
                try {
                    await navigator.share({
                        files: [file]
                    });
                    setTimeout(() => URL.revokeObjectURL(blobUrl), 30000);
                    return;
                } catch(shareErr) {
                    if (shareErr.name !== 'AbortError') console.warn('Native share failed:', shareErr);
                }
            }

            // 2. Direct automatic browser download if image copy failed
            if (!copiedToClipboard) {
                try {
                    const a = document.createElement('a');
                    a.href = blobUrl;
                    a.download = fileName;
                    document.body.appendChild(a);
                    a.click();
                    setTimeout(() => document.body.removeChild(a), 500);
                } catch(dlErr) {
                    console.warn('Download failed:', dlErr);
                }
            }
        }

        // 3. Show sleek toast prompting to send, copy, or view (matching schedule export)
        this.showQuizExportToast(file, blob, fileName, fileType, blobUrl, copiedToClipboard, openedSuccessfully);

        // Keep blobUrl valid for at least 30 minutes so user can read/print/download from the new tab
        setTimeout(() => URL.revokeObjectURL(blobUrl), 30 * 60 * 1000);
    },

    showQuizExportToast(file, blob, fileName, fileType, blobUrl, copiedToClipboard = false, openedSuccessfully = true) {
        let old = document.getElementById('dent-admin-quiz-toast');
        if (old) old.remove();

        const canShareNative = !!(navigator.canShare && navigator.canShare({ files: [file] }));

        let mainTitle = '';
        let subText = '';

        if (fileType === 'png') {
            if (copiedToClipboard) {
                mainTitle = 'تم نسخ صورة الاختبار';
                subText = '(جاهزة للصق)';
            } else {
                mainTitle = 'تم تنزيل صورة الاختبار';
                subText = '';
            }
        } else {
            mainTitle = openedSuccessfully ? 'تم فتح ملف PDF في صفحة جديدة' : 'تم تنزيل ملف PDF';
            subText = '';
        }

        const toast = document.createElement('div');
        toast.id = 'dent-admin-quiz-toast';
        toast.style.cssText = 'position: fixed; bottom: 22px; left: 50%; transform: translateX(-50%); z-index: 9999999; background: rgba(13, 15, 20, 0.96); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 999px; padding: 7px 14px 7px 16px; box-shadow: 0 12px 36px rgba(0, 0, 0, 0.65), 0 2px 8px rgba(0, 0, 0, 0.4); color: #f8fafc; font-family: "Outfit", "Noto Kufi Arabic", sans-serif; direction: rtl; display: flex; align-items: center; justify-content: space-between; gap: 10px; max-width: min(540px, calc(100vw - 20px)); width: max-content; box-sizing: border-box; opacity: 1; transition: opacity 0.25s ease, transform 0.25s ease;';

        toast.innerHTML = `
            <style>
                #dent-admin-quiz-toast .dent-toast-btn {
                    padding: 4px 9px;
                    background: rgba(255, 255, 255, 0.04);
                    border: 1px solid rgba(255, 255, 255, 0.08);
                    color: #cbd5e1;
                    text-decoration: none;
                    border-radius: 7px;
                    font-family: inherit;
                    font-size: 0.74rem;
                    font-weight: 500;
                    display: inline-flex;
                    align-items: center;
                    gap: 4px;
                    cursor: pointer;
                    transition: all 0.15s ease;
                    white-space: nowrap;
                    line-height: 1.3;
                    box-sizing: border-box;
                }
                #dent-admin-quiz-toast .dent-toast-btn:hover {
                    background: rgba(255, 255, 255, 0.09);
                    border-color: rgba(255, 255, 255, 0.16);
                    color: #ffffff;
                }
                #dent-admin-quiz-toast .dent-toast-actions {
                    display: flex;
                    align-items: center;
                    gap: 6px;
                    flex-shrink: 0;
                    padding-left: 2px;
                }
            </style>
            <div onclick="document.getElementById('dent-admin-quiz-toast')?.remove()" style="display: flex; align-items: center; gap: 7px; min-width: 0; flex-shrink: 0; cursor: pointer;" title="إغلاق التنبيه">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0;"><polyline points="20 6 9 17 4 12"></polyline></svg>
                <span style="font-weight: 600; font-size: 0.82rem; color: #f8fafc; white-space: nowrap;">${mainTitle}</span>
                ${subText ? `<span style="font-size: 0.72rem; color: #64748b; white-space: nowrap;">${subText}</span>` : ''}
            </div>
            <div class="dent-toast-actions">
                ${canShareNative ? `
                    <button id="dent-admin-toast-share-btn" type="button" class="dent-toast-btn" title="مشاركة">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line></svg>
                        <span>مشاركة</span>
                    </button>
                ` : ''}
                ${(fileType === 'png' && copiedToClipboard) ? `
                    <a href="${blobUrl}" download="${fileName}" class="dent-toast-btn" title="تنزيل كملف">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                        <span>حفظ</span>
                    </a>
                ` : ''}
                <button id="dent-admin-toast-copy-link-btn" type="button" class="dent-toast-btn" title="نسخ رابط الاختبار المباشر (قصير وأنيق)">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line></svg>
                    <span>رابط الاختبار</span>
                </button>
                <a href="${blobUrl}" target="_blank" rel="noopener noreferrer" class="dent-toast-btn" title="عرض الملف">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
                    <span>عرض</span>
                </a>
            </div>
        `;

        document.body.appendChild(toast);

        const qid = this.currentExportQuizData?.id || '';
        const origin = (window.location && window.location.origin) ? window.location.origin : 'https://dent2025.com';
        const shortUrl = qid ? `${origin}/quiz/${encodeURIComponent(qid)}` : '';

        const copyLinkBtn = document.getElementById('dent-admin-toast-copy-link-btn');
        if (copyLinkBtn && shortUrl) {
            copyLinkBtn.onclick = () => {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(shortUrl).then(() => {
                        this.showToast('تم نسخ رابط الاختبار المباشر بنجاح!');
                    }).catch(() => {
                        prompt('انسخ رابط الاختبار المباشر:', shortUrl);
                    });
                } else {
                    prompt('انسخ رابط الاختبار المباشر:', shortUrl);
                }
            };
        }

        if (canShareNative) {
            const shareBtn = document.getElementById('dent-admin-toast-share-btn');
            if (shareBtn) {
                shareBtn.onclick = async () => {
                    try {
                        await navigator.share({
                            files: [file]
                        });
                    } catch(e) {}
                };
            }
        }

        setTimeout(() => {
            if (toast && toast.parentNode) toast.remove();
        }, 4500);
    },

    // --- CACHE & PRE-WARM MANAGEMENT METHODS ---
    aiExamUrl(action) {
        return `${AI_API_BASE}?action=${encodeURIComponent(action)}`;
    },

    loadCacheStats() {
        const hasCached = !!this.cacheStatsData;
        if (hasCached) {
            this.renderCacheTab(this.cacheStatsData);
        } else {
            this.showLoading(true);
        }

        fetch(this.aiExamUrl('get_cache_stats'), {
            headers: { 'X-Admin-Pass': this.pass || '' }
        })
        .then(r => r.json())
        .then(res => {
            if (!hasCached) this.showLoading(false);
            if (res.success && res.data) {
                this.cacheStatsData = res.data;
                this.renderCacheTab(res.data);
            } else if (!hasCached) {
                this.showToast(res.message || 'فشل جلب إحصائيات الكاش', true);
            }
        })
        .catch(err => {
            if (!hasCached) {
                this.showLoading(false);
                console.error('Error loading cache stats:', err);
                this.showToast('خطأ في الاتصال بالسيرفر أثناء جلب الكاش', true);
            }
        });
    },

    scanDriveCatalog(force = true) {
        this.showLoading(true);
        const url = this.aiExamUrl('scan_cache_catalog') + (force ? '&force=1' : '');
        fetch(url, {
            headers: { 'X-Admin-Pass': this.pass || '' }
        })
        .then(async r => {
            const json = await r.json().catch(() => null);
            if (!r.ok && !json) throw new Error(`HTTP ${r.status}`);
            return json;
        })
        .then(res => {
            this.showLoading(false);
            if (res && res.success && res.data) {
                const pruned = Number(res.data.pruned_count || 0);
                const failedFolders = Number(res.data.failed_folders_count || 0);
                let toastMsg = 'تم تحديث وفهرسة ملفات قوقل درايف بنجاح';
                if (pruned > 0) {
                    toastMsg += ` (تم تنظيف ${pruned} ملف محذوف من Drive)`;
                } else if (failedFolders > 0) {
                    toastMsg += ` (تعذر فحص ${failedFolders} مجلد — تم الحفاظ على الكاش الحالي)`;
                }
                this.showToast(toastMsg, failedFolders > 0);
                if (res.data.stats) {
                    this.cacheStatsData = res.data.stats;
                    this.renderCacheTab(res.data.stats);
                } else {
                    this.loadCacheStats();
                }
            } else {
                this.showToast(res?.message || res?.data?.message || 'فشل فحص الفهرس', true);
            }
        })
        .catch(err => {
            this.showLoading(false);
            console.error('Error scanning catalog:', err);
            this.showToast('خطأ في الاتصال أثناء فحص الفهرس: ' + (err.message || ''), true);
        });
    },

    migrateCacheHierarchy() {
        this.showLoading(true);
        fetch(this.aiExamUrl('migrate_cache_structure'), {
            headers: { 'X-Admin-Pass': this.pass || '' }
        })
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (res.success && res.data) {
                const moved = Number(res.data.migrated || 0);
                const errors = Array.isArray(res.data.errors) ? res.data.errors.length : 0;
                const message = res.data.message || (moved > 0
                    ? `تم تنظيم المجلدات بنجاح (${moved} ملف تم نقله)`
                    : 'الكاش منظم مسبقاً؛ تم تحديث بيانات التصنيف.');
                this.showToast(errors > 0 ? `${message} (${errors} ملاحظة)` : message, errors > 0);
                if (res.data.stats) {
                    this.cacheStatsData = res.data.stats;
                    this.renderCacheTab(res.data.stats);
                } else {
                    this.loadCacheStats();
                }
            } else {
                this.showToast(res.message || 'فشل تنظيم المجلدات', true);
            }
        })
        .catch(err => {
            this.showLoading(false);
            console.error('Error migrating cache hierarchy:', err);
            this.showToast('خطأ في الاتصال أثناء تنظيم المجلدات', true);
        });
    },

    prewarmSingleFile(fileId, fileName, subjectName, subjectId, specialty = '', year = '', semester = '') {
        if (!fileId) return;
        if (!specialty && this.focusMode && this.focusMode.enabled) {
            specialty = this.focusMode.specialty || '';
            year = this.focusMode.year || '';
            semester = this.focusMode.semester || '';
        }
        this.showLoading(true);
        fetch(this.aiExamUrl('prewarm_single_file'), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Admin-Pass': this.pass || ''
            },
            body: JSON.stringify({
                password: this.pass,
                file_id: fileId,
                file_name: fileName || 'ملف مقرر',
                subject_name: subjectName || 'مادة دراسية',
                subject_id: subjectId || null,
                specialty: specialty,
                year: year,
                semester: semester
            })
        })
        .then(r => r.json())
        .then(res => {
            this.showLoading(false);
            if (res.success) {
                this.showToast(`تم استخراج وتخزين (${fileName}) بنجاح`);
                if (res.data && res.data.stats) {
                    this.cacheStatsData = res.data.stats;
                    this.renderCacheTab(res.data.stats);
                } else {
                    this.loadCacheStats();
                }
            } else {
                const rawErr = res?.data?.message ?? res?.message;
                const errMsg = (rawErr && typeof rawErr === 'object') ? (rawErr.message || JSON.stringify(rawErr)) : (rawErr || 'فشل استخراج الملف');
                this.showToast(errMsg, true);
                const nextStats = res?.data?.stats || (res?.message && typeof res.message === 'object' ? res.message.stats : null);
                if (nextStats) {
                    this.cacheStatsData = nextStats;
                    this.renderCacheTab(nextStats);
                } else {
                    this.loadCacheStats();
                }
            }
        })
        .catch(err => {
            this.showLoading(false);
            console.error('Error prewarming single file:', err);
            this.showToast('خطأ في الاتصال أثناء استخراج الملف', true);
        });
    },

    prewarmUncachedByIndex(idx) {
        const u = (this._renderedUncachedFiles || [])[idx];
        if (!u || !u.file_id) return;
        this.prewarmSingleFile(
            u.file_id,
            u.file_name || u.file_id,
            u.subject_name || 'مادة دراسية',
            u.subject_id || '',
            u.specialty || '',
            u.year || '',
            u.semester || ''
        );
    },

    retryFailedByIndex(idx) {
        const f = (this._renderedFailedFiles || [])[idx];
        if (!f || !f.file_id) return;
        this.prewarmSingleFile(
            f.file_id,
            f.file_name || f.file_id,
            f.subject_name || 'مادة دراسية',
            f.subject_id || '',
            f.specialty || '',
            f.year || '',
            f.semester || ''
        );
    },

    reextractBrokenByIndex(idx) {
        const f = (this._renderedCachedFiles || [])[idx];
        if (!f || !f.file_id) return;
        this.prewarmSingleFile(
            f.file_id,
            f.file_name || f.file_id,
            f.subject_name || 'مادة دراسية',
            f.subject_id || '',
            f.specialty || '',
            f.year || '',
            f.semester || ''
        );
    },

    matchesFocusTrack(item) {
        if (!this.focusMode || !this.focusMode.enabled) return true;
        const fSpec = (this.focusMode.specialty || '').toLowerCase().trim();
        const fYear = String(this.focusMode.year !== null && this.focusMode.year !== undefined ? this.focusMode.year : '');
        const fSem = String(this.focusMode.semester !== null && this.focusMode.semester !== undefined ? this.focusMode.semester : '');

        const itemSpec = (item.specialty || '').toLowerCase().trim();
        // Strict specialty match
        if (itemSpec !== fSpec) return false;

        // Pre-Med has only 1 foundation year (accepts 0, 1, '0', '1')
        if (fSpec === 'pre-med' || itemSpec === 'pre-med') {
            // Foundation track year matches
        } else {
            const itemYear = String(item.year !== null && item.year !== undefined ? item.year : '');
            if (itemYear !== fYear) return false;
        }

        // Semester match
        const itemSem = String(item.semester !== null && item.semester !== undefined ? item.semester : '');
        if (itemSem !== fSem) return false;

        return true;
    },

    cacheSubTab: 'cached',
    cacheSearchQuery: '',
    cacheSubjectFilter: 'all',
    cacheIssuesOnly: false,

    switchCacheSubTab(tab, opts = {}) {
        this.cacheSubTab = tab;
        if (tab !== 'cached') {
            this.cacheIssuesOnly = false;
        }
        if (opts && opts.clearFilters) {
            this.cacheSearchQuery = '';
            this.cacheSubjectFilter = 'all';
            const searchInput = document.getElementById('cache-search-input');
            const subSel = document.getElementById('cache-subject-filter');
            if (searchInput) searchInput.value = '';
            if (subSel) subSel.value = 'all';
            this.renderCacheActiveLists();
        }
        const panelCached = document.getElementById('panel-cached-files');
        const panelUncached = document.getElementById('panel-uncached-files');
        const panelFailed = document.getElementById('panel-failed-files');
        const btnStored = document.getElementById('cache-tab-btn-stored');
        const btnPending = document.getElementById('cache-tab-btn-pending');
        const btnFailed = document.getElementById('cache-tab-btn-failed');
        const clearAllBtn = document.getElementById('btn-clear-all-cache');

        const inactiveCls = 'px-3 py-1.5 rounded-lg text-xs font-medium transition flex items-center gap-2 text-gray-400 hover:text-white hover:bg-white/5 border border-transparent';
        const activeCls = 'px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-2 bg-white/10 text-white border border-white/15';

        if (panelCached) panelCached.classList.toggle('hidden', tab !== 'cached');
        if (panelUncached) panelUncached.classList.toggle('hidden', tab !== 'uncached');
        if (panelFailed) panelFailed.classList.toggle('hidden', tab !== 'failed');

        if (btnStored) btnStored.className = (tab === 'cached') ? activeCls : inactiveCls;
        if (btnPending) btnPending.className = (tab === 'uncached') ? activeCls : inactiveCls;
        if (btnFailed) btnFailed.className = (tab === 'failed') ? activeCls : inactiveCls;
        if (clearAllBtn) clearAllBtn.classList.toggle('hidden', tab !== 'cached');

        if (opts && opts.scroll) {
            const targetBtn = tab === 'failed' ? btnFailed : (tab === 'uncached' ? btnPending : btnStored);
            const targetPanel = tab === 'failed' ? panelFailed : (tab === 'uncached' ? panelUncached : panelCached);
            const anchor = targetBtn || targetPanel;
            if (anchor && typeof anchor.scrollIntoView === 'function') {
                anchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
            if (targetPanel) {
                targetPanel.classList.add('ring-1', 'ring-white/25', 'rounded-lg');
                setTimeout(() => targetPanel.classList.remove('ring-1', 'ring-white/25', 'rounded-lg'), 1400);
            }
        }
    },

    viewCacheIssuesInTable() {
        this.cacheIssuesOnly = true;
        this.cacheSearchQuery = '';
        this.cacheSubjectFilter = 'all';
        const searchInput = document.getElementById('cache-search-input');
        const subSel = document.getElementById('cache-subject-filter');
        if (searchInput) searchInput.value = '';
        if (subSel) subSel.value = 'all';
        this.switchCacheSubTab('cached', { scroll: true });
        this.renderCachedFilesListOnly();
    },

    onCacheSearch(query) {
        this.cacheSearchQuery = (query || '').toLowerCase().trim();
        if (this.lastCacheData) {
            this.renderCacheActiveLists();
        }
    },

    onCacheSubjectFilter(subject) {
        this.cacheSubjectFilter = subject || 'all';
        if (this.lastCacheData) {
            this.renderCacheActiveLists();
        }
    },

    filterCacheItems(items) {
        let out = items || [];
        if (this.cacheSubjectFilter && this.cacheSubjectFilter !== 'all') {
            out = out.filter(f => f.subject_name === this.cacheSubjectFilter);
        }
        if (this.cacheSearchQuery) {
            const q = this.cacheSearchQuery;
            out = out.filter(f => {
                const sName = (f.subject_name || '').toLowerCase();
                const fName = (f.file_name || '').toLowerCase();
                const fId = (f.file_id || '').toLowerCase();
                const relPath = (f.rel_path || '').toLowerCase();
                const errStr = (f.error || f.last_error || '').toLowerCase();
                return sName.includes(q) || fName.includes(q) || fId.includes(q) || relPath.includes(q) || errStr.includes(q);
            });
        }
        return out;
    },

    renderCacheActiveLists() {
        if (!this.lastCacheData) return;
        const isFocused = Boolean(this.focusMode && this.focusMode.enabled);
        const uncachedFiles = (this.lastCacheData.uncached_files || []).filter(u => this.matchesFocusTrack(u));
        const failedFiles = (this.lastCacheData.failed_files || []).filter(f => this.matchesFocusTrack(f));
        this.renderCachedFilesListOnly();
        this.renderUncachedFilesList(uncachedFiles, isFocused);
        this.renderFailedFilesList(failedFiles, isFocused);
    },

    getTrackBadge(spec, year, sem) {
        const s = (spec || '').toLowerCase().trim();
        const y = (year !== null && year !== undefined && year !== '') ? year : 1;
        const sm = (sem !== null && sem !== undefined && sem !== '') ? sem : 1;
        if (s === 'pre-med') {
            return `<span class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-white/[0.06] text-purple-200 border border-purple-500/20">تحضيري - ف${sm}</span>`;
        } else if (s === 'medicine') {
            return `<span class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-white/[0.06] text-emerald-200 border border-emerald-500/20">طب بشري - س${y} ف${sm}</span>`;
        } else if (s === 'unassigned') {
            return `<span class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-white/[0.06] text-gray-300 border border-white/10">غير مصنف</span>`;
        } else {
            return `<span class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-white/[0.06] text-sky-200 border border-sky-500/20">أسنان - س${y} ف${sm}</span>`;
        }
    },

    renderCacheTab(data) {
        this.lastCacheData = data;
        const countEl = document.getElementById('cache-count-display');
        const sizeEl = document.getElementById('cache-size-display');
        const healthMiniEl = document.getElementById('cache-health-mini');
        const uncachedCountEl = document.getElementById('uncached-count-display');
        const uncachedSubEl = document.getElementById('uncached-sub-display');
        const subsWithFilesEl = document.getElementById('subjects-with-files-display');
        const autoCheck = document.getElementById('cache-auto-prewarm');
        const scheduleSel = document.getElementById('cache-periodic-schedule');
        const lastScanLbl = document.getElementById('cache-last-scan-label');
        const lastCronLbl = document.getElementById('cache-last-cron-label');
        const cachedTableCount = document.getElementById('cached-table-count');
        const uncachedTableCount = document.getElementById('uncached-table-count');
        const failedTableCount = document.getElementById('failed-table-count');
        const pendingAlert = document.getElementById('cache-pending-alert');
        const pendingAlertCount = document.getElementById('pending-alert-count');
        const subjectFilterSel = document.getElementById('cache-subject-filter');
        const healthAlertsEl = document.getElementById('cache-health-alerts');

        const summary = data.catalog_summary || {};
        const rawCachedFiles = data.cached_files || [];
        const rawUncachedFiles = data.uncached_files || [];
        const rawFailedFiles = data.failed_files || [];

        const isFocused = Boolean(this.focusMode && this.focusMode.enabled);
        let cachedFiles = rawCachedFiles.filter(f => this.matchesFocusTrack(f));
        let uncachedFiles = rawUncachedFiles.filter(u => this.matchesFocusTrack(u));
        let failedFiles = rawFailedFiles.filter(f => this.matchesFocusTrack(f));
        let brokenCached = cachedFiles.filter(f => f.health_status === 'broken_empty' || f.health_status === 'broken_corrupt');
        let partialCached = cachedFiles.filter(f => f.health_status === 'partial_warning');
        let fullPdfCached = cachedFiles.filter(f => f.health_status === 'scanned_pdf');
        let localTextCached = cachedFiles.filter(f => f.health_status !== 'scanned_pdf');

        let totalBytes = 0;
        cachedFiles.forEach(f => { totalBytes += (f.size_bytes || 0); });
        const sizeFormatted = (totalBytes > 1048576) 
            ? (totalBytes / 1048576).toFixed(2) + ' MB' 
            : (totalBytes / 1024).toFixed(1) + ' KB';

        const distinctSubjects = new Set();
        cachedFiles.forEach(f => { if (f.subject_name) distinctSubjects.add(f.subject_name); });
        uncachedFiles.forEach(u => { if (u.subject_name) distinctSubjects.add(u.subject_name); });
        failedFiles.forEach(f => { if (f.subject_name) distinctSubjects.add(f.subject_name); });

        if (countEl) countEl.innerText = cachedFiles.length;
        const localTextEl = document.getElementById('cache-local-text-count');
        const fullPdfEl = document.getElementById('cache-full-pdf-count');
        if (localTextEl) localTextEl.innerText = localTextCached.length;
        if (fullPdfEl) fullPdfEl.innerText = fullPdfCached.length;
        if (sizeEl) sizeEl.innerText = `${isFocused ? sizeFormatted : (data.text_cache_size_formatted || '0 KB')} نصوص مستخرجة`;
        if (healthMiniEl) {
            if (brokenCached.length > 0) {
                healthMiniEl.className = 'text-rose-300 font-medium';
                healthMiniEl.innerText = `${brokenCached.length} تالف/مشوّه`;
            } else if (partialCached.length > 0) {
                healthMiniEl.className = 'text-amber-300 font-medium';
                healthMiniEl.innerText = `${partialCached.length} جزئي`;
            } else {
                healthMiniEl.className = 'text-emerald-300/90 font-medium';
                healthMiniEl.innerText = 'يعمل بكفاءة';
            }
        }
        if (uncachedCountEl) uncachedCountEl.innerText = uncachedFiles.length;
        if (uncachedSubEl) {
            if (failedFiles.length > 0) {
                uncachedSubEl.className = 'text-[11px] text-rose-300 block';
                uncachedSubEl.innerText = `${failedFiles.length} ملف فشل استخراجه`;
            } else {
                uncachedSubEl.className = 'text-[11px] text-gray-400 block';
                uncachedSubEl.innerText = uncachedFiles.length > 0 ? 'بانتظار الاستخراج' : 'مكتمل بالكامل';
            }
        }
        if (subsWithFilesEl) {
            subsWithFilesEl.innerText = isFocused ? `${distinctSubjects.size} مادة` : `${summary.subjects_with_files || distinctSubjects.size || 0} مادة`;
        }

        if (cachedTableCount) cachedTableCount.innerText = cachedFiles.length;
        if (uncachedTableCount) {
            uncachedTableCount.innerText = uncachedFiles.length;
            uncachedTableCount.className = uncachedFiles.length > 0
                ? 'bg-amber-500/15 px-1.5 py-0.5 rounded text-[11px] font-mono text-amber-300'
                : 'bg-white/5 px-1.5 py-0.5 rounded text-[11px] font-mono text-gray-400';
        }
        if (failedTableCount) {
            failedTableCount.innerText = failedFiles.length;
            failedTableCount.className = failedFiles.length > 0
                ? 'bg-rose-500/15 px-1.5 py-0.5 rounded text-[11px] font-mono text-rose-300'
                : 'bg-white/5 px-1.5 py-0.5 rounded text-[11px] font-mono text-gray-400';
        }

        // Build actionable health alerts banner
        if (healthAlertsEl) {
            const alertCards = [];
            if (failedFiles.length > 0) {
                alertCards.push(`
                    <div class="p-3 rounded-xl bg-rose-500/[0.06] border border-rose-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                        <div class="flex items-start gap-2.5 text-gray-200">
                            <svg class="w-4 h-4 text-rose-400 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"></path></svg>
                            <div>
                                <strong class="text-white block">يوجد ${failedFiles.length} ملف فشل تخزينه في الكاش</strong>
                                <span class="text-[11px] text-gray-400">يمكنك مراجعة سبب الفشل لكل ملف وإعادة المحاولة دون التأثير على باقي المقررات.</span>
                            </div>
                        </div>
                        <div class="flex items-center gap-2 shrink-0">
                            <button type="button" onclick="AdminApp.switchCacheSubTab('failed', { scroll: true, clearFilters: true })" class="btn btn-secondary text-xs py-1 px-2.5">عرض الفاشلة</button>
                            <button type="button" onclick="AdminApp.retryFailedFiles()" class="btn btn-primary text-xs py-1 px-2.5">إعادة محاولة الكل</button>
                        </div>
                    </div>
                `);
            }
            const partialPdfCached = partialCached.filter(f => !String(f.extractor || '').startsWith('office_zip_'));
            if (brokenCached.length > 0 || partialPdfCached.length > 0) {
                const totalFixable = brokenCached.length + partialPdfCached.length;
                alertCards.push(`
                    <div class="p-3 rounded-xl bg-amber-500/[0.06] border border-amber-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                        <div class="flex items-start gap-2.5 text-gray-200">
                            <svg class="w-4 h-4 text-amber-400 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
                            <div>
                                <strong class="text-white block">تم رصد ${totalFixable} ملف كاش تالف أو ناقص الاستخراج (نصف مصوّر)</strong>
                                <span class="text-[11px] text-gray-400">هذه الملفات إما تالفة أو استُخرج جزء فقط من صفحاتها. إعادة الاستخراج ستحوّل ملفات PDF المصوّرة جزئياً إلى معالجة PDF كاملة عبر Gemini.</span>
                            </div>
                        </div>
                        <div class="flex items-center gap-2 shrink-0">
                            <button type="button" onclick="AdminApp.viewCacheIssuesInTable()" class="btn btn-secondary text-xs py-1 px-2.5">عرضها في الجدول</button>
                            <button type="button" onclick="AdminApp.reextractBrokenFiles()" class="btn btn-primary text-xs py-1 px-2.5">إعادة استخراج الكل (${totalFixable})</button>
                        </div>
                    </div>
                `);
            }
            const failedFoldersCount = Number(summary.failed_folders_count || 0);
            const scraperErr = data.drive_scraper_error;
            if (failedFoldersCount > 0 || scraperErr) {
                const detail = failedFoldersCount > 0
                    ? `تعذر قراءة ${failedFoldersCount} مجلد من Google Drive في آخر فحص — تم الحفاظ على الكاش الحالي تلقائياً دون حذف أي ملف.`
                    : `آخر تنبيه من Google Drive (${this.escapeHtml(String(scraperErr.http_code || 'خطأ'))}) بتاريخ ${this.escapeHtml(String(scraperErr.timestamp || ''))}.`;
                alertCards.push(`
                    <div class="p-3 rounded-xl bg-white/[0.03] border border-white/15 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                        <div class="flex items-start gap-2.5 text-gray-200">
                            <svg class="w-4 h-4 text-amber-300 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
                            <div>
                                <strong class="text-white block">تنبيه فحص مجلدات Google Drive</strong>
                                <span class="text-[11px] text-gray-400">${detail}</span>
                            </div>
                        </div>
                        <button onclick="AdminApp.scanDriveCatalog()" class="btn btn-secondary text-xs py-1 px-2.5 shrink-0">إعادة الفحص الآن</button>
                    </div>
                `);
            }
            if (data.has_gemini_keys === false) {
                alertCards.push(`
                    <div class="p-3 rounded-xl bg-amber-500/[0.06] border border-amber-500/20 text-xs text-gray-200 flex items-center gap-2.5">
                        <svg class="w-4 h-4 text-amber-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z"></path></svg>
                        <span>لا توجد مفاتيح Gemini مفعلة — الملفات المصوّرة (Scanned PDF) لن تتم معالجتها حتى إضافة مفتاح API.</span>
                    </div>
                `);
            }
            if (alertCards.length > 0) {
                healthAlertsEl.innerHTML = alertCards.join('');
                healthAlertsEl.classList.remove('hidden');
            } else {
                healthAlertsEl.innerHTML = '';
                healthAlertsEl.classList.add('hidden');
            }
        }

        // Pending alert banner inside stored files tab
        if (pendingAlert && pendingAlertCount) {
            if (uncachedFiles.length > 0) {
                pendingAlertCount.innerText = uncachedFiles.length;
                pendingAlert.classList.remove('hidden');
            } else {
                pendingAlert.classList.add('hidden');
            }
        }

        // Populate Subject Filter options dynamically
        if (subjectFilterSel) {
            const currentSubVal = this.cacheSubjectFilter || 'all';
            let optionsHtml = '<option value="all">جميع المواد</option>';
            const sortedSubjects = Array.from(distinctSubjects).sort();
            sortedSubjects.forEach(s => {
                optionsHtml += `<option value="${this.escapeHtml(s)}"${currentSubVal === s ? ' selected' : ''}>${this.escapeHtml(s)}</option>`;
            });
            subjectFilterSel.innerHTML = optionsHtml;
        }

        const settings = data.settings || {};
        if (autoCheck) autoCheck.checked = (settings.auto_prewarm_on_upload !== false);
        if (scheduleSel) scheduleSel.value = settings.periodic_schedule || 'daily_12pm';

        if (lastScanLbl) {
            lastScanLbl.innerText = summary.last_scan_time ? `آخر فحص: ${summary.last_scan_time}` : 'آخر فحص: نشط';
        }
        if (lastCronLbl) {
            const cronTime = settings.last_cron_sync_time || settings.last_prewarm_time || '-';
            lastCronLbl.innerText = `آخر مزامنة تلقائية: ${cronTime}`;
        }

        this.switchCacheSubTab(this.cacheSubTab || 'cached');
        this.renderCacheActiveLists();
    },

    renderCachedFilesListOnly() {
        if (!this.lastCacheData) return;
        const cachedTbody = document.getElementById('cached-files-list');
        const showingCountEl = document.getElementById('cache-showing-count');
        if (!cachedTbody) return;

        const rawCachedFiles = this.lastCacheData.cached_files || [];
        const isFocused = Boolean(this.focusMode && this.focusMode.enabled);
        const scopedFiles = rawCachedFiles.filter(f => this.matchesFocusTrack(f));
        let cachedFiles = this.filterCacheItems(scopedFiles);
        if (this.cacheIssuesOnly) {
            cachedFiles = cachedFiles.filter(f => f.health_status === 'broken_empty' || f.health_status === 'broken_corrupt' || f.health_status === 'partial_warning');
        }
        this._renderedCachedFiles = cachedFiles;

        if (showingCountEl) {
            showingCountEl.innerHTML = this.cacheIssuesOnly
                ? `عرض ${cachedFiles.length} ملف تالف/جزئي فقط <button type="button" onclick="AdminApp.cacheIssuesOnly=false; AdminApp.renderCachedFilesListOnly();" class="underline text-gray-300 hover:text-white mr-2">عرض كل الملفات (${scopedFiles.length})</button>`
                : `عرض ${cachedFiles.length} من أصل ${scopedFiles.length} ملف مخزن`;
        }

        if (cachedFiles.length === 0) {
            cachedTbody.innerHTML = `<tr><td colspan="7" class="p-8 text-center text-gray-500">${this.cacheSearchQuery ? 'لا توجد نتائج مطابقة لبحثك في ملفات الكاش.' : (isFocused ? 'لا توجد ملفات مخزنة في الكاش لهذا المسار المحدد حالياً.' : 'لا توجد ملفات مخزنة حالياً في الكاش.')}</td></tr>`;
            return;
        }

        cachedTbody.innerHTML = cachedFiles.map((f, idx) => {
            const sName = this.escapeHtml(f.subject_name || 'مادة دراسية');
            const fName = this.escapeHtml(f.file_name || f.file_id);
            const fId = this.escapeHtml(f.file_id || '');
            const fSize = this.escapeHtml(f.size_formatted || '');
            const relPath = this.escapeHtml(f.rel_path || '');
            const reasonTitle = this.escapeHtml(f.health_reason || '');
            const trackBadge = this.getTrackBadge(f.specialty, f.year, f.semester);
            let statusBadge = `<span class="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-medium bg-emerald-500/10 text-emerald-300 border border-emerald-500/20" title="${reasonTitle}">صالح</span>`;
            let extraAction = '';
            if (f.health_status === 'broken_empty' || f.health_status === 'broken_corrupt') {
                const label = f.health_status === 'broken_corrupt' ? 'نص مشوّه' : 'تالف / فارغ';
                statusBadge = `<span class="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-medium bg-rose-500/15 text-rose-300 border border-rose-500/25" title="${reasonTitle}">${label}</span>`;
                extraAction = `<button onclick="AdminApp.reextractBrokenByIndex(${idx})" class="text-amber-300 hover:bg-amber-500/10 border border-amber-500/20 px-2 py-1 rounded-lg text-xs transition" title="إعادة استخراج الملف">إصلاح</button>`;
            } else if (f.health_status === 'partial_warning') {
                statusBadge = `<span class="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/25" title="${reasonTitle}">جزئي</span>`;
                if (!String(f.extractor || '').startsWith('office_zip_')) {
                    extraAction = `<button onclick="AdminApp.reextractBrokenByIndex(${idx})" class="text-amber-300 hover:bg-amber-500/10 border border-amber-500/20 px-2 py-1 rounded-lg text-xs transition" title="إعادة استخراج وتحويله إلى PDF كامل لـ Gemini">إصلاح</button>`;
                }
            } else if (f.health_status === 'scanned_pdf') {
                statusBadge = `<span class="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-medium bg-white/[0.06] text-gray-300 border border-white/15" title="${reasonTitle}">PDF مصوّر</span>`;
            }

            const wordCount = Number(f.word_count || 0);
            const pagesTotal = (f.pages_total !== null && f.pages_total !== undefined) ? Number(f.pages_total) : null;
            const pagesWithText = (f.pages_with_text !== null && f.pages_with_text !== undefined) ? Number(f.pages_with_text) : null;
            let coverageHtml = '<span class="text-gray-500">-</span>';
            if (f.health_status === 'scanned_pdf') {
                coverageHtml = `<span class="text-[11px] text-gray-400">Gemini URI</span>`;
            } else {
                const wordsStr = `${wordCount.toLocaleString()} كلمة`;
                const pagesStr = pagesTotal ? `${pagesWithText ?? '?'}/${pagesTotal} ص` : (pagesWithText ? `${pagesWithText} ص` : '');
                coverageHtml = `<div class="text-xs font-mono text-gray-200">${wordsStr}</div>` + (pagesStr ? `<div class="text-[10px] font-mono text-gray-400">${pagesStr}</div>` : '');
            }

            return `
                <tr class="hover:bg-white/[0.02] transition">
                    <td class="p-2.5 text-white font-medium">
                        <div class="flex items-center gap-1.5 flex-wrap">
                            ${trackBadge}
                            <span class="break-words font-semibold text-xs text-gray-200 leading-snug">${sName}</span>
                        </div>
                    </td>
                    <td class="p-2.5 text-gray-300">
                        <div class="break-words font-medium text-xs text-gray-200 leading-snug">${fName}</div>
                        <div class="text-[10px] text-gray-500 font-mono select-all break-all">${fId}</div>
                    </td>
                    <td class="p-2.5 text-gray-400 font-mono text-[10px] hidden xl:table-cell break-all" dir="ltr">
                        <div>${relPath || '-'}</div>
                    </td>
                    <td class="p-2.5 text-center whitespace-nowrap">
                        ${statusBadge}
                    </td>
                    <td class="p-2.5 text-center whitespace-nowrap">
                        ${coverageHtml}
                    </td>
                    <td class="p-2.5 text-center text-gray-300 font-mono text-xs whitespace-nowrap">
                        ${fSize}
                    </td>
                    <td class="p-2.5 text-center whitespace-nowrap">
                        <div class="inline-flex items-center gap-1.5">
                            <button onclick="AdminApp.previewCacheFile(${idx})" class="text-gray-200 hover:text-white hover:bg-white/10 border border-white/10 px-2 py-1 rounded-lg text-xs transition" title="معاينة النص المستخرج والتحقق من الصفحات">معاينة</button>
                            ${extraAction}
                            <button onclick="AdminApp.clearCache('${fId}')" class="text-gray-400 hover:text-red-400 hover:bg-red-500/10 border border-white/5 hover:border-red-500/20 px-2.5 py-1 rounded-lg text-xs transition inline-flex items-center gap-1" title="حذف من الكاش">
                                <span>حذف</span>
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        }).join('');
    },

    renderUncachedFilesList(uncachedFiles, isFocused) {
        const uncachedTbody = document.getElementById('uncached-files-list');
        const showingEl = document.getElementById('uncached-showing-count');
        if (!uncachedTbody) return;
        const scoped = Array.isArray(uncachedFiles) ? uncachedFiles : [];
        this._renderedUncachedFiles = this.filterCacheItems(scoped);

        if (showingEl) {
            showingEl.innerText = `عرض ${this._renderedUncachedFiles.length} من أصل ${scoped.length} ملف معلق`;
        }

        if (this._renderedUncachedFiles.length === 0) {
            uncachedTbody.innerHTML = `<tr><td colspan="4" class="p-8 text-center text-gray-500">${this.cacheSearchQuery ? 'لا توجد ملفات معلقة مطابقة لبحثك.' : (isFocused ? 'جميع ملفات هذا المسار مخزنة وجاهزة في الكاش.' : 'جميع ملفات قوقل درايف مخزنة وجاهزة في الكاش.')}</td></tr>`;
            return;
        }

        uncachedTbody.innerHTML = this._renderedUncachedFiles.map((u, idx) => {
            const sName = this.escapeHtml(u.subject_name || 'مادة دراسية');
            const fName = this.escapeHtml(u.file_name || u.file_id);
            const fId = this.escapeHtml(u.file_id || '');
            const trackBadge = this.getTrackBadge(u.specialty, u.year, u.semester);
            const hasPrevErr = Boolean(u.last_error);
            const statusHtml = hasPrevErr
                ? `<span class="bg-rose-500/10 text-rose-300 border border-rose-500/20 text-[11px] px-2 py-0.5 rounded-lg inline-block" title="${this.escapeHtml(u.last_error)}">فشل سابقاً (${Number(u.attempts || 1)})</span>`
                : `<span class="bg-white/[0.05] text-neutral-300 border border-white/10 text-[11px] px-2 py-0.5 rounded-lg font-mono">بانتظار الاستخراج</span>`;
            const errNoteHtml = hasPrevErr
                ? `<div class="text-[10px] text-rose-300/90 mt-0.5 break-words leading-snug" title="${this.escapeHtml(u.last_error)}">${this.escapeHtml(u.last_error)}</div>`
                : '';
            return `
                <tr class="hover:bg-white/[0.02] transition">
                    <td class="p-2.5 text-white font-medium">
                        <div class="flex items-center gap-1.5 flex-wrap">
                            ${trackBadge}
                            <span class="break-words font-semibold text-xs text-gray-200 leading-snug">${sName}</span>
                        </div>
                    </td>
                    <td class="p-2.5 text-gray-300">
                        <div class="break-words font-medium text-xs text-gray-200 leading-snug">${fName}</div>
                        <div class="text-[10px] text-gray-500 font-mono select-all break-all">${fId}</div>
                        ${errNoteHtml}
                    </td>
                    <td class="p-2.5 text-center">
                        ${statusHtml}
                    </td>
                    <td class="p-2.5 text-center whitespace-nowrap">
                        <button onclick="AdminApp.prewarmUncachedByIndex(${idx})" class="btn btn-secondary text-xs py-1 px-3">
                            ${hasPrevErr ? 'إعادة المحاولة' : 'تجهيز الآن'}
                        </button>
                    </td>
                </tr>
            `;
        }).join('');
    },

    renderFailedFilesList(failedFiles, isFocused) {
        const failedTbody = document.getElementById('failed-files-list');
        const showingEl = document.getElementById('failed-showing-count');
        if (!failedTbody) return;
        const scoped = Array.isArray(failedFiles) ? failedFiles : [];
        this._renderedFailedFiles = this.filterCacheItems(scoped);

        if (showingEl) {
            showingEl.innerText = `عرض ${this._renderedFailedFiles.length} من أصل ${scoped.length} ملف يحتاج مراجعة`;
        }

        if (this._renderedFailedFiles.length === 0) {
            failedTbody.innerHTML = `<tr><td colspan="5" class="p-8 text-center text-gray-500">${this.cacheSearchQuery ? 'لا توجد ملفات فاشلة مطابقة لبحثك.' : (isFocused ? 'لا توجد ملفات فاشلة في هذا المسار.' : 'لا توجد أي أخطاء في تخزين الكاش حالياً.')}</td></tr>`;
            return;
        }

        failedTbody.innerHTML = this._renderedFailedFiles.map((f, idx) => {
            const sName = this.escapeHtml(f.subject_name || 'مادة دراسية');
            const fName = this.escapeHtml(f.file_name || f.file_id);
            const fId = this.escapeHtml(f.file_id || '');
            const errText = this.escapeHtml(f.error || 'تعذر استخراج الملف');
            const lastAt = this.escapeHtml(f.last_attempt_at || '-');
            const attempts = Number(f.attempts || 1);
            const trackBadge = this.getTrackBadge(f.specialty, f.year, f.semester);
            return `
                <tr class="hover:bg-white/[0.02] transition">
                    <td class="p-2.5 text-white font-medium max-w-[210px]">
                        <div class="flex items-center gap-1.5 flex-wrap">
                            ${trackBadge}
                            <span class="truncate font-semibold text-xs text-gray-200" title="${sName}">${sName}</span>
                        </div>
                    </td>
                    <td class="p-2.5 text-gray-300 max-w-[220px]">
                        <div class="truncate font-medium text-xs text-gray-200" title="${fName}">${fName}</div>
                        <div class="text-[10px] text-gray-500 font-mono select-all">${fId}</div>
                    </td>
                    <td class="p-2.5 text-rose-300 max-w-[280px]">
                        <div class="text-xs leading-relaxed break-words">${errText}</div>
                        <div class="text-[10px] text-gray-500 font-mono mt-0.5">${lastAt}</div>
                    </td>
                    <td class="p-2.5 text-center font-mono text-gray-300 whitespace-nowrap">
                        <span class="px-2 py-0.5 rounded-lg bg-white/[0.05] border border-white/10 text-[11px]">${attempts}</span>
                    </td>
                    <td class="p-2.5 text-center whitespace-nowrap">
                        <button onclick="AdminApp.retryFailedByIndex(${idx})" class="btn btn-secondary text-xs py-1 px-3">
                            إعادة المحاولة
                        </button>
                    </td>
                </tr>
            `;
        }).join('');
    },

    previewCacheFile(idx) {
        const f = (this._renderedCachedFiles || [])[idx];
        if (!f || !f.file_id) return;

        const titleEl = document.getElementById('cache-preview-title');
        const subEl = document.getElementById('cache-preview-subtitle');
        const metricsEl = document.getElementById('cache-preview-metrics');
        const reasonEl = document.getElementById('cache-preview-reason');
        const headEl = document.getElementById('cache-preview-head');
        const midWrap = document.getElementById('cache-preview-mid-wrap');
        const midEl = document.getElementById('cache-preview-mid');
        const tailWrap = document.getElementById('cache-preview-tail-wrap');
        const tailEl = document.getElementById('cache-preview-tail');
        const reBtn = document.getElementById('cache-preview-reextract-btn');

        if (titleEl) titleEl.innerText = f.file_name || f.file_id;
        if (subEl) subEl.innerText = `${f.subject_name || ''} • ${f.file_id}`;
        if (metricsEl) metricsEl.innerHTML = '';
        if (reasonEl) reasonEl.classList.add('hidden');
        if (headEl) headEl.innerText = 'جاري تحميل معاينة النص المستخرج...';
        if (midWrap) midWrap.classList.add('hidden');
        if (tailWrap) tailWrap.classList.add('hidden');
        if (reBtn) {
            reBtn.onclick = () => {
                this.closeModal('cache-preview-modal');
                this.prewarmSingleFile(
                    f.file_id,
                    f.file_name || f.file_id,
                    f.subject_name || 'مادة دراسية',
                    f.subject_id || '',
                    f.specialty || '',
                    f.year || '',
                    f.semester || ''
                );
            };
        }

        this.openModal('cache-preview-modal');

        fetch(this.aiExamUrl('preview_cache_file') + '&file_id=' + encodeURIComponent(f.file_id), {
            headers: { 'X-Admin-Pass': this.pass || '' }
        })
        .then(r => r.json())
        .then(res => {
            if (!res || !res.success || !res.data) {
                if (headEl) headEl.innerText = res?.message || 'تعذر تحميل المعاينة';
                return;
            }
            const d = res.data;
            const q = d.quality || {};
            const pagesText = q.pages_total ? `${q.pages_with_text ?? '?'} / ${q.pages_total}` : (q.pages_with_text ? `${q.pages_with_text} صفحة` : 'غير متوفر');
            const sizeFmt = d.size_bytes > 1048576 ? (d.size_bytes / 1048576).toFixed(2) + ' MB' : (d.size_bytes / 1024).toFixed(1) + ' KB';

            if (metricsEl) {
                metricsEl.innerHTML = `
                    <div class="bg-black/30 p-2 rounded-lg border border-white/5"><span class="block text-[10px] text-gray-400">عدد الكلمات</span><strong class="font-mono text-white">${Number(q.word_count || 0).toLocaleString()}</strong></div>
                    <div class="bg-black/30 p-2 rounded-lg border border-white/5"><span class="block text-[10px] text-gray-400">الصفحات المستخرجة</span><strong class="font-mono text-white">${this.escapeHtml(pagesText)}</strong></div>
                    <div class="bg-black/30 p-2 rounded-lg border border-white/5"><span class="block text-[10px] text-gray-400">حجم النص</span><strong class="font-mono text-white">${sizeFmt} (${Number(q.char_count || 0).toLocaleString()} حرف)</strong></div>
                    <div class="bg-black/30 p-2 rounded-lg border border-white/5"><span class="block text-[10px] text-gray-400">محرك الاستخراج</span><strong class="font-mono text-white">${this.escapeHtml(d.extractor || 'legacy')}</strong></div>
                `;
            }

            if (reasonEl && q.reason) {
                const isBad = (q.health_status === 'broken_empty' || q.health_status === 'broken_corrupt');
                const isWarn = (q.health_status === 'partial_warning');
                reasonEl.className = isBad
                    ? 'mt-3 p-2.5 rounded-lg text-xs border shrink-0 bg-rose-500/10 border-rose-500/25 text-rose-200'
                    : (isWarn
                        ? 'mt-3 p-2.5 rounded-lg text-xs border shrink-0 bg-amber-500/10 border-amber-500/25 text-amber-200'
                        : 'mt-3 p-2.5 rounded-lg text-xs border shrink-0 bg-emerald-500/10 border-emerald-500/25 text-emerald-200');
                reasonEl.innerText = q.reason;
                reasonEl.classList.remove('hidden');
            }

            if (headEl) headEl.innerText = d.head_preview || '(فارغ)';
            if (midWrap && midEl) {
                if (d.mid_preview) {
                    midEl.innerText = d.mid_preview;
                    midWrap.classList.remove('hidden');
                } else {
                    midWrap.classList.add('hidden');
                }
            }
            if (tailWrap && tailEl) {
                if (d.tail_preview) {
                    tailEl.innerText = d.tail_preview;
                    tailWrap.classList.remove('hidden');
                } else {
                    tailWrap.classList.add('hidden');
                }
            }
        })
        .catch(err => {
            if (headEl) headEl.innerText = 'خطأ في الاتصال أثناء جلب المعاينة: ' + (err.message || '');
        });
    },

    async retryFailedFiles() {
        let failed = (this.lastCacheData && this.lastCacheData.failed_files) ? this.lastCacheData.failed_files : [];
        if (this.focusMode && this.focusMode.enabled) {
            failed = failed.filter(f => this.matchesFocusTrack(f));
        }
        if (!failed || failed.length === 0) {
            this.showToast('لا توجد ملفات فاشلة لإعادة محاولتها');
            return;
        }
        await this.prewarmFileBatch(failed, 'إعادة محاولة الملفات الفاشلة');
    },

    async reextractBrokenFiles() {
        let cached = (this.lastCacheData && this.lastCacheData.cached_files) ? this.lastCacheData.cached_files : [];
        if (this.focusMode && this.focusMode.enabled) {
            cached = cached.filter(f => this.matchesFocusTrack(f));
        }
        const broken = cached.filter(f =>
            f.health_status === 'broken_empty'
            || f.health_status === 'broken_corrupt'
            || (f.health_status === 'partial_warning' && !String(f.extractor || '').startsWith('office_zip_'))
        );
        if (broken.length === 0) {
            this.showToast('لا توجد ملفات تالفة أو ناقصة في الكاش');
            return;
        }
        await this.prewarmFileBatch(broken, 'إعادة استخراج الملفات التالفة والجزئية');
    },

    saveCacheSettings() {
        const autoCheck = document.getElementById('cache-auto-prewarm');
        const scheduleSel = document.getElementById('cache-periodic-schedule');

        const payload = {
            password: this.pass,
            auto_prewarm_on_upload: autoCheck ? autoCheck.checked : true,
            periodic_schedule: scheduleSel ? scheduleSel.value : 'daily_12pm'
        };

        this.showLoading(true);
        fetch(this.aiExamUrl('save_cache_settings'), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Admin-Pass': this.pass || ''
            },
            body: JSON.stringify(payload)
        })
        .then(async r => {
            const json = await r.json().catch(() => null);
            if (!r.ok && !json) throw new Error(`HTTP ${r.status}`);
            return json;
        })
        .then(res => {
            this.showLoading(false);
            const msg = res?.data?.message || res?.message;
            if (res && res.success) {
                this.showToast(msg || 'تم حفظ إعدادات الكاش بنجاح!');
                this.loadCacheStats();
            } else {
                this.showToast(msg || 'فشل حفظ الإعدادات', true);
            }
        })
        .catch(err => {
            this.showLoading(false);
            this.showToast('خطأ بالاتصال أثناء حفظ الإعدادات: ' + (err.message || ''), true);
        });
    },

    async prewarmPendingFilesOnly() {
        let uncached = (this.lastCacheData && this.lastCacheData.uncached_files) ? this.lastCacheData.uncached_files : [];
        if (this.focusMode && this.focusMode.enabled) {
            uncached = uncached.filter(u => this.matchesFocusTrack(u));
        }
        if (!uncached || uncached.length === 0) {
            this.showToast('جميع ملفات هذا المسار مخزنة مسبقاً في الكاش ولا توجد ملفات معلقة');
            return;
        }
        await this.prewarmFileBatch(uncached, 'تجهيز الملفات المعلقة');
    },

    async prewarmFileBatch(fileList, titleLabel = 'تجهيز الملفات') {
        if (this._prewarmRunning) {
            this.showToast('عملية تجهيز جارية بالفعل، يرجى الانتظار حتى انتهائها', true);
            return;
        }
        const items = Array.isArray(fileList) ? fileList : [];
        if (items.length === 0) return;

        const btn = document.getElementById('btn-prewarm-pending');
        const alertBtn = document.getElementById('btn-prewarm-pending-alert');
        const retryBtn = document.getElementById('btn-retry-failed');
        const allBtn = document.getElementById('btn-prewarm-now');
        const pBox = document.getElementById('prewarm-progress-box');
        const pBar = document.getElementById('prewarm-bar');
        const pPct = document.getElementById('prewarm-pct');
        const pMsg = document.getElementById('prewarm-status-msg');
        const consoleEl = document.getElementById('prewarm-log-console');

        this._prewarmRunning = true;
        if (btn) { btn.disabled = true; btn.innerHTML = 'جاري التجهيز...'; }
        if (alertBtn) { alertBtn.disabled = true; alertBtn.innerHTML = 'جاري التجهيز...'; }
        if (retryBtn) { retryBtn.disabled = true; retryBtn.innerHTML = 'جاري المحاولة...'; }
        if (allBtn) allBtn.disabled = true;

        if (pBox) pBox.classList.remove('hidden');
        if (pBar) pBar.style.width = '2%';
        if (pPct) pPct.innerText = '2%';
        if (pMsg) pMsg.innerText = `${titleLabel}: جاري معالجة ${items.length} ملف...`;

        if (consoleEl) {
            consoleEl.innerHTML = `<div class="text-white font-medium">[${new Date().toLocaleTimeString()}] بدء ${this.escapeHtml(titleLabel)} (${items.length} ملف)...</div>`;
        }

        let successCount = 0;
        let failCount = 0;

        try {
            for (let i = 0; i < items.length; i++) {
                const u = items[i];
                const num = i + 1;
                const pct = Math.round((num / items.length) * 100);
                const safeFName = this.escapeHtml(u.file_name || u.file_id);
                const safeSName = this.escapeHtml(u.subject_name || '');

                if (pBar) pBar.style.width = pct + '%';
                if (pPct) pPct.innerText = pct + '%';
                if (pMsg) pMsg.innerText = `(${num}/${items.length}) جاري استخراج: ${u.file_name || u.file_id}...`;

                try {
                    const res = await fetch(this.aiExamUrl('prewarm_single_file'), {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'X-Admin-Pass': this.pass || ''
                        },
                        signal: (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) ? AbortSignal.timeout(55000) : undefined,
                        body: JSON.stringify({
                            password: this.pass,
                            file_id: u.file_id,
                            file_name: u.file_name || 'ملف مقرر',
                            subject_name: u.subject_name || 'مادة دراسية',
                            subject_id: u.subject_id || null,
                            specialty: u.specialty || '',
                            year: u.year || null,
                            semester: u.semester || null
                        })
                    });

                    const data = await res.json();
                    if (data.success) {
                        successCount++;
                        if (consoleEl) {
                            consoleEl.innerHTML += `<div class="text-emerald-400 font-medium">[${new Date().toLocaleTimeString()}] (${num}/${items.length}) ${safeSName}: ${safeFName}</div>`;
                            consoleEl.scrollTop = consoleEl.scrollHeight;
                        }
                        if (data.data && data.data.stats) {
                            this.cacheStatsData = data.data.stats;
                            this.renderCacheTab(data.data.stats);
                        }
                    } else {
                        failCount++;
                        const rawMsg = data?.data?.message ?? data?.message;
                        const errMsgText = (rawMsg && typeof rawMsg === 'object') ? (rawMsg.message || JSON.stringify(rawMsg)) : (rawMsg || 'خطأ');
                        const errMsg = this.escapeHtml(errMsgText);
                        if (consoleEl) {
                            consoleEl.innerHTML += `<div class="text-rose-400">[${new Date().toLocaleTimeString()}] (${num}/${items.length}) ${safeFName}: ${errMsg}</div>`;
                            consoleEl.scrollTop = consoleEl.scrollHeight;
                        }
                        const nextStats = data?.data?.stats || (data?.message && typeof data.message === 'object' ? data.message.stats : null);
                        if (nextStats) {
                            this.cacheStatsData = nextStats;
                            this.renderCacheTab(nextStats);
                        }
                    }
                } catch (err) {
                    failCount++;
                    if (consoleEl) {
                        consoleEl.innerHTML += `<div class="text-rose-400">[${new Date().toLocaleTimeString()}] (${num}/${items.length}) ${safeFName}: تعذر المعالجة (${this.escapeHtml(err.message)})</div>`;
                        consoleEl.scrollTop = consoleEl.scrollHeight;
                    }
                }
            }

            if (pBar) pBar.style.width = '100%';
            if (pPct) pPct.innerText = '100%';
            if (pMsg) pMsg.innerText = `اكتمل ${titleLabel}: نجح ${successCount} ملف${failCount > 0 ? ` وتعذر ${failCount} ملف` : ''}.`;

            this.showToast(`اكتملت المعالجة: تم تخزين ${successCount} ملف` + (failCount > 0 ? ` (${failCount} تعذر — راجع تبويب الملفات الفاشلة)` : ''), failCount > 0);
            this.loadCacheStats();
        } finally {
            this._prewarmRunning = false;
            if (btn) { btn.disabled = false; btn.innerHTML = 'بدء تجهيز المعلقة الآن'; }
            if (alertBtn) { alertBtn.disabled = false; alertBtn.innerHTML = 'تجهيز المعلقة الآن'; }
            if (retryBtn) { retryBtn.disabled = false; retryBtn.innerHTML = 'إعادة محاولة الكل'; }
            if (allBtn) allBtn.disabled = false;
        }
    },

    async runPrewarmCache() {
        if (this._prewarmRunning) {
            this.showToast('عملية تجهيز جارية بالفعل، يرجى الانتظار حتى انتهائها', true);
            return;
        }
        const btn = document.getElementById('btn-prewarm-now');
        const pendingBtn = document.getElementById('btn-prewarm-pending');
        const alertBtn = document.getElementById('btn-prewarm-pending-alert');
        const pBox = document.getElementById('prewarm-progress-box');
        const pBar = document.getElementById('prewarm-bar');
        const pPct = document.getElementById('prewarm-pct');
        const pMsg = document.getElementById('prewarm-status-msg');
        const consoleEl = document.getElementById('prewarm-log-console');

        this._prewarmRunning = true;
        if (btn) { btn.disabled = true; btn.innerHTML = 'جاري التجهيز...'; }
        if (pendingBtn) pendingBtn.disabled = true;
        if (alertBtn) alertBtn.disabled = true;

        if (pBox) pBox.classList.remove('hidden');
        if (pBar) pBar.style.width = '2%';
        if (pPct) pPct.innerText = '2%';
        if (pMsg) pMsg.innerText = 'جاري جلب قائمة المواد من قاعدة البيانات...';

        if (consoleEl) {
            consoleEl.innerHTML = `<div class="text-white font-medium">[${new Date().toLocaleTimeString()}] بدء عملية التجهيز والاستخراج المسبق لجميع المواد...</div>`;
        }

        try {
            // 1. Get subjects list
            const subRes = await fetch(this.aiExamUrl('get_prewarm_subjects'), {
                headers: { 'X-Admin-Pass': this.pass || '' }
            });
            const subData = await subRes.json();

            if (!subData.success || !subData.data || !subData.data.subjects) {
                throw new Error(subData.message || 'فشل جلب قائمة المواد');
            }

            let subjects = subData.data.subjects;
            if (this.focusMode && this.focusMode.enabled) {
                subjects = subjects.filter(s => this.matchesFocusTrack(s));
            }
            const total = subjects.length;

            if (total === 0) {
                if (pMsg) pMsg.innerText = (this.focusMode && this.focusMode.enabled) ? 'لا توجد مواد مرتبطة بقوقل درايف لهذا المسار المحدد.' : 'لا توجد مواد مرتبطة بمجلدات قوقل درايف.';
                return;
            }

            let totalFilesScanned = 0;
            let newlyCachedCount = 0;
            let alreadyCachedCount = 0;
            let errorsCount = 0;

            if (consoleEl) {
                consoleEl.innerHTML += `<div class="text-gray-400">تم العثور على ${total} مادة دراسية. جاري مسح واستخراج الملفات بالتتابع...</div>`;
            }

            // 2. Process subjects sequentially
            for (let i = 0; i < total; i++) {
                const sub = subjects[i];
                const sNum = i + 1;
                const pct = Math.round((sNum / total) * 100);
                const safeSubName = this.escapeHtml(sub.name || '');

                if (pBar) pBar.style.width = pct + '%';
                if (pPct) pPct.innerText = pct + '%';
                if (pMsg) pMsg.innerText = `(${sNum}/${total}) جاري فحص مادة: ${sub.name}...`;

                const folderTargets = Array.from(new Set(
                    [sub.chapters_folder_id, sub.materials_folder_id]
                        .map(v => String(v || '').trim())
                        .filter(Boolean)
                ));
                let subTotalFiles = 0;
                let subNewlyCached = 0;
                let subAlreadyCached = 0;

                for (const targetFolderId of folderTargets) {
                    let offset = 0;
                    let hasMore = true;
                    let folderTotalFiles = 0;
                    let consecutiveFolderErrors = 0;

                    while (hasMore) {
                        try {
                            const itemRes = await fetch(this.aiExamUrl('prewarm_subject'), {
                                method: 'POST',
                                headers: {
                                    'Content-Type': 'application/json',
                                    'X-Admin-Pass': this.pass || ''
                                },
                                signal: (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) ? AbortSignal.timeout(90000) : undefined,
                                body: JSON.stringify({
                                    password: this.pass,
                                    subject_id: sub.id,
                                    folder_id: targetFolderId,
                                    subject_name: sub.name,
                                    specialty: sub.specialty || '',
                                    year: sub.year || 1,
                                    semester: sub.semester || 1,
                                    offset: offset,
                                    limit: 1
                                })
                            });

                            const itemData = await itemRes.json();
                            if (itemData.success && itemData.data) {
                                consecutiveFolderErrors = 0;
                                const d = itemData.data;
                                if (offset === 0) {
                                    folderTotalFiles = d.total_files || 0;
                                    subTotalFiles += folderTotalFiles;
                                }
                                subNewlyCached += (d.newly_cached || 0);
                                subAlreadyCached += (d.already_cached || 0);
                                hasMore = (d.has_more === true);
                                offset = (d.next_offset !== undefined) ? d.next_offset : (offset + 1);

                                if (d.log && d.log.length > 0 && consoleEl) {
                                    const isNoFolder = ((d.total_files || 0) === 0 && d.log.some(l => l.includes('لا يوجد مجلد')));
                                    consoleEl.innerHTML += d.log.map(l => `<div class="${isNoFolder ? 'text-amber-400' : 'text-emerald-400 font-medium'}">[${new Date().toLocaleTimeString()}] ${safeSubName} - ${this.escapeHtml(l)}</div>`).join('');
                                    consoleEl.scrollTop = consoleEl.scrollHeight;
                                }
                                if (d.errors && d.errors.length > 0) {
                                    errorsCount += d.errors.length;
                                    if (consoleEl) {
                                        consoleEl.innerHTML += d.errors.map(errTxt => `<div class="text-rose-400">[${new Date().toLocaleTimeString()}] ${safeSubName} - ${this.escapeHtml(errTxt)}</div>`).join('');
                                        consoleEl.scrollTop = consoleEl.scrollHeight;
                                    }
                                }
                            } else {
                                consecutiveFolderErrors++;
                                errorsCount++;
                                offset++;
                                hasMore = (folderTotalFiles > 0 && offset < folderTotalFiles && consecutiveFolderErrors < 3);
                                if (consoleEl) {
                                    consoleEl.innerHTML += `<div class="text-red-400">[${new Date().toLocaleTimeString()}] تنبيه (${sNum}/${total}) ${safeSubName}: ${this.escapeHtml(itemData.message || 'خطأ')}</div>`;
                                    consoleEl.scrollTop = consoleEl.scrollHeight;
                                }
                            }
                        } catch (subErr) {
                            consecutiveFolderErrors++;
                            errorsCount++;
                            offset++;
                            hasMore = (folderTotalFiles > 0 && offset < folderTotalFiles && consecutiveFolderErrors < 3);
                            if (consoleEl) {
                                consoleEl.innerHTML += `<div class="text-red-400">[${new Date().toLocaleTimeString()}] تنبيه (${sNum}/${total}) ${safeSubName}: تعذر الاتصال بالملف (تخطّي للملف التالي)</div>`;
                                consoleEl.scrollTop = consoleEl.scrollHeight;
                            }
                        }
                    }
                }

                totalFilesScanned += subTotalFiles;
                newlyCachedCount += subNewlyCached;
                alreadyCachedCount += subAlreadyCached;
                if (consoleEl && subTotalFiles > 0) {
                    consoleEl.innerHTML += `<div class="text-gray-300">[${new Date().toLocaleTimeString()}] اكتملت: ${safeSubName} (${subTotalFiles} ملف)</div>`;
                    consoleEl.scrollTop = consoleEl.scrollHeight;
                }
            }

            // 3. Completed
            if (pBar) pBar.style.width = '100%';
            if (pPct) pPct.innerText = '100%';
            if (pMsg) pMsg.innerText = `اكتمل التجهيز: تم فحص ${totalFilesScanned} ملف، وتخزين ${newlyCachedCount} ملفات جديدة بنجاح.`;

            if (consoleEl) {
                consoleEl.innerHTML += `<div class="text-emerald-400 font-medium border-t border-white/10 pt-2 mt-2">اكتملت العملية. إجمالي المواد: ${total} | مخزنة جديدة: ${newlyCachedCount} | مخزنة مسبقاً: ${alreadyCachedCount}${errorsCount > 0 ? ` | أخطاء: ${errorsCount}` : ''}</div>`;
                consoleEl.scrollTop = consoleEl.scrollHeight;
            }

            this.showToast(errorsCount > 0 ? `اكتمل التجهيز مع ${errorsCount} تنبيه/خطأ` : 'اكتمل التجهيز المسبق لجميع المواد بنجاح', errorsCount > 0 && newlyCachedCount === 0);
            this.loadCacheStats();

        } catch (err) {
            console.error('Prewarm error:', err);
            if (pMsg) pMsg.innerText = 'حدث خطأ أثناء التجهيز المسبق.';
            this.showToast('حدث خطأ أثناء عملية التجهيز: ' + err.message, true);
            if (consoleEl) {
                consoleEl.innerHTML += `<div class="text-rose-400 font-medium">[${new Date().toLocaleTimeString()}] خطأ: ${this.escapeHtml(err.message)}</div>`;
            }
        } finally {
            this._prewarmRunning = false;
            if (btn) { btn.disabled = false; btn.innerHTML = 'بدء التجهيز الشامل الآن'; }
            if (pendingBtn) pendingBtn.disabled = false;
            if (alertBtn) alertBtn.disabled = false;
        }
    },

    clearCache(fileId = null) {
        const confirmMsg = fileId 
            ? `هل أنت متأكد من حذف هذا الملف من الذاكرة السريعة؟`
            : 'هل أنت متأكد من تفريغ كامل الذاكرة السريعة (Cache) لجميع الشباتر؟';

        if (!confirm(confirmMsg)) return;

        this.showLoading(true);
        fetch(this.aiExamUrl('clear_cache'), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Admin-Pass': this.pass || ''
            },
            body: JSON.stringify({ password: this.pass, file_id: fileId || '' })
        })
        .then(async r => {
            const json = await r.json().catch(() => null);
            if (!r.ok && !json) throw new Error(`HTTP ${r.status}`);
            return json;
        })
        .then(res => {
            this.showLoading(false);
            const msg = res?.data?.message || res?.message;
            if (res && res.success) {
                this.showToast(msg || 'تم تحديث الكاش بنجاح');
                if (res.data && res.data.cache_stats) {
                    this.cacheStatsData = res.data.cache_stats;
                    this.renderCacheTab(res.data.cache_stats);
                } else {
                    this.loadCacheStats();
                }
            } else {
                this.showToast(msg || 'فشل تفريغ الكاش', true);
            }
        })
        .catch(err => {
            this.showLoading(false);
            this.showToast('خطأ بالاتصال أثناء تفريغ الكاش: ' + (err.message || ''), true);
        });
    },

    prefetchAnalytics() {
        if (this.analyticsData || !this.pass) return;
        fetch(`${API_BASE}/analytics_api.php?action=range&days=14&_t=${Date.now()}`, {
            cache: 'no-store',
            headers: { 'X-Admin-Pass': this.pass }
        })
        .then(r => r.ok ? r.json() : null)
        .then(res => {
            if (res && res.ok && Array.isArray(res.data)) {
                this.analyticsData = res;
            }
        }).catch(() => {});
    },

    loadAnalytics(days = null, manualRefresh = false) {
        const rangeSelect = document.getElementById('analytics-range');
        const numDays = days || (rangeSelect ? rangeSelect.value : 14);
        const tbody = document.getElementById('analytics-table-body');
        const scopeLabel = document.getElementById('analytics-scope-label');

        const isFocused = !!(this.focusMode && this.focusMode.enabled && this.focusMode.specialty);
        if (scopeLabel) {
            scopeLabel.innerText = isFocused
                ? `تصفية المسار: ${this.getTrackLabel(this.focusMode.specialty, this.focusMode.year, this.focusMode.semester)} (بيانات الموقع)`
                : 'نطاق عالمي (كل المسارات)';
        }

        const renderData = (res) => {
            if (!res || !res.ok || !Array.isArray(res.data)) {
                if (tbody) tbody.innerHTML = '<tr><td colspan="4" class="p-6 text-center text-gray-500">لا توجد بيانات متاحة حالياً</td></tr>';
                return;
            }

            const statToday = document.getElementById('analytics-stat-today');
            const statPeak = document.getElementById('analytics-stat-peak');
            const statAvgDwell = document.getElementById('analytics-stat-avg-dwell');
            const statTotal = document.getElementById('analytics-stat-total-visits');

            if (statToday && res.summary) statToday.innerText = res.summary.today_students ?? 0;
            if (statPeak && res.summary) statPeak.innerText = (res.summary.peak_students ?? 0) + ' طالب';
            if (statAvgDwell && res.summary) statAvgDwell.innerText = res.summary.average_daily_dwell || '0s';
            if (statTotal && res.summary) statTotal.innerText = (res.summary.total_attendance ?? 0) + ' طالب';

            if (!tbody) return;
            if (res.data.length === 0) {
                tbody.innerHTML = '<tr><td colspan="4" class="p-6 text-center text-gray-500">لا توجد بيانات للفترة المحددة</td></tr>';
                return;
            }

            let html = '';
            res.data.forEach(row => {
                const dayAr = this.escapeHtml(row.day_ar || row.day || '');
                const students = row.verified_students ?? 0;
                const avgTime = this.escapeHtml(row.average_time_formatted || '--');
                const isCloud = row.source === 'cloudflare';
                const sourceBadge = isCloud 
                    ? `<span class="absolute end-full me-2 top-1/2 -translate-y-1/2 text-[10px] px-1.5 py-0.5 rounded bg-white/[0.04] text-gray-400 font-sans border border-white/5 whitespace-nowrap pointer-events-none" title="سجلات سحابية (Cloudflare RUM)">Cloudflare</span>` 
                    : '';
                
                html += `<tr class="hover:bg-white/[0.02] transition">
                    <td class="p-3 text-gray-300 font-mono">${this.escapeHtml(row.date || '')}</td>
                    <td class="p-3 text-gray-400 font-sans">${dayAr}</td>
                    <td class="p-3 text-center">
                        <div class="inline-flex items-center justify-center relative">
                            <span class="text-white font-bold font-mono">${students}</span>
                            ${sourceBadge}
                        </div>
                    </td>
                    <td class="p-3 text-center ${avgTime !== '--' ? 'text-slate-300' : 'text-gray-500'} font-mono">${avgTime}</td>
                </tr>`;
            });
            tbody.innerHTML = html;
        };

        if (!isFocused && !manualRefresh && String(numDays) === '14' && this.analyticsData) {
            renderData(this.analyticsData);
        } else if (tbody) {
            tbody.innerHTML = '<tr><td colspan="4" class="p-6 text-center text-gray-500">جاري تحميل بيانات التحليلات...</td></tr>';
        }

        if (this._analyticsAbortController) {
            try { this._analyticsAbortController.abort(); } catch (e) {}
        }
        this._analyticsAbortController = (typeof AbortController !== 'undefined') ? new AbortController() : null;
        this._analyticsReqSeq = (this._analyticsReqSeq || 0) + 1;
        const reqSeq = this._analyticsReqSeq;

        let url = `${API_BASE}/analytics_api.php?action=range&days=${encodeURIComponent(numDays)}&_t=${Date.now()}`;
        if (isFocused) {
            const trackYear = this.focusMode.specialty === 'pre-med' ? 1 : (this.focusMode.year || '');
            url += `&specialty=${encodeURIComponent(this.focusMode.specialty)}&year=${encodeURIComponent(trackYear)}`;
        }

        if (manualRefresh) this.showLoading(true);
        fetch(url, {
            cache: 'no-store',
            headers: { 'X-Admin-Pass': this.pass || '' },
            signal: this._analyticsAbortController ? this._analyticsAbortController.signal : undefined
        })
        .then(async r => {
            const json = await r.json().catch(() => null);
            if (!r.ok) {
                throw new Error(json?.error || json?.message || `HTTP ${r.status}`);
            }
            return json;
        })
        .then(res => {
            if (reqSeq !== this._analyticsReqSeq) return;
            if (manualRefresh) this.showLoading(false);
            if (!isFocused && String(numDays) === '14' && res && res.ok && Array.isArray(res.data)) {
                this.analyticsData = res;
            }
            renderData(res);
            if (manualRefresh) {
                this.showToast('تم تحديث بيانات التحليلات بنجاح');
            }
        })
        .catch(err => {
            if (err && err.name === 'AbortError') return;
            if (reqSeq !== this._analyticsReqSeq) return;
            if (manualRefresh) this.showLoading(false);
            console.error('Error fetching analytics:', err);
            if (tbody) {
                tbody.innerHTML = `<tr><td colspan="4" class="p-6 text-center text-rose-400">تعذر تحميل بيانات التحليلات (${this.escapeHtml(err.message || '')})</td></tr>`;
            }
            if (manualRefresh) {
                this.showToast('تعذر تحديث بيانات التحليلات: ' + (err.message || ''), true);
            }
        });
    }
};

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        window.AdminApp.init();
    });
} else {
    window.AdminApp.init();
}



