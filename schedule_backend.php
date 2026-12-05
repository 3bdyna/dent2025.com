<?php
// schedule_backend.php
// New backend for the semester timeline schedule.
date_default_timezone_set('Asia/Riyadh');
require_once __DIR__ . '/dent2025_rbac.php';
require_once __DIR__ . '/history_helpers.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$has_auth = !empty($_GET['password']) || !empty($_POST['password']);
$is_nocache = !empty($_GET['nocache']) || !empty($_GET['_t']);

if ($method === 'GET' && !$has_auth && !$is_nocache) {
    header('Cache-Control: public, max-age=60, stale-while-revalidate=120');
} else {
    if (!defined('LSCACHE_NO_CACHE')) {
        define('LSCACHE_NO_CACHE', true);
    }
    header('Cache-Control: no-cache, no-store, must-revalidate, max-age=0');
}

$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if (in_array($origin, ['https://dent2025.com', 'https://www.dent2025.com'], true) || preg_match('/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/', $origin)) {
    header("Access-Control-Allow-Origin: $origin");
} else {
    header('Access-Control-Allow-Origin: https://dent2025.com');
}

header('Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'OPTIONS') {
    http_response_code(200);
    exit;
}

// Helper function to parse cohort context from a schedule ID
if (!function_exists('dent2025_parse_schedule_id')) {
    function dent2025_parse_schedule_id($id) {
        if (preg_match('/^([a-zA-Z-]+)_(?:y)?(\d+)_(?:s)?(\d+)$/', (string)$id, $m)) {
            $code = strtolower($m[1]);
            $specialty = match($code) {
                'dent', 'dentistry' => 'dentistry',
                'med', 'medicine' => 'medicine',
                'pre', 'pre-med' => 'pre-med',
                default => $m[1]
            };
            $parsedYear = intval($m[2]);
            if ($specialty === 'pre-med' && $parsedYear === 0) {
                $parsedYear = 1;
            }
            return [
                'specialty' => $specialty,
                'year' => $parsedYear,
                'semester' => intval($m[3])
            ];
        }
        return null;
    }
}

// Prune cohort (non-general) events that ended more than 1 week (7 days) ago
if (!function_exists('dent2025_prune_expired_cohort_events')) {
    function dent2025_prune_expired_cohort_events(&$events, $dataFile = null) {
        if (!is_array($events)) return false;
        $todayMid = strtotime('today 23:59:59');
        $changed = false;
        $filtered = [];
        foreach ($events as $ev) {
            $checkDate = !empty($ev['end_date']) ? $ev['end_date'] : ($ev['date'] ?? '');
            if ($checkDate) {
                $evTime = strtotime($checkDate . ' 23:59:59');
                if ($evTime && ($todayMid - $evTime) > (7 * 86400)) {
                    $changed = true;
                    continue; // drop non-general event that passed > 7 days
                }
            }
            $filtered[] = $ev;
        }
        if ($changed) {
            $events = array_values($filtered);
            if ($dataFile && file_exists($dataFile)) {
                if (function_exists('dent2025_safe_atomic_save_json')) {
                    dent2025_safe_atomic_save_json($dataFile, $events);
                } else {
                    @file_put_contents($dataFile, json_encode($events, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE), LOCK_EX);
                }
            }
        }
        return $changed;
    }
}

function dent2025_delete_schedule_event($deleteId, $dataFile, $globalFile, $password) {
    $deleted = false;
    if ($deleteId) {
        if (file_exists($dataFile)) {
            $data = json_decode(file_get_contents($dataFile), true) ?: [];
            $origCount = count($data);
            $data = array_values(array_filter($data, function($ev) use ($deleteId) {
                return ($ev['id'] ?? '') !== $deleteId;
            }));
            if (count($data) < $origCount) {
                if (!dent2025_safe_atomic_save_json($dataFile, $data)) {
                    http_response_code(500);
                    echo json_encode(['success' => false, 'message' => 'فشل حفظ التعديلات على السيرفر (تحقق من صلاحيات الملف).']);
                    exit;
                }
                $deleted = true;
            }
        }

        if (!$deleted && $dataFile !== $globalFile && file_exists($globalFile)) {
            if (dent2025_check_rbac_permission($password, 'global_events')) {
                $gData = json_decode(file_get_contents($globalFile), true) ?: [];
                $origCount = count($gData);
                $gData = array_values(array_filter($gData, function($ev) use ($deleteId) {
                    return ($ev['id'] ?? '') !== $deleteId;
                }));
                if (count($gData) < $origCount) {
                    if (!dent2025_safe_atomic_save_json($globalFile, $gData)) {
                        http_response_code(500);
                        echo json_encode(['success' => false, 'message' => 'فشل حفظ التعديلات على السيرفر (تحقق من صلاحيات الملف).']);
                        exit;
                    }
                    $deleted = true;
                }
            }
        }
    }
    
    if (!$deleted) {
        http_response_code(404);
        echo json_encode(['success' => false, 'message' => 'الحدث غير موجود (Event not found)']);
        exit;
    }

    $pass_info = function_exists('dent2025_get_passkey_info') ? dent2025_get_passkey_info($password, false) : null;
    if (function_exists('dent2025_record_audit_event')) {
        dent2025_record_audit_event('events', 'delete', 'حذف حدث من التقويم ID: ' . $deleteId, $pass_info['label'] ?? '');
    }

    echo json_encode(['success' => true, 'message' => 'Event deleted!']);
    exit;
}

