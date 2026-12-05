<?php
define('LSCACHE_NO_CACHE', true);
header('Content-Type: text/plain; charset=UTF-8');
header('Cache-Control: no-cache, must-revalidate, max-age=0');

// Shared purge token. An authenticated admin passkey (from the RBAC store) is
// required; without it, this endpoint refuses to purge the site cache (anti-DoS).
// Accepts POST 'token' or X-Dent-Token header (never GET query params, which leak to logs).
require_once __DIR__ . '/dent2025_rbac.php';
$token = $_SERVER['HTTP_X_DENT_TOKEN'] ?? ($_POST['token'] ?? '');
$auth_ok = false;
if (php_sapi_name() === 'cli') {
    $auth_ok = true;
} else {
    if (function_exists('dent2025_is_ip_locked_out') && dent2025_is_ip_locked_out()) {
        http_response_code(429);
        echo "Too Many Requests: temporarily locked out.\n";
        exit;
    }
    if ($token !== '') {
        $info = dent2025_get_passkey_info($token);
        $auth_ok = ($info !== null);
    }
}
if (!$auth_ok) {
    http_response_code(403);
    echo "Unauthorized: a valid admin token is required to purge the cache.\n";
    exit;
}

$dir = dirname(__FILE__);
$wp_load = $dir . '/wp-load.php';
if (!file_exists($wp_load)) {
    $wp_load = dirname($dir) . '/wp-load.php';
}

if (file_exists($wp_load)) {
    require_once $wp_load;
    if (function_exists('do_action')) {
        do_action('litespeed_purge_all');
        echo "LiteSpeed cache purged successfully!\n";
    }
    global $wpdb;
    if ($wpdb) {
        $wpdb->query("DELETE FROM {$wpdb->options} WHERE option_name LIKE '\_transient\_dent2025\_%'");
        echo "Dent2025 transients purged successfully!\n";
    }
} else {
    echo "wp-load.php not found.\n";
}

$dfolder_cache_dir = __DIR__ . '/backend/gemini_keys_data/text_cache';
if (is_dir($dfolder_cache_dir)) {
    $dfiles = glob($dfolder_cache_dir . '/dfolder_*.json');
    if ($dfiles) {
        $del = 0;
        foreach ($dfiles as $df) {
            if (@unlink($df)) $del++;
        }
        echo "Purged $del Google Drive folder manifests from cache!\n";
    }
}

// Clear Nginx FastCGI page cache if configured and writable
$nginx_cache_dir = '/var/cache/nginx/dent2025';
if (is_dir($nginx_cache_dir)) {
    $purged_nginx = 0;
    try {
        $it = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($nginx_cache_dir, FilesystemIterator::SKIP_DOTS),
            RecursiveIteratorIterator::CHILD_FIRST
        );
        foreach ($it as $entry) {
            if ($entry->isFile()) {
                if (@unlink($entry->getPathname())) $purged_nginx++;
            }
        }
        echo "Purged $purged_nginx Nginx FastCGI page cache entries!\n";
    } catch (Exception $e) {
        // Non-fatal if cache directory is owned by another user
    }
}

