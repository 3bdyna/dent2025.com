/**
 * dashboard.js - Dent2025 Student Portal Client Engine
 * Handles routing, hydration, chapters & materials hub, Google Drive iframe streaming,
 * announcements, classes timetable, and in-place administrative controls.
 */

// Universal safe API base definitions
if (typeof window.API_BASE === 'undefined') {
    window.API_BASE = '';
}
var API_BASE = window.API_BASE;
const API_BASE_URL = '/dent2025_api.php';

// Safe HTML entity escaping helper
window.dentEscapeHtml = window.dentEscapeHtml || function(str) {
    if (str == null) return '';
    return String(str).replace(/[&<>"']/g, function(m) {
        return {
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;'
        }[m];
    });
};
var dentEscapeHtml = window.dentEscapeHtml;

// Protocol validator for links
function dentSafeUrl(url) {
    if (!url) return '#';
    const trimmed = String(url).trim();
    if (trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('mailto:')) {
        return trimmed;
    }
    return '#';
}

// Safe rich-text sanitizer for announcements
function dentSanitizeRichText(dirtyHtml) {
    if (!dirtyHtml) return '';
    try {
        const doc = new DOMParser().parseFromString(dirtyHtml, 'text/html');
        doc.querySelectorAll('script, style, iframe, object, embed, meta, link, base').forEach(el => el.remove());
        doc.querySelectorAll('*').forEach(el => {
            Array.from(el.attributes).forEach(attr => {
                const name = attr.name.toLowerCase();
                const val = attr.value.trim().toLowerCase();
                if (name.startsWith('on') || val.startsWith('javascript:') || val.startsWith('data:text/html')) {
                    el.removeAttribute(attr.name);
                }
            });
        });
        return doc.body.innerHTML;
    } catch (e) {
        return String(dirtyHtml).replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
    }
}

// Idempotent stylesheet injector (mounts once in <head>, preventing innerHTML churn)
function dentEnsureStyle(id, cssText) {
    if (!document.getElementById(id)) {
        const style = document.createElement('style');
        style.id = id;
        style.textContent = cssText;
        document.head.appendChild(style);
    }
}

// Centralized check for unloaded or placeholder iframes
function dentIsIframeUnloaded(iframe) {
    return !!(iframe && (!iframe.src || iframe.src === 'about:blank' || iframe.src === window.location.href));
}

// Centralized safe iframe source loader
function dentEnsureIframeSrc(iframe) {
    if (dentIsIframeUnloaded(iframe)) {
        const dataSrc = iframe.getAttribute('data-src');
        if (dataSrc) {
            iframe.src = dataSrc;
            return true;
        }
    }
    return false;
}

// Lazily create classic Google Drive iframe ONLY when user switches to classic viewer (eliminates 18 upfront iframes & ~380ms TBT)
function dentEnsureContainerIframe(iframeContainer) {
    if (!iframeContainer) return null;
    let iframe = iframeContainer.querySelector('iframe');
    if (!iframe) {
        const src = iframeContainer.getAttribute('data-iframe-src');
        if (!src) return null;
        iframe = document.createElement('iframe');
        iframe.style.colorScheme = 'light';
        iframe.setAttribute('data-src', src);
        iframe.title = iframeContainer.getAttribute('data-iframe-title') || 'Google Drive Folder';
        iframe.loading = 'lazy';
        iframe.src = src;
        iframeContainer.appendChild(iframe);
        return iframe;
    }
    dentEnsureIframeSrc(iframe);
    return iframe;
}

// Safe cohort selection reader
function dentGetSelection() {
    try {
        const raw = localStorage.getItem('dent2025_selection');
        if (!raw) return null;
        const sel = JSON.parse(raw);
        if (sel && sel.specialty === 'pre-med' && (sel.year === 0 || sel.year === '0')) {
            sel.year = 1;
            try { localStorage.setItem('dent2025_selection', JSON.stringify(sel)); } catch(err) {}
        }
        return sel;
    } catch(e) {
        return null;
    }
}

// Centralized localized academic context helper
function dentFormatContext(selection) {
    if (!selection || !selection.specialty) {
        return {
            specName: 'طب الأسنان',
            specNameFull: 'طب الأسنان',
            yearText: 'السنة الثالثة',
            semText: 'السنة 3 - الفصل 1',
            changerExtra: ' | السنة 3 | الفصل 1',
            subTitle: 'السنة الثالثة • طب الأسنان',
            fullNav: 'طب الأسنان - السنة 3 - الفصل 1'
        };
    }
    const spec = selection.specialty;
    const year = Number(selection.year) || 1;
    const sem = Number(selection.semester) || 1;
    
    const specNames = { dentistry: 'طب الأسنان', medicine: 'الطب البشري', 'pre-med': 'التحضيري' };
    const specNamesFull = { dentistry: 'طب الأسنان', medicine: 'الطب البشري', 'pre-med': 'السنة التحضيرية' };
    const yearNames = { 0: 'السنة الأولى', 1: 'السنة الأولى', 2: 'السنة الثانية', 3: 'السنة الثالثة', 4: 'السنة الرابعة', 5: 'السنة الخامسة', 6: 'السنة السادسة' };
    
    const specName = specNames[spec] || spec;
    const specNameFull = specNamesFull[spec] || spec;
    const yearText = yearNames[year] || `السنة ${year}`;
    
    let semText = `السنة ${year} - الفصل ${sem}`;
    let changerExtra = ` | السنة ${year} | الفصل ${sem}`;
    
    if (spec === 'medicine') {
        const semLevel = sem === 1 ? (year * 2 - 1) : (year * 2);
        semText = `السنة ${year} - الفصل ${sem} (مستوى ${semLevel} - جزء ${sem})`;
        changerExtra = ` | السنة ${year} | الفصل ${sem} (مستوى ${semLevel} - جزء ${sem})`;
    } else if (spec === 'pre-med') {
        semText = `السنة التحضيرية - الفصل ${sem}`;
        changerExtra = ` | الفصل ${sem}`;
    }
    
    const subTitle = spec === 'pre-med' ? `${specNameFull} • الفصل ${sem}` : `${yearText} • ${specNameFull}`;
    
    return {
        specName,
        specNameFull,
        yearText,
        semText,
        changerExtra,
        subTitle,
        fullNav: `${specName} - ${semText}`
    };
}

let currentSubjectsData = [];

// Global queue for background iframe loading
window.dentIframeQueue = [];
window.isDentIframeProcessing = false;

function processDentIframeQueue() {
    if (!window.dentIframeQueue || window.dentIframeQueue.length === 0) {
        window.isDentIframeProcessing = false;
        return;
    }
    window.isDentIframeProcessing = true;
    
    let iframe = window.dentIframeQueue.shift();
    if (iframe && dentEnsureIframeSrc(iframe)) {
        // Responsive interval between sequential background iframe loads
        setTimeout(processDentIframeQueue, 800);
    } else {
        processDentIframeQueue();
    }
}

function dentPreloadSubjectIframe(det, includeInactiveTab = false) {
    if (!det) return;
    const visibleIframe = det.querySelector('.dent-tab-panel.active iframe') || det.querySelector('iframe');
    dentEnsureIframeSrc(visibleIframe);

    if (includeInactiveTab) {
        const otherIframe = det.querySelector('.dent-tab-panel:not(.active) iframe');
        if (dentIsIframeUnloaded(otherIframe)) {
            if (!window.dentIframeQueue.includes(otherIframe)) {
                window.dentIframeQueue.push(otherIframe);
                if (!window.isDentIframeProcessing) {
                    window.isDentIframeProcessing = true;
                    setTimeout(processDentIframeQueue, 400);
                }
            }
        }
    }
}

function loadSubjectIframes(detailsEl) {
    if (!detailsEl || !detailsEl.open) return;
    dentPreloadSubjectIframe(detailsEl, true);
}


// =========================================================================
// 🔘 MULTI-SPECIALTY MASTER SWITCH (ON / OFF)
// =========================================================================
let DENT_MULTI_SPECIALTY_MODE = false;

// Synchronously hydrate portal mode from window (injected by loader) or sessionStorage
if (typeof window.DENT_MULTI_SPECIALTY_MODE === 'boolean') {
    DENT_MULTI_SPECIALTY_MODE = window.DENT_MULTI_SPECIALTY_MODE;
    try { sessionStorage.setItem('dent2025_multi_specialty_mode', DENT_MULTI_SPECIALTY_MODE ? '1' : '0'); } catch(e){}
} else {
    try {
        const cachedMode = sessionStorage.getItem('dent2025_multi_specialty_mode');
        if (cachedMode !== null) {
            DENT_MULTI_SPECIALTY_MODE = (cachedMode === '1' || cachedMode === 'true');
        }
    } catch(e){}
}

async function dentLoadPortalMode() {
    try {
        const response = await fetch(`${API_BASE_URL}?action=portal_settings&_t=${Date.now()}`, {
            cache: 'no-store',
            credentials: 'same-origin'
        });
        const payload = await response.json();
        if (payload && payload.success && payload.data && typeof payload.data.multi_specialty_mode === 'boolean') {
            DENT_MULTI_SPECIALTY_MODE = payload.data.multi_specialty_mode;
            try { sessionStorage.setItem('dent2025_multi_specialty_mode', DENT_MULTI_SPECIALTY_MODE ? '1' : '0'); } catch(e){}
        }
    } catch (e) {
        console.warn('Unable to load portal mode; using restricted mode.', e);
    }
}

// IMMEDIATE SELECTION CHECK:
function dentApplyPortalModeRouting() {
    const isWelcomePage = window.location.pathname.includes('wolcome') || window.location.pathname.includes('welcome');

    if (!DENT_MULTI_SPECIALTY_MODE) {
        // [OFF MODE]: Force default selection to Dentistry, Year 3, Semester 1
        const forcedSelection = { specialty: 'dentistry', year: 3, semester: 1 };
        localStorage.setItem('dent2025_selection', JSON.stringify(forcedSelection));
        
        // If user lands on welcome page directly, kick them to main page
        if (isWelcomePage) {
            document.documentElement.style.visibility = 'hidden';
            window.location.replace('/');
            return true;
        }
    } else {
        // [ON MODE]: Full multi-specialty portal
        if (isWelcomePage) return false;

        let isValidSelection = false;
        try {
            const raw = localStorage.getItem('dent2025_selection');
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && parsed.specialty && parsed.semester !== undefined) {
                    isValidSelection = true;
                }
            }
        } catch (e) {}

        if (!isValidSelection) {
            sessionStorage.setItem('dent2025_redirect_after', window.location.pathname);
            document.documentElement.style.visibility = 'hidden';
            window.location.replace('/wolcome/');
            return true;
        }
    }
    return false;
}

async function dentBootstrapDashboard() {
    const isKnownMode = (typeof window.DENT_MULTI_SPECIALTY_MODE === 'boolean') || 
                        (sessionStorage.getItem('dent2025_multi_specialty_mode') !== null);

    if (isKnownMode) {
        const redirected = dentApplyPortalModeRouting();
        if (redirected) return;

        document.documentElement.style.visibility = '';
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', dentInitDashboard, { once: true });
        } else {
            dentInitDashboard();
        }

        if (typeof window.DENT_MULTI_SPECIALTY_MODE !== 'boolean') {
            dentLoadPortalMode();
        }
    } else {
        document.documentElement.style.visibility = 'hidden';
        await dentLoadPortalMode();

        const redirected = dentApplyPortalModeRouting();
        if (redirected) return;

        document.documentElement.style.visibility = '';
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', dentInitDashboard, { once: true });
        } else {
            dentInitDashboard();
        }
    }
}

dentBootstrapDashboard();

function dentInitDashboard() {
    const isWelcomePage = window.location.pathname.includes('wolcome') || window.location.pathname.includes('welcome');
    const selection = dentGetSelection();
    
    // Inject path changer only if multi-specialty mode is ON
    if (DENT_MULTI_SPECIALTY_MODE && !isWelcomePage && selection && selection.specialty) {
        injectPathChanger(selection);
    }

    if (isWelcomePage) return;

    const isMainPage = window.location.pathname === '/' || window.location.pathname === '/index.php';
    
    // On the main page, only swap logo and load announcements (no chapters/materials)
    if (isMainPage) {
        if (selection) {
            renderLogo(selection);
            loadAnnouncements(selection);
        }
        return;
    }

    loadDashboardData();
}

let _inFlightDashboardPromise = null;

function loadDashboardData(forceRefresh = false) {
    const selection = dentGetSelection();
    if (!selection) return;


    // Update top nav if present
    const navText = document.getElementById('current-selection-text');
    if (navText) {
        navText.innerText = dentFormatContext(selection).fullNav;
    }

    renderLogo(selection);
    loadAnnouncements(selection);
    if (document.getElementById('dent-classes-target')) {
        loadClassesData(selection);
    }

    const cohortKey = `${selection.specialty}_${selection.year}_${selection.semester}`;
    const cacheKey = `dent2025_dashboard_data_${cohortKey}`;
    const cacheBuster = forceRefresh ? `&nocache=1&_t=${Date.now()}` : '';

    if (forceRefresh) {
        localStorage.removeItem(cacheKey);
    }

    const processData = (data) => {
        currentSubjectsData = data.subjects || [];
        window.currentSubjectsData = currentSubjectsData;
        renderChapters(currentSubjectsData);
    };

    // Zero-CLS SSR Hydration fast path: if PHP already pre-rendered this exact cohort, bind listeners without replacing DOM
    const chaptersContainer = document.getElementById('dynamic-chapters-container');
    const ssrPayload = window.__DENT_SSR_SUBJECTS;
    const hasMatchingSSR = !forceRefresh && !isAdmin() &&
        chaptersContainer &&
        chaptersContainer.dataset &&
        chaptersContainer.dataset.ssrCohort === cohortKey &&
        ssrPayload && ssrPayload.cohort === cohortKey && Array.isArray(ssrPayload.subjects);

    if (hasMatchingSSR) {
        currentSubjectsData = ssrPayload.subjects;
        window.currentSubjectsData = currentSubjectsData;
        dentBindChapterCardEvents(chaptersContainer);
        const ssrSnapshot = JSON.stringify({ subjects: ssrPayload.subjects });
        try { localStorage.setItem(cacheKey, ssrSnapshot); } catch (e) {}

        // Background freshness check after page load/idle (re-renders ONLY if server data actually changed)
        const runBgRefresh = () => {
            if (_inFlightDashboardPromise && _inFlightDashboardPromise._key === cacheKey) return;
            _inFlightDashboardPromise = fetch(`${API_BASE_URL}?action=data&specialty=${selection.specialty}&year=${selection.year}&semester=${selection.semester}`)
                .then(res => res.json())
                .then(data => {
                    if (data.success && data.data && Array.isArray(data.data.subjects)) {
                        const freshJson = JSON.stringify({ subjects: data.data.subjects });
                        if (freshJson !== ssrSnapshot) {
                            try { localStorage.setItem(cacheKey, JSON.stringify(data.data)); } catch (e) {}
                            processData(data.data);
                        }
                    }
                })
                .catch(() => {})
                .finally(() => { _inFlightDashboardPromise = null; });
            _inFlightDashboardPromise._key = cacheKey;
        };
        if (document.readyState === 'complete') {
            if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(runBgRefresh, { timeout: 2500 });
            else setTimeout(runBgRefresh, 1500);
        } else {
            window.addEventListener('load', () => {
                if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(runBgRefresh, { timeout: 2500 });
                else setTimeout(runBgRefresh, 1500);
            }, { once: true });
        }
        return;
    }

    const cachedData = forceRefresh ? null : localStorage.getItem(cacheKey);

    if (cachedData) {
        try {
            processData(JSON.parse(cachedData));
        } catch(e) {}
        
        // Prevent duplicate background fetches for the same context
        if (_inFlightDashboardPromise && _inFlightDashboardPromise._key === cacheKey) {
            return;
        }

        // Update cache in background and hot-refresh if server data was updated
        _inFlightDashboardPromise = fetch(`${API_BASE_URL}?action=data&specialty=${selection.specialty}&year=${selection.year}&semester=${selection.semester}${cacheBuster}`)
            .then(res => res.json())
            .then(data => { 
                if (data.success && data.data && Array.isArray(data.data.subjects)) {
                    const freshJson = JSON.stringify(data.data);
                    if (freshJson !== cachedData) {
                        localStorage.setItem(cacheKey, freshJson);
                        processData(data.data);
                    }
                }
            })
            .catch(() => {})
            .finally(() => {
                _inFlightDashboardPromise = null;
            });
        _inFlightDashboardPromise._key = cacheKey;
        return;
    }

    // Prevent parallel duplicate network fetches for the same context
    if (_inFlightDashboardPromise && _inFlightDashboardPromise._key === cacheKey) {
        return;
    }

    _inFlightDashboardPromise = fetch(`${API_BASE_URL}?action=data&specialty=${selection.specialty}&year=${selection.year}&semester=${selection.semester}${cacheBuster}`)
        .then(res => {
            if (!res.ok) throw new Error(`Server returned ${res.status}`);
            return res.json();
        })
        .then(data => {
            if (data.success) {
                if (data.data && Array.isArray(data.data.subjects)) {
                    localStorage.setItem(cacheKey, JSON.stringify(data.data));
                }
                processData(data.data);
            } else {
                showError('chapters', data.message || 'Unknown error from API');
                showError('materials', data.message || 'Unknown error from API');
            }
        })
        .catch(err => {
            console.error("API Error:", err);
            showError('chapters', 'تعذر الاتصال بالسيرفر (' + err.message + ')');
            showError('materials', 'تعذر الاتصال بالسيرفر (' + err.message + ')');
        })
        .finally(() => {
            _inFlightDashboardPromise = null;
        });
    _inFlightDashboardPromise._key = cacheKey;
}