$globalFile = __DIR__ . '/schedule_events.json';

// Get schedule_id (from GET or POST)
$scheduleId = '';
if ($method === 'GET') {
    $scheduleId = $_GET['schedule_id'] ?? '';
    // If empty or legacy 'global', default to primary cohort: dentistry_y3_s1
    if (empty($scheduleId) || $scheduleId === 'global') {
        $scheduleId = 'dentistry_y3_s1';
    }
} else {
    // For POST/DELETE, it will be in the JSON body
    $inputRaw = file_get_contents('php://input');
    $input = json_decode($inputRaw, true) ?: [];
    $scheduleId = $input['schedule_id'] ?? '';
}

// Clean schedule ID to prevent directory traversal
$scheduleId = preg_replace('/[^a-zA-Z0-9_-]/', '', $scheduleId);

$dataFile = $globalFile;
if (!empty($scheduleId) && $scheduleId !== 'global' && $scheduleId !== 'global_only') {
    $dataFile = __DIR__ . "/schedule_events_{$scheduleId}.json";
}

// Initialize if global doesn't exist
if (!file_exists($globalFile)) {
    file_put_contents($globalFile, json_encode([]), LOCK_EX);
}

// 1. GET: Fetch all events
if ($method === 'GET') {
    $globalData = json_decode(file_get_contents($globalFile), true);
    if (!is_array($globalData)) $globalData = [];
    
    // Tag global events
    foreach ($globalData as &$ev) {
        $ev['is_global'] = true;
        $ev['schedule_id'] = 'global';
    }
    unset($ev);

    $mergedData = [];

    if ($scheduleId === 'all') {
        $mergedData = $globalData;
        $files = glob(__DIR__ . '/schedule_events_*.json');
        foreach ($files as $file) {
            $basename = basename($file, '.json');
            $subScheduleId = str_replace('schedule_events_', '', $basename);
            if (empty($subScheduleId) || $subScheduleId === 'events' || $subScheduleId === 'backup') continue;
            
            $localData = json_decode(file_get_contents($file), true);
            if (is_array($localData)) {
                dent2025_prune_expired_cohort_events($localData, $file);
                $parsed = dent2025_parse_schedule_id($subScheduleId);
                $specialty = $parsed['specialty'] ?? null;
                $year = $parsed['year'] ?? null;
                $semester = $parsed['semester'] ?? null;

                foreach ($localData as $ev) {
                    $ev['is_global'] = false;
                    $ev['schedule_id'] = $subScheduleId;
                    if ($specialty !== null) $ev['specialty'] = $specialty;
                    if ($year !== null) $ev['year'] = $year;
                    if ($semester !== null) $ev['semester'] = $semester;
                    $mergedData[] = $ev;
                }
            }
        }
    } else {
        $mergedData = $globalData;

        if ($dataFile !== $globalFile && file_exists($dataFile)) {
            $localData = json_decode(file_get_contents($dataFile), true);
            if (is_array($localData)) {
                dent2025_prune_expired_cohort_events($localData, $dataFile);
                $parsed = dent2025_parse_schedule_id($scheduleId);
                $specialty = $parsed['specialty'] ?? null;
                $year = $parsed['year'] ?? null;
                $semester = $parsed['semester'] ?? null;

                foreach ($localData as $ev) {
                    $ev['is_global'] = false;
                    $ev['schedule_id'] = $scheduleId;
                    if ($specialty !== null) $ev['specialty'] = $specialty;
                    if ($year !== null) $ev['year'] = $year;
                    if ($semester !== null) $ev['semester'] = $semester;
                    $mergedData[] = $ev;
                }
            }
        }
    }
    
    // Sort events by date ascending
    usort($mergedData, function($a, $b) {
        return (strtotime($a['date'] ?? '') ?: 0) <=> (strtotime($b['date'] ?? '') ?: 0);
    });
    
    echo json_encode(['success' => true, 'data' => $mergedData]);
    exit;
}

