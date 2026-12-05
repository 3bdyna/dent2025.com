<?php
/**
 * Plugin Name: Dent2025 Component Loader
 * Plugin URI: https://dent2025.com
 * Description: Dynamic server component loader for Dent2025 Academic Portal. Loads frontend HTML, JS, and CSS components directly from server files with automatic cache-busting.
 * Version: 1.0.0
 * Author: Dent2025
 */

if (!defined('ABSPATH')) {
    exit; // Exit if accessed directly
}

function dent2025_load_component_shortcode($atts) {
    $atts = shortcode_atts([
        'file' => '',
        'type' => '' // optional manual override: js, css, html
    ], $atts, 'dent_component');

    $file = trim($atts['file']);
    if (empty($file)) {
        return '<!-- Dent2025 Loader: No file specified -->';
    }

    // Strict sanitization against directory traversal
    $safe_file = basename($file);
    $safe_file = preg_replace('/[^a-zA-Z0-9_.-]/', '', $safe_file);

    if (empty($safe_file)) {
        return '<!-- Dent2025 Loader: Invalid filename -->';
    }

    $components_dir = ABSPATH . 'frontend_components/';
    $file_path = $components_dir . $safe_file;

    if (!file_exists($file_path)) {
        return "<!-- Dent2025 Loader: Component file not found ({$safe_file}) -->";
    }

    $ext = strtolower(pathinfo($safe_file, PATHINFO_EXTENSION));
    $mtime = filemtime($file_path);
    $override_type = strtolower($atts['type']);

    // Handle standalone JavaScript file
    if ($override_type === 'js' || $ext === 'js') {
        return sprintf(
            '<script defer src="/frontend_components/%s?v=%d"></script>',
            esc_attr($safe_file),
            $mtime
        );
    }

    // Handle standalone CSS file
    if ($override_type === 'css' || $ext === 'css') {
        return sprintf(
            '<link rel="stylesheet" href="/frontend_components/%s?v=%d">',
            esc_attr($safe_file),
            $mtime
        );
    }

    // For HTML, TXT, or composite template components
    $content = file_get_contents($file_path);
    if ($content === false) {
        return "<!-- Dent2025 Loader: Failed to read file ({$safe_file}) -->";
    }

    if ($safe_file === 'study_timer_banner_widget.html') {
        $GLOBALS['dent2025_timer_rendered'] = true;
        $timer_js = $components_dir . 'study_timer.js';
        $js_mtime = file_exists($timer_js) ? filemtime($timer_js) : $mtime;
        $content = str_replace("'/frontend_components/study_timer.js'", "'/frontend_components/study_timer.js?v=" . $js_mtime . "'", $content);
    } elseif ($safe_file === 'admin_controls_main.html' || $safe_file === 'admin_controls.html') {
        $pin_js = $components_dir . 'dent_pin_modal.js';
        $pin_mtime = file_exists($pin_js) ? filemtime($pin_js) : $mtime;
        $content = str_replace("'/frontend_components/dent_pin_modal.js'", "'/frontend_components/dent_pin_modal.js?v=" . $pin_mtime . "'", $content);
    } elseif ($safe_file === 'calendar_tomorrow_alert.html') {
        $content = dent2025_prerender_tomorrow_alert($content);
    }

    // Strip legacy PHP snippet wrapper tags if any exist in the source file
    $content = preg_replace('/<\?php\s*add_action.*?\?>/s', '', $content);
    $content = preg_replace('/<\?php\s*\};\s*\?>/s', '', $content);

    // Automatically append ?v={filemtime} to any embedded <script src="...">, <link href="...">, or <img src="..."> tags inside HTML blocks
    $content = preg_replace_callback(
        '/(src|href)=["\']([^"\']+\.(js|css|webp|png|jpg|jpeg|gif|svg))["\']/i',
        function ($matches) use ($mtime) {
            $attr = $matches[1];
            $url = $matches[2];
            $tag_mtime = $mtime;
            
            // If the embedded file exists locally, use its actual disk mtime
            $asset_path = '';
            if (strpos($url, '/frontend_components/') !== false) {
                $rel = preg_replace('#^.*?/frontend_components/#', '', $url);
                $rel = preg_replace('/[^a-zA-Z0-9_.\/-]/', '', $rel);
                $asset_path = ABSPATH . 'frontend_components/' . $rel;
            } elseif (strpos($url, 'http') === false && !preg_match('#^//#', $url)) {
                $rel = ltrim(preg_replace('/[^a-zA-Z0-9_.\/-]/', '', $url), '/');
                $asset_path = ABSPATH . $rel;
            }
            if (!empty($asset_path) && file_exists($asset_path)) {
                $tag_mtime = filemtime($asset_path) ?: $mtime;
            }

            if (strpos($url, '?') === false) {
                $url .= '?v=' . $tag_mtime;
            }
            return sprintf('%s="%s"', $attr, $url);
        },
        $content
    );

    // Defeat WordPress wpautop by collapsing whitespace/newlines inside <style> blocks
    $content = preg_replace_callback('/<style\b[^>]*>(.*?)<\/style>/is', function($matches) {
        $css = preg_replace('/\s+/', ' ', $matches[1]);
        return '<style>' . trim($css) . '</style>';
    }, $content);

    // Server-side pre-render chapters list & poll flag AFTER asset cache-busting (eliminates CLS & slashes LCP on Page 940)
    if ($safe_file === 'chapters_dynamic.html') {
        $content = dent2025_prerender_chapters_box($content);
    }

    return $content;
}

add_shortcode('dent_component', 'dent2025_load_component_shortcode');

// Universal shortcode for inline polls [dent_poll] anywhere on site
add_shortcode('dent_poll', function($atts) {
    return dent2025_load_component_shortcode(['file' => 'poll_widget.html']);
});

// Filter the_content to remove any <p> or <br> wrappers inserted around <style> and <script> tags
// and deprioritize below-LCP homepage card images on mobile
add_filter('the_content', function($content) {
    $content = preg_replace('/<p>\s*(<style\b[^>]*>.*?<\/style>)\s*<\/p>/is', '$1', $content);
    $content = preg_replace('/<p>\s*(<script\b[^>]*>.*?<\/script>)\s*<\/p>/is', '$1', $content);
    $content = preg_replace('/<br\s*\/?>\s*(<style\b[^>]*>.*?<\/style>)/is', '$1', $content);
    if (function_exists('is_front_page') && is_front_page()) {
        // Deprioritize below-LCP homepage card images on mobile
        $content = preg_replace_callback('/<img\b[^>]*class=["\'][^"\']*wp-image-(553|942)[^"\']*["\'][^>]*>/i', function($m) {
            $tag = $m[0];
            if (stripos($tag, 'fetchpriority=') === false) {
                $tag = preg_replace('/<img\b/i', '<img fetchpriority="low"', $tag, 1);
            }
            if ($m[1] === '942' && stripos($tag, 'loading=') === false) {
                $tag = preg_replace('/<img\b/i', '<img loading="lazy"', $tag, 1);
            }
            return $tag;
        }, $content);

        // Remove empty heading block left over from Extendify template (Accessibility)
        $content = preg_replace('/<h2\b[^>]*class=["\'][^"\']*ext-aspect-landscape[^"\']*["\'][^>]*>\s*<\/h2>/i', '', $content);

        // Add distinct accessible labels to identical "أذهب" CTA buttons while preserving visible text
        $cta_labels = [
            '/calendar' => 'أذهب إلى التقويم الدراسي',
            '/courses' => 'أذهب إلى المقررات والاختبارات',
            '/schedule' => 'أذهب إلى الجدول الدراسي',
            '%d8%a7%d9%84%d8%aa%d9%82%d9%88%d9%8a%d9%85-%d8%a7%d9%84%d8%af%d8%b1%d8%a7%d8%b3%d9%8a' => 'أذهب إلى التقويم الدراسي',
            '%d8%a7%d9%84%d9%85%d9%82%d8%b1%d8%b1%d8%a7%d8%aa-%d9%88%d8%a7%d9%84%d8%a7%d8%ae%d8%aa%d8%a8%d8%a7%d8%b1%d8%a7%d8%aa' => 'أذهب إلى المقررات والاختبارات',
            '%d8%ac%d8%af%d9%88%d9%84-%d8%a7%d9%84%d8%af%d8%b1%d8%a7%d8%b3%d9%8a' => 'أذهب إلى الجدول الدراسي',
        ];
        $content = preg_replace_callback('/<a\b([^>]*wp-block-button__link[^>]*)>(\s*أذهب\s*)<\/a>/iu', function($m) use ($cta_labels) {
            $attrs = $m[1];
            if (stripos($attrs, 'aria-label=') !== false) return $m[0];
            $lower = strtolower($attrs);
            foreach ($cta_labels as $slug => $label) {
                if (strpos($lower, $slug) !== false) {
                    return '<a' . $attrs . ' aria-label="' . esc_attr($label) . '">' . $m[2] . '</a>';
                }
            }
            return $m[0];
        }, $content);

        // Server-side pre-render default announcements box when in single-cohort mode (eliminates CLS)
        $content = dent2025_prerender_announcements_box($content);
    }
    return $content;
}, 999);