function showError(section, msg) {
    const containerId = section === 'chapters' ? 'dynamic-chapters-container' : 'dynamic-materials-container';
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = `
        <div style="background: rgba(239,68,68,0.1); border: 1px dashed rgba(239,68,68,0.4); border-radius: 12px; padding: 30px; text-align: center; margin: 10px 0;">
            <p style="color:#f87171; font-size:1rem;">${msg}</p>
        </div>
    `;
}

// Check if user is in admin mode
function isAdmin() {
    return sessionStorage.getItem('dent2025_admin_pass') !== null;
}

// Determine "master" (full) admin privileges from server-granted permissions
function dentIsMaster() {
    if (!isAdmin()) return false;
    let perms = {};
    try { perms = JSON.parse(sessionStorage.getItem('dent2025_permissions') || '{}'); } catch(e) {}
    return !!perms.edit_core_subject || !!perms.delete_subject || !!perms.manage_passwords;
}

// Ensure base UI styles for subject admin buttons & modals
function dentEnsureBaseStyles() {
    dentEnsureStyle('dent-base-ui-styles', `
        .dent-chapter-admin-actions {
            margin-top: 15px; display: flex; gap: 8px; justify-content: flex-end;
            border-top: 1px dashed var(--dent-border-dashed, rgba(255,255,255,0.1)); padding-top: 12px;
        }
        .dent-admin-sub-btn {
            background: var(--dent-bg-pill, rgba(255,255,255,0.05)); border: 1px solid var(--dent-border-card, rgba(255,255,255,0.1));
            padding: 6px 12px; border-radius: 8px; color: var(--dent-text-secondary, #cbd5e1); cursor: pointer;
            transition: all 0.2s ease; font-family: inherit; font-size: 0.9rem;
        }
        .dent-admin-sub-btn:hover { background: var(--dent-bg-pill-hover, rgba(255,255,255,0.12)); color: var(--dent-text-light, #fff); }
        .dent-admin-sub-del {
            background: var(--dent-accent-danger-bg, rgba(185,28,28,0.12)); border-color: var(--dent-accent-danger-border, rgba(185,28,28,0.25)); color: var(--dent-accent-danger, #ef4444);
        }
        .dent-admin-sub-del:hover { background: var(--dent-accent-danger, rgba(185,28,28,0.25)); color: var(--dent-text-light, #fca5a5); }
        .dent-modal-input {
            width: 100%; box-sizing: border-box; background: var(--dent-bg-input, #121212);
            border: 1px solid var(--dent-border-subtle, rgba(255,255,255,0.12)); padding: 10px 14px; border-radius: 10px;
            color: var(--dent-text-light, #fff); font-size: 0.9rem; outline: none; font-family: inherit; transition: all 0.2s;
        }
        .dent-modal-input:focus {
            border-color: var(--dent-border-focus, rgba(255,255,255,0.4)); box-shadow: 0 0 0 3px rgba(255,255,255,0.08);
        }
        .dent-modal-input-danger {
            border-color: var(--dent-accent-danger-border, rgba(239,68,68,0.3));
        }
        .dent-modal-input-danger:focus {
            border-color: var(--dent-accent-danger-bright, #f87171); box-shadow: 0 0 0 3px var(--dent-accent-danger-bg, rgba(239,68,68,0.15));
        }
        .dent-modal-btn-cancel {
            background: var(--dent-bg-pill, rgba(255,255,255,0.06)); border: 1px solid var(--dent-border-card, rgba(255,255,255,0.12));
            padding: 10px 18px; border-radius: 10px; color: var(--dent-text-secondary, #cbd5e1); font-weight: 500;
            font-size: 0.9rem; cursor: pointer; transition: all 0.2s; font-family: inherit;
        }
        .dent-modal-btn-cancel:hover { background: var(--dent-bg-pill-hover, rgba(255,255,255,0.12)); color: var(--dent-text-light, #fff); }
        .dent-modal-btn-save {
            background: #262626; color: #ffffff; border: 1px solid rgba(255,255,255,0.2);
            padding: 10px 22px; border-radius: 10px; font-weight: 600; font-size: 0.9rem;
            cursor: pointer; transition: all 0.2s; font-family: inherit;
            box-shadow: 0 2px 10px rgba(0, 0, 0, 0.3);
        }
        .dent-modal-btn-save:hover { background: #333333; border-color: rgba(255,255,255,0.35); box-shadow: 0 4px 14px rgba(0, 0, 0, 0.5); }
    `);
}

// Generate Admin Action Buttons HTML
function getAdminButtons(sub) {
    if (!isAdmin()) return '';
    dentEnsureBaseStyles();
    const isMaster = dentIsMaster();
    const deleteBtn = isMaster ? `<button type="button" onclick="deleteSubject(${sub.id})" class="dent-admin-sub-btn dent-admin-sub-del">حذف (Delete)</button>` : '';

    return `
        <div class="dent-chapter-admin-actions">
            <button type="button" onclick="editSubject(${sub.id})" class="dent-admin-sub-btn">تعديل (Edit)</button>
            ${deleteBtn}
        </div>
    `;
}

// =========================================================================
// 📁 NATIVE 1-CLICK FILES ENGINE (Google Drive Scraped Manifest)
// =========================================================================

window.dentDriveFilesStore = window.dentDriveFilesStore || {};
window._dentInFlightFolderFetches = window._dentInFlightFolderFetches || {};

// Format File Badge based on filename extension
function dentGetFileBadgeInfo(fileName) {
    const ext = (fileName || '').split('.').pop().toLowerCase();
    if (ext === 'pdf') {
        return { cls: 'badge-pdf', label: 'PDF' };
    } else if (['ppt', 'pptx', 'pps', 'key'].includes(ext)) {
        return { cls: 'badge-ppt', label: 'PPT' };
    } else if (['doc', 'docx', 'rtf', 'txt'].includes(ext)) {
        return { cls: 'badge-doc', label: 'DOC' };
    } else if (['mp4', 'mov', 'avi', 'mkv', 'mp3', 'm4a'].includes(ext)) {
        return { cls: 'badge-video', label: 'MEDIA' };
    }
    const safeExt = ext.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase();
    return { cls: 'badge-generic', label: safeExt || 'FILE' };
}

// Fetch files from /backend/api_ai_exam.php?action=list_chapters (with in-flight deduplication)
async function dentFetchFolderFiles(folderId, forceRefresh = false) {
    if (!folderId) return [];
    const cleanId = String(folderId).replace(/^.*folders\//, '').replace(/^.*id=/, '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!cleanId) return [];
    const cacheKey = `dent_files_${cleanId}`;

    if (!forceRefresh) {
        try {
            const cached = sessionStorage.getItem(cacheKey);
            if (cached) {
                const parsed = JSON.parse(cached);
                if (Date.now() - parsed.timestamp < 180000 && Array.isArray(parsed.files)) { // 3 mins
                    return parsed.files;
                }
            }
        } catch (e) {}
    }

    // In-flight promise deduplication (skip dedup when force-refreshing)
    if (!forceRefresh && window._dentInFlightFolderFetches[cacheKey]) {
        return window._dentInFlightFolderFetches[cacheKey];
    }

    const refreshParam = forceRefresh ? '&refresh=1' : '';
    const apiBase = (typeof window.API_BASE !== 'undefined' ? window.API_BASE : '');
    const url = `${apiBase}/backend/api_ai_exam.php?action=list_chapters&folder_id=${encodeURIComponent(cleanId)}${refreshParam}`;

    const fetchPromise = (async () => {
        try {
            const res = await fetch(url);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            const files = Array.isArray(data.data) ? data.data : (Array.isArray(data) ? data : []);

            try {
                sessionStorage.setItem(cacheKey, JSON.stringify({
                    timestamp: Date.now(),
                    files: files
                }));
            } catch (e) {}

            return files;
        } catch (err) {
            console.warn('Native files fetch failed for folder:', folderId, err);
            return null; // Signals error/fallback
        } finally {
            delete window._dentInFlightFolderFetches[cacheKey];
        }
    })();

    window._dentInFlightFolderFetches[cacheKey] = fetchPromise;
    return fetchPromise;
}

window._dentNativeFilesState = window._dentNativeFilesState || {};

// Natural chronological / lecture-sequence sorting (fixes e.g. Lecture 10 before 2, or Microbiology-6 at the end)
function dentChapterSortKey(fileName) {
    return String(fileName || '')
        .replace(/\.[^/.]{1,6}$/, '')
        .toLowerCase()
        .replace(/[-_–—]+/g, ' ')
        .replace(/\b(?:part|lec(?:ture)?|ch(?:apter)?|week|session)\s*(\d+)/gi, '$1')
        .replace(/(?:المحاضرة|محاضرة|الشابتر|شابتر)\s*(\d+)/g, '$1')
        .replace(/\s+/g, ' ')
        .trim();
}

function dentSortChapterFiles(files, descending = false) {
    const sorted = [...files].sort((a, b) => {
        const hasA = typeof a.order_index === 'number' && !Number.isNaN(a.order_index);
        const hasB = typeof b.order_index === 'number' && !Number.isNaN(b.order_index);
        if (hasA && hasB) return a.order_index - b.order_index;
        if (hasA) return -1;
        if (hasB) return 1;
        const nameA = a.display_name || a.name || '';
        const nameB = b.display_name || b.name || '';
        const keyA = dentChapterSortKey(nameA);
        const keyB = dentChapterSortKey(nameB);
        const cmp = keyA.localeCompare(keyB, undefined, { numeric: true, sensitivity: 'base' });
        if (cmp !== 0) return cmp;
        return String(nameA).localeCompare(String(nameB), undefined, { numeric: true, sensitivity: 'base' });
    });
    return descending ? sorted.reverse() : sorted;
}

function dentBuildNativeFileItemsHtml(items) {
    if (!items || items.length === 0) {
        return `<div style="padding: 18px 12px; text-align: center; color: #71717a; font-size: 0.82rem; border: 1px dashed rgba(255,255,255,0.12); border-radius: 8px;">لا توجد ملفات مطابقة للبحث.</div>`;
    }
    return items.map(f => {
        const rawName = String(f.name || '');
        const dotIdx = rawName.lastIndexOf('.');
        const rawExt = (dotIdx > 0 && rawName.length - dotIdx <= 7) ? rawName.slice(dotIdx + 1) : '';
        const safeExt = rawExt.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase();
        const fallbackTitle = (dotIdx > 0 && rawExt) ? rawName.slice(0, dotIdx) : rawName;
        const displayName = (f.display_name && String(f.display_name).trim()) ? String(f.display_name).trim() : fallbackTitle;
        const safeFileId = encodeURIComponent(String(f.id || '').replace(/[^a-zA-Z0-9_-]/g, ''));
        const rawViewUrl = f.url || `https://drive.google.com/file/d/${safeFileId}/view`;
        const viewUrl = dentEscapeHtml(dentSafeUrl(rawViewUrl));
        const downloadUrl = dentEscapeHtml(`https://drive.google.com/uc?export=download&id=${safeFileId}`);
        const extTag = safeExt ? `<span class="dent-file-ext-tag">${safeExt}</span>` : '';
        const newTag = f.is_new ? `<span class="dent-file-ext-tag" style="background: rgba(16, 185, 129, 0.12); color: #a7f3d0; border-color: rgba(16, 185, 129, 0.25);">جديد</span>` : '';
        const subTags = `${extTag}${newTag}`;
        const seqNum = typeof f._seqNum === 'number' ? String(f._seqNum).padStart(2, '0') : '';
        return `
            <div class="dent-file-item">
                ${seqNum ? `<span class="dent-file-num">${seqNum}</span>` : ''}
                <a href="${viewUrl}" target="_blank" rel="noopener noreferrer" class="dent-file-link" title="${dentEscapeHtml(rawName)}">
                    <span class="dent-file-title">${dentEscapeHtml(displayName)}</span>
                    ${subTags ? `<span class="dent-file-sub">${subTags}</span>` : ''}
                </a>
                <div class="dent-file-actions">
                    <a href="${viewUrl}" target="_blank" rel="noopener noreferrer" class="dent-file-btn dent-file-preview-btn" title="معاينة">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
                        <span>معاينة</span>
                    </a>
                    <a href="${downloadUrl}" target="_blank" rel="noopener noreferrer" class="dent-file-btn dent-file-download-btn" title="تحميل">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                    </a>
                </div>
            </div>
        `;
    }).join('');
}

window.dentFilterNativeFiles = function(containerId, queryVal) {
    const state = window._dentNativeFilesState[containerId];
    if (!state) return;
    state.query = String(queryVal || '');
    dentRefreshNativeFilesView(containerId);
};

window.dentToggleNativeFilesOrder = function(containerId) {
    const state = window._dentNativeFilesState[containerId];
    if (!state) return;
    state.descending = !state.descending;
    const labelEl = document.getElementById(`${containerId}-order-label`);
    if (labelEl) {
        labelEl.textContent = state.descending ? 'الأخير ← الأول' : 'الأول ← الأخير';
    }
    dentRefreshNativeFilesView(containerId);
};

function dentRefreshNativeFilesView(containerId) {
    const state = window._dentNativeFilesState[containerId];
    const listEl = document.getElementById(`${containerId}-list`);
    if (!state || !listEl) return;

    const fullAsc = dentSortChapterFiles(state.files, false).map((f, idx) => ({ ...f, _seqNum: idx + 1 }));
    const q = state.query.trim().toLowerCase();
    const filtered = q
        ? fullAsc.filter(f => String(f.name || '').toLowerCase().includes(q) || String(f.display_name || '').toLowerCase().includes(q))
        : fullAsc;
    const ordered = state.descending ? [...filtered].reverse() : filtered;

    const countEl = document.getElementById(`${containerId}-count`);
    if (countEl) {
        countEl.textContent = `${ordered.length} ملف — ${state.descending ? 'من الأخير للأول' : 'مرتبة تسلسلياً'}`;
    }
    listEl.innerHTML = dentBuildNativeFileItemsHtml(ordered);
}

// Render native files container content
window.dentRenderNativeFiles = async function(containerId, folderId, forceRefresh = false) {
    const container = document.getElementById(containerId);
    if (!container) return;

    if (!folderId) {
        container.innerHTML = `
            <div style="padding: 20px 12px; text-align: center; color: #a1a1aa; font-size: 0.85rem;">
                لم يتم ربط مجلد جوجل درايف لهذه المادة بعد.
            </div>`;
        return;
    }

    // Minimal skeleton loading state
    container.innerHTML = `
        <div class="dent-files-list">
            <div class="dent-file-skeleton"></div>
            <div class="dent-file-skeleton"></div>
            <div class="dent-file-skeleton"></div>
        </div>
    `;

    const files = await dentFetchFolderFiles(folderId, forceRefresh);

    if (files === null) {
        // Fallback to Iframe on network error
        const isChapters = containerId.includes('chapters');
        const tabType = isChapters ? 'chapters' : 'materials';
        const subIdMatch = containerId.match(/\d+$/);
        const subId = subIdMatch ? subIdMatch[0] : '';
        container.innerHTML = `
            <div style="padding: 20px 12px; text-align: center; color: #a1a1aa; font-size: 0.85rem; line-height: 1.6;">
                تعذر تحميل قائمة الملفات السريعة مباشرة من درايف.<br>
                <div style="display: flex; gap: 8px; justify-content: center; margin-top: 10px; flex-wrap: wrap;">
                    <button type="button" class="dent-files-refresh-btn" onclick="dentRenderNativeFiles('${containerId}', '${folderId}', true)">
                        إعادة المحاولة
                    </button>
                    ${subId ? `
                        <button type="button" class="dent-files-refresh-btn" onclick="toggleDriveViewMode('${tabType}', ${subId})">
                            مستعرض درايف
                        </button>
                    ` : ''}
                </div>
            </div>`;
        return;
    }

    if (files.length === 0) {
        container.innerHTML = `
            <div style="padding: 20px 12px; text-align: center; color: #a1a1aa; font-size: 0.85rem;">
                المجلد فارغ حالياً (لا توجد ملفات مرفوعة).
                <div style="margin-top: 8px;">
                    <button type="button" class="dent-files-refresh-btn" onclick="dentRenderNativeFiles('${containerId}', '${folderId}', true)">
                        تحديث من درايف
                    </button>
                </div>
            </div>`;
        return;
    }

    const prevState = window._dentNativeFilesState[containerId] || {};
    window._dentNativeFilesState[containerId] = {
        files: files,
        query: prevState.query || '',
        descending: Boolean(prevState.descending)
    };
    const state = window._dentNativeFilesState[containerId];
    const safeCid = dentEscapeHtml(containerId);
    const safeFid = dentEscapeHtml(folderId);

    container.innerHTML = `
        <div class="dent-files-toolbar">
            <div class="dent-files-search-wrap">
                <svg class="dent-files-search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                <input type="search" class="dent-files-search-input" placeholder="ابحث عن شابتر..." value="${dentEscapeHtml(state.query)}" oninput="dentFilterNativeFiles('${safeCid}', this.value)" />
            </div>
            <button type="button" class="dent-files-order-btn" onclick="dentToggleNativeFilesOrder('${safeCid}')" title="عكس الترتيب">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5h10M11 9h7M11 13h4M3 17l3 3 3-3M6 18V4"></path></svg>
                <span id="${safeCid}-order-label">${state.descending ? 'الأخير ← الأول' : 'الأول ← الأخير'}</span>
            </button>
            <button type="button" class="dent-files-refresh-btn dent-files-refresh-icon-only" onclick="dentRenderNativeFiles('${safeCid}', '${safeFid}', true)" title="تحديث الملفات">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 4v6h-6"></path><path d="M1 20v-6h6"></path><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path></svg>
            </button>
        </div>
        <div class="dent-files-meta-bar">
            <span class="dent-files-count" id="${safeCid}-count"></span>
            <span>اضغط على الشابتر للمعاينة</span>
        </div>
        <div class="dent-files-list" id="${safeCid}-list"></div>
    `;

    dentRefreshNativeFilesView(containerId);
};

// Toggle between Native 1-Click Files List and Classic Iframe
window.toggleDriveViewMode = function(tabType, subId, btn) {
    const nativeContainer = document.getElementById(`dent-native-files-${tabType}-${subId}`);
    const iframeContainer = document.getElementById(`dent-iframe-container-${tabType}-${subId}`);
    const card = document.getElementById(`dent-subject-card-${subId}`);
    if (!nativeContainer || !iframeContainer) return;

    const isIframeVisible = iframeContainer.style.display !== 'none';

    if (isIframeVisible) {
        // Switch back to Native
        iframeContainer.style.display = 'none';
        nativeContainer.style.display = 'block';
        const toggleBtn = btn || (card ? card.querySelector(`.dent-view-toggle-btn`) : null);
        if (toggleBtn) {
            const span = toggleBtn.querySelector('span');
            if (span) span.textContent = 'مستعرض درايف الكلاسيكي';
        }
        if (card) {
            const expBtn = card.querySelector(`#dent-panel-${tabType}-${subId} .dent-expand-toggle-btn`);
            if (expBtn) expBtn.style.display = 'none';
        }
    } else {
        // Switch to Iframe
        nativeContainer.style.display = 'none';
        iframeContainer.style.display = 'block';
        dentEnsureContainerIframe(iframeContainer);
        const toggleBtn = btn || (card ? card.querySelector(`.dent-view-toggle-btn`) : null);
        if (toggleBtn) {
            const span = toggleBtn.querySelector('span');
            if (span) span.textContent = 'قائمة الملفات السريعة (Native)';
        }
        if (card) {
            const expBtn = card.querySelector(`#dent-panel-${tabType}-${subId} .dent-expand-toggle-btn`);
            if (expBtn) expBtn.style.display = 'inline-flex';
        }
    }
};

// Global helper for tab switching inside subject cards
window.switchDentTab = function(subId, tabType, event) {
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }
    const card = document.getElementById(`dent-subject-card-${subId}`);
    if (!card) return;

    // Toggle button active classes
    const btns = card.querySelectorAll('.dent-tab-btn');
    btns.forEach(b => b.classList.remove('active'));

    const clickedBtn = (event && event.currentTarget) ? event.currentTarget : card.querySelector(`.dent-tab-btn[data-tab="${tabType}"]`);
    if (clickedBtn) clickedBtn.classList.add('active');

    // Toggle panel active classes
    const panels = card.querySelectorAll('.dent-tab-panel');
    panels.forEach(p => p.classList.remove('active'));

    const activePanel = document.getElementById(`dent-panel-${tabType}-${subId}`);
    if (activePanel) {
        activePanel.classList.add('active');

        // Hydrate Native Files list if not yet loaded
        const nativeContainer = activePanel.querySelector('.dent-native-files-container');
        if (nativeContainer && !nativeContainer.dataset.loaded) {
            nativeContainer.dataset.loaded = 'true';
            dentRenderNativeFiles(nativeContainer.id, nativeContainer.dataset.folderId);
        }

        const iframeContainer = activePanel.querySelector('.dent-chapter-iframe-container');
        if (iframeContainer && iframeContainer.style.display !== 'none') {
            dentEnsureContainerIframe(iframeContainer);
        }
    }
};

