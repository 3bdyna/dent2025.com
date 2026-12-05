<?php
// polls_api.php
// Dent2025 Standalone REST API for Inline Academic Polls & Student Feedback
require_once __DIR__ . '/dent2025_rbac.php';

if (!headers_sent()) {
    header('Content-Type: application/json; charset=UTF-8');

    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if (in_array($origin, ['https://dent2025.com', 'https://www.dent2025.com'], true) || preg_match('/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/', $origin)) {
        header("Access-Control-Allow-Origin: $origin");
    } else {
        header('Access-Control-Allow-Origin: https://dent2025.com');
    }

    header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With, X-Admin-Pass');
}

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    http_response_code(200);
    exit;
}

$dataDir = __DIR__ . '/polls_data';
if (!file_exists($dataDir)) {
    @mkdir($dataDir, 0777, true);
}
$pollsFile = $dataDir . '/polls.json';

// Helper to load polls atomically
function dent_load_polls_data($pollsFile) {
    if (!file_exists($pollsFile)) {
        return ['polls' => []];
    }
    $content = file_get_contents($pollsFile);
    if (empty($content)) {
        return ['polls' => []];
    }
    $decoded = json_decode($content, true);
    return is_array($decoded) && isset($decoded['polls']) ? $decoded : ['polls' => []];
}

// Helper to save polls atomically (prevents half-written/corrupted JSON)
function dent_save_polls_data($pollsFile, $data) {
    if (function_exists('dent2025_safe_atomic_save_json')) {
        return dent2025_safe_atomic_save_json($pollsFile, $data);
    }
    $json = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    return file_put_contents($pollsFile, $json, LOCK_EX) !== false;
}

// Exclusive lock wrapper for safe concurrent read-modify-write on polls.json
function dent_with_polls_lock($pollsFile, $callback) {
    $lockFile = dirname($pollsFile) . '/polls.lock';
    $lockFp = @fopen($lockFile, 'c+');
    if ($lockFp) {
        flock($lockFp, LOCK_EX);
    }
    try {
        return $callback();
    } finally {
        if ($lockFp) {
            flock($lockFp, LOCK_UN);
            fclose($lockFp);
        }
    }
}

// Passkey extractor from request body, query, or standard headers
function dent_get_auth_pass($body = []) {
    if (!empty($body['pass'])) return trim((string)$body['pass']);
    if (!empty($_POST['pass'])) return trim((string)$_POST['pass']);
    if (!empty($_GET['pass'])) return trim((string)$_GET['pass']);
    if (!empty($_SERVER['HTTP_X_ADMIN_PASS'])) return trim((string)$_SERVER['HTTP_X_ADMIN_PASS']);
    if (!empty($_SERVER['HTTP_AUTHORIZATION'])) {
        return trim(str_replace('Bearer ', '', (string)$_SERVER['HTTP_AUTHORIZATION']));
    }
    return '';
}

// Check if passkey belongs to Master or a Cohort Leader, enforcing RBAC brute-force lockout
function dent_get_caller_auth_scope($pass) {
    if (function_exists('dent2025_is_ip_locked_out') && dent2025_is_ip_locked_out()) {
        return null;
    }
    if (empty($pass)) return null;

    $info = dent2025_get_passkey_info($pass, false);
    if (!$info) {
        if (function_exists('dent2025_record_auth_failure')) {
            dent2025_record_auth_failure();
        }
        return null;
    }

    $perms = $info['permissions'] ?? [];
    $allowed = $info['allowed_contexts'] ?? [];

    $isMaster = !empty($perms['manage_passwords']) || !empty($perms['global_announcements']) || in_array('*', $allowed, true);
    $isLeader = !empty($perms['semester_announcements']) || !empty($perms['edit_basic_subject']);

    if (!$isMaster && !$isLeader) {
        if (function_exists('dent2025_record_auth_failure')) {
            dent2025_record_auth_failure();
        }
        return null;
    }

    return [
        'is_master' => $isMaster,
        'allowed_contexts' => $allowed
    ];
}