// Server-side pre-render of announcements box for default cohort when multi-specialty mode is OFF (eliminates CLS)
function dent2025_prerender_announcements_box($content) {
    if ((bool) get_option('dent2025_multi_specialty_mode', true)) {
        return $content;
    }
    if (strpos($content, 'id="dynamic-announcements-container"') === false) {
        return $content;
    }
    $ann_file = ABSPATH . 'announcements_data/announcements_dentistry_3_1.json';
    $data = [];
    if (file_exists($ann_file)) {
        $decoded = json_decode((string) @file_get_contents($ann_file), true);
        if (is_array($decoded)) $data = $decoded;
    }
    $raw_html = isset($data['content']) && is_string($data['content']) ? trim($data['content']) : '';
    $has_actual = ($raw_html !== '' && $raw_html !== '<p></p>' && $raw_html !== '<br>');
    $display_html = $has_actual ? $raw_html : 'لا يوجد إعلانات حالياً.';

    $time_badge = '';
    if ($has_actual && !empty($data['last_updated'])) {
        $ts = (int) $data['last_updated'];
        $diff = max(0, time() - $ts);
        $days = (int) floor($diff / 86400);
        if ($days === 0) {
            $hrs = (int) floor($diff / 3600);
            if ($hrs === 0) {
                $mins = (int) floor($diff / 60);
                $ago = ($mins <= 1) ? 'الآن' : 'منذ ' . $mins . ' دقيقة';
            } elseif ($hrs === 1) {
                $ago = 'منذ ساعة';
            } elseif ($hrs === 2) {
                $ago = 'منذ ساعتين';
            } elseif ($hrs <= 10) {
                $ago = 'منذ ' . $hrs . ' ساعات';
            } else {
                $ago = 'منذ ' . $hrs . ' ساعة';
            }
        } elseif ($days === 1) {
            $ago = 'منذ يوم';
        } elseif ($days === 2) {
            $ago = 'منذ يومين';
        } elseif ($days <= 10) {
            $ago = 'منذ ' . $days . ' أيام';
        } else {
            $ago = 'منذ ' . $days . ' يوم';
        }
        $time_badge = '<span class="dent-ann-time-badge">' . esc_html($ago) . '</span>';
    }

    $ssr_style = '<style id="dent-announcements-styles">'
        . '.dent-announcements-simple{background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.05);border-radius:14px;padding:16px 20px 14px 20px;margin-top:24px;margin-bottom:25px;direction:rtl;font-family:\'Outfit\',\'Noto Kufi Arabic\',sans-serif;position:relative;}'
        . '@media (max-width:768px){.dent-announcements-simple{margin-top:18px;margin-bottom:20px;}}'
        . '.dent-ann-content{font-size:1rem;line-height:1.6;color:var(--dent-text-primary,#cbd5e1);}'
        . '.dent-ann-content p{margin-top:0;margin-bottom:6px;}'
        . '.dent-ann-content p:last-child,.dent-ann-content ul:last-child,.dent-ann-content ol:last-child,.dent-ann-content>*:last-child{margin-bottom:0!important;}'
        . '.dent-ann-content p:empty,.dent-ann-content br:last-child{display:none;}'
        . '.dent-ann-content[contenteditable="true"]{background:var(--dent-bg-card-subtle,rgba(0,0,0,0.3));border:1px dashed var(--dent-border-hover,rgba(255,255,255,0.3));padding:15px;border-radius:8px;outline:none;min-height:40px;}'
        . '.dent-ann-toolbar{display:none;gap:8px;margin-bottom:15px;border-bottom:1px solid var(--dent-border-subtle,rgba(255,255,255,0.1));padding-bottom:10px;}'
        . '.dent-toolbar-btn{background:var(--dent-bg-pill,rgba(255,255,255,0.05));border:1px solid var(--dent-border-card,rgba(255,255,255,0.1));color:var(--dent-text-secondary,#d4d4d8);padding:5px 10px;border-radius:6px;font-size:0.9rem;cursor:pointer;transition:all 0.2s;font-family:inherit;font-weight:bold;}'
        . '.dent-toolbar-btn:hover{background:var(--dent-bg-pill-hover,rgba(255,255,255,0.15));}'
        . '.dent-ann-top-left{position:absolute;top:15px;left:15px;display:flex;align-items:center;gap:8px;z-index:10;}'
        . '.dent-ann-time-badge{background:var(--dent-bg-pill,rgba(255,255,255,0.04));border:1px solid var(--dent-border-subtle,rgba(255,255,255,0.08));color:var(--dent-text-secondary,#a1a1aa);padding:3px 8px;border-radius:6px;font-size:0.75rem;font-weight:500;user-select:none;display:inline-flex;align-items:center;gap:4px;}'
        . '.dent-ann-edit-btn{background:var(--dent-bg-pill,rgba(255,255,255,0.05));border:1px solid var(--dent-border-card,rgba(255,255,255,0.1));color:var(--dent-text-secondary,#d4d4d8);padding:4px 10px;border-radius:6px;font-size:0.75rem;cursor:pointer;transition:all 0.2s;font-family:inherit;}'
        . '.dent-ann-edit-btn:hover{background:var(--dent-bg-pill-hover,rgba(255,255,255,0.1));}'
        . '.dent-ann-save-btn{background:#262626;border:1px solid rgba(255,255,255,0.2);color:var(--dent-text-light,#ffffff);padding:4px 10px;border-radius:6px;font-size:0.75rem;font-weight:600;cursor:pointer;display:none;font-family:inherit;}'
        . '</style>';

    $box = $ssr_style
        . '<div id="dynamic-announcements-container" data-ssr-cohort="dentistry_3_1">'
        . '<div class="dent-announcements-simple">'
        . '<div class="dent-ann-top-left">' . $time_badge . '</div>'
        . '<div id="dent-ann-display" class="dent-ann-content">' . $display_html . '</div>'
        . '</div></div>';

    return preg_replace('/<div\s+id="dynamic-announcements-container"\s*><\/div>/i', $box, $content, 1);
}