// ---------------------------------------------------------
// Render Chapters (Unified Subjects Hub)
// ---------------------------------------------------------
// Build the collapsible body of a single subject card lazily (keeps closed cards tiny on initial load)
function dentBuildSubjectCardBodyHtml(sub) {
    let infoHtml = "";
    if (sub.hours) infoHtml += `<div class="dent-info-item"><span class="dent-info-label">الساعات:</span><span class="dent-info-value" dir="auto">${dentEscapeHtml(sub.hours)}</span></div>`;
    if (sub.marks) infoHtml += `<div class="dent-info-item"><span class="dent-info-label">توزيع الدرجات:</span><span class="dent-info-value" dir="auto">${dentEscapeHtml(sub.marks)}</span></div>`;

    let adminBtns = getAdminButtons(sub);
    let infoBox = (infoHtml || adminBtns) ? `<div class="dent-chapter-info-box">${infoHtml}${adminBtns}</div>` : '';

    const cleanChapFolderId = (sub.chapters_folder_id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const cleanMatFolderId = (sub.materials_folder_id || '').replace(/[^a-zA-Z0-9_-]/g, '');

    return `
        ${infoBox}

        <div class="dent-tab-switcher">
            <button type="button" class="dent-tab-btn active" data-tab="chapters" onclick="switchDentTab(${sub.id}, 'chapters', event)">
                الشابترات والمحاضرات
            </button>
            <button type="button" class="dent-tab-btn" data-tab="materials" onclick="switchDentTab(${sub.id}, 'materials', event)">
                المصادر الإضافية والروابط
            </button>
        </div>

        <div class="dent-tab-content-container">
            <!-- TAB 1: CHAPTERS -->
            <div id="dent-panel-chapters-${sub.id}" class="dent-tab-panel active">
                ${cleanChapFolderId ? `
                    <!-- Native 1-Click Files List -->
                    <div class="dent-native-files-container" id="dent-native-files-chapters-${sub.id}" data-folder-id="${cleanChapFolderId}"></div>

                    <!-- Classic Iframe Container (Hidden by default, iframe created lazily on click) -->
                    <div class="dent-chapter-iframe-container" id="dent-iframe-container-chapters-${sub.id}" data-iframe-src="https://drive.google.com/embeddedfolderview?id=${cleanChapFolderId}#list" data-iframe-title="${dentEscapeHtml(sub.name)} Chapters" style="display: none;"></div>
                    <div class="dent-tab-footer">
                        <button type="button" class="dent-drive-action-btn dent-view-toggle-btn" onclick="toggleDriveViewMode('chapters', ${sub.id}, this)" title="التبديل بين القائمة السريعة ومستعرض درايف">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="9" y1="21" x2="9" y2="9"></line></svg>
                            <span>مستعرض درايف الكلاسيكي</span>
                        </button>
                        <button type="button" class="dent-drive-action-btn dent-expand-toggle-btn" style="display: none;" onclick="toggleIframeExpand('dent-iframe-container-chapters-${sub.id}', this)" title="تكبير أو تصغير مساحة العرض">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>
                            <span>تكبير العرض</span>
                        </button>
                        <a href="https://drive.google.com/drive/folders/${cleanChapFolderId}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" class="dent-drive-action-btn" title="فتح المجلد في Google Drive للرفع والتنزيل">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
                            فتح المجلد / رفع ملفات
                        </a>
                    </div>
                ` : `
                    <div style="padding: 30px 15px; text-align: center; color: #94a3b8; font-size: 0.88rem; background: rgba(0,0,0,0.15);">
                        لم يتم ربط مجلد جوجل درايف للشابترات بعد. (قيد التجهيز من قبل ممثل الدفعة)
                    </div>
                `}
            </div>

            <!-- TAB 2: MATERIALS & LINKS -->
            <div id="dent-panel-materials-${sub.id}" class="dent-tab-panel">
                ${cleanMatFolderId ? `
                    <!-- Native 1-Click Files List -->
                    <div class="dent-native-files-container" id="dent-native-files-materials-${sub.id}" data-folder-id="${cleanMatFolderId}"></div>

                    <!-- Classic Iframe Container (Hidden by default, iframe created lazily on click) -->
                    <div class="dent-chapter-iframe-container" id="dent-iframe-container-materials-${sub.id}" data-iframe-src="https://drive.google.com/embeddedfolderview?id=${cleanMatFolderId}#list" data-iframe-title="${dentEscapeHtml(sub.name)} Materials" style="display: none;"></div>
                ` : `
                    <div style="padding: 20px 15px; text-align: center; color: #94a3b8; font-size: 0.88rem; background: rgba(0,0,0,0.15);">
                        لم يتم ربط مجلد جوجل درايف للمصادر بعد.
                    </div>
                `}
                <div class="dent-materials-links" style="padding: 12px 16px; border-top: 1px solid rgba(255,255,255,0.05);">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                        <h4 style="margin: 0; font-size: 0.85rem; font-weight: 600; color: #cbd5e1;">روابط مساعدة <span class="en" style="font-size: 0.75rem; color: #94a3b8; font-weight: 400;">(Helpful Links)</span></h4>
                        ${isAdmin() ? `<button onclick="openAddLinkModal(${sub.id})" class="dent-add-link-btn" style="padding: 3px 10px; font-size: 0.75rem;">+ إضافة رابط</button>` : ''}
                    </div>
                    ${generateLinksHtml(sub.links)}
                </div>
                ${cleanMatFolderId ? `
                    <div class="dent-tab-footer">
                        <button type="button" class="dent-drive-action-btn dent-view-toggle-btn" onclick="toggleDriveViewMode('materials', ${sub.id}, this)" title="التبديل بين القائمة السريعة ومستعرض درايف">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="9" y1="21" x2="9" y2="9"></line></svg>
                            <span>مستعرض درايف الكلاسيكي</span>
                        </button>
                        <button type="button" class="dent-drive-action-btn dent-expand-toggle-btn" style="display: none;" onclick="toggleIframeExpand('dent-iframe-container-materials-${sub.id}', this)" title="تكبير أو تصغير مساحة العرض">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>
                            <span>تكبير العرض</span>
                        </button>
                        <a href="https://drive.google.com/drive/folders/${cleanMatFolderId}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" class="dent-drive-action-btn" title="فتح مجلد المصادر في Google Drive للرفع والتنزيل">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
                            فتح المجلد / رفع ملفات
                        </a>
                    </div>
                ` : ''}
            </div>
        </div>
    `;
}

function dentHydrateSubjectCard(det) {
    if (!det || det.dataset.bodyHydrated === '1') return;
    const subId = det.dataset.subId || (det.id || '').replace('dent-subject-card-', '');
    const list = (Array.isArray(currentSubjectsData) && currentSubjectsData.length)
        ? currentSubjectsData
        : ((window.__DENT_SSR_SUBJECTS && Array.isArray(window.__DENT_SSR_SUBJECTS.subjects)) ? window.__DENT_SSR_SUBJECTS.subjects : []);
    const sub = list.find(s => String(s.id) === String(subId));
    if (!sub) return;
    det.dataset.bodyHydrated = '1';
    det.insertAdjacentHTML('beforeend', dentBuildSubjectCardBodyHtml(sub));
}

function renderChapters(subjects) {
    const container = document.getElementById('dynamic-chapters-container');
    if (!container) return;

    container.innerHTML = '';

    if (!subjects || subjects.length === 0) {
        container.innerHTML = `
            <div class="dent-chapters-wrapper">
                <div style="background: rgba(0,0,0,0.2); border: 1px dashed rgba(255,255,255,0.1); padding: 30px; text-align: center; border-radius: 12px;">
                    <p style="color:#94a3b8; font-size:0.9rem;">(لم يتم إضافة مواد لهذا الفصل بعد. تواصل مع الليدر لإضافتها)</p>
                </div>
            </div>
        `;
        container.style.opacity = '1';
        return;
    }

    let html = `
    <div class="dent-section-header">
        <h2 class="dent-section-title">المواد الدراسية</h2>
        <p class="dent-section-subtitle">اختر المادة للوصول الفوري إلى الشابترات والمحاضرات والمصادر الإضافية</p>
    </div>
    <div class="dent-chapters-wrapper">`;

    subjects.forEach((sub) => {
        const cleanChapFolderId = (sub.chapters_folder_id || '').replace(/[^a-zA-Z0-9_-]/g, '');

        html += `
        <details class="dent-chapter-details" id="dent-subject-card-${sub.id}" data-sub-id="${sub.id}" data-body-hydrated="0">
            <summary class="dent-chapter-summary">
                <span class="dent-summary-main">
                    <span class="dent-summary-title">${dentEscapeHtml(sub.name)}</span>
                    ${cleanChapFolderId ? `
                        <a href="https://drive.google.com/drive/folders/${cleanChapFolderId}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" class="dent-summary-drive-btn" title="فتح مجلد جوجل درايف مباشرة" aria-label="فتح مجلد Google Drive">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 10L6 20l-3-5L9 5z"></path><path d="M9 5h6l6 10h-6z"></path><path d="M6 20h12l3-5H9z"></path></svg>
                            <span>Google Drive</span>
                        </a>
                    ` : ''}
                </span>
            </summary>
        </details>
        `;
    });

    html += '</div>';
    container.innerHTML = html;
    container.style.opacity = '1';
    delete container.dataset.eventsBound;
    dentBindChapterCardEvents(container);
}

function dentBindChapterCardEvents(container) {
    if (!container || container.dataset.eventsBound === '1') return;
    container.dataset.eventsBound = '1';
    const details = container.querySelectorAll('.dent-chapter-details');

    // Smart Predictive Preloader for Native Files & Lazy Card Hydration:
    details.forEach((det) => {
        const summary = det.querySelector('.dent-chapter-summary');
        const triggerInstantPreload = () => {
            dentHydrateSubjectCard(det);
            const firstNative = det.querySelector('.dent-native-files-container');
            if (firstNative && firstNative.dataset.folderId) {
                dentFetchFolderFiles(firstNative.dataset.folderId, false);
            }
        };
        if (summary) {
            summary.addEventListener('mouseenter', triggerInstantPreload, { once: true, passive: true });
            summary.addEventListener('touchstart', triggerInstantPreload, { once: true, passive: true });
        }

        det.addEventListener('toggle', () => {
            if (det.open) {
                dentHydrateSubjectCard(det);
                const activeNativeContainer = det.querySelector('.dent-tab-panel.active .dent-native-files-container');
                if (activeNativeContainer && !activeNativeContainer.dataset.loaded) {
                    activeNativeContainer.dataset.loaded = 'true';
                    dentRenderNativeFiles(activeNativeContainer.id, activeNativeContainer.dataset.folderId);
                }

                const nextDet = det.nextElementSibling && det.nextElementSibling.matches('.dent-chapter-details')
                    ? det.nextElementSibling
                    : null;
                if (nextDet) {
                    dentHydrateSubjectCard(nextDet);
                    const nextNative = nextDet.querySelector('.dent-native-files-container');
                    if (nextNative && nextNative.dataset.folderId) {
                        dentFetchFolderFiles(nextNative.dataset.folderId, false);
                    }
                }
            }
        });
    });
}

window.refreshIframe = function(iframeId) {
    const iframe = document.getElementById(iframeId);
    if (iframe && iframe.src && iframe.src.includes('drive.google.com')) {
        let currentSrc = iframe.src;
        iframe.src = 'about:blank';
        setTimeout(() => { iframe.src = currentSrc; }, 100);
    }
};

window.toggleIframeExpand = function(containerId, btn) {
    const container = document.getElementById(containerId);
    if (!container) return;
    const isExpanded = container.classList.toggle('is-expanded');
    if (btn) {
        const label = btn.querySelector('span');
        const svg = btn.querySelector('svg');
        if (isExpanded) {
            if (label) label.textContent = 'تصغير العرض';
            if (svg) svg.innerHTML = '<polyline points="4 14 10 14 10 20"></polyline><polyline points="20 10 14 10 14 4"></polyline><line x1="14" y1="10" x2="21" y2="3"></line><line x1="3" y1="21" x2="10" y2="14"></line>';
        } else {
            if (label) label.textContent = 'تكبير العرض';
            if (svg) svg.innerHTML = '<polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line>';
        }
    }
};

// API calls for Edit and Delete
window.editSubject = function(id) {
    dentEnsureBaseStyles();
    const sub = currentSubjectsData.find(s => s.id == id);
    if (!sub) return;
    
    let th = 0, pr = 0;
    if (sub.hours) {
        const tMatch = sub.hours.match(/(\d+)\s*نظري/);
        const pMatch = sub.hours.match(/(\d+)\s*عملي/);
        if (tMatch) th = parseInt(tMatch[1]);
        if (pMatch) pr = parseInt(pMatch[1]);
        if (!tMatch && !pMatch && !isNaN(parseInt(sub.hours))) {
            th = parseInt(sub.hours);
        }
    }
    
    const isMaster = dentIsMaster();
    
    let modal = document.getElementById('dent-admin-modal');
    if (modal) modal.remove();
    
    const masterFieldsHTML = isMaster ? `
        <div style="margin-bottom:16px;">
            <label style="font-size:0.8rem; color:#f87171; font-weight:500; display:block; margin-bottom:6px;">رابط/ID مجلد الشابترات (خيارات الماستر)</label>
            <input type="text" id="dent-modal-chapters-id" placeholder="الصق ID مجلد الشابترات هنا" class="dent-modal-input dent-modal-input-danger">
        </div>
        <div style="margin-bottom:20px;">
            <label style="font-size:0.8rem; color:#f87171; font-weight:500; display:block; margin-bottom:6px;">رابط/ID مجلد المصادر الإضافية (خيارات الماستر)</label>
            <input type="text" id="dent-modal-materials-id" placeholder="الصق ID مجلد المصادر هنا" class="dent-modal-input dent-modal-input-danger">
        </div>
    ` : '';
    
    const nameInputHTML = isMaster ? `
        <input type="text" id="dent-modal-name" class="dent-modal-input">
    ` : `
        <input type="text" id="dent-modal-name" readonly class="dent-modal-input" style="background:rgba(255,255,255,0.04); border-color:rgba(255,255,255,0.08); color:#94a3b8; cursor:not-allowed;">
        <span style="font-size:0.75rem; color:#64748b; margin-top:4px; display:block;">(تعديل اسم المادة متاح لحساب الماستر فقط)</span>
    `;

    const modalHTML = `
    <div id="dent-admin-modal" style="display:none; position:fixed; top:0; left:0; width:100%; height:100%; background:var(--dent-bg-overlay, rgba(0,0,0,0.85)); backdrop-filter:blur(12px); -webkit-backdrop-filter:blur(12px); z-index:99999; align-items:center; justify-content:center; font-family:'Outfit', 'Noto Kufi Arabic', sans-serif; direction:rtl;">
        <div style="background: var(--dent-bg-modal, #121316); border: 1px solid var(--dent-border-card, rgba(255, 255, 255, 0.14)); border-radius: 16px; padding: 28px; width: 90%; max-width: 420px; box-shadow: var(--dent-shadow-modal, 0 25px 60px rgba(0,0,0,0.85)); color: #fff;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 22px;">
                <h3 style="margin:0; font-size:1.15rem; font-weight:600; color:#f8fafc;">تعديل بيانات المادة</h3>
                <button type="button" onclick="document.getElementById('dent-admin-modal').style.display='none'" style="background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.12); color:#cbd5e1; width:32px; height:32px; border-radius:8px; display:flex; align-items:center; justify-content:center; font-size:1.2rem; cursor:pointer;" title="إغلاق">×</button>
            </div>
            <input type="hidden" id="dent-modal-id">
            
            <div style="margin-bottom:16px;">
                <label style="font-size:0.8rem; color:#9ca3af; font-weight:500; display:block; margin-bottom:6px;">اسم المادة (Name)</label>
                ${nameInputHTML}
            </div>
            
            <div style="display:flex; gap:12px; margin-bottom:16px;">
                <div style="width:50%;">
                    <label style="font-size:0.8rem; color:#9ca3af; font-weight:500; display:block; margin-bottom:6px;">ساعات النظري</label>
                    <input type="number" id="dent-modal-th" min="0" class="dent-modal-input">
                </div>
                <div style="width:50%;">
                    <label style="font-size:0.8rem; color:#9ca3af; font-weight:500; display:block; margin-bottom:6px;">ساعات العملي</label>
                    <input type="number" id="dent-modal-pr" min="0" class="dent-modal-input">
                </div>
            </div>
            <div style="font-size:0.73rem; color:#94a3b8; margin-top:-10px; margin-bottom:16px; line-height:1.4;">
                💡 إذا كانت المادة نظرية بالكامل بدون معمل، ضع الساعات في النظري والعملي 0
            </div>
            
            <div style="margin-bottom:20px;">
                <label style="font-size:0.8rem; color:#9ca3af; font-weight:500; display:block; margin-bottom:6px;">توزيع الدرجات (Marks)</label>
                <input type="text" id="dent-modal-marks" class="dent-modal-input">
            </div>
            
            ${masterFieldsHTML}
            
            <div style="display:flex; gap:12px; justify-content:flex-end;">
                <button type="button" onclick="document.getElementById('dent-admin-modal').style.display='none'" class="dent-modal-btn-cancel">إلغاء</button>
                <button type="button" onclick="saveAdminModal()" class="dent-modal-btn-save">حفظ التعديلات</button>
            </div>
        </div>
    </div>
    `;
    document.body.insertAdjacentHTML('beforeend', modalHTML);
    modal = document.getElementById('dent-admin-modal');
    
    // Prefill
    document.getElementById('dent-modal-id').value = id;
    document.getElementById('dent-modal-name').value = sub.name || '';
    document.getElementById('dent-modal-th').value = th;
    document.getElementById('dent-modal-pr').value = pr;
    document.getElementById('dent-modal-marks').value = sub.marks || '';
    
    if (isMaster) {
        const chapEl = document.getElementById('dent-modal-chapters-id');
        const matEl = document.getElementById('dent-modal-materials-id');
        if (chapEl) chapEl.value = sub.chapters_folder_id || '';
        if (matEl) matEl.value = sub.materials_folder_id || '';
    }
    
    modal.style.display = 'flex';
};

window.saveAdminModal = function() {
    const id = document.getElementById('dent-modal-id').value;
    const name = document.getElementById('dent-modal-name').value;
    if (!name) return alert("الرجاء إدخال اسم المادة.");
    
    const th = parseInt(document.getElementById('dent-modal-th').value) || 0;
    const pr = parseInt(document.getElementById('dent-modal-pr').value) || 0;
    const marks = document.getElementById('dent-modal-marks').value;
    
    let hrsString = "";
    if (th > 0 && pr > 0) hrsString = `${th} نظري، ${pr} عملي`;
    else if (th > 0) hrsString = `${th} نظري`;
    else if (pr > 0) hrsString = `${pr} عملي`;
    
    const pass = sessionStorage.getItem('dent2025_admin_pass');
    document.getElementById('dent-admin-modal').style.display = 'none';
    
    const payload = {
        password: pass, id: id, name: name, doctor: '', hours: hrsString, marks: marks
    };
    
    const chapInput = document.getElementById('dent-modal-chapters-id');
    const matInput = document.getElementById('dent-modal-materials-id');
    
    if (chapInput && matInput) {
        const extractId = (str) => {
            if (!str) return '';
            const match = str.match(/folders\/([a-zA-Z0-9_-]+)/);
            return match ? match[1] : str;
        };
        payload.chapters_folder_id = extractId(chapInput.value.trim());
        payload.materials_folder_id = extractId(matInput.value.trim());
    }
    
    fetch(API_BASE_URL + '?action=edit', {
        method: 'POST',
        body: JSON.stringify(payload)
    }).then(r=>r.json()).then(res => {
        if(res.success) {
            const sel = dentGetSelection();
            if (sel) {
                localStorage.removeItem(`dent2025_dashboard_data_${sel.specialty}_${sel.year}_${sel.semester}`);
            }
            loadDashboardData(true);
        } else {
            alert(res.message || "حدث خطأ أثناء التعديل");
        }
    }).catch(() => alert("Connection error"));
};

window.deleteSubject = function(id) {
    if (!confirm("هل أنت متأكد من حذف هذه المادة؟ (لن تحذف المجلدات من درايف)")) return;

    const pass = sessionStorage.getItem('dent2025_admin_pass');
    fetch(API_BASE_URL + '?action=delete', {
        method: 'POST',
        body: JSON.stringify({ password: pass, id: id })
    }).then(r=>r.json()).then(res => {
        alert(res.message || res.data);
        if(res.success) loadDashboardData(true);
    }).catch(() => alert("Connection error"));
};

// ---------------------------------------------------------
// Inject Path Changer UI
// ---------------------------------------------------------
function injectPathChanger(selection) {
    if (document.getElementById('dent-path-changer')) return;

    const ctx = dentFormatContext(selection);
    const specName = ctx.specName;
    const extraText = ctx.changerExtra;

    const changer = document.createElement('div');
    changer.id = 'dent-path-changer';
    changer.innerHTML = `
        <div class="dent-path-changer-content" role="button" tabindex="0" title="انقر نقرًا مزدوجًا لتغيير المسار">
            <span class="dent-path-text">
                <span class="dent-path-main">${specName}</span>
                <span class="dent-path-extra">${extraText}</span>
            </span>
            <span class="dent-path-edit-icon">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
            </span>
        </div>
    `;

    dentEnsureStyle('dent-path-changer-styles', `
        #dent-path-changer {
            position: fixed;
            top: max(10px, env(safe-area-inset-top, 10px));
            left: 50%;
            transform: translateX(-50%);
            z-index: 9999;
            font-family: 'Outfit', 'Noto Kufi Arabic', sans-serif;
            direction: rtl;
        }
        .dent-path-changer-content {
            background: rgba(255, 255, 255, 0.08);
            backdrop-filter: blur(12px);
            -webkit-backdrop-filter: blur(12px);
            border: 1px solid rgba(255, 255, 255, 0.15);
            border-radius: 8px;
            padding: 6px 14px;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
            box-shadow: 0 4px 15px rgba(0,0,0,0.2);
            cursor: pointer;
            transition: all 0.4s cubic-bezier(0.4, 0, 0.2, 1);
            user-select: none;
            box-sizing: border-box;
            max-width: 500px;
            overflow: hidden;
            white-space: nowrap;
        }
        .dent-path-changer-content.minimized {
            padding: 4px 12px;
            border-radius: 12px;
            gap: 0;
            background: rgba(255, 255, 255, 0.05);
            border-color: rgba(255, 255, 255, 0.05);
            box-shadow: 0 2px 10px rgba(0,0,0,0.1);
        }
        .dent-path-changer-content:hover {
            background: rgba(255, 255, 255, 0.12);
            border-color: rgba(255, 255, 255, 0.3);
            transform: translateY(-2px);
            box-shadow: 0 6px 25px rgba(0,0,0,0.4);
        }
        .dent-path-changer-content:active {
            transform: translateY(0);
        }
        .dent-path-text {
            display: flex;
            align-items: center;
            color: var(--dent-text-primary, #f8fafc) !important;
            font-size: 0.8rem;
            font-weight: 500;
            letter-spacing: 0.3px;
        }
        .dent-path-main {
            transition: all 0.4s ease;
            color: var(--dent-text-primary, #f8fafc) !important;
        }
        .dent-path-changer-content.minimized .dent-path-main {
            font-size: 0.75rem;
            color: var(--dent-text-secondary, #94a3b8) !important;
        }
        .dent-path-extra {
            overflow: hidden;
            max-width: 300px;
            opacity: 1;
            transition: all 0.4s cubic-bezier(0.4, 0, 0.2, 1);
            color: var(--dent-text-secondary, #cbd5e1) !important;
        }
        .dent-path-changer-content.minimized .dent-path-extra {
            max-width: 0;
            opacity: 0;
            padding: 0;
            margin: 0;
        }
        .dent-path-edit-icon {
            color: var(--dent-text-secondary, #94a3b8) !important;
            display: flex;
            align-items: center;
            transition: all 0.4s ease;
            margin-right: 4px;
            overflow: hidden;
            max-width: 20px;
            opacity: 1;
        }
        .dent-path-changer-content.minimized .dent-path-edit-icon {
            max-width: 0;
            opacity: 0;
            margin-right: 0;
        }
        .dent-path-changer-content:hover .dent-path-edit-icon {
            color: var(--dent-text-primary, #f8fafc) !important;
        }
        @media (max-width: 768px) {
            #dent-path-changer {
                top: max(8px, env(safe-area-inset-top, 8px));
            }
            .dent-path-changer-content {
                padding: 4px 10px;
                gap: 6px;
            }
            .dent-path-text {
                font-size: 0.75rem;
            }
        }
    `);
    document.body.appendChild(changer);

    const contentBox = changer.querySelector('.dent-path-changer-content');
    let expandTimeout;

    // Start fully expanded, auto-minimize after 2.5 seconds
    expandTimeout = setTimeout(() => {
        contentBox.classList.add('minimized');
    }, 2500);

    contentBox.addEventListener('click', () => {
        if (contentBox.classList.contains('minimized')) {
            contentBox.classList.remove('minimized');
            clearTimeout(expandTimeout);
            expandTimeout = setTimeout(() => {
                contentBox.classList.add('minimized');
            }, 3000);
        } else {
            window.getSelection().removeAllRanges();
            localStorage.removeItem('dent2025_selection');
            document.documentElement.style.visibility = 'hidden';
            window.location.href = '/wolcome/';
        }
    });
}

// ---------------------------------------------------------
// Render Dynamic Logo & Announcements
// ---------------------------------------------------------
function renderLogo(selection) {
    let logoPath = '/logos/dent2025.png';
    let logoW = 40, logoH = 54;
    if (selection.specialty === 'dentistry') { logoPath = '/logos/dentistry-sm.webp?v=20261205'; logoW = 40; logoH = 54; }
    else if (selection.specialty === 'medicine') { logoPath = '/logos/medicine-sm.webp?v=20261205'; logoW = 46; logoH = 54; }
    else if (selection.specialty === 'pre-med') { logoPath = '/logos/pre-med-sm.webp?v=20261205'; logoW = 46; logoH = 54; }
    
    const baseLogoPath = logoPath.split('?')[0];
    const siteLogos = document.querySelectorAll('.site-logo img, .custom-logo');
    siteLogos.forEach(img => {
        const currentSrc = img.getAttribute('src') || '';
        if (!currentSrc.includes(baseLogoPath)) {
            img.src = logoPath;
        }
        img.width = logoW;
        img.height = logoH;
        if (!img.alt) img.alt = 'Dent 2025';
        img.removeAttribute('srcset');
        img.removeAttribute('sizes');
    });

    let container = document.getElementById('dynamic-logo-container');
    if (container) {
        container.innerHTML = '';
    }
}

function loadAnnouncements(selection) {
    let container = document.getElementById('dynamic-announcements-container');
    if (!container) return;

    const cohortKey = `${selection.specialty}_${selection.year}_${selection.semester}`;
    const hasSSR = container.dataset && container.dataset.ssrCohort === cohortKey && !!container.querySelector('.dent-announcements-simple');
    const cacheKey = `dent_ann_cache_${cohortKey}`;
    let hasCached = hasSSR;
    try {
        const cachedRaw = sessionStorage.getItem(cacheKey);
        if (cachedRaw) {
            renderAnnouncements(JSON.parse(cachedRaw), selection);
            hasCached = true;
        }
    } catch (e) {}

    if (!hasCached) {
        container.innerHTML = `<div style="text-align:center; color:#94a3b8; margin-top: 24px; margin-bottom: 20px;">جاري تحميل المهام...</div>`;
    }
    
    fetch(`/announcements_api.php?specialty=${selection.specialty}&year=${selection.year}&semester=${selection.semester}&_t=${Date.now()}`)
        .then(res => res.json())
        .then(data => {
            const payload = data.success ? (data.data || {}) : {};
            try { sessionStorage.setItem(cacheKey, JSON.stringify(payload)); } catch (e) {}
            // Avoid unnecessary DOM replacement if server-rendered HTML already matches and user is not admin
            const existing = container.querySelector('#dent-ann-display');
            const newContent = (payload.content && payload.content.trim() !== '' && payload.content.trim() !== '<p></p>' && payload.content.trim() !== '<br>')
                ? payload.content.trim()
                : 'لا يوجد إعلانات حالياً.';
            if (hasSSR && !isAdmin() && existing && existing.innerHTML.trim() === newContent) {
                return;
            }
            renderAnnouncements(payload, selection);
        })
        .catch(err => {
            console.error("Announcements Error:", err);
            if (!hasCached) renderAnnouncements({}, selection);
        });
}

window.formatAnnouncementsTimeAgo = window.formatAnnouncementsTimeAgo || function(timestamp) {
    if (!timestamp) return '';
    const nowSec = Math.floor(Date.now() / 1000);
    const diffSec = Math.max(0, nowSec - Number(timestamp));
    const diffDays = Math.floor(diffSec / 86400);

    if (diffDays === 0) {
        const diffHours = Math.floor(diffSec / 3600);
        if (diffHours === 0) {
            const diffMin = Math.floor(diffSec / 60);
            if (diffMin <= 1) return 'الآن';
            return `منذ ${diffMin} دقيقة`;
        }
        if (diffHours === 1) return 'منذ ساعة';
        if (diffHours === 2) return 'منذ ساعتين';
        if (diffHours >= 3 && diffHours <= 10) return `منذ ${diffHours} ساعات`;
        return `منذ ${diffHours} ساعة`;
    }
    if (diffDays === 1) return 'منذ يوم';
    if (diffDays === 2) return 'منذ يومين';
    if (diffDays >= 3 && diffDays <= 10) return `منذ ${diffDays} أيام`;
    return `منذ ${diffDays} يوم`;
};
var formatAnnouncementsTimeAgo = window.formatAnnouncementsTimeAgo;

function renderAnnouncements(dataObj, selection) {
    const container = document.getElementById('dynamic-announcements-container');
    if (!container) return;
    
    dentEnsureStyle('dent-announcements-styles', `
        .dent-announcements-simple {
            background: rgba(255, 255, 255, 0.05);
            border: 1px solid rgba(255, 255, 255, 0.05);
            border-radius: 14px;
            padding: 16px 20px 14px 20px;
            margin-top: 24px;
            margin-bottom: 25px;
            direction: rtl;
            font-family: 'Outfit', 'Noto Kufi Arabic', sans-serif;
            position: relative;
        }
        @media (max-width: 768px) {
            .dent-announcements-simple {
                margin-top: 18px;
                margin-bottom: 20px;
            }
        }
        .dent-ann-content { font-size: 1rem; line-height: 1.6; color: var(--dent-text-primary, #cbd5e1); }
        .dent-ann-content p { margin-top: 0; margin-bottom: 6px; }
        .dent-ann-content p:last-child,
        .dent-ann-content ul:last-child,
        .dent-ann-content ol:last-child,
        .dent-ann-content > *:last-child { margin-bottom: 0 !important; }
        .dent-ann-content p:empty,
        .dent-ann-content br:last-child { display: none; }
        .dent-ann-content[contenteditable="true"] {
            background: var(--dent-bg-card-subtle, rgba(0,0,0,0.3)); border: 1px dashed var(--dent-border-hover, rgba(255,255,255,0.3)); padding: 15px; border-radius: 8px; outline: none; min-height: 40px;
        }
        .dent-ann-toolbar { display: none; gap: 8px; margin-bottom: 15px; border-bottom: 1px solid var(--dent-border-subtle, rgba(255,255,255,0.1)); padding-bottom: 10px; }
        .dent-toolbar-btn { background: var(--dent-bg-pill, rgba(255,255,255,0.05)); border: 1px solid var(--dent-border-card, rgba(255,255,255,0.1)); color: var(--dent-text-secondary, #d4d4d8); padding: 5px 10px; border-radius: 6px; font-size: 0.9rem; cursor: pointer; transition: all 0.2s; font-family: inherit; font-weight: bold; }
        .dent-toolbar-btn:hover { background: var(--dent-bg-pill-hover, rgba(255,255,255,0.15)); }
        .dent-ann-top-left {
            position: absolute;
            top: 15px;
            left: 15px;
            display: flex;
            align-items: center;
            gap: 8px;
            z-index: 10;
        }
        .dent-ann-time-badge {
            background: var(--dent-bg-pill, rgba(255, 255, 255, 0.04));
            border: 1px solid var(--dent-border-subtle, rgba(255, 255, 255, 0.08));
            color: var(--dent-text-secondary, #a1a1aa);
            padding: 3px 8px;
            border-radius: 6px;
            font-size: 0.75rem;
            font-weight: 500;
            user-select: none;
            display: inline-flex;
            align-items: center;
            gap: 4px;
        }
        .dent-ann-edit-btn {
            background: var(--dent-bg-pill, rgba(255,255,255,0.05));
            border: 1px solid var(--dent-border-card, rgba(255,255,255,0.1));
            color: var(--dent-text-secondary, #d4d4d8);
            padding: 4px 10px;
            border-radius: 6px;
            font-size: 0.75rem;
            cursor: pointer;
            transition: all 0.2s;
            font-family: inherit;
        }
        .dent-ann-edit-btn:hover { background: var(--dent-bg-pill-hover, rgba(255,255,255,0.1)); }
        .dent-ann-save-btn {
            background: #262626;
            border: 1px solid rgba(255, 255, 255, 0.2);
            color: var(--dent-text-light, #ffffff);
            padding: 4px 10px;
            border-radius: 6px;
            font-size: 0.75rem;
            font-weight: 600;
            cursor: pointer;
            display: none;
            font-family: inherit;
        }
    `);

    let content = dataObj.content || "لا يوجد إعلانات حالياً.";
    let hasActualContent = dataObj.content && dataObj.content.trim() !== '' && dataObj.content.trim() !== '<p></p>' && dataObj.content.trim() !== '<br>';
    
    let timeAgoText = '';
    let dateTooltip = '';
    if (hasActualContent && dataObj.last_updated) {
        timeAgoText = formatAnnouncementsTimeAgo(dataObj.last_updated);
        try {
            const d = new Date(Number(dataObj.last_updated) * 1000);
            dateTooltip = d.toLocaleDateString('ar-EG', { year: 'numeric', month: 'numeric', day: 'numeric' });
        } catch(e) {}
    }
    
    container.innerHTML = `
    <div class="dent-announcements-simple">
        <div class="dent-ann-top-left">
            ${timeAgoText ? `<span class="dent-ann-time-badge" ${dateTooltip ? `title="آخر تحديث: ${dateTooltip}"` : ''}>${timeAgoText}</span>` : ''}
            ${isAdmin() ? `<button type="button" id="btn-edit-ann" class="dent-ann-edit-btn" onclick="toggleEditAnnouncements()">تعديل</button>
                           <button type="button" id="btn-save-ann" class="dent-ann-save-btn" onclick="saveAnnouncements()">حفظ</button>` : ''}
        </div>
        
        <div id="dent-ann-toolbar" class="dent-ann-toolbar">
            <button type="button" class="dent-toolbar-btn" onmousedown="event.preventDefault()" onclick="document.execCommand('bold', false, null)" title="عريض (Bold)">B</button>
            <button type="button" class="dent-toolbar-btn" onmousedown="event.preventDefault()" onclick="document.execCommand('italic', false, null)" style="font-style: italic;" title="مائل (Italic)">I</button>
            <button type="button" class="dent-toolbar-btn" onmousedown="event.preventDefault()" onclick="document.execCommand('underline', false, null)" style="text-decoration: underline;" title="تسطير (Underline)">U</button>
            <span style="color:rgba(255,255,255,0.2);">|</span>
            <button type="button" class="dent-toolbar-btn" onmousedown="event.preventDefault()" onclick="document.execCommand('fontSize', false, '5')" title="نص كبير (Large Text)">كبير</button>
            <button type="button" class="dent-toolbar-btn" onmousedown="event.preventDefault()" onclick="document.execCommand('fontSize', false, '3')" title="نص عادي (Normal Text)">عادي</button>
            <button type="button" class="dent-toolbar-btn" onmousedown="event.preventDefault()" onclick="document.execCommand('insertUnorderedList', false, null)" title="قائمة نقطية (Bullet List)">• قائمة</button>
        </div>

        <div id="dent-ann-display" class="dent-ann-content">${content}</div>
    </div>
    `;
}

window.toggleEditAnnouncements = function() {
    const display = document.getElementById('dent-ann-display');
    const btnEdit = document.getElementById('btn-edit-ann');
    const btnSave = document.getElementById('btn-save-ann');
    const toolbar = document.getElementById('dent-ann-toolbar');
    
    if (display.getAttribute('contenteditable') === 'true') {
        display.setAttribute('contenteditable', 'false');
        toolbar.style.display = 'none';
        btnEdit.style.display = 'block';
        btnSave.style.display = 'none';
        
        const sel = dentGetSelection() || {};
        loadAnnouncements(sel);
    } else {
        if (display.innerText.trim() === 'لا يوجد إعلانات حالياً.') {
            display.innerHTML = '';
        }
        display.setAttribute('contenteditable', 'true');
        toolbar.style.display = 'flex';
        display.focus();
        btnEdit.style.display = 'none';
        btnSave.style.display = 'block';
    }
};

window.saveAnnouncements = function() {
    const display = document.getElementById('dent-ann-display');
    let content = display.innerHTML || '';
    
    content = dentSanitizeRichText(content);
    content = content.replace(/(?:<p>(?:<br\s*\/?>|&nbsp;|\s)*<\/p>|<br\s*\/?>|\s)+$/gi, '').trim();
    if (!content || content === '<br>' || content === '<p></p>' || content === 'لا يوجد إعلانات حالياً.') {
        content = '';
    }
    
    const pass = sessionStorage.getItem('dent2025_admin_pass');
    const sel = dentGetSelection() || {};
    
    const btnSave = document.getElementById('btn-save-ann');
    const oldText = btnSave.innerText;
    btnSave.innerText = 'جاري الحفظ...';
    btnSave.disabled = true;

    fetch('/announcements_api.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ specialty: sel.specialty, year: sel.year, semester: sel.semester, content: content, password: pass })
    })
    .then(r => r.json())
    .then(res => {
        btnSave.disabled = false;
        if(res.success) {
            loadAnnouncements(sel);
        } else {
            btnSave.innerText = oldText;
            alert("Error: " + res.message);
        }
    }).catch(() => {
        btnSave.disabled = false;
        btnSave.innerText = oldText;
        alert("حدث خطأ في الاتصال");
    });
};