// Only GET is permitted without auth. POST and DELETE need it.
if (!isset($input)) {
    $inputRaw = file_get_contents('php://input');
    $input = json_decode($inputRaw, true) ?: [];
}

if ($method === 'POST' || $method === 'DELETE') {
    $password = $input['password'] ?? '';
    // is_global = true ONLY if explicitly set to true AND no specific schedule_id is given,
    // OR if the schedule_id is literally 'global' or empty.
    // A non-empty, non-global schedule_id always means per-class, never global.
    $explicit_is_global = isset($input['is_global']) && $input['is_global'] === true;
    $is_global = ($explicit_is_global && (empty($scheduleId) || $scheduleId === 'global'))
                 || $scheduleId === 'global'
                 || empty($scheduleId);

    if ($is_global) {
        $dataFile = $globalFile;
        $is_auth = dent2025_check_rbac_permission($password, 'global_events');
    } else {
        $specialty = $input['specialty'] ?? null;
        $year = isset($input['year']) ? intval($input['year']) : null;
        $semester = isset($input['semester']) ? intval($input['semester']) : null;

        if ($specialty === null || $year === null || $semester === null) {
            $parsed = dent2025_parse_schedule_id($scheduleId);
            if ($parsed) {
                $specialty = $parsed['specialty'];
                $year = $parsed['year'];
                $semester = $parsed['semester'];
            }
        }
        if (strtolower(trim((string)$specialty)) === 'pre-med' && ($year === 0 || $year === 1)) {
            $year = 1;
        }

        $is_auth = dent2025_check_rbac_permission($password, 'semester_events', $specialty, $year, $semester) ||
                   dent2025_check_rbac_permission($password, 'global_events');
    }

    if (!$is_auth) {
        http_response_code(403);
        echo json_encode(['success' => false, 'message' => 'Unauthorized']);
        exit;
    }
}