// Server-side check for any active published poll for a cohort (avoids unnecessary poll_widget.html + polls_api.php fetches)
function dent2025_has_active_published_poll($specialty = 'dentistry', $year = 3, $semester = 1) {
    $polls_file = ABSPATH . 'polls_data/polls.json';
    if (!file_exists($polls_file)) return false;
    $decoded = json_decode((string) @file_get_contents($polls_file), true);
    if (!is_array($decoded) || empty($decoded['polls']) || !is_array($decoded['polls'])) return false;
    $now = time();
    foreach ($decoded['polls'] as $poll) {
        if (!is_array($poll)) continue;
        $status = $poll['status'] ?? 'published';
        if ($status !== 'published') continue;
        if (!empty($poll['expires_at']) && (int) $poll['expires_at'] > 0 && $now > (int) $poll['expires_at']) continue;
        $p_spec = strtolower((string) ($poll['specialty'] ?? ''));
        $p_year = (int) ($poll['year'] ?? 0);
        $p_sem  = (int) ($poll['semester'] ?? 0);
        if ($p_spec !== '' && $p_spec !== 'all' && $p_spec !== strtolower($specialty)) continue;
        if ($p_year > 0 && $p_year !== (int) $year) continue;
        if ($p_sem > 0 && $p_sem !== (int) $semester) continue;
        return true;
    }
    return false;
}

// Helper: render subject helpful links identically to dashboard.js generateLinksHtml()
function dent2025_ssr_render_links_html($links) {
    if (!is_array($links) || empty($links)) {
        return '<div style="color: #64748b; font-size: 0.78rem; padding: 4px 0;">لا توجد روابط مساعدة مضافة بعد.</div>';
    }
    $is_special = function($l) {
        $u = strtolower((string) ($l['url'] ?? ''));
        $t = (string) ($l['title'] ?? '');
        return strpos($u, '1wnc1sfs4cik9jwyqqok67thsvqcodliu') !== false
            || strpos($t, '⭐') !== false
            || strpos($t, 'الدليل والمراجع الشاملة') !== false;
    };
    $is_telegram = function($l) {
        $u = strtolower((string) ($l['url'] ?? ''));
        $t = strtolower((string) ($l['title'] ?? ''));
        return (($l['type'] ?? '') === 'telegram')
            || strpos($u, 't.me') !== false
            || strpos($u, 'telegram') !== false
            || strpos($t, 'تيليجرام') !== false
            || strpos($t, 'telegram') !== false;
    };
    $sorted = array_values($links);
    usort($sorted, function($a, $b) use ($is_special) {
        $sa = $is_special($a) ? 1 : 0;
        $sb = $is_special($b) ? 1 : 0;
        return $sb - $sa;
    });

    $html = '<div class="dent-links-grid">';
    foreach ($sorted as $link) {
        if (!is_array($link)) continue;
        $color = '#d4d4d8';
        $bg = 'rgba(255, 255, 255, 0.08)';
        $card_pad = '7px 12px';
        $font_size = '0.8rem';
        $icon_size = '22px';
        $special = $is_special($link);
        $telegram = $is_telegram($link);
        $type = (string) ($link['type'] ?? '');

        if ($special) {
            $icon = '<svg viewBox="0 0 24 24" fill="currentColor" style="width:13px;height:13px;"><path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>';
            $color = '#e2e8f0';
            $bg = 'rgba(255, 255, 255, 0.1)';
        } elseif ($telegram) {
            $icon = '<svg viewBox="0 0 24 24" fill="currentColor" style="width:12px;height:12px;"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.2.2 0 00-.05-.18c-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.75-.55 2.92-1.27 4.86-2.11 5.83-2.52 2.77-1.18 3.35-1.38 3.73-1.39.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .38z"/></svg>';
            $color = '#38bdf8';
            $bg = 'rgba(56, 189, 248, 0.12)';
            $card_pad = '5px 10px';
            $font_size = '0.76rem';
            $icon_size = '20px';
        } elseif ($type === 'youtube') {
            $icon = '<svg viewBox="0 0 24 24" fill="currentColor" style="width:13px;height:13px;"><path d="M19.615 3.184c-3.604-.246-11.631-.245-15.23 0-3.897.266-4.356 2.62-4.385 8.816.029 6.185.484 8.549 4.385 8.816 3.6.245 11.626.246 15.23 0 3.897-.266 4.356-2.62 4.385-8.816zm-10.615 12.816v-8l8 3.993-8 4.007z"/></svg>';
            $color = '#ef4444';
            $bg = 'rgba(239, 68, 68, 0.12)';
        } elseif ($type === 'drive') {
            $icon = '<svg viewBox="0 0 24 24" fill="currentColor" style="width:13px;height:13px;"><path d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM19 18H6c-2.21 0-4-1.79-4-4 0-2.05 1.53-3.76 3.56-3.97l1.07-.11.5-.95C8.08 7.14 9.94 6 12 6c2.62 0 4.88 1.86 5.39 4.43l.3 1.5 1.53.11c1.56.1 2.78 1.41 2.78 2.96 0 1.65-1.35 3-3 3z"/></svg>';
            $color = '#ffffff';
            $bg = 'rgba(255, 255, 255, 0.08)';
        } else {
            $icon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:13px;height:13px;"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg>';
            $color = '#34d399';
            $bg = 'rgba(16, 185, 129, 0.12)';
        }

        $raw_url = trim((string) ($link['url'] ?? ''));
        $safe_url = preg_match('#^https?://#i', $raw_url) ? esc_url($raw_url) : '#';
        $display_title = (string) ($link['title'] ?? '');
        if ($special) {
            $display_title = preg_replace('/^⭐\s*/u', '', $display_title);
        }
        $display_title = trim((string) preg_replace('/\s*\([A-Za-z0-9\s&,.\'\-_\/]+\)\s*$/', '', $display_title));
        $fw = $special ? '600' : '500';
        $esc_title = esc_html($display_title);

        $html .= '<div class="dent-link-card" style="padding: ' . $card_pad . ';">'
            . '<a href="' . $safe_url . '" target="_blank" rel="noopener" class="dent-link-anchor">'
            . '<span class="dent-link-icon-badge" style="background: ' . $bg . '; color: ' . $color . '; width: ' . $icon_size . '; height: ' . $icon_size . '; min-width: ' . $icon_size . ';">' . $icon . '</span>'
            . '<span class="dent-link-title-text" style="font-size: ' . $font_size . '; font-weight: ' . $fw . ';" title="' . esc_attr($display_title) . '">' . $esc_title . '</span>'
            . '</a></div>';
    }
    $html .= '</div>';
    return $html;
}