// ---------------------------------------------------------
// Classes Schedule Logic
// ---------------------------------------------------------
let currentClassesData = [];
let _inFlightClassesPromise = null;

function formatTime(time) {
    if (!time || typeof time !== 'string') return '';
    let parts = time.split(':');
    if (parts.length < 2) return time;
    let h = parseInt(parts[0], 10);
    let m = parts[1];
    if (isNaN(h)) return time;
    let ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12; if (h === 0) h = 12;
    return `${h.toString().padStart(2,'0')}:${m} ${ampm}`;
}

function loadClassesData(selection) {
    if (!selection) return Promise.resolve();
    const key = `${selection.specialty}_${selection.year}_${selection.semester}`;
    if (_inFlightClassesPromise && _inFlightClassesPromise._key === key) {
        return _inFlightClassesPromise;
    }

    _inFlightClassesPromise = fetch(`${API_BASE_URL}?action=get_classes&specialty=${selection.specialty}&year=${selection.year}&semester=${selection.semester}`)
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                currentClassesData = data.data || [];
                renderClassesWidget();
            }
        })
        .catch(err => console.error("Classes API Error:", err))
        .finally(() => {
            _inFlightClassesPromise = null;
        });
    _inFlightClassesPromise._key = key;
    return _inFlightClassesPromise;
}

