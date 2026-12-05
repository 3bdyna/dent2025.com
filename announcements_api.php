<?php
// announcements_api.php
// Backend for class-specific Announcements/Tasks on the main dashboard
require_once __DIR__ . '/dent2025_rbac.php';
require_once __DIR__ . '/history_helpers.php';

if (!headers_sent()) {
    header('Content-Type: application/json');

    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if (in_array($origin, ['https://dent2025.com', 'https://www.dent2025.com'], true) || preg_match('/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/', $origin)) {
        header("Access-Control-Allow-Origin: $origin");
    } else {
        header('Access-Control-Allow-Origin: https://dent2025.com');
    }

    header('Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With, X-Admin-Pass');
}

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    http_response_code(204);
    exit;
}

$dataDir = __DIR__ . '/announcements_data';
if (!file_exists($dataDir)) {
    mkdir($dataDir, 0777, true);
}

// Whitelist specialty so it can never be used for path traversal in filenames
function dent_announcement_specialty($s) {
    $s = (string)$s;
    $valid = ['dentistry', 'medicine', 'pre-med', 'global'];
    return in_array($s, $valid, true) ? $s : '';
}

// Server-side HTML sanitizer for rich text announcements (strips dangerous tags & scripts)
function dent2025_sanitize_announcements_html($html) {
    if (empty($html) || !is_string($html)) return '';
    // Strip full script and style blocks including their contents
    $clean = preg_replace('#<script\b[^>]*>(.*?)</script>#is', '', $html);
    $clean = preg_replace('#<style\b[^>]*>(.*?)</style>#is', '', $clean);
    $allowed_tags = '<b><strong><i><em><u><s><p><br><ul><ol><li><span><font><div><a><h1><h2><h3><h4><h5><h6><blockquote><hr>';
    $clean = strip_tags($clean, $allowed_tags);
    $clean = preg_replace('/href\s*=\s*(?:["\']\s*)?(javascript|vbscript|data):/i', 'href="#blocked_', $clean);
    $clean = preg_replace('/\s*on[a-z]+\s*=\s*("[^"]*"|\'[^\']*\'|[^\s>]+)/i', '', $clean);
    $clean = preg_replace_callback('/style\s*=\s*(["\'])(.*?)\1/i', function($m) {
        $style = $m[2];
        if (preg_match('/(expression|behavior|javascript|url\s*\(|vbscript)/i', $style)) {
            return '';
        }
        return 'style=' . $m[1] . htmlspecialchars($style, ENT_QUOTES, 'UTF-8') . $m[1];
    }, $clean);
    return trim($clean);
}