// Server-side pre-render of subjects & chapters cards for default cohort when multi-specialty mode is OFF (eliminates 0.67 CLS & cuts LCP ~4s)
function dent2025_prerender_chapters_box($content) {
    $has_poll = dent2025_has_active_published_poll('dentistry', 3, 1) ? '1' : '0';
    $content = str_replace(
        '<div id="dent-poll-widget-slot"></div>',
        '<div id="dent-poll-widget-slot" data-has-poll="' . $has_poll . '"></div>',
        $content
    );

    if ((bool) get_option('dent2025_multi_specialty_mode', true)) {
        return $content;
    }
    if (strpos($content, 'id="dynamic-chapters-container"') === false) {
        return $content;
    }

    $specialty = 'dentistry';
    $year = 3;
    $semester = 1;
    $transient_key = "dent2025_data_{$specialty}_{$year}_{$semester}";
    $subjects = get_transient($transient_key);

    if (false === $subjects || !is_array($subjects)) {
        $subjects = [];
        try {
            if (!function_exists('dent2025_db') && file_exists(ABSPATH . 'history_helpers.php')) {
                require_once ABSPATH . 'history_helpers.php';
            }
            if (function_exists('dent2025_db')) {
                $ctx = dent2025_db();
                if (is_array($ctx) && !empty($ctx['db'])) {
                    $db = $ctx['db'];
                    $table_subs = $ctx['table_subs'];
                    $table_links = $ctx['table_links'];
                    $query = $db->prepare("SELECT * FROM {$table_subs} WHERE specialty = %s AND year = %d AND semester = %d ORDER BY created_at ASC", $specialty, $year, $semester);
                    $rows = $db->get_results($query, ARRAY_A);
                    if (is_array($rows) && count($rows) > 0) {
                        $subject_ids = array_column($rows, 'id');
                        $placeholders = implode(',', array_fill(0, count($subject_ids), '%d'));
                        $links_query = $db->prepare("SELECT * FROM {$table_links} WHERE subject_id IN ($placeholders) ORDER BY created_at DESC", ...$subject_ids);
                        $all_links = $db->get_results($links_query, ARRAY_A);
                        $links_by_sub = [];
                        if (is_array($all_links)) {
                            foreach ($all_links as $l) {
                                $links_by_sub[$l['subject_id']][] = $l;
                            }
                        }
                        foreach ($rows as &$sub) {
                            $sub['links'] = $links_by_sub[$sub['id']] ?? [];
                        }
                        unset($sub);
                        $subjects = $rows;
                    }
                    set_transient($transient_key, $subjects, 12 * HOUR_IN_SECONDS);
                }
            }
        } catch (Exception $e) {
            return $content;
        }
    }

    if (empty($subjects)) {
        return $content;
    }

    $inner = '<div class="dent-section-header">'
        . '<h2 class="dent-section-title">المواد الدراسية</h2>'
        . '<p class="dent-section-subtitle">اختر المادة للوصول الفوري إلى الشابترات والمحاضرات والمصادر الإضافية</p>'
        . '</div>'
        . '<div class="dent-chapters-wrapper">';

    foreach ($subjects as $sub) {
        if (!is_array($sub)) continue;
        $sub_id = (int) ($sub['id'] ?? 0);
        $sub_name = esc_html((string) ($sub['name'] ?? ''));
        $sub_name_attr = esc_attr((string) ($sub['name'] ?? ''));
        $info_html = '';
        if (!empty($sub['hours'])) {
            $info_html .= '<div class="dent-info-item"><span class="dent-info-label">الساعات:</span><span class="dent-info-value" dir="auto">' . esc_html((string) $sub['hours']) . '</span></div>';
        }
        if (!empty($sub['marks'])) {
            $info_html .= '<div class="dent-info-item"><span class="dent-info-label">توزيع الدرجات:</span><span class="dent-info-value" dir="auto">' . esc_html((string) $sub['marks']) . '</span></div>';
        }
        $info_box = $info_html !== '' ? '<div class="dent-chapter-info-box">' . $info_html . '</div>' : '';

        $chap_id = preg_replace('/[^a-zA-Z0-9_-]/', '', (string) ($sub['chapters_folder_id'] ?? ''));
        $mat_id  = preg_replace('/[^a-zA-Z0-9_-]/', '', (string) ($sub['materials_folder_id'] ?? ''));

        $drive_quick = $chap_id !== ''
            ? '<a href="https://drive.google.com/drive/folders/' . $chap_id . '" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" class="dent-summary-drive-btn" title="فتح مجلد جوجل درايف مباشرة" aria-label="فتح مجلد Google Drive">'
                . '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 10L6 20l-3-5L9 5z"></path><path d="M9 5h6l6 10h-6z"></path><path d="M6 20h12l3-5H9z"></path></svg>'
                . '<span>Google Drive</span></a>'
            : '';

        if ($chap_id !== '') {
            $chap_panel = '<div class="dent-native-files-container" id="dent-native-files-chapters-' . $sub_id . '" data-folder-id="' . $chap_id . '"></div>'
                . '<div class="dent-chapter-iframe-container" id="dent-iframe-container-chapters-' . $sub_id . '" data-iframe-src="https://drive.google.com/embeddedfolderview?id=' . $chap_id . '#list" data-iframe-title="' . $sub_name_attr . ' Chapters" style="display: none;"></div>'
                . '<div class="dent-tab-footer">'
                . '<button type="button" class="dent-drive-action-btn dent-view-toggle-btn" onclick="toggleDriveViewMode(\'chapters\', ' . $sub_id . ', this)" title="التبديل بين القائمة السريعة ومستعرض درايف">'
                . '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="9" y1="21" x2="9" y2="9"></line></svg>'
                . '<span>مستعرض درايف الكلاسيكي</span></button>'
                . '<button type="button" class="dent-drive-action-btn dent-expand-toggle-btn" style="display: none;" onclick="toggleIframeExpand(\'dent-iframe-container-chapters-' . $sub_id . '\', this)" title="تكبير أو تصغير مساحة العرض">'
                . '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>'
                . '<span>تكبير العرض</span></button>'
                . '<a href="https://drive.google.com/drive/folders/' . $chap_id . '" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" class="dent-drive-action-btn" title="فتح المجلد في Google Drive للرفع والتنزيل">'
                . '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>'
                . 'فتح المجلد / رفع ملفات</a></div>';
        } else {
            $chap_panel = '<div style="padding: 30px 15px; text-align: center; color: #94a3b8; font-size: 0.88rem; background: rgba(0,0,0,0.15);">لم يتم ربط مجلد جوجل درايف للشابترات بعد. (قيد التجهيز من قبل ممثل الدفعة)</div>';
        }

        if ($mat_id !== '') {
            $mat_top = '<div class="dent-native-files-container" id="dent-native-files-materials-' . $sub_id . '" data-folder-id="' . $mat_id . '"></div>'
                . '<div class="dent-chapter-iframe-container" id="dent-iframe-container-materials-' . $sub_id . '" data-iframe-src="https://drive.google.com/embeddedfolderview?id=' . $mat_id . '#list" data-iframe-title="' . $sub_name_attr . ' Materials" style="display: none;"></div>';
            $mat_footer = '<div class="dent-tab-footer">'
                . '<button type="button" class="dent-drive-action-btn dent-view-toggle-btn" onclick="toggleDriveViewMode(\'materials\', ' . $sub_id . ', this)" title="التبديل بين القائمة السريعة ومستعرض درايف">'
                . '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="9" y1="21" x2="9" y2="9"></line></svg>'
                . '<span>مستعرض درايف الكلاسيكي</span></button>'
                . '<button type="button" class="dent-drive-action-btn dent-expand-toggle-btn" style="display: none;" onclick="toggleIframeExpand(\'dent-iframe-container-materials-' . $sub_id . '\', this)" title="تكبير أو تصغير مساحة العرض">'
                . '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>'
                . '<span>تكبير العرض</span></button>'
                . '<a href="https://drive.google.com/drive/folders/' . $mat_id . '" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" class="dent-drive-action-btn" title="فتح مجلد المصادر في Google Drive للرفع والتنزيل">'
                . '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>'
                . 'فتح المجلد / رفع ملفات</a></div>';
        } else {
            $mat_top = '<div style="padding: 20px 15px; text-align: center; color: #94a3b8; font-size: 0.88rem; background: rgba(0,0,0,0.15);">لم يتم ربط مجلد جوجل درايف للمصادر بعد.</div>';
            $mat_footer = '';
        }

        $links_html = dent2025_ssr_render_links_html($sub['links'] ?? []);

        $inner .= '<details class="dent-chapter-details" id="dent-subject-card-' . $sub_id . '">'
            . '<summary class="dent-chapter-summary"><span class="dent-summary-main">'
            . '<span class="dent-summary-title">' . $sub_name . '</span>'
            . $drive_quick
            . '</span></summary>'
            . $info_box
            . '<div class="dent-tab-switcher">'
            . '<button type="button" class="dent-tab-btn active" data-tab="chapters" onclick="switchDentTab(' . $sub_id . ', \'chapters\', event)">الشابترات والمحاضرات</button>'
            . '<button type="button" class="dent-tab-btn" data-tab="materials" onclick="switchDentTab(' . $sub_id . ', \'materials\', event)">المصادر الإضافية والروابط</button>'
            . '</div>'
            . '<div class="dent-tab-content-container">'
            . '<div id="dent-panel-chapters-' . $sub_id . '" class="dent-tab-panel active">' . $chap_panel . '</div>'
            . '<div id="dent-panel-materials-' . $sub_id . '" class="dent-tab-panel">' . $mat_top
            . '<div class="dent-materials-links" style="padding: 12px 16px; border-top: 1px solid rgba(255,255,255,0.05);">'
            . '<div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">'
            . '<h4 style="margin: 0; font-size: 0.85rem; font-weight: 600; color: #cbd5e1;">روابط مساعدة <span class="en" style="font-size: 0.75rem; color: #94a3b8; font-weight: 400;">(Helpful Links)</span></h4>'
            . '</div>' . $links_html . '</div>' . $mat_footer . '</div>'
            . '</div></details>';
    }

    $inner .= '</div>';

    $ssr_json = wp_json_encode(
        ['cohort' => "{$specialty}_{$year}_{$semester}", 'subjects' => $subjects],
        JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
    );
    $ssr_block = '<div id="dynamic-chapters-container" data-ssr-cohort="' . esc_attr("{$specialty}_{$year}_{$semester}") . '">' . $inner . '</div>'
        . '<script id="dent-ssr-subjects">window.__DENT_SSR_SUBJECTS=' . $ssr_json . ';</script>';

    return preg_replace('/<div\s+id="dynamic-chapters-container"[^>]*><\/div>/i', $ssr_block, $content, 1);
}

