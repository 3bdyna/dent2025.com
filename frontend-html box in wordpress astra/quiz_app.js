(() => {
    const QUIZ_API_BASE = '/backend';
    
    function escapeHtml(str) {
        if (str == null) return '';
        return String(str).replace(/[&<>"']/g, m => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
        })[m]);
    }

    function dentGetAdminPermissions() {
        const pass = sessionStorage.getItem('dent2025_admin_pass');
        if (!pass) return null;
        try {
            const raw = sessionStorage.getItem('dent2025_permissions');
            if (raw) return JSON.parse(raw);
        } catch (e) {}
        return null;
    }

    function canDeleteQuiz() {
        const pass = sessionStorage.getItem('dent2025_admin_pass');
        if (!pass) return false;
        const perms = dentGetAdminPermissions();
        if (perms && typeof perms === 'object') {
            return !!(perms.delete_subject || perms.manage_passwords);
        }
        if (typeof window.dentIsMaster === 'function') {
            return window.dentIsMaster();
        }
        return false;
    }

    async function dentEnsurePermissions() {
        const pass = sessionStorage.getItem('dent2025_admin_pass');
        if (!pass) return null;
        let perms = dentGetAdminPermissions();
        if (perms) return perms;
        try {
            let sel = {};
            try { sel = JSON.parse(localStorage.getItem('dent2025_selection') || '{}'); } catch(e) {}
            const res = await fetch('/dent2025_api.php?action=check_auth', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ password: pass, specialty: sel.specialty || 'dentistry', year: sel.year || 3, semester: sel.semester || 1 })
            });
            const data = await res.json();
            if (data.success && data.data && data.data.permissions) {
                sessionStorage.setItem('dent2025_permissions', JSON.stringify(data.data.permissions));
                if (data.data) sessionStorage.setItem('dent2025_passkey_info', JSON.stringify(data.data));
                return data.data.permissions;
            }
        } catch (e) {}
        return null;
    }
    
    let generatedQuestions = [];
    let currentSubjectsData = [];
    let allSavedQuizzes = [];
    let activeQuizId = null;
    let currentActiveQuiz = null;
    let currentFocusedIndex = 0;
    let currentViewMode = 'list';

    let currentCreationMode = 'ai_generation';
    let currentDifficulty = 'medium';
    
    // Persistent file caches per subject
    let activeFolderTab = 'chapters'; // 'chapters' | 'materials'
    let isLoadingDriveFiles = false;
    let subjectChaptersFiles = [];
    let subjectMaterialsFiles = [];
    
    // Unified persistent Drive file selection: Map(id -> {id, name, driveLink, folder})
    let selectedDriveFilesMap = new Map();

    let currentPastExamSource = 'drive'; // 'drive' | 'upload'
    let currentPastExamDriveFolder = 'materials'; // 'materials' | 'chapters'
    let pastExamDriveFilesMap = new Map();

    let aiUploadedFiles = [];
    let pastExamUploadedFiles = [];
    let targetChapterUploadedFiles = [];
    let targetCustomChapters = [];
    let currentTargetSource = 'drive';
    let isAdminTitleCustomized = false;

    function checkUrlDirectQuiz() {
        try {
            const urlParams = new URLSearchParams(window.location.search);
            const directQuizId = urlParams.get('quiz_id') || urlParams.get('quiz') || urlParams.get('test_id') || urlParams.get('id') || urlParams.get('q');
            if (directQuizId) {
                playSavedQuiz(directQuizId);
            }
        } catch (e) {}
    }

    function initQuizApp() {
        loadSubjects();
        loadSavedQuizzesBank().then(() => {
            checkUrlDirectQuiz();
        });
        setupModeSwitcher();
        setupWizardStepper();
        setupFolderTabs();
        setupPastExamSourceTabs();
        setupTargetChaptersTabs();
        setupFileUploaders();
        setupDifficultySelector();

        // Export libraries (html-to-image, jsPDF) are loaded lazily when entering a quiz or opening the export modal
        
        // Listeners
        document.getElementById('dq-subject').addEventListener('change', () => {
            selectedDriveFilesMap.clear();
            pastExamDriveFilesMap.clear();
            aiUploadedFiles = [];
            pastExamUploadedFiles = [];
            targetChapterUploadedFiles = [];
            targetCustomChapters = [];
            renderUploadedChips('ai');
            renderUploadedChips('pastexam');
            renderUploadedChips('target_chaps');
            renderCustomChapterChips();
            loadFilesForSubject();
        });
        document.getElementById('dq-generate-btn').addEventListener('click', startQuizGeneration);
        document.getElementById('dp-submit-btn').addEventListener('click', submitQuiz);
        document.getElementById('dp-back-btn').addEventListener('click', exitPlayer);
        document.getElementById('dp-reveal-all-btn').addEventListener('click', toggleRevealAllAnswers);
        document.getElementById('dp-export-btn')?.addEventListener('click', () => {
            if (currentActiveQuiz) {
                openQuizExportModal(currentActiveQuiz);
            }
        });
        document.getElementById('dp-share-btn')?.addEventListener('click', () => {
            if (currentActiveQuiz) {
                const qid = currentActiveQuiz.id || currentActiveQuiz.metaObj?.id || currentActiveQuiz.metaObj?.quiz_id;
                if (qid) {
                    copyQuizShareLink(qid, currentActiveQuiz.quiz_name);
                }
            }
        });
        
        document.getElementById('dent-bank-subject-filter').addEventListener('change', renderBankGrid);
        document.getElementById('dent-bank-type-filter').addEventListener('change', renderBankGrid);
        document.getElementById('dent-bank-search').addEventListener('input', renderBankGrid);

        // View mode listener
        const viewSelect = document.getElementById('dp-view-mode');
        if (viewSelect) {
            viewSelect.addEventListener('change', () => {
                currentViewMode = viewSelect.value;
                updateViewDisplay();
            });
        }

        const prevBtn = document.getElementById('dp-prev-btn');
        if (prevBtn) {
            prevBtn.addEventListener('click', () => {
                if (currentFocusedIndex > 0) {
                    currentFocusedIndex--;
                    updateViewDisplay();
                }
            });
        }

        const nextBtn = document.getElementById('dp-next-btn');
        if (nextBtn) {
            nextBtn.addEventListener('click', () => {
                if (currentFocusedIndex < generatedQuestions.length - 1) {
                    currentFocusedIndex++;
                    updateViewDisplay();
                }
            });
        }

        // Select / Clear all buttons for currently displayed tab list
        document.getElementById('dq-select-all-btn').addEventListener('click', () => {
            const currentList = (activeFolderTab === 'chapters') ? subjectChaptersFiles : subjectMaterialsFiles;
            currentList.forEach(f => {
                selectedDriveFilesMap.set(f.id, {
                    id: f.id,
                    name: f.name,
                    driveLink: f.id,
                    folder: activeFolderTab
                });
            });
            renderDriveFilesList();
            updateSelectionSummary();
        });

        document.getElementById('dq-clear-all-btn').addEventListener('click', () => {
            selectedDriveFilesMap.clear();
            renderDriveFilesList();
            updateSelectionSummary();
        });

        // Target chapters select all / deselect all
        document.getElementById('dq-target-select-all')?.addEventListener('click', () => {
            document.querySelectorAll('.dq-target-chap-checkbox').forEach(cb => cb.checked = true);
        });
        document.getElementById('dq-target-deselect-all')?.addEventListener('click', () => {
            document.querySelectorAll('.dq-target-chap-checkbox').forEach(cb => cb.checked = false);
        });

        // Google Drive Live Refresh buttons
        const refreshDriveBtn = document.getElementById('dq-refresh-drive-btn');
        if (refreshDriveBtn) {
            refreshDriveBtn.addEventListener('click', handleDriveRefreshClick);
        }
        const pastExamRefreshBtn = document.getElementById('dq-pastexam-refresh-drive-btn');
        if (pastExamRefreshBtn) {
            pastExamRefreshBtn.addEventListener('click', handleDriveRefreshClick);
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initQuizApp);
    } else {
        initQuizApp();
    }

    let currentWizardStep = 1;

    function setupModeSwitcher() {
        const tabAi = document.getElementById('dq-tab-ai');
        const tabPast = document.getElementById('dq-tab-pastexam');
        if (!tabAi || !tabPast) return;
        const panelAi = document.getElementById('dq-panel-ai');
        const panelPast = document.getElementById('dq-panel-pastexam');
        const step2Ai = document.getElementById('dq-step2-ai');
        const step2Past = document.getElementById('dq-step2-past');
        const step1Desc = document.getElementById('dq-step1-desc');
        const genBtn = document.getElementById('dq-generate-btn');

        tabAi.addEventListener('click', () => {
            currentCreationMode = 'ai_generation';
            tabAi.classList.add('active');
            tabPast.classList.remove('active');
            if (panelAi) panelAi.style.display = 'block';
            if (panelPast) panelPast.style.display = 'none';
            if (step2Ai) step2Ai.style.display = 'block';
            if (step2Past) step2Past.style.display = 'none';
            if (step1Desc) step1Desc.innerText = 'تحديد محاضرات وملازم المذاكرة';
            if (genBtn) genBtn.innerText = 'إنشاء وتجهيز الاختبار';
            goToWizardStep(1);
        });

        tabPast.addEventListener('click', () => {
            currentCreationMode = 'past_exam_filter';
            tabPast.classList.add('active');
            tabAi.classList.remove('active');
            if (panelPast) panelPast.style.display = 'block';
            if (panelAi) panelAi.style.display = 'none';
            if (step2Past) step2Past.style.display = 'block';
            if (step2Ai) step2Ai.style.display = 'none';
            if (step1Desc) step1Desc.innerText = 'تحديد الشابترات المستهدفة وملف الاختبار السابق';
            if (genBtn) genBtn.innerText = 'استخراج وتصفية الأسئلة السابقة';
            goToWizardStep(1);
        });
    }

    function setupWizardStepper() {
        const btnNext = document.getElementById('dq-btn-next');
        const btnPrev = document.getElementById('dq-btn-prev');

        if (btnNext) {
            btnNext.addEventListener('click', () => {
                if (currentWizardStep === 1) {
                    const subjectId = document.getElementById('dq-subject').value;
                    if (!subjectId) {
                        alert("يرجى اختيار المادة الدراسية أولاً.");
                        return;
                    }

                    if (currentCreationMode === 'ai_generation') {
                        const selectedChapters = Array.from(selectedDriveFilesMap.values());
                        if (selectedChapters.length === 0 && aiUploadedFiles.length === 0) {
                            alert("يرجى تحديد ملف واحد على الأقل من المحاضرات أو الملازم، أو رفع ملف من الجهاز.");
                            return;
                        }
                    } else {
                        const checkedTargets = document.querySelectorAll('.dq-target-chap-checkbox:checked');
                        if (checkedTargets.length === 0) {
                            alert("يرجى تحديد شابتر مستهدف واحد على الأقل للبحث عن أسئلته.");
                            return;
                        }
                        if (currentPastExamSource === 'drive' && pastExamDriveFilesMap.size === 0) {
                            alert("يرجى تحديد ملف الاختبار السابق من قائمة Google Drive.");
                            return;
                        }
                        if (currentPastExamSource === 'upload' && pastExamUploadedFiles.length === 0) {
                            alert("يرجى رفع صور أو ملفات أوراق الاختبار السابق.");
                            return;
                        }
                    }
                    goToWizardStep(2);
                } else if (currentWizardStep === 2) {
                    goToWizardStep(3);
                }
            });
        }

        if (btnPrev) {
            btnPrev.addEventListener('click', () => {
                if (currentWizardStep > 1) {
                    goToWizardStep(currentWizardStep - 1);
                }
            });
        }

        for (let i = 1; i <= 3; i++) {
            const node = document.getElementById('dq-node-step' + i);
            if (node) {
                node.addEventListener('click', () => {
                    if (i < currentWizardStep) {
                        goToWizardStep(i);
                    } else if (i === 2 && currentWizardStep === 1) {
                        if (btnNext) btnNext.click();
                    } else if (i === 3 && currentWizardStep === 2) {
                        if (btnNext) btnNext.click();
                    }
                });
            }
        }

        const adminEditBtn = document.getElementById('dq-admin-edit-title-btn');
        if (adminEditBtn) {
            adminEditBtn.addEventListener('click', handleAdminTitleEditToggle);
        }

        const nameInput = document.getElementById('dq-quiz-name');
        if (nameInput) {
            nameInput.addEventListener('input', () => {
                isAdminTitleCustomized = true;
                const val = nameInput.value.trim();
                const autoText = document.getElementById('dq-auto-title-text');
                if (autoText) autoText.innerText = val || generateSmartQuizName();
                const pastInput = document.getElementById('dq-pastexam-quiz-name');
                if (pastInput) pastInput.value = val;
            });
        }
    }

    function goToWizardStep(step) {
        currentWizardStep = step;

        for (let i = 1; i <= 3; i++) {
            const panel = document.getElementById('dq-step-panel-' + i);
            const node = document.getElementById('dq-node-step' + i);
            if (panel) {
                if (i === currentWizardStep) {
                    panel.classList.add('active');
                } else {
                    panel.classList.remove('active');
                }
            }
            if (node) {
                if (i === currentWizardStep) {
                    node.classList.add('active');
                    node.classList.remove('completed');
                } else {
                    node.classList.remove('active');
                    if (i < currentWizardStep) node.classList.add('completed');
                    else node.classList.remove('completed');
                }
            }
        }

        const line1 = document.getElementById('dq-step-line-fill-1');
        const line2 = document.getElementById('dq-step-line-fill-2');
        if (line1) line1.style.width = (currentWizardStep >= 2) ? '100%' : '0%';
        if (line2) line2.style.width = (currentWizardStep >= 3) ? '100%' : '0%';

        const btnPrev = document.getElementById('dq-btn-prev');
        const btnNext = document.getElementById('dq-btn-next');
        const genBtn = document.getElementById('dq-generate-btn');

        if (btnPrev) btnPrev.style.display = (currentWizardStep > 1) ? 'flex' : 'none';

        if (currentWizardStep === 3) {
            if (btnNext) btnNext.style.display = 'none';
            if (genBtn) genBtn.style.display = 'flex';
            updateWizardSummary();
        } else {
            if (btnNext) btnNext.style.display = 'flex';
            if (genBtn) genBtn.style.display = 'none';
        }
    }

    function cleanFileNameForTitle(name) {
        if (!name) return '';
        let clean = String(name).trim();

        // 1. Remove file extensions (.pdf, .pptx, .docx, etc.)
        clean = clean.replace(/\.(pdf|pptx|ppt|docx|doc|txt|png|jpg|jpeg|webp)$/i, '');

        // 2. Remove file noise like [1], (1), (2024), etc.
        clean = clean.replace(/[\[\(]\s*\d+\s*[\]\)]/g, ' ');

        // 3. Remove versioning, draft, copy keywords
        clean = clean.replace(/[-_]?(v\d+|draft|copy|updated|new)[-_]?/gi, ' ');
        clean = clean.replace(/[-_](final|last)$/i, '');

        // 4. Remove instructor titles (e.g. Dr. Ahmed, Dr_Salem, د. أحمد)
        clean = clean.replace(/[-_]?(dr|doctor)[\s._]+[a-zA-Z\u0600-\u06FF]+/gi, ' ');
        clean = clean.replace(/[-_]?(\u062f|\u062f\u0643\u062a\u0648\u0631)[\s._]+[\u0600-\u06FF]+/gi, ' ');

        // 5. Clean up Lecture / Chapter prefixes
        clean = clean.replace(/^(lec|lecture)[\s._-]*0*(\d+)/i, 'Lec $2:');
        clean = clean.replace(/^(ch|chapter)[\s._-]*0*(\d+)/i, 'Ch $2:');
        clean = clean.replace(/^(\u0645\u062d\u0627\u0636\u0631\u0629)[\s._-]*0*(\d+)/i, 'محاضرة $2:');
        clean = clean.replace(/^(\u0634\u0627\u0628\u062a\u0631)[\s._-]*0*(\d+)/i, 'شابتر $2:');

        // 6. Replace underscores and repetitive dashes with clean single space
        clean = clean.replace(/[_]+/g, ' ');
        clean = clean.replace(/\s*-\s*/g, ' - ');
        clean = clean.replace(/:\s*[-:]+/g, ': ');
        clean = clean.replace(/\s+/g, ' ').trim();

        // 7. Strip trailing dashes or colons
        clean = clean.replace(/[-:]+$/, '').trim();

        return clean;
    }

    function cleanSubjectForTitle(subName, isArabic) {
        if (!subName) return '';
        let clean = String(subName).replace(/^[📌📁📚\s\-\-]+/, '').trim();
        if (clean.includes('│')) {
            const parts = clean.split('│').map(s => s.trim()).filter(Boolean);
            if (parts.length >= 2) {
                clean = isArabic ? (parts.find(p => /[\u0600-\u06FF]/.test(p)) || parts[0]) 
                                 : (parts.find(p => /[a-zA-Z]/.test(p)) || parts[1] || parts[0]);
            }
        } else if (clean.includes('|')) {
            const parts = clean.split('|').map(s => s.trim()).filter(Boolean);
            if (parts.length >= 2) {
                clean = isArabic ? (parts.find(p => /[\u0600-\u06FF]/.test(p)) || parts[0]) 
                                 : (parts.find(p => /[a-zA-Z]/.test(p)) || parts[1] || parts[0]);
            }
        }
        clean = clean.replace(/^(مادة|مقرر)\s+/i, '').trim();
        return (clean === 'مادة دراسية' || clean.startsWith('--')) ? '' : clean;
    }

    function parseLectureNumber(name) {
        if (!name) return null;
        let s = String(name).trim();
        s = s.replace(/\.(pdf|pptx|ppt|docx|doc|txt|png|jpg|jpeg|webp)$/i, '');
        
        let m = s.match(/(?:^|[\s_\-\.\(\[])(?:lec|lecture|l)[\s._\-]*0*(\d+)/i);
        if (m) return { type: 'lec', num: parseInt(m[1], 10) };
        
        m = s.match(/(?:^|[\s_\-\.\(\[])(?:ch|chapter|c)[\s._\-]*0*(\d+)/i);
        if (m) return { type: 'ch', num: parseInt(m[1], 10) };
        
        m = s.match(/(?:^|[\s_\-\.\(\[])(?:محاضرة|محاضره)[\s._\-]*0*(\d+)/i);
        if (m) return { type: 'ar_lec', num: parseInt(m[1], 10) };
        
        m = s.match(/(?:^|[\s_\-\.\(\[])(?:شابتر|فصل|الوحدة|الوحده)[\s._\-]*0*(\d+)/i);
        if (m) return { type: 'ar_ch', num: parseInt(m[1], 10) };
        
        m = s.match(/^(?:0*(\d{1,2}))(?:[\.\-_\s]|\))/);
        if (m) return { type: 'num', num: parseInt(m[1], 10) };

        return null;
    }

    function formatNumberRange(nums, isArabic) {
        if (!nums || nums.length === 0) return '';
        const sorted = Array.from(new Set(nums)).sort((a, b) => a - b);
        if (sorted.length === 1) return String(sorted[0]);

        const runs = [];
        let start = sorted[0];
        let prev = sorted[0];

        for (let i = 1; i < sorted.length; i++) {
            const curr = sorted[i];
            if (curr === prev + 1) {
                prev = curr;
            } else {
                runs.push(start === prev ? String(start) : (start + '–' + prev));
                start = curr;
                prev = curr;
            }
        }
        runs.push(start === prev ? String(start) : (start + '–' + prev));

        if (runs.length === 1) return runs[0];
        if (runs.length === 2) return runs[0] + (isArabic ? ' و ' : ' & ') + runs[1];
        return runs.slice(0, -1).join(isArabic ? '، ' : ', ') + (isArabic ? ' و ' : ' & ') + runs[runs.length - 1];
    }

    function generateSmartQuizName() {
        const subjectSelect = document.getElementById('dq-subject');
        const rawSubName = subjectSelect?.options[subjectSelect.selectedIndex]?.text || '';

        if (currentCreationMode === 'ai_generation') {
            const driveFiles = Array.from(selectedDriveFilesMap.values());
            const allFiles = [...driveFiles, ...aiUploadedFiles];

            const isArabicFiles = allFiles.some(f => /[\u0600-\u06FF]{3,}/.test(f.name));
            const isArabicSub = /[\u0600-\u06FF]{3,}/.test(rawSubName) && !/[a-zA-Z]{3,}/.test(rawSubName);
            const isArabic = isArabicFiles || isArabicSub;
            const cleanSub = cleanSubjectForTitle(rawSubName, isArabic);

            if (allFiles.length === 0) {
                return cleanSub ? (isArabic ? `اختبار مادة ${cleanSub}` : `${cleanSub} • Quiz`) : (isArabic ? 'اختبار تجريبي' : 'General Quiz');
            }

            const pageRange = document.getElementById('dq-page-range')?.value.trim() || '';
            const focusArea = (document.getElementById('dq-focus')?.value.trim() || document.getElementById('dq-focus-area')?.value.trim() || '');

            let baseName = '';
            if (allFiles.length === 1) {
                const singleClean = cleanFileNameForTitle(allFiles[0].name);
                if (cleanSub && !singleClean.toLowerCase().includes(cleanSub.toLowerCase())) {
                    baseName = `${cleanSub} • ${singleClean}`;
                } else {
                    baseName = singleClean;
                }
            } else {
                // Multiple files (couple of chapters): Compact "Badge + Range" format
                const parsed = allFiles.map(f => parseLectureNumber(f.name)).filter(Boolean);
                if (parsed.length === allFiles.length) {
                    const nums = parsed.map(p => p.num);
                    const rangeStr = formatNumberRange(nums, isArabic);
                    const hasCh = parsed.some(p => p.type === 'ch' || p.type === 'ar_ch');

                    let prefix = '';
                    if (isArabic) {
                        prefix = hasCh ? `شابتر ${rangeStr}` : `المحاضرات ${rangeStr}`;
                    } else {
                        prefix = hasCh ? `Ch ${rangeStr}` : `Lec ${rangeStr}`;
                    }
                    baseName = cleanSub ? `${cleanSub} • ${prefix}` : prefix;
                } else {
                    let countLabel = '';
                    if (isArabic) {
                        countLabel = (allFiles.length === 2) ? 'محاضرتان' : `${allFiles.length} محاضرات`;
                    } else {
                        countLabel = `${allFiles.length} Lectures`;
                    }
                    baseName = cleanSub ? `${cleanSub} • ${countLabel}` : countLabel;
                }
            }

            if (pageRange) {
                baseName += isArabic ? ` (ص ${pageRange})` : ` (pp. ${pageRange})`;
            } else if (focusArea) {
                const shortFocus = focusArea.length > 25 ? focusArea.slice(0, 25) + '...' : focusArea;
                baseName += isArabic ? ` [تركيز: ${shortFocus}]` : ` [Focus: ${shortFocus}]`;
            }

            return baseName;
        } else {
            // Mode 2: Past Exam Filter
            const driveTargets = Array.from(document.querySelectorAll('.dq-target-chap-checkbox:checked')).map(cb => cb.value.trim()).filter(Boolean);
            const uploadedTargets = targetChapterUploadedFiles.map(f => f.name).filter(Boolean);
            const customTargets = targetCustomChapters.map(c => c.trim()).filter(Boolean);
            const checkedTargets = Array.from(new Set([...driveTargets, ...uploadedTargets, ...customTargets]));

            const isArabic = true;
            const cleanSub = cleanSubjectForTitle(rawSubName, isArabic);

            if (checkedTargets.length > 0) {
                const parsed = checkedTargets.map(t => parseLectureNumber(t)).filter(Boolean);
                if (parsed.length === checkedTargets.length) {
                    const nums = parsed.map(p => p.num);
                    const rangeStr = formatNumberRange(nums, isArabic);
                    const hasCh = parsed.some(p => p.type === 'ch' || p.type === 'ar_ch');
                    const chapPrefix = hasCh ? `شابتر ${rangeStr}` : `المحاضرات ${rangeStr}`;
                    return cleanSub ? `تجميعات • ${cleanSub} • ${chapPrefix}` : `تجميعات • ${chapPrefix}`;
                }
                return cleanSub ? `تجميعات • ${cleanSub} (${checkedTargets.length} محاضرات)` : `تجميعات (${checkedTargets.length} محاضرات)`;
            }

            return cleanSub ? `تجميعات مادة ${cleanSub}` : 'تجميعات أسئلة السنوات السابقة';
        }
    }

    function handleAdminTitleEditToggle() {
        const editPanel = document.getElementById('dq-admin-title-edit-panel');
        const input = document.getElementById('dq-quiz-name');
        const autoText = document.getElementById('dq-auto-title-text');
        const btn = document.getElementById('dq-admin-edit-title-btn');

        if (editPanel && editPanel.style.display === 'block') {
            isAdminTitleCustomized = false;
            editPanel.style.display = 'none';
            if (btn) btn.innerText = 'تعديل العنوان (مشرف)';
            const smartTitle = generateSmartQuizName();
            if (autoText) autoText.innerText = smartTitle;
            if (input) input.value = smartTitle;
            const pastInput = document.getElementById('dq-pastexam-quiz-name');
            if (pastInput) pastInput.value = smartTitle;
            return;
        }

        const proceedToEdit = () => {
            isAdminTitleCustomized = true;
            if (editPanel) editPanel.style.display = 'block';
            if (btn) btn.innerText = 'إلغاء التعديل (تلقائي)';
            if (input) {
                if (!input.value.trim()) {
                    input.value = autoText?.innerText || generateSmartQuizName();
                }
                input.focus();
                input.select();
            }
        };

        const adminPass = sessionStorage.getItem('dent2025_admin_pass');
        if (adminPass) {
            proceedToEdit();
            return;
        }

        let sel = {}; try { sel = JSON.parse(localStorage.getItem('dent2025_selection') || '{}'); } catch(e) {}
        if (window.dentPromptPin) {
            window.dentPromptPin({
                title: 'تعديل عنوان الاختبار',
                subtitle: 'أدخل رمز PIN للمشرف لتعديل العنوان',
                context: sel,
                onSuccess: function() {
                    proceedToEdit();
                    loadSavedQuizzesBank();
                }
            });
            return;
        }

        const enteredPass = prompt("أدخل رمز PIN للمشرف لتعديل عنوان الاختبار:");
        if (!enteredPass) return;

        fetch(`/dent2025_api.php?action=check_auth`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password: enteredPass, specialty: sel.specialty || 'dentistry', year: sel.year || 3, semester: sel.semester || 1 })
        })
        .then(r => r.json())
        .then(res => {
            if (res.success) {
                sessionStorage.setItem('dent2025_admin_pass', enteredPass);
                sessionStorage.setItem('dent2025_schedule_admin_pass', enteredPass);
                const perms = (res.data && res.data.permissions) ? res.data.permissions : {};
                sessionStorage.setItem('dent2025_permissions', JSON.stringify(perms));
                if (res.data) sessionStorage.setItem('dent2025_passkey_info', JSON.stringify(res.data));
                proceedToEdit();
                loadSavedQuizzesBank();
            } else {
                alert(res.message || "رمز PIN غير صحيح.");
            }
        })
        .catch(() => {
            alert("حدث خطأ في الاتصال بالخادم.");
        });
    }

    function updateWizardSummary() {
        const subjectSelect = document.getElementById('dq-subject');
        const subName = subjectSelect.options[subjectSelect.selectedIndex]?.text || 'مادة دراسية';
        const sumSubject = document.getElementById('dq-sum-subject');
        const sumMode = document.getElementById('dq-sum-mode');
        const sumFiles = document.getElementById('dq-sum-files');
        const sumConfig = document.getElementById('dq-sum-config');

        if (sumSubject) sumSubject.innerText = subName;

        if (currentCreationMode === 'ai_generation') {
            if (sumMode) sumMode.innerText = 'توليد ذكي من المحاضرات';

            const driveCount = selectedDriveFilesMap.size;
            const upCount = aiUploadedFiles.length;
            let filesStr = '';
            if (driveCount > 0 && upCount > 0) filesStr = `${driveCount} ملف Drive + ${upCount} ملف مرفوع`;
            else if (driveCount > 0) filesStr = `${driveCount} ملف من Google Drive`;
            else if (upCount > 0) filesStr = `${upCount} ملف مرفوع`;
            else filesStr = 'لم يتم تحديد ملفات';
            if (sumFiles) sumFiles.innerText = filesStr;

            const diffMap = { easy: 'سهل', medium: 'متوسط', hard: 'صعب' };
            const numQs = document.getElementById('dq-num-qs')?.value || '10';
            if (sumConfig) sumConfig.innerText = `${diffMap[currentDifficulty] || 'متوسط'} • ${numQs} أسئلة`;
        } else {
            if (sumMode) sumMode.innerText = 'تصفية وتجميع أسئلة السنوات السابقة';

            const checkedTargets = document.querySelectorAll('.dq-target-chap-checkbox:checked');
            const sourceStr = (currentPastExamSource === 'drive') ? 'Google Drive' : 'ملف مرفوع';
            if (sumFiles) sumFiles.innerText = `تصفية (${checkedTargets.length} شابتر مستهدف) • ${sourceStr}`;

            const maxQs = document.getElementById('dq-pastexam-num-qs')?.value || '200';
            if (sumConfig) sumConfig.innerText = `حتى ${maxQs} سؤال مصفّى`;
        }

        // Automatic smart naming update (if not manually overridden by admin)
        const autoText = document.getElementById('dq-auto-title-text');
        const aiTitleInput = document.getElementById('dq-quiz-name');
        const pastTitleInput = document.getElementById('dq-pastexam-quiz-name');

        if (!isAdminTitleCustomized) {
            const smartTitle = generateSmartQuizName();
            if (autoText) autoText.innerText = smartTitle;
            if (aiTitleInput) aiTitleInput.value = smartTitle;
            if (pastTitleInput) pastTitleInput.value = smartTitle;
        } else {
            if (autoText && aiTitleInput && aiTitleInput.value.trim()) {
                autoText.innerText = aiTitleInput.value.trim();
            }
        }
    }

    function updateSmartQuizName() {
        if (currentWizardStep === 3) {
            updateWizardSummary();
        }
    }

    function setupFolderTabs() {
        const tabs = document.querySelectorAll('#dq-folder-tabs .dent-sub-tab-btn');
        tabs.forEach(tab => {
            tab.addEventListener('click', () => {
                tabs.forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
                activeFolderTab = tab.dataset.folder || 'chapters';
                if (!isLoadingDriveFiles) {
                    renderDriveFilesList();
                }
            });
        });
    }

    function setupPastExamSourceTabs() {
        const tabs = document.querySelectorAll('#dq-pastexam-source-tabs .dent-sub-tab-btn');
        const driveView = document.getElementById('dq-pastexam-drive-view');
        const uploadView = document.getElementById('dq-pastexam-upload-view');

        tabs.forEach(tab => {
            tab.addEventListener('click', () => {
                tabs.forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
                currentPastExamSource = tab.dataset.source || 'drive';
                if (currentPastExamSource === 'drive') {
                    driveView.style.display = 'block';
                    uploadView.style.display = 'none';
                } else {
                    driveView.style.display = 'none';
                    uploadView.style.display = 'block';
                }
            });
        });

        const folderBtns = document.querySelectorAll('.dent-pastexam-folder-btn');
        folderBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                folderBtns.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                currentPastExamDriveFolder = btn.dataset.folder || 'materials';
                loadPastExamDriveFiles();
            });
        });
    }

    function setupTargetChaptersTabs() {
        const tabs = document.querySelectorAll('#dq-target-source-tabs .dent-sub-tab-btn');
        const driveView = document.getElementById('dq-target-drive-view');
        const uploadView = document.getElementById('dq-target-upload-view');

        tabs.forEach(tab => {
            tab.addEventListener('click', () => {
                tabs.forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
                currentTargetSource = tab.dataset.tab || 'drive';
                if (currentTargetSource === 'drive') {
                    if (driveView) driveView.style.display = 'block';
                    if (uploadView) uploadView.style.display = 'none';
                } else {
                    if (driveView) driveView.style.display = 'none';
                    if (uploadView) uploadView.style.display = 'block';
                }
            });
        });

        const addCustomChapBtn = document.getElementById('dq-target-add-custom-btn');
        const customChapInput = document.getElementById('dq-target-custom-input');
        if (addCustomChapBtn && customChapInput) {
            const addCustomChap = () => {
                const val = customChapInput.value.trim();
                if (!val) return;
                if (!targetCustomChapters.includes(val)) {
                    targetCustomChapters.push(val);
                    renderCustomChapterChips();
                    updateSmartQuizName();
                }
                customChapInput.value = '';
            };
            addCustomChapBtn.addEventListener('click', addCustomChap);
            customChapInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    addCustomChap();
                }
            });
        }
    }

    function renderCustomChapterChips() {
        const container = document.getElementById('dq-target-custom-chips');
        if (!container) return;
        container.innerHTML = '';
        targetCustomChapters.forEach((chap, idx) => {
            const chip = document.createElement('div');
            chip.className = 'dent-file-chip';
            chip.innerHTML = `
                <span>${escapeHtml(chap)}</span>
                <span class="dent-chip-remove" title="حذف">✕</span>
            `;
            chip.querySelector('.dent-chip-remove').addEventListener('click', (e) => {
                e.stopPropagation();
                targetCustomChapters.splice(idx, 1);
                renderCustomChapterChips();
                updateSmartQuizName();
            });
            container.appendChild(chip);
        });
    }

    function setupDifficultySelector() {
        const diffBtns = document.querySelectorAll('.dent-diff-btn');
        diffBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                diffBtns.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                currentDifficulty = btn.dataset.diff || 'medium';
            });
        });
    }

    function setupFileUploaders() {
        const aiDropzone = document.getElementById('dq-ai-dropzone');
        const aiFileInput = document.getElementById('dq-ai-file-input');
        if (aiDropzone && aiFileInput) {
            aiDropzone.addEventListener('click', () => aiFileInput.click());
            aiFileInput.addEventListener('change', (e) => {
                handleFilesSelected(e.target.files, 'ai');
                e.target.value = '';
            });

            aiDropzone.addEventListener('dragover', (e) => { e.preventDefault(); aiDropzone.classList.add('dragover'); });
            aiDropzone.addEventListener('dragleave', () => aiDropzone.classList.remove('dragover'));
            aiDropzone.addEventListener('drop', (e) => {
                e.preventDefault();
                aiDropzone.classList.remove('dragover');
                if (e.dataTransfer.files) handleFilesSelected(e.dataTransfer.files, 'ai');
            });
        }

        const pastDropzone = document.getElementById('dq-pastexam-dropzone');
        const pastFileInput = document.getElementById('dq-pastexam-file-input');
        if (pastDropzone && pastFileInput) {
            pastDropzone.addEventListener('click', () => pastFileInput.click());
            pastFileInput.addEventListener('change', (e) => {
                handleFilesSelected(e.target.files, 'pastexam');
                e.target.value = '';
            });

            pastDropzone.addEventListener('dragover', (e) => { e.preventDefault(); pastDropzone.classList.add('dragover'); });
            pastDropzone.addEventListener('dragleave', () => pastDropzone.classList.remove('dragover'));
            pastDropzone.addEventListener('drop', (e) => {
                e.preventDefault();
                pastDropzone.classList.remove('dragover');
                if (e.dataTransfer.files) handleFilesSelected(e.dataTransfer.files, 'pastexam');
            });
        }

        const targetDropzone = document.getElementById('dq-target-dropzone');
        const targetFileInput = document.getElementById('dq-target-file-input');
        if (targetDropzone && targetFileInput) {
            targetDropzone.addEventListener('click', () => targetFileInput.click());
            targetFileInput.addEventListener('change', (e) => {
                handleFilesSelected(e.target.files, 'target_chaps');
                e.target.value = '';
            });

            targetDropzone.addEventListener('dragover', (e) => { e.preventDefault(); targetDropzone.classList.add('dragover'); });
            targetDropzone.addEventListener('dragleave', () => targetDropzone.classList.remove('dragover'));
            targetDropzone.addEventListener('drop', (e) => {
                e.preventDefault();
                targetDropzone.classList.remove('dragover');
                if (e.dataTransfer.files) handleFilesSelected(e.dataTransfer.files, 'target_chaps');
            });
        }
    }

    async function handleFilesSelected(filesList, target) {
        if (!filesList || filesList.length === 0) return;
        let targetArray = aiUploadedFiles;
        if (target === 'pastexam') targetArray = pastExamUploadedFiles;
        else if (target === 'target_chaps') targetArray = targetChapterUploadedFiles;

        if (targetArray.length + filesList.length > 10) {
            alert("الحد الأقصى المسموح برفع ملفاته هو 10 ملفات.");
            return;
        }

        for (let i = 0; i < filesList.length; i++) {
            const file = filesList[i];
            if (file.size > 150 * 1024 * 1024) {
                alert(`الملف ${file.name} كبير جداً (أكبر من 150 ميجابايت).`);
                continue;
            }

            try {
                const base64Data = await readFileAsOptimizedBase64(file);
                targetArray.push({
                    name: file.name,
                    type: file.type || 'application/octet-stream',
                    size: file.size,
                    data: base64Data
                });
            } catch (err) {
                console.error("Error reading file:", err);
            }
        }

        renderUploadedChips(target);
        updateSmartQuizName();
    }

    function readFileAsOptimizedBase64(file) {
        return new Promise((resolve, reject) => {
            const isImage = file.type.startsWith('image/');
            const reader = new FileReader();

            if (isImage) {
                reader.onload = (e) => {
                    const img = new Image();
                    img.onload = () => {
                        const maxDimension = 2400; // High resolution for small exam print and formulas
                        let width = img.width;
                        let height = img.height;

                        if (width > maxDimension || height > maxDimension) {
                            if (width > height) {
                                height = Math.round((height * maxDimension) / width);
                                width = maxDimension;
                            } else {
                                width = Math.round((width * maxDimension) / height);
                                height = maxDimension;
                            }
                        }

                        const canvas = document.createElement('canvas');
                        canvas.width = width;
                        canvas.height = height;
                        const ctx = canvas.getContext('2d');
                        // Fill white background to avoid transparent PNG black backgrounds
                        ctx.fillStyle = '#ffffff';
                        ctx.fillRect(0, 0, width, height);
                        ctx.drawImage(img, 0, 0, width, height);
                        const optimizedB64 = canvas.toDataURL('image/jpeg', 0.90);
                        resolve(optimizedB64);
                    };
                    img.onerror = () => resolve(e.target.result);
                    img.src = e.target.result;
                };
            } else {
                reader.onload = (e) => resolve(e.target.result);
            }

            reader.onerror = (err) => reject(err);
            reader.readAsDataURL(file);
        });
    }

    function renderUploadedChips(target) {
        let container = document.getElementById('dq-ai-uploaded-chips');
        let list = aiUploadedFiles;
        if (target === 'pastexam') {
            container = document.getElementById('dq-pastexam-uploaded-chips');
            list = pastExamUploadedFiles;
        } else if (target === 'target_chaps') {
            container = document.getElementById('dq-target-uploaded-chips');
            list = targetChapterUploadedFiles;
        }
        if (!container) return;

        container.innerHTML = '';
        list.forEach((f, idx) => {
            const chip = document.createElement('div');
            chip.className = 'dent-file-chip';
            chip.innerHTML = `
                <span>${escapeHtml(f.name)}</span>
                <span class="dent-chip-remove" title="حذف الملف">✕</span>
            `;
            chip.querySelector('.dent-chip-remove').addEventListener('click', (e) => {
                e.stopPropagation();
                list.splice(idx, 1);
                renderUploadedChips(target);
                updateSmartQuizName();
            });
            container.appendChild(chip);
        });
    }

    async function loadSubjects() {
        const select = document.getElementById('dq-subject');
        const filterSelect = document.getElementById('dent-bank-subject-filter');

        try {
            let sel = localStorage.getItem('dent2025_selection');
            if (!sel) throw new Error("No selection found.");
            sel = JSON.parse(sel);
            
            let subjects = [];
            
            // Check SSR payload, in-memory, or localStorage cache first (0ms instant load)
            const ssrCohortKey = `${sel.specialty}_${sel.year}_${sel.semester}`;
            if (window.currentSubjectsData && Array.isArray(window.currentSubjectsData) && window.currentSubjectsData.length > 0) {
                subjects = window.currentSubjectsData;
            } else if (window.__DENT_SSR_SUBJECTS && window.__DENT_SSR_SUBJECTS.cohort === ssrCohortKey && Array.isArray(window.__DENT_SSR_SUBJECTS.subjects) && window.__DENT_SSR_SUBJECTS.subjects.length > 0) {
                subjects = window.__DENT_SSR_SUBJECTS.subjects;
            } else {
                try {
                    const cacheKey = `dent2025_dashboard_data_${sel.specialty}_${sel.year}_${sel.semester}`;
                    const cachedStr = localStorage.getItem(cacheKey);
                    if (cachedStr) {
                        const parsed = JSON.parse(cachedStr);
                        if (parsed && Array.isArray(parsed.subjects) && parsed.subjects.length > 0) {
                            subjects = parsed.subjects;
                        }
                    }
                } catch(e) {}
            }
            
            if (!subjects.length) {
                try {
                    const url = `/dent2025_api.php?action=data&specialty=${encodeURIComponent(sel.specialty)}&year=${encodeURIComponent(sel.year)}&semester=${encodeURIComponent(sel.semester)}`;
                    const res = await fetch(url);
                    const json = await res.json();
                    if (json.success && json.data && json.data.subjects && json.data.subjects.length > 0) {
                        subjects = json.data.subjects;
                    }
                } catch(e) {
                    console.error('Failed to load subjects for quiz:', e);
                }
            }
            
            if (subjects.length > 0) {
                currentSubjectsData = subjects;
                const optionsMarkup = currentSubjectsData.map(sub => {
                    const safeId = escapeHtml(sub.id);
                    const safeName = escapeHtml(sub.name);
                    return `<option value="${safeId}">${safeName}</option>`;
                }).join('');
                select.innerHTML = '<option value="">-- اختر المادة --</option>' + optionsMarkup;
                filterSelect.innerHTML = '<option value="">جميع المواد الدراسية</option>' + optionsMarkup;
            } else {
                select.innerHTML = '<option value="">لا توجد مواد متاحة حالياً</option>';
            }

            if (select.value) {
                loadFilesForSubject();
            }
        } catch (err) {
            select.innerHTML = `<option value="">خطأ في التحميل</option>`;
        }
    }

    async function handleDriveRefreshClick() {
        const subId = document.getElementById('dq-subject').value;
        if (!subId) {
            alert('يرجى اختيار المادة أولاً لتحديث ملفاتها من Google Drive.');
            return;
        }
        const sub = currentSubjectsData.find(s => s.id == subId);
        if (sub) {
            if (sub.chapters_folder_id) {
                sessionStorage.removeItem('dent2025_drive_ch_' + sub.chapters_folder_id);
            }
            if (sub.materials_folder_id) {
                sessionStorage.removeItem('dent2025_drive_ch_' + sub.materials_folder_id);
            }
        }

        const icons = [
            document.getElementById('dq-refresh-drive-icon'),
            document.getElementById('dq-pastexam-refresh-icon')
        ].filter(Boolean);

        icons.forEach(ic => ic.classList.add('dent-spin-active'));

        try {
            await loadFilesForSubject(true);
        } finally {
            icons.forEach(ic => ic.classList.remove('dent-spin-active'));
        }
    }

    async function fetchDriveFilesByFolderId(folderId, forceRefresh = false) {
        if (!folderId) return [];
        const cacheKey = 'dent2025_drive_ch_' + folderId;
        const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes TTL in session storage
        
        if (!forceRefresh) {
            try {
                const cachedRaw = sessionStorage.getItem(cacheKey);
                if (cachedRaw) {
                    const parsed = JSON.parse(cachedRaw);
                    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.files)) {
                        const age = Date.now() - (parsed.timestamp || 0);
                        if (age < CACHE_TTL_MS && parsed.files.length > 0) {
                            return parsed.files;
                        }
                    } else if (Array.isArray(parsed) && parsed.length > 0) {
                        // Clear legacy non-timestamp array
                        sessionStorage.removeItem(cacheKey);
                    }
                }
            } catch (e) {}
        } else {
            try { sessionStorage.removeItem(cacheKey); } catch (e) {}
        }

        const refreshParam = forceRefresh ? '&refresh=1' : '';
        const fetchUrl = `${QUIZ_API_BASE}/api_ai_exam.php?action=list_chapters&folder_id=${encodeURIComponent(folderId)}${refreshParam}`;

        let attempts = 0;
        while (attempts < 2) {
            attempts++;
            try {
                const res = await fetch(fetchUrl);
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data = await res.json();
                let driveFiles = Array.isArray(data.data) ? data.data : (Array.isArray(data) ? data : []);
                const mapped = driveFiles.map(f => ({
                    id: f.id.startsWith('http') ? f.id : `https://drive.google.com/file/d/${f.id}/view`,
                    name: f.name
                }));
                if (mapped.length > 0) {
                    try {
                        sessionStorage.setItem(cacheKey, JSON.stringify({
                            timestamp: Date.now(),
                            files: mapped
                        }));
                    } catch (e) {}
                    return mapped;
                }
            } catch (err) {
                console.warn(`Drive fetch attempt ${attempts} failed for folder:`, folderId, err);
            }
            if (attempts < 2) {
                await new Promise(r => setTimeout(r, 600));
            }
        }
        return [];
    }

    async function loadFilesForSubject(forceRefresh = false) {
        const subjectId = document.getElementById('dq-subject').value;
        const chapContainer = document.getElementById('dq-chapters-container');
        const targetContainer = document.getElementById('dq-target-chaps-container');
        const selectAllBtn = document.getElementById('dq-select-all-btn');
        const clearAllBtn = document.getElementById('dq-clear-all-btn');
        
        if (!subjectId) {
            chapContainer.innerHTML = '<div style="color: #64748b; font-size: 0.85rem; text-align: center; padding: 12px;">اختر المادة أولاً...</div>';
            if (targetContainer) targetContainer.innerHTML = '<div style="color: #64748b; font-size: 0.85rem; text-align: center; padding: 8px;">اختر المادة أولاً لعرض الشابترات...</div>';
            selectAllBtn.disabled = true;
            clearAllBtn.disabled = true;
            updateSelectionSummary();
            return;
        }

        const subject = currentSubjectsData.find(s => s.id == subjectId);
        if (!subject) return;

        isLoadingDriveFiles = true;
        chapContainer.innerHTML = `
            <div style="color: #94a3b8; font-size: 0.84rem; text-align: center; padding: 14px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;">
                <div class="dent-quiz-spinner" style="width: 20px; height: 20px; border-width: 2px; margin: 0 auto;"></div>
                <span>جاري جلب المحاضرات والملازم من Google Drive...</span>
            </div>
        `;
        if (targetContainer) targetContainer.innerHTML = '<div style="color: #94a3b8; font-size: 0.82rem; text-align: center; padding: 8px;">جاري تحميل الشابترات المستهدفة...</div>';
        selectAllBtn.disabled = true;
        clearAllBtn.disabled = true;

        subjectChaptersFiles = [];
        subjectMaterialsFiles = [];

        try {
            // Parallel fetch for both chapters and materials
            const [chaps, mats] = await Promise.all([
                subject.chapters_folder_id ? fetchDriveFilesByFolderId(subject.chapters_folder_id, forceRefresh) : Promise.resolve([]),
                subject.materials_folder_id ? fetchDriveFilesByFolderId(subject.materials_folder_id, forceRefresh) : Promise.resolve([])
            ]);

            subjectChaptersFiles = chaps;
            subjectMaterialsFiles = mats;
        } catch (e) {
            console.error("Error loading subject files:", e);
        } finally {
            isLoadingDriveFiles = false;
        }

        // Render target chapters for Past Exam filter (using Chapters or Materials files)
        if (targetContainer) {
            const targetSource = (subjectChaptersFiles.length > 0) ? subjectChaptersFiles : subjectMaterialsFiles;
            if (targetSource.length > 0) {
                targetContainer.innerHTML = '';
                targetSource.forEach((opt) => {
                    const cleanedName = opt.name.replace(/\.(pdf|pptx|docx|jpg|png|webp)$/i, '').trim();
                    const item = document.createElement('label');
                    item.className = 'dent-quiz-checkbox-label';
                    item.style.cssText = 'display: flex; align-items: center; gap: 8px; width: 100%; padding: 5px 8px; background: #18181b; border: 1px solid rgba(255,255,255,0.06); border-radius: 6px; cursor: pointer; color: #cbd5e1; font-size: 0.78rem; box-sizing: border-box; margin: 0;';
                    item.innerHTML = `
                        <input type="checkbox" class="dq-target-chap-checkbox" value="${cleanedName.replace(/"/g, '&quot;')}">
                        <span style="line-height: 1.4; word-break: break-word;">${escapeHtml(cleanedName)}</span>
                    `;
                    targetContainer.appendChild(item);
                });
            } else {
                targetContainer.innerHTML = '<div style="color: #64748b; font-size: 0.85rem; text-align: center; padding: 8px;">لا توجد محاضرات أو ملازم معرفة لهذه المادة</div>';
            }
        }

        renderDriveFilesList();
        loadPastExamDriveFiles();
    }

    function renderDriveFilesList() {
        const chapContainer = document.getElementById('dq-chapters-container');
        const selectAllBtn = document.getElementById('dq-select-all-btn');
        const clearAllBtn = document.getElementById('dq-clear-all-btn');
        
        const filesToDisplay = (activeFolderTab === 'chapters') ? subjectChaptersFiles : subjectMaterialsFiles;

        if (filesToDisplay.length > 0) {
            chapContainer.innerHTML = '';
            filesToDisplay.forEach((opt) => {
                const isChecked = selectedDriveFilesMap.has(opt.id);
                const item = document.createElement('label');
                item.className = 'dent-quiz-checkbox-label';
                item.style.cssText = 'display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 10px; background: #18181b; border: 1px solid rgba(255,255,255,0.08); border-radius: 6px; cursor: pointer; color: #cbd5e1; font-size: 0.8rem; transition: 0.2s; box-sizing: border-box; margin: 0;';
                item.innerHTML = `
                    <input type="checkbox" class="dq-chap-checkbox" value="${opt.id.replace(/"/g, '&quot;')}" data-name="${opt.name.replace(/"/g, '&quot;')}" ${isChecked ? 'checked' : ''}>
                    <span style="line-height: 1.4; word-break: break-word; font-weight: 500;">${opt.name}</span>
                `;
                
                item.querySelector('input').addEventListener('change', (e) => {
                    if (e.target.checked) {
                        selectedDriveFilesMap.set(opt.id, {
                            id: opt.id,
                            name: opt.name,
                            driveLink: opt.id,
                            folder: activeFolderTab
                        });
                    } else {
                        selectedDriveFilesMap.delete(opt.id);
                    }
                    updateSelectionSummary();
                });

                chapContainer.appendChild(item);
            });

            selectAllBtn.disabled = false;
            clearAllBtn.disabled = false;
        } else {
            const tabName = (activeFolderTab === 'chapters') ? 'المحاضرات' : 'الملازم';
            chapContainer.innerHTML = `
                <div style="color: #94a3b8; font-size: 0.82rem; text-align: center; padding: 12px; line-height: 1.6;">
                    <div style="margin-bottom: 8px; color: #cbd5e1;">لم تظهر ملفات في قسم ${tabName} حالياً.</div>
                    <button type="button" id="dq-retry-drive-btn" class="dent-quiz-btn dent-btn-secondary" style="display: inline-flex; align-items: center; justify-content: center; gap: 6px; width: auto; padding: 6px 14px; font-size: 0.78rem; margin: 0 auto; cursor: pointer;">
                        <span>إعادة جلب الملفات من Google Drive</span>
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21.5 2v6h-6M2.5 22v-6h6M2 11.5a10 10 0 0 1 18.8-4.3M22 12.5a10 10 0 0 1-18.8 4.2"/></svg>
                    </button>
                </div>
            `;
            const retryBtn = document.getElementById('dq-retry-drive-btn');
            if (retryBtn) {
                retryBtn.addEventListener('click', handleDriveRefreshClick);
            }
            selectAllBtn.disabled = true;
            clearAllBtn.disabled = (selectedDriveFilesMap.size === 0);
        }

        updateSelectionSummary();
    }

    function updateSelectionSummary() {
        const summary = document.getElementById('dq-selection-summary');
        const clearAllBtn = document.getElementById('dq-clear-all-btn');
        const count = selectedDriveFilesMap.size;

        if (count === 0) {
            summary.innerHTML = '<span style="color: #64748b;">لم يتم تحديد أي ملفات</span>';
            if (clearAllBtn) clearAllBtn.disabled = true;
        } else {
            let chapsCount = 0;
            let matsCount = 0;
            selectedDriveFilesMap.forEach(f => {
                if (f.folder === 'chapters') chapsCount++;
                else matsCount++;
            });

            let detailsText = '';
            if (chapsCount > 0 && matsCount > 0) {
                detailsText = ` (${chapsCount} من المحاضرات + ${matsCount} من الملازم)`;
            }

            summary.innerHTML = `<span style="color: #a7f3d0; font-weight: 600;">تم تحديد ${count} ملف${detailsText}</span>`;
            if (clearAllBtn) clearAllBtn.disabled = false;
        }
    }

    async function loadPastExamDriveFiles() {
        const subjectId = document.getElementById('dq-subject').value;
        const container = document.getElementById('dq-pastexam-drive-container');
        if (!container) return;
        if (!subjectId) {
            container.innerHTML = '<div style="color: #64748b; font-size: 0.85rem; text-align: center; padding: 8px;">اختر المادة أولاً لعرض الملفات...</div>';
            return;
        }

        const files = (currentPastExamDriveFolder === 'materials') ? subjectMaterialsFiles : subjectChaptersFiles;
        if (files.length > 0) {
            container.innerHTML = '';
            files.forEach(opt => {
                const isChecked = pastExamDriveFilesMap.has(opt.id);
                const item = document.createElement('label');
                item.className = 'dent-quiz-checkbox-label';
                item.style.cssText = 'display: flex; align-items: center; gap: 8px; width: 100%; padding: 5px 8px; background: #18181b; border: 1px solid rgba(255,255,255,0.06); border-radius: 6px; cursor: pointer; color: #cbd5e1; font-size: 0.78rem; box-sizing: border-box; margin: 0;';
                item.innerHTML = `
                    <input type="checkbox" class="dq-pastexam-drive-checkbox" value="${opt.id.replace(/"/g, '&quot;')}" data-name="${opt.name.replace(/"/g, '&quot;')}" ${isChecked ? 'checked' : ''}>
                    <span style="line-height: 1.4; word-break: break-word;">${opt.name}</span>
                `;
                item.querySelector('input').addEventListener('change', (e) => {
                    if (e.target.checked) {
                        pastExamDriveFilesMap.set(opt.id, {
                            id: opt.id,
                            name: opt.name,
                            driveLink: opt.id
                        });
                    } else {
                        pastExamDriveFilesMap.delete(opt.id);
                    }
                });
                container.appendChild(item);
            });
        } else {
            container.innerHTML = `<div style="color: #64748b; font-size: 0.82rem; text-align: center; padding: 8px;">لا توجد ملفات متوفرة في قسم ${currentPastExamDriveFolder === 'materials' ? 'الملازم' : 'المحاضرات'}</div>`;
        }
    }

    async function startQuizGeneration() {
        const subjectId = document.getElementById('dq-subject').value;
        if (!subjectId) {
            alert("يرجى اختيار المادة الدراسية.");
            return;
        }

        const subject = currentSubjectsData.find(s => s.id == subjectId);
        const subjectName = subject ? subject.name : 'مادة دراسية';

        let selection = {};
        try {
            selection = JSON.parse(localStorage.getItem('dent2025_selection') || '{}');
        } catch (e) {}

        let payload = {
            mode: currentCreationMode,
            subjectId: subjectId,
            specialty: selection.specialty || '',
            year: (selection.year !== undefined && selection.year !== null && selection.year !== '') ? selection.year : null,
            semester: (selection.semester !== undefined && selection.semester !== null && selection.semester !== '') ? selection.semester : null,
            subjectName: subjectName,
            difficulty: currentDifficulty,
            password: sessionStorage.getItem('dent2025_admin_pass') || ''
        };

        let quizName = '';
        let combinedChapterName = '';

        if (currentCreationMode === 'past_exam_filter') {
            // === MODE 2: PAST EXAM FILTER PAYLOAD ===
            const driveTargets = Array.from(document.querySelectorAll('.dq-target-chap-checkbox:checked')).map(cb => cb.value.trim()).filter(Boolean);
            const uploadedTargets = targetChapterUploadedFiles.map(f => cleanFileNameForTitle(f.name)).filter(Boolean);
            const customTargets = targetCustomChapters.map(c => c.trim()).filter(Boolean);
            const checkedTargets = Array.from(new Set([...driveTargets, ...uploadedTargets, ...customTargets]));
            if (checkedTargets.length === 0) {
                alert("يرجى تحديد أو رفع شابتر مستهدف واحد على الأقل للبحث عن أسئلته ومطابقتها.");
                return;
            }

            let pastExamDriveFiles = [];
            if (currentPastExamSource === 'drive') {
                pastExamDriveFiles = Array.from(pastExamDriveFilesMap.values());
                if (pastExamDriveFiles.length === 0) {
                    alert("يرجى تحديد ملف الاختبار السابق من قائمة Google Drive.");
                    return;
                }
            } else {
                if (pastExamUploadedFiles.length === 0) {
                    alert("يرجى رفع صور أو ملفات أوراق الاختبار السابق في منطقة الرفع.");
                    return;
                }
            }

            quizName = document.getElementById('dq-quiz-name')?.value?.trim() || document.getElementById('dq-pastexam-quiz-name')?.value?.trim() || generateSmartQuizName();
            let numQs = parseInt(document.getElementById('dq-pastexam-num-qs')?.value, 10) || 200;
            if (numQs > 200) numQs = 200;
            if (numQs <= 0) numQs = 200;

            if (checkedTargets.length > 0) {
                combinedChapterName = checkedTargets.join(' + ');
            } else {
                combinedChapterName = 'تجميعات عامة';
            }

            const formatPref = document.querySelector('input[name="dq-pastexam-format"]:checked')?.value || 'hybrid';
            payload.pastExamFormatPreference = formatPref;
            payload.quizName = quizName;
            payload.chapterName = combinedChapterName;
            payload.typesSummary = (formatPref === 'mcq_only') ? 'تجميعات خيارات متعددة' : 'تجميعات سنوات سابقة';
            payload.targetChapters = checkedTargets;
            payload.targetChapterFiles = targetChapterUploadedFiles;
            payload.selectedChapters = (currentPastExamSource === 'drive') ? pastExamDriveFiles : [];
            payload.uploadedFiles = (currentPastExamSource === 'upload') ? pastExamUploadedFiles : [];
            payload.numQuestions = numQs;

        } else {
            // === MODE 1: FRESH AI GENERATION PAYLOAD ===
            const selectedChapters = Array.from(selectedDriveFilesMap.values());
            if (selectedChapters.length === 0 && aiUploadedFiles.length === 0) {
                alert("يرجى تحديد ملف واحد على الأقل من المحاضرات أو الملازم، أو رفع ملف من الجهاز.");
                return;
            }

            quizName = document.getElementById('dq-quiz-name')?.value?.trim() || generateSmartQuizName();

            let numQs = parseInt(document.getElementById('dq-num-qs').value, 10) || 10;
            if (numQs > 100) numQs = 100;
            if (numQs <= 0) numQs = 10;

            const allChapterNames = [];
            if (selectedChapters.length > 0) {
                selectedChapters.forEach(c => { if (c.name) allChapterNames.push(c.name); });
            }
            if (aiUploadedFiles.length > 0) {
                aiUploadedFiles.forEach(f => { if (f.name) allChapterNames.push(f.name); });
            }

            if (allChapterNames.length > 0) {
                combinedChapterName = allChapterNames.join(' + ');
            } else {
                combinedChapterName = 'المحاضرة العامة';
            }

            let qTypes = [];
            if (document.getElementById('dq-type-mcq').checked) qTypes.push('mcq');
            if (document.getElementById('dq-type-tf').checked) qTypes.push('truefalse');

            let typesSummary = [];
            if (document.getElementById('dq-type-mcq').checked) typesSummary.push('خيارات');
            if (document.getElementById('dq-type-except').checked) typesSummary.push('استثناء');
            if (document.getElementById('dq-type-cases').checked) typesSummary.push('حالات');
            if (document.getElementById('dq-type-tf').checked) typesSummary.push('صح/خطأ');

            payload.quizName = quizName;
            payload.chapterName = combinedChapterName;
            payload.typesSummary = typesSummary.join(' • ') || 'خيارات متعددة';
            payload.selectedChapters = selectedChapters;
            payload.uploadedFiles = aiUploadedFiles;
            payload.numQuestions = numQs;
            payload.pageRange = document.getElementById('dq-page-range') ? document.getElementById('dq-page-range').value.trim() : '';
            payload.focusArea = document.getElementById('dq-focus') ? document.getElementById('dq-focus').value.trim() : '';
            payload.options = {
                except: document.getElementById('dq-type-except').checked,
                statements: document.getElementById('dq-type-statements').checked,
                cases: document.getElementById('dq-type-cases').checked,
                questionTypes: qTypes.join(',')
            };
        }

        const btn = document.getElementById('dq-generate-btn');
        const loader = document.getElementById('dq-loader');
        const status = document.getElementById('dq-status-text');
        const progressBar = document.getElementById('dq-progress-bar');

        btn.style.display = 'none';
        loader.style.display = 'block';
        if (progressBar) progressBar.style.width = '15%';
        status.innerHTML = "جاري رفع ومعالجة الملفات...<br><small style='color:#94a3b8; font-size:0.8rem;'>معالجة ذكية وسريعة</small>";

        try {
            const startRes = await fetch(`${QUIZ_API_BASE}/api_ai_exam.php?action=start_job`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const startData = await startRes.json();
            
            if (!startData.success || !startData.data || !startData.data.jobId) {
                throw new Error(startData.message || "تعذر بدء التوليد في الخلفية.");
            }

            const jobId = startData.data.jobId;
            let pollAttempts = 0;
            if (window.dentActiveQuizPoll) clearInterval(window.dentActiveQuizPoll);

            // Poll status while page remains open (max 240 attempts = ~10 mins)
            const pollInterval = setInterval(async () => {
                pollAttempts++;
                if (pollAttempts > 240) {
                    clearInterval(pollInterval);
                    window.dentActiveQuizPoll = null;
                    status.innerHTML = `<span style="color: #f87171;">استغرق التوليد وقتاً طويلاً. تم إيقاف المراقبة، وسيظهر الاختبار في البنك فور اكتماله.</span>`;
                    setTimeout(() => {
                        loader.style.display = 'none';
                        btn.style.display = 'block';
                    }, 4000);
                    return;
                }

                try {
                    const checkRes = await fetch(`${QUIZ_API_BASE}/api_ai_exam.php?action=check_job&job_id=${encodeURIComponent(jobId)}`);
                    const checkJson = await checkRes.json();

                    if (checkJson.success && checkJson.data) {
                        const job = checkJson.data;
                        if (job.progress_pct && progressBar) {
                            progressBar.style.width = Math.max(15, Math.min(100, job.progress_pct)) + '%';
                        }
                        if (job.message) {
                            status.innerHTML = `${escapeHtml(job.message)}<br><small style='color:#94a3b8; font-size:0.8rem;'>يمكنك إغلاق الصفحة بأي وقت، وسيحفظ الاختبار فور انتهائه في البنك.</small>`;
                        }

                        if (job.status === 'completed') {
                            clearInterval(pollInterval);
                            window.dentActiveQuizPoll = null;
                            if (progressBar) progressBar.style.width = '100%';
                            status.innerHTML = `<span style="color: #34d399; font-weight: bold;">تم تجهيز الاختبار بنجاح! جاري فتح شاشة الحل...</span>`;
                            
                            setTimeout(() => {
                                loader.style.display = 'none';
                                btn.style.display = 'block';
                                loadSavedQuizzesBank();
                                if (job.quiz_data && job.quiz_data.questions) {
                                    openPlayer(quizName, subjectName, job.quiz_data.questions, job.quiz_data);
                                }
                            }, 700);
                        } else if (job.status === 'failed') {
                            clearInterval(pollInterval);
                            window.dentActiveQuizPoll = null;
                            status.innerHTML = `<span style="color: #f87171;">${job.message || 'حدث خطأ أثناء التوليد'}</span>`;
                            setTimeout(() => {
                                loader.style.display = 'none';
                                btn.style.display = 'block';
                            }, 4000);
                        }
                    }
                } catch (pollErr) {
                    console.warn("Poll check error:", pollErr);
                }
            }, 2500);
            window.dentActiveQuizPoll = pollInterval;

        } catch (err) {
            console.error(err);
            status.innerHTML = `<span style="color: #f87171;">حدث خطأ: ${err.message}</span>`;
            setTimeout(() => {
                loader.style.display = 'none';
                btn.style.display = 'block';
            }, 4000);
        }
    }

    function formatArabicQuestionsCount(num) {
        const count = parseInt(num, 10) || 0;
        if (count === 1) return 'سؤال واحد';
        if (count === 2) return 'سؤالان';
        const lastTwo = count % 100;
        if (lastTwo >= 3 && lastTwo <= 10) return `${count} أسئلة`;
        if (lastTwo >= 11 && lastTwo <= 99) return `${count} سؤالاً`;
        return `${count} سؤال`;
    }

    function formatArabicQuizzesCount(num) {
        const count = parseInt(num, 10) || 0;
        if (count === 0) return '(لا توجد اختبارات محفوظة)';
        if (count === 1) return '(اختبار واحد متوفر)';
        if (count === 2) return '(اختباران متوفران)';
        const lastTwo = count % 100;
        if (lastTwo >= 3 && lastTwo <= 10) return `(${count} اختبارات متوفرة)`;
        if (lastTwo >= 11 && lastTwo <= 99) return `(${count} اختباراً متوفراً)`;
        return `(${count} اختبار متوفر)`;
    }

    // --- CLEAN SHORT QUIZ URL & SHARE HELPERS ---
    function getQuizShortUrl(quizId) {
        if (!quizId) return (window.location && window.location.origin) ? window.location.origin : 'https://dent2025.com';
        const cleanId = String(quizId).trim();
        const origin = (window.location && window.location.origin) ? window.location.origin : 'https://dent2025.com';
        return `${origin}/quiz/${encodeURIComponent(cleanId)}`;
    }

    function showQuizCopyToast(message, link = '') {
        let old = document.getElementById('dent-quiz-copy-toast');
        if (old) old.remove();

        const toast = document.createElement('div');
        toast.id = 'dent-quiz-copy-toast';
        toast.style.cssText = 'position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%); z-index: 99999999; background: rgba(24, 24, 24, 0.72); backdrop-filter: var(--dent-backdrop-blur, blur(12px)); -webkit-backdrop-filter: var(--dent-backdrop-blur, blur(12px)); border: 1px solid var(--dent-border-hover, rgba(255, 255, 255, 0.14)); border-radius: 10px; padding: 8px 14px; box-shadow: var(--dent-shadow-card, 0 8px 24px rgba(0, 0, 0, 0.45)); color: var(--dent-text-primary, #f4f4f5); font-family: "Outfit", "Noto Kufi Arabic", sans-serif; direction: rtl; display: flex; align-items: center; gap: 10px; max-width: min(540px, calc(100vw - 24px)); box-sizing: border-box; transition: opacity 0.25s ease, transform 0.25s ease;';

        const displayLink = link ? link.replace(/^https?:\/\//, '') : '';
        toast.innerHTML = `
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--dent-accent-success, #10b981)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><polyline points="20 6 9 17 4 12"></polyline></svg>
            <span style="font-weight: 600; font-size: 0.82rem; color: var(--dent-text-primary, #f4f4f5); white-space: nowrap;">${message}</span>
            ${displayLink ? `<span style="font-size: 0.72rem; color: var(--dent-text-secondary, #a1a1aa); background: var(--dent-bg-pill, rgba(255, 255, 255, 0.06)); border: 1px solid var(--dent-border-card, rgba(255, 255, 255, 0.08)); border-radius: 8px; padding: 2px 7px; direction: ltr; font-family: monospace; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 200px;">${displayLink}</span>` : ''}
        `;

        document.body.appendChild(toast);
        setTimeout(() => {
            if (toast && toast.parentNode) {
                toast.style.opacity = '0';
                toast.style.transform = 'translateX(-50%) translateY(8px)';
                setTimeout(() => toast.remove(), 250);
            }
        }, 3200);
    }

    function copyQuizShareLink(quizId, quizTitle = '') {
        const link = getQuizShortUrl(quizId);
        const titleText = quizTitle ? `رابط "${quizTitle}"` : 'رابط الاختبار';
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(link).then(() => {
                showQuizCopyToast(`تم نسخ ${titleText} بنجاح!`, link);
            }).catch(() => {
                prompt(`انسخ رابط الاختبار المباشر:`, link);
            });
        } else {
            prompt(`انسخ رابط الاختبار المباشر:`, link);
        }
    }

    // --- SAVED EXAMS BANK LOGIC ---
    async function loadSavedQuizzesBank() {
        const countSpan = document.getElementById('dent-bank-count');
        try {
            await dentEnsurePermissions();
            let selection = {};
            try {
                selection = JSON.parse(localStorage.getItem('dent2025_selection') || '{}');
            } catch (e) {}

            let params = new URLSearchParams({ action: 'list_quizzes' });
            if (selection.specialty) params.append('specialty', selection.specialty);
            if (selection.year !== undefined && selection.year !== null && selection.year !== '') params.append('year', selection.year);
            if (selection.semester !== undefined && selection.semester !== null && selection.semester !== '') params.append('semester', selection.semester);

            const adminPass = sessionStorage.getItem('dent2025_admin_pass') || '';
            if (adminPass) {
                params.append('include_hidden', '1');
                params.append('password', adminPass);
            }
            params.append('_t', String(Date.now()));

            const res = await fetch(`${QUIZ_API_BASE}/api_ai_exam.php?${params.toString()}`, {
                cache: 'no-store',
                headers: adminPass ? { 'X-Admin-Pass': adminPass } : {}
            });
            const json = await res.json();

            if (json.success && Array.isArray(json.data)) {
                allSavedQuizzes = json.data;
                if (!adminPass) {
                    allSavedQuizzes = allSavedQuizzes.filter(q => !(q.is_hidden || q.hidden));
                }
                if (countSpan) countSpan.innerText = formatArabicQuizzesCount(allSavedQuizzes.length);
                renderBankGrid();
            } else {
                if (countSpan) countSpan.innerText = '(لا توجد اختبارات محفوظة)';
                const grid = document.getElementById('dent-bank-list');
                if (grid) {
                    grid.innerHTML = '<div style="text-align: center; color: #64748b; grid-column: 1/-1; padding: 25px; background: rgba(0,0,0,0.15); border-radius: 8px;">لا توجد اختبارات متوفرة حالياً.</div>';
                }
            }
        } catch (err) {
            if (countSpan) countSpan.innerText = '(خطأ في الاتصال)';
            const grid = document.getElementById('dent-bank-list');
            if (grid) {
                grid.innerHTML = '<div style="text-align: center; color: #ef4444; grid-column: 1/-1; padding: 20px;">تعذر تحميل بنك الأسئلة، يرجى المحاولة لاحقاً.</div>';
            }
        }
    }

    function renderBankGrid() {
        const grid = document.getElementById('dent-bank-list');
        if (!grid) return;
        const subjectFilter = document.getElementById('dent-bank-subject-filter')?.value || '';
        const typeFilter = document.getElementById('dent-bank-type-filter')?.value || '';
        const searchQuery = document.getElementById('dent-bank-search')?.value?.toLowerCase().trim() || '';
        const isAuthenticated = !!sessionStorage.getItem('dent2025_admin_pass');

        let filtered = allSavedQuizzes.filter(q => {
            const isHidden = !!(q.is_hidden || q.hidden);
            if (!isAuthenticated && isHidden) return false;
            if (subjectFilter && q.subject_id != subjectFilter) return false;
            if (typeFilter && (q.creation_mode || 'ai_generation') !== typeFilter) return false;

            if (searchQuery) {
                let nameOk = q.quiz_name ? q.quiz_name.toLowerCase().includes(searchQuery) : false;
                let chapOk = q.chapter_name ? q.chapter_name.toLowerCase().includes(searchQuery) : false;
                let subOk = q.subject_name ? q.subject_name.toLowerCase().includes(searchQuery) : false;
                if (!nameOk && !chapOk && !subOk) return false;
            }
            return true;
        });

        if (filtered.length === 0) {
            grid.innerHTML = '<div style="text-align: center; color: #64748b; grid-column: 1/-1; padding: 25px; background: rgba(0,0,0,0.15); border-radius: 8px;">لا توجد اختبارات متطابقة مع البحث حالياً.</div>';
            return;
        }

        grid.innerHTML = '';
        filtered.forEach(q => {
            let rawChap = q.chapter_name ? q.chapter_name.replace(/^[📌📁\s\-\-]+/, '').trim() : '';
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

            let countForLabel = chapList.length;
            if (chapList.length === 1 && /متعدد\s*\(\s*(\d+)\s*ملف/i.test(rawChap)) {
                const match = rawChap.match(/متعدد\s*\(\s*(\d+)\s*ملف/i);
                if (match) {
                    countForLabel = parseInt(match[1], 10);
                    let inner = rawChap.replace(/^متعدد\s*\(\s*\d+\s*ملفات?:\s*/i, '').replace(/\.\.\.\)?$/, '').trim();
                    if (inner) {
                        chapList = [inner, `والمحاضرات المحددة الأخرى (${countForLabel} ملفات)`];
                    }
                }
            }

            const labelText = (countForLabel === 1) ? 'المحاضرة المشمولة' : 'المحاضرات المشمولة';
            let chaptersDropdownHTML = `
                <details class="dent-chapters-details" onclick="event.stopPropagation()">
                    <summary>
                        <span>${labelText}</span>
                        <span class="dent-arrow">▼</span>
                    </summary>
                    <div style="padding: 7px 10px; display: flex; flex-direction: column; gap: 4px; border-top: 1px solid rgba(255, 255, 255, 0.06); max-height: 140px; overflow-y: auto; background: #121212;">
                        ${chapList.map(c => `
                            <div dir="auto" style="font-size: 0.75rem; color: #94a3b8; line-height: 1.4; word-break: break-word; padding-bottom: 3px; border-bottom: 1px dashed rgba(255, 255, 255, 0.04); display: flex; align-items: flex-start; gap: 6px; text-align: start; unicode-bidi: plaintext;">
                                <span style="color: #64748b; font-size: 0.8rem; flex-shrink: 0;">•</span>
                                <span style="flex: 1;">${escapeHtml(c)}</span>
                            </div>
                        `).join('')}
                    </div>
                </details>
            `;

            const isPastExam = (q.creation_mode === 'past_exam_filter');
            const typeBadge = isPastExam 
                ? `<span class="dent-bank-tag dent-tag-pastexam">تجميعات سنوات</span>`
                : `<span class="dent-bank-tag dent-tag-ai">ذكاء اصطناعي</span>`;

            let diffBadge = '';
            if (q.difficulty === 'easy') diffBadge = `<span class="dent-bank-tag dent-tag-diff-easy">سهل</span>`;
            else if (q.difficulty === 'hard') diffBadge = `<span class="dent-bank-tag dent-tag-diff-hard">صعب</span>`;
            else if (q.difficulty === 'medium') diffBadge = `<span class="dent-bank-tag dent-tag-diff-med">متوسط</span>`;

            const isHidden = !!(q.is_hidden || q.hidden);
            const hiddenBadge = isHidden ? `<span style="background:rgba(245,158,11,0.18); color:#fbbf24; border:1px solid rgba(245,158,11,0.35); padding:1px 6px; border-radius:4px; font-size:0.72rem; font-weight:600; margin-right:4px;">مخفي</span>` : '';

            const card = document.createElement('div');
            card.className = 'dent-bank-card' + (isHidden ? ' dent-bank-card-hidden' : '');
            if (isHidden) {
                card.style.borderColor = 'rgba(245,158,11,0.3)';
            }
            card.innerHTML = `
                <div class="dent-bank-card-top">
                    <div class="dent-bank-title">${escapeHtml(q.quiz_name)} ${hiddenBadge}</div>
                    <div class="dent-bank-sub">
                        <span>${escapeHtml(q.subject_name || 'مادة دراسية')}</span>
                        ${typeBadge}
                        ${diffBadge}
                    </div>
                    ${chaptersDropdownHTML}
                </div>
                <div class="dent-bank-card-bottom">
                    <div class="dent-bank-meta">
                        <span>${formatArabicQuestionsCount(q.num_questions)}</span>
                        <span>${escapeHtml(q.types_summary || 'متعدد')}</span>
                    </div>
                    <div class="dent-bank-actions">
                        <button class="dent-quiz-btn start-btn" style="margin-top:0; height:40px; min-height:40px; padding:9px 14px; font-size:0.84rem;">ابدأ الاختبار</button>
                        <button class="dent-quiz-btn dent-btn-secondary export-btn" style="margin-top:0; min-height:40px; padding:9px 11px; font-size:0.82rem; display:inline-flex; align-items:center; gap:5px; background:rgba(255,255,255,0.05) !important; color:#cbd5e1 !important; border:1px solid rgba(255,255,255,0.12) !important;" title="تصدير الاختبار (PDF / طباعة)">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                            تصدير
                        </button>
                        <button class="dent-quiz-btn dent-btn-secondary share-btn" style="margin-top:0; min-height:40px; padding:9px 11px; font-size:0.82rem; display:inline-flex; align-items:center; gap:5px; background:rgba(255,255,255,0.05) !important; color:#cbd5e1 !important; border:1px solid rgba(255,255,255,0.12) !important;" title="مشاركة رابط الاختبار المباشر (قصير وأنيق)">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line></svg>
                            مشاركة الرابط
                        </button>
                    </div>
                </div>
            `;

            card.querySelector('.start-btn').addEventListener('click', () => playSavedQuiz(q.id));
            card.querySelector('.export-btn').addEventListener('click', () => openQuizExportModal(q.id));
            card.querySelector('.share-btn').addEventListener('click', (e) => {
                e.stopPropagation();
                copyQuizShareLink(q.id, q.quiz_name);
            });

            // Admin Quick Actions (Rename, Hide & Delete)
            if (sessionStorage.getItem('dent2025_admin_pass')) {
                const renameBtn = document.createElement('button');
                renameBtn.className = 'dent-quiz-btn dent-btn-secondary';
                renameBtn.style.cssText = 'margin-top:0; padding:7px 9px; font-size:0.82rem; color:#ffffff; border-color:rgba(255,255,255,0.2);';
                renameBtn.innerText = 'تعديل الاسم';
                renameBtn.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    const currentName = q.quiz_name || '';
                    const newName = prompt('تعديل عنوان الاختبار في بنك الأسئلة:', currentName);
                    if (!newName || !newName.trim() || newName.trim() === currentName) return;

                    try {
                        const res = await fetch(`${QUIZ_API_BASE}/api_ai_exam.php?action=rename_quiz`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                id: q.id,
                                quiz_name: newName.trim(),
                                password: sessionStorage.getItem('dent2025_admin_pass') || ''
                            })
                        });
                        const data = await res.json();
                        if (data.success) {
                            loadSavedQuizzesBank();
                        } else {
                            alert(data.message || 'تعذر تعديل اسم الاختبار.');
                        }
                    } catch (err) {
                        alert('حدث خطأ أثناء الاتصال بالخادم لتعديل الاسم.');
                    }
                });
                card.querySelector('.dent-bank-actions').appendChild(renameBtn);

                const hideBtn = document.createElement('button');
                hideBtn.className = 'dent-quiz-btn dent-btn-secondary';
                hideBtn.style.cssText = isHidden
                    ? 'margin-top:0; padding:7px 9px; font-size:0.82rem; color:#34d399; border-color:rgba(52,211,153,0.3);'
                    : 'margin-top:0; padding:7px 9px; font-size:0.82rem; color:#fbbf24; border-color:rgba(251,191,36,0.3);';
                hideBtn.innerText = isHidden ? 'إظهار' : 'إخفاء';
                hideBtn.title = isHidden ? 'إظهار الاختبار للطلاب' : 'إخفاء الاختبار عن الطلاب';
                hideBtn.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    const willHide = !isHidden;
                    try {
                        const res = await fetch(`${QUIZ_API_BASE}/api_ai_exam.php?action=toggle_hide_quiz`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                id: q.id,
                                is_hidden: willHide,
                                password: sessionStorage.getItem('dent2025_admin_pass') || ''
                            })
                        });
                        const data = await res.json();
                        if (data && data.success) {
                            loadSavedQuizzesBank();
                        } else {
                            alert(data?.message || 'تعذر تعديل ظهور الاختبار.');
                        }
                    } catch (err) {
                        alert('حدث خطأ أثناء الاتصال بالخادم لتعديل ظهور الاختبار.');
                    }
                });
                card.querySelector('.dent-bank-actions').appendChild(hideBtn);

                if (canDeleteQuiz()) {
                    const deleteBtn = document.createElement('button');
                    deleteBtn.className = 'dent-quiz-btn dent-btn-secondary';
                    deleteBtn.style.cssText = 'margin-top:0; padding:7px 9px; font-size:0.82rem; color:#f87171; border-color:rgba(239,68,68,0.25);';
                    deleteBtn.innerText = 'حذف';
                    deleteBtn.addEventListener('click', async (e) => {
                        e.stopPropagation();
                        if (confirm(`هل أنت متأكد من نقل الاختبار "${q.quiz_name}" إلى سلة المحذوفات؟\n(سيتم حفظه في لوحة التحكم لمدة 30 يوماً قبل الحذف التلقائي ويمكن استعادته في أي وقت)`)) {
                            try {
                                const res = await fetch(`${QUIZ_API_BASE}/api_ai_exam.php?action=delete_quiz`, {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ id: q.id, password: sessionStorage.getItem('dent2025_admin_pass') || '' })
                                });
                                const data = await res.json();
                                if (data && data.success) {
                                    loadSavedQuizzesBank();
                                } else {
                                    alert(data?.message || 'تعذر حذف الاختبار.');
                                }
                            } catch (err) {
                                alert('حدث خطأ أثناء الاتصال بالخادم لحذف الاختبار.');
                            }
                        }
                    });
                    card.querySelector('.dent-bank-actions').appendChild(deleteBtn);
                }
            }

            grid.appendChild(card);
        });
    }

    async function playSavedQuiz(quizId) {
        try {
            const adminPass = sessionStorage.getItem('dent2025_admin_pass') || localStorage.getItem('dent2025_admin_pass') || '';
            let sel = {};
            try { sel = JSON.parse(localStorage.getItem('dent2025_selection') || '{}'); } catch(e) {}
            
            const params = new URLSearchParams({
                action: 'get',
                id: String(quizId)
            });
            if (adminPass) {
                params.append('password', adminPass);
            }
            if (sel.specialty) params.append('specialty', sel.specialty);
            if (sel.year !== undefined && sel.year !== null && sel.year !== '') params.append('year', sel.year);
            if (sel.semester !== undefined && sel.semester !== null && sel.semester !== '') params.append('semester', sel.semester);
            params.append('_t', String(Date.now()));

            const res = await fetch(`${QUIZ_API_BASE}/api_ai_exam.php?${params.toString()}`, {
                cache: 'no-store',
                headers: adminPass ? { 'X-Admin-Pass': adminPass } : {}
            });
            const json = await res.json();
            
            if (json.success && json.data) {
                const qData = json.data;
                openPlayer(qData.quiz_name, qData.subject_name || '', qData.questions, qData);
                // Warm-preload export libraries only after the student enters a quiz
                if (typeof window.requestIdleCallback === 'function') {
                    window.requestIdleCallback(() => { loadHtmlToImage().catch(() => {}); loadJsPdf().catch(() => {}); }, { timeout: 3000 });
                }
            } else {
                alert(json.message || "تعذر تحميل الاختبار.");
            }
        } catch (err) {
            alert("خطأ أثناء الاتصال بالخادم.");
        }
    }

    function scrollToQuizContainer() {
        const container = document.querySelector('.dent-quiz-container');
        if (container) {
            container.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    }

    function detectQuestionLanguage(q) {
        const explicit = String(q?.language || '').toLowerCase().trim();
        if (explicit === 'ar' || explicit === 'arabic' || explicit === 'العربية') return 'ar';
        if (explicit === 'en' || explicit === 'english') return 'en';

        const sample = [q?.question || '', q?.explanation || '', ...(Array.isArray(q?.options) ? q.options : [])].join(' ');
        const arabicCount = (sample.match(/[\u0600-\u06FF]/g) || []).length;
        const latinCount = (sample.match(/[A-Za-z]/g) || []).length;
        return arabicCount > latinCount ? 'ar' : 'en';
    }

    function stripOptionPrefix(value) {
        let text = String(value || '').trim();
        let prev = '';
        while (text !== prev) {
            prev = text;
            if (/^\d+\.\d+/.test(text)) {
                break;
            }
            text = text.replace(/^\s*[\([（{]\s*(?:[A-Za-z]|[0-9]{1,2}|[أإآابجدههـوزحطيكلمنسعفصقرشتثخﺬضظغ]|ح[A-Za-z]?)\s*[\)\]）}]:?\s*/u, '').trim();
            text = text.replace(/^\s*(?:[A-Za-z]|[0-9]{1,2}|[أإآابجدههـوزحطيكلمنسعفصقرشتثخﺬضظغ]|ح[A-Za-z]?)\s*(?:[\)\]）:\-–—]|\.(?!\d))\s*/u, '').trim();
        }
        return text;
    }

    function stripQuestionPrefix(value) {
        let text = String(value || '').trim();
        let prev = '';
        while (text !== prev) {
            prev = text;
            if (/^\d+\.\d+/.test(text)) {
                break;
            }
            text = text.replace(/^(?:(?:Q(?:uestion)?|س(?:ؤال)?)\s*\.?\s*\d+\s*(?:[:.)\-–—]\s*|\s+)|\(\d+\)\s*[:.)\-–—\s]*|\d+\s*(?:[:)\-–—]|\.(?!\d))\s*)/iu, '').trim();
        }
        return text;
    }

    function getCorrectOptionIndex(question, options) {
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

        const cleanCorrect = stripOptionPrefix(correct).toLowerCase();
        const textIndex = options.findIndex(option => stripOptionPrefix(option).toLowerCase() === cleanCorrect);
        if (textIndex !== -1) return textIndex;

        const latinMatch = correct.match(/^([A-H])(?:\s*[.)\-:]*)?$/i);
        if (latinMatch) return latinMatch[1].toUpperCase().charCodeAt(0) - 65 < options.length
            ? latinMatch[1].toUpperCase().charCodeAt(0) - 65 : -1;

        const normalizedArabic = correct.replace(/[إأآ]/g, 'ا').replace(/[.)\-:\s]+$/u, '').trim();
        const arabicLetters = ['ا', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح'];
        const arabicIndex = arabicLetters.indexOf(normalizedArabic);
        return arabicIndex >= 0 && arabicIndex < options.length ? arabicIndex : -1;
    }

    function isQuestionAnswerCorrect(question, selectedIndex, selectedValue, options) {
        const correctIndex = getCorrectOptionIndex(question, options);
        if (correctIndex < 0 || selectedIndex < 0) return false;
        return selectedIndex === correctIndex;
    }

    // --- SMART SHUFFLING HELPERS ---
    function fisherYatesShuffle(arr) {
        if (!Array.isArray(arr) || arr.length <= 1) return arr ? arr.slice() : [];
        const copy = arr.slice();
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const temp = copy[i];
            copy[i] = copy[j];
            copy[j] = temp;
        }
        return copy;
    }

    function shuffleSingleQuestionOptions(q) {
        if (!q || !Array.isArray(q.options) || q.options.length <= 1) {
            return q;
        }

        // Explicit override: do not shuffle options if disabled on question
        if (q.shuffleOptions === false || q.disableOptionShuffle === true) {
            return q;
        }

        // True/False or boolean style: do not shuffle True/False semantic order
        const isTrueFalse = q.type === 'tf' || q.type === 'truefalse' ||
            (q.options.length === 2 && (
                (q.options.includes('صحيح') && q.options.includes('خاطئ')) ||
                (q.options.some(o => String(o).trim().toLowerCase() === 'true') && q.options.some(o => String(o).trim().toLowerCase() === 'false'))
            ));
        if (isTrueFalse) {
            return q;
        }

        // Positional or relative letter reference check:
        // Options that refer to previous letters (e.g. "a and c", "both a and b") or relative positions ("all of the above", "none of these", "جميع ما سبق") MUST NOT be shuffled!
        const hasPositionalOptions = q.options.some(opt => {
            const text = String(opt || '').trim();
            return /(?:\b(?:all|none)\s+of\s+(?:the\s+)?(?:above|these|them|options)\b|\b(?:all|none)\s+above\b|\b(?:both|either)\s+[a-e]\s+and\s+[a-e]\b|\b[a-e]\s*,\s*[a-e]\s+and\s+[a-e]\b|\b[a-e]\s+and\s+[a-e]\b|\b(?:above|below)\b|جميع\s+ما\s+سبق|كل\s+ما\s+سبق|لا\s+شيء\s+مما\s+سبق|كلا\s+من\s+[أ-ي]|(?:[أ-ي]\s+و\s+[أ-ي]))/i.test(text);
        });
        if (hasPositionalOptions) {
            return q;
        }

        // Identify current authoritative correct answer text BEFORE shuffling
        const oldCorrectIdx = getCorrectOptionIndex(q, q.options);
        const correctText = (oldCorrectIdx >= 0 && oldCorrectIdx < q.options.length)
            ? q.options[oldCorrectIdx]
            : (q.correctAnswer || '');

        // Map options with isCorrect flag
        const mapped = q.options.map((opt, idx) => ({
            text: opt,
            isCorrect: (idx === oldCorrectIdx) || (String(opt).trim().toLowerCase() === String(correctText).trim().toLowerCase())
        }));

        const shuffled = fisherYatesShuffle(mapped);
        const newOptions = shuffled.map(item => item.text);
        const newCorrectIdx = shuffled.findIndex(item => item.isCorrect);

        q.options = newOptions;
        if (newCorrectIdx >= 0) {
            q.correctIndex = newCorrectIdx;
            q.correctAnswer = newOptions[newCorrectIdx];
        }
        return q;
    }

    // --- PLAYER LOGIC ---
    function openPlayer(title, metaSub, questions, metaObj = {}) {
        const rawSourceQuestions = questions || [];
        const activeQid = metaObj.id || metaObj.quiz_id || '';

        const isPastExamQuiz = (metaObj?.creation_mode === 'past_exam_filter') || 
                               (typeof title === 'string' && (
                                   title.includes('تجميعات') || 
                                   title.includes('تسريبات') || 
                                   title.toLowerCase().includes('past') || 
                                   title.toLowerCase().includes('leak') ||
                                   title.toLowerCase().includes('old')
                               ));

        // Deep-clone raw questions so master cache/source is never corrupted
        const clonedQuestions = rawSourceQuestions.map(q => ({
            ...q,
            options: Array.isArray(q.options) ? [...q.options] : []
        }));

        // Mode-Aware Dynamic Shuffling:
        // - AI-Generated Exams: Shuffle BOTH questions sequence AND options within each question
        // - Leaks / Past Papers: Preserve questions order 1..N strictly, shuffle ONLY options within each question
        let preparedQuestions = [];
        if (!isPastExamQuiz) {
            clonedQuestions.forEach(q => shuffleSingleQuestionOptions(q));
            preparedQuestions = fisherYatesShuffle(clonedQuestions);
        } else {
            clonedQuestions.forEach(q => shuffleSingleQuestionOptions(q));
            preparedQuestions = clonedQuestions;
        }

        questions = preparedQuestions;
        generatedQuestions = preparedQuestions;

        currentActiveQuiz = {
            id: activeQid,
            quiz_name: title,
            subject_name: (metaSub || '').split(' — ')[0].trim(),
            questions: preparedQuestions,
            rawQuestions: rawSourceQuestions,
            metaObj: metaObj,
            isPastExamQuiz: isPastExamQuiz
        };

        if (activeQid && window.history && window.history.replaceState) {
            window.history.replaceState(null, '', `/quiz/${encodeURIComponent(activeQid)}`);
        }
        
        let chapList = [];
        if (metaSub.includes(' — ')) {
            const rawChap = metaSub.split(' — ')[1] || '';
            const cleanChap = rawChap.replace(/[\u{1F300}-\u{1F6FF}]|[\u{1F900}-\u{1F9FF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]/gu, '').trim();
            chapList = cleanChap.split(/[+•,|\n]/).map(s => s.trim()).filter(Boolean);
        }
        if (chapList.length === 0) {
            chapList = ['المحاضرة العامة'];
        }

        document.getElementById('dent-generator-view').style.display = 'none';
        document.getElementById('dent-bank-view').style.display = 'none';
        
        const playerView = document.getElementById('dent-player-view');
        document.getElementById('dp-title').innerText = title;

        const metaSubClean = (metaSub || '').split(' — ')[0].trim();
        document.getElementById('dp-meta-sub').innerText = metaSubClean;
        document.getElementById('dp-score').style.display = 'none';

        let noticeBanner = document.getElementById('dp-notice-banner');
        if (!noticeBanner) {
            noticeBanner = document.createElement('div');
            noticeBanner.id = 'dp-notice-banner';
            const metaSubEl = document.getElementById('dp-meta-sub');
            if (metaSubEl && metaSubEl.parentNode) {
                metaSubEl.parentNode.insertBefore(noticeBanner, metaSubEl.nextSibling);
            }
        }

        const hasAsteriskQuestions = questions.some(q => typeof q.question === 'string' && q.question.trim().startsWith('*'));
        let defaultNotice = '';
        if (hasAsteriskQuestions) {
            defaultNotice = isPastExamQuiz
                ? '<strong>تنبيه:</strong> الأسئلة المسبوقة بعلامة (*) تم تحويلها من أسئلة مقالية أو فراغات إلى خيارات متعددة مع صياغة خياراتها بدقة.'
                : '<strong>تنبيه:</strong> الأسئلة المسبوقة بعلامة (*) مأخوذة من سلايدات المحاضرات، وبقية الأسئلة من التجميعات السابقة.';
        }
        const customNotice = metaObj.notice || defaultNotice;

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
        if (viewSelect) viewSelect.value = currentViewMode;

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
                    if (currentViewMode === 'focused') {
                        currentFocusedIndex = idx;
                        updateViewDisplay();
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
        container.innerHTML = '';

        const isCardsQuiz = questions.every(q => q.type === 'card' || q.type === 'info');

        questions.forEach((q, index) => {
            const assignedCh = q.assignedChapter || chapList[index % chapList.length] || 'عام';
            q.assignedChapter = assignedCh;

            const qBlock = document.createElement('div');
            qBlock.className = 'dent-q-block';
            qBlock.dataset.index = index;
            const questionLanguage = detectQuestionLanguage(q);
            qBlock.dataset.language = questionLanguage;
            qBlock.setAttribute('dir', questionLanguage);

            const isConverted = (q.type !== 'card' && q.type !== 'info' && typeof q.question === 'string' && q.question.trim().startsWith('*'));
            const badgeLabel = isPastExamQuiz ? '* سؤال محول لخيارات' : '* من السلايدات';
            const convertedBadge = isConverted ? `<span class="dent-q-converted-badge" title="تم تحويله إلى خيارات متعددة">${badgeLabel}</span>` : '';
            const chapterBadge = (assignedCh && assignedCh !== 'عام' && assignedCh !== 'المحاضرة العامة')
                ? `<span class="dent-q-tag" style="background: rgba(255,255,255,0.06); color: #94a3b8; font-size: 0.72rem; padding: 2px 8px; border-radius: 4px; border: 1px solid rgba(255,255,255,0.08);">${escapeHtml(assignedCh)}</span>`
                : '';

            if (convertedBadge || chapterBadge) {
                const tagRow = document.createElement('div');
                tagRow.className = 'dent-q-badge-row';
                tagRow.style.cssText = 'display: flex; align-items: center; gap: 8px; margin-bottom: 8px; flex-wrap: wrap;';
                tagRow.innerHTML = convertedBadge + chapterBadge;
                qBlock.appendChild(tagRow);
            }

            const headerRow = document.createElement('div');
            headerRow.className = 'dent-q-header-row';

            const qTitle = document.createElement('div');
            qTitle.className = 'dent-q-text';
            qTitle.style.marginBottom = '0';
            let cleanQText = (q.question || '').trim();
            cleanQText = stripQuestionPrefix(cleanQText);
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
                    const optionText = stripOptionPrefix(opt);
                    optItem.innerHTML = `
                        <input type="radio" name="q_${index}" value="${escapeHtml(opt)}" data-option-index="${optIndex}">
                        <span class="dent-opt-letter">${optionLetter}</span>
                        <span class="dent-opt-text">${escapeHtml(optionText)}</span>
                    `;
                    
                    // Instant Feedback on click
                    optItem.querySelector('input').addEventListener('change', () => {
                        const siblings = optList.querySelectorAll('.dent-opt-item');
                        siblings.forEach(s => s.classList.remove('selected'));
                        optItem.classList.add('selected');

                        const userVal = opt.trim();
                        const isMatch = isQuestionAnswerCorrect(q, optIndex, userVal, opts);

                        if (isMatch) {
                            optItem.classList.add('correct');
                        } else {
                            optItem.classList.add('wrong');
                            siblings.forEach(s => {
                                const radio = s.querySelector('input[type="radio"]');
                                const candidateIndex = radio ? Number(radio.dataset.optionIndex) : -1;
                                if (isQuestionAnswerCorrect(q, candidateIndex, radio?.value || '', opts)) {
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

                        const totalScoredQuestions = generatedQuestions.filter(q => q.type !== 'card' && q.type !== 'info').length;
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
                expBox.innerHTML = expPrefix + escapeHtml(q.explanation || expFallback);
                qBlock.appendChild(expBox);
            }

            container.appendChild(qBlock);
        });

        currentFocusedIndex = 0;
        updateViewDisplay();

        const submitBtn = document.getElementById('dp-submit-btn');
        if (submitBtn) submitBtn.style.display = isCardsQuiz ? 'none' : 'block';
        if (isCardsQuiz) {
            const navBarEl = document.getElementById('dp-navigator');
            if (navBarEl) navBarEl.style.display = 'none';
            const modesRowEl = document.querySelector('.dent-player-modes-row');
            if (modesRowEl) modesRowEl.style.display = 'none';
        }

        playerView.style.display = 'block';
        scrollToQuizContainer();
    }

    function toggleRevealAllAnswers() {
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
    }

    function submitQuiz() {
        let score = 0;
        const qBlocks = document.querySelectorAll('.dent-q-block');
        const missedQuestions = [];
        const breakdown = {};
        const scoredQuestions = generatedQuestions.filter(q => q.type !== 'card' && q.type !== 'info');
        const totalQs = scoredQuestions.length > 0 ? scoredQuestions.length : generatedQuestions.length;

        qBlocks.forEach((block, index) => {
            const qData = generatedQuestions[index];
            const isNonScored = (qData.type === 'card' || qData.type === 'info');

            const expBox = block.querySelector('.dent-explanation-box');
            if (expBox) expBox.style.display = 'block';

            if (isNonScored) return;

            const correctAns = (qData.correctAnswer || '').toString().trim();
            const selectedRadio = block.querySelector(`input[name="q_${index}"]:checked`);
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
                const isMatch = isQuestionAnswerCorrect(qData, selectedIndex, userVal, opts);
                if (isMatch) {
                    score++;
                    isCorrect = true;
                    breakdown[assignedCh].correct++;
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
            retryBtnHTML += `<button id="dp-retry-missed-btn" class="dent-quiz-btn dent-btn-secondary" style="margin-top: 12px; margin-left: 8px; width: auto; display: inline-block; padding: 8px 16px; font-size: 0.84rem; border-color: rgba(245, 158, 11, 0.3); color: #fcd34d;">إعادة الأسئلة الخاطئة فقط (${missedQuestions.length} أسئلة)</button>`;
        }
        retryBtnHTML += `<button id="dp-restart-all-btn" class="dent-quiz-btn dent-btn-secondary" style="margin-top: 12px; width: auto; display: inline-block; padding: 8px 16px; font-size: 0.84rem; border-color: rgba(59, 130, 246, 0.3); color: #93c5fd;">إعادة الاختبار كاملاً بخلط جديد 🔄</button>`;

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
                
                breakdownHTML += `<div style="margin-bottom:3px;">• <span style="color:#cbd5e1;">${ch}:</span> <span style="color:${colorCh}; font-weight:600;">${item.correct}/${item.total} (${pctCh}%)</span></div>`;
            });
            breakdownHTML += `</div>`;
        }

        const scoreBoard = document.getElementById('dp-score');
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

        if (missedQuestions.length > 0) {
            const retryBtn = document.getElementById('dp-retry-missed-btn');
            if (retryBtn) {
                retryBtn.addEventListener('click', () => {
                    const currentTitle = document.getElementById('dp-title').innerText;
                    const currentMeta = (currentActiveQuiz?.subject_name || '');
                    openPlayer(`${currentTitle} (مراجعة الأخطاء)`, currentMeta, missedQuestions, currentActiveQuiz?.metaObj || {});
                });
            }
        }

        const restartAllBtn = document.getElementById('dp-restart-all-btn');
        if (restartAllBtn) {
            restartAllBtn.addEventListener('click', () => {
                const origQuestions = currentActiveQuiz?.rawQuestions || currentActiveQuiz?.questions || [];
                openPlayer(currentActiveQuiz?.quiz_name || 'اختبار', currentActiveQuiz?.subject_name || '', origQuestions, currentActiveQuiz?.metaObj || {});
            });
        }
        
        document.getElementById('dp-submit-btn').style.display = 'none';
        scrollToQuizContainer();
    }

    function exitPlayer() {
        document.getElementById('dent-player-view').style.display = 'none';
        document.getElementById('dent-generator-view').style.display = 'block';
        document.getElementById('dent-bank-view').style.display = 'block';
        if (window.history && window.history.replaceState && window.location.pathname.startsWith('/quiz')) {
            window.history.replaceState(null, '', '/courses/');
        }
        goToWizardStep(1);
        scrollToQuizContainer();
    }

    function updateViewDisplay() {
        const qBlocks = document.querySelectorAll('.dent-q-block');
        const navBar = document.getElementById('dp-navigator');
        const focusedNav = document.getElementById('dp-focused-nav');
        
        if (currentViewMode === 'focused') {
            if (focusedNav) focusedNav.style.display = 'flex';
            qBlocks.forEach((block, idx) => {
                block.style.display = (idx === currentFocusedIndex) ? 'block' : 'none';
            });
            
            if (navBar) {
                navBar.querySelectorAll('.dent-nav-pill').forEach(pill => {
                    pill.classList.remove('active-focused');
                });
                const activePill = navBar.querySelector(`.dent-nav-pill[data-idx="${currentFocusedIndex}"]`);
                if (activePill) activePill.classList.add('active-focused');
            }
            
            const prevBtn = document.getElementById('dp-prev-btn');
            const nextBtn = document.getElementById('dp-next-btn');
            
            if (prevBtn) prevBtn.disabled = (currentFocusedIndex === 0);
            if (nextBtn) {
                if (currentFocusedIndex === generatedQuestions.length - 1) {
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
    }

    // ==========================================
    // OPTION 1: ACADEMIC 2-COLUMN EXAM BOOKLET EXPORT ENGINE
    // ==========================================

    const DENT_QUIZ_EXPORT_CSS = `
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
        .density-comfortable .quiz-short-answer-box {
            padding: 3.5px 6px !important;
        }
        .density-comfortable .quiz-short-answer-content p {
            margin: 0 0 2.5px 0 !important;
        }
        .density-comfortable .quiz-short-answer-content p:not(:first-child) {
            margin-top: 6px !important;
            margin-bottom: 2.5px !important;
        }
        .density-comfortable .quiz-short-answer-content ol,
        .density-comfortable .quiz-short-answer-content ul {
            padding-left: 12px !important;
            padding-right: 0 !important;
            margin: 2px 0 3px 0 !important;
            list-style-position: outside !important;
        }
        .density-comfortable .quiz-short-answer-content.is-rtl ol,
        .density-comfortable .quiz-short-answer-content.is-rtl ul {
            padding-left: 0 !important;
            padding-right: 12px !important;
            margin: 2px 0 3px 0 !important;
            list-style-position: outside !important;
        }
        .density-comfortable .quiz-short-answer-content li {
            margin-bottom: 1.5px !important;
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
            padding: 2.5px 4.5px !important;
        }
        .density-compact .quiz-short-answer-label {
            font-size: 0.50rem !important;
            margin-bottom: 1.5px !important;
        }
        .density-compact .quiz-short-answer-content {
            font-size: 0.62rem !important;
            line-height: 1.20 !important;
        }
        .density-compact .quiz-short-answer-content p {
            margin: 0 0 1.5px 0 !important;
        }
        .density-compact .quiz-short-answer-content p:not(:first-child) {
            margin-top: 5px !important;
            margin-bottom: 1.5px !important;
        }
        .density-compact .quiz-short-answer-content ol,
        .density-compact .quiz-short-answer-content ul {
            padding-left: 10px !important;
            padding-right: 0 !important;
            margin: 1.5px 0 2.5px 0 !important;
            list-style-position: outside !important;
        }
        .density-compact .quiz-short-answer-content.is-rtl ol,
        .density-compact .quiz-short-answer-content.is-rtl ul {
            padding-left: 0 !important;
            padding-right: 10px !important;
            margin: 1.5px 0 2.5px 0 !important;
            list-style-position: outside !important;
        }
        .density-compact .quiz-short-answer-content li {
            margin-bottom: 0.8px !important;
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
            padding: 3px 5.5px;
            direction: ltr;
            text-align: left;
            font-family: 'Outfit', sans-serif;
        }
        .quiz-short-answer-box.is-rtl { direction: rtl; text-align: right; font-family: 'Cairo', sans-serif; }
        .quiz-short-answer-label { font-size: 0.54rem; font-weight: 700; color: #a1a1aa; margin-bottom: 2px; }
        .quiz-short-answer-content { font-size: 0.67rem; color: #f4f4f5; line-height: 1.24; }
        .quiz-short-answer-content p { margin: 0 0 2px 0; }
        .quiz-short-answer-content p:not(:first-child) { margin-top: 5px; margin-bottom: 2px; }
        .quiz-short-answer-content ol, .quiz-short-answer-content ul { margin: 1.5px 0 3px 0; padding-left: 11px; padding-right: 0; list-style-position: outside; }
        .quiz-short-answer-content.is-rtl ol, .quiz-short-answer-content.is-rtl ul { padding-left: 0; padding-right: 11px; list-style-position: outside; }
        .quiz-short-answer-content li { margin-bottom: 1.5px; }
        .quiz-explanation-box ol, .quiz-explanation-box ul { margin: 1.5px 0 3px 0; padding-left: 11px; padding-right: 0; }
        .quiz-explanation-box.is-rtl ol, .quiz-explanation-box.is-rtl ul { padding-left: 0; padding-right: 11px; }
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

    function loadJsPdf() {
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
    }

    function loadHtmlToImage() {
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
    }

    function estimateQuestionHeight(q, includeExplanations = true, isComfortable = false) {
        // Base container overhead: padding + border + badge
        let h = isComfortable ? 28 : 24;
        const rawQuestion = String(q?.question || '').trim();
        const cleanQuestion = stripQuestionPrefix(rawQuestion);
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
                const cleanOpt = stripOptionPrefix(opt);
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
    }

    function calculateSmartPages(questions, includeExplanations = true) {
        if (!Array.isArray(questions) || questions.length === 0) return [];
        const n = questions.length;
        // Allow up to 26 questions per page for compact MCQs, or 16 with explanations
        const maxPerPage = includeExplanations ? 16 : 26;

        const estH = (q, isComfortable) => estimateQuestionHeight(q, includeExplanations, isComfortable);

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
    }

    function renderQuizCardHtml(q, globalQIdx, includeExplanation) {
        const qType = q.type || 'mcq';
        const rawQuestion = String(q.question || '').trim();
        const cleanQuestion = stripQuestionPrefix(rawQuestion);
        const qText = escapeHtml(cleanQuestion);
        const chapter = escapeHtml(String(q.assignedChapter || '').trim());
        const isRtl = (detectQuestionLanguage(q) === 'ar');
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
            const opts = Array.isArray(q.options) ? q.options : [];
            const cIdx = getCorrectOptionIndex(q, opts);
            bodyLines.push(`<div class="quiz-options-list${rtlClass}">`);
            opts.forEach((opt, oIdx) => {
                const isC = (oIdx === cIdx);
                const optLetter = String.fromCharCode(65 + oIdx);
                const rowCls = isC ? `quiz-opt-row is-correct${rtlClass}` : `quiz-opt-row${rtlClass}`;
                const cleanOptText = escapeHtml(stripOptionPrefix(opt));
                bodyLines.push(`
                    <div class="${rowCls}">
                        <span class="quiz-opt-letter">${optLetter}.</span>
                        <span class="quiz-opt-text">${cleanOptText}</span>
                    </div>
                `);
            });
            bodyLines.push('</div>');
        } else if (qType === 'card' || qType === 'short' || qType === 'info') {
            const ans = String(q.answer || '');
            const ansRend = /<[a-z][\s\S]*>/i.test(ans)
                ? ans
                : escapeHtml(ans).replace(/\\n|\r?\n/g, '<br>');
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
            const expRend = /<[a-z][\s\S]*>/i.test(exp) ? exp : escapeHtml(exp);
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
    }

    function generateExamBookletHtml(quizData, includeExplanations = true) {
        const quizName = escapeHtml(quizData.quiz_name || quizData.title || 'اختبار تجريبي');
        const subjectName = escapeHtml(quizData.subject_name || 'مادة دراسية');
        const allQuestions = Array.isArray(quizData.questions) ? quizData.questions : [];
        const qCount = allQuestions.length;
        const isDocRtl = (detectQuestionLanguage(allQuestions[0] || {}) === 'ar');

        const pages = calculateSmartPages(allQuestions, includeExplanations);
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
                const h = estimateQuestionHeight(q, includeExplanations, true);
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
                const cardHtml = renderQuizCardHtml(q, globalQIdx, includeExplanations);
                globalQIdx++;
                const h = estimateQuestionHeight(q, includeExplanations, isComfortable);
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
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800;900&family=Outfit:wght@400;500;600;700;800&display=swap" rel="stylesheet">
    <style>${DENT_QUIZ_EXPORT_CSS}</style>
</head>
<body>
    ${renderedPages.join('')}
</body>
</html>`,
            pagesJoinedHtml: renderedPages.join('')
        };
    }

    let currentExportQuizData = null;

    async function openQuizExportModal(quizOrId) {
        let quizData = null;
        if (typeof quizOrId === 'string' || typeof quizOrId === 'number') {
            try {
                const adminPass = sessionStorage.getItem('dent2025_admin_pass') || localStorage.getItem('dent2025_admin_pass') || '';
                let sel = {};
                try { sel = JSON.parse(localStorage.getItem('dent2025_selection') || '{}'); } catch(e) {}

                const params = new URLSearchParams({
                    action: 'get',
                    id: String(quizOrId)
                });
                if (adminPass) {
                    params.append('password', adminPass);
                }
                if (sel.specialty) params.append('specialty', sel.specialty);
                if (sel.year !== undefined && sel.year !== null && sel.year !== '') params.append('year', sel.year);
                if (sel.semester !== undefined && sel.semester !== null && sel.semester !== '') params.append('semester', sel.semester);
                params.append('_t', String(Date.now()));

                const res = await fetch(`${QUIZ_API_BASE}/api_ai_exam.php?${params.toString()}`, {
                    cache: 'no-store',
                    headers: adminPass ? { 'X-Admin-Pass': adminPass } : {}
                });
                const json = await res.json();
                if (json && json.success && json.data) {
                    quizData = json.data;
                } else {
                    alert(json?.message || 'تعذر تحميل بيانات الاختبار.');
                    return;
                }
            } catch(e) {
                alert('خطأ أثناء تحميل بيانات الاختبار للتصدير.');
                return;
            }
        } else {
            quizData = quizOrId;
        }

        if (!quizData || !Array.isArray(quizData.questions) || quizData.questions.length === 0) {
            alert('لا توجد أسئلة متاحة في هذا الاختبار للتصدير.');
            return;
        }

        if (!quizData.id && (typeof quizOrId === 'string' || typeof quizOrId === 'number')) {
            quizData.id = String(quizOrId);
        }
        currentExportQuizData = quizData;
        const questions = quizData.questions;
        const totalQ = questions.length;
        const initialIncExp = false;
        const pages = calculateSmartPages(questions, initialIncExp);
        const totalPages = pages.length;

        // Preload export libraries in parallel immediately
        loadHtmlToImage().catch(() => {});
        loadJsPdf().catch(() => {});

        let modal = document.getElementById('dent-quiz-export-modal');
        if (modal) modal.remove();

        modal = document.createElement('div');
        modal.id = 'dent-quiz-export-modal';
        modal.style.cssText = 'position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(10, 10, 15, 0.85); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); z-index: 9999999; display: flex; justify-content: center; align-items: center; direction: rtl; font-family: "Outfit", "Noto Kufi Arabic", sans-serif; padding: 16px; box-sizing: border-box;';

        const getSummaryText = (pgs) => {
            const count = pgs.length;
            if (count === 1) return 'صفحة واحدة';
            if (count === 2) return 'صفحتان';
            if (count >= 3 && count <= 10) return `${count} صفحات`;
            return `${count} صفحة`;
        };

        modal.innerHTML = `
            <style>@keyframes dentSpin { to { transform: rotate(360deg); } }</style>
            <div style="background: #18181b; border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 18px; padding: 22px; width: 100%; max-width: 460px; box-shadow: 0 25px 60px rgba(0,0,0,0.8); color: #fff; box-sizing: border-box; direction: rtl;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom: 14px; border-bottom: 1px solid rgba(255,255,255,0.08); padding-bottom: 12px;">
                    <div>
                        <h3 style="margin: 0; font-size: 1.05rem; font-weight: 700; color: #f8fafc; line-height: 1.3;">تصدير الاختبار (كتيب A4)</h3>
                        <div style="font-size: 0.78rem; color: #94a3b8; margin-top: 4px;">${escapeHtml(quizData.quiz_name || quizData.title)}</div>
                    </div>
                    <button type="button" onclick="closeQuizExportModal()" style="background:rgba(255,255,255,0.08); border:1px solid rgba(255,255,255,0.12); color:#e2e8f0; width:32px; height:32px; border-radius:9px; display:flex; align-items:center; justify-content:center; font-size:1.2rem; cursor:pointer; transition:all 0.2s;" onmouseover="this.style.background='rgba(255,255,255,0.18)'; this.style.color='#fff';" onmouseout="this.style.background='rgba(255,255,255,0.08)'; this.style.color='#e2e8f0';">×</button>
                </div>

                <!-- Quiz Layout Info Card -->
                <div style="background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 11px 13px; margin-bottom: 14px; direction: rtl;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                        <span style="font-size: 0.76rem; color: #a1a1aa; font-weight: 600;">عدد الأسئلة:</span>
                        <span style="font-size: 0.82rem; color: #f4f4f5; font-weight: 700;">${totalQ} سؤالاً</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                        <span style="font-size: 0.76rem; color: #a1a1aa; font-weight: 600; white-space: nowrap;">عدد الصفحات:</span>
                        <span id="dent-export-page-summary" style="font-size: 0.82rem; color: #f4f4f5; font-weight: 700; white-space: nowrap;">${getSummaryText(pages)}</span>
                    </div>
                </div>

                <!-- Options -->
                <label style="display: flex; align-items: center; gap: 9px; padding: 9px 12px; background: rgba(255, 255, 255, 0.03); border: 1px solid rgba(255, 255, 255, 0.07); border-radius: 10px; font-size: 0.80rem; color: #cbd5e1; cursor: pointer; user-select: none; margin-bottom: 16px;">
                    <input type="checkbox" id="dent-export-inc-exp" style="accent-color: #6366f1; width: 16px; height: 16px; cursor: pointer;">
                    <span>تضمين الشروحات وتوضيح الإجابات (Explanation)</span>
                </label>

                <!-- Action Buttons Grid (PDF & Copy Image) -->
                <div id="dent-export-buttons-grid" style="display: grid; grid-template-columns: ${totalPages === 1 ? '1fr 1fr' : '1fr'}; gap: 10px; margin-bottom: 6px;">
                    <button type="button" id="dent-export-pdf-btn" style="width: 100%; height: 48px; background: #27272a; color: #ffffff; border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 12px; cursor: pointer; font-family: inherit; font-weight: 600; font-size: 0.88rem; transition: all 0.2s; display: flex; align-items: center; justify-content: center; gap: 8px; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25);" onmouseover="this.style.background='#3f3f46';" onmouseout="this.style.background='#27272a';">
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#f87171" stroke-width="2" style="flex-shrink:0;"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>
                        <span style="white-space: nowrap;">ملف PDF</span>
                    </button>

                    <button type="button" id="dent-export-img-btn" style="width: 100%; height: 48px; background: #27272a; color: #ffffff; border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 12px; cursor: pointer; font-family: inherit; font-weight: 600; font-size: 0.88rem; transition: all 0.2s; display: ${totalPages === 1 ? 'flex' : 'none'}; align-items: center; justify-content: center; gap: 8px; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25);" onmouseover="this.style.background='#3f3f46';" onmouseout="this.style.background='#27272a';">
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="flex-shrink:0;"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
                        <span style="white-space: nowrap;">نسخ كصورة</span>
                    </button>
                </div>
                <div id="dent-export-hint-text" style="font-size: 0.74rem; color: #94a3b8; text-align: center; margin: ${totalPages === 1 ? '4px 0 14px 0' : '0 0 12px 0'}; display: ${totalPages === 1 ? 'block' : 'none'};">${totalPages === 1 ? 'اختر ملف PDF للإرسال أو نسخ كصورة للصق الفوري في واتساب وتيليجرام' : ''}</div>

                <div style="display: flex; justify-content: flex-end; margin-top: 10px;">
                    <button type="button" onclick="closeQuizExportModal()" style="padding: 7px 16px; background: #27272a; border: 1px solid rgba(255,255,255,0.1); color: #a1a1aa; border-radius: 8px; cursor: pointer; font-family: inherit; font-size: 0.82rem; font-weight: 500; transition: all 0.2s;" onmouseover="this.style.background='rgba(255,255,255,0.12)'; this.style.color='#fff';" onmouseout="this.style.background='rgba(255,255,255,0.08)'; this.style.color='#a1a1aa';">إلغاء</button>
                </div>
            </div>
        `;

        document.body.appendChild(modal);

        const expToggle = document.getElementById('dent-export-inc-exp');
        if (expToggle) {
            expToggle.addEventListener('change', () => {
                const freshPages = calculateSmartPages(questions, expToggle.checked);
                const sumEl = document.getElementById('dent-export-page-summary');
                if (sumEl) sumEl.innerText = getSummaryText(freshPages);
                const gridEl = document.getElementById('dent-export-buttons-grid');
                const imgBtnEl = document.getElementById('dent-export-img-btn');
                const hintEl = document.getElementById('dent-export-hint-text');
                const isSingle = (freshPages.length === 1);
                if (gridEl) gridEl.style.gridTemplateColumns = isSingle ? '1fr 1fr' : '1fr';
                if (imgBtnEl) imgBtnEl.style.display = isSingle ? 'flex' : 'none';
                if (hintEl) {
                    hintEl.style.display = isSingle ? 'block' : 'none';
                    hintEl.style.margin = isSingle ? '4px 0 14px 0' : '0 0 12px 0';
                    hintEl.innerText = isSingle
                        ? 'اختر ملف PDF للإرسال أو نسخ كصورة للصق الفوري في واتساب وتيليجرام'
                        : '';
                }
            });
        }

        document.getElementById('dent-export-pdf-btn').addEventListener('click', function() {
            const incExp = !!document.getElementById('dent-export-inc-exp')?.checked;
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
            executeSaveQuizAsPdf(currentExportQuizData, incExp, this, targetTab);
        });

        document.getElementById('dent-export-img-btn').addEventListener('click', function() {
            const incExp = !!document.getElementById('dent-export-inc-exp')?.checked;
            executeSaveQuizAsImage(currentExportQuizData, incExp, this);
        });
    }

    function closeQuizExportModal() {
        const modal = document.getElementById('dent-quiz-export-modal');
        if (modal) modal.remove();
    }

    // Attach to window so inline onclick handlers and parent callers function properly
    window.openQuizExportModal = openQuizExportModal;
    window.closeQuizExportModal = closeQuizExportModal;
    window.generateExamBookletHtml = generateExamBookletHtml;
    window.calculateSmartPages = calculateSmartPages;
    window.DENT_QUIZ_EXPORT_CSS = DENT_QUIZ_EXPORT_CSS;

    async function executeSaveQuizAsPdf(quizData, includeExplanations, btn, targetTab = null) {
        const origHtml = btn ? btn.innerHTML : '';
        const imgBtn = document.getElementById('dent-export-img-btn');
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation: dentSpin 0.8s linear infinite; flex-shrink: 0;"><circle cx="12" cy="12" r="10" stroke-opacity="0.25"></circle><path d="M12 2a10 10 0 0 1 10 10"></path></svg>
                <span style="white-space: nowrap;">جاري إنشاء PDF...</span>
            `;
        }
        if (imgBtn) imgBtn.disabled = true;

        let sandbox = null;
        try {
            const jsPdfPromise = loadJsPdf();
            const htmlToImage = await loadHtmlToImage();

            const { pagesJoinedHtml } = generateExamBookletHtml(quizData, includeExplanations);

            const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
                             (window.matchMedia && window.matchMedia('(max-width: 768px)').matches);
            const pdfPixelRatio = isMobile ? 1.3 : 1.5;

            // Mount isolated sandbox in DOM with fixed viewport lock
            sandbox = document.createElement('div');
            sandbox.id = 'dent-quiz-render-sandbox';
            sandbox.style.cssText = 'position: fixed; top: 0; left: -9999px; width: 794px; min-width: 794px; max-width: 794px; overflow: hidden; background: #0b0b0e; z-index: -9999; pointer-events: none; opacity: 1; -webkit-text-size-adjust: 100%; text-size-adjust: 100%;';
            const sandboxCss = DENT_QUIZ_EXPORT_CSS.replace(/(^|[\s,{}])html\s*,\s*body(?=[\s,{:]|$)/gi, '$1#dent-quiz-render-sandbox').replace(/(^|[\s,{}])body(?=[\s,{:]|$)/gi, '$1#dent-quiz-render-sandbox');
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

            closeQuizExportModal();
            await deliverQuizFile(file, pdfBlob, fileName, 'pdf', false, targetTab);

        } catch (err) {
            console.error('Quiz PDF export error:', err);
            if (targetTab && !targetTab.closed) {
                try { targetTab.close(); } catch(e) {}
            }
            alert('حدث خطأ أثناء إنشاء ملف الـ PDF: ' + (err.message || err));
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = origHtml;
            }
            if (imgBtn) imgBtn.disabled = false;
        } finally {
            if (sandbox && sandbox.parentNode) sandbox.remove();
        }
    }

    async function executeSaveQuizAsImage(quizData, includeExplanations, btn) {
        const origHtml = btn ? btn.innerHTML : '';
        const pdfBtn = document.getElementById('dent-export-pdf-btn');
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation: dentSpin 0.8s linear infinite; flex-shrink: 0;"><circle cx="12" cy="12" r="10" stroke-opacity="0.25"></circle><path d="M12 2a10 10 0 0 1 10 10"></path></svg>
                <span style="white-space: nowrap;">جاري النسخ...</span>
            `;
        }
        if (pdfBtn) pdfBtn.disabled = true;

        let sandbox = null;
        try {
            const htmlToImage = await loadHtmlToImage();
            const { pagesJoinedHtml } = generateExamBookletHtml(quizData, includeExplanations);

            const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
                             (window.matchMedia && window.matchMedia('(max-width: 768px)').matches);

            sandbox = document.createElement('div');
            sandbox.id = 'dent-quiz-render-sandbox';
            sandbox.style.cssText = 'position: fixed; top: 0; left: -9999px; width: 794px; min-width: 794px; max-width: 794px; overflow: hidden; background: #0b0b0e; z-index: -9999; pointer-events: none; opacity: 1; -webkit-text-size-adjust: 100%; text-size-adjust: 100%;';
            const sandboxCss = DENT_QUIZ_EXPORT_CSS.replace(/(^|[\s,{}])html\s*,\s*body(?=[\s,{:]|$)/gi, '$1#dent-quiz-render-sandbox').replace(/(^|[\s,{}])body(?=[\s,{:]|$)/gi, '$1#dent-quiz-render-sandbox');
            sandbox.innerHTML = `<style>${sandboxCss}</style><div id="dent-quiz-capture-wrapper" style="display:flex; flex-direction:column; gap:12px; background:#0b0b0e; width:794px;">${pagesJoinedHtml}</div>`;
            document.body.appendChild(sandbox);

            if (document.fonts && document.fonts.ready) {
                await document.fonts.ready;
            }
            await new Promise(r => setTimeout(r, 60));

            const captureTarget = sandbox.querySelector('#dent-quiz-capture-wrapper') || sandbox.querySelector('.a4-page-sheet');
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

            closeQuizExportModal();

            // 1. Direct copy to system clipboard (desktop priority)
            let copiedToClipboard = false;
            if (!isMobile && navigator.clipboard && window.ClipboardItem) {
                try {
                    await navigator.clipboard.write([
                        new ClipboardItem({ 'image/png': blob })
                    ]);
                    copiedToClipboard = true;
                } catch (clipErr) {
                    console.warn('Direct clipboard write failed:', clipErr);
                }
            }

            // 2. Deliver file (uses Web Share on mobile, download on desktop if copy not supported)
            await deliverQuizFile(file, blob, fileName, 'png', copiedToClipboard);

        } catch (err) {
            console.error('Quiz image export error:', err);
            alert('حدث خطأ أثناء نسخ صورة الاختبار: ' + (err.message || err));
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = origHtml;
            }
            if (pdfBtn) pdfBtn.disabled = false;
        } finally {
            if (sandbox && sandbox.parentNode) sandbox.remove();
        }
    }

    async function deliverQuizFile(file, blob, fileName, fileType, copiedToClipboard = false, targetTab = null) {
        const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
                         (window.matchMedia && window.matchMedia('(max-width: 768px)').matches && 'ontouchstart' in window);

        const blobUrl = URL.createObjectURL(blob);

        if (fileType === 'pdf') {
            let openedSuccessfully = false;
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
        showQuizExportToast(file, blob, fileName, fileType, blobUrl, copiedToClipboard);

        // Keep blobUrl valid for at least 30 minutes so user can read/print/download from the new tab
        setTimeout(() => URL.revokeObjectURL(blobUrl), 30 * 60 * 1000);
    }


    function showQuizExportToast(file, blob, fileName, fileType, blobUrl, copiedToClipboard = false) {
        let old = document.getElementById('dent-quiz-toast');
        if (old) old.remove();

        const canShareNative = !!(navigator.canShare && navigator.canShare({ files: [file] }));
        const canCopyImage = (fileType === 'png' && navigator.clipboard && window.ClipboardItem);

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
            mainTitle = 'تم فتح ملف PDF في صفحة جديدة';
            subText = '';
        }

        const toast = document.createElement('div');
        toast.id = 'dent-quiz-toast';
        toast.style.cssText = 'position: fixed; bottom: 22px; left: 50%; transform: translateX(-50%); z-index: 9999999; background: rgba(24, 24, 24, 0.72); backdrop-filter: var(--dent-backdrop-blur, blur(12px)); -webkit-backdrop-filter: var(--dent-backdrop-blur, blur(12px)); border: 1px solid var(--dent-border-hover, rgba(255, 255, 255, 0.14)); border-radius: 10px; padding: 8px 12px; box-shadow: var(--dent-shadow-card, 0 8px 24px rgba(0, 0, 0, 0.45)); color: var(--dent-text-primary, #f4f4f5); font-family: "Outfit", "Noto Kufi Arabic", sans-serif; direction: rtl; display: flex; align-items: center; justify-content: space-between; gap: 12px; max-width: min(540px, calc(100vw - 20px)); width: max-content; box-sizing: border-box; opacity: 1; transition: opacity 0.25s ease, transform 0.25s ease;';

        toast.innerHTML = `
            <style>
                #dent-quiz-toast .dent-toast-btn {
                    padding: 5px 10px;
                    background: var(--dent-bg-pill, rgba(255, 255, 255, 0.06));
                    border: 1px solid var(--dent-border-card, rgba(255, 255, 255, 0.08));
                    color: var(--dent-text-secondary, #a1a1aa);
                    text-decoration: none;
                    border-radius: 8px;
                    font-family: inherit;
                    font-size: 0.74rem;
                    font-weight: 500;
                    display: inline-flex;
                    align-items: center;
                    gap: 4px;
                    cursor: pointer;
                    transition: all 0.2s ease;
                    white-space: nowrap;
                    line-height: 1.3;
                    box-sizing: border-box;
                }
                #dent-quiz-toast .dent-toast-btn:hover {
                    background: var(--dent-bg-pill-hover, rgba(255, 255, 255, 0.12));
                    border-color: var(--dent-border-hover, rgba(255, 255, 255, 0.18));
                    color: var(--dent-text-light, #ffffff);
                }
                #dent-quiz-toast .dent-toast-actions {
                    display: flex;
                    align-items: center;
                    gap: 6px;
                    flex-shrink: 0;
                }
                @media (max-width: 500px) {
                    #dent-quiz-toast {
                        bottom: 16px !important;
                        padding: 7px 10px !important;
                        gap: 8px !important;
                        max-width: calc(100vw - 16px) !important;
                        border-radius: 9px !important;
                    }
                    #dent-quiz-toast .dent-toast-subtext {
                        display: none !important;
                    }
                    #dent-quiz-toast .dent-toast-title {
                        font-size: 0.78rem !important;
                    }
                    #dent-quiz-toast .dent-toast-btn {
                        padding: 4px 8px !important;
                        font-size: 0.71rem !important;
                        gap: 3px !important;
                        border-radius: 7px !important;
                    }
                    #dent-quiz-toast .dent-toast-actions {
                        gap: 5px !important;
                    }
                }
                @media (max-width: 360px) {
                    #dent-quiz-toast {
                        padding: 6px 9px !important;
                        gap: 6px !important;
                    }
                    #dent-quiz-toast .dent-toast-btn {
                        padding: 3px 6px !important;
                        font-size: 0.68rem !important;
                    }
                }
            </style>
            <div onclick="document.getElementById('dent-quiz-toast')?.remove()" style="display: flex; align-items: center; gap: 7px; min-width: 0; flex-shrink: 0; cursor: pointer;" title="إغلاق التنبيه">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--dent-accent-success, #10b981)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0;"><polyline points="20 6 9 17 4 12"></polyline></svg>
                <span class="dent-toast-title" style="font-weight: 600; font-size: 0.82rem; color: var(--dent-text-primary, #f4f4f5); white-space: nowrap;">${mainTitle}</span>
                ${subText ? `<span class="dent-toast-subtext" style="font-size: 0.72rem; color: var(--dent-text-muted, #71717a); white-space: nowrap;">${subText}</span>` : ''}
            </div>
            <div class="dent-toast-actions">
                ${canShareNative ? `
                    <button id="dent-quiz-toast-share-btn" type="button" class="dent-toast-btn" title="مشاركة">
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
                <button id="dent-quiz-toast-copy-link-btn" type="button" class="dent-toast-btn" title="نسخ رابط الاختبار المباشر (قصير وأنيق)">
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

        const toastQid = currentExportQuizData?.id || (currentActiveQuiz && currentActiveQuiz.id) || '';
        const toastShortUrl = toastQid ? getQuizShortUrl(toastQid) : '';

        const toastCopyBtn = document.getElementById('dent-quiz-toast-copy-link-btn');
        if (toastCopyBtn) {
            toastCopyBtn.onclick = () => {
                if (toastQid) {
                    copyQuizShareLink(toastQid, currentExportQuizData?.quiz_name || currentExportQuizData?.title || '');
                }
            };
        }

        if (canShareNative) {
            const shareBtn = document.getElementById('dent-quiz-toast-share-btn');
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
        }, 5000);
    }

    // Expose reload hook and listen to auth change events for instant reactivity
    window.dentReloadQuizBank = function() {
        const isAuth = !!sessionStorage.getItem('dent2025_admin_pass');
        if (!isAuth && Array.isArray(allSavedQuizzes)) {
            allSavedQuizzes = allSavedQuizzes.filter(q => !(q.is_hidden || q.hidden));
            const countSpan = document.getElementById('dent-bank-count');
            if (countSpan) countSpan.innerText = formatArabicQuizzesCount(allSavedQuizzes.length);
            renderBankGrid();
        }
        return loadSavedQuizzesBank();
    };

    window.addEventListener('dent2025:auth-changed', (e) => {
        const isAuth = !!sessionStorage.getItem('dent2025_admin_pass');
        if (!isAuth && Array.isArray(allSavedQuizzes)) {
            allSavedQuizzes = allSavedQuizzes.filter(q => !(q.is_hidden || q.hidden));
            const countSpan = document.getElementById('dent-bank-count');
            if (countSpan) countSpan.innerText = formatArabicQuizzesCount(allSavedQuizzes.length);
            renderBankGrid();
        }
        loadSavedQuizzesBank();
    });

    window.addEventListener('storage', (e) => {
        if (e.key === 'dent2025_admin_pass' || e.key === 'dent2025_permissions') {
            const isAuth = !!sessionStorage.getItem('dent2025_admin_pass');
            if (!isAuth && Array.isArray(allSavedQuizzes)) {
                allSavedQuizzes = allSavedQuizzes.filter(q => !(q.is_hidden || q.hidden));
                const countSpan = document.getElementById('dent-bank-count');
                if (countSpan) countSpan.innerText = formatArabicQuizzesCount(allSavedQuizzes.length);
                renderBankGrid();
            }
            loadSavedQuizzesBank();
        }
    });
})();