// Interactive Subject Spotlight for Weekly Schedule
window.dentHighlightedClassSubject = null;

window.toggleSubjectHighlight = function(subjectName) {
    if (!subjectName || window.dentHighlightedClassSubject === subjectName) {
        window.dentHighlightedClassSubject = null;
    } else {
        window.dentHighlightedClassSubject = subjectName;
    }
    updateClassHighlights();
};

function updateClassHighlights() {
    const selectedSub = window.dentHighlightedClassSubject;
    const cards = document.querySelectorAll('.dent-class-item');
    
    cards.forEach(card => {
        const subName = card.getAttribute('data-subject-name') || decodeURIComponent(card.getAttribute('data-subject') || '');
        if (!selectedSub) {
            card.classList.remove('dent-spotlight-active', 'dent-spotlight-dimmed');
        } else if (subName.trim() === selectedSub.trim()) {
            card.classList.add('dent-spotlight-active');
            card.classList.remove('dent-spotlight-dimmed');
        } else {
            card.classList.add('dent-spotlight-dimmed');
            card.classList.remove('dent-spotlight-active');
        }
    });

    const widgetBar = document.getElementById('dent-widget-spotlight-container');
    const modalBar = document.getElementById('dent-week-spotlight-container');

    if (!selectedSub) {
        if (widgetBar) widgetBar.innerHTML = '';
        if (modalBar) modalBar.innerHTML = '';
        return;
    }

    const savedGroup = localStorage.getItem('dent2025_selected_group') || 'المجموعة A';
    const matches = currentClassesData
        .filter(c => c && c.subject === selectedSub && isClassInGroup(c, savedGroup))
        .sort((a, b) => {
            const dayOrder = { "الأحد": 1, "الإثنين": 2, "الثلاثاء": 3, "الأربعاء": 4, "الخميس": 5 };
            const dDiff = (dayOrder[a.day] || 9) - (dayOrder[b.day] || 9);
            if (dDiff !== 0) return dDiff;
            return String(a.start_time || '').localeCompare(String(b.start_time || ''));
        });

    const countText = matches.length === 1 ? 'محاضرة واحدة أسبوعياً' : 
                     (matches.length === 2 ? 'محاضرتين أسبوعياً' : `${matches.length} محاضرات أسبوعياً`);

    const daysFormatted = matches.map(m => `<b>${dentEscapeHtml(m.day)}</b> (${formatTime(m.start_time)} - ${formatTime(m.end_time)})`).join(' <span style="color:rgba(255,255,255,0.25); margin:0 5px;">•</span> ');

    const barHtml = `
    <div class="dent-spotlight-bar">
        <div class="dent-spotlight-bar-info">
            <div class="dent-spotlight-bar-title">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" style="opacity: 0.9;"><path d="M16 12V4h1V2H7v2h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z"/></svg>
                <span>${dentEscapeHtml(selectedSub)}</span>
                <span class="dent-spotlight-count-badge">${countText}</span>
            </div>
            <div class="dent-spotlight-bar-days">${daysFormatted || 'لا توجد أوقات مسجلة'}</div>
        </div>
        <button type="button" class="dent-spotlight-clear-btn" onclick="toggleSubjectHighlight(null)">إلغاء التحديد ✕</button>
    </div>`;

    if (widgetBar) widgetBar.innerHTML = barHtml;
    if (modalBar) modalBar.innerHTML = barHtml;
}