// Client IP resolver (delegates to hardened Cloudflare-aware resolver in dent2025_rbac.php)
function dent_get_client_ip() {
    if (function_exists('dent2025_get_client_ip')) {
        return dent2025_get_client_ip();
    }
    return $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1';
}

// Client voter fingerprint hash
function dent_get_voter_hash() {
    $ip = dent_get_client_ip();
    $ua = $_SERVER['HTTP_USER_AGENT'] ?? 'unknown';
    return hash('sha256', $ip . '_' . $ua . '_dent2025_poll_salt');
}

// Format public poll output (stripping voter hashes)
function dent_format_public_poll($poll, $voterHash = '') {
    $total = (int)($poll['total_votes'] ?? 0);
    $votes = $poll['votes'] ?? [];
    $percentages = [];
    
    foreach ($votes as $count) {
        $percentages[] = $total > 0 ? (int)round(($count / $total) * 100) : 0;
    }

    $voterHashes = $poll['voter_hashes'] ?? [];
    $hasVoted = !empty($voterHash) && in_array($voterHash, $voterHashes, true);

    return [
        'id' => $poll['id'],
        'question' => $poll['question'],
        'badge' => $poll['badge'] ?? '',
        'sub_badge' => $poll['sub_badge'] ?? '',
        'options' => $poll['options'] ?? [],
        'votes' => $hasVoted ? $votes : array_fill(0, count($poll['options']), 0),
        'percentages' => $percentages,
        'total_votes' => $total,
        'specialty' => $poll['specialty'] ?? 'dentistry',
        'year' => (int)($poll['year'] ?? 0),
        'semester' => (int)($poll['semester'] ?? 1),
        'status' => $poll['status'] ?? 'published',
        'has_voted' => $hasVoted,
        'created_at' => $poll['created_at'] ?? time(),
        'expires_at' => isset($poll['expires_at']) ? (int)$poll['expires_at'] : 0
    ];
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$voterHash = dent_get_voter_hash();

// -------------------------------------------------------------
// 1. GET Requests: get_active_poll, get_all_polls
// -------------------------------------------------------------
if ($method === 'GET') {
    $action = $_GET['action'] ?? 'get_active_poll';

    // 1A. Get active poll for current visitor/cohort
    if ($action === 'get_active_poll') {
        header('Cache-Control: no-cache, no-store, must-revalidate');

        $specialty = strtolower(trim((string)($_GET['specialty'] ?? 'dentistry')));
        $year = (int)($_GET['year'] ?? 3);
        $semester = (int)($_GET['semester'] ?? 1);
        $isTestingFlag = !empty($_GET['test']) || !empty($_GET['test_poll']) || !empty($_GET['preview']);
        $pass = trim((string)($_GET['pass'] ?? ''));

        // Check if admin is authenticated via passkey
        $isAdmin = false;
        if (!empty($pass)) {
            $isAdmin = dent2025_check_rbac_permission($pass, 'semester_announcements', $specialty, $year, $semester);
        }

        $canViewTestingPolls = $isTestingFlag || $isAdmin;

        $data = dent_load_polls_data($pollsFile);
        $activePoll = null;
        $now = time();

        // Expiration check (0 means never expires)
        $now = time();
        $polls = array_reverse($data['polls']);
        foreach ($polls as $poll) {
            $status = $poll['status'] ?? 'published';
            if ($status === 'archived') {
                continue;
            }

            // Expiration check (expires_at = 0 or empty means permanent)
            if (!empty($poll['expires_at']) && (int)$poll['expires_at'] > 0 && $now > (int)$poll['expires_at']) {
                continue;
            }

            // Stealth check: if status is testing, hide unless testing flag/admin
            if ($status === 'testing' && !$canViewTestingPolls) {
                continue;
            }

            // Cohort scoping check (or 'all')
            $pollSpec = strtolower($poll['specialty'] ?? '');
            $pollYear = (int)($poll['year'] ?? 0);
            $pollSem = (int)($poll['semester'] ?? 0);

            $match = ($pollSpec === 'all') || 
                     ($pollSpec === $specialty && ($pollYear === 0 || $pollYear === $year) && ($pollSem === 0 || $pollSem === $semester));

            if ($match) {
                $activePoll = $poll;
                break;
            }
        }

        if ($activePoll) {
            echo json_encode([
                'success' => true,
                'data' => dent_format_public_poll($activePoll, $voterHash)
            ], JSON_UNESCAPED_UNICODE);
        } else {
            echo json_encode([
                'success' => true,
                'data' => null,
                'message' => 'No active poll available'
            ], JSON_UNESCAPED_UNICODE);
        }
        exit;
    }

    // 1B. Get all polls for admin dashboard
    if ($action === 'get_all_polls') {
        if (!defined('LSCACHE_NO_CACHE')) {
            define('LSCACHE_NO_CACHE', true);
        }
        header('Cache-Control: no-cache, no-store, must-revalidate, max-age=0');
        $pass = dent_get_auth_pass();
        $authScope = dent_get_caller_auth_scope($pass);

        if (!$authScope) {
            http_response_code(403);
            echo json_encode(['success' => false, 'error' => 'Unauthorized passkey'], JSON_UNESCAPED_UNICODE);
            exit;
        }

        $data = dent_load_polls_data($pollsFile);
        $list = [];
        foreach ($data['polls'] as $p) {
            $pSpec = strtolower(trim((string)($p['specialty'] ?? '')));
            $pYear = intval($p['year'] ?? 0);
            if ($pSpec === 'pre-med' && $pYear === 0) { $pYear = 1; }
            $pSem = intval($p['semester'] ?? 1);
            $pollContext = "{$pSpec}_{$pYear}_{$pSem}";
            if ($authScope['is_master'] || in_array('*', $authScope['allowed_contexts'], true) || in_array($pollContext, $authScope['allowed_contexts'], true)) {
                $list[] = [
                    'id' => $p['id'],
                    'question' => $p['question'],
                    'badge' => $p['badge'] ?? '',
                    'sub_badge' => $p['sub_badge'] ?? '',
                    'options' => $p['options'] ?? [],
                    'votes' => $p['votes'] ?? [],
                    'total_votes' => $p['total_votes'] ?? 0,
                    'specialty' => $p['specialty'] ?? 'dentistry',
                    'year' => $p['year'] ?? 0,
                    'semester' => $p['semester'] ?? 1,
                    'status' => $p['status'] ?? 'published',
                    'created_at' => $p['created_at'] ?? 0,
                    'expires_at' => $p['expires_at'] ?? 0
                ];
            }
        }

        echo json_encode(['success' => true, 'data' => array_reverse($list)], JSON_UNESCAPED_UNICODE);
        exit;
    }
}

// -------------------------------------------------------------
// 2. POST Requests: vote, save_poll, delete_poll
// -------------------------------------------------------------
if ($method === 'POST') {
    $rawInput = file_get_contents('php://input');
    $body = json_decode($rawInput, true);
    if (!is_array($body)) {
        $body = $_POST;
    }

    $action = $body['action'] ?? $_GET['action'] ?? '';

    // 2A. Student Vote Submission
    if ($action === 'vote') {
        $pollId = trim((string)($body['poll_id'] ?? ''));
        $optIdx = isset($body['option_index']) ? (int)$body['option_index'] : -1;

        if (empty($pollId) || $optIdx < 0) {
            http_response_code(400);
            echo json_encode(['success' => false, 'error' => 'Missing poll_id or option_index'], JSON_UNESCAPED_UNICODE);
            exit;
        }

        $result = dent_with_polls_lock($pollsFile, function() use ($pollsFile, $pollId, $optIdx, $voterHash) {
            $data = dent_load_polls_data($pollsFile);
            if (!isset($data['polls'][$pollId])) {
                return ['code' => 404, 'payload' => ['success' => false, 'error' => 'Poll not found']];
            }

            $poll = &$data['polls'][$pollId];

            // Status check
            if (($poll['status'] ?? '') === 'archived') {
                return ['code' => 400, 'payload' => ['success' => false, 'error' => 'هذا الاستطلاع مغلق حالياً']];
            }

            // Expiry check
            if (!empty($poll['expires_at']) && time() > (int)$poll['expires_at']) {
                return ['code' => 400, 'payload' => ['success' => false, 'error' => 'انتهى وقت التصويت لهذا الاستطلاع']];
            }

            // Check if option index exists
            if (!isset($poll['options'][$optIdx])) {
                return ['code' => 400, 'payload' => ['success' => false, 'error' => 'Invalid option index']];
            }

            // Duplicate vote check via fingerprint hash
            if (!isset($poll['voter_hashes']) || !is_array($poll['voter_hashes'])) {
                $poll['voter_hashes'] = [];
            }

            if (in_array($voterHash, $poll['voter_hashes'], true)) {
                return [
                    'code' => 200,
                    'payload' => [
                        'success' => false,
                        'already_voted' => true,
                        'error' => 'لقد قمت بالتصويت مسبقاً في هذا الاستطلاع',
                        'data' => dent_format_public_poll($poll, $voterHash)
                    ]
                ];
            }

            // Record vote
            if (!isset($poll['votes'][$optIdx])) {
                $poll['votes'][$optIdx] = 0;
            }
            $poll['votes'][$optIdx]++;
            $poll['total_votes'] = (int)($poll['total_votes'] ?? 0) + 1;
            $poll['voter_hashes'][] = $voterHash;

            if (!dent_save_polls_data($pollsFile, $data)) {
                return ['code' => 500, 'payload' => ['success' => false, 'error' => 'فشل حفظ التصويت على السيرفر']];
            }

            return [
                'code' => 200,
                'payload' => [
                    'success' => true,
                    'message' => 'تم تسجيل تصويتك بنجاح',
                    'data' => dent_format_public_poll($poll, $voterHash)
                ]
            ];
        });

        http_response_code($result['code']);
        echo json_encode($result['payload'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // 2B. Admin Save/Update Poll
    if ($action === 'save_poll') {
        $pass = dent_get_auth_pass($body);
        $specialty = strtolower(trim((string)($body['specialty'] ?? 'dentistry')));
        $year = (int)($body['year'] ?? 3);
        if ($specialty === 'pre-med' && ($year === 0 || $year === 1)) {
            $year = 1;
        }
        $semester = (int)($body['semester'] ?? 1);
        $authScope = dent_get_caller_auth_scope($pass);

        if (!$authScope) {
            http_response_code(403);
            echo json_encode(['success' => false, 'error' => 'صلاحية غير كافية لحفظ الاستطلاع'], JSON_UNESCAPED_UNICODE);
            exit;
        }

        $targetContext = "{$specialty}_{$year}_{$semester}";
        if (!$authScope['is_master'] && !in_array('*', $authScope['allowed_contexts'], true) && !in_array($targetContext, $authScope['allowed_contexts'], true)) {
            http_response_code(403);
            echo json_encode(['success' => false, 'error' => 'لا يمكنك إنشاء استطلاع لدفعة غير مسموح لك بإدارتها'], JSON_UNESCAPED_UNICODE);
            exit;
        }

        $question = trim((string)($body['question'] ?? ''));
        $options = $body['options'] ?? [];
        if (!is_array($options)) $options = [];

        // Clean options
        $cleanOptions = [];
        foreach ($options as $opt) {
            $cleaned = trim((string)$opt);
            if (!empty($cleaned)) {
                $cleanOptions[] = $cleaned;
            }
        }

        if (empty($question) || count($cleanOptions) < 2) {
            http_response_code(400);
            echo json_encode(['success' => false, 'error' => 'يجب كتابة السؤال وإدخال خيارين على الأقل'], JSON_UNESCAPED_UNICODE);
            exit;
        }

        $pollId = trim((string)($body['id'] ?? ''));
        if (empty($pollId)) {
            $pollId = 'poll_' . date('Ymd_His') . '_' . substr(md5(uniqid('', true)), 0, 5);
        }

        $durationHours = isset($body['duration_hours']) ? (int)$body['duration_hours'] : 24;
        $expiresAt = ($durationHours > 0) ? (time() + ($durationHours * 3600)) : 0;

        $status = in_array($body['status'] ?? '', ['testing', 'published', 'archived'], true) ? $body['status'] : 'testing';

        $savedPoll = dent_with_polls_lock($pollsFile, function() use ($pollsFile, $pollId, $question, $body, $cleanOptions, $specialty, $year, $semester, $status, $expiresAt) {
            $data = dent_load_polls_data($pollsFile);

            $existing = $data['polls'][$pollId] ?? null;
            $votes = $existing ? ($existing['votes'] ?? []) : array_fill(0, count($cleanOptions), 0);
            $voterHashes = $existing ? ($existing['voter_hashes'] ?? []) : [];
            $totalVotes = $existing ? ($existing['total_votes'] ?? 0) : 0;

            // Ensure vote array matches new option count
            if (count($votes) !== count($cleanOptions)) {
                $votes = array_pad(array_slice($votes, 0, count($cleanOptions)), count($cleanOptions), 0);
            }

            $data['polls'][$pollId] = [
                'id' => $pollId,
                'question' => $question,
                'badge' => trim((string)($body['badge'] ?? '')),
                'sub_badge' => trim((string)($body['sub_badge'] ?? '')),
                'options' => $cleanOptions,
                'votes' => $votes,
                'total_votes' => $totalVotes,
                'voter_hashes' => $voterHashes,
                'specialty' => $specialty,
                'year' => $year,
                'semester' => $semester,
                'status' => $status,
                'created_at' => $existing['created_at'] ?? time(),
                'expires_at' => $expiresAt
            ];

            if (!dent_save_polls_data($pollsFile, $data)) {
                return null;
            }
            return $data['polls'][$pollId];
        });

        if (!$savedPoll) {
            http_response_code(500);
            echo json_encode(['success' => false, 'error' => 'فشل حفظ الاستطلاع على السيرفر'], JSON_UNESCAPED_UNICODE);
            exit;
        }

        echo json_encode([
            'success' => true,
            'message' => 'تم حفظ الاستطلاع بنجاح (' . ($status === 'testing' ? 'وضع التجربة' : 'منشور') . ')',
            'data' => $savedPoll
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // 2C. Admin Delete Poll
    if ($action === 'delete_poll') {
        $pass = dent_get_auth_pass($body);
        $pollId = trim((string)($body['id'] ?? ''));
        $authScope = dent_get_caller_auth_scope($pass);

        if (!$authScope) {
            http_response_code(403);
            echo json_encode(['success' => false, 'error' => 'صلاحية غير كافية لحذف الاستطلاع'], JSON_UNESCAPED_UNICODE);
            exit;
        }

        $result = dent_with_polls_lock($pollsFile, function() use ($pollsFile, $pollId, $authScope) {
            $data = dent_load_polls_data($pollsFile);
            if (!isset($data['polls'][$pollId])) {
                return ['code' => 404, 'payload' => ['success' => false, 'error' => 'الاستطلاع غير موجود']];
            }

            $poll = $data['polls'][$pollId];
            $pSpec = strtolower(trim((string)($poll['specialty'] ?? '')));
            $pYear = intval($poll['year'] ?? 0);
            if ($pSpec === 'pre-med' && $pYear === 0) { $pYear = 1; }
            $pSem = intval($poll['semester'] ?? 1);
            $pollContext = "{$pSpec}_{$pYear}_{$pSem}";
            if (!$authScope['is_master'] && !in_array('*', $authScope['allowed_contexts'], true) && !in_array($pollContext, $authScope['allowed_contexts'], true)) {
                return ['code' => 403, 'payload' => ['success' => false, 'error' => 'لا يمكنك حذف استطلاع تابع لدفعة أخرى']];
            }

            unset($data['polls'][$pollId]);
            if (!dent_save_polls_data($pollsFile, $data)) {
                return ['code' => 500, 'payload' => ['success' => false, 'error' => 'فشل حفظ التعديلات على السيرفر']];
            }
            return ['code' => 200, 'payload' => ['success' => true, 'message' => 'تم حذف الاستطلاع بنجاح']];
        });

        http_response_code($result['code']);
        echo json_encode($result['payload'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // 2D. Admin Toggle/Update Poll Status
    if ($action === 'set_poll_status') {
        $pass = dent_get_auth_pass($body);
        $pollId = trim((string)($body['id'] ?? ''));
        $newStatus = trim((string)($body['status'] ?? ''));
        $authScope = dent_get_caller_auth_scope($pass);

        if (!$authScope) {
            http_response_code(403);
            echo json_encode(['success' => false, 'error' => 'صلاحية غير كافية لتعديل حالة الاستطلاع'], JSON_UNESCAPED_UNICODE);
            exit;
        }

        if (!in_array($newStatus, ['testing', 'published', 'archived'], true)) {
            http_response_code(400);
            echo json_encode(['success' => false, 'error' => 'حالة غير صالحة'], JSON_UNESCAPED_UNICODE);
            exit;
        }

        $result = dent_with_polls_lock($pollsFile, function() use ($pollsFile, $pollId, $newStatus, $authScope) {
            $data = dent_load_polls_data($pollsFile);
            if (!isset($data['polls'][$pollId])) {
                return ['code' => 404, 'payload' => ['success' => false, 'error' => 'الاستطلاع غير موجود']];
            }

            $poll = $data['polls'][$pollId];
            $pSpec = strtolower(trim((string)($poll['specialty'] ?? '')));
            $pYear = intval($poll['year'] ?? 0);
            if ($pSpec === 'pre-med' && $pYear === 0) { $pYear = 1; }
            $pSem = intval($poll['semester'] ?? 1);
            $pollContext = "{$pSpec}_{$pYear}_{$pSem}";
            if (!$authScope['is_master'] && !in_array('*', $authScope['allowed_contexts'], true) && !in_array($pollContext, $authScope['allowed_contexts'], true)) {
                return ['code' => 403, 'payload' => ['success' => false, 'error' => 'لا يمكنك تعديل استطلاع تابع لدفعة أخرى']];
            }

            $data['polls'][$pollId]['status'] = $newStatus;
            if (isset($body['duration_hours'])) {
                $dh = (int)$body['duration_hours'];
                $data['polls'][$pollId]['expires_at'] = ($dh > 0) ? (time() + ($dh * 3600)) : 0;
            } elseif ($newStatus === 'published' && !empty($poll['expires_at']) && $poll['expires_at'] <= time()) {
                $data['polls'][$pollId]['expires_at'] = time() + (24 * 3600);
            }
            if (!dent_save_polls_data($pollsFile, $data)) {
                return ['code' => 500, 'payload' => ['success' => false, 'error' => 'فشل حفظ حالة الاستطلاع على السيرفر']];
            }
            return [
                'code' => 200,
                'payload' => [
                    'success' => true,
                    'message' => 'تم تغيير حالة الاستطلاع إلى ' . ($newStatus === 'published' ? 'منشور للطلاب' : ($newStatus === 'testing' ? 'وضع التجربة' : 'مؤرشف')),
                    'data' => $data['polls'][$pollId]
                ]
            ];
        });

        http_response_code($result['code']);
        echo json_encode($result['payload'], JSON_UNESCAPED_UNICODE);
        exit;
    }
}

http_response_code(400);
echo json_encode(['success' => false, 'error' => 'Invalid action or request'], JSON_UNESCAPED_UNICODE);
