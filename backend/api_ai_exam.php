<?php
/**
 * api_ai_exam.php
 * Handles PDF extraction, Gemini AI Generation, and saving Quizzes.
 * 100% Native to Dent2025 Server.
 */

error_reporting(0);
@ini_set('display_errors', 0);
@ini_set('max_execution_time', 300);
@set_time_limit(300);
@ini_set('memory_limit', '512M');
date_default_timezone_set('Asia/Riyadh');
define('LSCACHE_NO_CACHE', true);
header('Cache-Control: no-cache, no-store, must-revalidate, max-age=0');

require_once 'db_connect.php';
// db_connect.php already handles: Content-Type, CORS, OPTIONS preflight, and $pdo setup

require_once __DIR__ . '/../dent2025_rbac.php';
if (file_exists(__DIR__ . '/../history_helpers.php')) {
    require_once __DIR__ . '/../history_helpers.php';
}

$RAW_INPUT = file_get_contents('php://input');
$JSON_INPUT = json_decode($RAW_INPUT, true) ?: [];
$action = $_GET['action'] ?? ($_POST['action'] ?? ($JSON_INPUT['action'] ?? ''));

$AI_IS_CLI_CRON = (php_sapi_name() === 'cli' && isset($argv) && is_array($argv) && in_array('--cli-cron-sync', $argv, true));
$AI_CLI_FORCE_CRON = ($AI_IS_CLI_CRON && in_array('--force', $argv, true));
if ($AI_IS_CLI_CRON) {
    $action = 'cron_sync';
}

/**
 * Read the admin passkey from request body, POST, GET, or X-Admin-Pass header.
 */
function ai_exam_read_passkey() {
    global $JSON_INPUT;
    if (!empty($JSON_INPUT['password'])) return $JSON_INPUT['password'];
    if (!empty($_POST['password'])) return $_POST['password'];
    if (!empty($_GET['password'])) return $_GET['password'];
    if (!empty($_SERVER['HTTP_X_ADMIN_PASS'])) return $_SERVER['HTTP_X_ADMIN_PASS'];
    return '';
}

$AI_MASTER_ACTIONS = [
    'test_keys', 'gemini_status', 'add_gemini_key', 'edit_gemini_key', 'delete_gemini_key', 
    'get_gemini_keys', 'save_cache_settings', 'clear_cache', 'get_cache_stats',
    'prewarm_cache', 'check_prewarm_job', 'get_prewarm_subjects', 'prewarm_subject', 
    'scan_cache_catalog', 'prewarm_single_file', 'cron_sync', 'migrate_cache_structure',
    'preview_cache_file'
];

function ai_exam_caller_has_any_quiz_perm($pass, $allowedPerms) {
    $info = !empty($pass) ? dent2025_get_passkey_info($pass) : null;
    if (!$info) return false;
    $perms = $info['permissions'] ?? [];
    if (!empty($perms['manage_passwords'])) return true;
    foreach ($allowedPerms as $p) {
        if (!empty($perms[$p])) return true;
    }
    return false;
}

function ai_exam_resolve_quiz_context($quizData, $pdo = null) {
    $spec = strtolower(trim((string)($quizData['specialty'] ?? '')));
    $year = (isset($quizData['year']) && $quizData['year'] !== '') ? intval($quizData['year']) : null;
    $sem = (isset($quizData['semester']) && $quizData['semester'] !== '') ? intval($quizData['semester']) : null;
    $subjectId = (string)($quizData['subject_id'] ?? '');
    if (($spec === '' || $year === null || $sem === null) && $subjectId !== '' && $pdo !== null) {
        try {
            $tableSubs = getAiExamSubjectsTable($pdo);
            $stmt = $pdo->prepare("SELECT specialty, year, semester FROM {$tableSubs} WHERE id = ? LIMIT 1");
            $stmt->execute([$subjectId]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($row) {
                if ($spec === '') $spec = strtolower(trim((string)($row['specialty'] ?? '')));
                if ($year === null && isset($row['year'])) $year = intval($row['year']);
                if ($sem === null && isset($row['semester'])) $sem = intval($row['semester']);
            }
        } catch (Throwable $e) {}
    }
    if ($spec === 'pre-med' && ($year === 0 || $year === 1)) {
        $year = 1;
    }
    return [$spec !== '' ? $spec : null, $year, $sem];
}

function ai_exam_has_quiz_permission($pass, $allowedPerms, $spec = null, $year = null, $sem = null) {
    if (empty($pass)) return false;
    if ($spec === 'pre-med' && ($year === 0 || $year === 1)) {
        $year = 1;
    }
    foreach ($allowedPerms as $p) {
        if (dent2025_check_rbac_permission($pass, $p, $spec, $year, $sem)) {
            return true;
        }
    }
    return false;
}

if (in_array($action, $AI_MASTER_ACTIONS, true)) {
    if (!$AI_IS_CLI_CRON) {
        $ai_pass = ai_exam_read_passkey();
        if (!dent2025_check_rbac_permission($ai_pass, 'manage_passwords')) {
            http_response_code(403);
            header('Content-Type: application/json');
            echo json_encode(['success' => false, 'message' => 'Unauthorized: manage_passwords permission required.']);
            exit;
        }
    }
} elseif ($action === 'delete_quiz') {
    $ai_pass = ai_exam_read_passkey();
    if (!ai_exam_caller_has_any_quiz_perm($ai_pass, ['delete_subject', 'edit_basic_subject', 'edit_core_subject'])) {
        http_response_code(403);
        header('Content-Type: application/json');
        echo json_encode(['success' => false, 'message' => 'Unauthorized: delete_subject or admin permission required.']);
        exit;
    }
} elseif ($action === 'list_trashed_quizzes' || $action === 'restore_quiz') {
    $ai_pass = ai_exam_read_passkey();
    if (!ai_exam_caller_has_any_quiz_perm($ai_pass, ['edit_basic_subject', 'edit_core_subject', 'delete_subject'])) {
        http_response_code(403);
        header('Content-Type: application/json');
        echo json_encode(['success' => false, 'message' => 'Unauthorized: admin or subject leader permission required.']);
        exit;
    }
} elseif ($action === 'purge_quiz' || $action === 'empty_quiz_trash') {
    $ai_pass = ai_exam_read_passkey();
    if (!ai_exam_caller_has_any_quiz_perm($ai_pass, ['delete_subject'])) {
        http_response_code(403);
        header('Content-Type: application/json');
        echo json_encode(['success' => false, 'message' => 'Unauthorized: delete_subject or manage_passwords permission required.']);
        exit;
    }
} elseif ($action === 'rename_quiz') {
    $ai_pass = ai_exam_read_passkey();
    if (!ai_exam_caller_has_any_quiz_perm($ai_pass, ['edit_basic_subject', 'edit_core_subject'])) {
        http_response_code(403);
        header('Content-Type: application/json');
        echo json_encode(['success' => false, 'message' => 'Unauthorized: edit_basic_subject or admin permission required.']);
        exit;
    }
} elseif ($action === 'toggle_hide_quiz' || $action === 'hide_quiz') {
    $ai_pass = ai_exam_read_passkey();
    if (!ai_exam_caller_has_any_quiz_perm($ai_pass, ['edit_basic_subject', 'edit_core_subject'])) {
        http_response_code(403);
        header('Content-Type: application/json');
        echo json_encode(['success' => false, 'message' => 'Unauthorized: edit_basic_subject or admin permission required.']);
        exit;
    }
} elseif ($action === 'save_chapter_order' || $action === 'append_chapter_order' || $action === 'ai_suggest_chapter_order') {
    $ai_pass = ai_exam_read_passkey();
    if (!ai_exam_caller_has_any_quiz_perm($ai_pass, ['edit_basic_subject', 'edit_core_subject'])) {
        http_response_code(403);
        header('Content-Type: application/json');
        echo json_encode(['success' => false, 'message' => 'Unauthorized: edit_basic_subject or admin permission required.']);
        exit;
    }
} elseif ($action === 'save') {
    $ai_pass = ai_exam_read_passkey();
    $ai_info = !empty($ai_pass) ? dent2025_get_passkey_info($ai_pass) : null;
    if (!$ai_info) {
        http_response_code(403);
        header('Content-Type: application/json');
        echo json_encode(['success' => false, 'message' => 'Unauthorized: Admin access required.']);
        exit;
    }
}

/**
 * Check and enforce daily rate limit (3 exams/day per IP) with admin/leader passkey bypass.
 */
function ai_exam_check_daily_rate_limit($maxExamsPerDay = 3) {
    $pass = ai_exam_read_passkey();
    if (!empty($pass)) {
        $info = dent2025_get_passkey_info($pass);
        if ($info !== null) {
            return ['allowed' => true, 'remaining' => 999, 'is_admin' => true];
        }
    }

    $dataDir = __DIR__ . '/gemini_keys_data';
    if (!is_dir($dataDir)) @mkdir($dataDir, 0777, true);
    $limitFile = $dataDir . '/exam_generation_limits.json';

    // Auto-clean legacy file from quizzes_data if it exists so it never appears as a phantom quiz
    $legacyLimitFile = __DIR__ . '/../quizzes_data/exam_generation_limits.json';
    if (file_exists($legacyLimitFile)) {
        @unlink($legacyLimitFile);
    }

    $ip = function_exists('dent2025_get_client_ip') ? dent2025_get_client_ip() : ($_SERVER['REMOTE_ADDR'] ?? 'unknown');

    $ipKey = md5($ip);
    $now = time();
    $window = 86400; // 24 hours

    $data = [];
    if (file_exists($limitFile)) {
        $json = @file_get_contents($limitFile);
        if ($json) $data = json_decode($json, true) ?: [];
    }

    // Cleanup old records
    foreach ($data as $k => $rec) {
        if (!is_array($rec) || ($now - ($rec['start_time'] ?? 0) > $window)) {
            unset($data[$k]);
        }
    }

    $userRec = $data[$ipKey] ?? ['count' => 0, 'start_time' => $now];
    if ($now - ($userRec['start_time'] ?? 0) > $window) {
        $userRec = ['count' => 0, 'start_time' => $now];
    }

    if ($userRec['count'] >= $maxExamsPerDay) {
        return [
            'allowed' => false,
            'remaining' => 0,
            'message' => 'لقد وصلت للحد اليومي لإنشاء الاختبارات (3 اختبارات يومياً). يمكنك المحاولة غداً أو التدرب على الاختبارات الجاهزة في بنك الأسئلة.'
        ];
    }

    $userRec['count']++;
    $data[$ipKey] = $userRec;
    @file_put_contents($limitFile, json_encode($data), LOCK_EX);

    return [
        'allowed' => true,
        'remaining' => max(0, $maxExamsPerDay - $userRec['count'])
    ];
}

// LiteSpeed optimization header
header('X-LiteSpeed-Abort-On-Done: 0');
header('X-LiteSpeed-No-Abort: 1');

function getAiExamSubjectsTable($pdo) {
    return get_dent2025_table($pdo, 'subjects');
}

function getAiExamSubjectLinksTable($pdo) {
    return get_dent2025_table($pdo, 'subject_links');
}


// Primary and fallback Gemini models (proven 200 OK free-tier Flash-Lite models first for high RPD + fast response)
$GEMINI_MODELS = [
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-flash-lite-latest',
    'gemini-3-flash-preview',
    'gemini-3.8-flash'
];

/**
 * Load Gemini API Keys objects from JSON store.
 * Returns array of objects: [ ['id' => '...', 'label' => '...', 'key' => '...'], ... ]
 */
function getGeminiKeyEntries() {
    $dataDir = __DIR__ . '/gemini_keys_data';
    if (!is_dir($dataDir)) {
        @mkdir($dataDir, 0777, true);
    }
    $keysFile = $dataDir . '/gemini_keys.json';
    if (file_exists($keysFile)) {
        $content = file_get_contents($keysFile);
        $entries = json_decode($content, true);
        if (is_array($entries) && !empty($entries)) {
            return $entries;
        }
    }
    
    // Optional environment fallback (keeps real keys out of source control)
    $envKey = trim((string) (getenv('GEMINI_API_KEY') ?: ''));
    if ($envKey !== '') {
        return [[
            'id' => 'gem_env_1',
            'label' => 'Environment Gemini Key',
            'key' => $envKey,
            'created_at' => date('Y-m-d H:i:s')
        ]];
    }
    return [];
}

function saveGeminiKeyEntries($entries) {
    $dataDir = __DIR__ . '/gemini_keys_data';
    if (!is_dir($dataDir)) {
        @mkdir($dataDir, 0775, true);
    }
    $keysFile = $dataDir . '/gemini_keys.json';
    $encoded = json_encode(array_values($entries), JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
    if ($encoded === false) return false;
    $res = @file_put_contents($keysFile, $encoded, LOCK_EX);
    return ($res !== false);
}

function getGeminiRawApiKeys() {
    $entries = getGeminiKeyEntries();
    $rawKeys = [];
    foreach ($entries as $e) {
        if (!empty($e['key']) && is_string($e['key'])) {
            $rawKeys[] = trim($e['key']);
        }
    }
    return $rawKeys;
}

$API_KEYS = getGeminiRawApiKeys();

// --- HELPER FUNCTION: CLEAN AND CONDENSE EXTRACTED TEXT ---
function cleanAndCondenseExtractedText($rawText, $maxChars = 800000) {
    if (empty($rawText)) return '';

    // Normalize line breaks and page-feed markers
    $text = str_replace(["\r\n", "\r"], "\n", $rawText);
    $text = str_replace("\f", "\n\n", $text);

    // Remove common PDF/slide footer/header noise (e.g., "Page 1 of 50", slide copyright lines)
    $text = preg_replace('/^(Page\s+\d+\s+(of\s+\d+)?|\d+\s*\/\s*\d+|Copyright\s+.*|All\s+rights\s+reserved.*)$/mi', '', $text);

    // Remove repeated non-alphanumeric separator lines (e.g. "--------------------", "================")
    $text = preg_replace('/^[\s\-_=\*\.]{4,}$/m', '', $text);

    // Collapse 3+ consecutive newlines into 2
    $text = preg_replace('/\n{3,}/', "\n\n", $text);

    // Collapse multiple spaces/tabs into single space
    $text = preg_replace('/[ \t]{2,}/', ' ', $text);

    $text = trim($text);

    if (mb_strlen($text) > $maxChars) {
        $text = mb_substr($text, 0, $maxChars);
    }

    return $text;
}

/**
 * Returns false for video/audio/archive/image binaries that must never be
 * text-extracted or uploaded to Gemini File API as PDFs.
 */
function isCacheableDocumentFile($fileName) {
    $name = strtolower(trim((string)$fileName));
    if ($name === '') return true;
    $ext = pathinfo($name, PATHINFO_EXTENSION);
    if ($ext === '') return true; // Native Google Docs / Slides / Sheets have no extension
    static $nonDocExts = [
        'mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'flv', 'wmv', '3gp', 'mpeg', 'mpg',
        'mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'wma',
        'zip', 'rar', '7z', 'tar', 'gz', 'tgz',
        'exe', 'dmg', 'iso', 'apk', 'msi', 'bin'
    ];
    return !in_array($ext, $nonDocExts, true);
}

/**
 * Resolves a system or bundled PDF CLI binary (pdftotext, pdfinfo).
 */
function resolvePdfToolPath($toolName) {
    static $cache = [];
    if (array_key_exists($toolName, $cache)) return $cache[$toolName];
    $clean = preg_replace('/[^a-zA-Z0-9_-]/', '', $toolName);
    $candidates = [
        __DIR__ . '/bin/' . $clean,
        '/usr/bin/' . $clean,
        '/usr/local/bin/' . $clean
    ];
    foreach ($candidates as $cand) {
        if (file_exists($cand) && @is_executable($cand)) {
            $cache[$toolName] = $cand;
            return $cand;
        }
    }
    if (function_exists('shell_exec')) {
        $which = trim((string)@shell_exec('command -v ' . escapeshellarg($clean) . ' 2>/dev/null'));
        if ($which !== '' && file_exists($which) && @is_executable($which)) {
            $cache[$toolName] = $which;
            return $which;
        }
    }
    $cache[$toolName] = null;
    return null;
}

if (!defined('AI_CACHE_QUALITY_VERSION')) {
    define('AI_CACHE_QUALITY_VERSION', 2);
}

/**
 * Returns true if the filename is a legacy binary PowerPoint (.ppt, OLE2)
 * which neither Poppler nor Gemini File API can read directly.
 */
function isLegacyBinaryPowerPointName($fileName) {
    $ext = strtolower(pathinfo(trim((string)$fileName), PATHINFO_EXTENSION));
    return $ext === 'ppt';
}

/**
 * Returns true when cache metadata refers to a PDF (or extensionless Google
 * Doc/Slides exported as PDF) rather than an Office OpenXML archive (.pptx/.docx/.xlsx).
 */
function isPdfCacheMeta($meta = []) {
    if (!is_array($meta)) return true;
    $extractor = strtolower(trim((string)($meta['extractor'] ?? '')));
    if (in_array($extractor, ['office_zip_pptx', 'office_zip_docx', 'office_zip_xlsx'], true)) {
        return false;
    }
    if (in_array($extractor, ['pdftotext', 'php_stream', 'gemini_scanned'], true)) {
        return true;
    }
    $ext = strtolower(pathinfo(trim((string)($meta['file_name'] ?? '')), PATHINFO_EXTENSION));
    if (in_array($ext, ['pptx', 'docx', 'xlsx', 'ppt'], true)) {
        return false;
    }
    return true;
}

/**
 * Evaluates extracted/cached text quality to catch empty, truncated, legacy
 * placeholder, half-scanned PDFs, or PDF-stream binary-garbage extractions.
 */
function assessCachedTextQuality($content, $meta = []) {
    $raw = (string)$content;
    $trimmed = trim($raw);
    $charCount = function_exists('mb_strlen') ? mb_strlen($trimmed, 'UTF-8') : strlen($trimmed);

    $pagesTotal = isset($meta['pages_total']) && $meta['pages_total'] !== null && $meta['pages_total'] !== ''
        ? intval($meta['pages_total']) : null;
    $pagesWithText = isset($meta['pages_with_text']) && $meta['pages_with_text'] !== null && $meta['pages_with_text'] !== ''
        ? intval($meta['pages_with_text']) : null;

    $maxEmptyRun = 0;
    if (strpos($raw, "\f") !== false) {
        $chunks = explode("\f", $raw);
        if (count($chunks) > 1 && trim(end($chunks)) === '') {
            array_pop($chunks);
        }
        $nonEmpty = 0;
        $curEmptyRun = 0;
        foreach ($chunks as $ch) {
            $cleanCh = preg_replace('/\bScanned\s+(?:by|with)\s+(?:CamScanner|Adobe\s*Scan|Genius\s*Scan|Microsoft\s*Lens|Tiny\s*Scanner)\b/i', ' ', $ch);
            $cleanCh = preg_replace('/^(Page\s+\d+\s+(of\s+\d+)?|\d+\s*\/\s*\d+)$/mi', '', $cleanCh);
            if (strlen(trim($cleanCh)) >= 15) {
                $nonEmpty++;
                $curEmptyRun = 0;
            } else {
                $curEmptyRun++;
                if ($curEmptyRun > $maxEmptyRun) $maxEmptyRun = $curEmptyRun;
            }
        }
        if ($pagesWithText === null) {
            $pagesWithText = $nonEmpty;
        }
    }

    if (strpos($trimmed, '[DOCUMENT_TYPE: SCANNED_PDF_IMAGE_BASED]') === 0) {
        return [
            'health_status' => 'scanned_pdf',
            'reason' => 'مستند مصوّر مرفوع للمعالجة الذكية via Gemini File API',
            'word_count' => 0,
            'char_count' => $charCount,
            'pages_total' => $pagesTotal,
            'pages_with_text' => $pagesWithText,
            'max_empty_run' => $maxEmptyRun
        ];
    }

    if (strpos($trimmed, '[DOCUMENT_TYPE: SCANNED_PDF_OR_DOC]') === 0) {
        return [
            'health_status' => 'broken_corrupt',
            'reason' => 'علامة تخزين قديمة غير مستخرجة — يحتاج إعادة استخراج',
            'word_count' => 0,
            'char_count' => $charCount,
            'pages_total' => $pagesTotal,
            'pages_with_text' => $pagesWithText,
            'max_empty_run' => $maxEmptyRun
        ];
    }

    if ($charCount <= 150 || strlen($trimmed) <= 150) {
        return [
            'health_status' => 'broken_empty',
            'reason' => 'النص المستخرج فارغ أو أقل من 150 حرفاً',
            'word_count' => 0,
            'char_count' => $charCount,
            'pages_total' => $pagesTotal,
            'pages_with_text' => $pagesWithText,
            'max_empty_run' => $maxEmptyRun
        ];
    }

    $sample = (strlen($trimmed) > 200000)
        ? (function_exists('mb_substr') ? mb_substr($trimmed, 0, 100000, 'UTF-8') : substr($trimmed, 0, 100000))
        : $trimmed;
    // Strip ubiquitous scanner app footers so CamScanner-stamped image PDFs aren't mistaken for text PDFs
    $sampleForWords = preg_replace('/\bScanned\s+(?:by|with)\s+(?:CamScanner|Adobe\s*Scan|Genius\s*Scan|Microsoft\s*Lens|Tiny\s*Scanner)\b/i', ' ', $sample);
    $wordMatches = [];
    $pmOk = @preg_match_all('/[A-Za-z\x{0600}-\x{06FF}\x{0750}-\x{077F}\x{FB50}-\x{FDFF}\x{FE70}-\x{FEFF}]{2,}/u', $sampleForWords, $wordMatches);
    if ($pmOk === false) {
        $asciiSample = @iconv('UTF-8', 'UTF-8//IGNORE', $sampleForWords) ?: $sampleForWords;
        @preg_match_all('/[A-Za-z\x{0600}-\x{06FF}]{2,}/u', $asciiSample, $wordMatches);
    }
    $sampleWordCount = count($wordMatches[0] ?? []);
    $sampleByteLen = max(1, strlen($sample));
    $wordCount = (strlen($trimmed) > $sampleByteLen)
        ? intval(round($sampleWordCount * (strlen($trimmed) / $sampleByteLen)))
        : $sampleWordCount;

    $wordCharLen = 0;
    foreach (($wordMatches[0] ?? []) as $w) {
        $wordCharLen += strlen($w);
    }
    $wordDensity = $wordCharLen / $sampleByteLen;

    // Detect PDF font/CMap/PostScript/binary stream artifacts
    $garbageSignatures = [
        'begincodespacerange',
        'endcodespacerange',
        'microsoft.com/Typography',
        'VeriSign Trust Network',
        'begincmap',
        'endcmap'
    ];
    foreach ($garbageSignatures as $sig) {
        if (stripos($trimmed, $sig) !== false) {
            return [
                'health_status' => 'broken_corrupt',
                'reason' => 'يحتوي بيانات خطوط/ترميز PDF ثنائية بدلاً من النص الصافي',
                'word_count' => $wordCount,
                'char_count' => $charCount,
                'pages_total' => $pagesTotal,
                'pages_with_text' => $pagesWithText,
                'max_empty_run' => $maxEmptyRun
            ];
        }
    }

    // Detect repeated-character binary mask floods (e.g., !!!!!!!! or 77777777)
    $repChars = 0;
    if (@preg_match_all('/(.)\1{9,}/u', $sample, $repMatches)) {
        foreach ($repMatches[0] as $rm) {
            $repChars += strlen($rm);
        }
    }
    if ($repChars >= ($sampleByteLen * 0.10)) {
        return [
            'health_status' => 'broken_corrupt',
            'reason' => 'يحتوي رموزاً متكررة من تيارات الصور الثنائية بدلاً من نص المحاضرة',
            'word_count' => $wordCount,
            'char_count' => $charCount,
            'pages_total' => $pagesTotal,
            'pages_with_text' => $pagesWithText,
            'max_empty_run' => $maxEmptyRun
        ];
    }

    if ($wordCount < 35 || ($charCount > 1000 && $wordDensity < 0.22)) {
        return [
            'health_status' => 'broken_corrupt',
            'reason' => "نسبة الكلمات الحقيقية منخفضة جداً ({$wordCount} كلمة)",
            'word_count' => $wordCount,
            'char_count' => $charCount,
            'pages_total' => $pagesTotal,
            'pages_with_text' => $pagesWithText,
            'max_empty_run' => $maxEmptyRun
        ];
    }

    $isPdfDoc = isPdfCacheMeta($meta);
    $minWordsPerPage = $isPdfDoc ? 12 : 6;
    $minPageCoverage = $isPdfDoc ? 0.75 : 0.45;
    $minPagesForCoverage = $isPdfDoc ? 4 : 5;

    if ($pagesTotal !== null && $pagesTotal >= 3 && $wordCount < ($pagesTotal * $minWordsPerPage)) {
        return [
            'health_status' => 'partial_warning',
            'reason' => "محتوى نصي قليل جداً مقارنة بعدد الصفحات ({$wordCount} كلمة في {$pagesTotal} صفحة — سيتم إرسال الملف كاملاً لـ Gemini)",
            'word_count' => $wordCount,
            'char_count' => $charCount,
            'pages_total' => $pagesTotal,
            'pages_with_text' => $pagesWithText,
            'max_empty_run' => $maxEmptyRun
        ];
    }

    if ($pagesTotal !== null && $pagesTotal >= $minPagesForCoverage && $pagesWithText !== null && ($pagesWithText / $pagesTotal) < $minPageCoverage) {
        return [
            'health_status' => 'partial_warning',
            'reason' => "تم استخراج نص من {$pagesWithText} من أصل {$pagesTotal} صفحة فقط — مستند مصوّر جزئياً يحتاج إرسال PDF كاملاً",
            'word_count' => $wordCount,
            'char_count' => $charCount,
            'pages_total' => $pagesTotal,
            'pages_with_text' => $pagesWithText,
            'max_empty_run' => $maxEmptyRun
        ];
    }

    if ($isPdfDoc && $pagesTotal !== null && $pagesTotal >= 5 && $maxEmptyRun >= 3) {
        return [
            'health_status' => 'partial_warning',
            'reason' => "يوجد {$maxEmptyRun} صفحات متتالية بدون نص مستخرج — جزء من الملف مصوّر ويحتاج إرسال PDF كاملاً",
            'word_count' => $wordCount,
            'char_count' => $charCount,
            'pages_total' => $pagesTotal,
            'pages_with_text' => $pagesWithText,
            'max_empty_run' => $maxEmptyRun
        ];
    }

    return [
        'health_status' => 'healthy',
        'reason' => 'نص سليم ومكتمل',
        'word_count' => $wordCount,
        'char_count' => $charCount,
        'pages_total' => $pagesTotal,
        'pages_with_text' => $pagesWithText,
        'max_empty_run' => $maxEmptyRun
    ];
}

/**
 * Extracts full UTF-8 text and exact page counts from a PDF using Poppler (pdftotext + pdfinfo).
 */
function extractTextWithPopplerPdfToText($pdfPath, $maxChars = 800000) {
    $pdftotext = resolvePdfToolPath('pdftotext');
    if (!$pdftotext || !file_exists($pdfPath)) {
        return ['text' => '', 'pages_total' => null, 'pages_with_text' => null, 'extractor' => null];
    }

    $pagesTotal = null;
    $pdfinfo = resolvePdfToolPath('pdfinfo');
    if ($pdfinfo) {
        $infoOut = [];
        @exec(escapeshellarg($pdfinfo) . ' ' . escapeshellarg($pdfPath) . ' 2>/dev/null', $infoOut);
        foreach ($infoOut as $line) {
            if (preg_match('/^Pages:\s+(\d+)/i', trim($line), $pm)) {
                $pagesTotal = intval($pm[1]);
                break;
            }
        }
    }

    $tempTxt = sys_get_temp_dir() . '/' . uniqid('poppler_') . '.txt';
    $cmd = escapeshellarg($pdftotext) . ' -enc UTF-8 ' . escapeshellarg($pdfPath) . ' ' . escapeshellarg($tempTxt) . ' 2>/dev/null';
    @exec($cmd, $dummy, $rc);

    $text = '';
    $pagesWithText = null;
    if (file_exists($tempTxt)) {
        $raw = @file_get_contents($tempTxt);
        @unlink($tempTxt);
        if (is_string($raw) && strlen(trim($raw)) > 0) {
            $chunks = explode("\f", $raw);
            if (count($chunks) > 1 && trim(end($chunks)) === '') {
                array_pop($chunks);
            }
            $nonEmpty = 0;
            foreach ($chunks as $ch) {
                $cleanCh = preg_replace('/\bScanned\s+(?:by|with)\s+(?:CamScanner|Adobe\s*Scan|Genius\s*Scan|Microsoft\s*Lens|Tiny\s*Scanner)\b/i', ' ', $ch);
                $cleanCh = preg_replace('/^(Page\s+\d+\s+(of\s+\d+)?|\d+\s*\/\s*\d+)$/mi', '', $cleanCh);
                if (strlen(trim($cleanCh)) >= 15) $nonEmpty++;
            }
            $pagesWithText = $nonEmpty;
            $text = $raw;
            if ((function_exists('mb_strlen') ? mb_strlen($text, 'UTF-8') : strlen($text)) > $maxChars) {
                $text = function_exists('mb_substr') ? mb_substr($text, 0, $maxChars, 'UTF-8') : substr($text, 0, $maxChars);
            }
        }
    }

    return [
        'text' => trim($text),
        'pages_total' => $pagesTotal,
        'pages_with_text' => $pagesWithText,
        'extractor' => 'pdftotext'
    ];
}

/**
 * Extracts cleanly spaced text from Office OpenXML archives (.pptx, .docx, .xlsx).
 */
function extractTextFromOfficeZip($filePath, $maxChars = 800000) {
    if (!class_exists('ZipArchive') || !file_exists($filePath)) {
        return ['text' => '', 'pages_total' => null, 'pages_with_text' => null, 'extractor' => null];
    }
    $zip = new ZipArchive();
    if ($zip->open($filePath) !== true) {
        return ['text' => '', 'pages_total' => null, 'pages_with_text' => null, 'extractor' => null];
    }

    $pptxSlides = [];
    $docxParts = [];
    $xlsxParts = [];

    for ($i = 0; $i < $zip->numFiles; $i++) {
        $name = $zip->getNameIndex($i);
        if (preg_match('#^ppt/slides/slide(\d+)\.xml$#i', $name, $m)) {
            $pptxSlides[intval($m[1])] = $i;
        } elseif ($name === 'word/document.xml' || strpos($name, 'word/text/') === 0) {
            $docxParts[] = $i;
        } elseif ($name === 'xl/sharedStrings.xml' || preg_match('#^xl/worksheets/sheet\d+\.xml$#i', $name)) {
            $xlsxParts[] = $i;
        }
    }

    $textOut = '';
    $pagesTotal = null;
    $pagesWithText = null;
    $extractor = null;

    if (!empty($pptxSlides)) {
        ksort($pptxSlides, SORT_NUMERIC);
        $pagesTotal = count($pptxSlides);
        $pagesWithText = 0;
        $slideTexts = [];
        foreach ($pptxSlides as $idx) {
            $xml = $zip->getFromIndex($idx);
            if ($xml === false) continue;
            $xml = str_replace(['</a:p>', '<a:br/>', '</p:sp>'], "\n", $xml);
            $xml = str_replace(['</a:t>', '</t>'], ' ', $xml);
            $plain = html_entity_decode(strip_tags($xml), ENT_QUOTES | ENT_XML1, 'UTF-8');
            $plain = preg_replace('/[ \t]+/', ' ', $plain);
            $plain = preg_replace('/\n{3,}/', "\n\n", trim($plain));
            if (strlen($plain) >= 10) {
                $pagesWithText++;
            }
            $slideTexts[] = $plain;
        }
        $textOut = implode("\f", $slideTexts);
        $extractor = 'office_zip_pptx';
    } elseif (!empty($docxParts)) {
        $chunks = [];
        foreach ($docxParts as $idx) {
            $xml = $zip->getFromIndex($idx);
            if ($xml === false) continue;
            $xml = str_replace(['</w:p>', '<w:br/>', '</w:tr>'], "\n", $xml);
            $xml = str_replace(['</w:t>', '</w:tc>'], ' ', $xml);
            $plain = html_entity_decode(strip_tags($xml), ENT_QUOTES | ENT_XML1, 'UTF-8');
            $plain = preg_replace('/[ \t]+/', ' ', $plain);
            $chunks[] = trim($plain);
        }
        $textOut = implode("\n\n", array_filter($chunks));
        $extractor = 'office_zip_docx';
    } elseif (!empty($xlsxParts)) {
        $chunks = [];
        foreach ($xlsxParts as $idx) {
            $xml = $zip->getFromIndex($idx);
            if ($xml === false) continue;
            $xml = str_replace(['</si>', '</row>', '</t>', '</c>'], ["\n", "\n", ' ', ' '], $xml);
            $plain = html_entity_decode(strip_tags($xml), ENT_QUOTES | ENT_XML1, 'UTF-8');
            $plain = preg_replace('/[ \t]+/', ' ', $plain);
            $chunks[] = trim($plain);
        }
        $textOut = implode("\n\n", array_filter($chunks));
        $extractor = 'office_zip_xlsx';
    }

    $zip->close();
    $textOut = trim($textOut);
    if ((function_exists('mb_strlen') ? mb_strlen($textOut, 'UTF-8') : strlen($textOut)) > $maxChars) {
        $textOut = function_exists('mb_substr') ? mb_substr($textOut, 0, $maxChars, 'UTF-8') : substr($textOut, 0, $maxChars);
    }

    return [
        'text' => $textOut,
        'pages_total' => $pagesTotal,
        'pages_with_text' => $pagesWithText,
        'extractor' => $extractor
    ];
}

/**
 * Pure-PHP fallback PDF text-operator extractor (strictly Tj/TJ operators;
 * never dumps binary image/font/CMap streams).
 */
function extractTextFromPdfStreamFile($filePath, $maxChars = 800000) {
    if (!file_exists($filePath) || filesize($filePath) < 50) {
        return '';
    }

    $handle = @fopen($filePath, 'rb');
    if (!$handle) return '';

    $extracted = '';
    $buffer = '';
    $totalExtractedLen = 0;

    while (!feof($handle) && $totalExtractedLen < $maxChars) {
        $chunk = fread($handle, 1048576); // 1MB buffer
        if ($chunk === false) break;
        $buffer .= $chunk;

        while (true) {
            $streamStart = strpos($buffer, "stream\r\n");
            $offset = 8;
            if ($streamStart === false) {
                $streamStart = strpos($buffer, "stream\n");
                $offset = 7;
            }

            if ($streamStart === false) {
                if (strlen($buffer) > 128) {
                    $buffer = substr($buffer, -64);
                }
                break;
            }

            $streamEnd = strpos($buffer, "endstream", $streamStart + $offset);
            if ($streamEnd === false) {
                $buffer = substr($buffer, $streamStart);
                break;
            }

            $streamData = substr($buffer, $streamStart + $offset, $streamEnd - ($streamStart + $offset));
            $buffer = substr($buffer, $streamEnd + 9);

            // Skip large binary/image streams (PDF text streams are never > 1.5MB)
            if (strlen($streamData) > 1500000) {
                continue;
            }

            $uncompressed = @gzuncompress($streamData);
            if ($uncompressed === false) {
                $uncompressed = @gzinflate($streamData);
            }

            if ($uncompressed !== false && strlen($uncompressed) > 10) {
                // Never treat CMap or embedded font tables as document text
                if (stripos($uncompressed, 'begincodespacerange') !== false || stripos($uncompressed, 'begincmap') !== false) {
                    continue;
                }

                $textBlock = '';
                if (preg_match_all('/\(((?:\\\\.|[^\\\\)])*)\)\s*Tj/', $uncompressed, $m)) {
                    foreach ($m[1] as $item) {
                        $textBlock .= strtr($item, ['\\(' => '(', '\\)' => ')', '\\\\' => '\\', '\\n' => "\n", '\\r' => ' ', '\\t' => ' ']) . ' ';
                    }
                }
                if (preg_match_all('/\[([^\]]*)\]\s*TJ/', $uncompressed, $m)) {
                    foreach ($m[1] as $arrayBlock) {
                        if (preg_match_all('/\(((?:\\\\.|[^\\\\)])*)\)/', $arrayBlock, $subM)) {
                            foreach ($subM[1] as $subItem) {
                                $textBlock .= strtr($subItem, ['\\(' => '(', '\\)' => ')', '\\\\' => '\\', '\\n' => "\n", '\\r' => ' ', '\\t' => ' ']);
                            }
                            $textBlock .= ' ';
                        }
                    }
                }

                if (!empty(trim($textBlock))) {
                    $cleaned = preg_replace('/[^\x20-\x7E\x{0600}-\x{06FF}\s]/u', ' ', $textBlock);
                    $cleaned = preg_replace('/\s+/', ' ', $cleaned);
                    if (strlen(trim($cleaned)) > 15) {
                        $remaining = $maxChars - $totalExtractedLen;
                        if ($remaining <= 0) break 2;
                        if (strlen($cleaned) > $remaining) {
                            $cleaned = substr($cleaned, 0, $remaining);
                        }
                        $extracted .= " " . $cleaned;
                        $totalExtractedLen = strlen($extracted);
                        if ($totalExtractedLen >= $maxChars) {
                            break 2;
                        }
                    }
                }
            }
        }
    }

    @fclose($handle);
    return trim($extracted);
}

// --- STREAM DOWNLOAD GOOGLE DRIVE FILE TO DISK (HANDLES VIRUS INTERSTITIAL, GOOGLE DOCS/SLIDES EXPORT & LARGE FILES) ---
function downloadGoogleDriveFileToDisk($driveLink, $destPath, $fileName = '') {
    if (empty($driveLink)) return ['success' => false, 'message' => 'No Drive URL provided.'];
    if (!empty($fileName) && !isCacheableDocumentFile($fileName)) {
        return ['success' => false, 'message' => 'ملف وسائط/فيديو غير مخصص لاستخراج النصوص.', 'skipped_media' => true];
    }
    $driveLink = trim($driveLink);
    $fileId = '';

    if (preg_match('#(?:docs\.google\.com/(?:document|presentation|spreadsheets)/d/|drive\.google\.com/file/d/|drive\.google\.com/open\?id=|[?&]id=)([-\w]{15,})#i', $driveLink, $m)) {
        $fileId = $m[1];
    } elseif (preg_match('#/d/([-\w]{15,})#i', $driveLink, $m)) {
        $fileId = $m[1];
    } elseif (preg_match('/^[-\w]{15,}$/', $driveLink)) {
        $fileId = $driveLink;
    } elseif (preg_match('/[-\w]{20,}/', $driveLink, $m)) {
        $fileId = $m[0];
    }

    if (empty($fileId)) {
        return ['success' => false, 'message' => 'Invalid Google Drive link format.'];
    }

    $cookieFile = sys_get_temp_dir() . '/' . uniqid('gcook_') . '.txt';
    $extLower = strtolower(pathinfo(trim((string)$fileName), PATHINFO_EXTENSION));
    $isLegacyOleExt = in_array($extLower, ['ppt', 'doc', 'xls'], true);

    // Helper: export Google Docs/Slides/Sheets OR legacy binary Office (.ppt/.doc/.xls)
    // as a real PDF directly from Google's servers (zero local LibreOffice needed!)
    $tryGooglePdfExport = function() use ($fileId, $destPath, $cookieFile, $extLower) {
        if ($extLower === 'doc') {
            $exportUrls = [
                "https://docs.google.com/document/d/" . $fileId . "/export?format=pdf",
                "https://docs.google.com/presentation/d/" . $fileId . "/export/pdf",
                "https://docs.google.com/spreadsheets/d/" . $fileId . "/export?format=pdf"
            ];
        } elseif ($extLower === 'xls') {
            $exportUrls = [
                "https://docs.google.com/spreadsheets/d/" . $fileId . "/export?format=pdf",
                "https://docs.google.com/presentation/d/" . $fileId . "/export/pdf",
                "https://docs.google.com/document/d/" . $fileId . "/export?format=pdf"
            ];
        } else {
            $exportUrls = [
                "https://docs.google.com/presentation/d/" . $fileId . "/export/pdf",
                "https://docs.google.com/document/d/" . $fileId . "/export?format=pdf",
                "https://docs.google.com/spreadsheets/d/" . $fileId . "/export?format=pdf"
            ];
        }
        foreach ($exportUrls as $exUrl) {
            $fpEx = fopen($destPath, 'wb');
            if (!$fpEx) break;
            $chEx = curl_init($exUrl);
            curl_setopt($chEx, CURLOPT_FILE, $fpEx);
            curl_setopt($chEx, CURLOPT_FOLLOWLOCATION, true);
            curl_setopt($chEx, CURLOPT_COOKIEJAR, $cookieFile);
            curl_setopt($chEx, CURLOPT_COOKIEFILE, $cookieFile);
            curl_setopt($chEx, CURLOPT_CONNECTTIMEOUT, 6);
            curl_setopt($chEx, CURLOPT_TIMEOUT, 45);
            curl_setopt($chEx, CURLOPT_USERAGENT, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
            curl_setopt($chEx, CURLOPT_SSL_VERIFYPEER, false);
            curl_exec($chEx);
            $exCode = curl_getinfo($chEx, CURLINFO_HTTP_CODE);
            curl_close($chEx);
            fclose($fpEx);
            clearstatcache(true, $destPath);

            if ($exCode === 200 && file_exists($destPath) && filesize($destPath) > 2000) {
                $exHead = file_get_contents($destPath, false, null, 0, 16);
                if (strpos($exHead, '%PDF') === 0) {
                    return true;
                }
            }
        }
        return false;
    };

    // Fast path for legacy binary Office (.ppt / .doc / .xls): export straight to PDF via Google
    if ($isLegacyOleExt && $tryGooglePdfExport()) {
        @unlink($cookieFile);
        return ['success' => true, 'file_path' => $destPath, 'file_size' => filesize($destPath)];
    }

    $downloadUrls = [
        "https://drive.google.com/uc?export=download&id=" . $fileId,
        "https://drive.google.com/uc?export=download&confirm=t&id=" . $fileId,
        "https://drive.usercontent.google.com/download?id=" . $fileId . "&export=download&confirm=t"
    ];

    $downloaded = false;
    $saw404 = false;
    $sawLegacyOle = false;
    $lastFailureReason = 'تعذر تنزيل الملف من Google Drive.';
    foreach ($downloadUrls as $url) {
        $fp = fopen($destPath, 'wb');
        if (!$fp) break;

        $ch = curl_init($url);
        curl_setopt($ch, CURLOPT_FILE, $fp);
        curl_setopt($ch, CURLOPT_FOLLOWLOCATION, true);
        curl_setopt($ch, CURLOPT_COOKIEJAR, $cookieFile);
        curl_setopt($ch, CURLOPT_COOKIEFILE, $cookieFile);
        curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 6);
        curl_setopt($ch, CURLOPT_TIMEOUT, 45);
        curl_setopt($ch, CURLOPT_USERAGENT, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
        curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);
        curl_exec($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $contentType = (string) curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
        $effectiveUrl = (string) curl_getinfo($ch, CURLINFO_EFFECTIVE_URL);
        $curlErr = curl_error($ch);
        curl_close($ch);
        fclose($fp);
        clearstatcache(true, $destPath);

        if ($curlErr) {
            $lastFailureReason = 'انتهت مهلة تنزيل الملف من Google Drive أو تعذر الاتصال.';
        } elseif ($httpCode === 404) {
            $saw404 = true;
            $lastFailureReason = 'الملف غير موجود أو تم حذفه من Google Drive (404).';
        } elseif ($httpCode === 403 || stripos($effectiveUrl, 'accounts.google.com') !== false) {
            $lastFailureReason = 'الملف خاص أو يتطلب صلاحية وصول في Google Drive.';
        } elseif ($httpCode === 429) {
            $lastFailureReason = 'تم تجاوز حد الطلبات من Google Drive مؤقتاً (429).';
        }

        if (stripos($contentType, 'video/') === 0 || stripos($contentType, 'audio/') === 0) {
            $lastFailureReason = 'ملف وسائط/فيديو غير مخصص لاستخراج النصوص.';
            break;
        }

        $fileSize = file_exists($destPath) ? filesize($destPath) : 0;
        if ($fileSize > 2000) {
            // Check if returned content is Google virus warning HTML page
            $headSample = file_get_contents($destPath, false, null, 0, 4096);
            if (preg_match('/confirm=([0-9A-Za-z_]+)/', $headSample, $cm)) {
                $confirmToken = $cm[1];
                $confirmUrl = "https://drive.google.com/uc?export=download&confirm=" . $confirmToken . "&id=" . $fileId;
                
                $fp2 = fopen($destPath, 'wb');
                $ch2 = curl_init($confirmUrl);
                curl_setopt($ch2, CURLOPT_FILE, $fp2);
                curl_setopt($ch2, CURLOPT_FOLLOWLOCATION, true);
                curl_setopt($ch2, CURLOPT_COOKIEJAR, $cookieFile);
                curl_setopt($ch2, CURLOPT_COOKIEFILE, $cookieFile);
                curl_setopt($ch2, CURLOPT_CONNECTTIMEOUT, 6);
                curl_setopt($ch2, CURLOPT_TIMEOUT, 45);
                curl_setopt($ch2, CURLOPT_USERAGENT, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
                curl_setopt($ch2, CURLOPT_SSL_VERIFYPEER, false);
                curl_exec($ch2);
                curl_close($ch2);
                fclose($fp2);
                clearstatcache(true, $destPath);
                $fileSize = filesize($destPath);
            } elseif (preg_match('/<form\s+id="download-form"\s+action="([^"]+)"/i', $headSample, $fm)) {
                $formAction = html_entity_decode($fm[1]);
                $fp3 = fopen($destPath, 'wb');
                $ch3 = curl_init($formAction);
                curl_setopt($ch3, CURLOPT_FILE, $fp3);
                curl_setopt($ch3, CURLOPT_FOLLOWLOCATION, true);
                curl_setopt($ch3, CURLOPT_COOKIEJAR, $cookieFile);
                curl_setopt($ch3, CURLOPT_COOKIEFILE, $cookieFile);
                curl_setopt($ch3, CURLOPT_CONNECTTIMEOUT, 6);
                curl_setopt($ch3, CURLOPT_TIMEOUT, 45);
                curl_setopt($ch3, CURLOPT_USERAGENT, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
                curl_setopt($ch3, CURLOPT_SSL_VERIFYPEER, false);
                curl_exec($ch3);
                curl_close($ch3);
                fclose($fp3);
                clearstatcache(true, $destPath);
                $fileSize = filesize($destPath);
            }
        }

        if ($fileSize > 2000) {
            $headCheck = file_get_contents($destPath, false, null, 0, 512);
            $looksHtml = (stripos($headCheck, '<!DOCTYPE') !== false || stripos($headCheck, '<html') !== false);
            $isVideoBinary = (substr($headCheck, 4, 4) === 'ftyp')
                || (substr($headCheck, 0, 4) === 'RIFF' && substr($headCheck, 8, 4) === 'AVI ')
                || (substr($headCheck, 0, 4) === "\x1A\x45\xDF\xA3")
                || (substr($headCheck, 0, 3) === 'ID3');
            if ($isVideoBinary) {
                $lastFailureReason = 'ملف وسائط/فيديو غير مخصص لاستخراج النصوص.';
                break;
            }
            if ($looksHtml) {
                $htmlBody = file_get_contents($destPath, false, null, 0, 8192);
                if (stripos($htmlBody, 'ServiceLogin') !== false || stripos($htmlBody, 'accounts.google.com') !== false) {
                    $lastFailureReason = 'الملف خاص أو يتطلب تسجيل دخول في Google Drive.';
                } elseif (stripos($htmlBody, 'Quota exceeded') !== false || stripos($htmlBody, 'too many users') !== false) {
                    $lastFailureReason = 'تم تجاوز حد التنزيل لهذا الملف على Google Drive مؤقتاً.';
                } else {
                    $lastFailureReason = 'رابط الملف أعاد صفحة ويب غير قابلة للاستخراج (قد يكون ملف Google Docs/Slides أو مقيداً).';
                }
            } elseif (strpos($headCheck, "\xD0\xCF\x11\xE0") === 0) {
                // Legacy OLE2 binary Office (.ppt/.doc/.xls): let Google export it cleanly as PDF
                $sawLegacyOle = true;
                break;
            } elseif (
                strpos($headCheck, '%PDF') !== false
                || strpos($headCheck, 'PK') !== false
                || strpos($headCheck, "\x89PNG\r\n\x1a\n") === 0
                || strpos($headCheck, "\xFF\xD8\xFF") === 0
                || $fileSize > 500000
            ) {
                $downloaded = true;
                break;
            }
        }
    }

    // Native Google Slides / Docs / Sheets (404 on uc) or legacy binary Office (.ppt/.doc/.xls): export as PDF directly
    if (!$downloaded && ($saw404 || $sawLegacyOle)) {
        if ($tryGooglePdfExport()) {
            $downloaded = true;
        }
    }

    @unlink($cookieFile);
    if (!$downloaded || !file_exists($destPath) || filesize($destPath) < 500) {
        return ['success' => false, 'message' => $lastFailureReason];
    }

    return ['success' => true, 'file_path' => $destPath, 'file_size' => filesize($destPath)];
}

// --- GEMINI FILE CACHE HELPERS (REUSES UPLOADED FILES FOR 40 HOURS, MULTI-KEY AWARE) ---
function ai_exam_api_key_hash($apiKey) {
    return substr(hash('sha256', (string)$apiKey), 0, 12);
}

function getGeminiFileCacheStore() {
    $cacheFile = __DIR__ . '/gemini_keys_data/gemini_file_cache.json';
    if (!file_exists($cacheFile)) return [];
    $data = json_decode(@file_get_contents($cacheFile), true);
    return is_array($data) ? $data : [];
}

function saveGeminiFileCacheStore($store) {
    $dir = __DIR__ . '/gemini_keys_data';
    if (!is_dir($dir)) @mkdir($dir, 0777, true);
    // Auto-prune expired (>40h) entries so dead URIs don't accumulate
    $now = time();
    $cleanStore = [];
    if (is_array($store)) {
        foreach ($store as $k => $item) {
            if (!is_array($item)) continue;
            $createdAt = intval($item['created_at'] ?? 0);
            if ($createdAt > 0 && ($now - $createdAt) <= 40 * 3600) {
                $cleanStore[$k] = $item;
            }
        }
    }
    $cacheFile = $dir . '/gemini_file_cache.json';
    if (function_exists('dent2025_safe_atomic_save_json')) {
        dent2025_safe_atomic_save_json($cacheFile, $cleanStore);
    } else {
        @file_put_contents($cacheFile, json_encode($cleanStore, JSON_PRETTY_PRINT), LOCK_EX);
    }
}

function getGeminiCachedFile($cacheKey, $apiKey) {
    if (empty($cacheKey) || empty($apiKey)) return null;
    $store = getGeminiFileCacheStore();
    if (!isset($store[$cacheKey])) return null;

    $item = $store[$cacheKey];
    $createdAt = $item['created_at'] ?? 0;
    if (time() - $createdAt > 40 * 3600) {
        unset($store[$cacheKey]);
        saveGeminiFileCacheStore($store);
        return null;
    }

    // Verify ownership: Gemini File API URIs are strictly bound to the uploading API key/project
    $wantHash = ai_exam_api_key_hash($apiKey);
    $itemHash = $item['api_key_hash'] ?? (!empty($item['api_key']) ? ai_exam_api_key_hash($item['api_key']) : '');
    if ($itemHash !== '' && $itemHash !== $wantHash) {
        return null;
    }

    $fileName = $item['file_name'] ?? '';
    if (!empty($fileName)) {
        $chkCh = curl_init("https://generativelanguage.googleapis.com/v1beta/" . $fileName . "?key=" . $apiKey);
        curl_setopt($chkCh, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($chkCh, CURLOPT_TIMEOUT, 6);
        curl_setopt($chkCh, CURLOPT_SSL_VERIFYPEER, false);
        $chkResp = curl_exec($chkCh);
        $httpCode = curl_getinfo($chkCh, CURLINFO_HTTP_CODE);
        curl_close($chkCh);
        if ($httpCode === 200 && !empty($chkResp)) {
            $chkData = json_decode($chkResp, true);
            if (($chkData['state'] ?? '') === 'ACTIVE') {
                $item['owning_api_key'] = $apiKey;
                $item['api_key_hash'] = $wantHash;
                return $item;
            }
        }
    }

    unset($store[$cacheKey]);
    saveGeminiFileCacheStore($store);
    return null;
}

/**
 * Looks up a valid cached Gemini File URI matching ANY active API key
 * (avoiding 403 Permission Denied when Key #1 rotated or another key uploaded it).
 */
function getGeminiCachedFileForKeys($cacheKey, $apiKeys, $skipKeyHashes = []) {
    if (empty($cacheKey) || empty($apiKeys) || !is_array($apiKeys)) return null;
    $store = getGeminiFileCacheStore();
    $item = $store[$cacheKey] ?? null;
    if (!is_array($item)) return null;
    $itemHash = $item['api_key_hash'] ?? (!empty($item['api_key']) ? ai_exam_api_key_hash($item['api_key']) : '');

    foreach ($apiKeys as $key) {
        if (empty($key)) continue;
        $kHash = ai_exam_api_key_hash($key);
        if (in_array($kHash, $skipKeyHashes, true)) continue;
        if ($itemHash !== '' && $kHash !== $itemHash) continue;
        $res = getGeminiCachedFile($cacheKey, $key);
        if ($res !== null) return $res;
    }
    return null;
}

function setGeminiCachedFile($cacheKey, $fileUri, $fileName, $apiKey, $mimeType = 'application/pdf') {
    if (empty($cacheKey) || empty($fileUri)) return;
    $store = getGeminiFileCacheStore();
    $store[$cacheKey] = [
        'uri' => $fileUri,
        'file_name' => $fileName,
        'mime_type' => $mimeType ?: 'application/pdf',
        'created_at' => time(),
        'api_key_hash' => ai_exam_api_key_hash($apiKey)
    ];
    saveGeminiFileCacheStore($store);
}

/**
 * Uploads a PDF/image to Gemini File API trying each configured API key in order
 * until one succeeds (preventing single-key quota exhaustion from breaking PDF uploads).
 */
function uploadPdfToGeminiWithKeyFallback($filePath, $apiKeys, $displayName = 'Textbook Document', $cacheKey = null, $mimeType = 'application/pdf', $skipKeyHashes = []) {
    if (empty($apiKeys) || !is_array($apiKeys)) {
        return ['success' => false, 'message' => 'لا توجد مفاتيح Gemini مفعّلة لرفع الملف.'];
    }
    $lastRes = ['success' => false, 'message' => 'تعذر رفع الملف إلى Gemini File API.'];
    foreach ($apiKeys as $idx => $apiKey) {
        if (empty($apiKey)) continue;
        $kHash = ai_exam_api_key_hash($apiKey);
        if (in_array($kHash, $skipKeyHashes, true)) continue;

        $upRes = uploadPdfToGeminiFileApi($filePath, $apiKey, $displayName, $cacheKey, $mimeType);
        if (!empty($upRes['success']) && !empty($upRes['file_uri'])) {
            $upRes['owning_api_key'] = $apiKey;
            $upRes['api_key_hash'] = $kHash;
            $upRes['key_index'] = $idx;
            $upRes['mime_type'] = $mimeType ?: 'application/pdf';
            return $upRes;
        }
        $lastRes = $upRes;
    }
    return $lastRes;
}

// --- STRUCTURED LOCAL TEXT CACHE (Organized by Specialty / Year / Semester / Subject) ---

/**
 * Computes a standardized relative path for a cache file based on subject metadata.
 * Format: {specialty}/year_{year}/semester_{semester}/{subject_id}_{clean_subject}/{fileId}.txt
 */
function getStructuredCacheRelPath($meta, $fileId) {
    $cleanId = preg_replace('/[^a-zA-Z0-9_-]/', '', $fileId);

    // Keep unknown files out of a real academic track. Missing metadata must
    // not silently classify an unrelated subject as dentistry.
    $spec = !empty($meta['specialty']) ? strtolower(trim($meta['specialty'])) : 'unassigned';
    if (!in_array($spec, ['dentistry', 'medicine', 'pre-med', 'unassigned'], true)) {
        $spec = 'unassigned';
    }

    // Year: 1 to 6 (pre-med is Year 1)
    $year = isset($meta['year']) ? intval($meta['year']) : 1;
    if ($year < 1) $year = 1;

    // Semester: 1 or 2
    $sem = isset($meta['semester']) ? intval($meta['semester']) : 1;
    if ($sem < 1) $sem = 1;

    // Subject folder: e.g. 174_Oral_Diagnosis
    $subId = !empty($meta['subject_id']) ? intval($meta['subject_id']) : 0;
    $rawSubName = $meta['subject_name'] ?? 'Subject';
    if (strpos($rawSubName, '│') !== false) {
        $parts = explode('│', $rawSubName);
        $rawSubName = trim($parts[0]);
    } elseif (strpos($rawSubName, '|') !== false) {
        $parts = explode('|', $rawSubName);
        $rawSubName = trim($parts[0]);
    }
    $cleanSubName = preg_replace('/[^a-zA-Z0-9_-]/', '_', $rawSubName);
    $cleanSubName = trim(preg_replace('/_+/', '_', $cleanSubName), '_');
    if (empty($cleanSubName)) $cleanSubName = 'Subject';
    $subFolder = ($subId > 0) ? ($subId . '_' . substr($cleanSubName, 0, 40)) : substr($cleanSubName, 0, 40);

    return "{$spec}/year_{$year}/semester_{$sem}/{$subFolder}/{$cleanId}.txt";
}

/**
 * The subjects table is authoritative for a cached file's academic context.
 * Client supplied metadata and old cache_meta.json entries may be stale.
 */
function enrichCacheMetaFromSubject($meta) {
    global $pdo;
    if (!is_array($meta) || empty($meta['subject_id']) || !$pdo) return $meta;

    try {
        $tableSubs = getAiExamSubjectsTable($pdo);
        $stmt = $pdo->prepare("SELECT id, name, specialty, year, semester FROM {$tableSubs} WHERE id = ? LIMIT 1");
        $stmt->execute([$meta['subject_id']]);
        $subject = $stmt->fetch(PDO::FETCH_ASSOC);
        if ($subject) {
            $meta['subject_id'] = $subject['id'];
            $meta['subject_name'] = $subject['name'] ?? ($meta['subject_name'] ?? 'مادة دراسية');
            $meta['specialty'] = $subject['specialty'] ?? '';
            $meta['year'] = isset($subject['year']) ? intval($subject['year']) : null;
            $meta['semester'] = isset($subject['semester']) ? intval($subject['semester']) : null;
        }
    } catch (Throwable $e) {
        // Keep best-effort metadata if the database is temporarily unavailable.
    }

    return $meta;
}

function getLocalDocumentTextCache($fileId) {
    if (empty($fileId)) return null;
    $cleanId = preg_replace('/[^a-zA-Z0-9_-]/', '', $fileId);
    $cacheDir = __DIR__ . '/gemini_keys_data/text_cache';

    // Persistent cache: files never expire by age and are only removed if
    // deleted from Google Drive (via sync/catalog scan) or manually cleared.
    // Never serve broken, corrupt, or half-extracted PDF text — return null so
    // the caller re-downloads and escalates to full-PDF Gemini File API.
    $metaStore = getCacheMetaStore();
    $fileMeta = $metaStore['files_meta'][$cleanId] ?? [];
    $isAcceptableCache = function($content) use ($fileMeta) {
        if (!is_string($content)) return false;
        $trimmedContent = trim($content);
        $isScannedMarker = (strpos($trimmedContent, '[DOCUMENT_TYPE: SCANNED_PDF_IMAGE_BASED]') === 0);
        if (!$isScannedMarker && strlen($trimmedContent) <= 150) return false;
        $q = assessCachedTextQuality($content, $fileMeta);
        if (in_array($q['health_status'], ['broken_empty', 'broken_corrupt'], true)) {
            return false;
        }
        if ($q['health_status'] === 'partial_warning' && isPdfCacheMeta($fileMeta)) {
            return false;
        }
        return true;
    };

    // 1. Try structured relative path recorded in metadata
    if (!empty($fileMeta['rel_path'])) {
        $structuredPath = $cacheDir . '/' . $fileMeta['rel_path'];
        if (file_exists($structuredPath)) {
            $content = @file_get_contents($structuredPath);
            if ($isAcceptableCache($content)) {
                return $content;
            }
            return null;
        }
    }

    // 2. Try legacy flat root path
    $flatPath = $cacheDir . '/' . $cleanId . '.txt';
    if (file_exists($flatPath)) {
        $content = @file_get_contents($flatPath);
        if ($isAcceptableCache($content)) {
            return $content;
        }
        return null;
    }

    // 3. Fallback: Search any nested subfolder for {$cleanId}.txt
    if (is_dir($cacheDir)) {
        $matches = glob($cacheDir . "/*/*/*/*/{$cleanId}.txt");
        if ($matches && file_exists($matches[0])) {
            $content = @file_get_contents($matches[0]);
            if ($isAcceptableCache($content)) {
                // Self-heal: record found path into metadata
                $fullPath = str_replace('\\', '/', $matches[0]);
                $rel = ltrim(substr($fullPath, strlen(str_replace('\\', '/', $cacheDir))), '/');
                $metaStore['files_meta'][$cleanId]['rel_path'] = $rel;
                saveCacheMetaStore($metaStore);
                return $content;
            }
            return null;
        }
    }

    return null;
}

/**
 * Only re-saves cache metadata/path when academic ownership or file path changed,
 * avoiding unnecessary disk rewrites on every cache read.
 */
function syncLocalCacheMetadataIfChanged($fileId, $cachedText, $meta = []) {
    if (empty($fileId)) return;
    $cleanId = preg_replace('/[^a-zA-Z0-9_-]/', '', $fileId);
    $metaStore = getCacheMetaStore();
    $existing = $metaStore['files_meta'][$cleanId] ?? [];
    $enriched = enrichCacheMetaFromSubject($meta);
    $effectiveMeta = array_merge($existing, array_filter($enriched, function($v) { return $v !== null && $v !== ''; }));
    $expectedRel = getStructuredCacheRelPath($effectiveMeta, $cleanId);
    $cacheDir = __DIR__ . '/gemini_keys_data/text_cache';

    $needsUpdate = empty($existing)
        || ($existing['rel_path'] ?? '') !== $expectedRel
        || (string)($existing['subject_id'] ?? '') !== (string)($effectiveMeta['subject_id'] ?? '')
        || ($existing['specialty'] ?? '') !== ($effectiveMeta['specialty'] ?? 'unassigned')
        || intval($existing['year'] ?? 1) !== intval($effectiveMeta['year'] ?? 1)
        || intval($existing['semester'] ?? 1) !== intval($effectiveMeta['semester'] ?? 1)
        || !file_exists($cacheDir . '/' . $expectedRel);

    if ($needsUpdate) {
        setLocalDocumentTextCache($fileId, $cachedText, $effectiveMeta);
    }
}

function setLocalDocumentTextCache($fileId, $text, $meta = []) {
    $trimmedText = trim((string)$text);
    $isScannedMarker = (strpos($trimmedText, '[DOCUMENT_TYPE: SCANNED_PDF_IMAGE_BASED]') === 0);
    if (empty($fileId) || empty($trimmedText) || (!$isScannedMarker && strlen($trimmedText) <= 150)) return;
    $cleanId = preg_replace('/[^a-zA-Z0-9_-]/', '', $fileId);
    $cacheDir = __DIR__ . '/gemini_keys_data/text_cache';

    $metaStore = getCacheMetaStore();
    if (!isset($metaStore['files_meta']) || !is_array($metaStore['files_meta'])) {
        $metaStore['files_meta'] = [];
    }
    $existing = $metaStore['files_meta'][$cleanId] ?? [];
    $meta = enrichCacheMetaFromSubject($meta);
    $effectiveMeta = array_merge($existing, array_filter($meta, function($v) { return $v !== null && $v !== ''; }));

    $relPath = getStructuredCacheRelPath($effectiveMeta, $cleanId);
    $targetFile = $cacheDir . '/' . $relPath;
    $targetDir = dirname($targetFile);
    if (!is_dir($targetDir)) @mkdir($targetDir, 0777, true);

    @file_put_contents($targetFile, $text);

    // If legacy flat file exists, remove to avoid duplicate disk space
    $flatFile = $cacheDir . '/' . $cleanId . '.txt';
    if (file_exists($flatFile) && realpath($flatFile) !== realpath($targetFile)) {
        @unlink($flatFile);
    }

    $quality = assessCachedTextQuality($text, $effectiveMeta);

    // Persist complete file and subject metadata
    $metaStore['files_meta'][$cleanId] = [
        'subject_name' => $effectiveMeta['subject_name'] ?? 'مادة دراسية',
        'file_name' => $effectiveMeta['file_name'] ?? ('ملف ' . substr($cleanId, 0, 8) . '.pdf'),
        'subject_id' => $effectiveMeta['subject_id'] ?? null,
        'specialty' => $effectiveMeta['specialty'] ?? 'unassigned',
        'year' => isset($effectiveMeta['year']) ? intval($effectiveMeta['year']) : 1,
        'semester' => isset($effectiveMeta['semester']) ? intval($effectiveMeta['semester']) : 1,
        'rel_path' => $relPath,
        'size_bytes' => strlen($text),
        'pages_total' => $quality['pages_total'],
        'pages_with_text' => $quality['pages_with_text'],
        'word_count' => $quality['word_count'],
        'char_count' => $quality['char_count'],
        'extractor' => $effectiveMeta['extractor'] ?? ($existing['extractor'] ?? null),
        'health_status' => $quality['health_status'],
        'health_reason' => $quality['reason'],
        'quality_version' => AI_CACHE_QUALITY_VERSION,
        'cached_at' => date('Y-m-d H:i:s')
    ];

    // Remove from uncached and failed lists if present
    if (isset($metaStore['uncached_files']) && is_array($metaStore['uncached_files'])) {
        $metaStore['uncached_files'] = array_values(array_filter($metaStore['uncached_files'], function($u) use ($cleanId) {
            return ($u['file_id'] ?? '') !== $cleanId;
        }));
    }
    if (isset($metaStore['failed_files']) && is_array($metaStore['failed_files'])) {
        unset($metaStore['failed_files'][$cleanId]);
    }
    saveCacheMetaStore($metaStore);
}

/**
 * Records a persistent cache extraction failure so admins see exactly which
 * files failed and why, and cron_sync doesn't block healthy files behind them.
 */
function recordCacheFileFailure($fileId, $meta = [], $errorMessage = 'تعذر استخراج الملف') {
    if (empty($fileId)) return;
    $cleanId = preg_replace('/[^a-zA-Z0-9_-]/', '', $fileId);
    if (empty($cleanId)) return;

    $metaStore = getCacheMetaStore();
    if (!isset($metaStore['failed_files']) || !is_array($metaStore['failed_files'])) {
        $metaStore['failed_files'] = [];
    }

    $existing = $metaStore['failed_files'][$cleanId] ?? [];
    $enriched = enrichCacheMetaFromSubject($meta);
    $spec = !empty($enriched['specialty']) ? strtolower(trim($enriched['specialty'])) : ($existing['specialty'] ?? 'unassigned');
    if (!in_array($spec, ['dentistry', 'medicine', 'pre-med', 'unassigned'], true)) {
        $spec = 'unassigned';
    }
    $year = ($spec === 'pre-med') ? 1 : (isset($enriched['year']) && $enriched['year'] !== '' ? intval($enriched['year']) : ($existing['year'] ?? 1));
    $sem = (isset($enriched['semester']) && $enriched['semester'] !== '' ? intval($enriched['semester']) : ($existing['semester'] ?? 1));

    $metaStore['failed_files'][$cleanId] = [
        'file_id' => $cleanId,
        'file_name' => $enriched['file_name'] ?? ($existing['file_name'] ?? ('ملف ' . substr($cleanId, 0, 8))),
        'subject_name' => $enriched['subject_name'] ?? ($existing['subject_name'] ?? 'مادة دراسية'),
        'subject_id' => $enriched['subject_id'] ?? ($existing['subject_id'] ?? null),
        'specialty' => $spec,
        'year' => $year,
        'semester' => $sem,
        'error' => mb_substr(trim((string)$errorMessage) ?: 'تعذر استخراج الملف', 0, 220),
        'attempts' => intval($existing['attempts'] ?? 0) + 1,
        'last_attempt_at' => date('Y-m-d H:i:s')
    ];
    saveCacheMetaStore($metaStore);
}

// --- AUTOMATIC MIGRATION: FLAT FILES TO STRUCTURED HIERARCHY ---
function migrateTextCacheToStructuredHierarchy() {
    global $pdo;
    $cacheDir = __DIR__ . '/gemini_keys_data/text_cache';
    if (!is_dir($cacheDir)) return ['migrated' => 0, 'errors' => []];

    $metaStore = getCacheMetaStore();
    $filesMeta = $metaStore['files_meta'] ?? [];
    $migrated = 0;
    $errors = [];

    $subjectMap = [];
    if ($pdo) {
        try {
            $tableSubs = getAiExamSubjectsTable($pdo);
            $stmt = $pdo->query("SELECT id, name, specialty, year, semester FROM {$tableSubs}");
            while ($row = $stmt->fetch(PDO::FETCH_ASSOC)) {
                $subjectMap[(string)$row['id']] = $row;
            }
        } catch (Throwable $e) {}
    }

    // Reconcile every .txt file, including files already nested. This makes
    // the admin action useful after previous migrations and repairs stale
    // metadata without clearing the cache.
    $iterator = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($cacheDir, RecursiveDirectoryIterator::SKIP_DOTS)
    );
    foreach ($iterator as $file) {
        if (!$file->isFile() || strtolower($file->getExtension()) !== 'txt') continue;

        $fileId = $file->getBasename('.txt');
        $m = is_array($filesMeta[$fileId] ?? null) ? $filesMeta[$fileId] : [];
        $normalizedCacheDir = str_replace('\\', '/', $cacheDir);
        $normalizedFilePath = str_replace('\\', '/', $file->getPathname());
        $relCurrent = ltrim(substr($normalizedFilePath, strlen($normalizedCacheDir)), '/');

        // A subject row wins over cache metadata and directory names.
        $subjectId = $m['subject_id'] ?? null;
        $subject = ($subjectId !== null && isset($subjectMap[(string)$subjectId])) ? $subjectMap[(string)$subjectId] : null;
        if ($subject) {
            $m['subject_id'] = $subject['id'];
            $m['subject_name'] = $subject['name'] ?? 'مادة دراسية';
            $m['specialty'] = $subject['specialty'] ?? 'unassigned';
            $m['year'] = isset($subject['year']) ? intval($subject['year']) : 1;
            $m['semester'] = isset($subject['semester']) ? intval($subject['semester']) : 1;
        } else {
            // Never invent dentistry ownership for an unidentified legacy file.
            if (empty($m['specialty'])) $m['specialty'] = 'unassigned';
            if (!isset($m['year']) || $m['year'] === '') $m['year'] = 1;
            if (!isset($m['semester']) || $m['semester'] === '') $m['semester'] = 1;
            if (empty($m['subject_name'])) $m['subject_name'] = 'غير مصنف';
        }

        $m = enrichCacheMetaFromSubject($m);
        $relPath = getStructuredCacheRelPath($m, $fileId);
        $targetPath = $cacheDir . '/' . $relPath;
        $targetDir = dirname($targetPath);
        if (!is_dir($targetDir)) @mkdir($targetDir, 0777, true);

        if ($relCurrent !== $relPath) {
            if (file_exists($targetPath)) {
                $errors[] = "Skipped {$fileId}: target already exists at {$relPath}";
                continue;
            }
            if (!@rename($file->getPathname(), $targetPath)) {
                $errors[] = "Failed moving {$fileId} to {$relPath}";
                continue;
            }
            $migrated++;
        }

        $m['rel_path'] = $relPath;
        $m['size_bytes'] = @filesize($targetPath) ?: ($m['size_bytes'] ?? 0);
        $m['cached_at'] = $m['cached_at'] ?? date('Y-m-d H:i:s', @filemtime($targetPath) ?: time());
        $metaStore['files_meta'][$fileId] = array_merge($metaStore['files_meta'][$fileId] ?? [], $m);
    }

    saveCacheMetaStore($metaStore);

    return ['migrated' => $migrated, 'errors' => $errors];
}

// --- CACHE METADATA & SYSTEM STATS ---
function getCacheMetaStore() {
    $metaFile = __DIR__ . '/gemini_keys_data/cache_meta.json';
    if (file_exists($metaFile)) {
        $data = json_decode(file_get_contents($metaFile), true);
        if (is_array($data)) return $data;
    }
    return [
        'auto_prewarm_on_upload' => true,
        'periodic_schedule' => 'daily_12pm',
        'last_prewarm_time' => null,
        'last_prewarm_stats' => null,
        'files_meta' => [],
        'uncached_files' => []
    ];
}

function saveCacheMetaStore($data) {
    $dataDir = __DIR__ . '/gemini_keys_data';
    if (!is_dir($dataDir)) @mkdir($dataDir, 0777, true);
    $file = $dataDir . '/cache_meta.json';
    if (function_exists('dent2025_safe_atomic_save_json')) {
        dent2025_safe_atomic_save_json($file, $data);
    } else {
        file_put_contents($file, json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE), LOCK_EX);
    }
}

function getSystemCacheStats() {
    global $pdo;
    $cacheDir = __DIR__ . '/gemini_keys_data/text_cache';
    if (!is_dir($cacheDir)) @mkdir($cacheDir, 0777, true);

    // Auto-migrate any flat files on disk to the structured hierarchy
    $flatCheck = glob($cacheDir . '/*.txt');
    if ($flatCheck && count($flatCheck) > 0) {
        migrateTextCacheToStructuredHierarchy();
    }

    $count = 0;
    $totalBytes = 0;
    $brokenCachedCount = 0;
    $partialCachedCount = 0;
    $scannedCachedCount = 0;
    $cachedFiles = [];
    $meta = getCacheMetaStore();
    $filesMeta = $meta['files_meta'] ?? [];
    $failedFilesMap = (isset($meta['failed_files']) && is_array($meta['failed_files'])) ? $meta['failed_files'] : [];
    $metaChanged = false;

    // Build subject lookup map from DB if available
    $subjectMap = [];
    if ($pdo) {
        try {
            $table_subs = getAiExamSubjectsTable($pdo);
            $stmt = $pdo->query("SELECT id, name, specialty, year, semester FROM {$table_subs}");
            while ($row = $stmt->fetch(PDO::FETCH_ASSOC)) {
                $subjectMap[intval($row['id'])] = $row;
            }
        } catch (Throwable $e) {}
    }

    if (is_dir($cacheDir)) {
        $iterator = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($cacheDir, RecursiveDirectoryIterator::SKIP_DOTS)
        );
        foreach ($iterator as $f) {
            if ($f->isFile() && $f->getExtension() === 'txt') {
                $count++;
                $sz = $f->getSize();
                $totalBytes += $sz;
                $cleanId = $f->getBasename('.txt');
                $fullPath = str_replace('\\', '/', $f->getPathname());
                $relPath = ltrim(substr($fullPath, strlen(str_replace('\\', '/', $cacheDir))), '/');

                $m = $filesMeta[$cleanId] ?? [];

                // Parse physical directory structure: {specialty}/year_{year}/semester_{semester}/{subject_folder}/{file}.txt
                $pathParts = explode('/', $relPath);
                $pathSpec = $pathParts[0] ?? '';
                $pathYear = null;
                if (isset($pathParts[1]) && preg_match('/year_(\d+)/i', $pathParts[1], $ym)) {
                    $pathYear = intval($ym[1]);
                }
                $pathSem = null;
                if (isset($pathParts[2]) && preg_match('/semester_(\d+)/i', $pathParts[2], $sm)) {
                    $pathSem = intval($sm[1]);
                }
                $pathSubId = null;
                if (isset($pathParts[3]) && preg_match('/^(\d+)_/', $pathParts[3], $subm)) {
                    $pathSubId = intval($subm[1]);
                }

                $subId = !empty($m['subject_id']) ? intval($m['subject_id']) : $pathSubId;
                $dbSub = ($subId && isset($subjectMap[$subId])) ? $subjectMap[$subId] : null;

                // The subjects table is authoritative whenever the file is
                // linked to a subject. Cached metadata is only a fallback.
                $spec = $dbSub['specialty'] ?? ($m['specialty'] ?? $pathSpec);
                if (empty($spec) || !in_array($spec, ['dentistry', 'medicine', 'pre-med', 'unassigned'], true)) {
                    $spec = in_array($pathSpec, ['dentistry', 'medicine', 'pre-med', 'unassigned'], true) ? $pathSpec : 'unassigned';
                }

                // Determine robust year and semester
                $year = isset($dbSub['year']) ? intval($dbSub['year']) : ((isset($m['year']) && $m['year'] !== '') ? intval($m['year']) : ($pathYear ?? 1));
                $semester = isset($dbSub['semester']) ? intval($dbSub['semester']) : ((isset($m['semester']) && $m['semester'] !== '') ? intval($m['semester']) : ($pathSem ?? 1));

                // Pre-Med has only 1 foundation year (normalize to 1 for consistent UI & routing)
                if ($spec === 'pre-med') {
                    $year = 1;
                }

                $subName = $dbSub['name'] ?? ($m['subject_name'] ?? 'مادة دراسية');
                $fileName = $m['file_name'] ?? ('ملف ' . substr($cleanId, 0, 8) . '.pdf');

                // Self-heal filesMeta if metadata was incomplete
                if (empty($m['specialty']) || ($m['specialty'] ?? null) !== $spec || !isset($m['year']) || intval($m['year']) !== $year || !isset($m['semester']) || intval($m['semester']) !== $semester || empty($m['rel_path']) || $m['rel_path'] !== $relPath || ($spec === 'pre-med' && ($m['year'] ?? null) === 0)) {
                    $meta['files_meta'][$cleanId] = array_merge($m, [
                        'subject_name' => $subName,
                        'file_name' => $fileName,
                        'subject_id' => $subId,
                        'specialty' => $spec,
                        'year' => $year,
                        'semester' => $semester,
                        'rel_path' => $relPath,
                        'size_bytes' => $sz,
                        'cached_at' => $m['cached_at'] ?? date('Y-m-d H:i:s', $f->getMTime())
                    ]);
                    $metaChanged = true;
                }

                // Inspect real text quality (cached by size_bytes + quality_version so rule upgrades re-verify once)
                $mNow = $meta['files_meta'][$cleanId] ?? $m;
                $hasFreshQuality = isset($mNow['health_status'], $mNow['word_count'], $mNow['char_count'])
                    && intval($mNow['size_bytes'] ?? -1) === $sz
                    && intval($mNow['quality_version'] ?? 0) === AI_CACHE_QUALITY_VERSION;

                if ($hasFreshQuality) {
                    $quality = [
                        'health_status' => $mNow['health_status'],
                        'reason' => $mNow['health_reason'] ?? '',
                        'word_count' => intval($mNow['word_count']),
                        'char_count' => intval($mNow['char_count']),
                        'pages_total' => $mNow['pages_total'] ?? null,
                        'pages_with_text' => $mNow['pages_with_text'] ?? null
                    ];
                } else {
                    $fullContent = @file_get_contents($f->getPathname());
                    $quality = assessCachedTextQuality($fullContent === false ? '' : $fullContent, $mNow);
                    $meta['files_meta'][$cleanId] = array_merge($mNow, [
                        'subject_name' => $subName,
                        'file_name' => $fileName,
                        'subject_id' => $subId,
                        'specialty' => $spec,
                        'year' => $year,
                        'semester' => $semester,
                        'rel_path' => $relPath,
                        'size_bytes' => $sz,
                        'pages_total' => $quality['pages_total'],
                        'pages_with_text' => $quality['pages_with_text'],
                        'word_count' => $quality['word_count'],
                        'char_count' => $quality['char_count'],
                        'health_status' => $quality['health_status'],
                        'health_reason' => $quality['reason'],
                        'quality_version' => AI_CACHE_QUALITY_VERSION,
                        'cached_at' => $mNow['cached_at'] ?? date('Y-m-d H:i:s', $f->getMTime())
                    ]);
                    $metaChanged = true;
                }

                $healthStatus = $quality['health_status'];
                if ($healthStatus === 'broken_empty' || $healthStatus === 'broken_corrupt') {
                    $brokenCachedCount++;
                } elseif ($healthStatus === 'partial_warning') {
                    $partialCachedCount++;
                } elseif ($healthStatus === 'scanned_pdf') {
                    $scannedCachedCount++;
                }

                $cachedFiles[] = [
                    'file_id' => $cleanId,
                    'subject_name' => $subName,
                    'file_name' => $fileName,
                    'subject_id' => $subId,
                    'specialty' => $spec,
                    'year' => $year,
                    'semester' => $semester,
                    'rel_path' => $relPath,
                    'size_bytes' => $sz,
                    'health_status' => $healthStatus,
                    'health_reason' => $quality['reason'],
                    'word_count' => $quality['word_count'],
                    'char_count' => $quality['char_count'],
                    'pages_total' => $quality['pages_total'],
                    'pages_with_text' => $quality['pages_with_text'],
                    'extractor' => $mNow['extractor'] ?? null,
                    'mtime' => $mNow['cached_at'] ?? date('Y-m-d H:i:s', $f->getMTime()),
                    'size_formatted' => ($sz > 1048576) ? round($sz / 1048576, 2) . ' MB' : round($sz / 1024, 1) . ' KB'
                ];
            }
        }
    }

    if ($metaChanged) {
        saveCacheMetaStore($meta);
    }

    $geminiStore = getGeminiFileCacheStore();
    $geminiCount = count($geminiStore);

    $sizeFormatted = ($totalBytes > 1048576) 
        ? round($totalBytes / 1048576, 2) . ' MB' 
        : round($totalBytes / 1024, 1) . ' KB';

    $uncached = $meta['uncached_files'] ?? [];
    // Attach failure details onto uncached items if they previously failed
    foreach ($uncached as &$uItem) {
        $ufid = $uItem['file_id'] ?? '';
        if ($ufid && isset($failedFilesMap[$ufid])) {
            $uItem['last_error'] = $failedFilesMap[$ufid]['error'] ?? null;
            $uItem['attempts'] = $failedFilesMap[$ufid]['attempts'] ?? 1;
            $uItem['last_attempt_at'] = $failedFilesMap[$ufid]['last_attempt_at'] ?? null;
        }
    }
    unset($uItem);

    $failedFilesList = array_values($failedFilesMap);
    usort($failedFilesList, function($a, $b) {
        return strcmp($b['last_attempt_at'] ?? '', $a['last_attempt_at'] ?? '');
    });

    $driveScraperErr = null;
    $errFile = __DIR__ . '/gemini_keys_data/drive_scraper_error.json';
    if (file_exists($errFile)) {
        $errData = json_decode(@file_get_contents($errFile), true);
        if (is_array($errData) && !empty($errData['timestamp'])) {
            $ts = strtotime($errData['timestamp']);
            if ($ts && (time() - $ts) < 7 * 86400) {
                $driveScraperErr = $errData;
            }
        }
    }

    if (isset($meta['catalog_summary']) && is_array($meta['catalog_summary'])) {
        $catalogSummary = $meta['catalog_summary'];
        $catalogSummary['cached_count'] = $count;
        $catalogSummary['uncached_count'] = count($uncached);
    } else {
        $catalogSummary = [
            'total_subjects' => 0,
            'subjects_with_files' => 0,
            'total_drive_files' => $count + count($uncached),
            'cached_count' => $count,
            'uncached_count' => count($uncached)
        ];
    }

    return [
        'text_cache_count' => $count,
        'text_cache_size_bytes' => $totalBytes,
        'text_cache_size_formatted' => $sizeFormatted,
        'broken_cached_count' => $brokenCachedCount,
        'partial_cached_count' => $partialCachedCount,
        'scanned_cached_count' => $scannedCachedCount,
        'gemini_cached_files_count' => $geminiCount,
        'has_gemini_keys' => count(getGeminiRawApiKeys()) > 0,
        'drive_scraper_error' => $driveScraperErr,
        'cache_dir_path' => 'backend/gemini_keys_data/text_cache/',
        'settings' => $meta,
        'catalog_summary' => $catalogSummary,
        'uncached_files' => $uncached,
        'failed_files' => $failedFilesList,
        'cached_files' => array_reverse($cachedFiles)
    ];
}

// --- GEMINI FILE API RESUMABLE CHUNKED UPLOADER ---
function uploadPdfToGeminiFileApi($filePath, $apiKey, $displayName = 'Textbook Document', $cacheKey = null, $mimeType = 'application/pdf') {
    if (!empty($cacheKey)) {
        $cached = getGeminiCachedFile($cacheKey, $apiKey);
        if ($cached !== null) {
            return [
                'success' => true,
                'file_uri' => $cached['uri'],
                'file_name' => $cached['file_name'],
                'size_bytes' => filesize($filePath),
                'from_cache' => true
            ];
        }
    }

    if (!file_exists($filePath) || filesize($filePath) < 50) {
        return ['success' => false, 'message' => 'File not found or empty.'];
    }

    $fileSize = filesize($filePath);
    $startUrl = "https://generativelanguage.googleapis.com/upload/v1beta/files?key=" . $apiKey;

    // Step 1: Initiate resumable upload session
    $headers = [
        'X-Goog-Upload-Protocol: resumable',
        'X-Goog-Upload-Command: start',
        'X-Goog-Upload-Header-Content-Length: ' . $fileSize,
        'X-Goog-Upload-Header-Content-Type: ' . $mimeType,
        'Content-Type: application/json'
    ];
    $body = json_encode(['file' => ['display_name' => substr($displayName, 0, 60)]]);

    $ch = curl_init($startUrl);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_POST, true);
    curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
    curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
    curl_setopt($ch, CURLOPT_HEADER, true);
    curl_setopt($ch, CURLOPT_TIMEOUT, 30);
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($httpCode !== 200 || empty($response)) {
        return ['success' => false, 'message' => "فشل بدء رفع الملف للمعالجة (HTTP $httpCode)."];
    }

    $uploadUrl = '';
    if (preg_match('/X-Goog-Upload-URL:\s*([^\r\n]+)/i', $response, $m)) {
        $uploadUrl = trim($m[1]);
    }
    if (empty($uploadUrl)) {
        if (preg_match('/upload_id=([^\r\n\s]+)/i', $response, $m)) {
            $uploadUrl = "https://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=" . trim($m[1]) . "&key=" . $apiKey;
        }
    }

    if (empty($uploadUrl)) {
        return ['success' => false, 'message' => "تعذر تجهيز رابط رفع الملف للمعالجة."];
    }

    // Step 2: Upload file in 8MB chunks
    $chunkSize = 8 * 1024 * 1024;
    $offset = 0;
    $handle = fopen($filePath, 'rb');
    if (!$handle) {
        return ['success' => false, 'message' => "Could not open local file for reading."];
    }

    $finalJson = null;
    while ($offset < $fileSize) {
        $chunk = fread($handle, $chunkSize);
        if ($chunk === false) break;
        $chunkLen = strlen($chunk);
        $isLast = ($offset + $chunkLen) >= $fileSize;
        $cmd = $isLast ? 'upload, finalize' : 'upload';

        $chunkHeaders = [
            'Content-Length: ' . $chunkLen,
            'X-Goog-Upload-Offset: ' . $offset,
            'X-Goog-Upload-Command: ' . $cmd,
            'Content-Type: ' . $mimeType
        ];

        $ch = curl_init($uploadUrl);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_POST, true);
        curl_setopt($ch, CURLOPT_POSTFIELDS, $chunk);
        curl_setopt($ch, CURLOPT_HTTPHEADER, $chunkHeaders);
        curl_setopt($ch, CURLOPT_TIMEOUT, 120);
        curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
        $chunkResp = curl_exec($ch);
        curl_close($ch);

        if ($isLast) {
            $finalJson = json_decode($chunkResp, true);
        }

        $offset += $chunkLen;
    }
    fclose($handle);

    if (empty($finalJson) || empty($finalJson['file']['uri'])) {
        return ['success' => false, 'message' => 'اكتمل رفع الملف لكن تعذر التحقق من بياناته.'];
    }

    $fileUri = $finalJson['file']['uri'];
    $fileName = $finalJson['file']['name'];
    $fileState = $finalJson['file']['state'] ?? 'ACTIVE';

    // Step 3: Wait if file is in PROCESSING state
    $waitAttempts = 0;
    while ($fileState === 'PROCESSING' && $waitAttempts < 12) {
        sleep(3);
        $waitAttempts++;
        $chkCh = curl_init("https://generativelanguage.googleapis.com/v1beta/" . $fileName . "?key=" . $apiKey);
        curl_setopt($chkCh, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($chkCh, CURLOPT_TIMEOUT, 15);
        curl_setopt($chkCh, CURLOPT_SSL_VERIFYPEER, true);
        $chkResp = curl_exec($chkCh);
        curl_close($chkCh);
        if ($chkResp) {
            $chkData = json_decode($chkResp, true);
            $fileState = $chkData['state'] ?? 'ACTIVE';
        }
    }

    if (!empty($cacheKey)) {
        setGeminiCachedFile($cacheKey, $fileUri, $fileName, $apiKey, $mimeType);
    }

    return [
        'success' => true,
        'file_uri' => $fileUri,
        'file_name' => $fileName,
        'mime_type' => $mimeType ?: 'application/pdf',
        'owning_api_key' => $apiKey,
        'api_key_hash' => ai_exam_api_key_hash($apiKey),
        'size_bytes' => $fileSize
    ];
}

function deleteGeminiFile($fileNameOrUri, $apiKey) {
    if (empty($fileNameOrUri) || empty($apiKey)) return;
    $fileName = $fileNameOrUri;
    if (strpos($fileName, 'files/') !== false) {
        if (preg_match('#files/[a-zA-Z0-9_-]+#', $fileName, $m)) {
            $fileName = $m[0];
        }
    }
    $delUrl = "https://generativelanguage.googleapis.com/v1beta/" . $fileName . "?key=" . $apiKey;
    $ch = curl_init($delUrl);
    curl_setopt($ch, CURLOPT_CUSTOMREQUEST, 'DELETE');
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_TIMEOUT, 10);
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
    @curl_exec($ch);
    @curl_close($ch);
}

// --- HELPER FUNCTION: EXTRACT DIRECT UPLOADED FILE ---
function performDirectUploadedFileExtraction($fileItem) {
    if (empty($fileItem) || empty($fileItem['data'])) {
        return ['success' => false, 'message' => 'No file data received.'];
    }

    $fileName = $fileItem['name'] ?? 'uploaded_file';
    $fileType = $fileItem['type'] ?? '';
    $rawBase64 = $fileItem['data'];

    // Max 25MB base64 string upload limit guard
    if (strlen($rawBase64) > 25 * 1024 * 1024) {
        return ['success' => false, 'message' => "حجم الملف يتجاوز الحد المسموح (20MB): $fileName"];
    }

    // Strip data URI prefix if present
    if (preg_match('/^data:([^;]+);base64,/', $rawBase64, $m)) {
        if (empty($fileType)) $fileType = $m[1];
        $rawBase64 = substr($rawBase64, strlen($m[0]));
    }

    $binaryData = @base64_decode($rawBase64, true);
    if ($binaryData === false || strlen($binaryData) < 32) {
        return ['success' => false, 'message' => "Invalid base64 payload for file: $fileName"];
    }

    $isImage = (strpos($fileType, 'image/') !== false) || preg_match('/\.(jpg|jpeg|png|webp|gif)$/i', $fileName);
    $isPdf = (strpos($fileType, 'pdf') !== false) || preg_match('/\.pdf$/i', $fileName);

    if ($isImage) {
        $sanitized = sanitizeGeminiImagePayload($binaryData);
        if ($sanitized !== null) {
            return [
                'success' => true,
                'data' => [
                    'text' => '',
                    'images' => [$sanitized]
                ]
            ];
        }
        return ['success' => false, 'message' => "Could not decode image file: $fileName"];
    }

    if ($isPdf) {
        $tempPdf = sys_get_temp_dir() . '/' . uniqid('up_pdf_') . '.pdf';
        file_put_contents($tempPdf, $binaryData);
        $fileSizeBytes = strlen($binaryData);

        // 1. Tier 1: Poppler pdftotext (accurate ToUnicode/Arabic/multi-page) first
        $popplerRes = extractTextWithPopplerPdfToText($tempPdf, 800000);
        $extractedText = $popplerRes['text'];

        // 2. Pure-PHP PDF stream extractor fallback when pdftotext is unavailable
        if (empty(trim($extractedText))) {
            $extractedText = extractTextFromPdfStreamFile($tempPdf, 800000);
        }

        $quality = assessCachedTextQuality($extractedText, array_merge($popplerRes, ['file_name' => $fileName]));
        if ($quality['health_status'] === 'healthy') {
            @unlink($tempPdf);
            return [
                'success' => true,
                'data' => [
                    'text' => cleanAndCondenseExtractedText($extractedText),
                    'images' => []
                ]
            ];
        }

        // Tier 2: Scanned or half-scanned PDF from direct upload -> keep temp file for full-PDF Gemini File API
        return [
            'success' => true,
            'data' => [
                'text' => '',
                'is_scanned_pdf' => true,
                'local_pdf_path' => $tempPdf,
                'size_bytes' => $fileSizeBytes,
                'images' => []
            ]
        ];
    }

    // Default plain text fallback
    $plain = $binaryData;
    if (!@mb_check_encoding($binaryData, 'UTF-8')) {
        $converted = @iconv('UTF-8', 'UTF-8//IGNORE', $binaryData);
        if ($converted !== false && strlen($converted) > 5) {
            $plain = $converted;
        }
    }
    if (strlen(trim($plain)) > 10) {
        return [
            'success' => true,
            'data' => [
                'text' => cleanAndCondenseExtractedText($plain),
                'images' => []
            ]
        ];
    }

    return ['success' => false, 'message' => "Unsupported file type for: $fileName"];
}

// --- HELPER FUNCTION: EXTRACT TEXT FROM DRIVE PDF ---
function performDriveExtraction($driveLink, $meta = []) {
    if (empty($driveLink)) return ['success' => false, 'message' => "No Drive URL provided."];

    $fileId = '';
    if (preg_match('#(?:docs\.google\.com/(?:document|presentation|spreadsheets)/d/|drive\.google\.com/file/d/|drive\.google\.com/open\?id=|[?&]id=)([-\w]{15,})#i', $driveLink, $m)) {
        $fileId = $m[1];
    } elseif (preg_match('#/d/([-\w]{15,})#i', $driveLink, $m)) {
        $fileId = $m[1];
    } elseif (preg_match('/^[-\w]{15,}$/', $driveLink)) {
        $fileId = $driveLink;
    }

    // Resolve the academic context before touching the cache. This prevents a
    // stale client/cache label from surviving a cache hit.
    $meta = enrichCacheMetaFromSubject($meta);

    if (!empty($meta['file_name']) && !isCacheableDocumentFile($meta['file_name'])) {
        return ['success' => false, 'message' => 'ملف وسائط/فيديو غير مخصص لاستخراج النصوص.', 'skipped_media' => true];
    }

    // Check persistent Local Document Text Cache first (0.001s instant retrieval!)
    if (!empty($fileId)) {
        $cachedText = getLocalDocumentTextCache($fileId);
        if ($cachedText !== null) {
            // Self-heal metadata/path only if needed
            syncLocalCacheMetadataIfChanged($fileId, $cachedText, $meta);
            // Scanned PDFs store a marker so prewarm knows they were processed,
            // but actual quiz extraction must resolve/refresh the Gemini File API URI.
            if (strpos($cachedText, '[DOCUMENT_TYPE: SCANNED_PDF_IMAGE_BASED]') !== 0) {
                return [
                    'success' => true,
                    'data' => [
                        'text' => cleanAndCondenseExtractedText($cachedText),
                        'images' => [],
                        'from_cache' => true,
                        'cache_type' => 'local_text_persistent'
                    ]
                ];
            }
        }
    }

    $apiKeys = getGeminiRawApiKeys();
    $cacheKey = !empty($fileId) ? 'gdrive_' . $fileId : null;

    // Check Gemini File API Cache first across ALL active API keys (0.05s response if already uploaded!)
    if (!empty($cacheKey) && !empty($apiKeys)) {
        $cached = getGeminiCachedFileForKeys($cacheKey, $apiKeys);
        if ($cached !== null) {
            return [
                'success' => true,
                'data' => [
                    'text' => '',
                    'is_scanned_pdf' => true,
                    'gemini_file_uri' => $cached['uri'],
                    'gemini_file_name' => $cached['file_name'],
                    'mime_type' => $cached['mime_type'] ?? 'application/pdf',
                    'owning_api_key' => $cached['owning_api_key'] ?? $apiKeys[0],
                    'api_key_hash' => $cached['api_key_hash'] ?? '',
                    'source_drive_link' => $driveLink,
                    'cache_key' => $cacheKey,
                    'from_cache' => true,
                    'images' => []
                ]
            ];
        }
    }

    $tempPdf = sys_get_temp_dir() . '/' . uniqid('pdf_') . '.pdf';
    $downloadRes = downloadGoogleDriveFileToDisk($driveLink, $tempPdf, $meta['file_name'] ?? '');
    
    if (!$downloadRes['success']) {
        @unlink($tempPdf);
        return ['success' => false, 'message' => $downloadRes['message'] ?? "Could not download this Drive file."];
    }

    $fileSizeBytes = filesize($tempPdf);
    $extractedText = '';
    $extractionDetails = ['pages_total' => null, 'pages_with_text' => null, 'extractor' => null];

    $magicHead = @file_get_contents($tempPdf, false, null, 0, 16) ?: '';
    $isPdfFile = (strpos($magicHead, '%PDF') === 0);
    $isZipOffice = (strpos($magicHead, 'PK') === 0);
    $isImageMime = null;
    if (strpos($magicHead, "\x89PNG\r\n\x1a\n") === 0) {
        $isImageMime = 'image/png';
    } elseif (strpos($magicHead, "\xFF\xD8\xFF") === 0) {
        $isImageMime = 'image/jpeg';
    }

    if ($isPdfFile) {
        // Tier 1A: Poppler pdftotext (accurate ToUnicode/Arabic/full-page extraction)
        $popplerRes = extractTextWithPopplerPdfToText($tempPdf, 800000);
        if (!empty($popplerRes['text'])) {
            $extractedText = $popplerRes['text'];
            $extractionDetails = $popplerRes;
        }
        // Tier 1B: Pure-PHP PDF stream extractor fallback (strictly Tj/TJ, no binary dumps)
        if (empty(trim($extractedText))) {
            $phpStreamText = extractTextFromPdfStreamFile($tempPdf, 800000);
            if (!empty(trim($phpStreamText))) {
                $extractedText = $phpStreamText;
                $extractionDetails['extractor'] = 'php_stream';
            }
        }
    } elseif ($isZipOffice) {
        // Tier 1C: Office OpenXML (PPTX, DOCX, XLSX) cleanly spaced and slide-ordered
        $zipRes = extractTextFromOfficeZip($tempPdf, 800000);
        if (!empty($zipRes['text'])) {
            $extractedText = $zipRes['text'];
            $extractionDetails = $zipRes;
        }
    }

    // Validate extracted text quality BEFORE caching:
    // For PDFs, NEVER cache partial/half-scanned text (missing pages, 3+ consecutive
    // textless pages, or <12 words/page) — always escalate the complete PDF to Tier 2 (Gemini File API).
    $quality = assessCachedTextQuality($extractedText, array_merge($meta, $extractionDetails));
    $shouldEscalatePdfToGemini = $isPdfFile && $quality['health_status'] !== 'healthy';
    if (!in_array($quality['health_status'], ['broken_empty', 'broken_corrupt'], true) && !$shouldEscalatePdfToGemini) {
        @unlink($tempPdf);
        if (!empty($fileId)) {
            $cacheMeta = array_merge($meta, [
                'pages_total' => $extractionDetails['pages_total'],
                'pages_with_text' => $extractionDetails['pages_with_text'],
                'extractor' => $extractionDetails['extractor']
            ]);
            setLocalDocumentTextCache($fileId, $extractedText, $cacheMeta);
        }
        return [
            'success' => true,
            'data' => [
                'text' => cleanAndCondenseExtractedText($extractedText),
                'images' => []
            ]
        ];
    }

    // Tier 2: Scanned / Half-scanned PDF or Image-disguised-as-PDF -> upload complete file across active Gemini keys
    $apiKeys = getGeminiRawApiKeys();
    $geminiUploadMime = $isPdfFile ? 'application/pdf' : $isImageMime;
    if ($geminiUploadMime !== null && !empty($apiKeys) && file_exists($tempPdf)) {
        $displayName = !empty($meta['file_name']) ? $meta['file_name'] : 'Scanned Course Document';
        $upRes = uploadPdfToGeminiWithKeyFallback($tempPdf, $apiKeys, $displayName, $cacheKey, $geminiUploadMime);
        @unlink($tempPdf);

        if ($upRes['success']) {
            if (!empty($fileId)) {
                $scanMeta = array_merge($meta, [
                    'pages_total' => $extractionDetails['pages_total'],
                    'pages_with_text' => $extractionDetails['pages_with_text'] ?? 0,
                    'extractor' => 'gemini_scanned'
                ]);
                setLocalDocumentTextCache($fileId, "[DOCUMENT_TYPE: SCANNED_PDF_IMAGE_BASED]\n[GEMINI_FILE_URI: {$upRes['file_uri']}]\n[GEMINI_FILE_NAME: {$upRes['file_name']}]", $scanMeta);
            }
            return [
                'success' => true,
                'data' => [
                    'text' => '',
                    'is_scanned_pdf' => true,
                    'gemini_file_uri' => $upRes['file_uri'],
                    'gemini_file_name' => $upRes['file_name'],
                    'mime_type' => $geminiUploadMime,
                    'owning_api_key' => $upRes['owning_api_key'] ?? $apiKeys[0],
                    'api_key_hash' => $upRes['api_key_hash'] ?? '',
                    'source_drive_link' => $driveLink,
                    'cache_key' => $cacheKey,
                    'images' => []
                ]
            ];
        }
    }

    @unlink($tempPdf);
    $failMsg = (!$isPdfFile && !$isZipOffice && $isImageMime === null)
        ? 'صيغة الملف الثنائية غير مدعومة لاستخراج النصوص تلقائياً (يُفضّل تحويله إلى PDF أو PPTX).'
        : 'تعذر استخراج النص أو رفع الملف للمعالجة الذكية';
    return [
        'success' => false,
        'message' => $failMsg,
        'data' => [
            'text' => '',
            'is_scanned_pdf' => $isPdfFile,
            'cache_key' => $cacheKey,
            'size_bytes' => $fileSizeBytes,
            'images' => []
        ]
    ];
}

// --- ACTION 1: EXTRACT TEXT FROM DRIVE PDF ---
if ($action === 'extract') {
    $driveLink = $_GET['url'] ?? '';
    $res = performDriveExtraction($driveLink);
    sendResponse($res['success'], $res['data'] ?? $res['message']);
}

// Helper function to recursively scrape Google Drive embedded folderview with explicit status
function fetchDriveFolderWithStatus($folderId, $depth = 0) {
    if ($depth > 2) {
        return ['ok' => true, 'files' => [], 'http_code' => 200, 'error' => null];
    }
    $url = "https://drive.google.com/embeddedfolderview?id=" . urlencode($folderId) . "#list";

    $ch = curl_init($url);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_FOLLOWLOCATION, true);
    curl_setopt($ch, CURLOPT_TIMEOUT, 10);
    curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 4);
    curl_setopt($ch, CURLOPT_USERAGENT, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36');
    $html = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $effectiveUrl = (string) curl_getinfo($ch, CURLINFO_EFFECTIVE_URL);
    $curlErr = curl_error($ch);
    curl_close($ch);

    $isAuthRedirect = (stripos($effectiveUrl, 'accounts.google.com') !== false)
        || (stripos((string)$html, 'ServiceLogin') !== false && stripos((string)$html, 'flip-entries') === false);

    if ($httpCode !== 200 || empty($html) || $isAuthRedirect) {
        // Log rate-limiting, auth redirects, or server errors for admin monitoring
        if ($httpCode === 429 || $httpCode === 403 || $httpCode >= 500 || $httpCode === 0 || $isAuthRedirect) {
            $errFile = __DIR__ . '/gemini_keys_data/drive_scraper_error.json';
            @file_put_contents($errFile, json_encode([
                'timestamp' => date('Y-m-d H:i:s'),
                'http_code' => $httpCode,
                'folder_id' => $folderId,
                'auth_redirect' => $isAuthRedirect,
                'curl_error' => $curlErr ?: null
            ], JSON_PRETTY_PRINT));
        }
        return [
            'ok' => false,
            'files' => [],
            'http_code' => $httpCode,
            'error' => $isAuthRedirect ? 'Google Drive auth redirect' : ($curlErr ?: "HTTP {$httpCode}")
        ];
    }

    $results = [];
    $allOk = true;
    $lastErr = null;
    if (preg_match_all('/<div class="flip-entry"[^>]*id="entry-([^"]+)"[\s\S]*?<a[^>]*href="([^"]+)"[\s\S]*?<div class="flip-entry-title"[^>]*>(.*?)<\/div>/i', $html, $matches, PREG_SET_ORDER)) {
        foreach ($matches as $m) {
            $entryId = $m[1];
            $link = $m[2];
            $title = html_entity_decode(trim($m[3]), ENT_QUOTES | ENT_HTML5, 'UTF-8');

            if (strpos($link, 'embeddedfolderview') !== false || strpos($link, 'folders') !== false) {
                // Subfolder -> Recursively fetch up to depth 2
                if ($depth < 2) {
                    $subRes = fetchDriveFolderWithStatus($entryId, $depth + 1);
                    if (!$subRes['ok']) {
                        $allOk = false;
                        $lastErr = $subRes['error'];
                    }
                    $results = array_merge($results, $subRes['files']);
                }
            } else {
                // File
                $results[] = [
                    'id' => $entryId,
                    'name' => $title,
                    'url' => 'https://drive.google.com/file/d/' . $entryId . '/view'
                ];
            }
        }
    }
    return ['ok' => $allOk, 'files' => $results, 'http_code' => $httpCode, 'error' => $lastErr];
}

function fetchDriveFolderRecursive($folderId, $prefix = '', $depth = 0) {
    $res = fetchDriveFolderWithStatus($folderId, $depth);
    return $res['files'];
}

/**
 * Acquires a non-blocking exclusive lock for cache catalog sync / cron_sync
 * so concurrent runs cannot overwrite cache_meta.json or stampede Google Drive.
 */
function acquireCacheSyncLock() {
    $dir = __DIR__ . '/gemini_keys_data';
    if (!is_dir($dir)) @mkdir($dir, 0777, true);
    $lockPath = $dir . '/cache_sync.lock';
    $fp = @fopen($lockPath, 'c+');
    if (!$fp) return null;
    if (!@flock($fp, LOCK_EX | LOCK_NB)) {
        @fclose($fp);
        return false;
    }
    @ftruncate($fp, 0);
    @fwrite($fp, date('Y-m-d H:i:s') . " pid=" . getmypid() . "\n");
    @fflush($fp);
    return $fp;
}

function releaseCacheSyncLock($fp) {
    if (is_resource($fp)) {
        @flock($fp, LOCK_UN);
        @fclose($fp);
    }
}

/**
 * Parallel Google Drive embeddedfolderview scraper using curl_multi.
 * Scrapes 200+ folders in ~10-15s instead of 90-120s serial, eliminating Nginx/Cloudflare 504s.
 */
function fetchDriveFoldersBatch($folderIds, $depth = 0, $concurrency = 8) {
    $uniqueIds = array_values(array_unique(array_filter(array_map('trim', (array)$folderIds))));
    $results = [];
    if (empty($uniqueIds)) return $results;
    if ($depth > 2) {
        foreach ($uniqueIds as $fid) {
            $results[$fid] = ['ok' => true, 'files' => [], 'http_code' => 200, 'error' => null];
        }
        return $results;
    }

    if (!function_exists('curl_multi_init')) {
        foreach ($uniqueIds as $fid) {
            $results[$fid] = fetchDriveFolderWithStatus($fid, $depth);
        }
        return $results;
    }

    $concurrency = max(1, min(12, intval($concurrency)));
    $subfoldersByParent = []; // parentFolderId => [subFolderId, ...]
    $allSubfolderIds = [];

    foreach (array_chunk($uniqueIds, $concurrency) as $chunk) {
        $mh = curl_multi_init();
        $handles = [];
        foreach ($chunk as $fid) {
            $url = "https://drive.google.com/embeddedfolderview?id=" . urlencode($fid) . "#list";
            $ch = curl_init($url);
            curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
            curl_setopt($ch, CURLOPT_FOLLOWLOCATION, true);
            curl_setopt($ch, CURLOPT_TIMEOUT, 10);
            curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 4);
            curl_setopt($ch, CURLOPT_USERAGENT, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36');
            curl_multi_add_handle($mh, $ch);
            $handles[$fid] = $ch;
        }

        $running = null;
        do {
            $mrc = curl_multi_exec($mh, $running);
            if ($running > 0) {
                $sel = curl_multi_select($mh, 0.2);
                if ($sel === -1) usleep(10000);
            }
        } while ($running > 0 && $mrc === CURLM_OK);

        foreach ($handles as $fid => $ch) {
            $html = curl_multi_getcontent($ch);
            $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
            $effectiveUrl = (string)curl_getinfo($ch, CURLINFO_EFFECTIVE_URL);
            $curlErr = curl_error($ch);
            curl_multi_remove_handle($mh, $ch);
            curl_close($ch);

            $isAuthRedirect = (stripos($effectiveUrl, 'accounts.google.com') !== false)
                || (stripos((string)$html, 'ServiceLogin') !== false && stripos((string)$html, 'flip-entries') === false);

            if ($httpCode !== 200 || empty($html) || $isAuthRedirect) {
                if ($httpCode === 429 || $httpCode === 403 || $httpCode >= 500 || $httpCode === 0 || $isAuthRedirect) {
                    $errFile = __DIR__ . '/gemini_keys_data/drive_scraper_error.json';
                    @file_put_contents($errFile, json_encode([
                        'timestamp' => date('Y-m-d H:i:s'),
                        'http_code' => $httpCode,
                        'folder_id' => $fid,
                        'auth_redirect' => $isAuthRedirect,
                        'curl_error' => $curlErr ?: null
                    ], JSON_PRETTY_PRINT));
                }
                $results[$fid] = [
                    'ok' => false,
                    'files' => [],
                    'http_code' => $httpCode,
                    'error' => $isAuthRedirect ? 'Google Drive auth redirect' : ($curlErr ?: "HTTP {$httpCode}")
                ];
                continue;
            }

            $files = [];
            if (preg_match_all('/<div class="flip-entry"[^>]*id="entry-([^"]+)"[\s\S]*?<a[^>]*href="([^"]+)"[\s\S]*?<div class="flip-entry-title"[^>]*>(.*?)<\/div>/i', $html, $matches, PREG_SET_ORDER)) {
                foreach ($matches as $m) {
                    $entryId = $m[1];
                    $link = $m[2];
                    $title = html_entity_decode(trim($m[3]), ENT_QUOTES | ENT_HTML5, 'UTF-8');

                    if (strpos($link, 'embeddedfolderview') !== false || strpos($link, 'folders') !== false) {
                        if ($depth < 2) {
                            $subfoldersByParent[$fid][] = $entryId;
                            $allSubfolderIds[] = $entryId;
                        }
                    } else {
                        $files[] = [
                            'id' => $entryId,
                            'name' => $title,
                            'url' => 'https://drive.google.com/file/d/' . $entryId . '/view'
                        ];
                    }
                }
            }
            $results[$fid] = ['ok' => true, 'files' => $files, 'http_code' => $httpCode, 'error' => null];
        }
        curl_multi_close($mh);
    }

    if (!empty($allSubfolderIds) && $depth < 2) {
        $subResults = fetchDriveFoldersBatch($allSubfolderIds, $depth + 1, $concurrency);
        foreach ($subfoldersByParent as $parentFid => $childIds) {
            foreach ($childIds as $cid) {
                $subRes = $subResults[$cid] ?? ['ok' => false, 'files' => [], 'error' => 'Subfolder scrape missing'];
                if (!$subRes['ok']) {
                    $results[$parentFid]['ok'] = false;
                    $results[$parentFid]['error'] = $subRes['error'];
                }
                if (!empty($subRes['files'])) {
                    $results[$parentFid]['files'] = array_merge($results[$parentFid]['files'], $subRes['files']);
                }
            }
        }
    }

    return $results;
}

function getDriveFolderCacheDir() {
    $dir = __DIR__ . '/gemini_keys_data/text_cache';
    if (!is_dir($dir)) {
        @mkdir($dir, 0755, true);
    }
    return $dir;
}

function fetchDriveFolderCached($folderId, $forceRefresh = false, &$scrapeOk = null) {
    if (empty($folderId)) {
        $scrapeOk = true;
        return [];
    }

    $cacheDir = getDriveFolderCacheDir();
    $cacheFile = $cacheDir . '/dfolder_' . preg_replace('/[^a-zA-Z0-9_-]/', '', $folderId) . '.json';
    $cacheTtl = 180; // 3 minutes TTL for fast updates without Google rate limits

    // Check if fresh cache exists
    if (!$forceRefresh && file_exists($cacheFile)) {
        $age = time() - filemtime($cacheFile);
        if ($age < $cacheTtl) {
            $data = json_decode(file_get_contents($cacheFile), true);
            if (is_array($data)) {
                $scrapeOk = true;
                return $data;
            }
        }
    }

    // Live scrape from Google Drive
    $res = fetchDriveFolderWithStatus($folderId);
    if ($res['ok']) {
        $scrapeOk = true;
        @file_put_contents($cacheFile, json_encode($res['files'], JSON_UNESCAPED_UNICODE));
        return $res['files'];
    }

    $scrapeOk = false;
    // Safety Fallback (Stale-on-Error): If live scrape returned 429, timed out, or failed,
    // preserve and serve the previous cached data so students never experience broken pages!
    if (file_exists($cacheFile)) {
        $data = json_decode(file_get_contents($cacheFile), true);
        if (is_array($data) && count($data) > 0) {
            return $data;
        }
    }

    return [];
}

// --- CHAPTER ORDER REGISTRY HELPERS (fileId-keyed, survives manual Drive uploads & renames) ---
function dent2025_chapter_orders_path() {
    $dir = dirname(__DIR__) . '/dent2025_study_data';
    if (!is_dir($dir)) {
        @mkdir($dir, 0755, true);
    }
    return $dir . '/chapter_orders.json';
}

function dent2025_load_chapter_orders() {
    $path = dent2025_chapter_orders_path();
    if (!file_exists($path)) return [];
    $raw = @file_get_contents($path);
    if (!$raw) return [];
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function dent2025_save_chapter_orders($orders) {
    $path = dent2025_chapter_orders_path();
    $json = json_encode($orders, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($json === false) return false;
    $tmp = $path . '.tmp.' . getmypid() . '.' . mt_rand(1000, 9999);
    if (@file_put_contents($tmp, $json, LOCK_EX) === false) {
        return false;
    }
    if (!@rename($tmp, $path)) {
        @unlink($tmp);
        return @file_put_contents($path, $json, LOCK_EX) !== false;
    }
    return true;
}

function dent2025_apply_chapter_order($folderId, $files, $includeHidden = false) {
    if (!is_array($files)) return [];
    $orders = dent2025_load_chapter_orders();
    $entry = $orders[$folderId] ?? null;
    $items = (is_array($entry) && isset($entry['items']) && is_array($entry['items'])) ? $entry['items'] : [];
    $hasCuratedOrder = count($items) > 0;

    $metaById = [];
    foreach ($items as $idx => $it) {
        if (!is_array($it)) continue;
        $fid = trim((string)($it['file_id'] ?? ''));
        if ($fid === '') continue;
        $metaById[$fid] = [
            'order_index' => $idx,
            'display_name' => trim((string)($it['display_name'] ?? '')),
            'hidden' => !empty($it['hidden']),
        ];
    }

    $result = [];
    foreach ($files as $f) {
        if (!is_array($f)) continue;
        $fid = trim((string)($f['id'] ?? ''));
        if ($fid !== '' && isset($metaById[$fid])) {
            $m = $metaById[$fid];
            if (!$includeHidden && $m['hidden']) {
                continue;
            }
            $f['order_index'] = $m['order_index'];
            $f['display_name'] = $m['display_name'];
            $f['hidden'] = $m['hidden'];
            $f['is_new'] = false;
        } else {
            $f['order_index'] = null;
            $f['display_name'] = '';
            $f['hidden'] = false;
            $f['is_new'] = $hasCuratedOrder;
        }
        $result[] = $f;
    }

    usort($result, function($a, $b) {
        $oa = $a['order_index'];
        $ob = $b['order_index'];
        if ($oa !== null && $ob !== null) return $oa <=> $ob;
        if ($oa !== null) return -1;
        if ($ob !== null) return 1;
        return strnatcasecmp((string)($a['name'] ?? ''), (string)($b['name'] ?? ''));
    });

    return $result;
}

function dent2025_check_folder_rbac($pass, $folderId, $reqSpec = null, $reqYear = null, $reqSem = null) {
    if (dent2025_check_rbac_permission($pass, 'manage_passwords')) {
        return true;
    }
    $spec = $reqSpec ? strtolower(trim((string)$reqSpec)) : null;
    $year = ($reqYear !== null && $reqYear !== '') ? intval($reqYear) : null;
    $sem = ($reqSem !== null && $reqSem !== '') ? intval($reqSem) : null;
    if (($spec === null || $year === null || $sem === null) && function_exists('getAiExamPDO')) {
        try {
            $pdo = getAiExamPDO();
            if ($pdo) {
                $tableSubs = getAiExamSubjectsTable($pdo);
                $stmt = $pdo->prepare("SELECT specialty, year, semester FROM {$tableSubs} WHERE chapters_folder_id = ? OR materials_folder_id = ? LIMIT 1");
                $stmt->execute([$folderId, $folderId]);
                $row = $stmt->fetch(PDO::FETCH_ASSOC);
                if ($row) {
                    $spec = strtolower(trim((string)($row['specialty'] ?? '')));
                    $year = isset($row['year']) ? intval($row['year']) : null;
                    $sem = isset($row['semester']) ? intval($row['semester']) : null;
                }
            }
        } catch (Throwable $e) {}
    }
    return ai_exam_has_quiz_permission($pass, ['edit_basic_subject', 'edit_core_subject'], $spec, $year, $sem);
}

// --- ACTION 1.5: LIST CHAPTERS NATIVELY FROM GOOGLE DRIVE ---
if ($action === 'list_chapters') {
    $folderId = $_GET['folder_id'] ?? '';
    $forceRefresh = !empty($_GET['refresh']) || !empty($_GET['nocache']);
    $wantHidden = !empty($_GET['include_hidden']);
    
    if (preg_match('/folders\/([a-zA-Z0-9_-]+)/', $folderId, $matches)) {
        $folderId = $matches[1];
    } elseif (preg_match('/id=([a-zA-Z0-9_-]+)/', $folderId, $matches)) {
        $folderId = $matches[1];
    }
    $folderId = preg_replace('/[^a-zA-Z0-9_-]/', '', (string)$folderId);
    
    if (empty($folderId)) {
        sendResponse(false, "No valid folder ID provided.");
    }

    $includeHidden = false;
    if ($wantHidden) {
        $pass = ai_exam_read_passkey();
        if (ai_exam_caller_has_any_quiz_perm($pass, ['edit_basic_subject', 'edit_core_subject'])) {
            $includeHidden = true;
        }
    }
    
    $files = fetchDriveFolderCached($folderId, $forceRefresh);
    $ordered = dent2025_apply_chapter_order($folderId, $files, $includeHidden);
    sendResponse(true, $ordered);
}

// --- ACTION 1.6: SAVE CHAPTER ORDER (Admin + Scoped Subject Leaders) ---
if ($action === 'save_chapter_order') {
    $pass = ai_exam_read_passkey();
    $folderId = preg_replace('/[^a-zA-Z0-9_-]/', '', (string)($JSON_INPUT['folder_id'] ?? $_POST['folder_id'] ?? ''));
    if ($folderId === '') {
        sendResponse(false, 'Missing valid folder_id.');
    }
    if (!dent2025_check_folder_rbac($pass, $folderId, $JSON_INPUT['specialty'] ?? null, $JSON_INPUT['year'] ?? null, $JSON_INPUT['semester'] ?? null)) {
        http_response_code(403);
        sendResponse(false, 'Unauthorized for this subject context.');
    }
    $rawItems = $JSON_INPUT['items'] ?? null;
    if (!is_array($rawItems)) {
        sendResponse(false, 'Missing items array.');
    }
    $cleanItems = [];
    $seen = [];
    foreach ($rawItems as $it) {
        if (!is_array($it)) continue;
        $fid = preg_replace('/[^a-zA-Z0-9_-]/', '', (string)($it['file_id'] ?? ''));
        if ($fid === '' || isset($seen[$fid])) continue;
        $seen[$fid] = true;
        $disp = trim((string)($it['display_name'] ?? ''));
        if (mb_strlen($disp, 'UTF-8') > 200) {
            $disp = mb_substr($disp, 0, 200, 'UTF-8');
        }
        $cleanItems[] = [
            'file_id' => $fid,
            'display_name' => $disp,
            'hidden' => !empty($it['hidden']),
        ];
    }
    $info = dent2025_get_passkey_info($pass);
    $actor = $info['label'] ?? ($info['role'] ?? 'admin');
    $orders = dent2025_load_chapter_orders();
    $orders[$folderId] = [
        'updated_at' => date('c'),
        'updated_by' => $actor,
        'items' => $cleanItems,
    ];
    if (!dent2025_save_chapter_orders($orders)) {
        sendResponse(false, 'Failed to write chapter_orders.json.');
    }
    sendResponse(true, ['folder_id' => $folderId, 'count' => count($cleanItems)]);
}

// --- ACTION 1.7: APPEND SINGLE CHAPTER TO ORDER (Bot / Webhook helper) ---
if ($action === 'append_chapter_order') {
    $pass = ai_exam_read_passkey();
    $folderId = preg_replace('/[^a-zA-Z0-9_-]/', '', (string)($JSON_INPUT['folder_id'] ?? $_POST['folder_id'] ?? ''));
    $fileId = preg_replace('/[^a-zA-Z0-9_-]/', '', (string)($JSON_INPUT['file_id'] ?? $_POST['file_id'] ?? ''));
    if ($folderId === '' || $fileId === '') {
        sendResponse(false, 'Missing folder_id or file_id.');
    }
    if (!dent2025_check_folder_rbac($pass, $folderId, $JSON_INPUT['specialty'] ?? null, $JSON_INPUT['year'] ?? null, $JSON_INPUT['semester'] ?? null)) {
        http_response_code(403);
        sendResponse(false, 'Unauthorized for this subject context.');
    }
    $disp = trim((string)($JSON_INPUT['display_name'] ?? ''));
    $orders = dent2025_load_chapter_orders();
    $items = (isset($orders[$folderId]['items']) && is_array($orders[$folderId]['items'])) ? $orders[$folderId]['items'] : [];
    $exists = false;
    foreach ($items as $it) {
        if (($it['file_id'] ?? '') === $fileId) { $exists = true; break; }
    }
    if (!$exists) {
        $items[] = ['file_id' => $fileId, 'display_name' => $disp, 'hidden' => false];
        $info = dent2025_get_passkey_info($pass);
        $orders[$folderId] = [
            'updated_at' => date('c'),
            'updated_by' => $info['label'] ?? ($info['role'] ?? 'bot'),
            'items' => $items,
        ];
        if (!dent2025_save_chapter_orders($orders)) {
            sendResponse(false, 'Failed to write chapter_orders.json.');
        }
    }
    sendResponse(true, ['folder_id' => $folderId, 'file_id' => $fileId, 'appended' => !$exists, 'count' => count($items)]);
}

// --- ACTION 1.8: AI AUTO-ORDER SUGGESTION (Uses syllabus + cached text_cache + Gemini cascade) ---
if ($action === 'ai_suggest_chapter_order') {
    $pass = ai_exam_read_passkey();
    $folderId = preg_replace('/[^a-zA-Z0-9_-]/', '', (string)($JSON_INPUT['folder_id'] ?? $_POST['folder_id'] ?? $_GET['folder_id'] ?? ''));
    $matFolderId = preg_replace('/[^a-zA-Z0-9_-]/', '', (string)($JSON_INPUT['materials_folder_id'] ?? $_POST['materials_folder_id'] ?? ''));
    $subjectName = trim((string)($JSON_INPUT['subject_name'] ?? ''));
    if ($folderId === '') {
        sendResponse(false, 'Missing valid folder_id.');
    }
    if (!dent2025_check_folder_rbac($pass, $folderId, $JSON_INPUT['specialty'] ?? null, $JSON_INPUT['year'] ?? null, $JSON_INPUT['semester'] ?? null)) {
        http_response_code(403);
        sendResponse(false, 'Unauthorized for this subject context.');
    }
    if (empty($API_KEYS)) {
        sendResponse(false, 'No Gemini API keys configured.');
    }

    // Look up materials_folder_id & subject name from DB if not provided
    if (($matFolderId === '' || $subjectName === '') && function_exists('getAiExamPDO')) {
        try {
            $pdo = getAiExamPDO();
            if ($pdo) {
                $tableSubs = getAiExamSubjectsTable($pdo);
                $stmt = $pdo->prepare("SELECT name, materials_folder_id FROM {$tableSubs} WHERE chapters_folder_id = ? LIMIT 1");
                $stmt->execute([$folderId]);
                $row = $stmt->fetch(PDO::FETCH_ASSOC);
                if ($row) {
                    if ($subjectName === '') $subjectName = (string)($row['name'] ?? '');
                    if ($matFolderId === '') $matFolderId = preg_replace('/[^a-zA-Z0-9_-]/', '', (string)($row['materials_folder_id'] ?? ''));
                }
            }
        } catch (Throwable $e) {}
    }

    $files = fetchDriveFolderCached($folderId, true);
    if (!is_array($files) || count($files) === 0) {
        sendResponse(false, 'No files found in this folder.');
    }

    $fileSummaries = [];
    $validIds = [];
    foreach ($files as $f) {
        $fid = preg_replace('/[^a-zA-Z0-9_-]/', '', (string)($f['id'] ?? ''));
        if ($fid === '') continue;
        $validIds[$fid] = $f;
        $cachedTxt = getLocalDocumentTextCache($fid);
        $snippet = '';
        if (is_string($cachedTxt) && $cachedTxt !== '') {
            $snippet = mb_substr(preg_replace('/\s+/u', ' ', trim($cachedTxt)), 0, 350, 'UTF-8');
        }
        $fileSummaries[] = [
            'file_id' => $fid,
            'name' => (string)($f['name'] ?? ''),
            'snippet' => $snippet,
        ];
    }

    $syllabusContext = '';
    if ($matFolderId !== '') {
        $matFiles = fetchDriveFolderCached($matFolderId, false);
        if (is_array($matFiles)) {
            foreach ($matFiles as $mf) {
                $mName = (string)($mf['name'] ?? '');
                if (preg_match('/(specification|distribution|schedule|outline|syllabus|plan)/i', $mName)) {
                    $mfid = preg_replace('/[^a-zA-Z0-9_-]/', '', (string)($mf['id'] ?? ''));
                    $mTxt = $mfid ? getLocalDocumentTextCache($mfid) : null;
                    if (is_string($mTxt) && $mTxt !== '') {
                        $syllabusContext .= "\n--- Syllabus: {$mName} ---\n" . mb_substr(preg_replace('/\s+/u', ' ', trim($mTxt)), 0, 2500, 'UTF-8');
                        if (strlen($syllabusContext) > 4000) break;
                    }
                }
            }
        }
    }

    $prompt = "You are organizing university medical/dental course lecture chapters into their TRUE chronological teaching order (NOT upload date).\n"
        . "Subject: " . ($subjectName ?: 'Unknown') . "\n"
        . ($syllabusContext !== '' ? "Official Syllabus / Schedule Context:\n{$syllabusContext}\n\n" : "")
        . "Rules:\n"
        . "1. Include EVERY file_id from the input list exactly once.\n"
        . "2. Place Practical / TBL / CBL / Study Guide files immediately after their matching Theory lecture.\n"
        . "3. Assign confidence: 'high' (matches syllabus or explicit lecture number), 'medium' (inferred from topic/series), or 'low' (uncertain).\n"
        . "4. Provide a very brief reason (<= 10 words).\n"
        . "Return ONLY valid JSON: {\"ordered\": [{\"file_id\": \"...\", \"confidence\": \"high|medium|low\", \"reason\": \"...\"}]}\n\n"
        . "Files:\n" . json_encode($fileSummaries, JSON_UNESCAPED_UNICODE);

    $payload = [
        'contents' => [['parts' => [['text' => $prompt]]]],
        'generationConfig' => [
            'temperature' => 0.1,
            'responseMimeType' => 'application/json',
        ],
    ];
    $modelsToTry = !empty($GEMINI_MODELS) ? $GEMINI_MODELS : ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest', 'gemini-3-flash-preview', 'gemini-3.8-flash'];
    $cascade = callGeminiCascade($payload, $API_KEYS, $modelsToTry, 0, 45, true);
    if (empty($cascade['success'])) {
        sendResponse(false, 'AI ordering failed: ' . ($cascade['error'] ?? 'Unknown Gemini error'));
    }

    $rawText = $cascade['json']['candidates'][0]['content']['parts'][0]['text'] ?? '';
    $parsed = json_decode($rawText, true);
    if (!is_array($parsed) && preg_match('/\{[\s\S]*\}/', $rawText, $jm)) {
        $parsed = json_decode($jm[0], true);
    }
    $rawOrdered = (is_array($parsed) && isset($parsed['ordered']) && is_array($parsed['ordered'])) ? $parsed['ordered'] : [];

    $final = [];
    $seen = [];
    foreach ($rawOrdered as $row) {
        if (!is_array($row)) continue;
        $fid = preg_replace('/[^a-zA-Z0-9_-]/', '', (string)($row['file_id'] ?? ''));
        if ($fid === '' || !isset($validIds[$fid]) || isset($seen[$fid])) continue;
        $seen[$fid] = true;
        $conf = strtolower(trim((string)($row['confidence'] ?? 'medium')));
        if (!in_array($conf, ['high', 'medium', 'low'], true)) $conf = 'medium';
        $final[] = [
            'file_id' => $fid,
            'confidence' => $conf,
            'reason' => trim((string)($row['reason'] ?? '')),
        ];
    }
    foreach ($validIds as $fid => $f) {
        if (!isset($seen[$fid])) {
            $final[] = ['file_id' => $fid, 'confidence' => 'low', 'reason' => 'Not ranked by AI'];
        }
    }

    sendResponse(true, ['ordered' => $final, 'model' => $cascade['model'] ?? '']);
}

function sanitizeGeminiImagePayload($imageInput) {
    if (empty($imageInput)) {
        return null;
    }

    // Fast return if already sanitized array
    if (is_array($imageInput) && !empty($imageInput['mimeType']) && !empty($imageInput['data']) && is_string($imageInput['data'])) {
        if (strlen($imageInput['data']) < 12000000) {
            return [
                'mimeType' => $imageInput['mimeType'],
                'data' => $imageInput['data']
            ];
        }
    }

    $rawData = null;
    $mimeType = null;

    if (is_array($imageInput)) {
        if (!empty($imageInput['data']) && is_string($imageInput['data'])) {
            $rawData = $imageInput['data'];
            $mimeType = $imageInput['mimeType'] ?? null;
        }
    } elseif (is_string($imageInput)) {
        $rawData = $imageInput;
    }

    if ($rawData === null) {
        return null;
    }

    if (is_string($rawData) && preg_match('/^data:(image\/[^;]+);base64,/', $rawData, $matches)) {
        $mimeType = $matches[1];
        $rawData = substr($rawData, strlen($matches[0]));
    }

    if (is_string($rawData) && preg_match('/^[A-Za-z0-9\/\+=]+$/', $rawData)) {
        $decoded = @base64_decode($rawData, true);
        if ($decoded !== false && strlen($decoded) > 64) {
            $rawData = $decoded;
        }
    }

    if (!is_string($rawData) || strlen($rawData) < 64) {
        return null;
    }

    if ($mimeType === null) {
        if (strncmp($rawData, "\xFF\xD8\xFF", 3) === 0) {
            $mimeType = 'image/jpeg';
        } elseif (strncmp($rawData, "\x89PNG\r\n\x1a\n", 8) === 0) {
            $mimeType = 'image/png';
        } elseif (strncmp($rawData, "GIF87a", 6) === 0 || strncmp($rawData, "GIF89a", 6) === 0) {
            $mimeType = 'image/gif';
        } elseif (strncmp($rawData, "RIFF", 4) === 0 && substr($rawData, 8, 4) === 'WEBP') {
            $mimeType = 'image/webp';
        }
    }

    if ($mimeType === null && function_exists('getimagesizefromstring')) {
        $info = @getimagesizefromstring($rawData);
        if ($info !== false && !empty($info['mime'])) {
            $mimeType = $info['mime'];
        }
    }

    if ($mimeType === null) {
        return null;
    }

    // Smart server-side downscaling for oversized mobile phone photos
    if (function_exists('imagecreatefromstring')) {
        $resource = @imagecreatefromstring($rawData);
        if ($resource !== false) {
            $origW = imagesx($resource);
            $origH = imagesy($resource);
            $maxDim = 2400; // High resolution to preserve fine exam text and numbers
            if ($origW > $maxDim || $origH > $maxDim || strlen($rawData) > 1500000) {
                $scale = min($maxDim / max(1, $origW), $maxDim / max(1, $origH));
                if ($scale < 1.0) {
                    $newW = (int)round($origW * $scale);
                    $newH = (int)round($origH * $scale);
                    $resized = imagecreatetruecolor($newW, $newH);
                    $white = imagecolorallocate($resized, 255, 255, 255);
                    imagefill($resized, 0, 0, $white);
                    imagecopyresampled($resized, $resource, 0, 0, 0, 0, $newW, $newH, $origW, $origH);
                    ob_start();
                    imagejpeg($resized, null, 85);
                    $compressed = ob_get_clean();
                    imagedestroy($resized);
                    if ($compressed && strlen($compressed) > 64) {
                        $rawData = $compressed;
                        $mimeType = 'image/jpeg';
                    }
                }
            }
            @imagedestroy($resource);
        }
    }

    $encoded = base64_encode($rawData);
    // 10MB base64 ceiling allows high-res document scans without hitting Gemini REST limits
    if (strlen($encoded) > 10000000) {
        return null;
    }

    return [
        'mimeType' => $mimeType,
        'data' => $encoded
    ];
}

function detectQuizQuestionLanguage($question, $options = [], $explanation = '') {
    $sample = (string)$question . ' ' . implode(' ', is_array($options) ? $options : []) . ' ' . (string)$explanation;
    preg_match_all('/[\x{0600}-\x{06FF}]/u', $sample, $arabicMatches);
    preg_match_all('/[A-Za-z]/', $sample, $latinMatches);
    return count($arabicMatches[0] ?? []) > count($latinMatches[0] ?? []) ? 'ar' : 'en';
}

function normalizeQuizLanguage($language, $question, $options = [], $explanation = '') {
    $value = strtolower(trim((string)$language));
    if ($value === 'arabic' || $value === 'العربية') return 'ar';
    if ($value === 'english') return 'en';
    if ($value === 'ar' || $value === 'en') return $value;
    return detectQuizQuestionLanguage($question, $options, $explanation);
}

function summarizeQuizLanguage($questions) {
    $arabic = 0;
    $english = 0;
    foreach (is_array($questions) ? $questions : [] as $question) {
        if (($question['language'] ?? '') === 'ar') $arabic++;
        else $english++;
    }
    return $arabic > $english ? 'ar' : 'en';
}

/**
 * Detect questions testing administrative metadata, course specifications, course plans,
 * CLOs, grading policies, attendance, or non-exam filler.
 * Note: Clinical/medical plans (e.g. "treatment plan", "management plan") are legitimate academic content and preserved.
 */
function isAdministrativeOrPlanNonExamQuestion($questionText, $options = [], $explanation = '') {
    $sample = (string)$questionText . ' ' . implode(' ', is_array($options) ? $options : []) . ' ' . (string)$explanation;

    // Course specifications & descriptions
    if (preg_match('/\b(?:course\s+(?:specifications?|specs?|description|syllabus|overview|code|credit\s+hours?))\b/i', $sample) ||
        preg_match('/(?:توصيف\s+المقرر|مواصفات\s+المقرر|وصف\s+المقرر|رمز\s+المقرر|الساعات\s+المعتمدة)/u', $sample)) {
        return true;
    }

    // Learning outcomes (CLOs, ILOs, PLOs)
    if (preg_match('/\b(?:course\s+learning\s+outcomes?|intended\s+learning\s+outcomes?|program\s+learning\s+outcomes?)\b/i', $sample) ||
        preg_match('/\b(?:CLO|CLOs|ILO|ILOs|PLO|PLOs)\s*[:#\d\.\-]/i', $sample) ||
        preg_match('/(?:مخرجات\s+التعلم|أهداف\s+المقرر|الكفايات\s+المستهدفة)/u', $sample) ||
        preg_match('/\bby\s+the\s+end\s+of\s+this\s+(?:course|lecture|unit)\b/i', $sample)) {
        return true;
    }

    // Course / Study / Semester / Lecture Plans & Agendas (protect clinical treatment/management/care plans)
    if (preg_match('/\b(?:course\s+plan|study\s+plan|lecture\s+plan|lesson\s+plan|semester\s+plan|curriculum\s+plan|syllabus\s+plan|teaching\s+plan|weekly\s+schedule|lecture\s+schedule|course\s+outline|lecture\s+outline)\b/i', $sample) ||
        preg_match('/(?:خطة\s+المقرر|الخطة\s+الدراسية|خطة\s+المادة|خطة\s+الفصل|الخطة\s+التدريسية|جدول\s+المحاضرات\s+الأسبوعي|مخطط\s+المقرر|مخطط\s+المحاضرة)/u', $sample)) {
        return true;
    }

    // Question stem specifically asking about "plan of the course" or "course outline" or "agenda"
    if (preg_match('/\b(?:in\s+the\s+course\s+outline|according\s+to\s+the\s+course\s+outline|agenda\s+of\s+this\s+lecture)\b/i', (string)$questionText)) {
        return true;
    }

    // Grading, exam weighting, marks distribution
    if (preg_match('/\b(?:grade\s+distribution|grading\s+(?:policy|scale|breakdown|criteria)|weight\s+of\s+the\s+(?:midterm|final)\s+exam|percentage\s+of\s+(?:the\s+)?final\s+exam|percentage\s+of\s+(?:the\s+)?midterm)\b/i', $sample) ||
        preg_match('/(?:توزيع\s+الدرجات|درجة\s+أعمال\s+السنة|سياسة\s+التقييم)/u', $sample)) {
        return true;
    }

    // Attendance, absence, denial (DN)
    if (preg_match('/\b(?:attendance\s+policy|absence\s+(?:policy|limit|percentage)|denial\s+rules?|DN\s+percentage|DN\s+limit)\b/i', $sample) ||
        preg_match('/(?:نسبة\s+الغياب|سياسة\s+الحضور|الحرمان\s+من\s+الاختبار|الإنذار\s+الأكاديمي)/u', $sample)) {
        return true;
    }

    // Faculty contact info & recommended textbooks
    if (preg_match('/\b(?:course\s+coordinator|instructor\s+email|office\s+hours|recommended\s+textbooks?|prescribed\s+textbooks?)\b/i', $sample) ||
        preg_match('/(?:منسق\s+المقرر|أستاذ\s+المقرر|المرجع\s+الرئيسي|الكتاب\s+المقرر)/u', $sample)) {
        return true;
    }

    return false;
}

function performGeminiSingleBatch($data, $API_KEYS, $batchNum = 1, $totalBatches = 1) {
    global $GEMINI_MODELS;
    $hasFileUri = !empty($data['gemini_file_uri']) || (!empty($data['gemini_file_uris']) && is_array($data['gemini_file_uris']));
    $modelsToTry = !empty($GEMINI_MODELS) ? $GEMINI_MODELS : ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest', 'gemini-3-flash-preview', 'gemini-3.8-flash'];

    $mode = $data['mode'] ?? 'ai_generation';
    $isPastExamFilter = ($mode === 'past_exam_filter');
    $text = $data['text'] ?? '';
    $geminiFileUri = $data['gemini_file_uri'] ?? null;
    $geminiFileItems = [];
    if (!empty($data['gemini_file_items']) && is_array($data['gemini_file_items'])) {
        $geminiFileItems = $data['gemini_file_items'];
    } elseif (!empty($data['gemini_file_uris']) && is_array($data['gemini_file_uris'])) {
        foreach ($data['gemini_file_uris'] as $u) {
            if (!empty($u)) $geminiFileItems[] = ['uri' => $u, 'mime_type' => 'application/pdf'];
        }
    } elseif (!empty($geminiFileUri)) {
        $geminiFileItems[] = ['uri' => $geminiFileUri, 'mime_type' => 'application/pdf'];
    }
    $difficulty = $data['difficulty'] ?? 'medium';
    $numQuestions = (int)($data['numQuestions'] ?? 10);
    $pageRange = $data['pageRange'] ?? '';
    $focusArea = $data['focusArea'] ?? '';
    $opts = $data['options'] ?? [];
    $includeExcept = !empty($opts['except']);
    $includeStatements = !empty($opts['statements']);
    $includeCases = !empty($opts['cases']);
    $questionTypes = $opts['questionTypes'] ?? 'mcq';
    $targetChapters = $data['targetChapters'] ?? [];

    if (empty($text) && empty($data['images']) && empty($geminiFileItems)) {
        return ['success' => false, 'message' => "No text, files, or past exam images provided for generation."];
    }

    $spec = strtolower(trim($data['specialty'] ?? ''));
    $subjectTitle = trim($data['subjectName'] ?? '');
    
    if ($spec === 'pre-med' || strpos($spec, 'pre') !== false) {
        $persona = "Act as an expert university professor and lead examiner for Pre-Medical students (Year 1 foundation sciences: English, Biology, Chemistry, Physics, Biostatistics, and Medical Terminology).";
    } elseif ($spec === 'dentistry') {
        $persona = "Act as an expert university professor and clinical examiner for Dental Medicine & Surgery students.";
    } elseif ($spec === 'medicine') {
        $persona = "Act as an expert university professor and clinical examiner for Human Medicine & Clinical Sciences students.";
    } else {
        $persona = "Act as an expert academic university professor and examiner for medical, dental, and pre-med students.";
    }

    $languageRules = "CRITICAL LANGUAGE & ACADEMIC FORMATTING RULES:\n";
    $languageRules .= "1. MATCH SOURCE LANGUAGE STRICTLY (100% UNIFIED THROUGHOUT):\n";
    $languageRules .= "   - The language of EVERYTHING (question text, options, and EXPLANATION) MUST strictly match the language of the source document:\n";
    $languageRules .= "   - For ENGLISH course materials (Dentistry, Medicine, Pre-Med, Anatomy, Operative Dentistry, Pathology, Pharmacology, Biology, Chemistry, English, etc.): The question, all 4 options, and the 'explanation' field MUST BE 100% IN PROFESSIONAL ACADEMIC ENGLISH. Provide a detailed, high-yield educational breakdown in English explaining why the correct answer is scientifically accurate and why the other choices are incorrect. NEVER output Arabic explanations for English material.\n";
    $languageRules .= "   - For ARABIC course materials (Islamic Culture, Arabic Language, etc.): The question, options, and 'explanation' field MUST BE 100% IN ARABIC.\n";
    $languageRules .= "   - UNIFIED LANGUAGE: Never mix languages between questions and their explanations.\n";
    $languageRules .= "2. Return a per-question 'language' field: 'en' for English or 'ar' for Arabic.\n";
    $languageRules .= "3. Return 'correctIndex' as the authoritative zero-based option index. Return 'correctAnswer' as the complete matching option for compatibility.\n";
    $languageRules .= "4. Do not prefix option text with A., B., C., or D.; the viewer adds answer markers automatically.\n";

    if ($isPastExamFilter) {
        $targetChaptersStr = !empty($targetChapters) ? implode("\n- ", $targetChapters) : 'All Selected Course Topics';
        $prompt = $persona . "\n";
        $prompt .= "You are provided with real past examination papers (photos, scans, or text) from university tests.\n";
        $prompt .= "You are given the list of TARGET CHAPTERS / LECTURES that the student is currently studying:\n";
        $prompt .= "- " . $targetChaptersStr . "\n\n";
        $prompt .= "CRITICAL TASK & CURATION RULES:\n";
        $prompt .= "1. FULL EXAM PAPER SCAN: Carefully examine every single question across the entire provided past exam material from start to finish.\n";
        $prompt .= "2. TARGET TOPIC MATCHING: Extract every question that belongs to any of the TARGET CHAPTERS listed above (up to {$numQuestions} questions).\n";
        $prompt .= "3. STRICT TOPIC FILTERING: If a question belongs to ANY OTHER CHAPTER NOT IN THE TARGET LIST, COMPLETELY DISCARD IT.\n";
        $prompt .= "4. OCR & TYPO CLEANING: Intelligently fix scanning artifacts, misread letters, and typographical errors in past exam stems without altering the academic meaning.\n";
        $prompt .= "5. VERIFIED ANSWER DEDUCTION: Ignore any handwritten student scribbles or pencil marks on scanned exams. Scientifically verify the 100% accurate correct answer.\n";
        $prompt .= "6. NON-MCQ CONVERSION & ASTERISK (*) RULE: If a question was fill-in-the-blank, matching, or short-answer, convert it into a standard 4-option MCQ with high-yield, plausible distractors and prefix the question with an asterisk '*'.\n";
        $prompt .= "7. STRICT EXCLUSION OF COURSE SPECIFICATIONS, SYLLABI, COURSE PLANS, AND ADMINISTRATIVE NON-EXAM CONTENT:\n";
        $prompt .= "   - COMPLETELY IGNORE AND DISCARD any questions, slides, or notes testing course specifications (توصيف المقرر), course descriptions, course codes, or credit hours.\n";
        $prompt .= "   - NEVER test course plans (خطة المقرر), study plans, lecture plans, syllabi, weekly timetables, or agendas. Do NOT think of, reference, or formulate questions about plans.\n";
        $prompt .= "   - NEVER test Course Learning Outcomes (CLOs, ILOs, PLOs), grade distributions, attendance / DN policies, faculty contacts, or recommended textbook lists.\n";
        $prompt .= "   - DO NOT formulate or output a plan. Immediately output pure questions matching the JSON schema.\n";
        $prompt .= "\n========================================================================\n";
        $prompt .= "MANDATORY DISTRACTOR ENGINEERING & ANTI-LENGTH BIAS RULES (ZERO TOLERANCE):\n";
        $prompt .= "1. STRICT WORD-COUNT & LENGTH PARITY:\n";
        $prompt .= "   - ALL 4 OPTIONS (A, B, C, D) MUST BE OF STRICTLY EQUAL LENGTH (within ±25% word count of each other).\n";
        $prompt .= "   - NEVER produce a long, elaborate, highly detailed correct answer while making the 3 distractors short, generic words or fragments.\n";
        $prompt .= "   - REVERSE LENGTH BIAS: In at least 40% to 50% of the questions, intentionally make an INCORRECT DISTRACTOR the longest and most detailed option. This completely eliminates the giveaway where students pick the longest option.\n";
        $prompt .= "2. HIGH-DISCRIMINATION, LECTURE-SPECIFIC DISTRACTORS (NO EASY GIVEAWAYS):\n";
        $prompt .= "   - Every single distractor must be a real, academically accurate scientific concept, clinical entity, or anatomical structure directly mentioned in the SAME lecture deck or topic.\n";
        $prompt .= "   - Distractors MUST NOT be silly, fabricated, or absurdly incorrect choices that anyone can easily eliminate without studying.\n";
        $prompt .= "   - For anatomical questions: distractors must be other real anatomical structures in the exact same region.\n";
        $prompt .= "   - For disease/pathology questions: distractors must be real differential diagnoses, other stages, or related clinical conditions.\n";
        $prompt .= "   - For dental materials/pharmacology: distractors must be real materials, real drug classes, or real mechanisms from the same subject.\n";
        $prompt .= "3. SYNTACTIC & GRAMMATICAL PARALLELISM:\n";
        $prompt .= "   - All 4 options must share identical grammatical form (e.g., all 4 start with an action verb, or all 4 are noun phrases, or all 4 are complete clinical sentences).\n";
        $prompt .= "   - Never use absolute giveaway words ('always', 'never', 'all of the above', 'none of the above') in distractors.\n";
        $prompt .= "4. RANDOMIZED INITIAL ANSWER POSITION:\n";
        $prompt .= "   - Evenly distribute the correct answer across option positions (A, B, C, D) so there is zero position bias.\n";
        $prompt .= "========================================================================\n";
        $prompt .= $languageRules . "\n";
        if ($pageRange) $prompt .= "PAGE / UNIT CONSTRAINT: Focus questions strictly on pages / unit: " . $pageRange . ".\n";
        if ($focusArea) $prompt .= "Additional student focus: " . $focusArea . "\n";
        $prompt .= "\nCRITICAL: Return ONLY a raw JSON array matching this exact schema:\n";
        $prompt .= '[{"type": "mcq|tf", "language": "en|ar", "question": "Question text in the source language", "options":["Choice 1", "Choice 2", "Choice 3", "Choice 4"], "correctIndex": 0, "correctAnswer": "Choice 1", "explanation": "Detailed explanation in the SAME language as the source document", "assignedChapter": "Target Chapter"}]';
        if (!empty($text)) $prompt .= "\n\nPast Exam Text/Data:\n" . $text;
    } else {
        $difficultyInstructions = "";
        if ($difficulty === 'easy') {
            $difficultyInstructions = "DIFFICULTY LEVEL: EASY (Foundational Recall & Core Concepts).\n- Focus on core definitions, basic classifications, standard terminology, and primary high-yield facts.";
        } elseif ($difficulty === 'hard') {
            $difficultyInstructions = "DIFFICULTY LEVEL: HARD (Advanced & In-Depth Clinical Thinking).\n- Focus on subtle distinctions, tricky clinical distractors, mechanisms, and clinical problem-solving.";
        } else {
            $difficultyInstructions = "DIFFICULTY LEVEL: MEDIUM (Standard University Exam Level).\n- Focus on conceptual understanding, mechanisms, comparative analysis, and standard examination questions.";
        }

        $promptInstructions = "- Include standard MCQs (4 options: A, B, C, D).\n";
        if ($includeExcept) $promptInstructions .= "- Include 'EXCEPT' or 'NOT' questions (capitalize negative words clearly).\n";
        if ($includeStatements) $promptInstructions .= "- Include 'Statement 1 & 2' (Two statements) questions.\n";
        if ($includeCases) $promptInstructions .= "- Include Clinical Vignettes / Applied Case scenarios appropriate for the subject.\n";
        if (strpos($questionTypes, 'truefalse') !== false) $promptInstructions .= "- Include True/False questions.\n";

        $prompt = $persona . "\n";
        if ($subjectTitle) $prompt .= "Target Subject: " . $subjectTitle . "\n";
        $prompt .= "Create exactly {$numQuestions} UNIQUE, high-yield academic questions based STRICTLY on the source document text/slides.\n";
        if ($totalBatches > 1) {
            $prompt .= "This is BATCH {$batchNum} of {$totalBatches}. Ensure all questions in this batch are completely distinct and cover diverse topics across the material.\n";
        }

        $subjectLower = strtolower($subjectTitle);
        $domainGuidance = "";

        if (preg_match('/english|reading|writing|eap|grammar|esl|ielts|vocabulary/i', $subjectLower)) {
            $domainGuidance = "STRICT SUBJECT DOMAIN (Academic English / EAP):\n- Focus on reading comprehension, vocabulary in context, synthesis, paragraph structure, thesis/hypothesis formulation, grammar, and transition/discourse markers.\n- Do NOT drift into unrelated clinical domains (e.g. patient empathy/ethics) unless explicitly taught in the text.";
        } elseif (preg_match('/islamic|fiqh|hadith|tafseer|quran|arabic|لغة عربية|ثقافة إسلامية|فقه|عقيدة/i', $subjectLower)) {
            $domainGuidance = "STRICT SUBJECT DOMAIN (Islamic Studies & Arabic Language):\n- All questions, choices, and explanations must be 100% in pure Arabic.\n- Focus on key rulings (أحكام), linguistic rules (قواعد نحوية وبلاغية), principles (أصول), and classical textual comprehension.";
        } elseif (preg_match('/chem|physic|math|biostat|calculus|organic|bio-stat/i', $subjectLower)) {
            $domainGuidance = "STRICT SUBJECT DOMAIN (Physical Sciences, Chemistry, & Biostatistics):\n- Focus on quantitative principles, molecular structures, functional groups, reaction mechanisms, physical laws, statistical tests, and formula applications with exact numerical clarity.";
        } elseif (preg_match('/dent|oral|prostho|endo|perio|ortho|operative|dental|amelo|tooth|teeth/i', $subjectLower)) {
            $domainGuidance = "STRICT SUBJECT DOMAIN (Dental Medicine & Surgery):\n- Focus on dental anatomy, oral histological landmarks, operative techniques, dental biomaterials, diagnostic signs, treatment protocols, and clinical dental case scenarios.";
        } else {
            $domainGuidance = "STRICT SUBJECT DOMAIN (Medical, Biomedical, & Clinical Sciences):\n- Focus on anatomical structures, physiological pathways, disease pathophysiology, diagnostic criteria, pharmacological mechanisms, and applied clinical cases.";
        }

        $previousQuestionStems = $data['previousQuestionStems'] ?? [];
        if (!empty($previousQuestionStems) && is_array($previousQuestionStems)) {
            $prompt .= "\nCRITICAL ANTI-DUPLICATION & CONCEPT DIVERSITY (DO NOT RE-TEST THESE CONCEPTS):\n";
            $prompt .= "The following questions/concepts have ALREADY been generated in earlier batches:\n";
            foreach (array_slice($previousQuestionStems, -20) as $prevStem) {
                $prompt .= "- " . $prevStem . "\n";
            }
            $prompt .= "DO NOT duplicate, rephrase, or re-test any of the concepts, mechanisms, transition markers, or definitions listed above.\n";
            $prompt .= "You MUST test completely distinct topics, structures, reactions, vocabulary, and units from across the document.\n";
        }

        $prompt .= "\nDOCUMENT COVERAGE & PROPORTIONAL DISTRIBUTION:\n";
        $prompt .= "- Systematically traverse the entire substantive academic material from the start of real instructional content to the end.\n";
        $prompt .= "- Distribute questions evenly across all major units, lectures, or sections. Skip introductory admin/syllabus/plan slides and do NOT cluster questions in the introductory pages.\n";

        $prompt .= "\nCRITICAL EXCLUSION OF COURSE SPECIFICATIONS, SYLLABI, COURSE PLANS & NON-EXAM METADATA (ZERO-TOLERANCE):\n";
        $prompt .= "- ABSOLUTE BAN ON COURSE SPECIFICATIONS & SYLLABI: NEVER formulate questions about course specifications (توصيف / مواصفات المقرر), course descriptions, course codes, credit hours, department details, or academic regulations.\n";
        $prompt .= "- NO COURSE PLANS / STUDY PLANS / AGENDAS: NEVER ask questions about the course plan (خطة المقرر / الخطة الدراسية), lecture plan, lesson plan, weekly timetable, semester schedule, or agenda. Do NOT think of, reference, test, or generate questions about plans. (Clinical 'treatment plans' or 'management plans' in patient care are valid academic topics, but administrative course/study plans are strictly forbidden).\n";
        $prompt .= "- NO COURSE LEARNING OUTCOMES (CLOs / ILOs / PLOs): NEVER test introductory learning outcomes, competencies, or objective slides (e.g. 'By the end of this lecture students will be able to...').\n";
        $prompt .= "- NO GRADING, EXAM WEIGHTS, OR ATTENDANCE POLICIES: NEVER generate questions asking about grade distributions, exam marks percentages (e.g. midterm 20%, final 50%), attendance requirements, or denial (DN / حرمان) rules.\n";
        $prompt .= "- NO FACULTY CONTACTS OR TEXTBOOK REFERENCES: NEVER ask about lecturer/professor names, emails, office hours, recommended textbooks, or bibliography lists.\n";
        $prompt .= "- SKIP INTRODUCTORY SLIDES ENTIRELY: Always skip the introductory slide deck overhead (title slides, faculty logos, table of contents/agenda, course specifications, course plan, learning outcomes, and references). Begin question generation strictly from the actual instructional, medical, dental, and scientific material.\n";
        $prompt .= "- NO PLANNING PREAMBLE OR PLAN OUTPUT: Do NOT formulate or output a plan. Do not think of a test plan or output any planning thoughts. Immediately produce only pure, high-yield examination questions in the required JSON array.\n";

        $prompt .= "\n" . $domainGuidance . "\n";

        $prompt .= "\nGRAMMAR & LINGUISTIC UNAMBIGUITY:\n";
        $prompt .= "- Avoid dialect-dependent rules or controversial regional nuances (such as British vs. American collective noun subject-verb agreement, e.g. 'the team is' vs 'the team are').\n";
        $prompt .= "- All grammar, science, and syntax questions must test universally accepted, unambiguous academic facts where exactly one choice is unequivocally correct.\n";

        $prompt .= "\nCONTENT QUALITY & HIGH-YIELD TARGETING:\n";
        $prompt .= "- Focus on meaningful academic concepts: mechanisms of action, diagnostic criteria, clinical classifications, cause-and-effect relationships, and distinctions.\n";
        $prompt .= "- Avoid trivial filler (e.g. textbook author bios, publication years, or isolated meaningless numbers).\n";
        $prompt .= "- Strict Exam Authenticity: Questions must resemble genuine university midterm and final examination questions testing scientific mastery, never administrative or organizational metadata.\n";

        $prompt .= "\n========================================================================\n";
        $prompt .= "MANDATORY DISTRACTOR ENGINEERING & ANTI-LENGTH BIAS RULES (ZERO TOLERANCE):\n";
        $prompt .= "1. STRICT WORD-COUNT & LENGTH PARITY:\n";
        $prompt .= "   - ALL 4 OPTIONS (A, B, C, D) MUST BE OF STRICTLY EQUAL LENGTH (within ±25% word count of each other).\n";
        $prompt .= "   - NEVER produce a long, elaborate, highly detailed correct answer while making the 3 distractors short, generic words or fragments.\n";
        $prompt .= "   - REVERSE LENGTH BIAS: In at least 40% to 50% of the questions, intentionally make an INCORRECT DISTRACTOR the longest and most detailed option. This completely eliminates the giveaway where students pick the longest option.\n";
        $prompt .= "2. HIGH-DISCRIMINATION, LECTURE-SPECIFIC DISTRACTORS (NO EASY GIVEAWAYS):\n";
        $prompt .= "   - Every single distractor must be a real, academically accurate scientific concept, clinical entity, or anatomical structure directly mentioned in the SAME lecture deck or topic.\n";
        $prompt .= "   - Distractors MUST NOT be silly, fabricated, or absurdly incorrect choices that anyone can easily eliminate without studying.\n";
        $prompt .= "   - For anatomical questions: distractors must be other real anatomical structures in the exact same region.\n";
        $prompt .= "   - For disease/pathology questions: distractors must be real differential diagnoses, other stages, or related clinical conditions.\n";
        $prompt .= "   - For dental materials/pharmacology: distractors must be real materials, real drug classes, or real mechanisms from the same subject.\n";
        $prompt .= "3. SYNTACTIC & GRAMMATICAL PARALLELISM:\n";
        $prompt .= "   - All 4 options must share identical grammatical form (e.g., all 4 start with an action verb, or all 4 are noun phrases, or all 4 are complete clinical sentences).\n";
        $prompt .= "   - Never use absolute giveaway words ('always', 'never', 'all of the above', 'none of the above') in distractors.\n";
        $prompt .= "4. RANDOMIZED INITIAL ANSWER POSITION:\n";
        $prompt .= "   - Evenly distribute the correct answer across option positions (A, B, C, D) so there is zero position bias.\n";
        $prompt .= "========================================================================\n";

        $prompt .= "\nSTRICT FIELD ISOLATION & PURITY:\n";
        $prompt .= "- The 'question' string and 'options' array must contain ONLY the question stem and the 4 choices.\n";
        $prompt .= "- NEVER output prefix tags or explanation notes (e.g. 'Explanation: ...') inside the 'question' or 'options' fields.\n";
        $prompt .= "- ALL rationales and educational breakdowns must strictly live inside the 'explanation' property in the source document's language (100% English for English material, 100% Arabic for Arabic material).\n";

        $prompt .= "\n" . $difficultyInstructions . "\n";
        $prompt .= $languageRules . "\n";
        if ($pageRange) $prompt .= "PAGE / UNIT CONSTRAINT: Focus questions strictly on pages / unit: " . $pageRange . ". Do not generate questions outside these pages/units.\n";
        if ($focusArea) $prompt .= "Focus specifically on: " . $focusArea . "\n";
        $prompt .= $promptInstructions;
        $prompt .= "\nCRITICAL: Return ONLY a raw JSON array without markdown blocks. Format must be exactly:\n";
        $prompt .= '[{"type": "mcq|tf", "language": "en|ar", "question": "Question text in the source language", "options":["Choice 1", "Choice 2", "Choice 3", "Choice 4"], "correctIndex": 0, "correctAnswer": "Choice 1", "explanation": "Detailed high-yield educational breakdown in the SAME language as the source document explaining why the correct choice is accurate and refuting distractors", "assignedChapter": "Chapter / Unit Name"}]';
        if (!empty($text)) $prompt .= "\n\nSource Document Text:\n" . $text;
    }

    $parts = [];
    foreach ($geminiFileItems as $fItem) {
        $fUri = is_array($fItem) ? ($fItem['uri'] ?? '') : (string)$fItem;
        $fMime = is_array($fItem) ? ($fItem['mime_type'] ?? 'application/pdf') : 'application/pdf';
        if (!empty($fUri)) {
            $parts[] = [
                "fileData" => [
                    "mimeType" => $fMime ?: "application/pdf",
                    "fileUri" => $fUri
                ]
            ];
        }
    }
    $validImages = [];
    if (!empty($data['images']) && is_array($data['images'])) {
        foreach ($data['images'] as $b64Img) {
            $sanitized = sanitizeGeminiImagePayload($b64Img);
            if ($sanitized !== null) $validImages[] = $sanitized;
            if (count($validImages) >= 16) break;
        }
    }

    foreach ($validImages as $imageData) {
        $parts[] = [
            "inlineData" => [
                "mimeType" => $imageData['mimeType'],
                "data" => $imageData['data']
            ]
        ];
    }
    $parts[] = ["text" => $prompt];

    $payload = json_encode([
        "contents" => [
            ["parts" => $parts]
        ],
        "generationConfig" => [
            "temperature" => ($difficulty === 'hard') ? 0.45 : 0.3,
            "maxOutputTokens" => 16384,
            "responseMimeType" => "application/json",
            "thinkingConfig" => [
                "thinkingLevel" => "medium"
            ]
        ]
    ]);

    $cascade = callGeminiCascade($payload, $API_KEYS, $modelsToTry, $numQuestions, 60);
    $response = $cascade['response'];
    $httpCode = $cascade['http_code'];
    $lastErrorMsg = $cascade['error'];

    if (!$cascade['success'] || $httpCode !== 200 || empty($response)) {
        return ['success' => false, 'message' => "حدث خطأ في خدمة المعالجة الذكية: " . $lastErrorMsg];
    }

    $jsonRes = json_decode($response, true);
    if (isset($jsonRes['error'])) {
        return ['success' => false, 'message' => "حدث خطأ في المعالجة الذكية: " . $jsonRes['error']['message']];
    }

    $rawContent = $jsonRes['candidates'][0]['content']['parts'][0]['text'] ?? '';
    $cleanJson = preg_replace('/^```(?:json)?\s*/im', '', $rawContent);
    $cleanJson = preg_replace('/\s*```$/m', '', $cleanJson);
    $cleanJson = trim($cleanJson);

    // Multi-strategy resilient JSON extraction
    $parsedQuestions = json_decode($cleanJson, true);

    // Strategy 2: Remove trailing commas
    if (!$parsedQuestions) {
        $noTrailingCommas = preg_replace('/,\s*([\]\}])/m', '$1', $cleanJson);
        $parsedQuestions = json_decode($noTrailingCommas, true);
    }

    // Strategy 3: Repair truncated array bracket closure
    if (!$parsedQuestions) {
        $lastBrace = strrpos($cleanJson, '}');
        if ($lastBrace !== false) {
            $repaired = substr($cleanJson, 0, $lastBrace + 1) . "\n]";
            $firstBracket = strpos($repaired, '[');
            if ($firstBracket !== false) {
                $repaired = substr($repaired, $firstBracket);
                $parsedQuestions = json_decode($repaired, true);
            }
        }
    }

    // Strategy 4: Direct regex extraction of individual question objects
    if (!$parsedQuestions) {
        if (preg_match_all('/\{\s*"type"\s*:\s*"[^"]+"[\s\S]*?"explanation"\s*:\s*"[^"]*"(?:\s*,\s*"assignedChapter"\s*:\s*"[^"]*")?\s*\}/', $cleanJson, $objMatches)) {
            $parsedQuestions = [];
            foreach ($objMatches[0] as $rawObj) {
                $item = json_decode($rawObj, true);
                if ($item && !empty($item['question'])) {
                    $parsedQuestions[] = $item;
                }
            }
        }
    }

    // Strategy 5: Wrapper object unpacking
    if (is_array($parsedQuestions) && !isset($parsedQuestions[0])) {
        if (!empty($parsedQuestions['questions']) && is_array($parsedQuestions['questions'])) {
            $parsedQuestions = $parsedQuestions['questions'];
        } elseif (!empty($parsedQuestions['quiz']) && is_array($parsedQuestions['quiz'])) {
            $parsedQuestions = $parsedQuestions['quiz'];
        } elseif (!empty($parsedQuestions['data']) && is_array($parsedQuestions['data'])) {
            $parsedQuestions = $parsedQuestions['data'];
        }
    }

    if (!is_array($parsedQuestions) || empty($parsedQuestions)) {
        return ['success' => false, 'message' => "Failed to parse questions JSON from model response."];
    }

    $validated = [];
    $invalidQuestions = 0;
    foreach ($parsedQuestions as $q) {
        if (!is_array($q)) continue;
        $qText = trim($q['question'] ?? '');
        if (empty($qText)) continue;

        if (isAdministrativeOrPlanNonExamQuestion($qText, $q['options'] ?? [], $q['explanation'] ?? '')) {
            $invalidQuestions++;
            continue;
        }
        
        $opts = $q['options'] ?? [];
        if (!is_array($opts) || count($opts) < 2) {
            $invalidQuestions++;
            continue;
        }
        $opts = array_values(array_filter(array_map(function($option) {
            return trim((string)$option);
        }, $opts), function($option) {
            return $option !== '';
        }));
        if (count($opts) < 2) {
            $invalidQuestions++;
            continue;
        }

        // Leaked Arabic Explanation / Artifact Sanitizer
        // If question or options are in English but contain accidental Arabic explanation notes (e.g. "توضيح الإجابة: ..."),
        // strip them from question & options and ensure they are captured in explanation.
        $leakedArabicNotes = [];
        if (preg_match('/[a-zA-Z]{4,}/', $qText)) {
            // Check if question stem has leaked Arabic prefix/suffix
            if (preg_match('/(?:توضيح|الشرح|ملاحظة|تفسير)[\s\S]*?[\x{0600}-\x{06FF}]+/u', $qText, $arabicMatch)) {
                $leakedArabicNotes[] = trim($arabicMatch[0]);
                $qText = trim(str_replace($arabicMatch[0], '', $qText));
            }

            // Check each option for leaked Arabic explanation
            $cleanOpts = [];
            foreach ($opts as $optStr) {
                if (preg_match('/(?:توضيح|الشرح|ملاحظة|تفسير)[\s\S]*?[\x{0600}-\x{06FF}]+/u', $optStr, $optArabicMatch)) {
                    $leakedArabicNotes[] = trim($optArabicMatch[0]);
                    $optStr = trim(str_replace($optArabicMatch[0], '', $optStr));
                }
                $cleanOpts[] = $optStr;
            }
            $opts = $cleanOpts;
        }
        
        $correct = trim((string)($q['correctAnswer'] ?? ''));
        $resolvedIndex = null;
        if (isset($q['correctIndex']) && is_numeric($q['correctIndex'])) {
            $candidateIndex = (int)$q['correctIndex'];
            if ($candidateIndex >= 0 && $candidateIndex < count($opts)) {
                $resolvedIndex = $candidateIndex;
            }
        }

        if ($resolvedIndex === null && $correct !== '') {
            // Backward-compatible resolution for older exams that only stored correctAnswer.
            $exactIndex = array_search($correct, $opts, true);
            if ($exactIndex !== false) {
                $resolvedIndex = (int)$exactIndex;
            } else {
                $letterMap = ['A' => 0, 'B' => 1, 'C' => 2, 'D' => 3, 'E' => 4, 'F' => 5, 'G' => 6, 'H' => 7];
                $arLetterMap = ['أ' => 0, 'ا' => 0, 'ب' => 1, 'ج' => 2, 'د' => 3, 'هـ' => 4, 'ه' => 4, 'و' => 5, 'ز' => 6, 'ح' => 7];
                $upper = strtoupper(trim(preg_replace('/[\.\)\:\-\s]+$/', '', $correct)));
                if (isset($letterMap[$upper]) && isset($opts[$letterMap[$upper]])) {
                    $resolvedIndex = $letterMap[$upper];
                } elseif (isset($arLetterMap[$correct]) && isset($opts[$arLetterMap[$correct]])) {
                    $resolvedIndex = $arLetterMap[$correct];
                } else {
                    $cleanCorrect = trim(preg_replace('/^[a-zA-Z0-9\x{0600}-\x{06FF}][\.\)\:\-\s]+/u', '', $correct));
                    foreach ($opts as $optionIndex => $optItem) {
                        $cleanOption = trim(preg_replace('/^[a-zA-Z0-9\x{0600}-\x{06FF}][\.\)\:\-\s]+/u', '', $optItem));
                        if ($cleanCorrect !== '' && (strcasecmp($optItem, $correct) === 0 || strcasecmp($cleanOption, $cleanCorrect) === 0)) {
                            $resolvedIndex = $optionIndex;
                            break;
                        }
                    }
                }
            }
        }

        // Never silently turn an unresolved answer into option 1.
        if ($resolvedIndex === null) {
            $invalidQuestions++;
            continue;
        }
        $correct = $opts[$resolvedIndex];

        $explanation = trim($q['explanation'] ?? '');
        $language = normalizeQuizLanguage($q['language'] ?? '', $qText, $opts, $explanation);
        $defaultExp = $language === 'en' ? 'Correct answer confirmed based on the verified academic source.' : 'توضيح الإجابة الصحيحة بناءً على المحتوى المعتمد.';
        $explanation = trim($q['explanation'] ?? $defaultExp);
        if (empty($explanation)) {
            $explanation = $defaultExp;
        }
        if (!empty($leakedArabicNotes)) {
            $explanation = implode(" - ", $leakedArabicNotes) . "\n" . $explanation;
        }

        // Randomize initial option placement on backend so stored questions have a uniform 25% distribution across A, B, C, D
        $isTf = ($q['type'] ?? '') === 'tf' || ($q['type'] ?? '') === 'truefalse' || (count($opts) === 2 && (in_array('صحيح', $opts) || in_array('True', $opts)));
        if (!$isTf && count($opts) > 1) {
            $mappedOpts = [];
            foreach ($opts as $optIdx => $optText) {
                $mappedOpts[] = [
                    'text' => $optText,
                    'isCorrect' => ($optIdx === $resolvedIndex)
                ];
            }
            shuffle($mappedOpts);
            $newOpts = [];
            $newCorrectIdx = 0;
            foreach ($mappedOpts as $optIdx => $item) {
                $newOpts[] = $item['text'];
                if ($item['isCorrect']) {
                    $newCorrectIdx = $optIdx;
                }
            }
            $opts = $newOpts;
            $resolvedIndex = $newCorrectIdx;
            $correct = $opts[$resolvedIndex];
        }

        $validated[] = [
            'type' => $q['type'] ?? 'mcq',
            'language' => $language,
            'question' => $qText,
            'options' => $opts,
            'correctIndex' => $resolvedIndex,
            'correctAnswer' => $correct,
            'explanation' => $explanation,
            'assignedChapter' => trim($q['assignedChapter'] ?? ($data['chapterName'] ?? 'عام'))
        ];
    }

    if (empty($validated)) {
        return ['success' => false, 'message' => 'No valid questions with a resolvable correct answer were generated.'];
    }

    return ['success' => true, 'data' => ['questions' => $validated, 'invalid_questions' => $invalidQuestions]];
}

function cleanAndParseGeminiJson($rawContent) {
    if (empty($rawContent)) return null;
    $cleanJson = preg_replace('/^```(?:json)?\s*/im', '', $rawContent);
    $cleanJson = preg_replace('/\s*```$/m', '', $cleanJson);
    $cleanJson = trim($cleanJson);

    $parsed = json_decode($cleanJson, true);
    if ($parsed !== null) {
        if (is_array($parsed) && !isset($parsed[0])) {
            if (!empty($parsed['questions']) && is_array($parsed['questions'])) return $parsed['questions'];
            if (!empty($parsed['quiz']) && is_array($parsed['quiz'])) return $parsed['quiz'];
            if (!empty($parsed['data']) && is_array($parsed['data'])) return $parsed['data'];
        }
        return $parsed;
    }

    // Repair trailing commas
    $noTrailingCommas = preg_replace('/,\s*([\]\}])/m', '$1', $cleanJson);
    $parsed = json_decode($noTrailingCommas, true);
    if ($parsed !== null) {
        if (is_array($parsed) && !isset($parsed[0])) {
            if (!empty($parsed['questions']) && is_array($parsed['questions'])) return $parsed['questions'];
            if (!empty($parsed['quiz']) && is_array($parsed['quiz'])) return $parsed['quiz'];
            if (!empty($parsed['data']) && is_array($parsed['data'])) return $parsed['data'];
        }
        return $parsed;
    }

    // Repair truncated array bracket closure
    $lastBrace = strrpos($cleanJson, '}');
    if ($lastBrace !== false) {
        $repaired = substr($cleanJson, 0, $lastBrace + 1) . "\n]";
        $firstBracket = strpos($repaired, '[');
        if ($firstBracket !== false) {
            $repaired = substr($repaired, $firstBracket);
            $parsed = json_decode($repaired, true);
            if ($parsed !== null) {
                if (is_array($parsed) && !isset($parsed[0])) {
                    if (!empty($parsed['questions']) && is_array($parsed['questions'])) return $parsed['questions'];
                    if (!empty($parsed['quiz']) && is_array($parsed['quiz'])) return $parsed['quiz'];
                    if (!empty($parsed['data']) && is_array($parsed['data'])) return $parsed['data'];
                }
                return $parsed;
            }
        }
    }

    return null;
}

/**
 * Determine if a course/subject is naturally taught and examined in academic English.
 * Dentistry, Medicine, and Pre-Med health sciences are 100% English medium of instruction,
 * while Islamic Culture and Arabic Language courses are in Arabic.
 */
function isCourseNaturallyEnglish($specialty, $subjectTitle) {
    $spec = strtolower(trim((string)$specialty));
    $sub = trim((string)$subjectTitle);

    // Explicit Islamic or Arabic humanities courses
    if (preg_match('/(إسلام|اسلام|سلم|عرب|لغة عربية|قرآن|حديث|فقه|عقيدة|سيرة|تحرير|وطن)/ui', $sub)) {
        return false;
    }

    // Medical, dental, and pre-med health sciences courses are 100% English medium of instruction
    if ($spec === 'dentistry' || $spec === 'medicine' || $spec === 'pre-med' || strpos($spec, 'dent') !== false || strpos($spec, 'med') !== false) {
        return true;
    }

    if (preg_match('/[A-Za-z]/', $sub)) {
        return true;
    }

    return true; // Health and dental academic portal default
}

/**
 * Two-stage high-precision past exam extraction & curation pipeline:
 * Stage 1: Strict Verbatim OCR Transcription (Zero Hallucination, temp=0.1)
 * Stage 2: Target Topic Filter, Scientific Solving, Non-MCQ Conversion & Explanation
 */
function performPastExamExtractionPipeline($data, $API_KEYS, $jobFileCallback = null) {
    global $GEMINI_MODELS;

    $stage1Prompt = "Act as an academic examination OCR transcription and lecture annotation specialist.\n";
    $stage1Prompt .= "TASK: Thoroughly examine all provided materials (scanned pages, images, text, or PDF pages) from beginning to end.\n";
    $stage1Prompt .= "The materials may contain real university past exam papers/tests, OR lecture slides annotated/highlighted by past students.\n\n";
    $stage1Prompt .= "STRICT NON-NEGOTIABLE TRANSCRIPTION & CLASSIFICATION RULES:\n";
    $stage1Prompt .= "1. MATERIAL DUAL CLASSIFICATION:\n";
    $stage1Prompt .= "   A) EXAM QUESTIONS (Printed or written test papers):\n";
    $stage1Prompt .= "      - Transcribe every question stem and question number verbatim.\n";
    $stage1Prompt .= "      - For MCQs: Transcribe all visible printed options (A, B, C, D...).\n";
    $stage1Prompt .= "      - For Written/Short-answer/Essay/Enumerate/Fill-in-the-blank/Matching: Transcribe full prompt and mark type as 'written'.\n";
    $stage1Prompt .= "      - If student markings, circled options, or written answers are visible, capture them in 'indicatedAnswer'.\n";
    $stage1Prompt .= "   B) LECTURE SLIDES WITH PAST STUDENT HIGHLIGHTS OR ANNOTATIONS:\n";
    $stage1Prompt .= "      - Frequently, past students mark exam points directly on slides using: highlighter marker (yellow, green, pink, etc.), handwritten notes ('Quiz', 'MCQ', 'Exam', 'جا في الكويز', 'سؤال دكتور', 'مهم'), circled text, underlines, or stars (★).\n";
    $stage1Prompt .= "      - WHAT TO TRANSCRIBE: Transcribe ONLY the specific statements, facts, or bullet points that are explicitly highlighted or annotated with handwritten exam notes. Record the slide/concept title as 'question' and the highlighted tested facts in 'highlightedContent'. Mark type as 'slide_highlight'.\n";
    $stage1Prompt .= "2. ABSOLUTE ZERO HALLUCINATION & ZERO-BULLSHIT RULE (CRITICAL):\n";
    $stage1Prompt .= "   - Transcribe ONLY items that physically exist and are marked/tested. NEVER invent or fabricate questions.\n";
    $stage1Prompt .= "   - FOR SLIDES: DO NOT summarize unhighlighted body text or generic paragraphs. If a slide has 10 bullets and only 1 bullet is highlighted or starred, transcribe ONLY that 1 bullet! If a slide has no highlights or quiz notes at all, completely ignore it.\n";
    $stage1Prompt .= "3. VERBATIM LANGUAGE FIDELITY:\n";
    $stage1Prompt .= "   - Maintain 100% exact language of the source exam/slides (English stays English, Arabic stays Arabic).\n";
    $stage1Prompt .= "   - Correct obvious scanning optical artifacts without altering scientific terminology. Ignore student doodles (cartoons, signatures, margins unrelated to the exam).\n\n";
    $stage1Prompt .= "4. STRICT EXCLUSION OF ADMINISTRATIVE & COURSE SPECIFICATION METADATA:\n";
    $stage1Prompt .= "   - DO NOT transcribe course specifications (توصيف المقرر), course plans (خطة المقرر), syllabi, course learning outcomes (CLOs), grade distributions, attendance policies, or professor contact details.\n";
    $stage1Prompt .= "   - If an annotated slide is an administrative course plan or syllabus slide, completely skip and ignore it.\n";
    $stage1Prompt .= "   - Do not think of or transcribe any plan slides.\n\n";
    $stage1Prompt .= "OUTPUT SCHEMA (Return ONLY a raw JSON array):\n";
    $stage1Prompt .= '[{"rawNumber": 1, "type": "mcq|written|slide_highlight|truefalse", "question": "Exact question stem as printed, OR Slide/Concept Title for highlighted slide points", "options": ["Choice A", "Choice B", "Choice C", "Choice D"], "indicatedAnswer": "Student or printed marked answer if visible, else empty", "highlightedContent": "Exact highlighted text or bullet points if type is slide_highlight, else empty"}]';

    if (!empty($data['text'])) {
        $stage1Prompt .= "\n\nPast Exam Document Text:\n" . $data['text'];
    }

    $parts = [];
    $allFileUris = !empty($data['gemini_file_uris']) && is_array($data['gemini_file_uris'])
        ? $data['gemini_file_uris']
        : (!empty($data['gemini_file_uri']) ? [$data['gemini_file_uri']] : []);
    foreach ($allFileUris as $fUri) {
        if (!empty($fUri)) {
            $parts[] = [
                "fileData" => [
                    "mimeType" => "application/pdf",
                    "fileUri" => $fUri
                ]
            ];
        }
    }

    $validImages = [];
    if (!empty($data['images']) && is_array($data['images'])) {
        foreach ($data['images'] as $b64Img) {
            $sanitized = sanitizeGeminiImagePayload($b64Img);
            if ($sanitized !== null) $validImages[] = $sanitized;
            if (count($validImages) >= 16) break;
        }
    }

    foreach ($validImages as $imageData) {
        $parts[] = [
            "inlineData" => [
                "mimeType" => $imageData['mimeType'],
                "data" => $imageData['data']
            ]
        ];
    }
    $parts[] = ["text" => $stage1Prompt];

    $stage1Payload = json_encode([
        "contents" => [
            ["parts" => $parts]
        ],
        "generationConfig" => [
            "temperature" => 0.1,
            "maxOutputTokens" => 16384,
            "responseMimeType" => "application/json",
            "thinkingConfig" => [
                "thinkingLevel" => "low"
            ]
        ]
    ]);

    if ($jobFileCallback && is_callable($jobFileCallback)) {
        $jobFileCallback(1, 2, 0);
    }

    $modelsToTry = !empty($GEMINI_MODELS) ? $GEMINI_MODELS : ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest', 'gemini-3-flash-preview', 'gemini-3.8-flash'];
    $cascade1 = callGeminiCascade($stage1Payload, $API_KEYS, $modelsToTry, 0, 90);
    $stage1Res = $cascade1['json'];
    $lastErrorMsg = $cascade1['error'];

    if (!$stage1Res) {
        return ['success' => false, 'message' => "فشل استخراج الأسئلة من أوراق الاختبار: " . $lastErrorMsg];
    }

    $rawContent = $stage1Res['candidates'][0]['content']['parts'][0]['text'] ?? '';
    $rawQuestions = cleanAndParseGeminiJson($rawContent);

    if (empty($rawQuestions) || !is_array($rawQuestions)) {
        return ['success' => false, 'message' => "لم يتم العثور على أسئلة واضحة ومقروءة في صور أو أوراق الاختبار المرفوعة. يرجى التأكد من وضوح تصوير الصفحات."];
    }

    // --- STAGE 2: TOPIC FILTERING, SOLVING & ACADEMIC STRUCTURING ---
    $targetChapters = $data['targetChapters'] ?? [];
    $subjectTitle = trim($data['subjectName'] ?? '');
    $spec = strtolower(trim($data['specialty'] ?? ''));
    $isEnglishMedium = isCourseNaturallyEnglish($spec, $subjectTitle);

    // Batch raw questions in groups of 25 to guarantee zero token overflow in Stage 2
    $rawBatches = array_chunk($rawQuestions, 25);
    $totalBatches = count($rawBatches);
    $finalQuestions = [];

    $formatPref = strtolower(trim($data['pastExamFormatPreference'] ?? ($data['options']['pastExamFormatPreference'] ?? 'hybrid')));
    if (!in_array($formatPref, ['hybrid', 'mcq_only', 'convert_all_mcq'])) {
        $formatPref = 'hybrid';
    }

    for ($bIdx = 0; $bIdx < $totalBatches; $bIdx++) {
        $chunk = $rawBatches[$bIdx];
        if ($jobFileCallback && is_callable($jobFileCallback)) {
            $jobFileCallback($bIdx + 1, $totalBatches, count($finalQuestions));
        }

        $targetChaptersStr = !empty($targetChapters) ? implode("\n- ", $targetChapters) : 'جميع مواضيع المقرر';
        $targetChaptersContent = $data['targetChaptersContent'] ?? '';
        $firstChapterName = !empty($targetChapters) ? $targetChapters[0] : (!empty($subjectTitle) ? $subjectTitle : 'General');
        $stage2Prompt = "Act as an expert university professor and lead clinical examiner in {$subjectTitle} ({$spec}).\n";
        $stage2Prompt .= "You are provided with real past examination questions and marked slide points transcribed from student exam papers or recollections:\n";
        $stage2Prompt .= json_encode($chunk, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n\n";
        $stage2Prompt .= "STUDENT'S TARGET REVISION CHAPTERS / TOPICS:\n- " . $targetChaptersStr . "\n\n";
        if (!empty($targetChaptersContent)) {
            $stage2Prompt .= "DETAILED CONTENT OF STUDENT'S UPLOADED TARGET CHAPTERS / SYLLABUS:\n" . $targetChaptersContent . "\n\n";
        }
        $stage2Prompt .= "EXTRACTION FORMAT PREFERENCE: {$formatPref}\n";
        $stage2Prompt .= "(Values: 'hybrid' = keep original formats matching university revision banks; 'mcq_only' = only keep real MCQs; 'convert_all_mcq' = convert everything to 4-choice MCQs)\n\n";

        $stage2Prompt .= "CRITICAL DIRECTIVE 1: NATURAL, CRISP QUESTION STEM (FAITHFUL TO STUDENT PROMPT):\n";
        $stage2Prompt .= "- Translate and elevate student chat recollections into clean, direct university exam questions.\n";
        $stage2Prompt .= "- Strip dialect and slang ('عرف الـ', 'اذكر له', 'حق الي هي', 'مدري', 'يبغى 3 اكتب له اي شي').\n";
        $stage2Prompt .= "- DO NOT over-elaborate or invent flowery bureaucratic prose. Keep the stem simple, crisp, and direct:\n";
        $stage2Prompt .= "  * Good: 'Enumerate 4 infection control precautions.' (NOT: 'Enumerate four standard precautions required for effective infection control in clinical dental practice.')\n";
        $stage2Prompt .= "  * Good: 'Define sterilization and list 3 methods of sterilization.'\n";
        $stage2Prompt .= "  * Good: 'List normal anatomical variations of the buccal mucosa.'\n";
        $stage2Prompt .= "  * Good: 'A patient presents with pain in the lower lip/tooth. Detail 4 components of the History of Present Illness (HOPI).'\n";
        $stage2Prompt .= "  * Good: 'List 3 components of Patient Previous Dental History.'\n\n";

        if ($isEnglishMedium) {
            $stage2Prompt .= "CRITICAL DIRECTIVE 2: MEDIUM OF INSTRUCTION IS 100% ACADEMIC ENGLISH:\n";
            $stage2Prompt .= "- In {$subjectTitle} ({$spec}), university exams, curricula, scientific terms, and answers are 100% in ACADEMIC ENGLISH.\n";
            $stage2Prompt .= "- Even if the student recollected the questions in Arabic or Arabic-English chat in the uploaded screenshot, YOU MUST FORMULATE the question stem in pristine, formal ACADEMIC ENGLISH and provide all answers/options strictly in ACADEMIC ENGLISH matching dental/medical textbooks.\n";
            $stage2Prompt .= "- DO NOT translate medical answers or scientific terminology into Arabic! The entire quiz ('question', 'answer', 'options', 'explanation') must be in academic English.\n";
            $stage2Prompt .= "- Set 'language': 'en' for all items.\n\n";
        } else {
            $stage2Prompt .= "CRITICAL DIRECTIVE 2: COURSE LANGUAGE IS FORMAL ACADEMIC ARABIC (الفصحى):\n";
            $stage2Prompt .= "- Formulate the question stems and model answers in eloquent, formal academic Arabic. Eliminate all colloquial dialects.\n";
            $stage2Prompt .= "- Set 'language': 'ar' for all items.\n\n";
        }

        $stage2Prompt .= "CRITICAL DIRECTIVE 3: STRICT PROHIBITION ON UNASKED-FOR DEFINITIONS IN LIST QUESTIONS:\n";
        $stage2Prompt .= "- When a question asks to 'Enumerate', 'List', 'Name', 'State', or 'Mention':\n";
        $stage2Prompt .= "  PROVIDE ONLY THE CLEAN ITEMS / NAMES / TERMS THEMSELVES! STRICTLY DO NOT APPEND DEFINITIONS OR MECHANISMS FOR EACH ITEM!\n";
        $stage2Prompt .= "  * FORBIDDEN: 'Hand Hygiene: Perform thorough handwashing or alcohol rubs before and after patient contact.' (The question did NOT ask to define hand hygiene!)\n";
        $stage2Prompt .= "  * CORRECT: 'Hand hygiene'\n";
        $stage2Prompt .= "  * FORBIDDEN: 'Linea Alba: A horizontal white line matching the occlusal plane caused by frictional hyperkeratosis.' (The question did NOT ask to define Linea Alba!)\n";
        $stage2Prompt .= "  * CORRECT: 'Linea alba'\n";
        $stage2Prompt .= "  * FORBIDDEN: 'Steam Under Pressure (Autoclave): Uses moist heat at 121°C to denature microbial proteins.'\n";
        $stage2Prompt .= "  * CORRECT: 'Steam under pressure (Autoclave)'\n";
        $stage2Prompt .= "- If and ONLY IF a question explicitly asks to define a concept (e.g. 'Define sterilization and list 3 methods...'):\n";
        $stage2Prompt .= "  Provide ONE single direct sentence for the requested definition under <div class=\"dent-subheading\">Definition of [Term]:</div><p>...</p>, and then provide the list items cleanly without definitions!\n\n";

        $stage2Prompt .= "CRITICAL DIRECTIVE 4: COMPLETE CURRICULUM LIST + 'CHOOSE ANY X' DIRECTIVE:\n";
        $stage2Prompt .= "- When a question asks for a specific count (e.g. 'List 4 variations...', 'List 3 components...', 'Enumerate 4 precautions...'):\n";
        $stage2Prompt .= "  If the lecture/slides contain more standard items (e.g. 5 to 7 items total in the curriculum):\n";
        $stage2Prompt .= "  List ALL standard high-yield items from the slides/curriculum concisely (as clean terms/names without definitions), and ABOVE the list add a clear instruction telling the student how many the exam question asked for:\n";
        $stage2Prompt .= "  <div style=\"color:#94a3b8;font-size:0.85rem;margin-bottom:6px;\"><em>(Choose / Memorize any X for the exam):</em></div>\n";
        $stage2Prompt .= "  Example: If the question asked for 4 precautions, put '(Choose any 4 for the exam):' followed by the 5-6 standard precautions.\n";
        $stage2Prompt .= "  This allows students to pick and memorize whichever X items are easiest for them!\n\n";

        $stage2Prompt .= "CRITICAL DIRECTIVE 5: TOPIC INCLUSION & CHAPTER MAPPING (MAXIMUM RETENTION):\n";
        $stage2Prompt .= "1. BE GENEROUS AND HIGHLY INCLUSIVE: You MUST KEEP every question and marked slide point that belongs or relates to the course ({$subjectTitle}) or to any of the student's target chapters.\n";
        $stage2Prompt .= "2. CHAPTER MAPPING: Assign each retained question to the closest matching target chapter in 'assignedChapter'. If a question broadly fits the subject but doesn't explicitly match a specific chapter title, assign it to: '{$firstChapterName}'. DO NOT discard questions simply because the wording differs from the chapter heading!\n";
        $stage2Prompt .= "3. ONLY DISCARD if the item is 100% indisputably from an entirely distinct, completely unrelated medical specialty or academic course. When in doubt, ALWAYS KEEP IT.\n\n";
        $stage2Prompt .= "CRITICAL DIRECTIVE 6: STRICT EXCLUSION OF COURSE SPECIFICATIONS, COURSE PLANS & NON-EXAM STUFF:\n";
        $stage2Prompt .= "- NEVER keep, solve, or convert questions regarding course specifications, course descriptions, course codes, or credit hours.\n";
        $stage2Prompt .= "- NEVER keep, solve, or convert questions regarding course plans, study plans, lecture plans, syllabi, agendas, or weekly timetables. Do not think of or test plans.\n";
        $stage2Prompt .= "- NEVER keep questions asking about Course Learning Outcomes (CLOs, ILOs), grade distributions, attendance / DN policies, faculty contacts, or recommended textbook lists.\n";
        $stage2Prompt .= "- DO NOT formulate or output any plan or planning preamble. Output ONLY the final validated questions in JSON.\n";
        $stage2Prompt .= "- Discard any such non-exam administrative items immediately.\n\n";

        $stage2Prompt .= "YOUR TASKS & ACADEMIC STRUCTURING BY ITEM TYPE:\n";
        $stage2Prompt .= "1. MULTIPLE CHOICE QUESTIONS (type 'mcq' or 'truefalse'):\n";
        $stage2Prompt .= "   - Scientifically verify and solve the 100% correct answer (ignore incorrect student pencil marks).\n";
        $stage2Prompt .= "   - Provide high-yield scientific explanation in 'explanation' strictly matching the course medium of instruction (" . ($isEnglishMedium ? "English" : "Arabic") . ").\n";
        $stage2Prompt .= "   - Return as type: 'mcq' with options, correctIndex, correctAnswer, and explanation.\n";
        $stage2Prompt .= "2. WRITTEN / ESSAY / SHORT ANSWER / ENUMERATION / FILL-IN-THE-BLANK (type 'written'):\n";
        $stage2Prompt .= "   - If FORMAT PREFERENCE is 'mcq_only': Discard this item.\n";
        $stage2Prompt .= "   - If FORMAT PREFERENCE is 'convert_all_mcq': Construct 4 plausible choices with distractors, prefix question with '*', and return as type: 'mcq'.\n";
        $stage2Prompt .= "   - If FORMAT PREFERENCE is 'hybrid' (Default - matching our official college revision banks):\n";
        $stage2Prompt .= "     Provide a clean, focused model answer in 'answer' using HTML:\n";
        $stage2Prompt .= "     * If a definition was explicitly asked: <div class=\"dent-subheading\">Definition of [Term]:</div><p>One direct sentence.</p>\n";
        $stage2Prompt .= "     * For lists: <div class=\"dent-subheading\">[Category Heading]:</div>\n";
        $stage2Prompt .= "     * Add the choice hint if a count was asked: <div style=\"color:#94a3b8;font-size:0.85rem;margin-bottom:6px;\"><em>(Choose any X for the exam):</em></div>\n";
        $stage2Prompt .= "     * List items as clean names/terms only: <ol><li><strong>Term</strong></li></ol> or <ul><li><strong>Term</strong></li></ul>. STRICTLY NO unasked-for definitions!\n";
        $stage2Prompt .= "     Return as type: 'card' (with 'question', 'answer', 'assignedChapter', NO options array).\n";
        $stage2Prompt .= "3. SLIDE HIGHLIGHTS & TESTED CONCEPTS (type 'slide_highlight'):\n";
        $stage2Prompt .= "   - If FORMAT PREFERENCE is 'mcq_only': Discard this item.\n";
        $stage2Prompt .= "   - If FORMAT PREFERENCE is 'convert_all_mcq': Convert tested fact into a 4-choice MCQ, prefix stem with '*', return as type: 'mcq'.\n";
        $stage2Prompt .= "   - If FORMAT PREFERENCE is 'hybrid' (Default):\n";
        $stage2Prompt .= "     Format as a high-yield focus information card:\n";
        $stage2Prompt .= "     * 'question': Numbered concept or landmark name (e.g., '1. Labial Frenum (Maxilla)').\n";
        $stage2Prompt .= "     * 'answer': Structured HTML bullet points of ONLY the highlighted facts: <ul><li><strong>Key Feature:</strong> Fact...</li></ul>.\n";
        $stage2Prompt .= "     Return as type: 'info' (with 'question', 'answer', 'assignedChapter').\n\n";

        $stage2Prompt .= "OUTPUT FORMAT (Return ONLY a raw JSON array):\n";
        $stage2Prompt .= "[\n";
        $stage2Prompt .= '  {"type":"mcq","language":"' . ($isEnglishMedium ? 'en' : 'ar') . '","question":"MCQ text","options":["A","B","C","D"],"correctIndex":0,"correctAnswer":"A","explanation":"Explanation...","assignedChapter":"Chapter Name"},' . "\n";
        $stage2Prompt .= '  {"type":"card","language":"' . ($isEnglishMedium ? 'en' : 'ar') . '","question":"Enumerate 4 infection control precautions.","answer":"<div class=\"dent-subheading\">Infection Control Precautions:</div><div style=\"color:#94a3b8;font-size:0.85rem;margin-bottom:6px;\"><em>(Choose any 4 for the exam):</em></div><ol><li>Hand hygiene</li><li>Personal Protective Equipment (PPE)</li><li>Sharps safety</li><li>Instrument sterilization</li><li>Environmental surface disinfection</li></ol>","assignedChapter":"Chapter Name"},' . "\n";
        $stage2Prompt .= '  {"type":"info","language":"' . ($isEnglishMedium ? 'en' : 'ar') . '","question":"1. Landmark Name","answer":"<ul><li><strong>Feature:</strong> Anatomical detail...</li></ul>","assignedChapter":"Chapter Name"}' . "\n";
        $stage2Prompt .= "]\n";

        $stage2Payload = json_encode([
            "contents" => [
                ["parts" => [["text" => $stage2Prompt]]]
            ],
            "generationConfig" => [
                "temperature" => 0.25,
                "maxOutputTokens" => 16384,
                "responseMimeType" => "application/json",
                "thinkingConfig" => [
                    "thinkingLevel" => "medium"
                ]
            ]
        ]);

        $cascade2 = callGeminiCascade($stage2Payload, $API_KEYS, $modelsToTry, 0, 60, false);
        $stage2Res = $cascade2['json'];
        $usedKeyIndex2 = $cascade2['key_index'];
        $usedApiKey2 = $cascade2['api_key'];
        $usedLatencyMs2 = $cascade2['latency_ms'];
        $usedRespText2 = $cascade2['response'];
        $usedModel2 = $cascade2['model'] ?: 'gemini-3.5-flash-lite';

        $prevCount = count($finalQuestions);
        if ($stage2Res) {
            $curText = $stage2Res['candidates'][0]['content']['parts'][0]['text'] ?? '';
            $parsedCur = cleanAndParseGeminiJson($curText);
            if (!empty($parsedCur) && is_array($parsedCur)) {
                foreach ($parsedCur as $q) {
                    $curQText = trim($q['question'] ?? '');
                    if (isAdministrativeOrPlanNonExamQuestion($curQText, $q['options'] ?? [], ($q['answer'] ?? '') . ' ' . ($q['explanation'] ?? ''))) {
                        continue;
                    }
                    $qType = strtolower(trim($q['type'] ?? 'mcq'));
                    $itemLang = $isEnglishMedium ? 'en' : ($q['language'] ?? 'ar');
                    if ($qType === 'card' || $qType === 'info') {
                        $ans = trim($q['answer'] ?? ($q['explanation'] ?? ''));
                        if (!empty($q['question']) && !empty($ans)) {
                            $finalQuestions[] = [
                                'type' => $qType,
                                'language' => $itemLang,
                                'question' => trim($q['question']),
                                'answer' => $ans,
                                'assignedChapter' => trim($q['assignedChapter'] ?? ($targetChapters[0] ?? 'عام'))
                            ];
                        }
                    } else {
                        if (!empty($q['question']) && !empty($q['options']) && is_array($q['options'])) {
                            // Normalize correctIndex and correctAnswer
                            $cIdx = isset($q['correctIndex']) ? (int)$q['correctIndex'] : 0;
                            if ($cIdx < 0 || $cIdx >= count($q['options'])) $cIdx = 0;
                            $q['correctIndex'] = $cIdx;
                            if (empty($q['correctAnswer']) && isset($q['options'][$cIdx])) {
                                $q['correctAnswer'] = $q['options'][$cIdx];
                            }
                            $q['type'] = 'mcq';
                            $q['language'] = $itemLang;
                            $finalQuestions[] = $q;
                        }
                    }
                }
            }
        }

        $newQuestionsCount = count($finalQuestions) - $prevCount;
        if ($usedKeyIndex2 >= 0) {
            recordGeminiUsage($usedKeyIndex2, $usedApiKey2, 200, $usedRespText2, $usedLatencyMs2, $newQuestionsCount, $usedModel2);
        }
    }

    // Safety Fallback: If Stage 2 returned 0 questions (e.g. over-filtering or model quirks),
    // salvage transcribed questions from Stage 1 so students never lose their exam materials!
    if (empty($finalQuestions) && !empty($rawQuestions) && is_array($rawQuestions)) {
        $defaultChapter = !empty($targetChapters) ? $targetChapters[0] : (!empty($subjectTitle) ? $subjectTitle : 'عام');
        $fallbackLang = $isEnglishMedium ? 'en' : 'ar';
        foreach ($rawQuestions as $raw) {
            if (!is_array($raw)) continue;
            $stem = trim($raw['question'] ?? '');
            if (empty($stem)) continue;

            $rType = strtolower(trim($raw['type'] ?? 'mcq'));
            $detectedLang = $fallbackLang;

            if ($rType === 'slide_highlight') {
                $highlightContent = trim($raw['highlightedContent'] ?? ($raw['indicatedAnswer'] ?? ''));
                $ansHtml = !empty($highlightContent)
                    ? "<ul><li><strong>نقطة اختبار / ملحوظة مهمة:</strong> " . htmlspecialchars($highlightContent) . "</li></ul>"
                    : "<p>نقطة محددة من سلايدات المحاضرة السابقة للمراجعة والتركيز.</p>";
                $finalQuestions[] = [
                    'type' => 'info',
                    'language' => $detectedLang,
                    'question' => $stem,
                    'answer' => $ansHtml,
                    'assignedChapter' => $defaultChapter
                ];
            } elseif ($rType === 'written' || empty($raw['options']) || !is_array($raw['options'])) {
                $ansHtml = !empty($raw['indicatedAnswer'])
                    ? "<div class=\"dent-subheading\">الإجابة المستخرجة:</div><p>" . htmlspecialchars($raw['indicatedAnswer']) . "</p>"
                    : "<p>سؤال تحريري مستخرج من اختبارات سابقة لمراجعة المنهج.</p>";
                $finalQuestions[] = [
                    'type' => 'card',
                    'language' => $detectedLang,
                    'question' => $stem,
                    'answer' => $ansHtml,
                    'assignedChapter' => $defaultChapter
                ];
            } else {
                $opts = array_values(array_filter(array_map('trim', $raw['options'])));
                if (count($opts) < 2) {
                    $ansHtml = !empty($raw['indicatedAnswer'])
                        ? "<p><strong>الإجابة:</strong> " . htmlspecialchars($raw['indicatedAnswer']) . "</p>"
                        : "<p>سؤال مستخرج من اختبار سابق.</p>";
                    $finalQuestions[] = [
                        'type' => 'card',
                        'language' => $detectedLang,
                        'question' => $stem,
                        'answer' => $ansHtml,
                        'assignedChapter' => $defaultChapter
                    ];
                } else {
                    $indAns = trim($raw['indicatedAnswer'] ?? '');
                    $cIdx = 0;
                    if (!empty($indAns)) {
                        foreach ($opts as $oi => $opt) {
                            if (stripos($opt, $indAns) !== false || stripos($indAns, $opt) !== false) {
                                $cIdx = $oi;
                                break;
                            }
                        }
                    }
                    $finalQuestions[] = [
                        'type' => 'mcq',
                        'language' => $detectedLang,
                        'question' => $stem,
                        'options' => $opts,
                        'correctIndex' => $cIdx,
                        'correctAnswer' => $opts[$cIdx] ?? '',
                        'explanation' => !empty($indAns)
                            ? ("سؤال مستخرج من ورقة اختبار سابقة (الإجابة المحددة: " . $indAns . ")")
                            : "سؤال مستخرج من أوراق الاختبارات السابقة.",
                        'assignedChapter' => $defaultChapter
                    ];
                }
            }
        }
    }

    if (empty($finalQuestions)) {
        return ['success' => false, 'message' => "لم يتم العثور على أسئلة قابلة للاستخراج من الملفات المرفوعة. يرجى التأكد من وضوح الصفحات أو تحديد الشابترات المستهدفة."];
    }

    return ['success' => true, 'data' => ['questions' => $finalQuestions]];
}

function performGeminiGeneration($data, $API_KEYS, $jobFileCallback = null) {
    $mode = $data['mode'] ?? 'ai_generation';
    $isPastExamFilter = ($mode === 'past_exam_filter');
    $targetNum = (int)($data['numQuestions'] ?? ($isPastExamFilter ? 200 : 10));
    if ($targetNum <= 0) $targetNum = 10;
    if ($targetNum > 200) $targetNum = 200;

    // For past exam filtering, route to dedicated two-stage precision extraction pipeline
    if ($isPastExamFilter) {
        return performPastExamExtractionPipeline($data, $API_KEYS, $jobFileCallback);
    }

    if ($targetNum <= 20) {
        $singlePayload = $data;
        $singlePayload['numQuestions'] = $targetNum;
        return performGeminiSingleBatch($singlePayload, $API_KEYS, 1, 1);
    }

    // For large question counts (e.g. 30, 50, 60, 100), partition into chunks of 20 with cross-batch memory
    $batchSize = 20;
    $totalBatches = (int)ceil($targetNum / $batchSize);
    $allQuestions = [];
    $seenQuestions = [];
    $alreadyGeneratedStems = [];

    for ($b = 1; $b <= $totalBatches; $b++) {
        $currentBatchTarget = min($batchSize, $targetNum - count($allQuestions));
        if ($currentBatchTarget <= 0) break;

        $batchPayload = $data;
        $batchPayload['numQuestions'] = $currentBatchTarget;
        $batchPayload['previousQuestionStems'] = $alreadyGeneratedStems;

        if ($jobFileCallback && is_callable($jobFileCallback)) {
            $jobFileCallback($b, $totalBatches, count($allQuestions));
        }

        $batchRes = performGeminiSingleBatch($batchPayload, $API_KEYS, $b, $totalBatches);
        if ($batchRes['success'] && !empty($batchRes['data']['questions'])) {
            foreach ($batchRes['data']['questions'] as $q) {
                $qTextClean = strtolower(trim(preg_replace('/[^a-zA-Z0-9]/', ' ', $q['question'])));
                $words = array_filter(explode(' ', $qTextClean), function($w) { return strlen($w) > 3; });
                $stemSignature = implode(' ', array_slice($words, 0, 8));
                $qKey = md5($stemSignature . '_' . trim($q['correctAnswer']));

                if (!isset($seenQuestions[$qKey])) {
                    $seenQuestions[$qKey] = true;
                    $allQuestions[] = $q;
                    $alreadyGeneratedStems[] = substr($q['question'], 0, 100) . " (Answer: " . $q['correctAnswer'] . ")";
                }
            }
        }
    }

    if (empty($allQuestions)) {
        return ['success' => false, 'message' => "Failed to generate questions across batches."];
    }

    return ['success' => true, 'data' => ['questions' => $allQuestions]];
}

// --- ACTION 2: GENERATE QUIZ VIA GEMINI ---
if ($action === 'generate' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $data = json_decode(file_get_contents("php://input"), true);
    $res = performGeminiGeneration($data, getGeminiRawApiKeys());
    sendResponse($res['success'], $res['data'] ?? $res['message']);
}

// --- RECORD GEMINI USAGE HELPER ---
function recordGeminiUsage($keyIndex, $apiKey, $httpCode, $response, $latencyMs, $numQuestions = 0, $modelName = 'gemini-3.5-flash-lite') {
    $dataDir = __DIR__ . '/gemini_keys_data';
    if (!is_dir($dataDir)) {
        @mkdir($dataDir, 0777, true);
    }
    
    $maskedKey = !empty($apiKey) ? (substr($apiKey, 0, 8) . '...' . substr($apiKey, -4)) : 'N/A';
    $usageFile = $dataDir . '/gemini_usage_log.json';
    $statsFile = $dataDir . '/gemini_daily_stats.json';
    
    $logs = file_exists($usageFile) ? json_decode(file_get_contents($usageFile), true) : [];
    if (!is_array($logs)) $logs = [];
    
    $stats = file_exists($statsFile) ? json_decode(file_get_contents($statsFile), true) : [];
    if (!is_array($stats)) $stats = [];
    
    $today = date('Y-m-d');
    if (!isset($stats[$today])) {
        $stats[$today] = [
            'total_requests' => 0,
            'total_prompt_tokens' => 0,
            'total_candidates_tokens' => 0,
            'total_tokens' => 0,
            'by_key' => []
        ];
    }
    
    $jsonRes = is_string($response) ? json_decode($response, true) : (is_array($response) ? $response : []);
    $usageMeta = $jsonRes['usageMetadata'] ?? [];
    $promptTokens = intval($usageMeta['promptTokenCount'] ?? 0);
    $candidatesTokens = intval($usageMeta['candidatesTokenCount'] ?? 0);
    $totalTokens = intval($usageMeta['totalTokenCount'] ?? 0);
    if ($totalTokens === 0 && ($promptTokens > 0 || $candidatesTokens > 0)) {
        $totalTokens = $promptTokens + $candidatesTokens;
    }
    
    $statusText = 'active';
    if ($httpCode === 200) {
        $statusText = 'active';
    } elseif ($httpCode === 429) {
        $statusText = 'quota_exhausted';
    } elseif ($httpCode >= 500) {
        $statusText = 'server_error';
    } elseif ($httpCode === 400 || $httpCode === 403 || $httpCode === 404) {
        $statusText = 'invalid';
    } else {
        $statusText = 'error';
    }
    
    $stats[$today]['total_requests']++;
    $stats[$today]['total_prompt_tokens'] += $promptTokens;
    $stats[$today]['total_candidates_tokens'] += $candidatesTokens;
    $stats[$today]['total_tokens'] += $totalTokens;
    
    if ($keyIndex >= 0) {
        if (!isset($stats[$today]['by_key'][$keyIndex])) {
            $stats[$today]['by_key'][$keyIndex] = [
                'requests' => 0,
                'prompt_tokens' => 0,
                'candidates_tokens' => 0,
                'total_tokens' => 0,
                'last_latency' => 0,
                'status' => 'unknown'
            ];
        }
        
        $stats[$today]['by_key'][$keyIndex]['requests']++;
        $stats[$today]['by_key'][$keyIndex]['prompt_tokens'] += $promptTokens;
        $stats[$today]['by_key'][$keyIndex]['candidates_tokens'] += $candidatesTokens;
        $stats[$today]['by_key'][$keyIndex]['total_tokens'] += $totalTokens;
        $stats[$today]['by_key'][$keyIndex]['last_latency'] = $latencyMs;
        if ($statusText === 'active' || $statusText === 'quota_exhausted' || $statusText === 'invalid') {
            $stats[$today]['by_key'][$keyIndex]['status'] = $statusText;
        }
    }
    
    $logEntry = [
        'id' => 'log_' . uniqid(),
        'timestamp' => date('Y-m-d H:i:s'),
        'date' => $today,
        'model' => !empty($modelName) ? strval($modelName) : 'gemini-3.5-flash-lite',
        'key_index' => $keyIndex,
        'key_masked' => $maskedKey,
        'http_code' => $httpCode,
        'status' => $statusText,
        'prompt_tokens' => $promptTokens,
        'candidates_tokens' => $candidatesTokens,
        'total_tokens' => $totalTokens,
        'latency_ms' => $latencyMs,
        'num_questions' => $numQuestions
    ];
    
    array_unshift($logs, $logEntry);
    if (count($logs) > 100) {
        $logs = array_slice($logs, 0, 100);
    }
    
    @file_put_contents($usageFile, json_encode($logs, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE), LOCK_EX);
    @file_put_contents($statsFile, json_encode($stats, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE), LOCK_EX);
}

// --- ACTION 6: GEMINI STATUS FOR ADMIN DASHBOARD ---
if ($action === 'gemini_status') {
    $dataDir = __DIR__ . '/gemini_keys_data';
    $statsFile = $dataDir . '/gemini_daily_stats.json';
    $usageFile = $dataDir . '/gemini_usage_log.json';
    $healthFile = $dataDir . '/gemini_health_cache.json';

    $today = date('Y-m-d');
    $stats = file_exists($statsFile) ? json_decode(file_get_contents($statsFile), true) : [];
    $logs = file_exists($usageFile) ? json_decode(file_get_contents($usageFile), true) : [];
    $health = file_exists($healthFile) ? json_decode(file_get_contents($healthFile), true) : [];

    $todayStats = $stats[$today] ?? [
        'total_requests' => 0,
        'total_prompt_tokens' => 0,
        'total_candidates_tokens' => 0,
        'total_tokens' => 0,
        'by_key' => []
    ];

    $entries = getGeminiKeyEntries();
    $keysList = [];
    $activeCount = 0;
    $exhaustedCount = 0;
    $invalidCount = 0;

    foreach ($entries as $index => $entry) {
        $apiKey = $entry['key'] ?? '';
        $keyId = $entry['id'] ?? ('gem_key_' . ($index + 1));
        $label = $entry['label'] ?? ('مفتاح المعالجة الذكية #' . ($index + 1));
        $maskedKey = !empty($apiKey) ? (substr($apiKey, 0, 8) . '...' . substr($apiKey, -4)) : 'N/A';

        $keyStats = $todayStats['by_key'][$index] ?? [
            'requests' => 0,
            'prompt_tokens' => 0,
            'candidates_tokens' => 0,
            'total_tokens' => 0,
            'last_latency' => 0,
            'status' => 'unknown'
        ];

        $healthInfo = $health[$index] ?? null;
        $status = $healthInfo ? $healthInfo['status'] : ($keyStats['status'] !== 'unknown' ? $keyStats['status'] : 'active');
        $latency = $healthInfo ? $healthInfo['latency_ms'] : $keyStats['last_latency'];
        $lastTested = $healthInfo ? $healthInfo['last_tested'] : null;

        if ($status === 'active') $activeCount++;
        elseif ($status === 'quota_exhausted') $exhaustedCount++;
        elseif ($status === 'invalid') $invalidCount++;
        else $activeCount++;

        $keysList[] = [
            'id' => $keyId,
            'index' => $index,
            'label' => $label,
            'key_masked' => $maskedKey,
            'key_raw' => $apiKey,
            'status' => $status,
            'requests_today' => $keyStats['requests'],
            'tokens_today' => $keyStats['total_tokens'],
            'rpd_limit' => 500,
            'latency_ms' => $latency,
            'last_tested' => $lastTested,
            'created_at' => $entry['created_at'] ?? ''
        ];
    }

    sendResponse(true, [
        'summary' => [
            'total_requests_today' => $todayStats['total_requests'],
            'total_tokens_today' => $todayStats['total_tokens'],
            'active_keys' => $activeCount,
            'exhausted_keys' => $exhaustedCount,
            'invalid_keys' => $invalidCount,
            'total_keys' => count($entries)
        ],
        'keys' => $keysList,
        'recent_logs' => array_slice($logs, 0, 50)
    ]);
}

/**
 * Fast lightweight Gemini API key health probe via models endpoint.
 * Bypasses generateContent inference & thinking tokens for sub-100ms response time.
 */
function pingGeminiKeyHealth($apiKey, $timeout = 6) {
    $startTime = microtime(true);
    $url = "https://generativelanguage.googleapis.com/v1beta/models?key=" . urlencode($apiKey);
    $httpCode = 0;

    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => $timeout,
            CURLOPT_CONNECTTIMEOUT => 3,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2
        ]);
        curl_exec($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
    } else {
        $opts = [
            'http' => [
                'method'        => 'GET',
                'timeout'       => $timeout,
                'ignore_errors' => true
            ],
            'ssl' => [
                'verify_peer'      => false,
                'verify_peer_name' => false
            ]
        ];
        $context = stream_context_create($opts);
        @file_get_contents($url, false, $context);
        if (isset($http_response_header) && is_array($http_response_header)) {
            foreach ($http_response_header as $header) {
                if (preg_match('#HTTP/[0-9\.]+\s+([0-9]+)#i', $header, $m)) {
                    $httpCode = intval($m[1]);
                    break;
                }
            }
        }
    }

    $latencyMs = round((microtime(true) - $startTime) * 1000);
    if ($httpCode === 200) {
        $status = 'active';
    } elseif ($httpCode === 429) {
        $status = 'quota_exhausted';
    } elseif ($httpCode === 0 || $httpCode >= 500) {
        $status = 'unknown';
    } else {
        $status = 'invalid';
    }

    return [
        'http_code'  => $httpCode,
        'latency_ms' => $latencyMs,
        'status'     => $status
    ];
}

// --- ACTION 7: TEST GEMINI KEYS HEALTH ---
if ($action === 'test_keys') {
    $targetIndex = isset($_GET['key_index']) ? intval($_GET['key_index']) : -1;
    $dataDir = __DIR__ . '/gemini_keys_data';
    if (!is_dir($dataDir)) @mkdir($dataDir, 0777, true);
    $healthFile = $dataDir . '/gemini_health_cache.json';

    $health = file_exists($healthFile) ? json_decode(file_get_contents($healthFile), true) : [];
    if (!is_array($health)) $health = [];

    $entries = getGeminiKeyEntries();
    $testResults = [];

    foreach ($entries as $index => $entry) {
        if ($targetIndex >= 0 && $index !== $targetIndex) {
            continue;
        }
        $apiKey = $entry['key'] ?? '';
        if (empty($apiKey)) continue;

        $probe = pingGeminiKeyHealth($apiKey, 6);
        $httpCode = $probe['http_code'];
        $latencyMs = $probe['latency_ms'];
        $status = $probe['status'];

        $health[$index] = [
            'id' => $entry['id'] ?? ('gem_key_' . ($index + 1)),
            'index' => $index,
            'label' => $entry['label'] ?? ('مفتاح المعالجة الذكية #' . ($index + 1)),
            'key_masked' => substr($apiKey, 0, 8) . '...' . substr($apiKey, -4),
            'http_code' => $httpCode,
            'status' => $status,
            'latency_ms' => $latencyMs,
            'last_tested' => date('Y-m-d H:i:s')
        ];

        $testResults[] = $health[$index];
    }

    @file_put_contents($healthFile, json_encode($health, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
    sendResponse(true, ['tested' => $testResults]);
}

// --- ACTION 7.1: ADD A NEW GEMINI API KEY ---
if ($action === 'add_gemini_key' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $rawInput = file_get_contents('php://input');
    $data = json_decode($rawInput, true);
    $key = trim($data['key'] ?? '');
    $label = trim($data['label'] ?? '');

    if (empty($key)) {
        sendResponse(false, "يرجى إدخال رمز مفتاح المعالجة الذكية.");
    }
    if (strlen($key) < 15) {
        sendResponse(false, "رمز مفتاح المعالجة الذكية قصير جداً وغير صالح.");
    }

    $entries = getGeminiKeyEntries();
    foreach ($entries as $e) {
        if (($e['key'] ?? '') === $key) {
            sendResponse(false, "هذا المفتاح مضاف مسبقاً في النظام.");
        }
    }

    if (empty($label)) {
        $label = 'مفتاح المعالجة الذكية #' . (count($entries) + 1);
    }

    // Quick verification ping
    $probe = pingGeminiKeyHealth($key, 6);
    $httpCode = $probe['http_code'];

    $newEntry = [
        'id' => 'gem_key_' . uniqid(),
        'label' => $label,
        'key' => $key,
        'created_at' => date('Y-m-d H:i:s')
    ];

    $entries[] = $newEntry;
    if (!saveGeminiKeyEntries($entries)) {
        sendResponse(false, "فشل حفظ المفتاح على الخادم. يرجى التحقق من أذونات التخزين.");
    }

    // Update health cache
    $dataDir = __DIR__ . '/gemini_keys_data';
    $healthFile = $dataDir . '/gemini_health_cache.json';
    $health = file_exists($healthFile) ? json_decode(file_get_contents($healthFile), true) : [];
    if (!is_array($health)) $health = [];
    $newIndex = count($entries) - 1;
    $health[$newIndex] = [
        'id' => $newEntry['id'],
        'index' => $newIndex,
        'label' => $label,
        'key_masked' => substr($key, 0, 8) . '...' . substr($key, -4),
        'http_code' => $httpCode,
        'status' => $probe['status'],
        'latency_ms' => $probe['latency_ms'],
        'last_tested' => date('Y-m-d H:i:s')
    ];
    @file_put_contents($healthFile, json_encode($health, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));

    sendResponse(true, [
        'message' => ($httpCode === 200) ? 'تمت إضافة المفتاح واختباره بنجاح وهو نشط (Active)!' : 'تمت إضافة المفتاح ولكن اختبار الاتصال أرجع كود: ' . $httpCode,
        'entry' => $newEntry,
        'http_code' => $httpCode
    ]);
}

// --- ACTION 7.2: EDIT AN EXISTING GEMINI API KEY ---
if ($action === 'edit_gemini_key' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $rawInput = file_get_contents('php://input');
    $data = json_decode($rawInput, true);
    $index = isset($data['index']) ? intval($data['index']) : -1;
    $id = $data['id'] ?? '';
    $key = isset($data['key']) ? trim($data['key']) : null;
    $label = isset($data['label']) ? trim($data['label']) : null;

    $entries = getGeminiKeyEntries();
    $targetIndex = -1;

    if ($index >= 0 && $index < count($entries)) {
        $targetIndex = $index;
    } elseif (!empty($id)) {
        foreach ($entries as $i => $e) {
            if (($e['id'] ?? '') === $id) {
                $targetIndex = $i;
                break;
            }
        }
    }

    if ($targetIndex === -1) {
        sendResponse(false, "المفتاح المطلوب تعديله غير موجود.");
    }

    if ($key !== null && $key !== '' && strpos($key, '...') === false) {
        if (strlen($key) < 15) {
            sendResponse(false, "رمز مفتاح المعالجة الذكية قصير جداً وغير صالح.");
        }
        foreach ($entries as $idx => $existingEntry) {
            if ($idx !== $targetIndex && ($existingEntry['key'] ?? '') === $key) {
                sendResponse(false, "هذا المفتاح مضاف مسبقاً ضمن القائمة.");
            }
        }
        $entries[$targetIndex]['key'] = $key;
    }

    if ($label !== null) {
        $entries[$targetIndex]['label'] = ($label !== '') ? $label : ('مفتاح المعالجة الذكية #' . ($targetIndex + 1));
    }

    $entries[$targetIndex]['updated_at'] = date('Y-m-d H:i:s');
    if (!saveGeminiKeyEntries($entries)) {
        sendResponse(false, "فشل حفظ التعديلات على الخادم. يرجى التحقق من أذونات التخزين.");
    }

    // Re-test edited key
    $testedKey = $entries[$targetIndex]['key'];
    $probe = pingGeminiKeyHealth($testedKey, 6);
    $httpCode = $probe['http_code'];

    $dataDir = __DIR__ . '/gemini_keys_data';
    $healthFile = $dataDir . '/gemini_health_cache.json';
    $health = file_exists($healthFile) ? json_decode(file_get_contents($healthFile), true) : [];
    if (!is_array($health)) $health = [];
    $health[$targetIndex] = [
        'id' => $entries[$targetIndex]['id'] ?? ('gem_key_' . ($targetIndex + 1)),
        'index' => $targetIndex,
        'label' => $entries[$targetIndex]['label'] ?? ('مفتاح المعالجة الذكية #' . ($targetIndex + 1)),
        'key_masked' => substr($testedKey, 0, 8) . '...' . substr($testedKey, -4),
        'http_code' => $httpCode,
        'status' => $probe['status'],
        'latency_ms' => $probe['latency_ms'],
        'last_tested' => date('Y-m-d H:i:s')
    ];
    @file_put_contents($healthFile, json_encode($health, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));

    sendResponse(true, [
        'message' => 'تم حفظ التعديلات واختبار المفتاح بنجاح.',
        'entry' => $entries[$targetIndex]
    ]);
}

// --- ACTION 7.3: DELETE A GEMINI API KEY ---
if ($action === 'delete_gemini_key' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $rawInput = file_get_contents('php://input');
    $data = json_decode($rawInput, true);
    $index = isset($data['index']) ? intval($data['index']) : -1;
    $id = $data['id'] ?? '';

    $entries = getGeminiKeyEntries();
    if (count($entries) <= 1) {
        sendResponse(false, "لا يمكن حذف المفتاح الأخير. يجب الإبقاء على مفتاح واحد على الأقل للذكاء الاصطناعي.");
    }

    $targetIndex = -1;
    if ($index >= 0 && $index < count($entries)) {
        $targetIndex = $index;
    } elseif (!empty($id)) {
        foreach ($entries as $i => $e) {
            if (($e['id'] ?? '') === $id) {
                $targetIndex = $i;
                break;
            }
        }
    }

    if ($targetIndex === -1) {
        sendResponse(false, "المفتاح المطلوب حذفه غير موجود.");
    }

    $deleted = array_splice($entries, $targetIndex, 1);
    if (!saveGeminiKeyEntries($entries)) {
        sendResponse(false, "فشل حفظ التغييرات بعد الحذف على الخادم. يرجى التحقق من أذونات التخزين.");
    }

    // Rebuild health cache and remap daily usage stats indices after splicing
    $dataDir = __DIR__ . '/gemini_keys_data';
    $healthFile = $dataDir . '/gemini_health_cache.json';
    if (file_exists($healthFile)) {
        @unlink($healthFile);
    }
    $dailyStatsFile = $dataDir . '/gemini_daily_stats.json';
    if (file_exists($dailyStatsFile)) {
        $dailyStats = json_decode(@file_get_contents($dailyStatsFile), true);
        if (is_array($dailyStats)) {
            $statsChanged = false;
            foreach ($dailyStats as $dateKey => &$dayBucket) {
                if (!isset($dayBucket['by_key']) || !is_array($dayBucket['by_key'])) continue;
                $newByKey = [];
                foreach ($dayBucket['by_key'] as $kIdx => $kData) {
                    $ki = intval($kIdx);
                    if ($ki < $targetIndex) {
                        $newByKey[$ki] = $kData;
                    } elseif ($ki > $targetIndex) {
                        $newByKey[$ki - 1] = $kData;
                    }
                }
                $dayBucket['by_key'] = $newByKey;
                $statsChanged = true;
            }
            unset($dayBucket);
            if ($statsChanged) {
                @file_put_contents($dailyStatsFile, json_encode($dailyStats, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE), LOCK_EX);
            }
        }
    }

    sendResponse(true, [
        'message' => 'تم حذف المفتاح بنجاح.',
        'remaining_count' => count($entries)
    ]);
}

// --- POST GEMINI REQUEST HELPER (SAFE FOR cURL AND STREAM CONTEXT) ---
function postGeminiRequest($url, $payload, $timeout = 15) {
    $startTime = microtime(true);
    $response = false;
    $httpCode = 0;

    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_POST, true);
        curl_setopt($ch, CURLOPT_POSTFIELDS, $payload);
        curl_setopt($ch, CURLOPT_HTTPHEADER, ['Content-Type: application/json']);
        curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
        curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, 2);
        curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 15);
        curl_setopt($ch, CURLOPT_TIMEOUT, $timeout);
        $response = curl_exec($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $curlErr = curl_error($ch);
        curl_close($ch);
        if ($httpCode === 0 && !empty($curlErr)) {
            $response = json_encode(['error' => ['message' => "cURL Network/Timeout ($curlErr)"]]);
        }
    } else {
        $opts = [
            'http' => [
                'method'  => 'POST',
                'header'  => "Content-Type: application/json\r\n",
                'content' => $payload,
                'timeout' => $timeout,
                'ignore_errors' => true
            ],
            'ssl' => [
                'verify_peer' => false,
                'verify_peer_name' => false
            ]
        ];
        $context  = stream_context_create($opts);
        $response = @file_get_contents($url, false, $context);
        
        if (isset($http_response_header) && is_array($http_response_header)) {
            foreach ($http_response_header as $header) {
                if (preg_match('#HTTP/[0-9\.]+\s+([0-9]+)#i', $header, $m)) {
                    $httpCode = intval($m[1]);
                    break;
                }
            }
        }
    }

    $latencyMs = round((microtime(true) - $startTime) * 1000);
    return [
        'response' => $response,
        'http_code' => $httpCode,
        'latency_ms' => $latencyMs
    ];
}

/**
 * Shared fast-fail Gemini cascade across models and API keys.
 * - Rotates through all API keys on per-account HTTP 429 (quota) errors.
 * - Immediately fails over to the next model on 404, limit:0, timeouts (0), or non-lite 503s.
 * - Caps congested non-lite fallback models to a 20s timeout so generation never hangs.
 */
function callGeminiCascade($payload, $API_KEYS, $modelsToTry, $numQuestionsForLog = 0, $defaultTimeout = 60, $logSuccess = true) {
    $lastError = '';
    $lastHttpCode = 0;

    foreach ($modelsToTry as $modelName) {
        $isLite = (stripos($modelName, 'lite') !== false);
        $timeout = $isLite ? $defaultTimeout : min($defaultTimeout, 20);

        foreach ($API_KEYS as $index => $apiKey) {
            $url = "https://generativelanguage.googleapis.com/v1beta/models/" . urlencode($modelName) . ":generateContent?key=" . $apiKey;
            $req = postGeminiRequest($url, $payload, $timeout);
            $respText = $req['response'];
            $httpCode = (int)($req['http_code'] ?? 0);
            $latencyMs = (int)($req['latency_ms'] ?? 0);
            $lastHttpCode = $httpCode;

            if ($httpCode === 200 && !empty($respText)) {
                $jsonRes = json_decode($respText, true);
                if (is_array($jsonRes) && !isset($jsonRes['error'])) {
                    if ($logSuccess) {
                        recordGeminiUsage($index, $apiKey, 200, $respText, $latencyMs, $numQuestionsForLog, $modelName);
                    }
                    return [
                        'success' => true,
                        'response' => $respText,
                        'json' => $jsonRes,
                        'http_code' => 200,
                        'latency_ms' => $latencyMs,
                        'key_index' => $index,
                        'api_key' => $apiKey,
                        'model' => $modelName,
                        'error' => ''
                    ];
                }
                $lastError = $jsonRes['error']['message'] ?? 'Unknown API Error';
                recordGeminiUsage($index, $apiKey, 200, $respText, $latencyMs, 0, $modelName);
                continue;
            }

            $respStr = strval($respText);
            $lastError = "HTTP {$httpCode}: " . substr($respStr, 0, 150);
            recordGeminiUsage($index, $apiKey, $httpCode, $respText, $latencyMs, 0, $modelName);

            // Model-wide failures: jump straight to the next model without wasting time on remaining keys
            if ($httpCode === 404 || $httpCode === 0) {
                break;
            }
            if ($httpCode === 429 && stripos($respStr, 'limit: 0') !== false) {
                break;
            }
            if ($httpCode === 503 && !$isLite) {
                break;
            }
            // Otherwise (per-account 429, transient lite 503, or invalid key 400/403): rotate to next API key
        }
    }

    return [
        'success' => false,
        'response' => false,
        'json' => null,
        'http_code' => $lastHttpCode,
        'latency_ms' => 0,
        'key_index' => -1,
        'api_key' => '',
        'model' => '',
        'error' => $lastError
    ];
}

// --- ACTION 3: SAVE QUIZ TO DB & JSON ---
if ($action === 'save' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $data = json_decode(file_get_contents("php://input"), true);
    $subjectId = $data['subjectId'] ?? '';
    $subjectName = $data['subjectName'] ?? 'مادة دراسية';
    $chapterName = $data['chapterName'] ?? 'المحاضرة العامة';
    $quizName = $data['quizName'] ?? 'اختبار تجريبي';
    $typesSummary = $data['typesSummary'] ?? 'خيارات متعددة';
    $questions = $data['questions'] ?? [];
    $specialty = $data['specialty'] ?? '';
    $year = isset($data['year']) ? intval($data['year']) : null;
    $semester = isset($data['semester']) ? intval($data['semester']) : null;
    $mode = $data['mode'] ?? 'ai_generation';
    $difficulty = $data['difficulty'] ?? 'medium';

    if (empty($subjectId) || empty($questions)) sendResponse(false, "Missing data.");

    $quizzesDir = __DIR__ . '/../quizzes_data';
    if (!is_dir($quizzesDir)) mkdir($quizzesDir, 0777, true);

    $quizId = 'quiz_' . uniqid() . '_' . bin2hex(random_bytes(2));
    $filePath = $quizzesDir . '/' . $quizId . '.json';

    $quizData = [
        'id' => $quizId,
        'subject_id' => $subjectId,
        'subject_name' => $subjectName,
        'chapter_name' => $chapterName,
        'specialty' => $specialty,
        'year' => $year,
        'semester' => $semester,
        'quiz_name' => $quizName,
        'types_summary' => $typesSummary,
        'creation_mode' => $mode,
        'difficulty' => $difficulty,
        'language' => summarizeQuizLanguage($questions),
        'created_at' => date('Y-m-d H:i:s'),
        'questions' => $questions
    ];

    file_put_contents($filePath, json_encode($quizData, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));

    // Save link to subject_links table if table exists
    if ($pdo) {
        try {
            $tableLinks = getAiExamSubjectLinksTable($pdo);
            $stmt = $pdo->prepare("INSERT INTO {$tableLinks} (subject_id, url, title, type) VALUES (?, ?, ?, 'quiz')");
            $stmt->execute([$subjectId, $quizId, $quizName]);
        } catch (Throwable $e) {}
    }

    sendResponse(true, ["message" => "Quiz saved!", "quizId" => $quizId]);
}

// --- HELPER: GET QUIZ TRASH DIR & AUTO-CLEANUP ---
function ai_exam_get_trash_dir() {
    $trashDir = __DIR__ . '/../quizzes_data/trash';
    if (!is_dir($trashDir)) {
        @mkdir($trashDir, 0777, true);
        @file_put_contents($trashDir . '/.htaccess', "Order Deny,Allow\nDeny from all\n");
    }
    return $trashDir;
}

function ai_exam_cleanup_expired_trash($days = 30) {
    $trashDir = ai_exam_get_trash_dir();
    $files = glob($trashDir . '/*.json');
    if (!is_array($files)) return 0;

    $now = time();
    $threshold = $days * 86400; // 30 days retention
    $purged = 0;

    foreach ($files as $f) {
        $filename = basename($f);
        if (strpos($filename, 'quiz_') !== 0) continue;

        $content = @file_get_contents($f);
        if (!$content) continue;

        $data = json_decode($content, true);
        $deletedTime = 0;
        if (is_array($data) && !empty($data['deleted_at'])) {
            $deletedTime = strtotime($data['deleted_at']);
        }
        if (!$deletedTime) {
            $deletedTime = filemtime($f);
        }

        if (($now - $deletedTime) >= $threshold) {
            @unlink($f);
            $purged++;
        }
    }
    return $purged;
}

// --- ACTION 4: GET QUIZ ---
if ($action === 'get') {
    $rawQuizId = $_GET['id'] ?? '';
    $quizId = preg_replace('/[^a-zA-Z0-9_-]/', '', $rawQuizId);
    if (empty($quizId) || strpos($quizId, 'quiz_') !== 0) sendResponse(false, "Missing or invalid quiz ID.");
    
    $filePath = __DIR__ . '/../quizzes_data/' . $quizId . '.json';
    $isFromTrash = false;
    if (!file_exists($filePath) || basename($filePath) !== ($quizId . '.json')) {
        $trashPath = ai_exam_get_trash_dir() . '/' . $quizId . '.json';
        if (file_exists($trashPath) && basename($trashPath) === ($quizId . '.json')) {
            $filePath = $trashPath;
            $isFromTrash = true;
        } else {
            sendResponse(false, "Quiz not found.");
        }
    }

    if ($isFromTrash) {
        $pass = ai_exam_read_passkey();
        $canSeeTrash = !empty($pass) && (
            dent2025_check_rbac_permission($pass, 'edit_basic_subject') ||
            dent2025_check_rbac_permission($pass, 'delete_subject') ||
            dent2025_check_rbac_permission($pass, 'manage_passwords')
        );
        if (!$canSeeTrash) {
            sendResponse(false, "هذا الاختبار موجود في سلة المحذوفات ولا يمكن الوصول إليه.");
        }
    }
    
    $quizData = json_decode(file_get_contents($filePath), true);
    if (!is_array($quizData)) {
        sendResponse(false, "Invalid quiz data.");
    }

    $isHidden = !empty($quizData['is_hidden']) || !empty($quizData['hidden']);
    if ($isHidden) {
        $pass = ai_exam_read_passkey();
        
        $qSpec = $quizData['specialty'] ?? ($_GET['specialty'] ?? null);
        $qYear = (isset($quizData['year']) && $quizData['year'] !== '') ? intval($quizData['year']) : (isset($_GET['year']) && $_GET['year'] !== '' ? intval($_GET['year']) : null);
        $qSem = (isset($quizData['semester']) && $quizData['semester'] !== '') ? intval($quizData['semester']) : (isset($_GET['semester']) && $_GET['semester'] !== '' ? intval($_GET['semester']) : null);

        // Fallback resolve from subject if needed
        $dataSubjectId = (string)($quizData['subject_id'] ?? ($_GET['subject_id'] ?? ''));
        if (($qSpec === null || $qYear === null || $qSem === null) && $dataSubjectId !== '' && isset($pdo) && $pdo !== null) {
            try {
                $tableSubs = getAiExamSubjectsTable($pdo);
                $stmt = $pdo->prepare("SELECT specialty, year, semester FROM {$tableSubs} WHERE id = ? LIMIT 1");
                $stmt->execute([$dataSubjectId]);
                $subRow = $stmt->fetch(PDO::FETCH_ASSOC);
                if ($subRow) {
                    if ($qSpec === null) $qSpec = $subRow['specialty'] ?? '';
                    if ($qYear === null && isset($subRow['year'])) $qYear = intval($subRow['year']);
                    if ($qSem === null && isset($subRow['semester'])) $qSem = intval($subRow['semester']);
                }
            } catch (Throwable $e) {}
        }

        $isAuthorized = dent2025_check_rbac_permission($pass, 'edit_basic_subject', $qSpec, $qYear, $qSem) ||
                        dent2025_check_rbac_permission($pass, 'edit_core_subject', $qSpec, $qYear, $qSem) ||
                        dent2025_check_rbac_permission($pass, 'manage_passwords');
        if (!$isAuthorized) {
            sendResponse(false, "هذا الاختبار غير متاح حالياً للطلاب (تم إخفاؤه من قبل المشرف).");
        }
    }

    if (empty($quizData['id'])) {
        $quizData['id'] = $quizId;
    }

    sendResponse(true, $quizData);
}

// --- ACTION 5: LIST ALL SAVED QUIZZES ---
if ($action === 'list_quizzes') {
    try {
        $subjectId = $_GET['subject_id'] ?? '';
        $specialty = strtolower(trim((string)($_GET['specialty'] ?? '')));
        $year = (isset($_GET['year']) && $_GET['year'] !== '') ? intval($_GET['year']) : null;
        if ($specialty === 'pre-med' && ($year === 0 || $year === 1)) {
            $year = 1;
        }
        $semester = (isset($_GET['semester']) && $_GET['semester'] !== '') ? intval($_GET['semester']) : null;

        $pass = ai_exam_read_passkey();
        global $JSON_INPUT;
        $includeHidden = (!empty($_GET['include_hidden']) || !empty($_POST['include_hidden']) || !empty($JSON_INPUT['include_hidden']));
        $canRequestHidden = $includeHidden && !empty($pass);

        $quizzesDir = __DIR__ . '/../quizzes_data';
        if (!is_dir($quizzesDir)) {
            @mkdir($quizzesDir, 0777, true);
        }
        
        $files = glob($quizzesDir . '/*.json');
        if (!is_array($files)) {
            $files = [];
        }
        
        $list = [];
        $subjectMetaCache = [];
        foreach ($files as $f) {
            $filename = basename($f);
            // Ignore system/meta files or non-quiz files
            if ($filename === 'exam_generation_limits.json' || strpos($filename, 'quiz_') !== 0) {
                // If legacy rate limit file is still sitting in quizzes_data, remove it permanently
                if ($filename === 'exam_generation_limits.json') {
                    @unlink($f);
                }
                continue;
            }

            $fileContent = @file_get_contents($f);
            if (!$fileContent) continue;
            
            $data = json_decode($fileContent, true);
            if (!is_array($data) || empty($data['id']) || empty($data['questions']) || !is_array($data['questions'])) continue;
            
            $isHidden = !empty($data['is_hidden']) || !empty($data['hidden']);

            $dataSubjectId = (string)($data['subject_id'] ?? '');
            if ($subjectId && $dataSubjectId !== (string)$subjectId) {
                continue;
            }

            $resolvedSpecialty = strtolower(trim((string)($data['specialty'] ?? '')));
            $resolvedYear = (isset($data['year']) && $data['year'] !== '') ? intval($data['year']) : null;
            $resolvedSemester = (isset($data['semester']) && $data['semester'] !== '') ? intval($data['semester']) : null;

            if ((empty($resolvedSpecialty) || $resolvedYear === null || $resolvedSemester === null) && $dataSubjectId !== '') {
                if (!array_key_exists($dataSubjectId, $subjectMetaCache)) {
                    $subjectMetaCache[$dataSubjectId] = null;
                    if (isset($pdo) && $pdo !== null) {
                        try {
                            $tableSubs = getAiExamSubjectsTable($pdo);
                            $stmt = $pdo->prepare("SELECT specialty, year, semester FROM {$tableSubs} WHERE id = ? LIMIT 1");
                            $stmt->execute([$dataSubjectId]);
                            $subjectMetaCache[$dataSubjectId] = $stmt->fetch(PDO::FETCH_ASSOC) ?: null;
                        } catch (Throwable $e) {
                            $subjectMetaCache[$dataSubjectId] = null;
                        }
                    }
                }

                if (is_array($subjectMetaCache[$dataSubjectId])) {
                    if (empty($resolvedSpecialty)) $resolvedSpecialty = strtolower(trim((string)($subjectMetaCache[$dataSubjectId]['specialty'] ?? '')));
                    if ($resolvedYear === null && isset($subjectMetaCache[$dataSubjectId]['year'])) $resolvedYear = intval($subjectMetaCache[$dataSubjectId]['year']);
                    if ($resolvedSemester === null && isset($subjectMetaCache[$dataSubjectId]['semester'])) $resolvedSemester = intval($subjectMetaCache[$dataSubjectId]['semester']);
                }
            }
            if ($resolvedSpecialty === 'pre-med' && ($resolvedYear === 0 || $resolvedYear === 1)) {
                $resolvedYear = 1;
            }

            if ($isHidden) {
                $canSeeThisHidden = $canRequestHidden && ai_exam_has_quiz_permission(
                    $pass,
                    ['edit_basic_subject', 'edit_core_subject', 'manage_passwords'],
                    $resolvedSpecialty ?: null,
                    $resolvedYear,
                    $resolvedSemester
                );
                if (!$canSeeThisHidden) {
                    continue;
                }
            }

            if ($specialty && $resolvedSpecialty !== $specialty) {
                continue;
            }
            if ($year !== null && $resolvedYear !== $year) {
                continue;
            }
            if ($semester !== null && $resolvedSemester !== $semester) {
                continue;
            }
            $list[] = [
                'id' => $data['id'] ?? basename($f, '.json'),
                'subject_id' => $dataSubjectId,
                'specialty' => $resolvedSpecialty,
                'year' => $resolvedYear,
                'semester' => $resolvedSemester,
                'subject_name' => $data['subject_name'] ?? 'مادة دراسية',
                'chapter_name' => $data['chapter_name'] ?? 'عام',
                'quiz_name' => $data['quiz_name'] ?? 'اختبار',
                'num_questions' => count($data['questions'] ?? []),
                'types_summary' => $data['types_summary'] ?? 'أسئلة متعددة',
                'creation_mode' => $data['creation_mode'] ?? 'ai_generation',
                'difficulty' => $data['difficulty'] ?? 'medium',
                'created_at' => $data['created_at'] ?? '',
                'is_hidden' => $isHidden
            ];
        }
        
        // Sort descending by created_at
        usort($list, function($a, $b) {
            return strcmp($b['created_at'], $a['created_at']);
        });
        
        sendResponse(true, $list);
    } catch (Exception $e) {
        sendResponse(false, "Error loading quizzes: " . $e->getMessage());
    }
}

// --- ACTION 8: DELETE A SAVED QUIZ (MOVE TO TRASH - 30 DAYS RETENTION) ---
if ($action === 'delete_quiz' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $pass = ai_exam_read_passkey();
    if (!ai_exam_caller_has_any_quiz_perm($pass, ['edit_basic_subject', 'edit_core_subject', 'delete_subject'])) {
        http_response_code(403);
        sendResponse(false, "غير مصرح: صلاحيات المشرف مطلوبة لحذف الاختبار.");
    }
    global $JSON_INPUT;
    $data = $JSON_INPUT ?: (json_decode(file_get_contents("php://input"), true) ?: []);
    $quizId = $data['id'] ?? $data['quiz_id'] ?? $_GET['id'] ?? '';

    if (empty($quizId)) sendResponse(false, "Missing quiz ID.");

    $cleanId = preg_replace('/[^a-zA-Z0-9_-]/', '', $quizId);
    if ($cleanId === 'exam_generation_limits') {
        if (!dent2025_check_rbac_permission($pass, 'manage_passwords')) {
            http_response_code(403);
            sendResponse(false, "غير مصرح: هذه العملية للمشرف العام فقط.");
        }
        $legacyPath = __DIR__ . '/../quizzes_data/exam_generation_limits.json';
        if (file_exists($legacyPath)) @unlink($legacyPath);
        sendResponse(true, ["message" => "Legacy limits cleaned successfully."]);
    }
    if (strpos($cleanId, 'quiz_') !== 0) {
        sendResponse(false, "Invalid quiz ID.");
    }

    $filePath = __DIR__ . '/../quizzes_data/' . $cleanId . '.json';
    $trashDir = ai_exam_get_trash_dir();
    $trashPath = $trashDir . '/' . $cleanId . '.json';

    if (!file_exists($filePath)) {
        if (file_exists($trashPath)) {
            sendResponse(true, ["message" => "الاختبار موجود بالفعل في سلة المحذوفات.", "trashed" => true]);
        }
        sendResponse(false, "الملف غير موجود.");
    }

    $content = @file_get_contents($filePath);
    $quizData = json_decode($content, true) ?: [];
    list($qSpec, $qYear, $qSem) = ai_exam_resolve_quiz_context($quizData, $pdo ?? null);
    if (!ai_exam_has_quiz_permission($pass, ['edit_basic_subject', 'edit_core_subject', 'delete_subject', 'manage_passwords'], $qSpec, $qYear, $qSem)) {
        http_response_code(403);
        sendResponse(false, "غير مصرح: لا تملك صلاحية حذف اختبار تابع لدفعة أخرى.");
    }

    $passInfo = !empty($pass) ? dent2025_get_passkey_info($pass, false) : null;
    $operator = ($passInfo && !empty($passInfo['label'])) ? $passInfo['label'] : 'مشرف';

    // Stamp trash metadata
    $quizData['deleted_at'] = date('Y-m-d H:i:s');
    $quizData['deleted_by'] = $operator;
    $quizData['expires_at'] = date('Y-m-d H:i:s', time() + (30 * 86400)); // 30 days retention

    $saved = @file_put_contents($trashPath, json_encode($quizData, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
    if ($saved !== false) {
        @unlink($filePath);
    } else {
        sendResponse(false, "فشل نقل الاختبار إلى سلة المحذوفات.");
    }

    // Remove from wp_dent2025_subject_links so it doesn't show in chapters/subjects view
    if (isset($pdo) && $pdo !== null) {
        try {
            $tableLinks = getAiExamSubjectLinksTable($pdo);
            $stmt = $pdo->prepare("DELETE FROM {$tableLinks} WHERE url = ? AND type = 'quiz'");
            $stmt->execute([$cleanId]);
        } catch (Throwable $e) {}
    }

    // Run background cleanup for any expired items (>30 days)
    ai_exam_cleanup_expired_trash(30);

    sendResponse(true, [
        "message" => "تم نقل الاختبار إلى سلة المحذوفات بنجاح. سيتم حفظه لمدة 30 يوماً قبل الحذف التلقائي ويمكن استعادته في أي وقت.",
        "trashed" => true,
        "quiz_id" => $cleanId,
        "quiz_name" => $quizData['quiz_name'] ?? 'اختبار'
    ]);
}

// --- ACTION 8.1: LIST TRASHED QUIZZES ---
if ($action === 'list_trashed_quizzes') {
    try {
        $pass = ai_exam_read_passkey();
        if (!ai_exam_caller_has_any_quiz_perm($pass, ['edit_basic_subject', 'edit_core_subject', 'delete_subject'])) {
            http_response_code(403);
            sendResponse(false, "غير مصرح: صلاحيات المشرف مطلوبة لعرض سلة المحذوفات.");
        }

        // Clean up expired items first (> 30 days)
        ai_exam_cleanup_expired_trash(30);

        $trashDir = ai_exam_get_trash_dir();
        $files = glob($trashDir . '/*.json');
        if (!is_array($files)) $files = [];

        $list = [];
        $now = time();

        foreach ($files as $f) {
            $filename = basename($f);
            if (strpos($filename, 'quiz_') !== 0) continue;

            $content = @file_get_contents($f);
            if (!$content) continue;

            $data = json_decode($content, true);
            if (!is_array($data) || empty($data['id'])) continue;

            list($qSpec, $qYear, $qSem) = ai_exam_resolve_quiz_context($data, $pdo ?? null);
            if (!ai_exam_has_quiz_permission($pass, ['edit_basic_subject', 'edit_core_subject', 'delete_subject', 'manage_passwords'], $qSpec, $qYear, $qSem)) {
                continue;
            }

            $deletedAt = $data['deleted_at'] ?? date('Y-m-d H:i:s', filemtime($f));
            $deletedTime = strtotime($deletedAt);
            $expireTime = !empty($data['expires_at']) ? strtotime($data['expires_at']) : ($deletedTime + (30 * 86400));

            $secondsLeft = max(0, $expireTime - $now);
            $daysLeft = ceil($secondsLeft / 86400);

            $list[] = [
                'id' => $data['id'],
                'quiz_name' => $data['quiz_name'] ?? 'اختبار محذوف',
                'subject_id' => $data['subject_id'] ?? '',
                'subject_name' => $data['subject_name'] ?? 'مادة دراسية',
                'chapter_name' => $data['chapter_name'] ?? 'عام',
                'specialty' => $qSpec ?? '',
                'year' => $qYear,
                'semester' => $qSem,
                'num_questions' => count($data['questions'] ?? []),
                'created_at' => $data['created_at'] ?? '',
                'deleted_at' => $deletedAt,
                'deleted_by' => $data['deleted_by'] ?? 'مشرف',
                'expires_at' => date('Y-m-d H:i:s', $expireTime),
                'days_left' => $daysLeft,
                'is_trashed' => true
            ];
        }

        // Sort descending by deleted_at
        usort($list, function($a, $b) {
            return strcmp($b['deleted_at'], $a['deleted_at']);
        });

        sendResponse(true, $list);
    } catch (Exception $e) {
        sendResponse(false, "Error loading trashed quizzes: " . $e->getMessage());
    }
}

// --- ACTION 8.2: RESTORE TRASHED QUIZ ---
if ($action === 'restore_quiz' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $pass = ai_exam_read_passkey();
    if (!ai_exam_caller_has_any_quiz_perm($pass, ['edit_basic_subject', 'edit_core_subject', 'delete_subject'])) {
        http_response_code(403);
        sendResponse(false, "غير مصرح: صلاحيات المشرف مطلوبة لاستعادة الاختبار.");
    }

    global $JSON_INPUT;
    $data = $JSON_INPUT ?: (json_decode(file_get_contents("php://input"), true) ?: []);
    $quizId = $data['id'] ?? $data['quiz_id'] ?? $_GET['id'] ?? '';

    if (empty($quizId)) sendResponse(false, "Missing quiz ID.");
    $cleanId = preg_replace('/[^a-zA-Z0-9_-]/', '', $quizId);
    if (strpos($cleanId, 'quiz_') !== 0) sendResponse(false, "Invalid quiz ID.");

    $trashDir = ai_exam_get_trash_dir();
    $trashFile = $trashDir . '/' . $cleanId . '.json';
    if (!file_exists($trashFile)) {
        sendResponse(false, "الاختبار غير موجود في سلة المحذوفات أو تم حذفه نهائياً.");
    }

    $content = @file_get_contents($trashFile);
    $quizData = json_decode($content, true);
    if (!is_array($quizData)) sendResponse(false, "بيانات الاختبار تالفة.");

    list($qSpec, $qYear, $qSem) = ai_exam_resolve_quiz_context($quizData, $pdo ?? null);
    if (!ai_exam_has_quiz_permission($pass, ['edit_basic_subject', 'edit_core_subject', 'delete_subject', 'manage_passwords'], $qSpec, $qYear, $qSem)) {
        http_response_code(403);
        sendResponse(false, "غير مصرح: لا تملك صلاحية استعادة اختبار تابع لدفعة أخرى.");
    }

    // Remove trash metadata
    unset($quizData['deleted_at'], $quizData['deleted_by'], $quizData['expires_at']);
    $quizData['restored_at'] = date('Y-m-d H:i:s');

    $quizzesDir = __DIR__ . '/../quizzes_data';
    if (!is_dir($quizzesDir)) @mkdir($quizzesDir, 0777, true);
    $activeFile = $quizzesDir . '/' . $cleanId . '.json';

    $saved = @file_put_contents($activeFile, json_encode($quizData, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
    if ($saved !== false) {
        @unlink($trashFile);
    } else {
        sendResponse(false, "فشل نقل الاختبار إلى البنك النشط.");
    }

    // Re-insert link into wp_dent2025_subject_links if subject_id is present
    $subjectId = $quizData['subject_id'] ?? '';
    $quizName = $quizData['quiz_name'] ?? 'اختبار';
    if (!empty($subjectId) && isset($pdo) && $pdo !== null) {
        try {
            $tableLinks = getAiExamSubjectLinksTable($pdo);
            $stmt = $pdo->prepare("DELETE FROM {$tableLinks} WHERE url = ? AND type = 'quiz'");
            $stmt->execute([$cleanId]);

            $stmt = $pdo->prepare("INSERT INTO {$tableLinks} (subject_id, url, title, type) VALUES (?, ?, ?, 'quiz')");
            $stmt->execute([$subjectId, $cleanId, $quizName]);
        } catch (Throwable $e) {}
    }

    sendResponse(true, [
        "message" => "تمت استعادة الاختبار بنجاح إلى بنك الأسئلة.",
        "quiz_id" => $cleanId,
        "quiz_name" => $quizName
    ]);
}

// --- ACTION 8.3: PURGE A QUIZ PERMANENTLY ---
if ($action === 'purge_quiz' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $pass = ai_exam_read_passkey();
    if (!ai_exam_caller_has_any_quiz_perm($pass, ['delete_subject'])) {
        http_response_code(403);
        sendResponse(false, "غير مصرح: صلاحية الحذف النهائي مقتصرة على المشرف العام أو من لديه صلاحية الحذف.");
    }

    global $JSON_INPUT;
    $data = $JSON_INPUT ?: (json_decode(file_get_contents("php://input"), true) ?: []);
    $quizId = $data['id'] ?? $data['quiz_id'] ?? $_GET['id'] ?? '';

    if (empty($quizId)) sendResponse(false, "Missing quiz ID.");
    $cleanId = preg_replace('/[^a-zA-Z0-9_-]/', '', $quizId);
    if (strpos($cleanId, 'quiz_') !== 0) {
        sendResponse(false, "Invalid quiz ID.");
    }

    $trashDir = ai_exam_get_trash_dir();
    $trashFile = $trashDir . '/' . $cleanId . '.json';
    $activeFile = __DIR__ . '/../quizzes_data/' . $cleanId . '.json';
    $targetToInspect = file_exists($trashFile) ? $trashFile : (file_exists($activeFile) ? $activeFile : null);
    if ($targetToInspect) {
        $qObj = json_decode(@file_get_contents($targetToInspect), true) ?: [];
        list($qSpec, $qYear, $qSem) = ai_exam_resolve_quiz_context($qObj, $pdo ?? null);
        if (!ai_exam_has_quiz_permission($pass, ['delete_subject', 'manage_passwords'], $qSpec, $qYear, $qSem)) {
            http_response_code(403);
            sendResponse(false, "غير مصرح: لا تملك صلاحية الحذف النهائي لاختبار في دفعة أخرى.");
        }
    }

    $deleted = false;
    if (file_exists($trashFile)) {
        $deleted = @unlink($trashFile);
    } elseif (file_exists($activeFile)) {
        $deleted = @unlink($activeFile);
    }

    if (isset($pdo) && $pdo !== null) {
        try {
            $tableLinks = getAiExamSubjectLinksTable($pdo);
            $stmt = $pdo->prepare("DELETE FROM {$tableLinks} WHERE url = ? AND type = 'quiz'");
            $stmt->execute([$cleanId]);
        } catch (Throwable $e) {}
    }

    if ($deleted) {
        sendResponse(true, ["message" => "تم حذف الاختبار نهائياً وبلا رجعة."]);
    } else {
        sendResponse(false, "لم يتم العثور على ملف الاختبار للحذف.");
    }
}

// --- ACTION 8.4: EMPTY ENTIRE QUIZ TRASH ---
if ($action === 'empty_quiz_trash' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $pass = ai_exam_read_passkey();
    if (!ai_exam_caller_has_any_quiz_perm($pass, ['delete_subject'])) {
        http_response_code(403);
        sendResponse(false, "غير مصرح: صلاحية تفريغ السلة مقتصرة على المشرف العام أو من لديه صلاحية الحذف.");
    }

    $isGlobalMaster = dent2025_check_rbac_permission($pass, 'manage_passwords');
    $trashDir = ai_exam_get_trash_dir();
    $files = glob($trashDir . '/*.json');
    $count = 0;
    if (is_array($files)) {
        foreach ($files as $f) {
            if (strpos(basename($f), 'quiz_') === 0) {
                if (!$isGlobalMaster) {
                    $qObj = json_decode(@file_get_contents($f), true) ?: [];
                    list($qSpec, $qYear, $qSem) = ai_exam_resolve_quiz_context($qObj, $pdo ?? null);
                    if (!ai_exam_has_quiz_permission($pass, ['delete_subject', 'manage_passwords'], $qSpec, $qYear, $qSem)) {
                        continue;
                    }
                }
                if (@unlink($f)) $count++;
            }
        }
    }

    sendResponse(true, [
        "message" => "تم تفريغ سلة المحذوفات بنجاح.",
        "purged_count" => $count
    ]);
}

// --- ACTION 8.5: RENAME A SAVED QUIZ ---
if ($action === 'rename_quiz' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $pass = ai_exam_read_passkey();
    if (!ai_exam_caller_has_any_quiz_perm($pass, ['edit_basic_subject', 'edit_core_subject'])) {
        http_response_code(403);
        sendResponse(false, "غير مصرح: صلاحيات المشرف مطلوبة لتعديل اسم الاختبار.");
    }
    global $JSON_INPUT;
    $data = $JSON_INPUT ?: (json_decode(file_get_contents("php://input"), true) ?: []);
    $quizId = $data['id'] ?? $data['quiz_id'] ?? $_POST['id'] ?? $_GET['id'] ?? '';
    $newName = trim($data['quiz_name'] ?? $data['name'] ?? $data['new_name'] ?? $_POST['quiz_name'] ?? '');

    if (empty($quizId)) sendResponse(false, "Missing quiz ID.");
    if (empty($newName)) sendResponse(false, "Quiz name cannot be empty.");

    $cleanId = preg_replace('/[^a-zA-Z0-9_-]/', '', $quizId);
    if (strpos($cleanId, 'quiz_') !== 0) {
        sendResponse(false, "Invalid quiz ID.");
    }
    $filePath = __DIR__ . '/../quizzes_data/' . $cleanId . '.json';

    if (!file_exists($filePath)) {
        sendResponse(false, "Quiz file not found.");
    }

    $fileContent = @file_get_contents($filePath);
    $quizData = json_decode($fileContent, true);
    if (!is_array($quizData)) {
        sendResponse(false, "Invalid quiz data structure.");
    }

    list($qSpec, $qYear, $qSem) = ai_exam_resolve_quiz_context($quizData, $pdo ?? null);
    if (!ai_exam_has_quiz_permission($pass, ['edit_basic_subject', 'edit_core_subject', 'manage_passwords'], $qSpec, $qYear, $qSem)) {
        http_response_code(403);
        sendResponse(false, "غير مصرح: لا تملك صلاحية تعديل اختبار تابع لدفعة أخرى.");
    }

    $quizData['quiz_name'] = $newName;
    $quizData['updated_at'] = date('Y-m-d H:i:s');

    $saved = @file_put_contents($filePath, json_encode($quizData, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
    if ($saved === false) {
        sendResponse(false, "Failed to write updated quiz file.");
    }

    if (isset($pdo) && $pdo !== null) {
        try {
            $tableLinks = getAiExamSubjectLinksTable($pdo);
            $stmt = $pdo->prepare("UPDATE {$tableLinks} SET title = ? WHERE url = ? AND type = 'quiz'");
            $stmt->execute([$newName, $cleanId]);
        } catch (Throwable $e) {}
    }

    sendResponse(true, [
        "message" => "Quiz renamed successfully.",
        "quiz" => [
            "id" => $cleanId,
            "quiz_name" => $newName
        ]
    ]);
}

// --- ACTION 8.6: TOGGLE HIDE / SHOW A SAVED QUIZ ---
if (($action === 'toggle_hide_quiz' || $action === 'hide_quiz') && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $pass = ai_exam_read_passkey();
    if (!ai_exam_caller_has_any_quiz_perm($pass, ['edit_basic_subject', 'edit_core_subject'])) {
        http_response_code(403);
        sendResponse(false, "غير مصرح: صلاحيات المشرف مطلوبة لتعديل ظهور الاختبار.");
    }
    global $JSON_INPUT;
    $data = $JSON_INPUT ?: (json_decode(file_get_contents("php://input"), true) ?: []);
    $quizId = $data['id'] ?? $data['quiz_id'] ?? $_POST['id'] ?? $_GET['id'] ?? '';

    if (empty($quizId)) sendResponse(false, "Missing quiz ID.");

    $cleanId = preg_replace('/[^a-zA-Z0-9_-]/', '', $quizId);
    if (strpos($cleanId, 'quiz_') !== 0) {
        sendResponse(false, "Invalid quiz ID.");
    }
    $filePath = __DIR__ . '/../quizzes_data/' . $cleanId . '.json';

    if (!file_exists($filePath)) {
        sendResponse(false, "Quiz file not found.");
    }

    $fileContent = @file_get_contents($filePath);
    $quizData = json_decode($fileContent, true);
    if (!is_array($quizData)) {
        sendResponse(false, "Invalid quiz data structure.");
    }

    list($qSpec, $qYear, $qSem) = ai_exam_resolve_quiz_context($quizData, $pdo ?? null);
    if (!ai_exam_has_quiz_permission($pass, ['edit_basic_subject', 'edit_core_subject', 'manage_passwords'], $qSpec, $qYear, $qSem)) {
        http_response_code(403);
        sendResponse(false, "غير مصرح: لا تملك صلاحية إخفاء/إظهار اختبار تابع لدفعة أخرى.");
    }

    $currentHidden = !empty($quizData['is_hidden']) || !empty($quizData['hidden']);
    if (isset($data['is_hidden'])) {
        $newHidden = filter_var($data['is_hidden'], FILTER_VALIDATE_BOOLEAN);
    } elseif (isset($data['hidden'])) {
        $newHidden = filter_var($data['hidden'], FILTER_VALIDATE_BOOLEAN);
    } else {
        $newHidden = !$currentHidden;
    }

    $quizData['is_hidden'] = $newHidden;
    unset($quizData['hidden']);
    $quizData['updated_at'] = date('Y-m-d H:i:s');

    if (function_exists('dent2025_safe_atomic_save_json')) {
        $saved = dent2025_safe_atomic_save_json($filePath, $quizData);
    } else {
        $saved = @file_put_contents($filePath, json_encode($quizData, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
    }

    if ($saved === false) {
        sendResponse(false, "Failed to write updated quiz file.");
    }

    sendResponse(true, [
        "message" => $newHidden ? "تم إخفاء الاختبار بنجاح." : "تم إظهار الاختبار للطلاب بنجاح.",
        "quiz" => [
            "id" => $cleanId,
            "is_hidden" => $newHidden
        ]
    ]);
}

/**
 * Atomically saves background job status avoiding race conditions with polling clients.
 */
function ai_exam_save_job_status($jobFile, $jobStatusData) {
    if (function_exists('dent2025_safe_atomic_save_json')) {
        return dent2025_safe_atomic_save_json($jobFile, $jobStatusData);
    }
    $encoded = json_encode($jobStatusData, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
    return @file_put_contents($jobFile, $encoded, LOCK_EX) !== false;
}

// --- ACTION 9: START BACKGROUND QUIZ JOB ---
if ($action === 'start_job' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $limitCheck = ai_exam_check_daily_rate_limit(3);
    if (!$limitCheck['allowed']) {
        sendResponse(false, $limitCheck['message']);
    }

    $data = json_decode(file_get_contents("php://input"), true);
    $mode = $data['mode'] ?? 'ai_generation';
    $isPastExamFilter = ($mode === 'past_exam_filter');

    $subjectId = $data['subjectId'] ?? '';
    $selectedChapters = $data['selectedChapters'] ?? [];
    $uploadedFiles = $data['uploadedFiles'] ?? [];
    $targetChapters = $data['targetChapters'] ?? [];
    $quizName = !empty($data['quizName']) ? trim($data['quizName']) : ($isPastExamFilter ? 'تجميعات أسئلة السنوات السابقة' : 'اختبار تجريبي');
    $difficulty = $data['difficulty'] ?? 'medium';

    if (is_array($uploadedFiles) && count($uploadedFiles) > 10) {
        sendResponse(false, "لا يمكن رفع أكثر من 10 ملفات في المرة الواحدة.");
    }

    $specialty = $data['specialty'] ?? '';
    $year = (isset($data['year']) && $data['year'] !== '' && $data['year'] !== null) ? intval($data['year']) : null;
    $semester = (isset($data['semester']) && $data['semester'] !== '' && $data['semester'] !== null) ? intval($data['semester']) : null;

    if ((empty($specialty) || $year === null || $semester === null) && !empty($subjectId)) {
        if (isset($pdo) && $pdo !== null) {
            try {
                $tableSubs = getAiExamSubjectsTable($pdo);
                $stmt = $pdo->prepare("SELECT name, specialty, year, semester FROM {$tableSubs} WHERE id = ?");
                $stmt->execute([$subjectId]);
                $subRow = $stmt->fetch(PDO::FETCH_ASSOC);
                if ($subRow) {
                    $subjectName = $subRow['name'] ?? 'مادة دراسية';
                    if (empty($specialty)) $specialty = $subRow['specialty'] ?? '';
                    if ($year === null && isset($subRow['year'])) $year = intval($subRow['year']);
                    if ($semester === null && isset($subRow['semester'])) $semester = intval($subRow['semester']);
                }
            } catch (Throwable $e) {
                error_log('Quiz metadata lookup failed: ' . $e->getMessage());
            }
        }
    }
    
    if (empty($specialty) || $year === null || $semester === null) {
        sendResponse(false, "Cannot determine specialty/year/semester for quiz. Please check subject configuration.");
    }
    
    $data['specialty'] = $specialty;
    $data['year'] = $year;
    $data['semester'] = $semester;

    if (empty($subjectId) || empty($quizName)) {
        sendResponse(false, "Missing required parameters (Subject or Quiz Name).");
    }

    if ($isPastExamFilter && empty($uploadedFiles) && empty($selectedChapters)) {
        sendResponse(false, "يرجى رفع صور أو ملفات أوراق الاختبار السابق.");
    }

    if (!$isPastExamFilter && empty($selectedChapters) && empty($uploadedFiles)) {
        sendResponse(false, "يرجى تحديد شابتر واحد على الأقل أو رفع ملفات من الجهاز.");
    }

    $jobsDir = __DIR__ . '/../quiz_jobs';
    if (!is_dir($jobsDir)) @mkdir($jobsDir, 0777, true);
    $htaccessFile = $jobsDir . '/.htaccess';
    if (!file_exists($htaccessFile)) {
        @file_put_contents($htaccessFile, "<IfModule mod_authz_core.c>\n    Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n    Deny from all\n</IfModule>\n");
    }

    $jobId = 'job_' . date('Ymd_His') . '_' . bin2hex(random_bytes(3));
    $jobFile = $jobsDir . '/' . $jobId . '.json';

    $jobStatusData = [
        'id' => $jobId,
        'status' => 'processing',
        'step' => 'extracting',
        'progress_pct' => 10,
        'message' => 'جاري بدء استخراج وتحليل الملفات...',
        'created_at' => date('Y-m-d H:i:s'),
        'quiz_id' => null,
        'quiz_name' => $quizName
    ];
    ai_exam_save_job_status($jobFile, $jobStatusData);

    // Register fatal shutdown watchdog to prevent zombie jobs
    register_shutdown_function(function() use ($jobFile, &$jobStatusData) {
        $error = error_get_last();
        if ($error && in_array($error['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR])) {
            $msg = 'انتهت العملية بسبب خطأ في موارد الخادم: ' . ($error['message'] ?? 'Fatal error');
            $jobStatusData['status'] = 'failed';
            $jobStatusData['step'] = 'failed';
            $jobStatusData['message'] = $msg;
            ai_exam_save_job_status($jobFile, $jobStatusData);
        }
    });

    // Respond immediately to client to prevent gateway timeouts
    ignore_user_abort(true);
    set_time_limit(360);

    $jobResp = json_encode(["success" => true, "data" => ["jobId" => $jobId, "message" => "Job started in background"]]);
    if (function_exists('fastcgi_finish_request')) {
        echo $jobResp;
        fastcgi_finish_request();
    } else {
        if (session_id()) session_write_close();
        header('Connection: close');
        header('Content-Type: application/json; charset=UTF-8');
        header('Content-Length: ' . strlen($jobResp));
        echo $jobResp;
        if (function_exists('ob_end_flush')) @ob_end_flush();
        @ob_flush();
        @flush();
    }

    // --- EXECUTE BACKGROUND PROCESSING ---
    $geminiFileUris = [];
    $tempLocalFilesToClean = [];

    try {
        $combinedText = '';
        $combinedImages = [];
        $totalDriveChaps = count($selectedChapters);
        $totalUploads = count($uploadedFiles);
        $totalItems = $totalDriveChaps + $totalUploads;

        $extractionErrors = [];
        $partialContent = false;

        // Proportional character budget per chapter
        $maxPerItemChars = ($totalItems > 0) ? intval(600000 / $totalItems) : 80000;
        if ($maxPerItemChars < 20000) $maxPerItemChars = 20000;

        // 1. Process Google Drive Chapters
        for ($i = 0; $i < $totalDriveChaps; $i++) {
            $chap = $selectedChapters[$i];
            $chapName = $chap['name'] ?? 'شابتر';
            $driveLink = $chap['driveLink'] ?? ($chap['id'] ?? '');

            $jobStatusData['progress_pct'] = intval((($i + 1) / max(1, $totalItems)) * 40);
            $jobStatusData['message'] = "(1/3) قراءة وتحليل (" . ($i + 1) . " من $totalItems): $chapName";
            ai_exam_save_job_status($jobFile, $jobStatusData);

            try {
                $extRes = performDriveExtraction($driveLink, [
                    'subject_name' => $subjectName ?? ($chapName ?? 'مادة دراسية'),
                    'file_name' => $chapName ?? 'شابتر',
                    'subject_id' => $subjectId,
                    'specialty' => $specialty,
                    'year' => $year,
                    'semester' => $semester
                ]);
                if ($extRes['success'] && isset($extRes['data'])) {
                    $t = $extRes['data']['text'] ?? '';
                    $imgs = $extRes['data']['images'] ?? [];
                    $isScanned = !empty($extRes['data']['is_scanned_pdf']);
                    $localPdf = $extRes['data']['local_pdf_path'] ?? '';
                    $cacheKey = $extRes['data']['cache_key'] ?? null;
                    $cachedUri = $extRes['data']['gemini_file_uri'] ?? null;
                    $cachedName = $extRes['data']['gemini_file_name'] ?? null;

                    if ($cachedUri) {
                        $jobStatusData['message'] = "(1/3) استخدام الذاكرة السحابية السريعة (0 ثوانٍ): $chapName";
                        ai_exam_save_job_status($jobFile, $jobStatusData);
                        $apiKeys = getGeminiRawApiKeys();
                        $ownerKey = $extRes['data']['owning_api_key'] ?? ($apiKeys[0] ?? '');
                        $geminiFileUris[] = [
                            'uri' => $cachedUri,
                            'name' => $cachedName ?? $cachedUri,
                            'mime_type' => $extRes['data']['mime_type'] ?? 'application/pdf',
                            'chap_name' => $chapName,
                            'api_key' => $ownerKey,
                            'source_drive_link' => $driveLink,
                            'cache_key' => $cacheKey,
                            'is_cached' => true
                        ];
                        $partialContent = true;
                    } elseif ($isScanned && !empty($localPdf) && file_exists($localPdf)) {
                        $tempLocalFilesToClean[] = $localPdf;
                        $jobStatusData['message'] = "(1/3) مستند/كتاب شامل: جاري الرفع والمعالجة (" . ($i + 1) . " من $totalItems): $chapName";
                        ai_exam_save_job_status($jobFile, $jobStatusData);

                        $apiKeys = getGeminiRawApiKeys();
                        $upRes = uploadPdfToGeminiWithKeyFallback($localPdf, $apiKeys, $chapName, $cacheKey);
                        if ($upRes['success'] && !empty($upRes['file_uri'])) {
                            $geminiFileUris[] = [
                                'uri' => $upRes['file_uri'],
                                'name' => $upRes['file_name'] ?? $upRes['file_uri'],
                                'mime_type' => $upRes['mime_type'] ?? 'application/pdf',
                                'chap_name' => $chapName,
                                'api_key' => $upRes['owning_api_key'] ?? ($apiKeys[0] ?? ''),
                                'local_pdf_path' => $localPdf,
                                'source_drive_link' => $driveLink,
                                'cache_key' => $cacheKey,
                                'is_cached' => !empty($cacheKey)
                            ];
                            $partialContent = true;
                        } else {
                            $extractionErrors[] = $chapName . ': ' . ($upRes['message'] ?? 'فشل رفع الملف للمعالجة');
                        }
                    } elseif ($t && $t !== 'IMAGE_SLIDES_EXTRACTED') {
                        $condensed = cleanAndCondenseExtractedText($t, $maxPerItemChars);
                        $combinedText .= "\n\n=== [المحاضرة / الشابتر: $chapName] ===\n\n" . $condensed;
                        $partialContent = true;
                    }

                    if (!empty($imgs)) {
                        $combinedImages = array_merge($combinedImages, $imgs);
                        $partialContent = true;
                    }
                } else {
                    $extractionErrors[] = $chapName . ': ' . ($extRes['message'] ?? 'تعذر استخراج المحتوى');
                }
            } catch (Throwable $chapErr) {
                $extractionErrors[] = $chapName . ': ' . $chapErr->getMessage();
            }
        }

        // 2. Process Direct Device Uploads (PDFs / Images)
        for ($j = 0; $j < $totalUploads; $j++) {
            $upFile = $uploadedFiles[$j];
            $upName = $upFile['name'] ?? ('ملف ' . ($j + 1));

            $jobStatusData['progress_pct'] = intval((($totalDriveChaps + $j + 1) / max(1, $totalItems)) * 45);
            $jobStatusData['message'] = "(1/3) معالجة واستخراج نصوص (" . ($j + 1) . " من $totalUploads): $upName";
            ai_exam_save_job_status($jobFile, $jobStatusData);

            try {
                $upRes = performDirectUploadedFileExtraction($upFile);
                if ($upRes['success'] && isset($upRes['data'])) {
                    $t = $upRes['data']['text'] ?? '';
                    $imgs = $upRes['data']['images'] ?? [];
                    $isScanned = !empty($upRes['data']['is_scanned_pdf']);
                    $localPdf = $upRes['data']['local_pdf_path'] ?? '';

                    if ($isScanned && !empty($localPdf) && file_exists($localPdf)) {
                        $tempLocalFilesToClean[] = $localPdf;
                        $jobStatusData['message'] = "(1/3) ملف مرفوع: جاري الرفع والمعالجة: $upName";
                        ai_exam_save_job_status($jobFile, $jobStatusData);

                        $apiKeys = getGeminiRawApiKeys();
                        $upRes = uploadPdfToGeminiWithKeyFallback($localPdf, $apiKeys, $upName);
                        if ($upRes['success'] && !empty($upRes['file_uri'])) {
                            $geminiFileUris[] = [
                                'uri' => $upRes['file_uri'],
                                'name' => $upRes['file_name'] ?? $upRes['file_uri'],
                                'mime_type' => $upRes['mime_type'] ?? 'application/pdf',
                                'chap_name' => $upName,
                                'api_key' => $upRes['owning_api_key'] ?? ($apiKeys[0] ?? ''),
                                'local_pdf_path' => $localPdf,
                                'is_cached' => false
                            ];
                            $partialContent = true;
                        } else {
                            $extractionErrors[] = $upName . ': ' . ($upRes['message'] ?? 'فشل رفع الملف للمعالجة');
                        }
                    } elseif ($t && $t !== 'IMAGE_SLIDES_EXTRACTED') {
                        $condensed = cleanAndCondenseExtractedText($t, $maxPerItemChars);
                        $combinedText .= "\n\n=== [ملف مرفوع: $upName] ===\n\n" . $condensed;
                        $partialContent = true;
                    }

                    if (!empty($imgs)) {
                        $combinedImages = array_merge($combinedImages, $imgs);
                        $partialContent = true;
                    }
                } else {
                    $extractionErrors[] = $upName . ': ' . ($upRes['message'] ?? 'تعذر استخراج المحتوى');
                }
            } catch (Throwable $upErr) {
                $extractionErrors[] = $upName . ': ' . $upErr->getMessage();
            }
        }

        // 3. Process Uploaded Target Chapter Files (in Past Exam Filter mode)
        $targetChapterFiles = $data['targetChapterFiles'] ?? [];
        $targetChaptersExtractedText = '';
        if (!empty($targetChapterFiles) && is_array($targetChapterFiles)) {
            foreach ($targetChapterFiles as $tcFile) {
                try {
                    $tcRes = performDirectUploadedFileExtraction($tcFile);
                    if ($tcRes['success'] && isset($tcRes['data'])) {
                        $tcText = $tcRes['data']['text'] ?? '';
                        $tcName = $tcFile['name'] ?? 'شابتر مستهدف';
                        if (!empty($tcText)) {
                            $tcCondensed = cleanAndCondenseExtractedText($tcText, 80000);
                            $targetChaptersExtractedText .= "\n=== [محتوى الشابتر المستهدف: $tcName] ===\n" . $tcCondensed . "\n";
                        }
                    }
                } catch (Throwable $tcErr) {}
            }
        }

        if (!$partialContent || (empty(trim($combinedText)) && empty($combinedImages) && empty($geminiFileUris))) {
            $detail = !empty($extractionErrors) ? implode(' | ', $extractionErrors) : 'لم يتم العثور على نصوص أو ملفات قابلة للاستخدام.';
            throw new Exception("تعذر استخراج المحتوى من الملفات المحددة. التفاصيل: " . $detail);
        }

        $combinedText = cleanAndCondenseExtractedText($combinedText, 800000);

        // Step 2: Generate via the AI service
        $jobStatusData['step'] = 'generating';
        $jobStatusData['progress_pct'] = 70;
        if (!empty($geminiFileUris)) {
            $jobStatusData['message'] = "(2/3) الذكاء الاصطناعي يحلل صفحات الكتاب/المستند بالكامل ويصيغ الأسئلة...";
        } elseif ($isPastExamFilter) {
            $jobStatusData['message'] = "(2/3) الذكاء الاصطناعي يستخرج ويحل أسئلة الاختبارات السابقة بدقة عالية...";
        } else {
            $jobStatusData['message'] = "(2/3) الذكاء الاصطناعي يصيغ الأسئلة بحسب الصعوبة ($difficulty)...";
        }
        ai_exam_save_job_status($jobFile, $jobStatusData);

        $allApiKeys = getGeminiRawApiKeys();

        // Helper: re-upload all attached PDFs onto a single specific API key
        // (needed when multiple PDFs belong to different keys, or when the owning key hits quota)
        $reuploadPdfsForKey = function($targetKey, &$fileEntries) {
            $updated = [];
            foreach ($fileEntries as $entry) {
                if (!empty($entry['api_key']) && $entry['api_key'] === $targetKey && !empty($entry['uri'])) {
                    $updated[] = $entry;
                    continue;
                }
                $srcPath = (!empty($entry['local_pdf_path']) && file_exists($entry['local_pdf_path'])) ? $entry['local_pdf_path'] : null;
                $dlTemp = null;
                if ($srcPath === null && !empty($entry['source_drive_link'])) {
                    $dlTemp = sys_get_temp_dir() . '/' . uniqid('reup_') . '.pdf';
                    $dl = downloadGoogleDriveFileToDisk($entry['source_drive_link'], $dlTemp, $entry['chap_name'] ?? '');
                    if (!empty($dl['success']) && file_exists($dlTemp)) {
                        $srcPath = $dlTemp;
                    } else {
                        @unlink($dlTemp);
                        return false;
                    }
                }
                if ($srcPath === null) return false;
                $mime = $entry['mime_type'] ?? 'application/pdf';
                $reRes = uploadPdfToGeminiFileApi($srcPath, $targetKey, $entry['chap_name'] ?? 'Document', $entry['cache_key'] ?? null, $mime);
                if ($dlTemp !== null) @unlink($dlTemp);
                if (empty($reRes['success']) || empty($reRes['file_uri'])) {
                    return false;
                }
                $entry['uri'] = $reRes['file_uri'];
                $entry['name'] = $reRes['file_name'] ?? $reRes['file_uri'];
                $entry['api_key'] = $targetKey;
                $updated[] = $entry;
            }
            $fileEntries = $updated;
            return true;
        };

        // Ensure all attached PDF URIs belong to the same owning API key before calling Gemini
        $keysForGeneration = $allApiKeys;
        $primaryPdfKey = null;
        if (!empty($geminiFileUris)) {
            $primaryPdfKey = $geminiFileUris[0]['api_key'] ?? ($allApiKeys[0] ?? null);
            $hasMixedKeys = false;
            foreach ($geminiFileUris as $gItem) {
                if (!empty($gItem['api_key']) && $gItem['api_key'] !== $primaryPdfKey) {
                    $hasMixedKeys = true;
                    break;
                }
            }
            if ($hasMixedKeys && !empty($primaryPdfKey)) {
                $reuploadPdfsForKey($primaryPdfKey, $geminiFileUris);
            }
            if (!empty($primaryPdfKey)) {
                $keysForGeneration = [$primaryPdfKey];
            }
        }

        $genPayload = [
            'mode' => $mode,
            'specialty' => $specialty,
            'subjectName' => $data['subjectName'] ?? '',
            'year' => $year,
            'difficulty' => $difficulty,
            'text' => $combinedText,
            'gemini_file_uri' => !empty($geminiFileUris) ? $geminiFileUris[0]['uri'] : null,
            'gemini_file_uris' => !empty($geminiFileUris) ? array_column($geminiFileUris, 'uri') : [],
            'gemini_file_items' => array_map(function($g) {
                return ['uri' => $g['uri'], 'mime_type' => $g['mime_type'] ?? 'application/pdf'];
            }, $geminiFileUris),
            'images' => array_slice($combinedImages, 0, 16),
            'numQuestions' => $data['numQuestions'] ?? ($isPastExamFilter ? 200 : 10),
            'pageRange' => $data['pageRange'] ?? '',
            'focusArea' => $data['focusArea'] ?? '',
            'targetChapters' => $targetChapters,
            'targetChaptersContent' => $targetChaptersExtractedText,
            'pastExamFormatPreference' => $data['pastExamFormatPreference'] ?? 'hybrid',
            'options' => $data['options'] ?? []
        ];

        $jobCallback = function($batchNum, $totalBatches, $curQuestionsCount) use ($jobFile, &$jobStatusData) {
            $jobStatusData['progress_pct'] = 60 + intval(($batchNum / max(1, $totalBatches)) * 28);
            $jobStatusData['message'] = "(2/3) الذكاء الاصطناعي يصيغ الأسئلة (دفعة $batchNum من $totalBatches - أُنجز $curQuestionsCount سؤال)...";
            ai_exam_save_job_status($jobFile, $jobStatusData);
        };

        $genRes = performGeminiGeneration($genPayload, $keysForGeneration, $jobCallback);

        // Multi-key full-PDF failover: if generation failed on the PDF's owning key
        // (e.g. Key #1 hit quota 429 or URI expired), automatically re-upload onto Key #2/#3 and retry!
        if (!$genRes['success'] && !empty($geminiFileUris) && count($allApiKeys) > 1) {
            foreach ($allApiKeys as $altKey) {
                if (empty($altKey) || $altKey === $primaryPdfKey) continue;
                $jobStatusData['message'] = "(2/3) تحويل المعالجة إلى مفتاح احتياطي وإعادة رفع الملف...";
                ai_exam_save_job_status($jobFile, $jobStatusData);
                if ($reuploadPdfsForKey($altKey, $geminiFileUris)) {
                    $genPayload['gemini_file_uri'] = $geminiFileUris[0]['uri'];
                    $genPayload['gemini_file_uris'] = array_column($geminiFileUris, 'uri');
                    $genPayload['gemini_file_items'] = array_map(function($g) {
                        return ['uri' => $g['uri'], 'mime_type' => $g['mime_type'] ?? 'application/pdf'];
                    }, $geminiFileUris);
                    $genRes = performGeminiGeneration($genPayload, [$altKey], $jobCallback);
                    if ($genRes['success']) break;
                }
            }
        }

        if (!$genRes['success'] && strlen($combinedText) > 80000) {
            // Smart recovery: retry with compact 80,000 char prompt if large text timed out
            $genPayload['text'] = cleanAndCondenseExtractedText($combinedText, 80000);
            $genRes = performGeminiGeneration($genPayload, $keysForGeneration, $jobCallback);
        }

        if (!$genRes['success'] || empty($genRes['data']['questions'])) {
            throw new Exception($genRes['message'] ?? "فشل توليد الأسئلة من الذكاء الاصطناعي.");
        }

        $questions = $genRes['data']['questions'];

        // Compute dynamic types summary based on actual questions
        $calculatedSummary = $data['typesSummary'] ?? null;
        if (empty($calculatedSummary) || $calculatedSummary === 'تجميعات سنوات سابقة' || $calculatedSummary === 'تجميعات سنوات') {
            $hasCard = false;
            $hasInfo = false;
            $hasMcq = false;
            foreach ($questions as $q) {
                $t = $q['type'] ?? 'mcq';
                if ($t === 'card') $hasCard = true;
                elseif ($t === 'info') $hasInfo = true;
                else $hasMcq = true;
            }
            if ($isPastExamFilter) {
                if ($hasCard && $hasMcq && $hasInfo) {
                    $calculatedSummary = 'تجميعات مقالية وخيارات وبطاقات سلايدات';
                } elseif ($hasCard && $hasMcq) {
                    $calculatedSummary = 'تجميعات مقالية وخيارات وفراغات';
                } elseif ($hasCard) {
                    $calculatedSummary = 'تجميعات مقالية وبطاقات دراسية';
                } elseif ($hasInfo && $hasMcq) {
                    $calculatedSummary = 'تجميعات خيارات وبطاقات سلايدات';
                } elseif ($hasInfo) {
                    $calculatedSummary = 'بطاقات تركيز من السلايدات';
                } else {
                    $calculatedSummary = 'تجميعات خيارات متعددة';
                }
            } else {
                $calculatedSummary = 'خيارات متعددة';
            }
        }

        // Step 3: Save Quiz
        $jobStatusData['step'] = 'saving';
        $jobStatusData['progress_pct'] = 90;
        $jobStatusData['message'] = "(3/3) جاري حفظ الاختبار في البنك...";
        ai_exam_save_job_status($jobFile, $jobStatusData);

        $quizzesDir = __DIR__ . '/../quizzes_data';
        if (!is_dir($quizzesDir)) @mkdir($quizzesDir, 0777, true);

        $quizId = 'quiz_' . uniqid() . '_' . bin2hex(random_bytes(2));
        $filePath = $quizzesDir . '/' . $quizId . '.json';

        $quizData = [
            'id' => $quizId,
            'subject_id' => $subjectId,
            'specialty' => $specialty,
            'year' => $year,
            'semester' => $semester,
            'subject_name' => $data['subjectName'] ?? 'مادة دراسية',
            'chapter_name' => $data['chapterName'] ?? 'المحاضرة العامة',
            'quiz_name' => $quizName,
            'types_summary' => $calculatedSummary,
            'creation_mode' => $mode,
            'difficulty' => $difficulty,
            'language' => summarizeQuizLanguage($questions),
            'created_at' => date('Y-m-d H:i:s'),
            'questions' => $questions
        ];

        if (function_exists('dent2025_safe_atomic_save_json')) {
            dent2025_safe_atomic_save_json($filePath, $quizData);
        } else {
            file_put_contents($filePath, json_encode($quizData, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
        }

        if (isset($pdo) && $pdo !== null) {
            try {
                $tableLinks = getAiExamSubjectLinksTable($pdo);
                $stmt = $pdo->prepare("INSERT INTO {$tableLinks} (subject_id, url, title, type) VALUES (?, ?, ?, 'quiz')");
                $stmt->execute([$subjectId, $quizId, $quizName]);
            } catch (Throwable $e) {}
        }

        // Update Job Status to Completed
        $jobStatusData['status'] = 'completed';
        $jobStatusData['step'] = 'done';
        $jobStatusData['progress_pct'] = 100;
        $jobStatusData['message'] = "تم تجهيز وحفظ الاختبار بنجاح!";
        $jobStatusData['quiz_id'] = $quizId;
        $jobStatusData['quiz_data'] = $quizData;
        ai_exam_save_job_status($jobFile, $jobStatusData);

    } catch (Throwable $ex) {
        $jobStatusData['status'] = 'failed';
        $jobStatusData['step'] = 'error';
        $jobStatusData['message'] = "حدث خطأ: " . $ex->getMessage();
        ai_exam_save_job_status($jobFile, $jobStatusData);
    } finally {
        // Clean up temporary Gemini files only if they were NOT cached for 40-hour reuse
        if (!empty($geminiFileUris)) {
            foreach ($geminiFileUris as $gFile) {
                if (empty($gFile['is_cached'])) {
                    deleteGeminiFile($gFile['name'], $gFile['api_key']);
                }
            }
        }
        // Always clean up temporary disk PDFs
        if (!empty($tempLocalFilesToClean)) {
            foreach ($tempLocalFilesToClean as $tmpF) {
                if (file_exists($tmpF)) @unlink($tmpF);
            }
        }
    }
    exit;
}

// --- ACTION 10: CHECK BACKGROUND JOB STATUS ---
if ($action === 'check_job') {
    $jobId = $_GET['job_id'] ?? '';
    if (empty($jobId)) sendResponse(false, "Missing job_id parameter.");

    $cleanJobId = preg_replace('/[^a-zA-Z0-9_-]/', '', $jobId);
    $jobFile = __DIR__ . '/../quiz_jobs/' . $cleanJobId . '.json';

    if (!file_exists($jobFile)) {
        sendResponse(false, "Job not found.");
    }

    $raw = @file_get_contents($jobFile);
    $jobData = !empty($raw) ? json_decode($raw, true) : null;
    if ($jobData === null) {
        sendResponse(true, [
            'id' => $cleanJobId,
            'status' => 'processing',
            'progress_pct' => 50,
            'message' => 'جاري المزامنة...'
        ]);
    }

    // Auto-fail stale jobs if worker was terminated by server limit
    if (isset($jobData['status']) && $jobData['status'] === 'processing') {
        $mtime = @filemtime($jobFile);
        if ($mtime && (time() - $mtime > 420)) {
            $jobData['status'] = 'failed';
            $jobData['step'] = 'timeout';
            $jobData['message'] = 'توقفت العملية في الخادم لتجاوز المهلة الزمنية. يرجى إعادة المحاولة.';
            ai_exam_save_job_status($jobFile, $jobData);
        }
    }

    sendResponse(true, $jobData);
}

// --- ACTION 11: GET CACHE STATS ---
if ($action === 'get_cache_stats') {
    $stats = getSystemCacheStats();
    sendResponse(true, $stats);
}

// --- ACTION 12: SAVE CACHE SETTINGS ---
if ($action === 'save_cache_settings' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    global $JSON_INPUT;
    $data = $JSON_INPUT ?: (json_decode(file_get_contents('php://input'), true) ?: []);
    $meta = getCacheMetaStore();

    if (isset($data['auto_prewarm_on_upload'])) {
        $meta['auto_prewarm_on_upload'] = (bool)$data['auto_prewarm_on_upload'];
    }
    if (!empty($data['periodic_schedule'])) {
        $meta['periodic_schedule'] = $data['periodic_schedule'];
    }

    saveCacheMetaStore($meta);
    sendResponse(true, ['message' => 'تم حفظ إعدادات الذاكرة والكاش بنجاح.', 'settings' => $meta]);
}

// --- ACTION 13: PRE-WARM ALL SUBJECTS CACHE (BACKGROUND JOB) ---
if ($action === 'prewarm_cache' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!$pdo) {
        sendResponse(false, "Database connection unavailable.");
    }

    $jobsDir = __DIR__ . '/gemini_keys_data/prewarm_jobs';
    if (!is_dir($jobsDir)) @mkdir($jobsDir, 0777, true);

    $jobId = 'prewarm_' . date('Ymd_His') . '_' . bin2hex(random_bytes(2));
    $jobFile = $jobsDir . '/' . $jobId . '.json';

    $jobStatusData = [
        'id' => $jobId,
        'status' => 'processing',
        'progress_pct' => 5,
        'message' => 'جاري استرجاع قائمة المواد والمجلدات من قاعدة البيانات...',
        'log' => [],
        'errors' => [],
        'stats' => null,
        'created_at' => date('Y-m-d H:i:s')
    ];
    file_put_contents($jobFile, json_encode($jobStatusData, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));

    // Respond immediately to prevent gateway timeout
    ignore_user_abort(true);
    set_time_limit(600);

    $jobResp = json_encode(["success" => true, "data" => ["jobId" => $jobId, "message" => "Prewarm job started in background"]]);
    if (function_exists('fastcgi_finish_request')) {
        echo $jobResp;
        fastcgi_finish_request();
    } else {
        if (session_id()) session_write_close();
        header('Connection: close');
        header('Content-Type: application/json; charset=UTF-8');
        header('Content-Length: ' . strlen($jobResp));
        echo $jobResp;
        if (function_exists('ob_end_flush')) @ob_end_flush();
        @ob_flush();
        @flush();
    }

    // --- BACKGROUND EXECUTION ---
    try {
        $table_subs = getAiExamSubjectsTable($pdo);
        $stmt = $pdo->query("SELECT id, name, specialty, year, semester, chapters_folder_id FROM {$table_subs} WHERE chapters_folder_id IS NOT NULL AND chapters_folder_id != ''");
        $subjects = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $totalSubjects = count($subjects);
        $totalFilesScanned = 0;
        $newlyCached = 0;
        $alreadyCached = 0;
        $errors = [];
        $log = [];

        $jobStatusData['progress_pct'] = 10;
        $jobStatusData['message'] = "تم العثور على $totalSubjects مادة دراسية. جاري مسح ملفات Google Drive...";
        file_put_contents($jobFile, json_encode($jobStatusData, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));

        $sIdx = 0;
        foreach ($subjects as $sub) {
            $sIdx++;
            $subName = $sub['name'];
            $folderId = trim($sub['chapters_folder_id']);
            if (empty($folderId)) continue;

            $jobStatusData['progress_pct'] = 10 + intval(($sIdx / max(1, $totalSubjects)) * 85);
            $jobStatusData['message'] = "($sIdx من $totalSubjects) جاري فحص مجلد: $subName";
            file_put_contents($jobFile, json_encode($jobStatusData, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));

            $files = fetchDriveFolderRecursive($folderId);
            if (empty($files)) continue;

            foreach ($files as $f) {
                $fId = $f['id'];
                $fName = $f['name'] ?? 'ملف دراسي';
                if (!isCacheableDocumentFile($fName)) continue;
                $totalFilesScanned++;

                // Check if already in cache
                $existing = getLocalDocumentTextCache($fId);
                if ($existing !== null) {
                    $alreadyCached++;
                    continue;
                }

                // Extract and cache
                $itemMeta = [
                    'subject_name' => $subName,
                    'file_name' => $fName,
                    'subject_id' => $sub['id'],
                    'specialty' => $sub['specialty'] ?? '',
                    'year' => isset($sub['year']) ? intval($sub['year']) : 1,
                    'semester' => isset($sub['semester']) ? intval($sub['semester']) : 1
                ];
                try {
                    $ext = performDriveExtraction($fId, $itemMeta);
                    if ($ext['success']) {
                        $newlyCached++;
                        $log[] = "تم تخزين: $subName — $fName";
                    } else {
                        $errMsg = $ext['message'] ?? 'خطأ';
                        recordCacheFileFailure($fId, $itemMeta, $errMsg);
                        $errors[] = "تعذر استخراج: $subName — $fName ($errMsg)";
                    }
                } catch (Throwable $ex) {
                    recordCacheFileFailure($fId, $itemMeta, $ex->getMessage());
                    $errors[] = "خطأ: $subName — $fName: " . $ex->getMessage();
                }

                $jobStatusData['log'] = array_slice(array_reverse($log), 0, 40);
                $jobStatusData['errors'] = array_slice($errors, 0, 10);
                @file_put_contents($jobFile, json_encode($jobStatusData, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
            }
        }

        $statsSummary = [
            'total_subjects' => $totalSubjects,
            'total_files_scanned' => $totalFilesScanned,
            'newly_cached' => $newlyCached,
            'already_cached' => $alreadyCached,
            'errors_count' => count($errors),
            'timestamp' => date('Y-m-d H:i:s')
        ];

        $meta = getCacheMetaStore();
        $meta['last_prewarm_time'] = date('Y-m-d H:i:s');
        $meta['last_prewarm_stats'] = $statsSummary;
        saveCacheMetaStore($meta);

        $jobStatusData['status'] = 'completed';
        $jobStatusData['progress_pct'] = 100;
        $jobStatusData['message'] = "اكتمل التجهيز المسبق: تم فحص $totalFilesScanned ملف، وتخزين $newlyCached ملفات جديدة بنجاح!";
        $jobStatusData['stats'] = $statsSummary;
        $jobStatusData['cache_stats'] = getSystemCacheStats();
        file_put_contents($jobFile, json_encode($jobStatusData, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));

    } catch (Throwable $ex) {
        $jobStatusData['status'] = 'failed';
        $jobStatusData['message'] = "حدث خطأ أثناء التجهيز المسبق: " . $ex->getMessage();
        file_put_contents($jobFile, json_encode($jobStatusData, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
    }
    exit;
}

// --- ACTION 13.5: CHECK PRE-WARM JOB STATUS ---
if ($action === 'check_prewarm_job') {
    $jobId = $_GET['job_id'] ?? '';
    if (empty($jobId)) sendResponse(false, "Missing job_id parameter.");

    $cleanJobId = preg_replace('/[^a-zA-Z0-9_-]/', '', $jobId);
    $jobFile = __DIR__ . '/gemini_keys_data/prewarm_jobs/' . $cleanJobId . '.json';

    if (!file_exists($jobFile)) {
        sendResponse(false, "Prewarm job not found.");
    }

    $jobData = json_decode(file_get_contents($jobFile), true);
    sendResponse(true, $jobData);
}

// --- ACTION 13.6: GET SUBJECTS FOR CLIENT-CONTROLLED PRE-WARM ---
if ($action === 'get_prewarm_subjects') {
    if (!$pdo) sendResponse(false, "Database connection unavailable.");

    try {
        $table_subs = getAiExamSubjectsTable($pdo);
        $stmt = $pdo->query("SELECT id, name, specialty, year, semester, chapters_folder_id, materials_folder_id FROM {$table_subs} WHERE (chapters_folder_id IS NOT NULL AND chapters_folder_id != '') OR (materials_folder_id IS NOT NULL AND materials_folder_id != '') ORDER BY specialty, year, semester, id ASC");
        $subjects = $stmt->fetchAll(PDO::FETCH_ASSOC);

        sendResponse(true, ['subjects' => $subjects, 'total' => count($subjects)]);
    } catch (Throwable $e) {
        error_log("get_prewarm_subjects error: " . $e->getMessage());
        sendResponse(false, "Failed to load subjects: " . $e->getMessage());
    }
}

// --- ACTION 13.7: PRE-WARM A SINGLE SUBJECT ---
if ($action === 'prewarm_subject') {
    global $JSON_INPUT;
    $data = $JSON_INPUT ?: (json_decode(file_get_contents('php://input'), true) ?: []);

    $subjectId = $data['subject_id'] ?? $_POST['subject_id'] ?? $_GET['subject_id'] ?? '';
    $folderId = $data['folder_id'] ?? $_POST['folder_id'] ?? $_GET['folder_id'] ?? '';
    $subjectName = $data['subject_name'] ?? $_POST['subject_name'] ?? $_GET['subject_name'] ?? 'مادة دراسية';
    $specialty = $data['specialty'] ?? $_POST['specialty'] ?? $_GET['specialty'] ?? '';
    $year = isset($data['year']) ? intval($data['year']) : (isset($_POST['year']) ? intval($_POST['year']) : null);
    $semester = isset($data['semester']) ? intval($data['semester']) : (isset($_POST['semester']) ? intval($_POST['semester']) : null);

    if (preg_match('/folders\/([a-zA-Z0-9_-]+)/', $folderId, $matches)) {
        $folderId = $matches[1];
    } elseif (preg_match('/id=([a-zA-Z0-9_-]+)/', $folderId, $matches)) {
        $folderId = $matches[1];
    }

    if (!empty($subjectId) && $pdo && (empty($folderId) || empty($specialty) || $year === null || $semester === null)) {
        $table_subs = getAiExamSubjectsTable($pdo);

        try {
            $stmt = $pdo->prepare("SELECT id, name, specialty, year, semester, chapters_folder_id FROM {$table_subs} WHERE id = ?");
            $stmt->execute([$subjectId]);
            $sub = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($sub) {
                if (empty($subjectName) || $subjectName === 'مادة دراسية') $subjectName = $sub['name'];
                if (empty($folderId)) $folderId = trim($sub['chapters_folder_id'] ?? '');
                if (empty($specialty)) $specialty = $sub['specialty'] ?? '';
                if ($year === null && isset($sub['year'])) $year = intval($sub['year']);
                if ($semester === null && isset($sub['semester'])) $semester = intval($sub['semester']);
            }
        } catch (Throwable $e) {}
    }

    if (empty($folderId)) {
        sendResponse(true, [
            'subject_name' => $subjectName,
            'total_files' => 0,
            'newly_cached' => 0,
            'already_cached' => 0,
            'log' => ["لا يوجد مجلد قوقل درايف للمادة"],
            'errors' => []
        ]);
    }

    $offset = intval($data['offset'] ?? $_POST['offset'] ?? $_GET['offset'] ?? 0);
    $limit = intval($data['limit'] ?? $_POST['limit'] ?? $_GET['limit'] ?? 1);
    if ($limit < 1) $limit = 1;
    if ($limit > 5) $limit = 5;

    $allDriveFiles = fetchDriveFolderCached($folderId, false);
    $files = array_values(array_filter($allDriveFiles, function($f) {
        return isCacheableDocumentFile($f['name'] ?? '');
    }));
    $totalFiles = count($files);
    $slice = array_slice($files, $offset, $limit);

    $newlyCached = 0;
    $alreadyCached = 0;
    $log = [];
    $errors = [];

    foreach ($slice as $f) {
        $fId = $f['id'];
        $fName = $f['name'] ?? 'ملف';

        $existing = getLocalDocumentTextCache($fId);
        if ($existing !== null) {
            $alreadyCached++;
            continue;
        }

        $itemMeta = [
            'subject_name' => $subjectName,
            'file_name' => $fName,
            'subject_id' => $subjectId,
            'specialty' => $specialty,
            'year' => $year,
            'semester' => $semester
        ];
        try {
            $ext = performDriveExtraction($fId, $itemMeta);
            if ($ext['success']) {
                $newlyCached++;
                $log[] = "تم استخراج وتخزين: $fName";
            } else {
                $errMsg = $ext['message'] ?? 'خطأ';
                recordCacheFileFailure($fId, $itemMeta, $errMsg);
                $errors[] = "تعذر استخراج: $fName ($errMsg)";
            }
        } catch (Throwable $ex) {
            recordCacheFileFailure($fId, $itemMeta, $ex->getMessage());
            $errors[] = "خطأ: $fName: " . $ex->getMessage();
        }
    }

    if ($newlyCached > 0) {
        $metaStore = getCacheMetaStore();
        if (isset($metaStore['catalog_summary']) && is_array($metaStore['catalog_summary'])) {
            $metaStore['catalog_summary']['cached_count'] = ($metaStore['catalog_summary']['cached_count'] ?? 0) + $newlyCached;
            $metaStore['catalog_summary']['uncached_count'] = count($metaStore['uncached_files'] ?? []);
            saveCacheMetaStore($metaStore);
        }
    }

    $processedSoFar = $offset + count($slice);
    $hasMore = ($processedSoFar < $totalFiles);

    sendResponse(true, [
        'subject_name' => $subjectName,
        'total_files' => $totalFiles,
        'processed_slice' => count($slice),
        'offset' => $offset,
        'next_offset' => $processedSoFar,
        'has_more' => $hasMore,
        'newly_cached' => $newlyCached,
        'already_cached' => $alreadyCached,
        'log' => $log,
        'errors' => $errors
    ]);
}

/**
 * Shared catalog scan & safe Drive-deletion pruning helper.
 * Uses parallel curl_multi folder scraping (8 concurrent) + exclusive lockfile.
 * Cached chapters are NEVER deleted due to age; they are ONLY pruned when
 * every configured Drive folder scrapes cleanly and the file is absent from Drive.
 */
function syncDriveCacheCatalog($pdo, $forceDriveRefresh = true, $lockAlreadyHeld = false) {
    $lockFp = null;
    if (!$lockAlreadyHeld) {
        $lockFp = acquireCacheSyncLock();
        if ($lockFp === false) {
            $metaStore = getCacheMetaStore();
            return [
                'summary' => $metaStore['catalog_summary'] ?? [],
                'pruned_count' => 0,
                'uncached_files' => $metaStore['uncached_files'] ?? [],
                'failed_folders' => [],
                'prune_skipped_reason' => 'sync_already_in_progress',
                'busy' => true
            ];
        }
    }

    try {
    $metaStore = getCacheMetaStore();
    if (!isset($metaStore['files_meta']) || !is_array($metaStore['files_meta'])) {
        $metaStore['files_meta'] = [];
    }

    $table_subs = getAiExamSubjectsTable($pdo);
    $stmt = $pdo->query("SELECT id, name, specialty, year, semester, chapters_folder_id, materials_folder_id FROM {$table_subs} WHERE (chapters_folder_id IS NOT NULL AND chapters_folder_id != '') OR (materials_folder_id IS NOT NULL AND materials_folder_id != '') ORDER BY specialty, year, semester, id ASC");
    $subjects = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $cacheDir = __DIR__ . '/gemini_keys_data/text_cache';
    $cachedDiskIds = [];
    if (is_dir($cacheDir)) {
        $iterator = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($cacheDir, RecursiveDirectoryIterator::SKIP_DOTS)
        );
        foreach ($iterator as $f) {
            if ($f->isFile() && $f->getExtension() === 'txt') {
                $cleanId = $f->getBasename('.txt');
                $cachedDiskIds[$cleanId] = [
                    'size_bytes' => $f->getSize(),
                    'mtime' => date('Y-m-d H:i:s', $f->getMTime())
                ];
            }
        }
    }

    // Collect all unique normalized folder IDs across all subjects for parallel batch scraping
    $subjectFoldersMap = [];
    $allUniqueFolderIds = [];
    foreach ($subjects as $idx => $s) {
        $folderTargets = [];
        if (!empty($s['chapters_folder_id'])) $folderTargets[] = $s['chapters_folder_id'];
        if (!empty($s['materials_folder_id'])) $folderTargets[] = $s['materials_folder_id'];
        $seenSubFolders = [];
        $normalizedList = [];
        foreach ($folderTargets as $fRaw) {
            $folderId = trim($fRaw);
            if (empty($folderId)) continue;
            if (preg_match('/folders\/([a-zA-Z0-9_-]+)/', $folderId, $m)) $folderId = $m[1];
            elseif (preg_match('/id=([a-zA-Z0-9_-]+)/', $folderId, $m)) $folderId = $m[1];
            if (isset($seenSubFolders[$folderId])) continue;
            $seenSubFolders[$folderId] = true;
            $normalizedList[] = $folderId;
            $allUniqueFolderIds[$folderId] = true;
        }
        $subjectFoldersMap[$idx] = $normalizedList;
    }

    $dfolderCacheDir = getDriveFolderCacheDir();
    $cacheTtl = 180;
    $resolvedFolderData = []; // folderId => ['ok' => bool, 'files' => [...]]
    $foldersToFetchLive = [];

    foreach (array_keys($allUniqueFolderIds) as $fid) {
        $dfCacheFile = $dfolderCacheDir . '/dfolder_' . preg_replace('/[^a-zA-Z0-9_-]/', '', $fid) . '.json';
        if (!$forceDriveRefresh && file_exists($dfCacheFile) && (time() - filemtime($dfCacheFile)) < $cacheTtl) {
            $cachedList = json_decode(@file_get_contents($dfCacheFile), true);
            if (is_array($cachedList)) {
                $resolvedFolderData[$fid] = ['ok' => true, 'files' => $cachedList];
                continue;
            }
        }
        $foldersToFetchLive[] = $fid;
    }

    if (!empty($foldersToFetchLive)) {
        $batchRes = fetchDriveFoldersBatch($foldersToFetchLive, 0, 8);
        foreach ($foldersToFetchLive as $fid) {
            $r = $batchRes[$fid] ?? ['ok' => false, 'files' => []];
            $dfCacheFile = $dfolderCacheDir . '/dfolder_' . preg_replace('/[^a-zA-Z0-9_-]/', '', $fid) . '.json';
            if (!empty($r['ok'])) {
                @file_put_contents($dfCacheFile, json_encode($r['files'], JSON_UNESCAPED_UNICODE));
                $resolvedFolderData[$fid] = ['ok' => true, 'files' => $r['files']];
            } else {
                // Stale-on-error fallback: preserve previous listing, mark scrapeOk=false so pruning is safely skipped
                $staleFiles = [];
                if (file_exists($dfCacheFile)) {
                    $staleData = json_decode(@file_get_contents($dfCacheFile), true);
                    if (is_array($staleData)) $staleFiles = $staleData;
                }
                $resolvedFolderData[$fid] = ['ok' => false, 'files' => $staleFiles];
            }
        }
    }

    $totalSubjects = count($subjects);
    $subjectsWithFiles = 0;
    $uncachedFiles = [];
    $activeDriveFileIds = [];
    $scannedFoldersCount = 0;
    $failedFolders = [];

    foreach ($subjects as $idx => $s) {
        $subHasAnyFiles = false;
        foreach (($subjectFoldersMap[$idx] ?? []) as $folderId) {
            $scannedFoldersCount++;
            $fRes = $resolvedFolderData[$folderId] ?? ['ok' => false, 'files' => []];
            if (empty($fRes['ok'])) {
                $failedFolders[] = $folderId;
            }
            $driveFiles = $fRes['files'] ?? [];

            if (!empty($driveFiles)) {
                $subHasAnyFiles = true;

                foreach ($driveFiles as $df) {
                    $fid = $df['id'];
                    if (isset($activeDriveFileIds[$fid])) continue;
                    $fname = $df['name'] ?? 'ملف مقرر';
                    if (!isCacheableDocumentFile($fname)) continue;
                    $sname = $s['name'] ?? 'مادة دراسية';
                    $activeDriveFileIds[$fid] = true;

                    $existingM = $metaStore['files_meta'][$fid] ?? [];
                    $subSpec = !empty($s['specialty']) ? strtolower(trim($s['specialty'])) : 'unassigned';
                    if (!in_array($subSpec, ['dentistry', 'medicine', 'pre-med', 'unassigned'], true)) {
                        $subSpec = 'unassigned';
                    }
                    $subYear = ($subSpec === 'pre-med') ? 1 : (isset($s['year']) ? intval($s['year']) : 1);
                    $subSem = isset($s['semester']) ? intval($s['semester']) : 1;

                    $metaStore['files_meta'][$fid] = array_merge($existingM, [
                        'file_name' => $fname,
                        'subject_name' => $sname,
                        'subject_id' => $s['id'],
                        'specialty' => $subSpec,
                        'year' => $subYear,
                        'semester' => $subSem,
                        'cached_at' => $cachedDiskIds[$fid]['mtime'] ?? ($existingM['cached_at'] ?? null)
                    ]);

                    if (!isset($cachedDiskIds[$fid])) {
                        $uncachedFiles[] = [
                            'file_id' => $fid,
                            'file_name' => $fname,
                            'subject_name' => $sname,
                            'subject_id' => $s['id'],
                            'specialty' => $subSpec,
                            'year' => $subYear,
                            'semester' => $subSem
                        ];
                    }
                }
            }
        }
        if ($subHasAnyFiles) {
            $subjectsWithFiles++;
        }
    }

    // Auto-prune cached files ONLY when every configured Drive folder scraped
    // cleanly and the chapter no longer exists on Google Drive.
    $prunedCount = 0;
    $pruneSkippedReason = null;
    $canSafelyPrune = ($scannedFoldersCount > 0)
        && empty($failedFolders)
        && (count($activeDriveFileIds) > 0 || count($cachedDiskIds) <= 10);

    if ($canSafelyPrune) {
        $geminiStore = getGeminiFileCacheStore();
        $geminiChanged = false;
        foreach (array_keys($cachedDiskIds) as $cachedFid) {
            if (!isset($activeDriveFileIds[$cachedFid])) {
                $rel = $metaStore['files_meta'][$cachedFid]['rel_path'] ?? null;
                if ($rel && file_exists($cacheDir . '/' . $rel)) {
                    @unlink($cacheDir . '/' . $rel);
                }
                $flatTarget = $cacheDir . '/' . $cachedFid . '.txt';
                if (file_exists($flatTarget)) {
                    @unlink($flatTarget);
                }
                unset($cachedDiskIds[$cachedFid]);
                unset($metaStore['files_meta'][$cachedFid]);
                if (isset($metaStore['failed_files'][$cachedFid])) {
                    unset($metaStore['failed_files'][$cachedFid]);
                }
                if (isset($geminiStore['gdrive_' . $cachedFid])) {
                    unset($geminiStore['gdrive_' . $cachedFid]);
                    $geminiChanged = true;
                }
                $prunedCount++;
            }
        }
        foreach (array_keys($metaStore['failed_files'] ?? []) as $failedFid) {
            $failedName = $metaStore['failed_files'][$failedFid]['file_name'] ?? '';
            if (!isset($activeDriveFileIds[$failedFid]) || !isCacheableDocumentFile($failedName)) {
                unset($metaStore['failed_files'][$failedFid]);
            }
        }
        if ($geminiChanged) {
            saveGeminiFileCacheStore($geminiStore);
        }
    } elseif (!empty($failedFolders)) {
        $pruneSkippedReason = 'partial_drive_scrape_failure';
    } elseif ($scannedFoldersCount === 0) {
        $pruneSkippedReason = 'no_configured_drive_folders';
    } else {
        $pruneSkippedReason = 'empty_drive_scrape_safety_guard';
    }

    $metaStore['uncached_files'] = $uncachedFiles;
    $metaStore['catalog_summary'] = [
        'total_subjects' => $totalSubjects,
        'subjects_with_files' => $subjectsWithFiles,
        'total_drive_files' => count($activeDriveFileIds),
        'cached_count' => count($cachedDiskIds),
        'uncached_count' => count($uncachedFiles),
        'pruned_count' => $prunedCount,
        'failed_folders_count' => count($failedFolders),
        'prune_skipped_reason' => $pruneSkippedReason,
        'last_scan_time' => date('Y-m-d H:i:s')
    ];

    saveCacheMetaStore($metaStore);

    return [
        'summary' => $metaStore['catalog_summary'],
        'pruned_count' => $prunedCount,
        'uncached_files' => $uncachedFiles,
        'failed_folders' => $failedFolders,
        'prune_skipped_reason' => $pruneSkippedReason
    ];
    } finally {
        if ($lockFp) {
            releaseCacheSyncLock($lockFp);
        }
    }
}

// --- ACTION 13.8: SCAN COMPLETE PORTAL CATALOG & MAP ALL FILES ---
if ($action === 'scan_cache_catalog') {
    if (!$pdo) sendResponse(false, "Database connection unavailable.");

    $force = !empty($_GET['force']) || !empty($_POST['force']);
    $metaStore = getCacheMetaStore();

    // Fast-path: Return cached catalog summary if available and scanned within the last 12 hours
    $lastScan = $metaStore['catalog_summary']['last_scan_time'] ?? null;
    if (!$force && !empty($metaStore['catalog_summary']) && $lastScan && (time() - strtotime($lastScan) < 43200)) {
        sendResponse(true, [
            'summary' => $metaStore['catalog_summary'],
            'pruned_count' => 0,
            'failed_folders_count' => 0,
            'prune_skipped_reason' => null,
            'stats' => getSystemCacheStats(),
            'cached' => true
        ]);
    }

    $syncRes = syncDriveCacheCatalog($pdo, $force);

    sendResponse(true, [
        'summary' => $syncRes['summary'],
        'pruned_count' => $syncRes['pruned_count'],
        'failed_folders_count' => count($syncRes['failed_folders']),
        'prune_skipped_reason' => $syncRes['prune_skipped_reason'],
        'stats' => getSystemCacheStats()
    ]);
}

// --- ACTION 13.8.1: DAILY CRON SYNC (scan catalog + prune deleted + prewarm new) ---
// Preferred execution via Linux CLI cron at 12:00 PM daily (AST = 09:00 UTC):
// /usr/bin/php /var/www/dent2025/backend/api_ai_exam.php --cli-cron-sync
if ($action === 'cron_sync') {
    // Automatically purge trashed quizzes older than 30 days
    ai_exam_cleanup_expired_trash(30);

    $metaStore = getCacheMetaStore();
    $schedule = $metaStore['periodic_schedule'] ?? 'daily_12pm';
    $forceCron = !empty($AI_CLI_FORCE_CRON) || !empty($_GET['force']) || !empty($_POST['force']) || !empty($JSON_INPUT['force']);

    if (!$forceCron) {
        if ($schedule === 'manual') {
            sendResponse(true, [
                'message' => 'Cron sync skipped because periodic schedule is set to manual.',
                'skipped' => true,
                'pruned' => 0,
                'prewarmed' => 0
            ]);
        }

        $lastSyncStr = $metaStore['last_cron_sync_time'] ?? ($metaStore['last_prewarm_time'] ?? null);
        $lastSyncTs = $lastSyncStr ? strtotime($lastSyncStr) : false;
        $minIntervals = [
            'weekly'   => 6.5 * 86400,
            'biweekly' => 13.5 * 86400,
            'monthly'  => 29.5 * 86400
        ];
        if ($lastSyncTs !== false && isset($minIntervals[$schedule]) && (time() - $lastSyncTs) < $minIntervals[$schedule]) {
            sendResponse(true, [
                'message' => "Cron sync skipped per periodic schedule ({$schedule}).",
                'skipped' => true,
                'pruned' => 0,
                'prewarmed' => 0
            ]);
        }
    }

    if (!$pdo) sendResponse(false, "Database connection unavailable.");

    $cronLockFp = acquireCacheSyncLock();
    if ($cronLockFp === false) {
        sendResponse(true, [
            'message' => 'Cron sync skipped because another sync is already in progress.',
            'skipped' => true,
            'busy' => true,
            'pruned' => 0,
            'prewarmed' => 0
        ]);
    }

    try {
    $syncRes = syncDriveCacheCatalog($pdo, true, true);
    $newFiles = $syncRes['uncached_files'];
    $prunedCount = $syncRes['pruned_count'];

    // Auto-prune expired (>40h) Gemini File API cache entries during daily sync
    saveGeminiFileCacheStore(getGeminiFileCacheStore());

    // Auto-prewarm: extract text for new uncached files (max 5 per cron run to stay fast).
    // Prioritize fresh/unattempted files first so persistently failing files never block valid chapters.
    $metaStore = getCacheMetaStore();
    $failedMap = (isset($metaStore['failed_files']) && is_array($metaStore['failed_files'])) ? $metaStore['failed_files'] : [];
    $nowTs = time();
    $sortedQueue = $newFiles;
    usort($sortedQueue, function($a, $b) use ($failedMap, $nowTs) {
        $fa = $failedMap[$a['file_id'] ?? ''] ?? null;
        $fb = $failedMap[$b['file_id'] ?? ''] ?? null;
        $aScore = !$fa ? 0 : (((($nowTs - strtotime($fa['last_attempt_at'] ?? '')) >= 86400) ? 1 : 2));
        $bScore = !$fb ? 0 : (((($nowTs - strtotime($fb['last_attempt_at'] ?? '')) >= 86400) ? 1 : 2));
        if ($aScore !== $bScore) return $aScore - $bScore;
        return intval($fa['attempts'] ?? 0) - intval($fb['attempts'] ?? 0);
    });

    $prewarmedCount = 0;
    $prewarmedIds = [];
    $prewarmedErrors = [];
    $maxPerRun = (!isset($metaStore['auto_prewarm_on_upload']) || !empty($metaStore['auto_prewarm_on_upload'])) ? 5 : 0;
    foreach (array_slice($sortedQueue, 0, $maxPerRun) as $nf) {
        $nfSpec = !empty($nf['specialty']) ? strtolower(trim($nf['specialty'])) : 'unassigned';
        $nfYear = ($nfSpec === 'pre-med') ? 1 : ($nf['year'] ?? 1);
        $nfMeta = [
            'subject_name' => $nf['subject_name'],
            'file_name' => $nf['file_name'],
            'subject_id' => $nf['subject_id'],
            'specialty' => $nfSpec,
            'year' => $nfYear,
            'semester' => $nf['semester'] ?? 1
        ];
        try {
            $res = performDriveExtraction($nf['file_id'], $nfMeta);
            if ($res['success']) {
                $prewarmedCount++;
                $prewarmedIds[$nf['file_id']] = true;
            } else {
                $errMsg = $res['message'] ?? 'فشل';
                recordCacheFileFailure($nf['file_id'], $nfMeta, $errMsg);
                $prewarmedErrors[] = $nf['file_name'] . ': ' . $errMsg;
            }
        } catch (Throwable $e) {
            recordCacheFileFailure($nf['file_id'], $nfMeta, $e->getMessage());
            $prewarmedErrors[] = $nf['file_name'] . ': ' . $e->getMessage();
        }
    }

    $metaStore = getCacheMetaStore();
    $remainingUncached = array_values(array_filter($newFiles, function($nf) use ($prewarmedIds) {
        return empty($prewarmedIds[$nf['file_id'] ?? '']);
    }));

    $nowStr = date('Y-m-d H:i:s');
    $metaStore['last_cron_sync_time'] = $nowStr;
    $metaStore['last_prewarm_time'] = $nowStr;
    $metaStore['uncached_files'] = $remainingUncached;
    if (isset($metaStore['catalog_summary']) && is_array($metaStore['catalog_summary'])) {
        $metaStore['catalog_summary']['cached_count'] = ($metaStore['catalog_summary']['cached_count'] ?? 0) + $prewarmedCount;
        $metaStore['catalog_summary']['uncached_count'] = count($remainingUncached);
        $metaStore['catalog_summary']['last_scan_time'] = $nowStr;
    }
    saveCacheMetaStore($metaStore);
    } finally {
        releaseCacheSyncLock($cronLockFp);
    }

    sendResponse(true, [
        'message' => 'Daily cron sync completed.',
        'pruned' => $prunedCount,
        'failed_folders_count' => count($syncRes['failed_folders']),
        'prune_skipped_reason' => $syncRes['prune_skipped_reason'],
        'prewarmed' => $prewarmedCount,
        'remaining_uncached' => count($remainingUncached),
        'errors' => $prewarmedErrors
    ]);
}

// --- ACTION 13.9: PRE-WARM A SINGLE SPECIFIC FILE ---
if ($action === 'prewarm_single_file') {
    global $JSON_INPUT;
    $data = $JSON_INPUT ?: (json_decode(file_get_contents('php://input'), true) ?: []);

    $fileId = $data['file_id'] ?? $_POST['file_id'] ?? $_GET['file_id'] ?? '';
    $fileName = $data['file_name'] ?? $_POST['file_name'] ?? $_GET['file_name'] ?? 'ملف مقرر';
    $subjectName = $data['subject_name'] ?? $_POST['subject_name'] ?? $_GET['subject_name'] ?? 'مادة دراسية';
    $subjectId = $data['subject_id'] ?? $_POST['subject_id'] ?? $_GET['subject_id'] ?? null;
    $specialty = $data['specialty'] ?? $_POST['specialty'] ?? $_GET['specialty'] ?? '';
    $year = isset($data['year']) ? intval($data['year']) : (isset($_POST['year']) ? intval($_POST['year']) : null);
    $semester = isset($data['semester']) ? intval($data['semester']) : (isset($_POST['semester']) ? intval($_POST['semester']) : null);

    if (empty($fileId)) sendResponse(false, "Missing file_id parameter.");

    $metaStore = getCacheMetaStore();
    if (empty($specialty) && isset($metaStore['files_meta'][$fileId])) {
        $fm = $metaStore['files_meta'][$fileId];
        $specialty = $fm['specialty'] ?? '';
        if ($year === null && isset($fm['year'])) $year = intval($fm['year']);
        if ($semester === null && isset($fm['semester'])) $semester = intval($fm['semester']);
        if ($subjectId === null && isset($fm['subject_id'])) $subjectId = $fm['subject_id'];
    }

    if (empty($specialty) && !empty($subjectId) && $pdo) {
        try {
            $table_subs = getAiExamSubjectsTable($pdo);
            $stmt = $pdo->prepare("SELECT specialty, year, semester FROM {$table_subs} WHERE id = ?");
            $stmt->execute([$subjectId]);
            $subRow = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($subRow) {
                $specialty = $subRow['specialty'] ?? '';
                if ($year === null && isset($subRow['year'])) $year = intval($subRow['year']);
                if ($semester === null && isset($subRow['semester'])) $semester = intval($subRow['semester']);
            }
        } catch (Throwable $e) {}
    }

    $meta = [
        'subject_name' => $subjectName,
        'file_name' => $fileName,
        'subject_id' => $subjectId,
        'specialty' => $specialty,
        'year' => $year,
        'semester' => $semester
    ];

    $wasInUncached = false;
    foreach (($metaStore['uncached_files'] ?? []) as $uChk) {
        if (($uChk['file_id'] ?? '') === $fileId) {
            $wasInUncached = true;
            break;
        }
    }

    $res = performDriveExtraction($fileId, $meta);
    if ($res['success']) {
        $metaStore = getCacheMetaStore();
        if (isset($metaStore['uncached_files']) && is_array($metaStore['uncached_files'])) {
            $metaStore['uncached_files'] = array_values(array_filter($metaStore['uncached_files'], function($u) use ($fileId) {
                return ($u['file_id'] ?? '') !== $fileId;
            }));
            if (isset($metaStore['catalog_summary'])) {
                if ($wasInUncached) {
                    $metaStore['catalog_summary']['cached_count'] = ($metaStore['catalog_summary']['cached_count'] ?? 0) + 1;
                }
                $metaStore['catalog_summary']['uncached_count'] = count($metaStore['uncached_files']);
            }
            saveCacheMetaStore($metaStore);
        }
        sendResponse(true, [
            'file_id' => $fileId,
            'file_name' => $fileName,
            'subject_name' => $subjectName,
            'message' => "تم استخراج وتخزين الملف في الكاش بنجاح.",
            'stats' => getSystemCacheStats()
        ]);
    } else {
        $errMsg = $res['message'] ?? 'خطأ';
        recordCacheFileFailure($fileId, $meta, $errMsg);
        $fullErr = "تعذر استخراج الملف: " . $errMsg;
        echo json_encode([
            'success' => false,
            'message' => $fullErr,
            'data' => [
                'message' => $fullErr,
                'stats' => getSystemCacheStats()
            ]
        ]);
        exit();
    }
}

// --- ACTION 13.9.2: PREVIEW & VERIFY A CACHED FILE'S EXTRACTED TEXT ---
if ($action === 'preview_cache_file') {
    $fileId = $_GET['file_id'] ?? $_POST['file_id'] ?? ($JSON_INPUT['file_id'] ?? '');
    $cleanId = preg_replace('/[^a-zA-Z0-9_-]/', '', (string)$fileId);
    if (empty($cleanId)) {
        sendResponse(false, "Missing file_id parameter.");
    }

    $cacheDir = __DIR__ . '/gemini_keys_data/text_cache';
    $metaStore = getCacheMetaStore();
    $fm = $metaStore['files_meta'][$cleanId] ?? [];

    $targetPath = null;
    if (!empty($fm['rel_path']) && file_exists($cacheDir . '/' . $fm['rel_path'])) {
        $targetPath = $cacheDir . '/' . $fm['rel_path'];
    } elseif (file_exists($cacheDir . '/' . $cleanId . '.txt')) {
        $targetPath = $cacheDir . '/' . $cleanId . '.txt';
    } else {
        $matches = glob($cacheDir . "/*/*/*/*/{$cleanId}.txt");
        if ($matches && file_exists($matches[0])) {
            $targetPath = $matches[0];
        }
    }

    if (!$targetPath || !file_exists($targetPath)) {
        sendResponse(false, "لم يتم العثور على ملف الكاش المطلوب.");
    }

    $content = @file_get_contents($targetPath);
    if ($content === false) {
        sendResponse(false, "تعذر قراءة ملف الكاش.");
    }

    $quality = assessCachedTextQuality($content, $fm);
    $cleanView = str_replace("\f", "\n\n--- [نهاية صفحة] ---\n\n", $content);
    $totalChars = function_exists('mb_strlen') ? mb_strlen($cleanView, 'UTF-8') : strlen($cleanView);

    $headPreview = function_exists('mb_substr') ? mb_substr($cleanView, 0, 1400, 'UTF-8') : substr($cleanView, 0, 1400);
    $midPreview = '';
    $tailPreview = '';
    if ($totalChars > 2800) {
        $midStart = max(0, intval($totalChars / 2) - 600);
        $midPreview = function_exists('mb_substr') ? mb_substr($cleanView, $midStart, 1200, 'UTF-8') : substr($cleanView, $midStart, 1200);
        $tailPreview = function_exists('mb_substr') ? mb_substr($cleanView, max(0, $totalChars - 1400), 1400, 'UTF-8') : substr($cleanView, max(0, $totalChars - 1400), 1400);
    } elseif ($totalChars > 1400) {
        $tailPreview = function_exists('mb_substr') ? mb_substr($cleanView, 1400, $totalChars - 1400, 'UTF-8') : substr($cleanView, 1400, $totalChars - 1400);
    }

    sendResponse(true, [
        'file_id' => $cleanId,
        'file_name' => $fm['file_name'] ?? ('ملف ' . substr($cleanId, 0, 8)),
        'subject_name' => $fm['subject_name'] ?? 'مادة دراسية',
        'rel_path' => $fm['rel_path'] ?? '',
        'size_bytes' => filesize($targetPath),
        'extractor' => $fm['extractor'] ?? null,
        'cached_at' => $fm['cached_at'] ?? date('Y-m-d H:i:s', filemtime($targetPath)),
        'quality' => $quality,
        'head_preview' => $headPreview,
        'mid_preview' => $midPreview,
        'tail_preview' => $tailPreview
    ]);
}

// --- ACTION 13.9.5: MIGRATE CACHE STRUCTURE TO DIRECTORY HIERARCHY ---
if ($action === 'migrate_cache_structure') {
    $res = migrateTextCacheToStructuredHierarchy();
    $migratedCount = intval($res['migrated'] ?? 0);
    $errorCount = count($res['errors'] ?? []);
    $message = $migratedCount > 0
        ? "تم تنظيم {$migratedCount} ملف كاش وتحديث بياناته."
        : ($errorCount > 0 ? "لم يتم نقل ملفات بسبب تعارضات، وتم تسجيل {$errorCount} ملاحظة." : "الكاش منظم مسبقاً؛ تم تحديث بيانات التصنيف.");
    sendResponse(true, [
        'message' => $message,
        'migrated' => $migratedCount,
        'errors' => $res['errors'],
        'stats' => getSystemCacheStats()
    ]);
}

// --- ACTION 14: CLEAR CACHE ---
if ($action === 'clear_cache' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    global $JSON_INPUT;
    $data = $JSON_INPUT ?: (json_decode(file_get_contents('php://input'), true) ?: []);
    $fileId = $data['file_id'] ?? $_POST['file_id'] ?? $_GET['file_id'] ?? '';
    $folderId = $data['folder_id'] ?? $_POST['folder_id'] ?? $_GET['folder_id'] ?? '';

    $cacheDir = __DIR__ . '/gemini_keys_data/text_cache';
    $deletedCount = 0;

    if (!empty($folderId)) {
        $cleanFid = preg_replace('/[^a-zA-Z0-9_-]/', '', $folderId);
        $dfolderFile = $cacheDir . '/dfolder_' . $cleanFid . '.json';
        if (file_exists($dfolderFile)) {
            @unlink($dfolderFile);
            $deletedCount++;
        }
    } elseif (!empty($fileId)) {
        $cleanId = preg_replace('/[^a-zA-Z0-9_-]/', '', $fileId);
        $metaStore = getCacheMetaStore();
        
        // 1. Delete structured path if recorded
        if (!empty($metaStore['files_meta'][$cleanId]['rel_path'])) {
            $target = $cacheDir . '/' . $metaStore['files_meta'][$cleanId]['rel_path'];
            if (file_exists($target)) {
                @unlink($target);
                $deletedCount++;
            }
        }
        
        // 2. Delete legacy flat path
        $flat = $cacheDir . '/' . $cleanId . '.txt';
        if (file_exists($flat)) {
            @unlink($flat);
            $deletedCount++;
        }
        
        // 3. Fallback search in nested directories
        if (is_dir($cacheDir)) {
            $matches = glob($cacheDir . "/*/*/*/*/{$cleanId}.txt");
            if ($matches) {
                foreach ($matches as $m) {
                    if (file_exists($m)) {
                        @unlink($m);
                        $deletedCount++;
                    }
                }
            }
        }

        $deletedMeta = $metaStore['files_meta'][$cleanId] ?? null;
        if (isset($metaStore['files_meta'][$cleanId])) {
            unset($metaStore['files_meta'][$cleanId]);
        }
        $geminiStore = getGeminiFileCacheStore();
        if (isset($geminiStore['gdrive_' . $cleanId])) {
            unset($geminiStore['gdrive_' . $cleanId]);
            saveGeminiFileCacheStore($geminiStore);
        }
        if ($deletedMeta && !empty($deletedMeta['subject_id'])) {
            $existingUncached = isset($metaStore['uncached_files']) && is_array($metaStore['uncached_files']) ? $metaStore['uncached_files'] : [];
            $alreadyInUncached = false;
            foreach ($existingUncached as $u) {
                if (($u['file_id'] ?? '') === $cleanId) {
                    $alreadyInUncached = true;
                    break;
                }
            }
            if (!$alreadyInUncached) {
                $existingUncached[] = [
                    'file_id' => $cleanId,
                    'file_name' => $deletedMeta['file_name'] ?? 'ملف مقرر',
                    'subject_name' => $deletedMeta['subject_name'] ?? 'مادة دراسية',
                    'subject_id' => $deletedMeta['subject_id'],
                    'specialty' => $deletedMeta['specialty'] ?? 'unassigned',
                    'year' => $deletedMeta['year'] ?? 1,
                    'semester' => $deletedMeta['semester'] ?? 1
                ];
            }
            $metaStore['uncached_files'] = $existingUncached;
            if (isset($metaStore['catalog_summary'])) {
                $metaStore['catalog_summary']['cached_count'] = max(0, intval($metaStore['catalog_summary']['cached_count'] ?? 1) - 1);
                $metaStore['catalog_summary']['uncached_count'] = count($existingUncached);
            }
        }
        saveCacheMetaStore($metaStore);
    } else {
        // Clear all cached .txt files recursively
        if (is_dir($cacheDir)) {
            $iterator = new RecursiveIteratorIterator(
                new RecursiveDirectoryIterator($cacheDir, RecursiveDirectoryIterator::SKIP_DOTS),
                RecursiveIteratorIterator::CHILD_FIRST
            );
            foreach ($iterator as $f) {
                if ($f->isFile() && $f->getExtension() === 'txt') {
                    @unlink($f->getRealPath());
                    $deletedCount++;
                } elseif ($f->isDir()) {
                    @rmdir($f->getRealPath());
                }
            }

            // Also clear all dfolder_*.json cache files
            $dfiles = glob($cacheDir . '/dfolder_*.json');
            if ($dfiles) {
                foreach ($dfiles as $df) {
                    if (file_exists($df)) {
                        @unlink($df);
                        $deletedCount++;
                    }
                }
            }
        }

        $geminiCacheFile = __DIR__ . '/gemini_keys_data/gemini_file_cache.json';
        if (file_exists($geminiCacheFile)) {
            @unlink($geminiCacheFile);
        }

        $metaStore = getCacheMetaStore();
        $rebuiltUncached = [];
        $seenUncachedIds = [];
        foreach (($metaStore['uncached_files'] ?? []) as $u) {
            if (!empty($u['file_id']) && !isset($seenUncachedIds[$u['file_id']])) {
                $seenUncachedIds[$u['file_id']] = true;
                $rebuiltUncached[] = $u;
            }
        }
        foreach (($metaStore['files_meta'] ?? []) as $fid => $fm) {
            if (!empty($fid) && !empty($fm['subject_id']) && !isset($seenUncachedIds[$fid])) {
                $seenUncachedIds[$fid] = true;
                $rebuiltUncached[] = [
                    'file_id' => $fid,
                    'file_name' => $fm['file_name'] ?? 'ملف مقرر',
                    'subject_name' => $fm['subject_name'] ?? 'مادة دراسية',
                    'subject_id' => $fm['subject_id'],
                    'specialty' => $fm['specialty'] ?? 'unassigned',
                    'year' => $fm['year'] ?? 1,
                    'semester' => $fm['semester'] ?? 1
                ];
            }
        }
        $metaStore['files_meta'] = [];
        $metaStore['failed_files'] = [];
        $metaStore['uncached_files'] = $rebuiltUncached;
        if (isset($metaStore['catalog_summary'])) {
            $metaStore['catalog_summary']['cached_count'] = 0;
            $metaStore['catalog_summary']['uncached_count'] = count($rebuiltUncached);
        }
        saveCacheMetaStore($metaStore);
    }

    sendResponse(true, [
        'message' => !empty($fileId) ? "تم حذف الملف من الكاش." : "تم تفريغ كامل الكاش ($deletedCount ملف).",
        'deleted_count' => $deletedCount,
        'cache_stats' => getSystemCacheStats()
    ]);
}

if (!defined("DENT2025_TEST_MODE")) {
    sendResponse(false, "Invalid action");
}
?>