// Helper: Check if a class belongs to the specified group (inclusive of universal batch classes)
function isClassInGroup(c, targetGroup) {
    if (!c) return false;
    const g = (c.group_name || '').trim();
    if (!g || g === 'الدفعة كاملة' || g === 'الكل' || g === 'كل الدفعة') return true;
    if (!targetGroup) return true;
    return g === targetGroup.trim();
}

function dentIsClassActiveNow(c, currentMins) {
    if (!c || !c.start_time || !c.end_time || !c.start_time.includes(':') || !c.end_time.includes(':')) return false;
    const [sh, sm] = c.start_time.split(':').map(Number);
    const [eh, em] = c.end_time.split(':').map(Number);
    if (isNaN(sh) || isNaN(sm) || isNaN(eh) || isNaN(em)) return false;
    return currentMins >= (sh * 60 + sm) && currentMins <= (eh * 60 + em);
}

function renderClassesWidget() {
    let container = document.getElementById('dynamic-classes-container');
    if (!container) {
        let target = document.getElementById('dent-classes-target');
        if (target) {
            container = document.createElement('div');
            container.id = 'dynamic-classes-container';
            target.appendChild(container);
        } else {
            return;
        }
    }

    dentEnsureStyle('dent-classes-widget-styles', `
        .dent-classes-widget {
            background: var(--dent-bg-canvas-subtle, rgba(255, 255, 255, 0.03));
            border: 1px solid var(--dent-border-card, rgba(255, 255, 255, 0.08));
            border-radius: 16px; padding: 24px; margin-top: 0; margin-bottom: 30px;
            direction: rtl; font-family: 'Outfit', 'Noto Kufi Arabic', sans-serif;
            box-shadow: var(--dent-shadow-card, 0 10px 30px rgba(0,0,0,0.25));
        }
        .dent-classes-header {
            display: flex; justify-content: space-between; align-items: center; margin-bottom: 18px;
            flex-wrap: wrap; gap: 12px; border-bottom: 1px solid var(--dent-border-subtle, rgba(255, 255, 255, 0.06));
            padding-bottom: 16px;
        }
        .dent-classes-title-wrap {
            display: flex; flex-direction: column; gap: 4px;
        }
        .dent-classes-title {
            font-size: 1.25rem; font-weight: 700; color: var(--dent-text-primary, #f4f4f5); margin: 0;
        }
        .dent-classes-subtitle {
            font-size: 0.8rem; color: var(--dent-text-secondary, #a1a1aa); font-weight: 500;
        }
        .dent-classes-controls {
            display: flex; align-items: center; gap: 10px;
        }
        .dent-classes-group-select {
            background: var(--dent-bg-button, #18181b); border: 1px solid var(--dent-border-card, rgba(255,255,255,0.15));
            color: var(--dent-text-primary, #f4f4f5); padding: 6px 12px; border-radius: 8px; font-size: 0.85rem;
            font-family: inherit; outline: none; cursor: pointer; transition: border-color 0.2s;
        }
        .dent-classes-group-select:focus {
            border-color: var(--dent-border-focus, rgba(255,255,255,0.35));
        }
        .dent-spotlight-bar {
            background: var(--dent-bg-card, rgba(255, 255, 255, 0.05));
            border: 1px solid var(--dent-border-hover, rgba(255, 255, 255, 0.18));
            border-radius: 12px;
            padding: 12px 16px;
            margin-bottom: 20px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 14px;
            box-shadow: var(--dent-shadow-card, 0 4px 20px rgba(0, 0, 0, 0.35));
            animation: dentSlideDown 0.22s ease-out;
        }
        @keyframes dentSlideDown {
            from { opacity: 0; transform: translateY(-6px); }
            to { opacity: 1; transform: translateY(0); }
        }
        .dent-spotlight-bar-info {
            display: flex; flex-direction: column; gap: 4px; text-align: right;
        }
        .dent-spotlight-bar-title {
            font-size: 0.95rem; font-weight: 700; color: var(--dent-text-light, #ffffff); display: flex;
            align-items: center; gap: 8px; flex-wrap: wrap;
        }
        .dent-spotlight-count-badge {
            font-size: 0.75rem; font-weight: 600; color: var(--dent-text-secondary, #d4d4d8); background: var(--dent-bg-pill, rgba(255, 255, 255, 0.1));
            border: 1px solid var(--dent-border-subtle, rgba(255, 255, 255, 0.12)); padding: 2px 8px; border-radius: 6px;
        }
        .dent-spotlight-bar-days {
            font-size: 0.8rem; color: var(--dent-text-secondary, #a1a1aa); line-height: 1.45;
        }
        .dent-spotlight-bar-days b {
            color: var(--dent-text-primary, #f4f4f5); font-weight: 600;
        }
        .dent-spotlight-clear-btn {
            background: var(--dent-bg-pill, rgba(255, 255, 255, 0.08)); border: 1px solid var(--dent-border-card, rgba(255, 255, 255, 0.15));
            color: var(--dent-text-primary, #f4f4f5); padding: 6px 12px; border-radius: 8px; font-size: 0.78rem;
            font-weight: 600; cursor: pointer; white-space: nowrap; transition: all 0.2s; font-family: inherit;
        }
        .dent-spotlight-clear-btn:hover {
            background: var(--dent-accent-danger-bg, rgba(239, 68, 68, 0.2)); border-color: var(--dent-accent-danger-border, rgba(239, 68, 68, 0.4)); color: var(--dent-accent-danger-bright, #fca5a5);
        }
        .dent-day-block {
            background: var(--dent-bg-card-subtle, rgba(0, 0, 0, 0.22)); border: 1px solid var(--dent-border-subtle, rgba(255, 255, 255, 0.06));
            border-radius: 14px; padding: 18px 20px; margin-bottom: 18px; transition: all 0.25s ease;
            scroll-margin-top: 80px;
        }
        .dent-day-block.is-today {
            border-color: var(--dent-border-hover, rgba(255, 255, 255, 0.22)); background: var(--dent-bg-card-hover, rgba(255, 255, 255, 0.04));
            box-shadow: var(--dent-shadow-card, 0 4px 20px rgba(0,0,0,0.3));
        }
        .dent-day-header {
            display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px;
            border-bottom: 1px solid var(--dent-border-subtle, rgba(255, 255, 255, 0.06)); padding-bottom: 10px;
        }
        .dent-day-title-wrap {
            display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
        }
        .dent-day-name {
            font-size: 1.05rem; font-weight: 700; color: var(--dent-text-primary, #f8fafc); margin: 0;
        }
        .dent-today-badge {
            background: var(--dent-bg-pill-hover, rgba(255, 255, 255, 0.12)); color: var(--dent-text-light, #ffffff); font-size: 0.72rem; font-weight: 600;
            padding: 2px 8px; border-radius: 6px; border: 1px solid var(--dent-border-card, rgba(255, 255, 255, 0.15));
        }
        .dent-day-count {
            font-size: 0.75rem; font-weight: 500; color: var(--dent-text-secondary, #a1a1aa); background: var(--dent-bg-pill, rgba(255, 255, 255, 0.05));
            border: 1px solid var(--dent-border-subtle, rgba(255, 255, 255, 0.08)); padding: 2px 8px; border-radius: 6px;
        }
        .dent-class-item {
            cursor: pointer; user-select: none; transition: all 0.22s cubic-bezier(0.4, 0, 0.2, 1);
            position: relative;
        }
        .dent-class-item:hover {
            transform: translateX(-3px); border-color: var(--dent-border-hover, rgba(255, 255, 255, 0.22)) !important;
            background: var(--dent-bg-card-hover, rgba(255, 255, 255, 0.08)) !important;
        }
        .dent-class-item.dent-spotlight-active {
            background: var(--dent-bg-pill-active, rgba(255, 255, 255, 0.14)) !important; border-color: var(--dent-border-focus, rgba(255, 255, 255, 0.45)) !important;
            box-shadow: 0 0 0 1px var(--dent-border-hover, rgba(255, 255, 255, 0.3)), var(--dent-shadow-modal, 0 6px 20px rgba(0, 0, 0, 0.4)) !important;
            transform: scale(1.012) !important; opacity: 1 !important; filter: none !important;
        }
        .dent-class-item.dent-spotlight-active .dent-class-subject {
            color: var(--dent-text-light, #ffffff) !important; font-weight: 700 !important; text-shadow: 0 0 10px rgba(255,255,255,0.3);
        }
        .dent-class-item.dent-spotlight-dimmed {
            opacity: 0.22 !important; filter: grayscale(0.9) !important; transform: scale(0.99) !important;
        }
        .dent-class-card {
            display: flex; justify-content: space-between; align-items: center;
            padding: 12px 16px; border-radius: 10px; margin-bottom: 9px;
            background: var(--dent-bg-card-subtle, rgba(0, 0, 0, 0.25)); border: 1px solid var(--dent-border-subtle, rgba(255, 255, 255, 0.06)); gap: 12px;
        }
        .dent-class-card.active-now {
            background: var(--dent-bg-pill-hover, rgba(255, 255, 255, 0.12)) !important; border-color: var(--dent-border-focus, rgba(255, 255, 255, 0.35)) !important;
            box-shadow: 0 0 0 1px var(--dent-border-subtle, rgba(255, 255, 255, 0.2)), var(--dent-shadow-card, 0 4px 20px rgba(0, 0, 0, 0.35));
        }
        .dent-class-card.active-now .dent-class-subject {
            color: var(--dent-text-light, #ffffff); font-weight: 700;
        }
        .dent-class-info {
            display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
        }
        .dent-class-subject {
            font-size: 0.95rem; font-weight: 600; margin: 0; color: var(--dent-text-primary, #f4f4f5);
        }
        .dent-type-badge {
            font-size: 0.72rem; padding: 2px 8px; border-radius: 5px; font-weight: 500;
            background: var(--dent-bg-pill, rgba(255, 255, 255, 0.06)); color: var(--dent-text-secondary, #d4d4d8); border: 1px solid var(--dent-border-card, rgba(255, 255, 255, 0.1));
            display: inline-block;
        }
        .dent-class-time-wrap {
            display: flex; align-items: center; gap: 8px; flex-shrink: 0;
        }
        .dent-class-active-badge {
            font-size: 0.7rem; color: var(--dent-text-light, #ffffff); font-weight: 600; background: var(--dent-bg-pill-hover, rgba(255, 255, 255, 0.15));
            border: 1px solid var(--dent-border-hover, rgba(255, 255, 255, 0.25)); padding: 2px 8px; border-radius: 4px;
            display: inline-flex; align-items: center;
        }
        .dent-class-time {
            font-size: 0.82rem; color: var(--dent-text-secondary, #d4d4d8); direction: ltr; font-weight: 600; font-family: monospace;
        }
        .dent-classes-empty-day {
            color: var(--dent-text-muted, #71717a); font-size: 0.84rem; text-align: center; padding: 14px;
            background: var(--dent-bg-canvas-subtle, rgba(255,255,255,0.015)); border-radius: 8px; border: 1px dashed var(--dent-border-subtle, rgba(255,255,255,0.06));
        }
        .dent-classes-hint {
            font-size: 0.78rem; color: var(--dent-text-muted, #71717a); margin-top: 18px; text-align: center;
            background: var(--dent-bg-canvas-subtle, rgba(255,255,255,0.02)); padding: 8px 12px; border-radius: 8px;
        }
    `);
    
    let rawGroups = [...new Set(currentClassesData.map(c => (c && c.group_name ? String(c.group_name).trim() : '')))].filter(Boolean);
    let specificGroups = rawGroups.filter(g => g !== 'الدفعة كاملة' && g !== 'الكل' && g !== 'كل الدفعة');
    let groups = specificGroups.length > 0 ? specificGroups : (rawGroups.length > 0 ? rawGroups : ["المجموعة A"]);
    
    let savedGroup = localStorage.getItem('dent2025_selected_group') || groups[0];
    if (!groups.includes(savedGroup)) savedGroup = groups[0];
    
    const daysAr = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس"];
    
    const now = new Date();
    const currentDayOfWeek = now.getDay();
    const currentMins = now.getHours() * 60 + now.getMinutes();
    
    const weekClasses = currentClassesData.filter(c => isClassInGroup(c, savedGroup));
    
    const selObj = dentGetSelection() || {};
    const subTitleText = dentFormatContext(selObj).subTitle;

    let html = `
    <div class="dent-classes-widget">
        <div class="dent-classes-header">
            <div class="dent-classes-title-wrap">
                <h2 class="dent-classes-title">الجدول الدراسي</h2>
                <div class="dent-classes-subtitle">${dentEscapeHtml(subTitleText)}</div>
            </div>
            <div class="dent-classes-controls">
                ${isAdmin() ? `<button type="button" class="dent-admin-btn-small" onclick="openClassesAdminModal()" style="display:block;">إدارة الفصول</button>` : ''}
                ${groups.length > 1 ? `<select class="dent-classes-group-select" onchange="changeClassGroup(this.value)">
                    ${groups.map(g => `<option value="${g}" ${g===savedGroup?'selected':''}>${g}</option>`).join('')}
                </select>` : ''}
            </div>
        </div>
        <div id="dent-widget-spotlight-container"></div>
    `;
    
    if (!weekClasses || weekClasses.length === 0) {
        html += `<div style="text-align:center; color:#9ca3af; padding: 30px 10px;">لا يوجد جدول محاضرات مسجل لهذا الفصل بعد.</div>`;
    } else {
        daysAr.forEach((day, dIdx) => {
            const isToday = (currentDayOfWeek === dIdx);
            const dayClasses = weekClasses
                .filter(c => c.day === day)
                .sort((a,b) => String(a.start_time || '').localeCompare(String(b.start_time || '')));
            
            const countText = dayClasses.length === 1 ? 'محاضرة واحدة' : (dayClasses.length === 2 ? 'محاضرتين' : `${dayClasses.length} محاضرات`);

            html += `
            <div class="dent-day-block ${isToday ? 'is-today' : ''}" id="dent-day-${dIdx}">
                <div class="dent-day-header">
                    <div class="dent-day-title-wrap">
                        <h3 class="dent-day-name">${day}</h3>
                        ${isToday ? `<span class="dent-today-badge">اليوم</span>` : ''}
                        <span class="dent-day-count">${dayClasses.length > 0 ? countText : 'إجازة'}</span>
                    </div>
                </div>
            `;

            if (dayClasses.length === 0) {
                html += `<div class="dent-classes-empty-day">لا توجد محاضرات مجدولة في هذا اليوم.</div>`;
            } else {
                dayClasses.forEach(c => {
                    const isActive = isToday && dentIsClassActiveNow(c, currentMins);
                    const rawSub = encodeURIComponent(c.subject || '');
                    const cleanType = String(c.type || '').replace(/\s*\([^)]*\)/g, '').trim();
                    
                    html += `
                    <div class="dent-class-card dent-class-item ${isActive ? 'active-now' : ''}" data-subject="${rawSub}" data-subject-name="${dentEscapeHtml(c.subject)}" onclick="toggleSubjectHighlight(this.getAttribute('data-subject-name'))" title="انقر لتحديد هذه المادة وتتبعها خلال الأسبوع">
                        <div class="dent-class-info">
                            <h4 class="dent-class-subject">${dentEscapeHtml(c.subject)}</h4>
                            <span class="dent-type-badge">${dentEscapeHtml(cleanType)}</span>
                        </div>
                        <div class="dent-class-time-wrap">
                            ${isActive ? '<span class="dent-class-active-badge">جارية الآن</span>' : ''}
                            <span class="dent-class-time">${formatTime(c.start_time)} - ${formatTime(c.end_time)}</span>
                        </div>
                    </div>`;
                });
            }

            html += `</div>`;
        });
    }

    html += `
        <div class="dent-classes-hint">انقر على أي مادة لتمييزها وتتبع مواعيدها في بقية أيام الأسبوع</div>
    </div>`;
    
    container.innerHTML = html;
    buildClassesModals(savedGroup);
    updateClassHighlights();
}