if (php_sapi_name() === 'cli' && basename(__FILE__) !== basename($_SERVER['PHP_SELF'] ?? '')) {
    return;
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

// 1. GET: Send all announcements for a specific class (or all if requested)
if ($method === 'GET') {
    if (empty($_GET['nocache']) && empty($_GET['_t'])) {
        header('Cache-Control: public, max-age=45, stale-while-revalidate=90');
    } else {
        header('Cache-Control: no-cache, no-store, must-revalidate, max-age=0');
    }
    $action = $_GET['action'] ?? 'get';
    
    if ($action === 'get_all') {
        $files = glob("{$dataDir}/announcements_*.json");
        $all_data = [];
        foreach ($files as $file) {
            $basename = basename($file, '.json');
            $parts = explode('_', $basename); // announcements, specialty, year, semester
            if (count($parts) === 4) {
                $content = json_decode(file_get_contents($file), true);
                $all_data[] = [
                    'specialty' => $parts[1],
                    'year' => $parts[2],
                    'semester' => $parts[3],
                    'content' => $content['content'] ?? '',
                    'last_updated' => $content['last_updated'] ?? 0
                ];
            }
        }
        echo json_encode(['success' => true, 'data' => $all_data]);
        exit;
    }

    $specialty = dent_announcement_specialty($_GET['specialty'] ?? '');
    $year = intval($_GET['year'] ?? 0);
    $semester = intval($_GET['semester'] ?? 0);

    if ($specialty === '') {
        echo json_encode(['success' => true, 'data' => ['content' => '']]);
        exit;
    }

    $filename = "{$dataDir}/announcements_{$specialty}_{$year}_{$semester}.json";
    
    if (!file_exists($filename)) {
        echo json_encode(['success' => true, 'data' => ['content' => '']]);
        exit;
    }
    
    $data = json_decode(file_get_contents($filename), true);
    echo json_encode(['success' => true, 'data' => $data]);
    exit;
}

// 2. POST: Update the announcement content, Bulk Actions, Undo
if ($method === 'POST') {
    if (!defined('LSCACHE_NO_CACHE')) {
        define('LSCACHE_NO_CACHE', true);
    }
    if (!headers_sent()) {
        header('Cache-Control: no-cache, no-store, must-revalidate, max-age=0');
    }
    $input = json_decode(file_get_contents('php://input'), true) ?: [];
    $password = $input['password'] ?? '';
    $action = $input['action'] ?? 'update';
    $backupFile = __DIR__ . '/announcements_backup.json';

    // Helper to backup current state
    $createBackup = function() use ($dataDir, $backupFile) {
        $files = glob("{$dataDir}/announcements_*.json");
        $backup = [];
        foreach ($files as $file) {
            $backup[basename($file)] = file_get_contents($file);
        }
        dent2025_safe_atomic_save_json($backupFile, $backup);
    };

    if ($action === 'undo') {
        if (!dent2025_check_rbac_permission($password, 'global_announcements')) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Unauthorized: global_announcements permission required.']);
            exit;
        }
        if (!file_exists($backupFile)) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'No undo history available.']);
            exit;
        }
        $backup = json_decode(file_get_contents($backupFile), true);
        if (!is_array($backup) || empty($backup)) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'Backup data is empty or corrupted.']);
            exit;
        }
        // Clear current directory only after backup validation succeeds
        $files = glob("{$dataDir}/announcements_*.json");
        foreach ($files as $file) { @unlink($file); }
        // Restore from backup
        foreach ($backup as $basename => $content) {
            $parsed = is_string($content) ? json_decode($content, true) : (is_array($content) ? $content : null);
            if ($parsed !== null) {
                dent2025_safe_atomic_save_json("{$dataDir}/" . basename($basename), $parsed);
            }
        }
        $pass_info = function_exists('dent2025_get_passkey_info') ? dent2025_get_passkey_info($password, false) : null;
        if (function_exists('dent2025_record_audit_event')) {
            dent2025_record_audit_event('announcements', 'rollback', 'التراجع عن تعديلات الإعلانات واستعادتها من التخزين التلقائي', $pass_info['label'] ?? '');
        }
        echo json_encode(['success' => true, 'message' => 'Undo successful!']);
        exit;
    }

    if ($action === 'bulk_clear') {
        if (!dent2025_check_rbac_permission($password, 'global_announcements')) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Unauthorized: global_announcements permission required.']);
            exit;
        }
        $createBackup();
        $files = glob("{$dataDir}/announcements_*.json");
        foreach ($files as $file) {
            $data = ['content' => '', 'last_updated' => time()];
            if (!dent2025_safe_atomic_save_json($file, $data)) {
                http_response_code(500);
                echo json_encode(['success' => false, 'message' => 'Failed to clear announcements storage.']);
                exit;
            }
        }
        $pass_info = function_exists('dent2025_get_passkey_info') ? dent2025_get_passkey_info($password, false) : null;
        if (function_exists('dent2025_record_audit_event')) {
            dent2025_record_audit_event('announcements', 'bulk_clear', 'مسح جميع الإعلانات والمهام الكلية', $pass_info['label'] ?? '');
        }
        echo json_encode(['success' => true, 'message' => 'Cleared all announcements!']);
        exit;
    }

    if ($action === 'bulk_update') {
        $contexts = $input['contexts'] ?? [];
        if (!is_array($contexts) || empty($contexts)) {
            if (!dent2025_check_rbac_permission($password, 'global_announcements')) {
                http_response_code(403);
                echo json_encode(['success' => false, 'message' => 'Unauthorized: global_announcements permission required.']);
                exit;
            }
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'Target contexts list cannot be empty.']);
            exit;
        }
        foreach ($contexts as $ctx) {
            $s = $ctx['specialty'] ?? null;
            $y = isset($ctx['year']) ? intval($ctx['year']) : null;
            if (strtolower(trim((string)$s)) === 'pre-med' && ($y === 0 || $y === 1)) { $y = 1; }
            $sem = isset($ctx['semester']) ? intval($ctx['semester']) : null;
            if (!dent2025_check_rbac_permission($password, 'semester_announcements', $s, $y, $sem) &&
                !dent2025_check_rbac_permission($password, 'global_announcements')) {
                http_response_code(403);
                echo json_encode(['success' => false, 'message' => 'Unauthorized for target context']);
                exit;
            }
        }

        $createBackup();
        $content = dent2025_sanitize_announcements_html($input['content'] ?? '');
        foreach ($contexts as $ctx) {
            $s = dent_announcement_specialty($ctx['specialty'] ?? '');
            if ($s === '') continue;
            $y = intval($ctx['year'] ?? 0);
            if ($s === 'pre-med' && ($y === 0 || $y === 1)) { $y = 1; }
            $sem = intval($ctx['semester'] ?? 0);
            $filename = "{$dataDir}/announcements_{$s}_{$y}_{$sem}.json";
            
            $data = ['content' => $content, 'last_updated' => time()];
            if (!dent2025_safe_atomic_save_json($filename, $data)) {
                http_response_code(500);
                echo json_encode(['success' => false, 'message' => 'Failed to save bulk announcements.']);
                exit;
            }
        }
        $pass_info = function_exists('dent2025_get_passkey_info') ? dent2025_get_passkey_info($password, false) : null;
        if (function_exists('dent2025_record_audit_event')) {
            dent2025_record_audit_event('announcements', 'bulk_update', 'تحديث جماعي للإعلانات والمهام', $pass_info['label'] ?? '');
        }
        echo json_encode(['success' => true, 'message' => 'Bulk update successful!']);
        exit;
    }

    if ($action === 'update') {
        $specialty = dent_announcement_specialty($input['specialty'] ?? '');
        $year = isset($input['year']) ? intval($input['year']) : 0;
        if ($specialty === 'pre-med' && ($year === 0 || $year === 1)) { $year = 1; }
        $semester = isset($input['semester']) ? intval($input['semester']) : 0;

        if ($specialty === '') {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'Invalid specialty.']);
            exit;
        }

        if ($specialty === 'global') {
            $is_auth = dent2025_check_rbac_permission($password, 'global_announcements');
        } else {
            $is_auth = dent2025_check_rbac_permission($password, 'semester_announcements', $specialty, $year, $semester) ||
                       dent2025_check_rbac_permission($password, 'global_announcements');
        }

        if (!$is_auth) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Unauthorized: Insufficient announcements permission for this cohort.']);
            exit;
        }

        $createBackup();
        $filename = "{$dataDir}/announcements_{$specialty}_{$year}_{$semester}.json";
        $content = dent2025_sanitize_announcements_html($input['content'] ?? '');
        $data = ['content' => $content, 'last_updated' => time()];
        if (!dent2025_safe_atomic_save_json($filename, $data)) {
            http_response_code(500);
            echo json_encode(['success' => false, 'message' => 'Failed to save announcement on server.']);
            exit;
        }
        $pass_info = function_exists('dent2025_get_passkey_info') ? dent2025_get_passkey_info($password, false) : null;
        if (function_exists('dent2025_record_audit_event')) {
            dent2025_record_audit_event('announcements', 'edit', "تحديث إعلان الفئة: {$specialty} y{$year} s{$semester}", $pass_info['label'] ?? '');
        }
        echo json_encode(['success' => true, 'message' => 'Announcements updated!']);
        exit;
    }
}
?>