// 2. POST: Add or Edit an event
if ($method === 'POST') {
    $data = file_exists($dataFile) ? json_decode(file_get_contents($dataFile), true) : [];
    if (!is_array($data)) $data = [];
    if ($dataFile !== $globalFile) {
        dent2025_prune_expired_cohort_events($data, $dataFile);
    }

    $id = $input['id'] ?? uniqid('evt_');
    $action = $input['action'] ?? 'add'; // 'add', 'edit', or 'delete'

    if ($action === 'delete') {
        dent2025_delete_schedule_event($input['id'] ?? '', $dataFile, $globalFile, $password);
    }

    $title = trim($input['title'] ?? '');
    $date = trim($input['date'] ?? '');
    $endDate = !empty($input['end_date']) ? trim($input['end_date']) : null;
    $hijri = trim($input['hijri'] ?? '');
    $type = !empty($input['type']) ? trim($input['type']) : 'other';
    $typeLabel = !empty($input['type_label']) ? trim($input['type_label']) : null;

    if (empty($title) || empty($date)) {
        http_response_code(400);
        echo json_encode(['success' => false, 'message' => 'العنوان وتاريخ البداية مطلوبان (Title and start date are required)']);
        exit;
    }
    if ($endDate !== null && $endDate < $date) {
        http_response_code(400);
        echo json_encode(['success' => false, 'message' => 'تاريخ النهاية يجب أن يكون بعد أو يساوي تاريخ البداية']);
        exit;
    }

    if ($action === 'edit') {
        $editId = trim($input['id'] ?? '');
        if (empty($editId)) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'معرّف الحدث مطلوب (Event ID is required)']);
            exit;
        }

        $origScheduleIdRaw = isset($input['original_schedule_id']) ? preg_replace('/[^a-zA-Z0-9_-]/', '', (string)$input['original_schedule_id']) : null;
        $origFile = $dataFile;
        if ($origScheduleIdRaw !== null) {
            if ($origScheduleIdRaw === '' || $origScheduleIdRaw === 'global' || $origScheduleIdRaw === 'global_only') {
                $origFile = $globalFile;
            } else {
                $origFile = __DIR__ . "/schedule_events_{$origScheduleIdRaw}.json";
            }
        }

        $found = false;
        $updatedEvent = null;

        if ($origFile !== $dataFile) {
            if ($origFile === $globalFile) {
                $hasOrigAuth = dent2025_check_rbac_permission($password, 'global_events');
            } else {
                $origParsed = dent2025_parse_schedule_id($origScheduleIdRaw);
                $hasOrigAuth = ($origParsed && dent2025_check_rbac_permission($password, 'semester_events', $origParsed['specialty'], $origParsed['year'], $origParsed['semester'])) ||
                               dent2025_check_rbac_permission($password, 'global_events');
            }
            if (!$hasOrigAuth) {
                http_response_code(403);
                echo json_encode(['success' => false, 'message' => 'Unauthorized to move event from original scope']);
                exit;
            }

            if (file_exists($origFile)) {
                $origData = json_decode(file_get_contents($origFile), true) ?: [];
                foreach ($origData as $k => $ev) {
                    if (($ev['id'] ?? '') === $editId) {
                        $found = true;
                        unset($origData[$k]);
                        break;
                    }
                }
                if ($found) {
                    $origData = array_values($origData);
                    if (!dent2025_safe_atomic_save_json($origFile, $origData)) {
                        http_response_code(500);
                        echo json_encode(['success' => false, 'message' => 'فشل حذف الحدث من النطاق السابق على السيرفر.']);
                        exit;
                    }

                    $updatedEvent = [
                        'id' => $editId,
                        'date' => $date,
                        'hijri' => $hijri,
                        'title' => $title,
                        'type' => $type,
                        'schedule_id' => $is_global ? 'global' : ($scheduleId ?: 'global'),
                        'is_global' => $is_global
                    ];
                    if ($typeLabel !== null) {
                        $updatedEvent['type_label'] = $typeLabel;
                    }
                    if ($endDate !== null) {
                        $updatedEvent['end_date'] = $endDate;
                    }
                    if (!$is_global) {
                        $updatedEvent['specialty'] = $specialty ?? ($input['specialty'] ?? null);
                        $updatedEvent['year'] = isset($year) ? $year : (isset($input['year']) ? intval($input['year']) : null);
                        $updatedEvent['semester'] = isset($semester) ? $semester : (isset($input['semester']) ? intval($input['semester']) : null);
                    }

                    $destData = file_exists($dataFile) ? (json_decode(file_get_contents($dataFile), true) ?: []) : [];
                    $destData = array_values(array_filter($destData, function($ev) use ($editId) {
                        return ($ev['id'] ?? '') !== $editId;
                    }));
                    $destData[] = $updatedEvent;
                    if (!dent2025_safe_atomic_save_json($dataFile, $destData)) {
                        http_response_code(500);
                        echo json_encode(['success' => false, 'message' => 'فشل حفظ الحدث في النطاق الجديد على السيرفر.']);
                        exit;
                    }
                }
            }
        }

        if (!$found && file_exists($dataFile)) {
            $data = json_decode(file_get_contents($dataFile), true) ?: [];
            foreach ($data as $key => $ev) {
                if (($ev['id'] ?? '') === $editId) {
                    $evIsGlobal = !empty($ev['is_global']) || ($dataFile === $globalFile);
                    $updatedEvent = [
                        'id' => $editId,
                        'date' => $date,
                        'hijri' => $hijri,
                        'title' => $title,
                        'type' => $type
                    ];
                    if ($typeLabel !== null) {
                        $updatedEvent['type_label'] = $typeLabel;
                    } elseif (isset($ev['type_label'])) {
                        $updatedEvent['type_label'] = $ev['type_label'];
                    }
                    if ($endDate !== null) {
                        $updatedEvent['end_date'] = $endDate;
                    }
                    if (!$evIsGlobal) {
                        $updatedEvent['schedule_id'] = $ev['schedule_id'] ?? ($scheduleId ?: 'global');
                        $updatedEvent['is_global'] = false;
                        $updatedEvent['specialty'] = $ev['specialty'] ?? ($specialty ?? ($input['specialty'] ?? null));
                        $updatedEvent['year'] = $ev['year'] ?? (isset($year) ? $year : (isset($input['year']) ? intval($input['year']) : null));
                        $updatedEvent['semester'] = $ev['semester'] ?? (isset($semester) ? $semester : (isset($input['semester']) ? intval($input['semester']) : null));
                    } else {
                        $updatedEvent['schedule_id'] = 'global';
                        $updatedEvent['is_global'] = true;
                    }
                    $data[$key] = $updatedEvent;
                    $found = true;
                    break;
                }
            }
            if ($found) {
                if (!dent2025_safe_atomic_save_json($dataFile, $data)) {
                    http_response_code(500);
                    echo json_encode(['success' => false, 'message' => 'فشل حفظ التعديلات على السيرفر (تحقق من صلاحيات الملف).']);
                    exit;
                }
            }
        }

        // Fallback: If not found in dataFile and dataFile is not globalFile, check globalFile
        if (!$found && $dataFile !== $globalFile && file_exists($globalFile)) {
            if (dent2025_check_rbac_permission($password, 'global_events')) {
                $gData = json_decode(file_get_contents($globalFile), true) ?: [];
                foreach ($gData as $key => $ev) {
                    if (($ev['id'] ?? '') === $editId) {
                        $updatedEvent = [
                            'id' => $editId,
                            'date' => $date,
                            'hijri' => $hijri,
                            'title' => $title,
                            'type' => $type
                        ];
                        if ($typeLabel !== null) {
                            $updatedEvent['type_label'] = $typeLabel;
                        } elseif (isset($ev['type_label'])) {
                            $updatedEvent['type_label'] = $ev['type_label'];
                        }
                        if ($endDate !== null) {
                            $updatedEvent['end_date'] = $endDate;
                        }
                        $updatedEvent['schedule_id'] = 'global';
                        $updatedEvent['is_global'] = true;
                        $gData[$key] = $updatedEvent;
                        $found = true;
                        break;
                    }
                }
                if ($found) {
                    if (!dent2025_safe_atomic_save_json($globalFile, $gData)) {
                        http_response_code(500);
                        echo json_encode(['success' => false, 'message' => 'فشل حفظ التعديلات على السيرفر (تحقق من صلاحيات الملف).']);
                        exit;
                    }
                }
            }
        }

        if (!$found) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'الحدث غير موجود (Event not found)']);
            exit;
        }

        $pass_info = function_exists('dent2025_get_passkey_info') ? dent2025_get_passkey_info($password, false) : null;
        if (function_exists('dent2025_record_audit_event')) {
            dent2025_record_audit_event('events', 'edit', 'تعديل حدث بالتقويم: ' . $title, $pass_info['label'] ?? '', null, $updatedEvent ?? null);
        }
        echo json_encode(['success' => true, 'message' => 'تم تعديل الحدث بنجاح!']);
        exit;
    }

    $newEvent = [
        'id' => $id,
        'date' => $date,
        'hijri' => $hijri,
        'title' => $title,
        'type' => $type,
        'schedule_id' => $is_global ? 'global' : ($scheduleId ?: 'global'),
        'is_global' => $is_global
    ];
    if ($typeLabel !== null) {
        $newEvent['type_label'] = $typeLabel;
    }
    if ($endDate !== null) {
        $newEvent['end_date'] = $endDate;
    }
    if (!$is_global) {
        $newEvent['specialty'] = $specialty ?? ($input['specialty'] ?? null);
        $newEvent['year'] = isset($year) ? $year : (isset($input['year']) ? intval($input['year']) : null);
        $newEvent['semester'] = isset($semester) ? $semester : (isset($input['semester']) ? intval($input['semester']) : null);
    }

    $data[] = $newEvent;

    if (!dent2025_safe_atomic_save_json($dataFile, $data)) {
        http_response_code(500);
        echo json_encode(['success' => false, 'message' => 'فشل حفظ الحدث على السيرفر (تحقق من صلاحيات الملف).']);
        exit;
    }
    $pass_info = function_exists('dent2025_get_passkey_info') ? dent2025_get_passkey_info($password) : null;
    if (function_exists('dent2025_record_audit_event')) {
        dent2025_record_audit_event('events', 'add', 'إضافة حدث جديد بالتقويم: ' . $title, $pass_info['label'] ?? '', null, $newEvent);
    }
    echo json_encode(['success' => true, 'message' => 'تمت إضافة الحدث بنجاح!']);
    exit;
}

// 3. DELETE: Remove an event
if ($method === 'DELETE') {
    dent2025_delete_schedule_event($input['id'] ?? '', $dataFile, $globalFile, $password);
}
?>