function changeClassGroup(group) {
    localStorage.setItem('dent2025_selected_group', group);
    renderClassesWidget();
}

function buildClassesModals(group) {
    const wasAdminOpen = document.getElementById('classes-admin-modal')?.style.display === 'flex';
    const wasWeekOpen = document.getElementById('week-modal')?.style.display === 'flex';

    if (!document.getElementById('dent-classes-modals-container')) {
        let mc = document.createElement('div');
        mc.id = 'dent-classes-modals-container';
        document.body.appendChild(mc);
    }
    const daysAr = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس"];
    
    const weekClasses = currentClassesData.filter(c => isClassInGroup(c, group));
    let weekHtml = '';
    daysAr.forEach(day => {
        let dayClasses = weekClasses.filter(c => c.day === day).sort((a,b) => String(a.start_time || '').localeCompare(String(b.start_time || '')));
        if (dayClasses.length > 0) {
            weekHtml += `<div style="margin-bottom: 20px; text-align: right;">
                <div style="color: #cbd5e1; font-size: 0.95rem; font-weight: 700; margin-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 6px; display: flex; justify-content: space-between; align-items: center;">
                    <span>${day}</span>
                    <span style="font-size: 0.75rem; font-weight: 500; color: #94a3b8;">${dayClasses.length} ${dayClasses.length === 1 ? 'محاضرة' : (dayClasses.length === 2 ? 'محاضرتين' : 'محاضرات')}</span>
                </div>`;
            dayClasses.forEach(c => {
                const rawSub = encodeURIComponent(c.subject || '');
                const cleanType = String(c.type || '').replace(/\s*\([^)]*\)/g, '').trim();
                weekHtml += `<div class="dent-class-item" data-subject="${rawSub}" data-subject-name="${dentEscapeHtml(c.subject)}" onclick="toggleSubjectHighlight(this.getAttribute('data-subject-name'))" title="انقر لتحديد هذه المادة وتتبعها خلال الأسبوع" style="background: rgba(0,0,0,0.25); padding: 10px 14px; border-radius: 10px; margin-bottom: 8px; display: flex; justify-content: space-between; align-items: center; border: 1px solid rgba(255,255,255,0.06); cursor: pointer;">
                    <div class="dent-week-sub-title" style="font-size: 0.88rem; color: #f8fafc; display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        <span>${dentEscapeHtml(c.subject)}</span>
                        ${cleanType ? `<span style="font-size: 0.7rem; font-weight: 400; color: #94a3b8; background: rgba(255,255,255,0.06); padding: 2px 7px; border-radius: 4px;">${dentEscapeHtml(cleanType)}</span>` : ''}
                    </div>
                    <div style="font-size: 0.78rem; color: #cbd5e1; direction: ltr; font-weight: 500; font-family: monospace;">${formatTime(c.start_time)} - ${formatTime(c.end_time)}</div>
                </div>`;
            });
            weekHtml += `</div>`;
        }
    });
    
    if (!weekHtml) {
        if (currentClassesData && currentClassesData.length > 0) {
            weekHtml = `<div style="text-align:center; color:#9ca3af; padding: 25px 10px;">
                <p style="margin-bottom: 10px;">لا توجد محاضرات مسجلة تحت (${group}).</p>
                <p style="font-size: 0.8rem; color: #64748b;">توجد محاضرات مسجلة لمجموعات أخرى، يمكنك تغيير المجموعة من القائمة بالأعلى.</p>
            </div>`;
        } else {
            weekHtml = `<div style="text-align:center; color:#9ca3af; padding: 25px 0;">لا يوجد جدول محاضرات مسجل لهذا الفصل بعد.</div>`;
        }
    }
    
    let adminListHtml = '';
    if (isAdmin()) {
        currentClassesData.forEach(c => {
            adminListHtml += `<div style="background:rgba(0,0,0,0.2); border:1px solid rgba(255,255,255,0.05); padding:8px; margin-bottom:5px; border-radius:6px; display:flex; justify-content:space-between; align-items:center;">
                <div style="font-size:0.8rem; color:#fff;">${c.day} - ${c.group_name} - ${c.subject}</div>
                <button type="button" onclick="deleteClassEntry('${c.id}')" style="background:rgba(239,68,68,0.2); border:none; color:#f87171; padding:4px 8px; border-radius:4px; cursor:pointer; font-size:0.75rem;">حذف</button>
            </div>`;
        });
    }

    document.getElementById('dent-classes-modals-container').innerHTML = `
        <div class="dent-modal-overlay" id="week-modal" onclick="if(event.target === this) this.style.display='none'" style="display:none; align-items:center; justify-content:center; z-index:999999; position:fixed; top:0; left:0; right:0; bottom:0; background:rgba(10,10,15,0.8); backdrop-filter:blur(8px);">
            <div class="dent-modal" style="background:#1e1e1e; border:1px solid rgba(255,255,255,0.1); border-radius:16px; width:90%; max-width:550px; padding:30px; max-height:85vh; overflow-y:auto; box-shadow:0 20px 50px rgba(0,0,0,0.5);">
                <div class="dent-modal-header" style="display:flex; justify-content:space-between; align-items:center; margin-bottom:20px;">
                    <h2 class="dent-classes-title" style="margin:0; font-size:1.1rem; color:#fff;">الجدول الدراسي${group && group !== 'الدفعة كاملة' ? ` (${group})` : ''}</h2>
                    <button type="button" class="dent-modal-close" style="background:rgba(255,255,255,0.05); border:none; color:#9ca3af; width:32px; height:32px; border-radius:8px; display:flex; align-items:center; justify-content:center; font-size:1.2rem; cursor:pointer;" onclick="document.getElementById('week-modal').style.display='none'">×</button>
                </div>
                <div id="dent-week-spotlight-container"></div>
                ${weekHtml}
            </div>
        </div>
        <div class="dent-modal-overlay" id="classes-admin-modal" onclick="if(event.target === this) this.style.display='none'" style="display:none; align-items:center; justify-content:center; z-index:999999; position:fixed; top:0; left:0; right:0; bottom:0; background:rgba(10,10,15,0.8); backdrop-filter:blur(8px);">
            <div class="dent-modal" style="background:#1e1e1e; border:1px solid rgba(255,255,255,0.1); border-radius:16px; width:90%; max-width:550px; padding:30px; max-height:85vh; overflow-y:auto; box-shadow:0 20px 50px rgba(0,0,0,0.5);">
                <div class="dent-modal-header" style="display:flex; justify-content:space-between; align-items:center; margin-bottom:25px;">
                    <div style="display:flex; align-items:center; gap: 10px;">
                        <h2 class="dent-classes-title" style="margin:0; font-size:1.1rem; color:#fff;">إدارة الفصول</h2>
                        <button type="button" onclick="logoutClassesAdmin()" style="background:rgba(239,68,68,0.1); color:#ef4444; border:1px solid rgba(239,68,68,0.2); padding:4px 8px; border-radius:6px; font-size:0.75rem; cursor:pointer; font-family:inherit;">تسجيل الخروج</button>
                    </div>
                    <button type="button" class="dent-modal-close" style="background:rgba(255,255,255,0.05); border:none; color:#9ca3af; width:32px; height:32px; border-radius:8px; display:flex; align-items:center; justify-content:center; font-size:1.2rem; cursor:pointer;" onclick="document.getElementById('classes-admin-modal').style.display='none'">×</button>
                </div>
                <div style="background: rgba(0,0,0,0.3); padding: 15px; border-radius: 12px; margin-bottom: 20px; border: 1px solid rgba(255,255,255,0.05);">
                    <div style="display: flex; gap: 10px; margin-bottom: 10px;">
                        <select id="adm-c-day" class="dent-classes-group-select" style="flex: 1;">
                            ${daysAr.map(d=>`<option value="${d}">${d}</option>`).join('')}
                        </select>
                        <input type="text" id="adm-c-group" placeholder="اسم المجموعة (مثل: المجموعة A)" value="المجموعة A" style="flex:1; background:#121212; border:1px solid rgba(255,255,255,0.1); color:#fff; padding:6px; border-radius:6px; font-family:inherit;">
                    </div>
                    <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 10px; align-items: center;">
                        <span style="font-size: 0.72rem; color: #94a3b8;">اقتراحات سريعة:</span>
                        <button type="button" onclick="document.getElementById('adm-c-group').value='المجموعة A'" style="background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.1); color: #cbd5e1; padding: 2px 8px; border-radius: 4px; font-size: 0.72rem; cursor: pointer; font-family: inherit;">المجموعة A</button>
                        <button type="button" onclick="document.getElementById('adm-c-group').value='المجموعة B'" style="background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.1); color: #cbd5e1; padding: 2px 8px; border-radius: 4px; font-size: 0.72rem; cursor: pointer; font-family: inherit;">المجموعة B</button>
                        <button type="button" onclick="document.getElementById('adm-c-group').value='الدفعة كاملة'" style="background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.1); color: #cbd5e1; padding: 2px 8px; border-radius: 4px; font-size: 0.72rem; cursor: pointer; font-family: inherit;">الدفعة كاملة</button>
                    </div>
                    <input type="text" id="adm-c-sub" placeholder="اسم المادة" style="width: 100%; background: #121212; border: 1px solid rgba(255,255,255,0.1); color: #fff; padding: 10px; border-radius: 8px; margin-bottom: 10px; box-sizing: border-box; font-family:inherit;">
                    <div style="display: flex; gap: 10px; margin-bottom: 10px;">
                        <div style="flex: 1;"><label style="font-size:0.75rem; color:#9ca3af;">وقت البدء</label><input type="time" id="adm-c-st" style="width: 100%; background: #121212; font-family: inherit; height: 38px; border: 1px solid rgba(255,255,255,0.1); color: #fff; -webkit-text-fill-color: #fff; padding: 8px; border-radius: 6px; box-sizing: border-box; -webkit-appearance: none; appearance: none;"></div>
                        <div style="flex: 1;"><label style="font-size:0.75rem; color:#9ca3af;">وقت الانتهاء</label><input type="time" id="adm-c-et" style="width: 100%; background: #121212; font-family: inherit; height: 38px; border: 1px solid rgba(255,255,255,0.1); color: #fff; -webkit-text-fill-color: #fff; padding: 8px; border-radius: 6px; box-sizing: border-box; -webkit-appearance: none; appearance: none;"></div>
                    </div>
                    <div style="display: flex; gap: 16px; margin-bottom: 15px; align-items: center;">
                        <label style="color: #d4d4d8; font-size: 0.88rem; cursor: pointer; display: flex; align-items: center; gap: 6px;"><input type="radio" name="adm-c-type" value="نظري" checked style="accent-color: #a1a1aa !important; width: 16px; height: 16px; cursor: pointer;"> نظري</label>
                        <label style="color: #d4d4d8; font-size: 0.88rem; cursor: pointer; display: flex; align-items: center; gap: 6px;"><input type="radio" name="adm-c-type" value="عملي" style="accent-color: #a1a1aa !important; width: 16px; height: 16px; cursor: pointer;"> عملي</label>
                    </div>
                    <button type="button" class="dent-classes-add-submit-btn" style="margin-top:0; width: 100% !important; background: #262626 !important; color: #ffffff !important; border: 1px solid rgba(255,255,255,0.18) !important; padding: 10px 16px; border-radius: 10px; font-weight: 600; font-size: 0.9rem; font-family: inherit; cursor: pointer; transition: all 0.2s; box-shadow: none;" onmouseover="this.style.background='#333333'; this.style.borderColor='rgba(255,255,255,0.28)';" onmouseout="this.style.background='#262626'; this.style.borderColor='rgba(255,255,255,0.18)';" onclick="saveClassEntry()">إضافة الفصل</button>
                </div>
                <div style="font-size: 0.75rem; color: #71717a; text-align: center; margin-bottom: 5px; margin-top: 10px;">(مرر للأسفل لرؤية كل المحاضرات)</div>
                <div style="max-height:150px; overflow-y:auto; border-top:1px solid rgba(255,255,255,0.05); padding-top:10px; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,0.2) transparent;">
                    ${adminListHtml}
                </div>
            </div>
        </div>
    `;

    if (wasAdminOpen) {
        const am = document.getElementById('classes-admin-modal');
        if (am) am.style.display = 'flex';
    }
    if (wasWeekOpen) {
        const wm = document.getElementById('week-modal');
        if (wm) wm.style.display = 'flex';
    }
}

function openWeekModal() {
    let m = document.getElementById('week-modal');
    if (m) {
        m.style.display = 'flex';
        updateClassHighlights();
    }
}
function openClassesAdminModal() { 
    let m = document.getElementById('classes-admin-modal'); 
    if (m) m.style.display = 'flex'; 
}

function logoutClassesAdmin() {
    sessionStorage.removeItem('dent2025_admin_pass');
    sessionStorage.removeItem('dent2025_schedule_admin_pass');
    sessionStorage.removeItem('dent2025_permissions');
    sessionStorage.removeItem('dent2025_passkey_info');
    const modal = document.getElementById('classes-admin-modal');
    if (modal) modal.style.display = 'none';
    const lock = document.querySelector('.dent-secret-lock');
    if (lock) lock.style.display = 'flex';
    renderClassesWidget();
    if (typeof window.dentReloadQuizBank === 'function') {
        try { window.dentReloadQuizBank(); } catch(e) {}
    }
    try {
        window.dispatchEvent(new CustomEvent('dent2025:auth-changed', {
            detail: { authenticated: false }
        }));
    } catch(e) {}
}