// Server-side pre-render of tomorrow's calendar alert for default cohort to eliminate CLS
function dent2025_prerender_tomorrow_alert($html) {
    if ((bool) get_option('dent2025_multi_specialty_mode', true)) {
        return $html;
    }
    try {
        $tz = new DateTimeZone('Asia/Riyadh');
        $tomorrow = new DateTime('tomorrow', $tz);
        $tomorrowYmd = $tomorrow->format('Y-m-d');

        $events = [];
        foreach (['schedule_events.json', 'schedule_events_dentistry_y3_s1.json'] as $fname) {
            $fpath = ABSPATH . $fname;
            if (!file_exists($fpath)) continue;
            $decoded = json_decode((string) @file_get_contents($fpath), true);
            if (!is_array($decoded)) continue;
            foreach ($decoded as $ev) {
                if (!is_array($ev) || empty($ev['date'])) continue;
                $start = substr((string) $ev['date'], 0, 10);
                $end = !empty($ev['end_date']) ? substr((string) $ev['end_date'], 0, 10) : $start;
                if ($tomorrowYmd >= $start && $tomorrowYmd <= $end) {
                    $events[] = $ev;
                }
            }
        }
        if (empty($events)) return $html;

        usort($events, function($a, $b) {
            return strcmp((string) ($a['date'] ?? ''), (string) ($b['date'] ?? ''));
        });

        $count = count($events);
        if ($count === 1) $label = 'حدث غداً في التقويم الدراسي';
        elseif ($count === 2) $label = 'لديك حدثان غداً';
        elseif ($count >= 3 && $count <= 10) $label = 'لديك ' . $count . ' أحداث غداً';
        else $label = 'لديك ' . $count . ' حدثاً غداً';

        $title = esc_html((string) ($events[0]['title'] ?? 'حدث دراسي'));
        $meta = $count > 1 ? 'يوجد أكثر من حدث في هذا اليوم' : '';

        $arDigits = ['٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
        $enDigits = ['0','1','2','3','4','5','6','7','8','9'];
        $dayStr = str_replace($enDigits, $arDigits, $tomorrow->format('j'));
        $arMonths = [
            1 => 'يناير', 2 => 'فبراير', 3 => 'مارس', 4 => 'أبريل',
            5 => 'مايو', 6 => 'يونيو', 7 => 'يوليو', 8 => 'أغسطس',
            9 => 'سبتمبر', 10 => 'أكتوبر', 11 => 'نوفمبر', 12 => 'ديسمبر'
        ];
        $monthStr = $arMonths[(int) $tomorrow->format('n')] ?? '';

        // Remove `hidden` attribute on the alert section and populate initial content
        $html = preg_replace(
            '/(<section\b[^>]*id="dent-tomorrow-calendar-alert"[^>]*?)\s+hidden(\s*>)/is',
            '$1$2',
            $html,
            1
        );
        $html = str_replace(
            '<strong id="dent-tomorrow-calendar-date-day" class="dent-tomorrow-calendar-date-day"></strong>',
            '<strong id="dent-tomorrow-calendar-date-day" class="dent-tomorrow-calendar-date-day">' . esc_html($dayStr) . '</strong>',
            $html
        );
        $html = str_replace(
            '<span id="dent-tomorrow-calendar-date-month" class="dent-tomorrow-calendar-date-month"></span>',
            '<span id="dent-tomorrow-calendar-date-month" class="dent-tomorrow-calendar-date-month">' . esc_html($monthStr) . '</span>',
            $html
        );
        $html = str_replace(
            '<span id="dent-tomorrow-calendar-label" class="dent-tomorrow-calendar-label"></span>',
            '<span id="dent-tomorrow-calendar-label" class="dent-tomorrow-calendar-label">' . esc_html($label) . '</span>',
            $html
        );
        $html = str_replace(
            '<h2 id="dent-tomorrow-calendar-title" class="dent-tomorrow-calendar-title"></h2>',
            '<h2 id="dent-tomorrow-calendar-title" class="dent-tomorrow-calendar-title">' . $title . '</h2>',
            $html
        );
        $metaTag = $meta !== ''
            ? '<p id="dent-tomorrow-calendar-meta" class="dent-tomorrow-calendar-meta">' . esc_html($meta) . '</p>'
            : '<p id="dent-tomorrow-calendar-meta" class="dent-tomorrow-calendar-meta" hidden></p>';
        $html = str_replace(
            '<p id="dent-tomorrow-calendar-meta" class="dent-tomorrow-calendar-meta"></p>',
            $metaTag,
            $html
        );
    } catch (Exception $e) {
        return $html;
    }
    return $html;
}

// Split kinetic_grid.html into <style> (for <head>, zero CLS) and <body> (<canvas> + <script>)
function dent2025_get_kinetic_grid_parts() {
    static $parts = null;
    if ($parts !== null) return $parts;
    $parts = ['style' => '', 'body' => ''];
    $grid_file = ABSPATH . 'frontend_components/kinetic_grid.html';
    if (!file_exists($grid_file)) return $parts;
    $content = @file_get_contents($grid_file);
    if ($content === false) return $parts;
    $content = preg_replace('/<\?php.*?\?>/s', '', $content);
    if (preg_match('/<style\b[^>]*>(.*?)<\/style>/is', $content, $m)) {
        $parts['style'] = '<style id="dent-kinetic-grid-style">' . trim(preg_replace('/\s+/', ' ', $m[1])) . '</style>';
        $content = preg_replace('/<style\b[^>]*>.*?<\/style>/is', '', $content, 1);
    }
    $parts['body'] = trim($content);
    return $parts;
}

// Automatically load Interactive Monochrome White Kinetic Grid background sitewide (markup + canvas script)
add_action('wp_footer', function() {
    $parts = dent2025_get_kinetic_grid_parts();
    if (!empty($parts['body'])) {
        echo $parts['body'];
    }
}, 5);

// Automatically load Study Timer & Tracker sitewide in wp_footer so the floating badge follows students across all pages
add_action('wp_footer', function() {
    // Avoid loading timer on welcome selection page
    if (is_page('wolcome') || is_page('welcome')) return;

    // Avoid duplicate rendering if already embedded via [dent_component file="study_timer_banner_widget.html"]
    if (!empty($GLOBALS['dent2025_timer_rendered'])) return;

    $timer_file = ABSPATH . 'frontend_components/study_timer_banner_widget.html';
    if (file_exists($timer_file)) {
        $content = file_get_contents($timer_file);
        if ($content !== false) {
            $content = preg_replace('/<\?php.*?\?>/s', '', $content);
            $content = preg_replace_callback('/<style\b[^>]*>(.*?)<\/style>/is', function($m) {
                return '<style>' . preg_replace('/\s+/', ' ', $m[1]) . '</style>';
            }, $content);
            $timer_js = ABSPATH . 'frontend_components/study_timer.js';
            $js_mtime = file_exists($timer_js) ? filemtime($timer_js) : filemtime($timer_file);
            $content = str_replace('/frontend_components/study_timer.js', '/frontend_components/study_timer.js?v=' . $js_mtime, $content);
            echo $content;
            $GLOBALS['dent2025_timer_rendered'] = true;
        }
    }
});

// Automatically load First-Party Analytics Tracker sitewide in wp_footer for dwell time & session metrics
add_action('wp_footer', function() {
    $tracker_file = ABSPATH . 'frontend_components/analytics_tracker.js';
    if (file_exists($tracker_file)) {
        $v = filemtime($tracker_file);
        echo '<script src="/frontend_components/analytics_tracker.js?v=' . $v . '" defer fetchpriority="low"></script>' . "\n";
    }
}, 30);

// Force LiteSpeed Cache purge when requested via ?purge=1 with admin auth
add_action('init', function() {
    if (isset($_GET['purge']) || isset($_GET['nocache'])) {
        $token = $_SERVER['HTTP_X_DENT_TOKEN'] ?? ($_POST['token'] ?? '');
        $is_admin = function_exists('current_user_can') && current_user_can('manage_options');
        $is_token_valid = false;
        $rbac_file = ABSPATH . 'dent2025_rbac.php';
        if (!empty($token) && file_exists($rbac_file)) {
            require_once $rbac_file;
            if (function_exists('dent2025_get_passkey_info')) {
                $is_token_valid = (dent2025_get_passkey_info($token) !== null);
            }
        }
        if (($is_admin || $is_token_valid) && function_exists('do_action')) {
            do_action('litespeed_purge_all');
        }
    }
});

// ---------------------------------------------------------------
// PERFORMANCE OPTIMIZATIONS (self-hosted fonts, deferred rendering)
// ---------------------------------------------------------------

function dent2025_is_frontend_head() {
    return !is_admin() && !(defined('DOING_CRON') && DOING_CRON);
}

if (dent2025_is_frontend_head()) {
    // Strip external Google Fonts from <head> and serve self-hosted copies instead.
    // This removes the fonts.googleapis.com stylesheet + fonts.gstatic.com woff2
    // round-trips from the LCP critical path.
    add_action('wp_head', function() { ob_start(); }, 1);

    add_action('wp_head', function() {
        $head = (string) ob_get_clean();

        // Remove every Google Fonts <link> (stylesheet, preconnect, dns-prefetch)
        $head = preg_replace('~<link\b[^>]*fonts\.(?:googleapis|gstatic)\.com[^>]*/?>~i', '', $head);

        // Defer Google Tag Manager (gtag/js, ~179KB) until user interaction or post-load idle so mobile LCP is unblocked
        $gtag_src = '';
        $head = preg_replace_callback('~<script\b[^>]*id=["\']google_gtagjs-js["\'][^>]*src=["\']([^"\']+)["\'][^>]*>\s*</script>~i', function($gm) use (&$gtag_src) {
            $gtag_src = $gm[1];
            return '';
        }, $head, 1);
        if ($gtag_src !== '') {
            $head .= '<script id="dent-defer-gtag">(function(){var loaded=false;function loadGtag(){if(loaded)return;loaded=true;var s=document.createElement("script");s.async=true;s.src=' . json_encode($gtag_src) . ';document.head.appendChild(s);}["pointerdown","keydown","scroll","touchstart"].forEach(function(ev){window.addEventListener(ev,loadGtag,{once:true,passive:true});});window.addEventListener("load",function(){setTimeout(loadGtag,3500);},{once:true});})();</script>' . "\n";
        }

        // Ensure a valid SEO meta description exists
        if (!preg_match('~<meta\b[^>]*name=["\']description["\']~i', $head)) {
            $head .= '<meta name="description" content="منصة Dent 2025 الأكاديمية — التقويم الدراسي، المقررات والاختبارات، والجدول الأسبوعي لطلاب طب الأسنان والطب البشري والتحضيري.">' . "\n";
        }

        // Inject self-hosted fonts INLINE (removes the last render-blocking request)
        // + preload the two fonts that render the LCP card.
        // NOTE: the inlined CSS is served from the page URL, so its relative font
        // paths must be rewritten to absolute /frontend_components/fonts/ paths.
        // Otherwise relative url('outfit-latin.woff2') resolves against the page
        // root/subpage and the fonts 404 (falling back to system fonts).
        $fonts_css = ABSPATH . 'frontend_components/fonts/fonts.css';
        if (file_exists($fonts_css)) {
            $fonts_content = (string) @file_get_contents($fonts_css);
            if (trim($fonts_content) !== '') {
                $fonts_content = preg_replace_callback('~url\(\s*([\'"]?)\s*([^)>\'"]+)\s*\1\s*\)~i', function ($fm) {
                    $path = trim($fm[2]);
                    // Skip absolute / protocol / data URLs
                    if (preg_match('~^(https?:)?//|^data:|^#~i', $path)) return $fm[0];
                    return 'url(' . $fm[1] . '/frontend_components/fonts/' . $path . $fm[1] . ')';
                }, $fonts_content);
                $head .= '<style id="dent-local-fonts-css">' . trim($fonts_content) . '</style>';
            } else {
                $version = (string) @filemtime($fonts_css);
                $head .= '<link rel="stylesheet" id="dent-local-fonts-css" href="/frontend_components/fonts/fonts.css?v=' . esc_attr($version) . '">';
            }
        }
        if (function_exists('is_front_page') && is_front_page()) {
            // Preload only the 5.6KB hero LCP card image (exact URL match) instead of 156KB variable fonts
            $lcp_base = rtrim(function_exists('home_url') ? home_url('/') : 'https://dent2025.com/', '/');
            $head .= '<link rel="preload" as="image" href="' . esc_url($lcp_base . '/wp-content/uploads/2026/07/semester-e1783891637311.webp') . '" imagesrcset="' . esc_url($lcp_base . '/wp-content/uploads/2026/07/semester-e1783891637311.webp') . ' 682w, ' . esc_url($lcp_base . '/wp-content/uploads/2026/07/semester-e1783891637311-300x229.webp') . ' 300w" imagesizes="(max-width: 682px) 100vw, 682px" fetchpriority="high">' . "\n";
        }

        // Strip legacy or duplicate Open Graph and Twitter Card tags from <head>
        $head = preg_replace('~<!--\s*(?:Open Graph Meta Tags|Twitter Card Tags).*?-->\s*~is', '', $head);
        $head = preg_replace('~<meta\b[^>]*(?:property|name)=["\'](?:og:[^"\']+|twitter:[^"\']+)["\'][^>]*>\s*~i', '', $head);

        // Inject standardized Open Graph & Twitter Card tags with cache busting
        $og_file = ABSPATH . 'logos/og_share_preview.jpg';
        $og_ver = file_exists($og_file) ? filemtime($og_file) : 1;
        $og_url = 'https://dent2025.com/logos/og_share_preview.jpg?v=' . $og_ver;
        $site_url = function_exists('home_url') ? home_url('/') : 'https://dent2025.com/';

        $invisible_desc = "\xE2\xA0\x80";
        $head .= "\n" .
            '<!-- Open Graph Meta Tags for WhatsApp / Social Media -->' . "\n" .
            '<meta property="og:title" content="Dent 2025 | Study Hub">' . "\n" .
            '<meta property="og:description" content="' . $invisible_desc . '">' . "\n" .
            '<meta property="og:type" content="website">' . "\n" .
            '<meta property="og:url" content="' . esc_url($site_url) . '">' . "\n" .
            '<meta property="og:image" content="' . esc_url($og_url) . '">' . "\n" .
            '<meta property="og:image:secure_url" content="' . esc_url($og_url) . '">' . "\n" .
            '<meta property="og:image:type" content="image/jpeg">' . "\n" .
            '<meta property="og:image:width" content="1200">' . "\n" .
            '<meta property="og:image:height" content="630">' . "\n" .
            '<!-- Twitter Card Tags -->' . "\n" .
            '<meta name="twitter:card" content="summary_large_image">' . "\n" .
            '<meta name="twitter:title" content="Dent 2025 | Study Hub">' . "\n" .
            '<meta name="twitter:description" content="' . $invisible_desc . '">' . "\n" .
            '<meta name="twitter:image" content="' . esc_url($og_url) . '">' . "\n";

        // Synchronously expose portal multi-specialty mode to eliminate render-blocking JS API fetch
        $multi_specialty_mode = (bool) get_option('dent2025_multi_specialty_mode', true);
        $head .= "\n" . '<script id="dent-portal-config">window.DENT_MULTI_SPECIALTY_MODE = ' . ($multi_specialty_mode ? 'true' : 'false') . ';</script>' . "\n";

        // Instant early logo swap before first paint to prevent logo flicker/reversion
        $dent_logo_v = file_exists(ABSPATH . 'logos/dentistry-sm.webp') ? filemtime(ABSPATH . 'logos/dentistry-sm.webp') : 1;
        $med_logo_v = file_exists(ABSPATH . 'logos/medicine-sm.webp') ? filemtime(ABSPATH . 'logos/medicine-sm.webp') : 1;
        $pre_logo_v = file_exists(ABSPATH . 'logos/pre-med-sm.webp') ? filemtime(ABSPATH . 'logos/pre-med-sm.webp') : 1;
        $head .= '<script id="dent-instant-logo">
(function() {
    if (window.location.pathname.indexOf("/wolcome") !== -1) return;
    try {
        var raw = localStorage.getItem("dent2025_selection");
        if (!raw) return;
        var sel = JSON.parse(raw);
        var path = "";
        if (sel.specialty === "dentistry") path = "/logos/dentistry-sm.webp?v=' . $dent_logo_v . '";
        else if (sel.specialty === "medicine") path = "/logos/medicine-sm.webp?v=' . $med_logo_v . '";
        else if (sel.specialty === "pre-med") path = "/logos/pre-med-sm.webp?v=' . $pre_logo_v . '";
        if (path) {
            var s = document.createElement("style");
            s.id = "dent-instant-logo-css";
            s.innerHTML = ".site-logo img, .custom-logo { content: url(\"" + path + "\") !important; }";
            document.head.appendChild(s);
        }
    } catch(e) {}
})();
</script>' . "\n";
        // Compact navigation header bar to fit logo with balanced breathing room (64px bar)
        $head .= '<style id="dent-compact-header-css">
#masthead,
#ast-desktop-header,
#ast-mobile-header,
.ast-main-header-wrap,
.ast-primary-header-bar,
.site-primary-header-wrap,
.main-header-bar,
.ast-builder-grid-row {
    min-height: 64px !important;
    height: 64px !important;
}
.main-header-menu,
.main-header-bar-navigation,
.ast-desktop:not(:has(.ast-header-sticked)) .ast-primary-header-bar .main-header-menu > .menu-item,
.main-header-menu > .menu-item,
.main-header-menu > .menu-item > .menu-link {
    height: 64px !important;
    line-height: 64px !important;
}
.site-branding,
.ast-site-identity,
.site-header-primary-section-left,
.site-header-primary-section-right {
    height: 64px !important;
    display: flex !important;
    align-items: center !important;
}
.site-logo-img,
.custom-logo-link {
    display: flex !important;
    align-items: center !important;
    height: 100% !important;
    min-width: 40px;
}
.custom-logo-link img,
.custom-logo {
    max-height: 54px !important;
    width: auto !important;
    height: auto !important;
}
#dynamic-announcements-container:empty {
    min-height: 118px;
}
</style>' . "\n";

        // Accelerate Google Drive iframe embed connection on subpages only (avoids unused preconnect on homepage)
        if (!function_exists('is_front_page') || !is_front_page()) {
            $head .= '<link rel="preconnect" href="https://drive.google.com" crossorigin>' . "\n" .
                '<link rel="preconnect" href="https://docs.google.com" crossorigin>' . "\n" .
                '<link rel="dns-prefetch" href="https://drive.google.com">' . "\n" .
                '<link rel="dns-prefetch" href="https://docs.google.com">' . "\n";
        }

        // Modern Speculation Rules API for instant pre-rendering of core academic portal pages
        $speculation_rules = [
            'prerender' => [
                [
                    'source' => 'list',
                    'eagerness' => 'moderate',
                    'urls'   => [
                        '/',
                        '/calendar/',
                        '/courses/',
                        '/schedule/'
                    ]
                ],
                [
                    'where' => [
                        'and' => [
                            ['href_matches' => '/*'],
                            ['not' => ['href_matches' => '/*wp-admin*']],
                            ['not' => ['href_matches' => '/*wp-login*']],
                            ['not' => ['href_matches' => '/*purge*']],
                            ['not' => ['href_matches' => '/*nocache*']],
                            ['not' => ['href_matches' => '/*.pdf']],
                            ['not' => ['href_matches' => '/*.zip']],
                            ['not' => ['href_matches' => '/*.jpg']],
                            ['not' => ['href_matches' => '/*.webp']],
                            ['not' => ['href_matches' => '/*.png']]
                        ]
                    ],
                    'eagerness' => 'moderate'
                ]
            ]
        ];
        $head .= '<script type="speculationrules">' . json_encode($speculation_rules, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . '</script>' . "\n";

        // Fallback instant hover/touch prefetcher for Safari / Firefox (zero dependency, ~0.4KB)
        $head .= '<script id="dent-instant-nav">
(function(){
    if(!("fetch" in window)) return;
    var prefetched = new Set();
    function prefetch(url){
        if(!url || prefetched.has(url)) return;
        try{
            var u = new URL(url, window.location.origin);
            if(u.origin !== window.location.origin) return;
            if(u.pathname === window.location.pathname) return;
            if(/\\.(pdf|zip|jpg|jpeg|png|webp|mp4|webm)$/i.test(u.pathname)) return;
            if(/\\?(.*&)?(purge|nocache|action)=/i.test(u.search)) return;
            if(/\\/(wp-admin|wp-login)/i.test(u.pathname)) return;
            prefetched.add(url);
            var link = document.createElement("link");
            link.rel = "prefetch";
            link.href = url;
            document.head.appendChild(link);
        }catch(e){}
    }
    var hoverTimer = null;
    document.addEventListener("mouseover", function(e){
        var a = e.target.closest("a");
        if(!a || !a.href) return;
        clearTimeout(hoverTimer);
        hoverTimer = setTimeout(function(){ prefetch(a.href); }, 65);
    }, {passive: true});
    document.addEventListener("mouseout", function(){ clearTimeout(hoverTimer); }, {passive: true});
    document.addEventListener("touchstart", function(e){
        var a = e.target.closest("a");
        if(a && a.href) prefetch(a.href);
    }, {passive: true});
})();
</script>' . "\n";

        echo $head;
    }, 99);

    // Output kinetic grid <style> at priority 999 in <head> (AFTER wp-custom-css at 101 so transparent body overrides #121212, with zero CLS)
    add_action('wp_head', function() {
        $kg_parts = dent2025_get_kinetic_grid_parts();
        if (!empty($kg_parts['style'])) {
            echo $kg_parts['style'] . "\n";
        }
    }, 999);

    // Defer the Astra frontend JS
    add_filter('script_loader_tag', function($tag, $handle, $src) {
        if ($handle === 'astra-theme-js' && $src && strpos($src, 'frontend.min.js') !== false) {
            if (strpos($tag, 'defer') === false) {
                $tag = str_replace('<script ', '<script defer ', $tag);
            }
        }
        return $tag;
    }, 20, 3);

    // Inline Astra's main.min.css directly in <head> (compresses to ~7KB via Brotli HTML, eliminating both the render-blocking request and FOUC/CLS)
    add_filter('style_loader_tag', function($tag, $handle, $href, $media) {
        if ($handle === 'astra-theme-css') {
            $css_path = ABSPATH . 'wp-content/themes/astra/assets/css/minified/main.min.css';
            if (file_exists($css_path)) {
                $css = @file_get_contents($css_path);
                if ($css !== false && trim($css) !== '') {
                    return '<style id="astra-theme-css-css">' . trim($css) . '</style>' . "\n";
                }
            }
        }
        return $tag;
    }, 20, 4);

    // Accessible logo link + crisp retina default logo (fixes Accessibility, Agentic Browsing & Best Practices low-res logo)
    add_filter('get_custom_logo', function($html) {
        if (empty($html)) return $html;
        if (stripos($html, 'aria-label=') === false) {
            $html = preg_replace('/<a\b([^>]*class=["\'][^"\']*custom-logo-link[^"\']*["\'])/i', '<a aria-label="Dent 2025 - الصفحة الرئيسية"$1', $html, 1);
        }
        $html = preg_replace('/\balt=["\']\s*["\']/i', 'alt="Dent 2025"', $html);
        $multi_mode = (bool) get_option('dent2025_multi_specialty_mode', true);
        if (!$multi_mode) {
            $logo_file = ABSPATH . 'logos/dentistry-sm.webp';
            $ver = file_exists($logo_file) ? filemtime($logo_file) : '20261205';
            $clean_img = '<img width="40" height="54" src="/logos/dentistry-sm.webp?v=' . $ver . '" class="custom-logo" alt="Dent 2025" decoding="async" />';
            $html = preg_replace('/<img\b[^>]*class=["\'][^"\']*custom-logo[^"\']*["\'][^>]*>/i', $clean_img, $html, 1);
        }
        return $html;
    }, 20);

    // Remove empty site-title anchor when WordPress site title is blank (fixes "Links do not have a discernible name")
    add_filter('astra_site_title_output', function($html) {
        if (trim(strip_tags((string) $html)) === '') {
            return '';
        }
        return $html;
    }, 20);
}

// --- Disable core WordPress emojis to eliminate render blocking scripts & external s.w.org requests ---
add_action('init', function () {
    remove_action('wp_head', 'print_emoji_detection_script', 7);
    remove_action('admin_print_scripts', 'print_emoji_detection_script');
    remove_action('wp_print_styles', 'print_emoji_styles');
    remove_action('admin_print_styles', 'print_emoji_styles');
    remove_filter('the_content_feed', 'wp_staticize_emoji');
    remove_filter('comment_text_rss', 'wp_staticize_emoji');
    remove_filter('wp_mail', 'wp_staticize_emoji_for_email');
    add_filter('tiny_mce_plugins', function ($plugins) {
        return is_array($plugins) ? array_diff($plugins, ['wpemoji']) : [];
    });
    add_filter('wp_resource_hints', function ($urls, $relation_type) {
        if ('dns-prefetch' === $relation_type) {
            $emoji_svg_url = 'https://s.w.org/images/core/emoji/';
            foreach ($urls as $key => $url) {
                if (strpos($url, $emoji_svg_url) !== false) {
                    unset($urls[$key]);
                }
            }
        }
        return $urls;
    }, 10, 2);
});

// --- Daily Cache Cron Sync (handled by Linux system cron /etc/cron.d/dent2025-cache-sync) ---
// Unschedule legacy blocking WP-Cron HTTP loopback so visitor requests never stall at noon.
add_action('init', function () {
    if (wp_next_scheduled('dent2025_cache_cron_sync')) {
        wp_clear_scheduled_hook('dent2025_cache_cron_sync');
    }
});

// Permanent 301 redirects for legacy Arabic slugs + clean short URLs for quizzes
add_action('template_redirect', function () {
    if (is_admin()) return;

    $uri = $_SERVER['REQUEST_URI'] ?? '';
    $path = trim(parse_url($uri, PHP_URL_PATH) ?: '', '/');
    $decoded_path = trim(rawurldecode($path), '/');

    // 301 redirect legacy Arabic page URLs to clean English slugs (preserving query strings)
    $legacy_redirects = [
        'المقررات-والاختبارات' => '/courses/',
        'التقويم-الدراسي'      => '/calendar/',
        'جدول-الدراسي'         => '/schedule/',
        'الصفحة-الرئيسية'      => '/',
    ];
    if (isset($legacy_redirects[$decoded_path])) {
        $target = home_url($legacy_redirects[$decoded_path]);
        $qs = $_SERVER['QUERY_STRING'] ?? '';
        if ($qs !== '') {
            $target .= '?' . $qs;
        }
        wp_safe_redirect($target, 301);
        exit;
    }

    // Check root query param: /?quiz=<id> or /?q=<id>
    if (!empty($_GET['quiz']) || !empty($_GET['q'])) {
        $raw = $_GET['quiz'] ?? $_GET['q'] ?? '';
        $qid = preg_replace('/[^a-zA-Z0-9_-]/', '', $raw);
        if (!empty($qid)) {
            wp_safe_redirect(home_url('/courses/?quiz_id=' . urlencode($qid)), 302);
            exit;
        }
    }

    // Check /quiz/ or /q/ path
    if (preg_match('#^(?:quiz|q)(?:/([a-zA-Z0-9_-]+))?$#i', $path, $m)) {
        $raw = !empty($m[1]) ? $m[1] : ($_GET['id'] ?? $_GET['quiz_id'] ?? '');
        $qid = preg_replace('/[^a-zA-Z0-9_-]/', '', $raw);
        if (!empty($qid)) {
            wp_safe_redirect(home_url('/courses/?quiz_id=' . urlencode($qid)), 302);
            exit;
        } else {
            wp_safe_redirect(home_url('/courses/'), 302);
            exit;
        }
    }
});

// Clean up on plugin deactivation
register_deactivation_hook(__FILE__, function () {
    wp_clear_scheduled_hook('dent2025_cache_cron_sync');
});