function saveClassEntry() {
    const sel = dentGetSelection() || {};
    const pass = sessionStorage.getItem('dent2025_admin_pass');
    
    const payload = {
        password: pass, sub_action: 'add', specialty: sel.specialty, year: sel.year, semester: sel.semester,
        day: document.getElementById('adm-c-day').value, group_name: document.getElementById('adm-c-group').value,
        subject: document.getElementById('adm-c-sub').value, start_time: document.getElementById('adm-c-st').value,
        end_time: document.getElementById('adm-c-et').value, type: document.querySelector('input[name="adm-c-type"]:checked').value
    };
    
    if (!payload.subject || !payload.start_time || !payload.end_time || !payload.group_name) return alert("الرجاء تعبئة جميع الحقول");
    
    fetch(API_BASE_URL + '?action=save_classes', {
        method: 'POST', body: JSON.stringify(payload), headers: {'Content-Type':'application/json'}
    }).then(r=>r.json()).then(res=>{
        if (res.success) { loadClassesData(sel); } else { alert(res.message); }
    }).catch(err => {
        console.error('Save classes error:', err);
        alert('تعذر الاتصال بالخادم لحفظ الفصل.');
    });
}

function deleteClassEntry(id) {
    if (!confirm('هل أنت متأكد من حذف هذا الفصل؟')) return;
    const pass = sessionStorage.getItem('dent2025_admin_pass');
    const sel = dentGetSelection() || {};
    fetch(API_BASE_URL + '?action=save_classes', {
        method: 'POST',
        body: JSON.stringify({
            password: pass,
            sub_action: 'delete',
            class_id: id,
            specialty: sel.specialty,
            year: sel.year,
            semester: sel.semester
        }),
        headers: {'Content-Type':'application/json'}
    }).then(r=>r.json()).then(res=>{
        if (res.success) { loadClassesData(sel); } 
        else { alert(res.message); }
    }).catch(err => {
        console.error('Delete class error:', err);
        alert('تعذر الاتصال بالخادم لحذف الفصل.');
    });
}

// ---------------------------------------------------------
// Links Management (Materials)
// ---------------------------------------------------------
function generateLinksHtml(links) {
    if (!links || links.length === 0) {
        return '<div style="color: #64748b; font-size: 0.78rem; padding: 4px 0;">لا توجد روابط مساعدة مضافة بعد.</div>';
    }

    dentEnsureStyle('dent-links-grid-styles', `
        .dent-links-grid {
            display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr)); gap: 8px;
        }
        .dent-link-card {
            background: var(--dent-bg-canvas-subtle, rgba(255, 255, 255, 0.025)); border: 1px solid var(--dent-border-subtle, rgba(255, 255, 255, 0.06));
            border-radius: 8px; display: flex; align-items: center; justify-content: space-between;
            gap: 8px; transition: all 0.2s ease; box-sizing: border-box;
        }
        .dent-link-card:hover {
            background: var(--dent-bg-card-hover, rgba(255, 255, 255, 0.055)); border-color: var(--dent-border-hover, rgba(255, 255, 255, 0.12));
            transform: translateY(-1px);
        }
        .dent-link-anchor {
            text-decoration: none; color: var(--dent-text-secondary, #cbd5e1); display: flex; align-items: center;
            gap: 8px; flex: 1; min-width: 0;
        }
        .dent-link-anchor:hover { color: var(--dent-text-light, #ffffff); }
        .dent-link-icon-badge {
            border-radius: 5px; display: flex; align-items: center; justify-content: center;
            flex-shrink: 0;
        }
        .dent-link-title-text {
            flex: 1; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2;
            -webkit-box-orient: vertical; overflow: hidden; word-break: break-word;
        }
    `);

    const isSpecialLink = (l) => {
        const u = (l.url || '').toLowerCase();
        const t = (l.title || '');
        return u.includes('1wnc1sfs4cik9jwyqqok67thsvqcodliu') || t.includes('⭐') || t.includes('الدليل والمراجع الشاملة');
    };

    const isTelegramLink = (l) => {
        const u = (l.url || '').toLowerCase();
        const t = (l.title || '').toLowerCase();
        return l.type === 'telegram' || u.includes('t.me') || u.includes('telegram') || t.includes('تيليجرام') || t.includes('telegram');
    };

    const sortedLinks = [...links].sort((a, b) => {
        const specialA = isSpecialLink(a) ? 1 : 0;
        const specialB = isSpecialLink(b) ? 1 : 0;
        if (specialA !== specialB) return specialB - specialA;
        return 0;
    });

    let html = '<div class="dent-links-grid">';
    sortedLinks.forEach(link => {
        let icon = '';
        let color = '#d4d4d8';
        let bg = 'rgba(255, 255, 255, 0.08)';
        let cardPadding = '7px 12px';
        let fontSize = '0.8rem';
        let iconSize = '22px';

        const special = isSpecialLink(link);
        const telegram = isTelegramLink(link);

        if (special) {
            icon = '<svg viewBox="0 0 24 24" fill="currentColor" style="width:13px;height:13px;"><path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>';
            color = '#e2e8f0';
            bg = 'rgba(255, 255, 255, 0.1)';
        } else if (telegram) {
            icon = '<svg viewBox="0 0 24 24" fill="currentColor" style="width:12px;height:12px;"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.2.2 0 00-.05-.18c-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.75-.55 2.92-1.27 4.86-2.11 5.83-2.52 2.77-1.18 3.35-1.38 3.73-1.39.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .38z"/></svg>';
            color = '#38bdf8';
            bg = 'rgba(56, 189, 248, 0.12)';
            cardPadding = '5px 10px';
            fontSize = '0.76rem';
            iconSize = '20px';
        } else if (link.type === 'youtube') {
            icon = '<svg viewBox="0 0 24 24" fill="currentColor" style="width:13px;height:13px;"><path d="M19.615 3.184c-3.604-.246-11.631-.245-15.23 0-3.897.266-4.356 2.62-4.385 8.816.029 6.185.484 8.549 4.385 8.816 3.6.245 11.626.246 15.23 0 3.897-.266 4.356-2.62 4.385-8.816zm-10.615 12.816v-8l8 3.993-8 4.007z"/></svg>';
            color = '#ef4444';
            bg = 'rgba(239, 68, 68, 0.12)';
        } else if (link.type === 'drive') {
            icon = '<svg viewBox="0 0 24 24" fill="currentColor" style="width:13px;height:13px;"><path d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM19 18H6c-2.21 0-4-1.79-4-4 0-2.05 1.53-3.76 3.56-3.97l1.07-.11.5-.95C8.08 7.14 9.94 6 12 6c2.62 0 4.88 1.86 5.39 4.43l.3 1.5 1.53.11c1.56.1 2.78 1.41 2.78 2.96 0 1.65-1.35 3-3 3z"/></svg>';
            color = '#ffffff';
            bg = 'rgba(255, 255, 255, 0.08)';
        } else {
            icon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:13px;height:13px;"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg>';
            color = '#34d399';
            bg = 'rgba(16, 185, 129, 0.12)';
        }

        const safeUrl = dentSafeUrl(link.url);
        const adminBtn = isAdmin() ? `<button type="button" onclick="event.preventDefault(); event.stopPropagation(); deleteLink(${link.id});" style="background: rgba(239,68,68,0.12); border: 1px solid rgba(239,68,68,0.2); color: #f87171; width: 20px; height: 20px; min-width: 20px; border-radius: 5px; cursor: pointer; display: flex; align-items: center; justify-content: center; font-size: 0.75rem; margin-right: 4px; transition: all 0.2s;" title="حذف الرابط" onmouseover="this.style.background='rgba(239,68,68,0.25)'" onmouseout="this.style.background='rgba(239,68,68,0.12)'">✕</button>` : '';

        let displayTitle = (link.title || '');
        if (special) {
            displayTitle = displayTitle.replace(/^⭐\s*/, '');
        }
        displayTitle = displayTitle.replace(/\s*\([A-Za-z0-9\s&,.'\-_/]+\)\s*$/, '').trim();

        html += `
        <div class="dent-link-card" style="padding: ${cardPadding};">
            <a href="${safeUrl}" target="_blank" rel="noopener" class="dent-link-anchor">
                <span class="dent-link-icon-badge" style="background: ${bg}; color: ${color}; width: ${iconSize}; height: ${iconSize}; min-width: ${iconSize};">${icon}</span>
                <span class="dent-link-title-text" style="font-size: ${fontSize}; font-weight: ${special ? '600' : '500'};" title="${dentEscapeHtml(displayTitle)}">${dentEscapeHtml(displayTitle)}</span>
            </a>
            ${adminBtn}
        </div>`;
    });
    html += '</div>';
    return html;
}

function openAddLinkModal(subjectId) {
    dentEnsureBaseStyles();
    let modal = document.getElementById('add-link-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'add-link-modal';
        modal.style.cssText = 'position:fixed; top:0; left:0; width:100%; height:100%; background:var(--dent-bg-overlay, rgba(0,0,0,0.85)); backdrop-filter:var(--dent-backdrop-blur, blur(12px)); -webkit-backdrop-filter:var(--dent-backdrop-blur, blur(12px)); z-index:99999; display:flex; justify-content:center; align-items:center; direction:rtl; font-family:\'Outfit\', \'Noto Kufi Arabic\', sans-serif;';
        modal.innerHTML = `
            <div style="background: var(--dent-bg-modal, #121316); border: 1px solid var(--dent-border-card, rgba(255,255,255,0.14)); border-radius: 16px; padding: 28px; width: 90%; max-width: 420px; box-shadow: var(--dent-shadow-modal, 0 25px 60px rgba(0,0,0,0.85)); color: var(--dent-text-primary, #fff);">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 20px;">
                    <h3 style="margin: 0; font-size: 1.15rem; font-weight: 600; color: var(--dent-text-primary, #f8fafc);">إضافة رابط مساعد</h3>
                    <button type="button" onclick="document.getElementById('add-link-modal').style.display='none'" style="background:var(--dent-bg-pill, rgba(255,255,255,0.06)); border:1px solid var(--dent-border-subtle, rgba(255,255,255,0.12)); color:var(--dent-text-secondary, #cbd5e1); width:32px; height:32px; border-radius:8px; display:flex; align-items:center; justify-content:center; font-size:1.2rem; cursor:pointer;" title="إغلاق">×</button>
                </div>
                <input type="hidden" id="link-sub-id">
                
                <div style="margin-bottom: 16px;">
                    <label style="font-size:0.8rem; color:var(--dent-text-secondary, #9ca3af); font-weight:500; display:block; margin-bottom:6px;">عنوان الرابط</label>
                    <input type="text" id="link-title" placeholder="مثال: شرح شابتر 1" class="dent-modal-input">
                </div>
                
                <div style="margin-bottom: 24px;">
                    <label style="font-size:0.8rem; color:var(--dent-text-secondary, #9ca3af); font-weight:500; display:block; margin-bottom:6px;">رابط المادة</label>
                    <input type="url" id="link-url" placeholder="https://youtube.com/..." class="dent-modal-input" style="text-align: left; direction: ltr;">
                </div>
                
                <div style="display: flex; gap: 12px; justify-content: flex-end;">
                    <button type="button" onclick="document.getElementById('add-link-modal').style.display='none'" class="dent-modal-btn-cancel">إلغاء</button>
                    <button id="btn-save-link" type="button" onclick="submitAddLink()" class="dent-modal-btn-save">حفظ الرابط</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
    }
    document.getElementById('link-sub-id').value = subjectId;
    document.getElementById('link-title').value = '';
    document.getElementById('link-url').value = '';
    modal.style.display = 'flex';
}

function submitAddLink() {
    const title = document.getElementById('link-title').value.trim();
    const url = document.getElementById('link-url').value.trim();
    const subjectId = document.getElementById('link-sub-id').value;
    
    if (!title || !url) return alert("الرجاء إدخال العنوان والرابط");
    
    const pass = sessionStorage.getItem('dent2025_admin_pass');
    
    const btn = document.getElementById('btn-save-link');
    btn.innerText = "جاري الحفظ...";
    btn.disabled = true;
    
    fetch(`${API_BASE_URL}?action=add_link`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ password: pass, subject_id: subjectId, title: title, url: url })
    })
    .then(r => r.json())
    .then(res => {
        btn.innerText = "حفظ الرابط";
        btn.disabled = false;
        if (res.success) {
            document.getElementById('add-link-modal').style.display = 'none';
            loadDashboardData(true);
        } else {
            alert(res.message);
        }
    })
    .catch(err => {
        btn.innerText = "حفظ الرابط";
        btn.disabled = false;
        console.error('Add link error:', err);
        alert('تعذر الاتصال بالخادم لحفظ الرابط.');
    });
}

function deleteLink(linkId) {
    if (!confirm('هل أنت متأكد من حذف هذا الرابط؟')) return;
    const pass = sessionStorage.getItem('dent2025_admin_pass');
    
    fetch(`${API_BASE_URL}?action=delete_link`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ password: pass, link_id: linkId })
    })
    .then(r => r.json())
    .then(res => {
        if (res.success) {
            loadDashboardData(true);
        } else {
            alert(res.message);
        }
    })
    .catch(err => {
        console.error('Delete link error:', err);
        alert('تعذر الاتصال بالخادم لحذف الرابط.');
    });
}

// =========================================================================
// Explicit Global Bindings (Preserving 100% Sibling Script & HTML Compatibility)
// =========================================================================
window.loadDashboardData = loadDashboardData;
window.renderChapters = renderChapters;
window.renderMaterials = function() {};
window.renderClassesWidget = renderClassesWidget;
window.loadClassesData = loadClassesData;
window.renderLogo = renderLogo;
window.loadAnnouncements = loadAnnouncements;
window.renderAnnouncements = renderAnnouncements;
window.formatTime = formatTime;
window.changeClassGroup = changeClassGroup;
window.buildClassesModals = buildClassesModals;
window.openWeekModal = openWeekModal;
window.openClassesAdminModal = openClassesAdminModal;
window.logoutClassesAdmin = logoutClassesAdmin;
window.saveClassEntry = saveClassEntry;
window.deleteClassEntry = deleteClassEntry;
window.openAddLinkModal = openAddLinkModal;
window.submitAddLink = submitAddLink;
window.deleteLink = deleteLink;
window.dentEscapeHtml = dentEscapeHtml;
window.dentSafeUrl = dentSafeUrl;
window.dentSanitizeRichText = dentSanitizeRichText;
window.dentBootstrapDashboard = dentBootstrapDashboard;
window.dentInitDashboard = dentInitDashboard;
window.dentApplyPortalModeRouting = dentApplyPortalModeRouting;
window.dentLoadPortalMode = dentLoadPortalMode;
window.isAdmin = isAdmin;
window.dentIsMaster = dentIsMaster;
window.injectPathChanger = injectPathChanger;
window.loadSubjectIframes = loadSubjectIframes;
window.dentPreloadSubjectIframe = dentPreloadSubjectIframe;
window.processDentIframeQueue = processDentIframeQueue;
window.showError = showError;
window.getAdminButtons = getAdminButtons;
window.generateLinksHtml = generateLinksHtml;
window.formatAnnouncementsTimeAgo = formatAnnouncementsTimeAgo;
window.isClassInGroup = isClassInGroup;
window.updateClassHighlights = updateClassHighlights;
window.dentEnsureStyle = dentEnsureStyle;
window.dentIsIframeUnloaded = dentIsIframeUnloaded;
window.dentEnsureIframeSrc = dentEnsureIframeSrc;
window.dentGetSelection = dentGetSelection;
window.dentFormatContext = dentFormatContext;
window.dentIsClassActiveNow = dentIsClassActiveNow;
window.API_BASE = API_BASE;
window.API_BASE_URL = API_BASE_URL;

// Listen for auth state changes across all page components
window.addEventListener('dent2025:auth-changed', () => {
    try {
        if (typeof loadDashboardData === 'function') {
            loadDashboardData(true);
        }
        if (typeof renderClassesWidget === 'function') {
            renderClassesWidget();
        }
        const sel = dentGetSelection() || {};
        if (sel && sel.specialty && typeof loadAnnouncements === 'function') {
            loadAnnouncements(sel);
        }
    } catch(e) {
        console.error('Error handling auth change in dashboard:', e);
    }
});
