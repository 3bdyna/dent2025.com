// API_BASE is declared by dashboard.js (site-wide). Do NOT redeclare it here.
/* <![CDATA[ */
window.dentEscapeHtml = window.dentEscapeHtml || function(str) {
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
};
var dentEscapeHtml = window.dentEscapeHtml;
const DENT_A4_PRINT_CSS = " .a4-print-sheet,.a4-print-sheet *{box-sizing:border-box;letter-spacing:normal !important;word-spacing:normal !important;box-shadow:none !important;-webkit-box-shadow:none !important;filter:none !important;}.a4-print-sheet table,.a4-print-sheet thead,.a4-print-sheet tbody,.a4-print-sheet tfoot,.a4-print-sheet tr,.a4-print-sheet th,.a4-print-sheet td{border-color:#262626 !important;outline:none !important;box-shadow:none !important;}.a4-print-sheet{font-family:'Cairo',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background-color:#121212 !important;background-image:radial-gradient(rgba(255,255,255,0.075) 1.2px,transparent 1.2px) !important;background-size:20px 20px !important;color:#f4f4f5;direction:rtl;font-size:12px;box-sizing:border-box !important;width:860px !important;min-width:860px !important;max-width:860px !important;padding:16mm 20mm !important;margin:0 auto !important;border-radius:0;box-shadow:none !important;border:1px solid #262626;-webkit-text-size-adjust:100% !important;text-size-adjust:100% !important;-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important;}@media print{@page{size:A4 portrait;margin:0;}.no-print{display:none !important;}.a4-print-sheet{box-sizing:border-box !important;width:100% !important;min-width:100% !important;max-width:100% !important;padding:16mm 20mm !important;margin:0 auto !important;box-shadow:none !important;border:none !important;border-radius:0 !important;background-color:#121212 !important;background-image:radial-gradient(rgba(255,255,255,0.075) 1.2px,transparent 1.2px) !important;background-size:20px 20px !important;}}.doc-header{display:flex;align-items:center;justify-content:space-between;padding-bottom:12px;border-bottom:2px solid #2a2a2a;margin-bottom:16px;}.doc-titles{text-align:right;}.doc-main-heading{font-size:1.30rem !important;font-weight:900 !important;color:#ffffff !important;line-height:1.25 !important;margin:0 0 4px 0 !important;letter-spacing:normal !important;word-spacing:normal !important;white-space:nowrap !important;display:block !important;}.doc-sub-heading{font-size:0.78rem !important;color:#a1a1aa !important;font-weight:700 !important;margin:0 !important;text-align:right !important;letter-spacing:normal !important;word-spacing:normal !important;white-space:nowrap !important;display:block !important;}.doc-meta-badge{text-align:left;direction:ltr;display:flex;flex-direction:column;align-items:flex-start;gap:4px;}.doc-meta-badge .period{display:inline-block;background:#1c1c1c;border:1px solid #2e2e2e;padding:4px 10px;border-radius:6px;font-size:0.74rem;font-weight:700;color:#ffffff;font-family:'Outfit',sans-serif;white-space:nowrap !important;box-shadow:none !important;}.doc-meta-badge .subperiod{display:block;font-size:0.70rem;color:#71717a;font-weight:600;text-align:left;direction:rtl;white-space:nowrap !important;}.m1-week-block{margin-bottom:14px;background:#181818;border:1px solid #2a2a2a;border-radius:8px;overflow:hidden;box-shadow:none !important;page-break-inside:avoid;break-inside:avoid;}.m1-week-header{background:#202020;color:#ffffff;padding:7px 14px;font-size:0.78rem;font-weight:700;display:flex;justify-content:space-between;align-items:center;white-space:nowrap !important;line-height:1.4;min-height:36px;box-sizing:border-box;border:none !important;border-bottom:1px solid #2a2a2a !important;letter-spacing:normal !important;word-spacing:normal !important;}.m1-week-header span{white-space:nowrap !important;display:inline-flex;align-items:center;}.m1-table{width:100%;border:none !important;border-collapse:collapse !important;border-spacing:0 !important;font-size:0.72rem;background:#181818 !important;}.m1-table thead{border:none !important;border-bottom:1px solid #262626 !important;}.m1-table tbody{border:none !important;}.m1-table tr{page-break-inside:avoid;break-inside:avoid;border:none !important;}.m1-table th,.m1-table td{border-top:none !important;border-right:none !important;border-left:1px solid #262626 !important;border-bottom:1px solid #262626 !important;}.m1-table th:first-child,.m1-table td:first-child{border-right:none !important;}.m1-table th:last-child,.m1-table td:last-child{border-left:none !important;}.m1-table tr:last-child td{border-bottom:none !important;padding-top:6px !important;padding-bottom:7px !important;}.m1-table tr:last-child .m1-single-event,.m1-table tr:last-child .m1-events-grid{padding-bottom:2px !important;margin-bottom:0 !important;}.m1-table th{background:#141414 !important;color:#a1a1aa;font-weight:700;padding:7px 12px;font-size:0.70rem;white-space:nowrap;letter-spacing:normal !important;word-spacing:normal !important;}.m1-th-day{width:82px;text-align:center;}.m1-th-date{width:105px;text-align:center;}.m1-th-events{text-align:right;padding-right:14px;}.m1-table td{padding:6px 10px;vertical-align:middle;color:#e4e4e7;letter-spacing:normal !important;word-spacing:normal !important;}.m1-table tr:nth-child(even) td{background-color:#151515;}.m1-day-col{font-weight:700;color:#ffffff;width:82px;font-size:0.72rem;vertical-align:middle;text-align:center;letter-spacing:normal !important;word-spacing:normal !important;}.m1-date-col{width:105px;vertical-align:middle;text-align:center;line-height:1.15;}.m1-date-greg{display:block;font-family:'Outfit',sans-serif;font-size:0.72rem;font-weight:700;color:#f4f4f5;direction:ltr;text-align:center;unicode-bidi:isolate;white-space:nowrap;}.m1-date-hijri{display:block;font-size:0.64rem;color:#71717a;direction:rtl;text-align:center;margin-top:1px;line-height:1.15;unicode-bidi:isolate;white-space:nowrap;}.m1-events-cell{vertical-align:middle;padding:5px 10px;}.m1-table tr.m1-row-passed td{background-color:#0f0f0f !important;border-bottom:1px solid #202020 !important;border-left:1px solid #202020 !important;opacity:0.65;box-shadow:none !important;}.m1-table tr.m1-row-passed .m1-day-col,.m1-table tr.m1-row-passed .m1-date-greg,.m1-table tr.m1-row-passed .m1-date-hijri{color:#71717a !important;}.m1-table tr.m1-row-passed .m1-single-title,.m1-table tr.m1-row-passed .m1-card-title{color:#a1a1aa !important;font-weight:normal !important;text-decoration:none !important;}.m1-table tr.m1-row-passed .m1-single-title bdi,.m1-table tr.m1-row-passed .m1-card-title bdi{position:relative;display:inline-block;}.m1-table tr.m1-row-passed .m1-single-title bdi::after,.m1-table tr.m1-row-passed .m1-card-title bdi::after{content:'';position:absolute;left:-4px;right:-4px;top:52%;height:1px;background:#71717a;border-radius:1px;pointer-events:none;}.m1-table tr.m1-row-passed .m1-multi-card{background:#141414 !important;border-color:#242424 !important;box-shadow:none !important;}.m1-single-event{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;box-sizing:border-box;padding:1px 0;}.m1-single-title{font-size:0.70rem;font-weight:700;color:#ffffff;line-height:1.35;flex:1;min-width:0;text-align:right;letter-spacing:normal !important;word-spacing:normal !important;}.m1-single-badges{display:flex;align-items:center;gap:5px;flex-shrink:0;}.m1-events-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;width:100%;align-items:stretch;padding:2px 0;}.m1-multi-card{background:#222222;border:1px solid #303030;border-radius:6px;padding:5px 8px;display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:8px;box-sizing:border-box;min-height:28px;height:100%;box-shadow:none !important;}.m1-multi-card .m1-card-title{font-size:0.67rem;font-weight:700;color:#ffffff;line-height:1.25;flex:1;min-width:0;text-align:right;letter-spacing:normal !important;word-spacing:normal !important;}.m1-multi-card .m1-card-badges{display:flex;align-items:center;gap:4px;flex-shrink:0;}.m1-type-badge{display:inline-block;font-size:0.58rem;font-weight:600;padding:2px 6px;border-radius:4px;white-space:nowrap;}.m1-countdown-badge{display:inline-block;font-size:0.58rem;font-weight:600;padding:2px 6px;border-radius:4px;white-space:nowrap;}.m1-badge-exam{background:#242424;color:#e4e4e7;border:1px solid #333333;}.m1-badge-holiday{background:#242424;color:#e4e4e7;border:1px solid #333333;}.m1-badge-payment{background:#242424;color:#e4e4e7;border:1px solid #333333;}.m1-countdown-urgent{background:#2e2e2e;color:#ffffff;border:1px solid #4a4a4a;font-weight:700;}.m1-countdown-soon{background:#1c1c1c;color:#d4d4d8;border:1px solid #2e2e2e;}.m1-countdown-normal{background:#171717;color:#a1a1aa;border:1px solid #262626;}.m1-countdown-passed{background:transparent;color:#71717a;border:1px dashed #333333;}.print-ann-box{display:flow-root;margin-top:10px;background:#181818;border:1px solid #2a2a2a;border-right:4px solid #52525b;border-radius:8px;padding:8px 12px 7px 10px;box-shadow:none !important;page-break-inside:avoid;position:relative;}.print-ann-time-badge{float:left;margin:0 10px 4px 0;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.14);color:#d4d4d8;padding:2px 8px;border-radius:5px;font-size:0.65rem;font-weight:600;white-space:nowrap;display:inline-flex;align-items:center;line-height:1.4;}.a4-print-sheet .print-ann-content{font-size:0.72rem;color:#d4d4d8;line-height:1.45;}.a4-print-sheet .print-ann-content p{margin-top:0 !important;margin-bottom:4px !important;line-height:1.4 !important;}.a4-print-sheet .print-ann-content p:last-child,.a4-print-sheet .print-ann-content ul:last-child,.a4-print-sheet .print-ann-content ol:last-child,.a4-print-sheet .print-ann-content>*:last-child{margin-bottom:0 !important;}.a4-print-sheet .print-ann-content p:empty,.a4-print-sheet .print-ann-content br:last-child{display:none !important;}.print-notes-box{margin-top:10px;background:#181818;border:1px solid #2a2a2a;border-right:4px solid #52525b;border-radius:8px;padding:7px 12px 6px 12px;box-shadow:none !important;page-break-inside:avoid;}.print-notes-title{font-size:0.74rem;color:#f3f4f6;display:block;margin-bottom:4px;font-weight:700;}.print-notes-content{font-size:0.72rem;color:#d4d4d8;line-height:1.45;}.doc-footer{margin-top:16px;padding-top:10px;border-top:1px solid #2a2a2a;display:flex;justify-content:space-between;align-items:center;font-size:0.70rem;color:#71717a;page-break-inside:avoid;break-inside:avoid;}.doc-footer-right{font-family:'Outfit',sans-serif;font-weight:700;color:#a1a1aa;direction:ltr;}.doc-footer-left{font-family:'Outfit',sans-serif;font-weight:600;color:#71717a;direction:ltr;white-space:nowrap !important;}.a4-print-sheet,.a4-print-sheet *{-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important;}";

const DENT_A4_PRINT_LIGHT_CSS = " .a4-print-sheet,.a4-print-sheet *{box-sizing:border-box;letter-spacing:normal !important;word-spacing:normal !important;box-shadow:none !important;-webkit-box-shadow:none !important;filter:none !important;}.a4-print-sheet table,.a4-print-sheet thead,.a4-print-sheet tbody,.a4-print-sheet tfoot,.a4-print-sheet tr,.a4-print-sheet th,.a4-print-sheet td{border-color:#e4e4e7 !important;outline:none !important;box-shadow:none !important;}.a4-print-sheet{font-family:'Cairo',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background-color:#ffffff !important;background-image:none !important;color:#18181b;direction:rtl;font-size:12px;box-sizing:border-box !important;width:860px !important;min-width:860px !important;max-width:860px !important;padding:16mm 20mm !important;margin:0 auto !important;border-radius:0;box-shadow:none !important;border:1px solid #e4e4e7;-webkit-text-size-adjust:100% !important;text-size-adjust:100% !important;-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important;}@media print{@page{size:A4 portrait;margin:0;}.no-print{display:none !important;}.a4-print-sheet{box-sizing:border-box !important;width:100% !important;min-width:100% !important;max-width:100% !important;padding:16mm 20mm !important;margin:0 auto !important;box-shadow:none !important;border:none !important;border-radius:0 !important;background-color:#ffffff !important;background-image:none !important;}}.doc-header{display:flex;align-items:center;justify-content:space-between;padding-bottom:12px;border-bottom:2px solid #e4e4e7;margin-bottom:16px;}.doc-titles{text-align:right;}.doc-main-heading{font-size:1.30rem !important;font-weight:900 !important;color:#09090b !important;line-height:1.25 !important;margin:0 0 4px 0 !important;letter-spacing:normal !important;word-spacing:normal !important;white-space:nowrap !important;display:block !important;}.doc-sub-heading{font-size:0.78rem !important;color:#52525b !important;font-weight:700 !important;margin:0 !important;text-align:right !important;letter-spacing:normal !important;word-spacing:normal !important;white-space:nowrap !important;display:block !important;}.doc-meta-badge{text-align:left;direction:ltr;display:flex;flex-direction:column;align-items:flex-start;gap:4px;}.doc-meta-badge .period{display:inline-block;background:#f4f4f5;border:1px solid #e4e4e7;padding:4px 10px;border-radius:6px;font-size:0.74rem;font-weight:700;color:#09090b;font-family:'Outfit',sans-serif;white-space:nowrap !important;box-shadow:none !important;}.doc-meta-badge .subperiod{display:block;font-size:0.70rem;color:#71717a;font-weight:600;text-align:left;direction:rtl;white-space:nowrap !important;}.m1-week-block{margin-bottom:14px;background:#ffffff;border:1px solid #e4e4e7;border-radius:8px;overflow:hidden;box-shadow:none !important;page-break-inside:avoid;break-inside:avoid;}.m1-week-header{background:#f4f4f5;color:#09090b;padding:7px 14px;font-size:0.78rem;font-weight:700;display:flex;justify-content:space-between;align-items:center;white-space:nowrap !important;line-height:1.4;min-height:36px;box-sizing:border-box;border:none !important;border-bottom:1px solid #e4e4e7 !important;letter-spacing:normal !important;word-spacing:normal !important;}.m1-week-header span{white-space:nowrap !important;display:inline-flex;align-items:center;}.m1-table{width:100%;border:none !important;border-collapse:collapse !important;border-spacing:0 !important;font-size:0.72rem;background:#ffffff !important;}.m1-table thead{border:none !important;border-bottom:1px solid #e4e4e7 !important;}.m1-table tbody{border:none !important;}.m1-table tr{page-break-inside:avoid;break-inside:avoid;border:none !important;}.m1-table th,.m1-table td{border-top:none !important;border-right:none !important;border-left:1px solid #e4e4e7 !important;border-bottom:1px solid #e4e4e7 !important;}.m1-table th:first-child,.m1-table td:first-child{border-right:none !important;}.m1-table th:last-child,.m1-table td:last-child{border-left:none !important;}.m1-table tr:last-child td{border-bottom:none !important;padding-top:6px !important;padding-bottom:7px !important;}.m1-table tr:last-child .m1-single-event,.m1-table tr:last-child .m1-events-grid{padding-bottom:2px !important;margin-bottom:0 !important;}.m1-table th{background:#fafafa !important;color:#52525b;font-weight:700;padding:7px 12px;font-size:0.70rem;white-space:nowrap;letter-spacing:normal !important;word-spacing:normal !important;}.m1-th-day{width:82px;text-align:center;}.m1-th-date{width:105px;text-align:center;}.m1-th-events{text-align:right;padding-right:14px;}.m1-table td{padding:6px 10px;vertical-align:middle;color:#18181b;letter-spacing:normal !important;word-spacing:normal !important;}.m1-table tr:nth-child(even) td{background-color:#fafafa;}.m1-day-col{font-weight:700;color:#09090b;width:82px;font-size:0.72rem;vertical-align:middle;text-align:center;letter-spacing:normal !important;word-spacing:normal !important;}.m1-date-col{width:105px;vertical-align:middle;text-align:center;line-height:1.15;}.m1-date-greg{display:block;font-family:'Outfit',sans-serif;font-size:0.72rem;font-weight:700;color:#09090b;direction:ltr;text-align:center;unicode-bidi:isolate;white-space:nowrap;}.m1-date-hijri{display:block;font-size:0.64rem;color:#71717a;direction:rtl;text-align:center;margin-top:1px;line-height:1.15;unicode-bidi:isolate;white-space:nowrap;}.m1-events-cell{vertical-align:middle;padding:5px 10px;}.m1-table tr.m1-row-passed td{background-color:#f4f4f5 !important;border-bottom:1px solid #e4e4e7 !important;border-left:1px solid #e4e4e7 !important;opacity:0.7;box-shadow:none !important;}.m1-table tr.m1-row-passed .m1-day-col,.m1-table tr.m1-row-passed .m1-date-greg,.m1-table tr.m1-row-passed .m1-date-hijri{color:#a1a1aa !important;}.m1-table tr.m1-row-passed .m1-single-title,.m1-table tr.m1-row-passed .m1-card-title{color:#71717a !important;font-weight:normal !important;text-decoration:none !important;}.m1-table tr.m1-row-passed .m1-single-title bdi,.m1-table tr.m1-row-passed .m1-card-title bdi{position:relative;display:inline-block;}.m1-table tr.m1-row-passed .m1-single-title bdi::after,.m1-table tr.m1-row-passed .m1-card-title bdi::after{content:'';position:absolute;left:-4px;right:-4px;top:52%;height:1px;background:#a1a1aa;border-radius:1px;pointer-events:none;}.m1-table tr.m1-row-passed .m1-multi-card{background:#f4f4f5 !important;border-color:#e4e4e7 !important;box-shadow:none !important;}.m1-single-event{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;box-sizing:border-box;padding:1px 0;}.m1-single-title{font-size:0.70rem;font-weight:700;color:#09090b;line-height:1.35;flex:1;min-width:0;text-align:right;letter-spacing:normal !important;word-spacing:normal !important;}.m1-single-badges{display:flex;align-items:center;gap:5px;flex-shrink:0;}.m1-events-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;width:100%;align-items:stretch;padding:2px 0;}.m1-multi-card{background:#ffffff;border:1px solid #e4e4e7;border-radius:6px;padding:5px 8px;display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:8px;box-sizing:border-box;min-height:28px;height:100%;box-shadow:none !important;}.m1-multi-card .m1-card-title{font-size:0.67rem;font-weight:700;color:#09090b;line-height:1.25;flex:1;min-width:0;text-align:right;letter-spacing:normal !important;word-spacing:normal !important;}.m1-multi-card .m1-card-badges{display:flex;align-items:center;gap:4px;flex-shrink:0;}.m1-type-badge{display:inline-block;font-size:0.58rem;font-weight:600;padding:2px 6px;border-radius:4px;white-space:nowrap;}.m1-countdown-badge{display:inline-block;font-size:0.58rem;font-weight:600;padding:2px 6px;border-radius:4px;white-space:nowrap;}.m1-badge-exam{background:#f4f4f5;color:#18181b;border:1px solid #d4d4d8;}.m1-badge-holiday{background:#f4f4f5;color:#18181b;border:1px solid #d4d4d8;}.m1-badge-payment{background:#f4f4f5;color:#18181b;border:1px solid #d4d4d8;}.m1-countdown-urgent{background:#e4e4e7;color:#09090b;border:1px solid #a1a1aa;font-weight:700;}.m1-countdown-soon{background:#f4f4f5;color:#27272a;border:1px solid #d4d4d8;}.m1-countdown-normal{background:#fafafa;color:#52525b;border:1px solid #e4e4e7;}.m1-countdown-passed{background:transparent;color:#a1a1aa;border:1px dashed #d4d4d8;}.print-ann-box{display:flow-root;margin-top:10px;background:#fafafa;border:1px solid #e4e4e7;border-right:4px solid #71717a;border-radius:8px;padding:8px 12px 7px 10px;box-shadow:none !important;page-break-inside:avoid;position:relative;}.print-ann-time-badge{float:left;margin:0 10px 4px 0;background:#f4f4f5;border:1px solid #d4d4d8;color:#52525b;padding:2px 8px;border-radius:5px;font-size:0.65rem;font-weight:600;white-space:nowrap;display:inline-flex;align-items:center;line-height:1.4;}.a4-print-sheet .print-ann-content{font-size:0.72rem;color:#27272a;line-height:1.45;}.a4-print-sheet .print-ann-content p{margin-top:0 !important;margin-bottom:4px !important;line-height:1.4 !important;}.a4-print-sheet .print-ann-content p:last-child,.a4-print-sheet .print-ann-content ul:last-child,.a4-print-sheet .print-ann-content ol:last-child,.a4-print-sheet .print-ann-content>*:last-child{margin-bottom:0 !important;}.a4-print-sheet .print-ann-content p:empty,.a4-print-sheet .print-ann-content br:last-child{display:none !important;}.print-notes-box{margin-top:10px;background:#fafafa;border:1px solid #e4e4e7;border-right:4px solid #71717a;border-radius:8px;padding:7px 12px 6px 12px;box-shadow:none !important;page-break-inside:avoid;}.print-notes-title{font-size:0.74rem;color:#09090b;display:block;margin-bottom:4px;font-weight:700;}.print-notes-content{font-size:0.72rem;color:#27272a;line-height:1.45;}.doc-footer{margin-top:16px;padding-top:10px;border-top:1px solid #e4e4e7;display:flex;justify-content:space-between;align-items:center;font-size:0.70rem;color:#71717a;page-break-inside:avoid;break-inside:avoid;}.doc-footer-right{font-family:'Outfit',sans-serif;font-weight:700;color:#52525b;direction:ltr;}.doc-footer-left{font-family:'Outfit',sans-serif;font-weight:600;color:#71717a;direction:ltr;white-space:nowrap !important;}.a4-print-sheet,.a4-print-sheet *{-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important;}";

const DENT_EVENT_TYPES = {
    quiz: { label: 'كويز', badgeClass: 'badge-type-quiz', printClass: 'm1-badge-exam' },
    assessment: { label: 'اسسمنت', badgeClass: 'badge-type-assessment', printClass: 'm1-badge-exam' },
    research: { label: 'بحث / مشروع', badgeClass: 'badge-type-research', printClass: 'm1-badge-exam' },
    homework: { label: 'واجب', badgeClass: 'badge-type-homework', printClass: 'm1-badge-exam' },
    exam: { label: 'اختبار', badgeClass: 'badge-type-exam', printClass: 'm1-badge-exam' },
    midterm: { label: 'اختبار نصفي', badgeClass: 'badge-type-midterm', printClass: 'm1-badge-exam' },
    final: { label: 'اختبار نهائي', badgeClass: 'badge-type-final', printClass: 'm1-badge-exam' },
    deadline: { label: 'موعد نهائي', badgeClass: 'badge-type-deadline', printClass: 'm1-badge-exam' },
    holiday: { label: 'إجازة رسمية', badgeClass: 'badge-type-holiday', printClass: 'm1-badge-holiday' },
    payment: { label: 'مكافأة', badgeClass: 'badge-type-payment', printClass: 'm1-badge-payment' },
    start: { label: 'بداية دراسة', badgeClass: 'badge-type-start', printClass: 'm1-badge-holiday' },
    other: { label: 'أخرى', badgeClass: 'badge-type-other', printClass: 'm1-badge-exam' },
    defaultEvent: { label: 'حدث', badgeClass: 'badge-type-other', printClass: 'm1-badge-exam' }
};

const DENT_MONTHS_HIJRI = [
    'محرم', 'صفر', 'ربيع الأول', 'ربيع الآخر', 'جمادى الأولى', 'جمادى الآخرة',
    'رجب', 'شعبان', 'رمضان', 'شوال', 'ذو القعدة', 'ذو الحجة'
];
const DENT_MONTHS_GREG_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const DENT_MONTHS_GREG_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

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

function formatAnnouncementsDateTooltip(timestamp) {
    if (!timestamp) return '';
    try {
        const d = new Date(Number(timestamp) * 1000);
        return d.toLocaleDateString('ar-EG', { year: 'numeric', month: 'numeric', day: 'numeric' });
    } catch(e) {
        return '';
    }
}

const ScheduleApp = {
    getScheduleId: function() {
        if (window.dentScheduleId && window.dentScheduleId !== 'global') {
            return window.dentScheduleId;
        }
        try {
            const raw = localStorage.getItem('dent2025_selection');
            if (raw) {
                const sel = JSON.parse(raw);
                if (sel && sel.specialty && sel.semester !== undefined) {
                    const yr = (sel.year !== undefined && sel.year !== null && sel.year !== '') ? sel.year : (sel.specialty === 'pre-med' ? 1 : 3);
                    return `${sel.specialty}_y${yr}_s${sel.semester}`;
                }
            }
        } catch(e) {}

        // Fallback default: Dentistry, Year 3, Semester 1 (Primary portal cohort)
        const defaultSel = { specialty: 'dentistry', year: 3, semester: 1 };
        try {
            localStorage.setItem('dent2025_selection', JSON.stringify(defaultSel));
        } catch(e) {}
        return 'dentistry_y3_s1';
    },
    scheduleId: 'dentistry_y3_s1',
    apiUrl: window.location.origin + '/schedule_backend.php',
    containerId: 'schedule-content',
    typeColors: {
        'start': 'var(--color-start)',
        'holiday': 'var(--color-holiday)',
        'payment': 'var(--color-payment)',
        'exam': 'var(--color-exam)',
        'other': 'var(--color-other)'
    },
    getEventTypeMeta: function(ev) {
        if (!ev) return DENT_EVENT_TYPES.defaultEvent;
        const typeKey = (ev.type || '').toLowerCase();

        if (ev.type_label && String(ev.type_label).trim()) {
            const meta = DENT_EVENT_TYPES[typeKey];
            return {
                label: String(ev.type_label).trim(),
                badgeClass: meta ? meta.badgeClass : 'badge-type-custom',
                printClass: meta ? meta.printClass : 'm1-badge-exam'
            };
        }

        if (DENT_EVENT_TYPES[typeKey]) return DENT_EVENT_TYPES[typeKey];

        const title = (ev.title || '').toLowerCase();
        if (title.includes('كويز') || title.includes('quiz')) return DENT_EVENT_TYPES.quiz;
        if (title.includes('واجب') || title.includes('رسم') || title.includes('homework')) return DENT_EVENT_TYPES.homework;
        if (title.includes('اسسمنت') || title.includes('تقييم') || title.includes('assessment')) return DENT_EVENT_TYPES.assessment;
        if (title.includes('بحث') || title.includes('مشروع') || title.includes('research')) return DENT_EVENT_TYPES.research;
        if (title.includes('نهائ') || title.includes('فاينل') || title.includes('final')) return DENT_EVENT_TYPES.final;
        if (title.includes('نصفي') || title.includes('ميد') || title.includes('midterm')) return DENT_EVENT_TYPES.midterm;

        if (typeKey && typeKey !== 'other') {
            return { label: ev.type, badgeClass: 'badge-type-custom', printClass: 'm1-badge-exam' };
        }
        return DENT_EVENT_TYPES.defaultEvent;
    },
    getEventDisplayPriority: function(ev) {
        if (!ev) return 99;
        const typeKey = String(ev.type || '').toLowerCase();
        const typeOrder = {
            final: 0,
            midterm: 1,
            exam: 2,
            quiz: 3,
            assessment: 3,
            deadline: 4,
            research: 4,
            homework: 4,
            custom: 5,
            other: 6,
            start: 7,
            holiday: 8,
            payment: 9
        };
        const base = (typeKey in typeOrder) ? typeOrder[typeKey] : 5;
        return base + (ev.is_global ? 20 : 0);
    },
    sortDayEvents: function(events) {
        return [...events].sort((a, b) => {
            const diff = this.getEventDisplayPriority(a) - this.getEventDisplayPriority(b);
            if (diff !== 0) return diff;
            return (a.date || '').localeCompare(b.date || '');
        });
    },
    toggleCustomTypeInput: function(val) {
        const wrap = document.getElementById('ev-custom-type-wrap');
        const input = document.getElementById('ev-custom-type');
        if (wrap) {
            if (val === 'custom') {
                wrap.style.display = 'block';
                if (input) input.focus();
            } else {
                wrap.style.display = 'none';
            }
        }
    },
    hijriMonths: DENT_MONTHS_HIJRI,
    formatHijriDate: function(hijriString) {
        if (!hijriString) return '';
        const parts = hijriString.split(' - ');
        
        let parsedDates = [];
        parts.forEach(part => {
            const dateParts = part.trim().split(/[\/\-]/);
            if (dateParts.length >= 2) {
                let monthIndex = parseInt(dateParts[1], 10) - 1;
                let day = parseInt(dateParts[2], 10) || parseInt(dateParts[0], 10);
                // Sometimes format is YYYY/MM/DD, sometimes DD/MM/YYYY
                if (dateParts.length === 3) {
                    if (parseInt(dateParts[0], 10) > 1000) {
                        day = parseInt(dateParts[2], 10);
                    } else {
                        day = parseInt(dateParts[0], 10);
                    }
                }
                
                if (monthIndex >= 0 && monthIndex < 12) {
                    parsedDates.push({ day, monthStr: this.hijriMonths[monthIndex] });
                }
            }
        });
        
        if (parsedDates.length === 2 && parsedDates[0].monthStr === parsedDates[1].monthStr) {
            return `${parsedDates[0].day} - ${parsedDates[1].day} ${parsedDates[0].monthStr}`;
        }
        
        return parsedDates.map(d => `${d.day} ${d.monthStr}`).join(' - ');
    },
    parseLocalDate: function(dateString) {
        if (!dateString) return null;
        const str = dateString.includes('T') ? dateString : dateString + 'T00:00:00';
        const d = new Date(str);
        return isNaN(d.getTime()) ? null : d;
    },
    hijriFromGregorian: function(dateString) {
        if (!dateString) return '';
        const dateObj = this.parseLocalDate(dateString);
        if (!dateObj || isNaN(dateObj.getTime())) return '';
        try {
            const parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(dateObj);
            const val = {};
            parts.forEach(p => { val[p.type] = p.value; });
            return val.year + '/' + val.month + '/' + val.day;
        } catch(e) { return ''; }
    },
    updateHijriPreview: function() {
        const dateInput = document.getElementById('ev-date');
        const preview = document.getElementById('ev-hijri-preview');
        if (!preview) return;
        if (!dateInput || !dateInput.value) { preview.textContent = '—'; return; }
        preview.textContent = this.hijriFromGregorian(dateInput.value) || '—';
    },
    formatDate: function(dateString, endDateString = null) {
        if (!dateString) return '';
        const options = { weekday: 'long', month: 'long', day: 'numeric' };
        const dateObj = this.parseLocalDate(dateString);
        if (!dateObj) return dateString;
        let formatted = dateObj.toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', options);
        if (endDateString) {
            const endDateObj = this.parseLocalDate(endDateString);
            if (endDateObj) {
                formatted += ' - ' + endDateObj.toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', options);
            }
        }
        return formatted;
    },
    gregorianMonthsAR: DENT_MONTHS_GREG_AR,
    gregorianMonthsEN: DENT_MONTHS_GREG_EN,
    getMonthName: function(dateString) {
        const dateObj = this.parseLocalDate(dateString);
        if (!dateObj) return '';
        const m = dateObj.getMonth();
        const y = dateObj.getFullYear();
        return `${this.gregorianMonthsEN[m]} ${y}`; // Just the English, Hijri will be appended in render
    },
    init: async function() {
        try {
            this.scheduleId = this.getScheduleId();

            // Clear any legacy stale global cache so user is never stuck on 2 events
            try {
                localStorage.removeItem('dent2025_schedule_global');
                localStorage.removeItem('dent2025_schedule_undefined_yundefined_sundefined');
            } catch(e) {}

            if (!this.adminPassword) {
                this.adminPassword = sessionStorage.getItem('dent2025_schedule_admin_pass') || sessionStorage.getItem('dent2025_admin_pass') || null;
            }
            const cacheKey = 'dent2025_schedule_' + this.scheduleId;
            const cachedData = localStorage.getItem(cacheKey); // Persist across closed tabs
            const cacheBuster = '&nocache=1&_t=' + Date.now();

            if (cachedData) {
                try {
                    this.eventsData = JSON.parse(cachedData);
                    this.render(this.eventsData);
                } catch(e) {
                    try { localStorage.removeItem(cacheKey); } catch(err) {}
                }
                // Background fetch to keep cache updated silently
                fetch(this.apiUrl + '?schedule_id=' + this.scheduleId + cacheBuster)
                    .then(r => r.json())
                    .then(res => { 
                        if(res.success && res.data) {
                            const freshJson = JSON.stringify(res.data);
                            if (freshJson !== cachedData) {
                                localStorage.setItem(cacheKey, freshJson);
                                this.eventsData = res.data;
                                this.render(this.eventsData); // Re-render if data changed
                                if (this.adminPassword) {
                                    this.renderAdminControls();
                                }
                            }
                        }
                    })
                    .catch(e => {});
                return;
            }

            const response = await fetch(this.apiUrl + '?schedule_id=' + this.scheduleId + cacheBuster);
            if (!response.ok) {
                throw new Error('Network response was not ok, status: ' + response.status);
            }
            const result = await response.json();
            if (result.success && result.data) {
                this.eventsData = result.data; // Store events
                localStorage.setItem(cacheKey, JSON.stringify(this.eventsData));
                this.render(this.eventsData);
                if (this.adminPassword) {
                    this.renderAdminControls();
                }
            } else {
                this.showError('لا توجد بيانات متاحة. (' + (result.message || 'Unknown error') + ')');
            }
        } catch (error) {
            this.showError('حدث خطأ: ' + error.message + '<br><small>يرجى التأكد من مسار الملف في السيرفر.</small>');
        }
    },
    render: function(events) {
        const container = document.getElementById(this.containerId);
        if (!container) return;
        container.innerHTML = '';
        if (events.length === 0) {
            this.showError('التقويم فارغ حالياً.');
            return;
        }
        this.calculateStats(events);

        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const isAdmin = !!(this.adminPassword || sessionStorage.getItem('dent2025_schedule_admin_pass') || sessionStorage.getItem('dent2025_admin_pass'));
        const hiddenIds = this._getHiddenIds();

        const groupedEvents = {};
        let totalVisibleEvents = 0;
        
        // Anchor semester start to Sunday 2026-08-23 (Week 1), ensuring consistent week numbering
        // across all views regardless of past events expiration (Week 7 begins Sunday 2026-10-04, Week 8 begins Sunday 2026-10-11).
        let startSunday = new Date(2026, 7, 23);
        startSunday.setHours(0, 0, 0, 0);

        events.forEach(ev => {
            // Hidden events: skip entirely for students; admin sees them below with an unhide button
            if (hiddenIds.has(String(ev.id)) && !isAdmin) return;
            let isVisible = true;
            let isEndedPast3Days = false;
            let isCohortEndedPast7Days = false;
            
            let daysSinceEnd = 0;
            if (ev.end_date) {
                const ed = this.parseLocalDate(ev.end_date);
                if (ed) {
                    ed.setHours(23, 59, 59, 999);
                    daysSinceEnd = (today - ed) / (1000 * 60 * 60 * 24);
                }
            } else {
                const d = this.parseLocalDate(ev.date);
                if (d) {
                    d.setHours(23, 59, 59, 999);
                    daysSinceEnd = (today - d) / (1000 * 60 * 60 * 24);
                }
            }

            if (daysSinceEnd > 3) {
                isEndedPast3Days = true;
                isVisible = false;
            }

            if (isVisible) totalVisibleEvents++;
            
            if (isEndedPast3Days) return;

            const dateObj = this.parseLocalDate(ev.date) || new Date();
            
            const dayOfWeek = dateObj.getDay();
            const sundayDate = new Date(dateObj);
            sundayDate.setDate(dateObj.getDate() - dayOfWeek);
            sundayDate.setHours(0,0,0,0);
            
            const weekNum = Math.floor((sundayDate - startSunday) / (1000 * 60 * 60 * 24 * 7)) + 1;
            
            const sunDay = sundayDate.getDate();
            const sunMonth = this.gregorianMonthsAR[sundayDate.getMonth()];
            const sunYear = sundayDate.getFullYear();
            
            const weekKey = `${sunYear}-${String(sundayDate.getMonth()).padStart(2, '0')}-${String(sunDay).padStart(2, '0')}`;
            const weekName = `الأسبوع ${weekNum} — ${sunMonth}`;
            
            if (!groupedEvents[weekKey]) {
                groupedEvents[weekKey] = {
                    events: [],
                    headerLabel: weekName,
                    hijriLabel: ''
                };
            }

            ev._isEndedPast3Days = isEndedPast3Days;
            groupedEvents[weekKey].events.push(ev);
            
            if (!groupedEvents[weekKey].hijriLabel) {
                if (ev.hijri) {
                    const rawParts = ev.hijri.split(/[\/\-]/);
                    if (rawParts.length >= 2) {
                        let hYear = rawParts[0];
                        let mStr = rawParts[1];
                        if (parseInt(rawParts[0], 10) < 100 && parseInt(rawParts[2] || '0', 10) > 1000) {
                            hYear = rawParts[2];
                            mStr = rawParts[1];
                        }
                        const mIndex = parseInt(mStr, 10) - 1;
                        if (mIndex >= 0 && mIndex < 12) {
                            groupedEvents[weekKey].hijriLabel = `${this.hijriMonths[mIndex]} ${hYear}هـ`;
                        }
                    }
                }
                if (!groupedEvents[weekKey].hijriLabel) {
                    const hDateStr = this.hijriFromGregorian(sundayDate.toISOString().substring(0, 10));
                    if (hDateStr) {
                        const parts = hDateStr.split('/');
                        if (parts.length >= 2) {
                            const mIndex = parseInt(parts[1], 10) - 1;
                            if (mIndex >= 0 && mIndex < 12) {
                                groupedEvents[weekKey].hijriLabel = `${this.hijriMonths[mIndex]} ${parts[0]}هـ`;
                            }
                        }
                    }
                }
            }
        });

        if (totalVisibleEvents === 0) {
            container.innerHTML = '<div class="schedule-loading">لا توجد أحداث قادمة حالياً.</div>';
            return;
        }

        // Object.keys(groupedEvents) is naturally sorted if we use YYYY-MM-DD string format
        const sortedWeeks = Object.keys(groupedEvents).sort();

        sortedWeeks.forEach(weekKey => {
            const groupData = groupedEvents[weekKey];
            if (!groupData.events || groupData.events.length === 0) return;
            const monthSection = document.createElement('div');
            monthSection.className = 'timeline-month';
            const monthHeader = document.createElement('div');
            monthHeader.className = 'month-header';
            if (groupData.hijriLabel) {
                monthHeader.innerHTML = `<div class="month-header-content" dir="rtl"><span class="month-header-title">${dentEscapeHtml(groupData.headerLabel)}</span><span class="month-header-sep">•</span><span class="month-header-hijri">${dentEscapeHtml(groupData.hijriLabel)}</span></div>`;
            } else {
                monthHeader.innerHTML = `<div class="month-header-content" dir="rtl"><span class="month-header-title">${dentEscapeHtml(groupData.headerLabel)}</span></div>`;
            }
            monthSection.appendChild(monthHeader);
            const timelineEvents = document.createElement('div');
            timelineEvents.className = 'timeline-events';
            const daysInWeek = {};
            groupData.events.forEach(ev => {
                const dDate = this.parseLocalDate(ev.date) || new Date();
                const dayName = dDate.toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { weekday: 'long' });
                
                const monthShort = this.gregorianMonthsEN[dDate.getMonth()].substring(0,3);
                let gregDateStr = `${dDate.getDate()} ${monthShort}`;
                
                if (ev.end_date) {
                    const eDate = this.parseLocalDate(ev.end_date);
                    if (eDate) {
                        const eMonthShort = this.gregorianMonthsEN[eDate.getMonth()].substring(0,3);
                        if (monthShort === eMonthShort) {
                            gregDateStr = `${dDate.getDate()} - ${eDate.getDate()} ${monthShort}`;
                        } else {
                            gregDateStr += ` - ${eDate.getDate()} ${eMonthShort}`;
                        }
                    }
                }
                
                const formattedHijri = this.formatHijriDate(ev.hijri);
                
                const dayKey = `${gregDateStr}|${dayName}`;
                if (!daysInWeek[dayKey]) {
                    daysInWeek[dayKey] = {
                        dayName, gregDateStr, formattedHijri,
                        events: []
                    };
                }
                daysInWeek[dayKey].events.push(ev);
            });
            
            Object.values(daysInWeek).forEach(dayData => {
                const eventWrapper = document.createElement('div');
                eventWrapper.className = 'event';
                
                let cardsHtml = '';
                let allPassed = true;
                let hasHighlight = false;
                const sortedDayEvents = this.sortDayEvents(dayData.events);
                
                sortedDayEvents.forEach((ev, index) => {
                    // Calculate countdown badge
                    let badgeHtml = '';
                    let badgeClass = '';
                    
                    const sDate = this.parseLocalDate(ev.date);
                    if (sDate) sDate.setHours(0, 0, 0, 0);
                    const eDate = ev.end_date ? this.parseLocalDate(ev.end_date) : null;
                    if (eDate) eDate.setHours(0, 0, 0, 0);

                    if (sDate) {
                        if (eDate && eDate > sDate) {
                            // Multi-day event
                            if (today > eDate) {
                                badgeHtml = 'انتهى';
                            } else if (today >= sDate && today <= eDate) {
                                badgeHtml = 'جارية الآن';
                                badgeClass = 'urgent';
                                hasHighlight = true;
                            } else {
                                const daysLeft = Math.round((sDate - today) / (1000 * 60 * 60 * 24));
                                if (daysLeft === 1) {
                                    badgeHtml = 'غداً';
                                    badgeClass = 'warning';
                                } else if (daysLeft === 2) {
                                    badgeHtml = 'بعد يومين';
                                    badgeClass = 'warning';
                                } else if (daysLeft >= 3 && daysLeft <= 10) {
                                    badgeHtml = `بعد ${daysLeft} أيام`;
                                } else {
                                    badgeHtml = `بعد ${daysLeft} يوماً`;
                                }
                            }
                        } else {
                            // Single-day event
                            const daysLeft = Math.round((sDate - today) / (1000 * 60 * 60 * 24));
                            if (daysLeft < 0) {
                                badgeHtml = 'انتهى';
                            } else if (daysLeft === 0) {
                                badgeHtml = 'اليوم';
                                badgeClass = 'urgent';
                                hasHighlight = true;
                            } else if (daysLeft === 1) {
                                badgeHtml = 'غداً';
                                badgeClass = 'warning';
                            } else if (daysLeft === 2) {
                                badgeHtml = 'بعد يومين';
                                badgeClass = 'warning';
                            } else if (daysLeft >= 3 && daysLeft <= 10) {
                                badgeHtml = `بعد ${daysLeft} أيام`;
                            } else {
                                badgeHtml = `بعد ${daysLeft} يوماً`;
                            }
                        }
                    }
                    
                    if (badgeHtml !== 'انتهى') {
                        allPassed = false;
                    }

                    let adminButtons = '';
                    if (this.adminPassword) {
                        const isGlobal = !!ev.is_global;
                        const eventSchedId = ev.schedule_id || (isGlobal ? 'global' : this.scheduleId);
                        const escapedId = dentEscapeHtml(ev.id);
                        const isHidden = hiddenIds.has(String(ev.id));
                        const hideTitle = isHidden ? 'إظهار الحدث' : 'إخفاء الحدث';
                        const hideIcon = isHidden
                            ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`
                            : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;
                        const hideAction = isHidden
                            ? `ScheduleApp.unhideEvent('${escapedId}')`
                            : `ScheduleApp.hideEvent('${escapedId}')`;
                        adminButtons = `
                            <div class="event-admin-actions">
                                <button class="event-edit-btn" title="تعديل الحدث" onclick="ScheduleApp.showEditModal('${escapedId}')">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
                                </button>
                                <button class="event-edit-btn" title="${hideTitle}" onclick="${hideAction}" style="opacity:${isHidden ? '1' : '0.6'}; color:${isHidden ? 'var(--dent-accent-warning-bright)' : 'var(--dent-text-secondary)'};">
                                    ${hideIcon}
                                </button>
                                <button class="event-delete-btn" title="حذف الحدث" onclick="ScheduleApp.deleteEvent('${escapedId}', ${isGlobal ? 'true' : 'false'}, '${eventSchedId}')">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"></path></svg>
                                </button>
                            </div>`;
                    }

                    let extraBadgeClass = badgeClass ? `badge-${badgeClass}` : '';
                    const isNationalDay = ev.id === 'evt_hol_national' || (ev.title && ev.title.includes('اليوم الوطني'));
                    const nationalDayCardClass = isNationalDay ? ' event-card-national-day' : '';
                    const isHiddenCard = hiddenIds.has(String(ev.id));
                    const hiddenCardStyle = isHiddenCard ? ' style="opacity:0.35; filter:grayscale(0.6); border-style:dashed;"' : '';
                    const hiddenBadge = isHiddenCard ? `<span class="badge" style="background:var(--dent-accent-warning-bg);color:var(--dent-accent-warning-bright);border:1px solid var(--dent-accent-warning-border);font-size:0.65rem;">مخفي</span>` : '';
                    
                    const typeMeta = this.getEventTypeMeta(ev);
                    let typeBadgeHtml = '';
                    if (typeMeta && typeMeta.label && typeMeta.label !== 'أخرى' && typeMeta.label !== 'حدث') {
                        typeBadgeHtml = `<span class="badge ${typeMeta.badgeClass}">${dentEscapeHtml(typeMeta.label)}</span>`;
                    }

                    cardsHtml += `
                        <div class="event-card${nationalDayCardClass}" id="event-${ev.id}"${hiddenCardStyle}>
                            <div class="event-info" style="flex: 1; min-width: 0;">
                                <h3 class="event-title" dir="auto">${dentEscapeHtml(ev.title)}</h3>
                            </div>
                            <div class="event-badges">
                                ${hiddenBadge}
                                ${typeBadgeHtml}
                                ${index === sortedDayEvents.length - 1 ? `<span class="badge ${extraBadgeClass}">${badgeHtml}</span>` : ''}
                                ${adminButtons}
                            </div>
                        </div>
                    `;
                });
                
                if (allPassed) eventWrapper.classList.add('passed');
                if (hasHighlight) eventWrapper.classList.add('highlight');
                const isDayNationalDay = dayData.events.some(e => e.id === 'evt_hol_national' || (e.title && e.title.includes('اليوم الوطني')));
                if (isDayNationalDay) eventWrapper.classList.add('event-national-day');
                
                eventWrapper.innerHTML = `
                    <div class="event-date">
                        <div class="date-main">
                            <span class="day-name">${dayData.dayName}</span>
                            <span class="gregorian" dir="ltr">${dayData.gregDateStr}</span>
                        </div>
                        ${dayData.formattedHijri ? `<span class="hijri">${dayData.formattedHijri}</span>` : ''}
                    </div>
                    <div class="event-dot"></div>
                    <div class="event-cards-group">
                        ${cardsHtml}
                    </div>
                `;
                timelineEvents.appendChild(eventWrapper);
            });
            monthSection.appendChild(timelineEvents);
            container.appendChild(monthSection);
        });
    },
    calculateStats: function(events) {
        const statsEl = document.getElementById('schedule-stats');
        if (statsEl) statsEl.style.display = 'grid';
        
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        let closestExam = null;
        let nextVacation = null;
        let currentVacation = null;
        let finalsEvent = null;
        let startEvent = null;
        
        const isTest = (ev) => {
            if (!ev || !ev.title) return false;
            const t = ev.title.toLowerCase();
            const id = (ev.id || '').toLowerCase();
            const type = (ev.type || '').toLowerCase();
            const typeLabel = (ev.type_label || '').toLowerCase();

            // Non-test event types
            if (type === 'holiday' || type === 'payment' || type === 'start') {
                return false;
            }
            if ((type === 'homework' || type === 'research') && !t.includes('اختبار') && !t.includes('امتحان') && !t.includes('كويز') && !t.includes('quiz') && !t.includes('ميد') && !t.includes('midterm')) {
                return false;
            }
            if ((t.includes('واجب') || t.includes('تكليف') || t.includes('مشروع') || t.includes('تقرير') || t.includes('بحث')) && !t.includes('اختبار') && !t.includes('امتحان') && !t.includes('كويز') && !t.includes('quiz') && !t.includes('ميد') && !t.includes('midterm')) {
                return false;
            }

            // Test event types
            if (type === 'exam' || type === 'quiz' || type === 'midterm' || type === 'final' || type === 'assessment' || type === 'test') {
                return true;
            }

            // Test type labels
            if (typeLabel.includes('كويز') || typeLabel.includes('اختبار') || typeLabel.includes('امتحان') || typeLabel.includes('ميد') || typeLabel.includes('فاينل') || typeLabel.includes('نهائ') || typeLabel.includes('نصف') || typeLabel.includes('اسسمنت') || typeLabel.includes('تقييم') || typeLabel.includes('quiz') || typeLabel.includes('exam') || typeLabel.includes('midterm')) {
                return true;
            }

            // Test titles & ids
            if (t.includes('كويز') || t.includes('quiz') || id.includes('quiz') || id.includes('exam') || id.includes('midterm') || id.includes('test')) {
                return true;
            }
            if (t.includes('اختبار') || t.includes('امتحان') || t.includes('ميد') || t.includes('midterm') || t.includes('فاينل') || t.includes('نهائ') || t.includes('final') || t.includes('اسسمنت') || t.includes('assessment') || t.includes('أوسكي') || t.includes('اوسكي') || t.includes('osce') || t.includes('شفوي') || t.includes('oral exam')) {
                return true;
            }

            return false;
        };

        events.forEach(ev => {
            const evDate = this.parseLocalDate(ev.date);
            if (evDate) evDate.setHours(0, 0, 0, 0);
            
            if (ev.type === 'start') startEvent = ev;
            if (ev.id === 'evt_exam_final' || ev.type === 'final' || (ev.title && (ev.title.includes('نهائ') || ev.title.includes('فاينل')))) finalsEvent = ev;
            else if (!finalsEvent && ev.type === 'exam') finalsEvent = ev;
            
            if (evDate && evDate >= today) {
                if (isTest(ev)) {
                    if (!closestExam) {
                        closestExam = ev;
                    } else {
                        const existingDate = this.parseLocalDate(closestExam.date);
                        if (existingDate && evDate < existingDate) {
                            closestExam = ev;
                        }
                    }
                }
                if (ev.type === 'holiday') {
                    if (!nextVacation) {
                        nextVacation = ev;
                    } else {
                        const existingVacDate = this.parseLocalDate(nextVacation.date);
                        if (existingVacDate && evDate < existingVacDate) {
                            nextVacation = ev;
                        }
                    }
                }
            }
            
            if (ev.type === 'holiday' && ev.end_date) {
                const s = this.parseLocalDate(ev.date); if (s) s.setHours(0,0,0,0);
                const e = this.parseLocalDate(ev.end_date); if (e) e.setHours(0,0,0,0);
                if (s && e && today >= s && today <= e) currentVacation = ev;
            }
        });

        const elExam = document.getElementById('val-exam');
        const elExamName = document.getElementById('val-exam-name');
        const statExamCard = document.getElementById('stat-exam');
        const elExamTitle = statExamCard ? statExamCard.querySelector('.stat-title') : null;
        if (elExamTitle) elExamTitle.innerText = 'أقرب اختبار';

        if (closestExam) {
            const cDate = this.parseLocalDate(closestExam.date);
            if (cDate) cDate.setHours(0, 0, 0, 0);
            const diffTime = cDate ? Math.abs(cDate - today) : 0;
            const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
            if (elExam) {
                let diffDaysText = '';
                if (diffDays === 0) diffDaysText = 'اليوم';
                else if (diffDays === 1) diffDaysText = 'غداً';
                else if (diffDays === 2) diffDaysText = 'بعد يومين';
                else if (diffDays >= 3 && diffDays <= 10) diffDaysText = `بعد ${diffDays} أيام`;
                else diffDaysText = `بعد ${diffDays} يوماً`;
                elExam.innerText = diffDaysText;
                elExam.style.color = '';
            }
            if (elExamName) {
                elExamName.innerText = `(${closestExam.title})`;
                elExamName.title = closestExam.title;
            }
            if (statExamCard) {
                statExamCard.style.cursor = 'pointer';
                statExamCard.title = `انقر للانتقال إلى: ${closestExam.title}`;
                statExamCard.onclick = () => {
                    const targetCard = document.getElementById(`event-${closestExam.id}`);
                    if (targetCard) {
                        targetCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        targetCard.classList.add('highlight');
                        setTimeout(() => targetCard.classList.remove('highlight'), 2500);
                    }
                };
            }
        } else {
            if (elExam) {
                elExam.innerText = 'لا يوجد';
                elExam.style.color = '';
            }
            if (elExamName) {
                elExamName.innerText = 'لا توجد اختبارات قادمة';
                elExamName.title = '';
            }
            if (statExamCard) {
                statExamCard.onclick = null;
                statExamCard.style.cursor = 'default';
                statExamCard.title = '';
            }
        }

        const elDays = document.getElementById('val-days');
        const elDaysSub = document.querySelector('#val-days + .stat-subvalue');
        
        let lastEvent = events.length > 0 ? events[events.length - 1] : null;
        let semesterEndDate = null;
        if (finalsEvent) {
            semesterEndDate = this.parseLocalDate(finalsEvent.end_date || finalsEvent.date);
        } else if (lastEvent) {
            semesterEndDate = this.parseLocalDate(lastEvent.end_date || lastEvent.date);
        }
        if (semesterEndDate) semesterEndDate.setHours(0, 0, 0, 0);

        const startDate = startEvent ? this.parseLocalDate(startEvent.date) : null;

        if (currentVacation) {
            if (semesterEndDate) {
                if (today <= semesterEndDate) {
                    const diffTime = Math.abs(semesterEndDate - today);
                    const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
                    if (elDays) elDays.innerText = diffDays;
                } else {
                    if (elDays) elDays.innerText = '0';
                }
            }
        } else if (startDate && today < startDate) {
            if (elDays) elDays.innerText = 'لم يبدأ';
            if (elDaysSub) elDaysSub.innerText = 'في الفصل الدراسي';
        } else if (semesterEndDate && today > semesterEndDate) {
            if (elDays) elDays.innerText = '0';
        } else {
            if (semesterEndDate) {
                const diffTime = Math.abs(semesterEndDate - today);
                const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
                if (elDays) elDays.innerText = diffDays;
                if (elDaysSub) elDaysSub.innerText = 'في الفصل الدراسي';
            }
        }

        const elVacation = document.getElementById('val-vacation');
        const elVacationTitle = elVacation && elVacation.previousElementSibling && elVacation.previousElementSibling.previousElementSibling 
            ? elVacation.previousElementSibling.previousElementSibling 
            : (elVacation ? elVacation.closest('.stat-card')?.querySelector('.stat-title') : null);
        const elVacationName = document.getElementById('val-vacation-name');
        
        if (currentVacation && currentVacation.end_date) {
            if (elVacationTitle) elVacationTitle.innerText = 'نهاية الإجازة';
            const eDate = this.parseLocalDate(currentVacation.end_date);
            if (eDate) {
                eDate.setHours(0,0,0,0);
                const diffTime = Math.abs(eDate - today);
                const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
                if (elVacation) elVacation.innerText = diffDays + ' يوم';
            }
            if (elVacationName) elVacationName.innerText = currentVacation.title;
        } else if (nextVacation) {
            if (elVacationTitle) elVacationTitle.innerText = 'الإجازة القادمة';
            const nDate = this.parseLocalDate(nextVacation.date);
            if (nDate) {
                nDate.setHours(0,0,0,0);
                const diffTime = Math.abs(nDate - today);
                const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
                if (elVacation) elVacation.innerText = diffDays + ' يوم';
            }
            if (elVacationName) elVacationName.innerText = '(' + nextVacation.title + ')';
        } else {
            if (elVacationTitle) elVacationTitle.innerText = 'الإجازة القادمة';
            if (elVacation) elVacation.innerText = 'انتهت';
            if (elVacationName) elVacationName.innerText = '';
        }
    },
    showError: function(message) {
        const container = document.getElementById(this.containerId);
        if (container) {
            container.innerHTML = '<div class="schedule-error">' + message + '</div>';
        }
    },
    // HIDDEN EVENTS (localStorage, per-browser, admin-only toggle)
    _hiddenStorageKey: 'dent2025_hidden_events',
    _getHiddenIds: function() {
        try { return new Set(JSON.parse(localStorage.getItem(this._hiddenStorageKey) || '[]')); } catch(e) { return new Set(); }
    },
    _setHiddenIds: function(set) {
        try { localStorage.setItem(this._hiddenStorageKey, JSON.stringify([...set])); } catch(e) {}
    },
    hideEvent: function(id) {
        const s = this._getHiddenIds();
        s.add(String(id));
        this._setHiddenIds(s);
        this.render(this.eventsData);
        this.renderAdminControls();
    },
    unhideEvent: function(id) {
        const s = this._getHiddenIds();
        s.delete(String(id));
        this._setHiddenIds(s);
        this.render(this.eventsData);
        this.renderAdminControls();
    },
    unhideAllEvents: function() {
        this._setHiddenIds(new Set());
        this.render(this.eventsData);
        this.renderAdminControls();
    },

    // ADMIN FUNCTIONS
    adminPassword: null,
    enableAdminMode: function(password) {
        this.adminPassword = password;
        if (this.eventsData) {
            this.render(this.eventsData);
            this.renderAdminControls();
        }
    },
    renderAdminControls: function() {
        let app = document.getElementById('dent-schedule-app');
        let existingBtn = document.getElementById('dent-add-event-btn');
        let existingLogoutBtn = document.getElementById('dent-logout-btn');
        if (existingBtn) existingBtn.remove();
        if (existingLogoutBtn) existingLogoutBtn.remove();

        let addBtn = document.createElement('button');
        addBtn.id = 'dent-add-event-btn';
        addBtn.innerHTML = '+ إضافة حدث جديد';
        addBtn.style.cssText = 'width: 100%; padding: 12px 20px; background: var(--dent-bg-button); color: var(--dent-text-primary); border: 1px solid var(--dent-border-card); border-radius: 12px; font-size: 0.95rem; cursor: pointer; margin-bottom: 12px; font-family: inherit; font-weight: 600; transition: all 0.2s; display: flex; align-items: center; justify-content: center; gap: 8px;';
        addBtn.onmouseover = () => { addBtn.style.background = 'var(--dent-border-card)'; addBtn.style.borderColor = 'var(--dent-border-hover)'; addBtn.style.transform = 'translateY(-1px)'; };
        addBtn.onmouseout = () => { addBtn.style.background = 'var(--dent-bg-button)'; addBtn.style.borderColor = 'var(--dent-border-card)'; addBtn.style.transform = 'none'; };
        addBtn.onclick = () => this.showAddModal();
        
        let logoutBtn = document.createElement('button');
        logoutBtn.id = 'dent-logout-btn';
        logoutBtn.innerHTML = 'تسجيل الخروج من الإدارة';
        logoutBtn.style.cssText = 'width: 100%; padding: 10px; background: var(--dent-accent-danger-bg); color: var(--dent-accent-danger); border: 1px solid var(--dent-accent-danger-border); border-radius: 10px; font-size: 0.85rem; cursor: pointer; margin-bottom: 20px; font-family: inherit; font-weight: 500; transition: all 0.2s;';
        logoutBtn.onmouseover = () => logoutBtn.style.background = 'rgba(239, 68, 68, 0.25)';
        logoutBtn.onmouseout = () => logoutBtn.style.background = 'var(--dent-accent-danger-bg)';
        logoutBtn.onclick = () => {
            this.adminPassword = null;
            sessionStorage.removeItem('dent2025_schedule_admin_pass');
            sessionStorage.removeItem('dent2025_admin_pass');
            sessionStorage.removeItem('dent2025_permissions');
            sessionStorage.removeItem('dent2025_passkey_info');
            let lock = document.querySelector('.dent-schedule-secret-lock');
            if(lock) { lock.style.display = 'flex'; }
            this.render(this.eventsData);
            document.getElementById('dent-add-event-btn')?.remove();
            logoutBtn.remove();
            if (typeof window.dentReloadQuizBank === 'function') {
                try { window.dentReloadQuizBank(); } catch(e) {}
            }
            try {
                window.dispatchEvent(new CustomEvent('dent2025:auth-changed', {
                    detail: { authenticated: false }
                }));
            } catch(e) {}
        };

        // Insert right after the stats bar
        let stats = document.getElementById('schedule-stats');
        stats.parentNode.insertBefore(logoutBtn, stats.nextSibling);
        stats.parentNode.insertBefore(addBtn, stats.nextSibling);

        // Hidden events button (only if any are hidden)
        let existingHiddenBtn = document.getElementById('dent-hidden-events-btn');
        if (existingHiddenBtn) existingHiddenBtn.remove();
        const hiddenIds = this._getHiddenIds();
        if (hiddenIds.size > 0) {
            const hiddenBtn = document.createElement('button');
            hiddenBtn.id = 'dent-hidden-events-btn';
            hiddenBtn.innerHTML = `👁 الأحداث المخفية (${hiddenIds.size})`;
            hiddenBtn.style.cssText = 'width: 100%; padding: 10px; background: var(--dent-accent-warning-bg); color: var(--dent-accent-warning-bright); border: 1px solid var(--dent-accent-warning-border); border-radius: 10px; font-size: 0.85rem; cursor: pointer; margin-bottom: 10px; font-family: inherit; font-weight: 500; transition: all 0.2s;';
            hiddenBtn.onmouseover = () => hiddenBtn.style.background = 'rgba(245, 158, 11, 0.22)';
            hiddenBtn.onmouseout = () => hiddenBtn.style.background = 'var(--dent-accent-warning-bg)';
            hiddenBtn.onclick = () => this._showHiddenEventsPanel();
            stats.parentNode.insertBefore(hiddenBtn, addBtn.nextSibling);
        }
    },

    _showHiddenEventsPanel: function() {
        let panel = document.getElementById('dent-hidden-panel');
        if (panel) { panel.remove(); return; }
        const hiddenIds = this._getHiddenIds();
        if (hiddenIds.size === 0) return;

        const hiddenEvents = (this.eventsData || []).filter(ev => hiddenIds.has(String(ev.id)));

        panel = document.createElement('div');
        panel.id = 'dent-hidden-panel';
        panel.style.cssText = 'background:var(--dent-bg-modal); border:1px solid var(--dent-accent-warning-border); border-radius:12px; padding:14px; margin-bottom:12px; direction:rtl;';

        let rows = hiddenEvents.map(ev => `
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:7px 0; border-bottom:1px solid var(--dent-border-subtle);">
                <span style="font-size:0.80rem; color:var(--dent-text-primary); flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${dentEscapeHtml(ev.title)}</span>
                <button onclick="ScheduleApp.unhideEvent('${dentEscapeHtml(ev.id)}')" style="flex-shrink:0; font-size:0.72rem; color:var(--dent-accent-warning-bright); background:var(--dent-accent-warning-bg); border:1px solid var(--dent-accent-warning-border); border-radius:6px; padding:3px 9px; cursor:pointer; font-family:inherit; white-space:nowrap;">إظهار</button>
            </div>
        `).join('');

        panel.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                <span style="font-size:0.80rem; font-weight:700; color:var(--dent-accent-warning-bright);">الأحداث المخفية</span>
                <button onclick="ScheduleApp.unhideAllEvents()" style="font-size:0.70rem; color:var(--dent-text-secondary); background:transparent; border:none; cursor:pointer; font-family:inherit; text-decoration:underline;">إظهار الكل</button>
            </div>
            ${rows}
        `;

        const addBtn = document.getElementById('dent-add-event-btn');
        if (addBtn) addBtn.parentNode.insertBefore(panel, addBtn.nextSibling);
    },
    showEventModal: function(existingEvent = null) {
        const isEdit = !!(existingEvent && existingEvent.id);
        const eventId = isEdit ? existingEvent.id : '';
        const modalTitle = isEdit ? 'تعديل الحدث في التقويم' : 'إضافة حدث جديد للتقويم';
        const submitBtnText = isEdit ? 'حفظ التعديلات' : 'حفظ الحدث';
        
        const titleVal = isEdit ? dentEscapeHtml(existingEvent.title || '') : '';
        const standardTypes = ['quiz', 'assessment', 'research', 'homework', 'exam', 'midterm', 'final', 'deadline', 'holiday', 'payment', 'start', 'other'];
        const isCustomType = isEdit && (existingEvent.type === 'custom' || (!standardTypes.includes(existingEvent.type) && existingEvent.type) || !!existingEvent.type_label);
        const effectiveType = isCustomType ? 'custom' : (isEdit ? (existingEvent.type || 'other') : 'quiz');
        const customTypeVal = isCustomType ? (existingEvent.type_label || existingEvent.type || '') : '';

        const dateVal = isEdit ? (existingEvent.date || '') : '';
        const endDateVal = isEdit ? (existingEvent.end_date || '') : '';
        const isGlobal = isEdit ? !!existingEvent.is_global : (this.scheduleId === 'global');
        const schedIdVal = isEdit ? (existingEvent.schedule_id || (isGlobal ? 'global' : this.scheduleId)) : this.scheduleId;

        let modal = document.getElementById('dent-admin-modal');
        if (modal) modal.remove();

        modal = document.createElement('div');
        modal.id = 'dent-admin-modal';
        modal.style.cssText = 'position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(10, 10, 15, 0.85); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); z-index: 9999999; display: flex; justify-content: center; align-items: center; direction: rtl; font-family: \'Outfit\', \'Noto Kufi Arabic\', sans-serif; padding: 16px; box-sizing: border-box;';
        modal.innerHTML = `
            <style>
                #dent-admin-modal input[type="date"] {
                    -webkit-appearance: none !important;
                    appearance: none !important;
                    color-scheme: dark !important;
                    color: var(--dent-text-primary) !important;
                    background-color: var(--dent-bg-input) !important;
                    border: 1px solid var(--dent-border-card) !important;
                    border-radius: 10px !important;
                    height: 44px !important;
                    min-height: 44px !important;
                    padding: 0 8px !important;
                    font-size: 0.82rem !important;
                    font-family: inherit !important;
                    box-sizing: border-box !important;
                    direction: rtl !important;
                    text-align: right !important;
                }
                #dent-admin-modal input[type="date"]::-webkit-date-and-time-value {
                    text-align: right !important;
                    min-height: 44px !important;
                    line-height: 44px !important;
                    margin: 0 !important;
                    color: var(--dent-text-primary) !important;
                }
                #dent-admin-modal input[type="date"]::-webkit-calendar-picker-indicator {
                    filter: invert(1) !important;
                    opacity: 0.75 !important;
                    cursor: pointer !important;
                }
            </style>
            <div style="background: var(--dent-bg-modal); border: 1px solid var(--dent-border-card); border-radius: 18px; padding: 24px; width: 100%; max-width: 440px; box-shadow: 0 25px 60px rgba(0,0,0,0.8); color: var(--dent-text-primary); box-sizing: border-box;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 16px; border-bottom: 1px solid var(--dent-border-subtle); padding-bottom: 12px; gap: 8px;">
                    <div style="flex:1;">
                        <h3 style="margin: 0; font-size: 1.1rem; font-weight: 700; color: var(--dent-text-primary);">${modalTitle}</h3>
                    </div>
                    <button type="button" onclick="document.getElementById('dent-admin-modal').remove()" style="background:var(--dent-bg-pill); border:1px solid var(--dent-border-card); color:var(--dent-text-secondary); width:34px; height:34px; border-radius:10px; display:flex; align-items:center; justify-content:center; font-size:1.2rem; cursor:pointer; flex-shrink:0; transition:all 0.2s;" onmouseover="this.style.background='var(--dent-border-card)'; this.style.color='var(--dent-text-primary)';" onmouseout="this.style.background='var(--dent-bg-pill)'; this.style.color='var(--dent-text-secondary)';">×</button>
                </div>
                
                <input type="hidden" id="ev-id" value="${dentEscapeHtml(eventId)}">

                <div style="margin-bottom: 14px;">
                    <label style="font-size:0.8rem; color:var(--dent-text-secondary); font-weight:600; display:block; margin-bottom:5px;">عنوان الحدث</label>
                    <input type="text" id="ev-title" value="${titleVal}" placeholder="عنوان الحدث (مثال: بداية الاختبارات)" style="width: 100%; height: 44px; padding: 0 14px; background: var(--dent-bg-input); border: 1px solid var(--dent-border-card); border-radius: 10px; color: var(--dent-text-primary); font-size: 0.9rem; font-family: inherit; box-sizing: border-box; outline: none; transition: all 0.2s;" onfocus="this.style.borderColor='var(--dent-border-focus)';" onblur="this.style.borderColor='var(--dent-border-card)';">
                </div>
                
                <div style="margin-bottom: 14px;">
                    <label style="font-size:0.8rem; color:var(--dent-text-secondary); font-weight:600; display:block; margin-bottom:5px;">نوع الحدث</label>
                    <select id="ev-type" onchange="ScheduleApp.toggleCustomTypeInput(this.value)" style="width: 100%; height: 44px; padding: 0 14px; background: var(--dent-bg-input); border: 1px solid var(--dent-border-card); border-radius: 10px; color: var(--dent-text-primary); font-size: 0.9rem; font-family: inherit; box-sizing: border-box; outline: none; transition: all 0.2s; color-scheme: dark;" onfocus="this.style.borderColor='var(--dent-border-focus)';" onblur="this.style.borderColor='var(--dent-border-card)';">
                        <option value="quiz"${effectiveType === 'quiz' ? ' selected' : ''}>كويز</option>
                        <option value="assessment"${effectiveType === 'assessment' ? ' selected' : ''}>اسسمنت / تقييم</option>
                        <option value="research"${effectiveType === 'research' ? ' selected' : ''}>بحث / مشروع</option>
                        <option value="homework"${effectiveType === 'homework' ? ' selected' : ''}>واجب / تكليف</option>
                        <option value="exam"${effectiveType === 'exam' ? ' selected' : ''}>اختبار</option>
                        <option value="midterm"${effectiveType === 'midterm' ? ' selected' : ''}>اختبار نصفي</option>
                        <option value="final"${effectiveType === 'final' ? ' selected' : ''}>اختبار نهائي</option>
                        <option value="deadline"${effectiveType === 'deadline' ? ' selected' : ''}>موعد نهائي</option>
                        <option value="holiday"${effectiveType === 'holiday' ? ' selected' : ''}>إجازة</option>
                        <option value="payment"${effectiveType === 'payment' ? ' selected' : ''}>مكافأة</option>
                        <option value="start"${effectiveType === 'start' ? ' selected' : ''}>بداية دراسة</option>
                        <option value="other"${effectiveType === 'other' ? ' selected' : ''}>أخرى</option>
                        <option value="custom"${effectiveType === 'custom' ? ' selected' : ''}>نوع مخصص (كتابة يدوية)...</option>
                    </select>
                    <div id="ev-custom-type-wrap" style="display: ${effectiveType === 'custom' ? 'block' : 'none'}; margin-top: 8px;">
                        <input type="text" id="ev-custom-type" value="${dentEscapeHtml(customTypeVal)}" placeholder="اكتب نوع الحدث المخصص (مثال: بريزنتيشن، معمل، تسليم حالة...)" style="width: 100%; height: 40px; padding: 0 12px; background: var(--dent-bg-canvas-subtle); border: 1px dashed var(--dent-border-hover); border-radius: 8px; color: var(--dent-text-primary); font-size: 0.85rem; font-family: inherit; box-sizing: border-box; outline: none; transition: all 0.2s;" onfocus="this.style.borderColor='var(--dent-border-focus)';" onblur="this.style.borderColor='var(--dent-border-hover)';">
                    </div>
                </div>

                <div style="display: flex; gap: 10px; margin-bottom: 20px; width: 100%;">
                    <div style="flex:1; min-width: 0;">
                        <label style="font-size:0.78rem; color:var(--dent-text-secondary); font-weight:600; display:block; margin-bottom:5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">تاريخ البداية (ميلادي)</label>
                        <input type="date" id="ev-date" value="${dateVal}" style="width: 100%;" onfocus="this.style.borderColor='var(--dent-border-focus)';" onblur="this.style.borderColor='var(--dent-border-card)';">
                    </div>
                    <div style="flex:1; min-width: 0;">
                        <label style="font-size:0.78rem; color:var(--dent-text-secondary); font-weight:600; display:block; margin-bottom:5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">تاريخ النهاية (اختياري)</label>
                        <input type="date" id="ev-end" value="${endDateVal}" style="width: 100%;" onfocus="this.style.borderColor='var(--dent-border-focus)';" onblur="this.style.borderColor='var(--dent-border-card)';">
                    </div>
                </div>
                
                <div style="display: flex; gap: 10px;">
                    <button type="button" id="dent-submit-event-btn" onclick="ScheduleApp.submitSaveEvent()" style="flex: 2; height: 44px; background: var(--dent-border-hover); color: var(--dent-text-primary); border: 1px solid var(--dent-border-card); border-radius: 10px; cursor: pointer; font-family: inherit; font-weight: 600; font-size: 0.92rem; transition: all 0.2s; display:flex; align-items:center; justify-content:center;" onmouseover="this.style.background='var(--dent-border-focus)';" onmouseout="this.style.background='var(--dent-border-hover)';">${submitBtnText}</button>
                    <button type="button" onclick="document.getElementById('dent-admin-modal').remove()" style="flex: 1; height: 44px; background: var(--dent-bg-button); border: 1px solid var(--dent-border-card); color: var(--dent-text-secondary); border-radius: 10px; cursor: pointer; font-family: inherit; font-weight: 500; font-size: 0.88rem; transition: all 0.2s; display:flex; align-items:center; justify-content:center;" onmouseover="this.style.background='var(--dent-border-card)'; this.style.color='var(--dent-text-primary)';" onmouseout="this.style.background='var(--dent-bg-button)'; this.style.color='var(--dent-text-secondary)';">إلغاء</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
    },
    showAddModal: function() {
        this.showEventModal(null);
    },
    showEditModal: function(id) {
        if (!this.eventsData || !this.eventsData.length) {
            alert('بيانات الأحداث غير متوفرة حالياً.');
            return;
        }
        const ev = this.eventsData.find(e => String(e.id) === String(id));
        if (!ev) {
            alert('الحدث المطلوب غير موجود.');
            return;
        }
        this.showEventModal(ev);
    },
    submitSaveEvent: function() {
        const idInput = document.getElementById('ev-id');
        const id = idInput ? idInput.value.trim() : '';
        const isEdit = !!id;

        const title = (document.getElementById('ev-title')?.value || '').trim();
        const typeSelect = document.getElementById('ev-type');
        let selectedType = typeSelect ? typeSelect.value : 'other';
        let typeLabel = null;

        if (selectedType === 'custom') {
            const customInput = document.getElementById('ev-custom-type');
            const customVal = (customInput ? customInput.value : '').trim();
            if (customVal) {
                selectedType = 'custom';
                typeLabel = customVal;
            } else {
                selectedType = 'other';
                typeLabel = 'أخرى';
            }
        } else {
            const selectedOpt = typeSelect ? typeSelect.options[typeSelect.selectedIndex] : null;
            if (selectedOpt) {
                typeLabel = selectedOpt.text.trim();
            }
        }

        const date = (document.getElementById('ev-date')?.value || '').trim();
        const end_date = (document.getElementById('ev-end')?.value || '').trim();
        let hijri = date ? this.hijriFromGregorian(date) : '';
        if (end_date) {
            const endHijri = this.hijriFromGregorian(end_date);
            if (endHijri) {
                hijri = hijri ? `${hijri} - ${endHijri}` : endHijri;
            }
        }

        if (!title || !date) {
            alert('العنوان وتاريخ البداية مطلوبان!');
            return;
        }

        let isGlobal = false;
        let targetSchedId = this.scheduleId;
        if (isEdit) {
            const origEv = (this.eventsData || []).find(e => String(e.id) === String(id));
            if (origEv) {
                isGlobal = !!origEv.is_global;
                targetSchedId = origEv.schedule_id || (isGlobal ? 'global' : this.scheduleId);
            }
        } else {
            isGlobal = (this.scheduleId === 'global');
        }

        const payload = {
            action: isEdit ? 'edit' : 'add',
            password: this.adminPassword,
            schedule_id: targetSchedId,
            is_global: isGlobal,
            title: title,
            type: selectedType,
            type_label: typeLabel,
            date: date,
            end_date: end_date || null,
            hijri: hijri
        };
        if (isEdit) {
            payload.id = id;
        }

        const submitBtn = document.getElementById('dent-submit-event-btn');
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.innerText = 'جاري الحفظ...';
        }

        fetch(this.apiUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload)
        }).then(r => r.json()).then(res => {
            if (res.success) {
                localStorage.removeItem('dent2025_schedule_' + this.scheduleId);
                sessionStorage.removeItem('dent2025_schedule_global');
                const m = document.getElementById('dent-admin-modal');
                if (m) m.remove();
                this.init(); // Reload from server
            } else {
                alert('فشل الحفظ: ' + (res.message || 'Unknown error'));
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.innerText = isEdit ? 'حفظ التعديلات' : 'حفظ الحدث';
                }
            }
        }).catch(err => {
            console.error('Schedule save error:', err);
            alert('تعذر الاتصال بالخادم لحفظ الحدث.');
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.innerText = isEdit ? 'حفظ التعديلات' : 'حفظ الحدث';
            }
        });
    },
    submitAddEvent: function() {
        this.submitSaveEvent();
    },
    deleteEvent: function(id, isGlobal, targetScheduleId) {
        if(!confirm('هل أنت متأكد من حذف هذا الحدث؟')) return;
        const schedId = (isGlobal || targetScheduleId === 'global') ? 'global' : (targetScheduleId || this.scheduleId);
        fetch(this.apiUrl, {
            method: 'DELETE',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                password: this.adminPassword,
                schedule_id: schedId,
                is_global: !!isGlobal,
                id: id
            })
        }).then(r => r.json()).then(res => {
            if(res.success) {
                localStorage.removeItem('dent2025_schedule_' + this.scheduleId);
                sessionStorage.removeItem('dent2025_schedule_global');
                this.init(); // Reload
            } else {
                alert('فشل الحذف: ' + (res.message || 'Unknown error'));
            }
        }).catch(err => {
            console.error('Schedule delete error:', err);
            alert('تعذر الاتصال بالخادم لحذف الحدث.');
        });
    },

    // PRINT FEATURE — configurable week range
    _prefetchedAnnouncements: null,
    _printStartSunday: null,   // null = default (smart start: next Sunday if Thu-Sat, else this Sunday)
    _printWeekCount: 3,        // 3 or 4
    _printTheme: 'dark',       // 'dark' or 'light'

    _setPrintTheme: function(theme) {
        this._printTheme = (theme === 'light') ? 'light' : 'dark';
        try { localStorage.setItem('dent_print_theme', this._printTheme); } catch(e) {}
        this._updatePrintThemeUI();
    },

    _updatePrintThemeUI: function() {
        const darkBtn = document.getElementById('dent-theme-btn-dark');
        const lightBtn = document.getElementById('dent-theme-btn-light');
        if (!darkBtn || !lightBtn) return;
        const isLight = (this._printTheme === 'light');
        darkBtn.style.background = isLight ? 'transparent' : 'var(--dent-bg-button)';
        darkBtn.style.color = isLight ? 'var(--dent-text-secondary)' : 'var(--dent-text-primary)';
        darkBtn.style.boxShadow = isLight ? 'none' : '0 2px 6px rgba(0,0,0,0.2)';
        lightBtn.style.background = isLight ? 'var(--dent-bg-button)' : 'transparent';
        lightBtn.style.color = isLight ? 'var(--dent-text-primary)' : 'var(--dent-text-secondary)';
        lightBtn.style.boxShadow = isLight ? '0 2px 6px rgba(0,0,0,0.2)' : 'none';
    },

    prefetchPrintAnnouncements: async function() {
        try {
            let sel = {};
            try { sel = JSON.parse(localStorage.getItem('dent2025_selection') || '{}'); } catch(e) {}
            let spec = sel.specialty;
            let yr = sel.year;
            let sem = sel.semester;
            if (!spec && this.scheduleId && this.scheduleId !== 'global') {
                const parts = this.scheduleId.match(/^([a-z\-]+)_y(\d+)_s(\d+)$/);
                if (parts) {
                    spec = parts[1];
                    yr = parts[2];
                    sem = parts[3];
                }
            }
            if (!spec) {
                spec = 'dentistry'; yr = 3; sem = 1;
            }
            const apiBase = (typeof API_BASE !== 'undefined' ? API_BASE : window.location.origin);
            const res = await fetch(`${apiBase}/announcements_api.php?specialty=${encodeURIComponent(spec)}&year=${encodeURIComponent(yr)}&semester=${encodeURIComponent(sem)}&_t=${Date.now()}`);
            const data = await res.json();
            if (data && data.success && data.data && data.data.content) {
                const raw = String(data.data.content).trim();
                if (raw && raw !== 'لا يوجد إعلانات حالياً.' && raw !== '<p></p>' && raw !== '<br>') {
                    const annData = {
                        content: raw,
                        last_updated: Number(data.data.last_updated) || 0
                    };
                    this._prefetchedAnnouncements = annData;
                    return annData;
                }
            }
            this._prefetchedAnnouncements = null;
        } catch(e) {
            this._prefetchedAnnouncements = null;
        }
        return null;
    },

    openPrintModal: function() {
        let modal = document.getElementById('dent-print-schedule-modal');
        if (modal) modal.remove();

        // Start prefetching announcements and scripts immediately in background for ultra-fast export
        this._prefetchedAnnouncements = null;
        this.prefetchPrintAnnouncements();
        this.loadHtmlToImage().catch(() => {});
        this.loadJsPdf().catch(() => {});

        modal = document.createElement('div');
        modal.id = 'dent-print-schedule-modal';
        modal.style.cssText = 'position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(10, 10, 15, 0.85); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); z-index: 9999999; display: flex; justify-content: center; align-items: center; direction: rtl; font-family: \'Outfit\', \'Noto Kufi Arabic\', sans-serif; padding: 16px; box-sizing: border-box;';
        modal.innerHTML = `
            <style>@keyframes dentSpin { to { transform: rotate(360deg); } }</style>
            <div style="background: var(--dent-bg-modal); border: 1px solid var(--dent-border-card); border-radius: 18px; padding: 24px; width: 100%; max-width: 460px; box-shadow: 0 25px 60px rgba(0,0,0,0.8); color: var(--dent-text-primary); box-sizing: border-box;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 18px; border-bottom: 1px solid var(--dent-border-subtle); padding-bottom: 12px;">
                    <h3 style="margin: 0; font-size: 1.05rem; font-weight: 700; color: var(--dent-text-primary);">تصدير التقويم</h3>
                    <button type="button" onclick="document.getElementById('dent-print-schedule-modal').remove()" style="background:var(--dent-bg-pill); border:1px solid var(--dent-border-card); color:var(--dent-text-secondary); width:34px; height:34px; border-radius:10px; display:flex; align-items:center; justify-content:center; font-size:1.2rem; cursor:pointer; transition:all 0.2s;" onmouseover="this.style.background='var(--dent-border-card)'; this.style.color='var(--dent-text-primary)';" onmouseout="this.style.background='var(--dent-bg-pill)'; this.style.color='var(--dent-text-secondary)';">×</button>
                </div>

                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 4px;">
                    <button type="button" id="dent-exec-print-btn" onclick="ScheduleApp.executeSaveAsPdf()" style="width: 100%; height: 48px; min-height: 48px; background: var(--dent-bg-button); color: var(--dent-text-primary); border: 1px solid var(--dent-border-card); border-radius: 12px; cursor: pointer; font-family: inherit; font-weight: 600; font-size: 0.88rem; transition: all 0.2s; display: flex; align-items: center; justify-content: center; gap: 8px; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25); white-space: nowrap; padding: 0 14px;" onmouseover="this.style.background='var(--dent-border-card)'; this.style.borderColor='var(--dent-border-hover)';" onmouseout="this.style.background='var(--dent-bg-button)'; this.style.borderColor='var(--dent-border-card)';">
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#f87171" stroke-width="2" style="flex-shrink:0;"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>
                        <span style="white-space: nowrap;">ملف PDF</span>
                    </button>

                    <button type="button" id="dent-exec-image-btn" onclick="ScheduleApp.executeSaveAsImage()" style="width: 100%; height: 48px; min-height: 48px; background: var(--dent-bg-button); color: var(--dent-text-primary); border: 1px solid var(--dent-border-card); border-radius: 12px; cursor: pointer; font-family: inherit; font-weight: 600; font-size: 0.88rem; transition: all 0.2s; display: flex; align-items: center; justify-content: center; gap: 8px; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25); white-space: nowrap; padding: 0 14px;" onmouseover="this.style.background='var(--dent-border-card)'; this.style.borderColor='var(--dent-border-hover)';" onmouseout="this.style.background='var(--dent-bg-button)'; this.style.borderColor='var(--dent-border-card)';">
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="flex-shrink:0;"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
                        <span style="white-space: nowrap;">نسخ كصورة</span>
                    </button>
                </div>

                <div style="font-size: 0.74rem; color: var(--dent-text-secondary); text-align: center; margin: 8px 0 14px 0;">اختر ملف PDF للإرسال أو نسخ كصورة للصق الفوري في واتساب</div>

                <!-- Color Theme Selector: Dark vs Light (Print-Friendly) -->
                <div style="background: var(--dent-bg-canvas-subtle); border: 1px solid var(--dent-border-subtle); border-radius: 12px; padding: 9px 14px; margin-bottom: 12px; display: flex; align-items: center; justify-content: space-between; gap: 10px;">
                    <div style="display: flex; align-items: center; gap: 7px; font-size: 0.78rem; color: var(--dent-text-secondary); font-weight: 600;">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="flex-shrink:0;"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></svg>
                        <span>طابع الألوان:</span>
                    </div>
                    <div style="display: flex; background: var(--dent-bg-input); padding: 3px; border-radius: 9px; border: 1px solid var(--dent-border-card); gap: 4px;">
                        <button type="button" id="dent-theme-btn-dark" onclick="ScheduleApp._setPrintTheme('dark')" style="padding: 5px 12px; font-size: 0.76rem; border-radius: 7px; border: none; cursor: pointer; font-family: inherit; font-weight: 600; transition: all 0.15s; background: var(--dent-bg-button); color: var(--dent-text-primary);">داكن (افتراضي)</button>
                        <button type="button" id="dent-theme-btn-light" onclick="ScheduleApp._setPrintTheme('light')" style="padding: 5px 12px; font-size: 0.76rem; border-radius: 7px; border: none; cursor: pointer; font-family: inherit; font-weight: 600; transition: all 0.15s; background: transparent; color: var(--dent-text-secondary);">فاتح (للطباعة)</button>
                    </div>
                </div>

                <!-- Week range picker -->
                <div style="background: var(--dent-bg-canvas-subtle); border: 1px solid var(--dent-border-subtle); border-radius: 12px; padding: 12px 14px; margin-bottom: 2px;">
                    <div style="font-size: 0.76rem; color: var(--dent-text-secondary); font-weight: 600; margin-bottom: 10px;">نطاق الأسابيع المطبوعة</div>
                    <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px;">
                        <button type="button" id="dent-print-week-prev" onclick="ScheduleApp._shiftPrintWeek(-1)" title="أسبوع للخلف"
                            style="width:34px; height:34px; background:var(--dent-bg-button); border:1px solid var(--dent-border-card); border-radius:8px; color:var(--dent-text-primary); font-size:1.1rem; cursor:pointer; display:flex; align-items:center; justify-content:center; flex-shrink:0; transition:all 0.15s;"
                            onmouseover="this.style.background='var(--dent-border-card)';" onmouseout="this.style.background='var(--dent-bg-button)';">‹</button>
                        <div style="flex:1; text-align:center; font-size:0.82rem; color:var(--dent-text-primary); font-weight:600; line-height:1.4;" id="dent-print-week-label">…</div>
                        <button type="button" id="dent-print-week-next" onclick="ScheduleApp._shiftPrintWeek(+1)" title="أسبوع للأمام"
                            style="width:34px; height:34px; background:var(--dent-bg-button); border:1px solid var(--dent-border-card); border-radius:8px; color:var(--dent-text-primary); font-size:1.1rem; cursor:pointer; display:flex; align-items:center; justify-content:center; flex-shrink:0; transition:all 0.15s;"
                            onmouseover="this.style.background='var(--dent-border-card)';" onmouseout="this.style.background='var(--dent-bg-button)';">›</button>
                    </div>
                    <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;">
                        <button type="button" onclick="ScheduleApp._resetPrintWeek()" id="dent-print-week-reset"
                            style="font-size:0.72rem; color:var(--dent-text-muted); background:transparent; border:none; cursor:pointer; padding:0; text-decoration:underline; font-family:inherit; transition:color 0.15s;"
                            onmouseover="this.style.color='var(--dent-text-secondary)';" onmouseout="this.style.color='var(--dent-text-muted)';">العودة للافتراضي</button>
                        <label style="display:flex; align-items:center; gap:7px; cursor:pointer; font-size:0.78rem; color:var(--dent-text-secondary); user-select:none;">
                            <input type="checkbox" id="dent-print-4weeks" onchange="ScheduleApp._togglePrintWeekCount(this.checked)" style="accent-color:var(--dent-accent-primary); width:15px; height:15px; cursor:pointer;">
                            طباعة 4 أسابيع
                        </label>
                    </div>
                </div>

                <label style="display: flex; align-items: flex-start; gap: 10px; margin-top: 14px; padding: 10px 12px; background: var(--dent-bg-canvas-subtle); border: 1px solid var(--dent-border-subtle); border-radius: 10px; font-size: 0.80rem; color: var(--dent-text-secondary); cursor: pointer; user-select: none;">
                    <input type="checkbox" id="dent-print-inc-announcements" style="accent-color: var(--dent-accent-primary); width: 16px; height: 16px; margin-top: 2px; cursor: pointer;">
                    <span>تضمين إعلانات الدفعة (الإعلان بالصفحة الرئيسية) في أسفل الورقة</span>
                </label>

                <div style="margin-top: 14px;">
                    <label style="font-size: 0.78rem; color: var(--dent-text-secondary); font-weight: 600; display: block; margin-bottom: 6px;">ملاحظات أو تذكيرات إضافية (اختياري):</label>
                    <textarea id="dent-print-custom-notes" placeholder="اكتب أي ملاحظات أو تذكيرات ترغب في ظهورها أسفل الورقة (اختياري - ستختفي هذه المساحة تلقائياً عند التصدير إذا تركتها فارغة)..." style="width: 100%; height: 80px; padding: 10px 12px; background: var(--dent-bg-input); border: 1px solid var(--dent-border-card); border-radius: 10px; color: var(--dent-text-primary); font-size: 0.82rem; font-family: inherit; box-sizing: border-box; outline: none; resize: vertical; line-height: 1.5;"></textarea>
                </div>

                <div style="margin-top: 18px; display: flex; justify-content: flex-end;">
                    <button type="button" onclick="document.getElementById('dent-print-schedule-modal').remove()" style="padding: 8px 18px; background: var(--dent-bg-button); border: 1px solid var(--dent-border-card); color: var(--dent-text-secondary); border-radius: 8px; cursor: pointer; font-family: inherit; font-size: 0.85rem; font-weight: 500; transition: all 0.2s;" onmouseover="this.style.background='var(--dent-border-card)'; this.style.color='var(--dent-text-primary)';" onmouseout="this.style.background='var(--dent-bg-button)'; this.style.color='var(--dent-text-secondary)';">إلغاء</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        // Init theme state from localStorage
        try {
            this._printTheme = localStorage.getItem('dent_print_theme') || 'dark';
        } catch(e) {
            this._printTheme = 'dark';
        }
        this._updatePrintThemeUI();

        // Init state and render label (preserve _printWeekCount across opens, reset start to default)
        this._printStartSunday = null;
        this._updatePrintWeekLabel();
        if (document.getElementById('dent-print-4weeks')) {
            document.getElementById('dent-print-4weeks').checked = (this._printWeekCount === 4);
        }
    },

    // Returns the default print start Sunday (Date object, midnight)
    _getDefaultPrintStartSunday: function() {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const day = today.getDay(); // 0: Sun, 1: Mon, 2: Tue, 3: Wed, 4: Thu, 5: Fri, 6: Sat
        const sun = new Date(today);
        sun.setDate(today.getDate() - day);
        sun.setHours(0, 0, 0, 0);

        // Smart dynamic default:
        // On Thursday (day 4), Friday (day 5), or Saturday (day 6), the academic week
        // has finished or is in weekend, so export defaults to the upcoming Sunday.
        if (day >= 4) {
            sun.setDate(sun.getDate() + 7);
        }
        return sun;
    },

    // Returns the effective print start Sunday (Date object, midnight)
    _getPrintStartSunday: function() {
        if (this._printStartSunday) return new Date(this._printStartSunday);
        return this._getDefaultPrintStartSunday();
    },

    _updatePrintWeekLabel: function() {
        const label = document.getElementById('dent-print-week-label');
        if (!label) return;
        const sun = this._getPrintStartSunday();
        const weekCount = this._printWeekCount || 3;
        const endDate = new Date(sun);
        endDate.setDate(sun.getDate() + (weekCount * 7) - 1);

        const semStart = new Date(2026, 7, 23);
        semStart.setHours(0, 0, 0, 0);
        const startWeekNum = Math.max(1, Math.floor((sun - semStart) / (1000 * 60 * 60 * 24 * 7)) + 1);
        const endWeekNum = startWeekNum + weekCount - 1;

        const months = this.gregorianMonthsEN || ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
        const fmt = (d) => `${d.getDate()} ${months[d.getMonth()].substring(0, 3)}`;

        const defaultSun = this._getDefaultPrintStartSunday();
        const isDefault = !this._printStartSunday || (new Date(this._printStartSunday).getTime() === defaultSun.getTime());
        const defaultTag = isDefault ? ' <span style="font-size:0.68rem;color:#6366f1;font-weight:500;">(افتراضي)</span>' : '';
        label.innerHTML = `الأسابيع ${startWeekNum}–${endWeekNum} &nbsp;•&nbsp; ${fmt(sun)} – ${fmt(endDate)}${defaultTag}`;

        const resetBtn = document.getElementById('dent-print-week-reset');
        if (resetBtn) resetBtn.style.opacity = isDefault ? '0.4' : '1';
    },

    _shiftPrintWeek: function(direction) {
        const sun = this._getPrintStartSunday();
        sun.setDate(sun.getDate() + (direction * 7));
        this._printStartSunday = sun;
        this._updatePrintWeekLabel();
    },

    _resetPrintWeek: function() {
        this._printStartSunday = null;
        this._updatePrintWeekLabel();
    },

    _togglePrintWeekCount: function(checked) {
        this._printWeekCount = checked ? 4 : 3;
        this._updatePrintWeekLabel();
    },

    loadJsPdf: function() {
        if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
        if (this._jsPdfPromise) return this._jsPdfPromise;
        this._jsPdfPromise = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
            script.crossOrigin = 'anonymous';
            script.onload = () => {
                if (window.jspdf && window.jspdf.jsPDF) resolve(window.jspdf.jsPDF);
                else reject(new Error('فشل تهيئة مكتبة الـ PDF.'));
            };
            script.onerror = () => {
                this._jsPdfPromise = null;
                reject(new Error('تعذر تحميل مكتبة إنشاء الـ PDF، يرجى التحقق من الاتصال.'));
            };
            document.head.appendChild(script);
        });
        return this._jsPdfPromise;
    },

    loadHtmlToImage: function() {
        if (window.htmlToImage) return Promise.resolve(window.htmlToImage);
        if (this._htmlToImagePromise) return this._htmlToImagePromise;
        this._htmlToImagePromise = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'https://cdnjs.cloudflare.com/ajax/libs/html-to-image/1.11.11/html-to-image.min.js';
            script.crossOrigin = 'anonymous';
            script.onload = () => resolve(window.htmlToImage);
            script.onerror = () => {
                this._htmlToImagePromise = null;
                reject(new Error('تعذر تحميل مكتبة معالجة الصور عالية الدقة.'));
            };
            document.head.appendChild(script);
        });
        return this._htmlToImagePromise;
    },

    renderSheetSandbox: async function(customNotes, announcementData, theme = 'dark') {
        const printStart = this._getPrintStartSunday();
        const weekCount = this._printWeekCount || 3;
        const fullHtml = this.generateThreeWeeksPrintHtml(customNotes, announcementData, false, printStart, weekCount, theme);

        // Extract style block and sheet div
        const styleMatch = fullHtml.match(/<style>([\s\S]*?)<\/style>/i);
        const sheetMatch = fullHtml.match(/(<div class="a4-print-sheet"[\s\S]*?<\/div>\s*)<\/body>/i);

        let styleContent = styleMatch ? styleMatch[1] : '';
        const sheetContent = sheetMatch ? sheetMatch[1] : '';

        // Extra safeguard: strip any leftover global html/body tag selectors safely without corrupting class names
        styleContent = styleContent
            .replace(/(^|[\s,{}])html\s*,\s*body(?=[\s,{:]|$)/gi, '$1.a4-print-sheet')
            .replace(/(^|[\s,{}])body(?=[\s,{:]|$)/gi, '$1.a4-print-sheet')
            .replace(/(^|[\s,{}])html(?=[\s,{:]|$)/gi, '$1.a4-print-sheet');

        let old = document.getElementById('dent-render-sandbox');
        if (old) old.remove();

        const sandbox = document.createElement('div');
        sandbox.id = 'dent-render-sandbox';
        const bg = (theme === 'light') ? '#ffffff' : '#121212';
        // Render in document tree off-screen, completely invisible, isolated from layout
        sandbox.style.cssText = `position: fixed; top: -99999px; left: -99999px; width: 860px !important; min-width: 860px !important; max-width: 860px !important; z-index: -99999; opacity: 0; pointer-events: none; overflow: hidden; background: ${bg};`;
        sandbox.innerHTML = `<style>${styleContent}</style>${sheetContent}`;
        document.body.appendChild(sandbox);

        if (document.fonts && document.fonts.ready) {
            await document.fonts.ready.catch(() => {});
        }
        await new Promise(resolve => setTimeout(resolve, 80));

        const targetEl = sandbox.querySelector('.a4-print-sheet');
        if (!targetEl) {
            sandbox.remove();
            throw new Error('تعذر العثور على محتوى الجدول للتصدير.');
        }

        targetEl.style.width = '860px';
        targetEl.style.minWidth = '860px';
        targetEl.style.maxWidth = '860px';
        targetEl.style.boxSizing = 'border-box';

        const targetWidth = 860;
        const targetHeight = targetEl.offsetHeight || targetEl.scrollHeight || 1200;

        return {
            sandbox,
            targetEl,
            width: targetWidth,
            height: targetHeight
        };
    },

    executeSaveAsPdf: async function() {
        const btn = document.getElementById('dent-exec-print-btn');
        const imgBtn = document.getElementById('dent-exec-image-btn');
        const origHtml = btn ? btn.innerHTML : '';
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation: dentSpin 0.8s linear infinite; flex-shrink: 0;"><circle cx="12" cy="12" r="10" stroke-opacity="0.25"></circle><path d="M12 2a10 10 0 0 1 10 10"></path></svg>
                <span style="white-space: nowrap;">جاري إنشاء PDF...</span>
            `;
        }
        if (imgBtn) imgBtn.disabled = true;

        try {
            const notes = (document.getElementById('dent-print-custom-notes')?.value || '').trim();
            const incAnnouncements = !!document.getElementById('dent-print-inc-announcements')?.checked;
            const theme = this._printTheme || 'dark';

            let announcementData = null;
            if (incAnnouncements) {
                if (this._prefetchedAnnouncements !== null && this._prefetchedAnnouncements !== undefined) {
                    announcementData = this._prefetchedAnnouncements;
                } else {
                    announcementData = await this.prefetchPrintAnnouncements();
                }
            }

            const jsPdfPromise = this.loadJsPdf();
            const { sandbox, targetEl, width, height } = await this.renderSheetSandbox(notes, announcementData, theme);

            const htmlToImage = await this.loadHtmlToImage();
            const pngDataUrl = await htmlToImage.toPng(targetEl, {
                pixelRatio: 2.0,
                width: width,
                height: height,
                canvasWidth: Math.round(width * 2.0),
                canvasHeight: Math.round(height * 2.0),
                skipFonts: true,
                backgroundColor: (theme === 'light') ? '#ffffff' : '#121212',
                style: {
                    boxShadow: 'none',
                    filter: 'none'
                }
            });

            sandbox.remove();

            const jsPdfClass = await jsPdfPromise;
            const pdfPageWidth = 210;
            const imgHeightMm = (height / width) * pdfPageWidth;
            const pdfPageHeight = Math.round(imgHeightMm * 100) / 100;
            const pdfOrientation = pdfPageHeight >= pdfPageWidth ? 'p' : 'l';

            const pdf = new jsPdfClass({
                orientation: pdfOrientation,
                unit: 'mm',
                format: [pdfPageWidth, pdfPageHeight],
                compress: true
            });

            if (theme === 'light') {
                pdf.setFillColor(255, 255, 255);
            } else {
                pdf.setFillColor(18, 18, 18);
            }
            pdf.rect(0, 0, pdfPageWidth, pdfPageHeight, 'F');
            pdf.addImage(pngDataUrl, 'PNG', 0, 0, pdfPageWidth, pdfPageHeight, undefined, 'FAST');

            const pdfBlob = pdf.output('blob');
            const fileName = this.getDynamicScheduleFileName('pdf');
            const file = new File([pdfBlob], fileName, { type: 'application/pdf' });

            const modal = document.getElementById('dent-print-schedule-modal');
            if (modal) modal.remove();

            await this.deliverExportedFile(file, pdfBlob, fileName, 'pdf', false);

        } catch(err) {
            console.error('Save as PDF error:', err);
            alert('حدث خطأ أثناء إنشاء ملف الـ PDF: ' + (err.message || err));
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = origHtml;
            }
            if (imgBtn) imgBtn.disabled = false;
        }
    },

    executeSaveAsImage: async function() {
        const btn = document.getElementById('dent-exec-image-btn');
        const pdfBtn = document.getElementById('dent-exec-print-btn');
        const origHtml = btn ? btn.innerHTML : '';
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation: dentSpin 0.8s linear infinite; flex-shrink: 0;"><circle cx="12" cy="12" r="10" stroke-opacity="0.25"></circle><path d="M12 2a10 10 0 0 1 10 10"></path></svg>
                <span style="white-space: nowrap;">جاري تجهيز الصورة...</span>
            `;
        }
        if (pdfBtn) pdfBtn.disabled = true;

        try {
            const notes = (document.getElementById('dent-print-custom-notes')?.value || '').trim();
            const incAnnouncements = !!document.getElementById('dent-print-inc-announcements')?.checked;
            const theme = this._printTheme || 'dark';

            let announcementData = null;
            if (incAnnouncements) {
                if (this._prefetchedAnnouncements !== null && this._prefetchedAnnouncements !== undefined) {
                    announcementData = this._prefetchedAnnouncements;
                } else {
                    announcementData = await this.prefetchPrintAnnouncements();
                }
            }

            const { sandbox, targetEl, width, height } = await this.renderSheetSandbox(notes, announcementData, theme);

            const htmlToImage = await this.loadHtmlToImage();
            const blob = await htmlToImage.toBlob(targetEl, {
                pixelRatio: 2.0,
                width: width,
                height: height,
                canvasWidth: Math.round(width * 2.0),
                canvasHeight: Math.round(height * 2.0),
                skipFonts: true,
                backgroundColor: (theme === 'light') ? '#ffffff' : '#121212',
                style: {
                    boxShadow: 'none',
                    filter: 'none'
                }
            });

            sandbox.remove();

            if (!blob) throw new Error('فشل إنشاء ملف الصورة.');

            const fileName = this.getDynamicScheduleFileName('png');
            const file = new File([blob], fileName, { type: 'image/png' });

            const modal = document.getElementById('dent-print-schedule-modal');
            if (modal) modal.remove();

            // 1. Direct copy image to system clipboard (PC & phone)
            let copiedToClipboard = false;
            if (navigator.clipboard && window.ClipboardItem) {
                try {
                    await navigator.clipboard.write([
                        new ClipboardItem({ 'image/png': blob })
                    ]);
                    copiedToClipboard = true;
                } catch(clipErr) {
                    console.warn('Direct clipboard write failed:', clipErr);
                }
            }

            // 2. Deliver file (triggers download and shows toast informing user of clipboard status)
            await this.deliverExportedFile(file, blob, fileName, 'png', copiedToClipboard);

        } catch(err) {
            console.error('Save as image error:', err);
            alert('حدث خطأ أثناء إنشاء الصورة: ' + (err.message || err));
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = origHtml;
            }
            if (pdfBtn) pdfBtn.disabled = false;
        }
    },

    executePrint: async function() {
        return this.executeSaveAsPdf();
    },

    getDynamicScheduleFileName: function(ext = 'png') {
        let sel = {};
        try { sel = JSON.parse(localStorage.getItem('dent2025_selection') || '{}'); } catch(e) {}
        if (!sel || !sel.specialty) {
            sel = { specialty: 'dentistry', year: 3, semester: 1 };
        }

        let specPart = 'Schedule';
        if (sel.specialty === 'dentistry') specPart = 'Dentistry';
        else if (sel.specialty === 'medicine') specPart = 'Medicine';
        else if (sel.specialty === 'pre-med') specPart = 'PreMed';

        const yrPart = (sel.specialty === 'pre-med' || !sel.year) ? '' : `_Y${sel.year}`;
        const semPart = sel.semester ? `_S${sel.semester}` : '';

        const printSunday = this._getPrintStartSunday();
        const semesterStart = new Date(2026, 7, 23);
        const startWeekNum = Math.max(1, Math.floor((printSunday - semesterStart) / (1000 * 60 * 60 * 24 * 7)) + 1);
        const wCount = this._printWeekCount || 3;
        const endWeekNum = startWeekNum + wCount - 1;

        let weekPart = '';
        if (startWeekNum > 0) {
            weekPart = `_Weeks${startWeekNum}-${endWeekNum}`;
        }

        const cleanExt = ext ? (ext.startsWith('.') ? ext.slice(1) : ext) : '';
        const baseName = `Dent2025_${specPart}${yrPart}${semPart}${weekPart}`;
        return cleanExt ? `${baseName}.${cleanExt}` : baseName;
    },

    deliverExportedFile: async function(file, blob, fileName, fileType, copiedToClipboard = false) {
        const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
                         (window.matchMedia && window.matchMedia('(max-width: 768px)').matches && 'ontouchstart' in window);

        const blobUrl = URL.createObjectURL(blob);

        // 1. On mobile devices, for PDF try native Web Share API
        if (fileType === 'pdf' && isMobile && navigator.canShare && navigator.canShare({ files: [file] })) {
            try {
                await navigator.share({
                    files: [file],
                    title: fileName.replace(/\.[^.]+$/, ''),
                    text: 'جدول الأسابيع القادمة • منصة Dent2025'
                });
                setTimeout(() => URL.revokeObjectURL(blobUrl), 30000);
                return;
            } catch(shareErr) {
                if (shareErr.name !== 'AbortError') console.warn('Native share failed:', shareErr);
            }
        }

        // 2. Direct automatic browser download
        // Download automatically ONLY if it's a PDF, or if it's an image that failed clipboard copy.
        // If image was successfully copied to clipboard, DO NOT trigger automatic download so user is not prompted/annoyed.
        if (fileType === 'pdf' || !copiedToClipboard) {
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

        // 3. Show sleek toast prompting to send, copy, or view
        this.showExportToast(file, blob, fileName, fileType, blobUrl, copiedToClipboard);
    },

    showExportToast: function(file, blob, fileName, fileType, blobUrl, copiedToClipboard = false) {
        let old = document.getElementById('dent-export-toast');
        if (old) old.remove();

        const canShareNative = !!(navigator.canShare && navigator.canShare({ files: [file] }));
        const canCopyImage = (fileType === 'png' && navigator.clipboard && window.ClipboardItem);

        let mainTitle = '';
        let subText = '';

        if (fileType === 'png') {
            if (copiedToClipboard) {
                mainTitle = 'تم نسخ صورة الجدول';
                subText = '(جاهزة للصق)';
            } else {
                mainTitle = 'تم تنزيل صورة الجدول';
                subText = '';
            }
        } else {
            mainTitle = 'تم تجهيز ملف PDF';
            subText = '';
        }

        const toast = document.createElement('div');
        toast.id = 'dent-export-toast';
        toast.style.cssText = 'position: fixed; bottom: 22px; left: 50%; transform: translateX(-50%); z-index: 9999999; background: rgba(24, 24, 24, 0.72); backdrop-filter: var(--dent-backdrop-blur, blur(12px)); -webkit-backdrop-filter: var(--dent-backdrop-blur, blur(12px)); border: 1px solid var(--dent-border-hover, rgba(255, 255, 255, 0.14)); border-radius: 10px; padding: 8px 12px; box-shadow: var(--dent-shadow-card, 0 8px 24px rgba(0, 0, 0, 0.45)); color: var(--dent-text-primary, #f4f4f5); font-family: "Outfit", "Noto Kufi Arabic", sans-serif; direction: rtl; display: flex; align-items: center; justify-content: space-between; gap: 12px; max-width: min(540px, calc(100vw - 20px)); width: max-content; box-sizing: border-box; opacity: 1; transition: opacity 0.25s ease, transform 0.25s ease;';

        toast.innerHTML = `
            <style>
                #dent-export-toast .dent-toast-btn {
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
                #dent-export-toast .dent-toast-btn:hover {
                    background: var(--dent-bg-pill-hover, rgba(255, 255, 255, 0.12));
                    border-color: var(--dent-border-hover, rgba(255, 255, 255, 0.18));
                    color: var(--dent-text-light, #ffffff);
                }
                #dent-export-toast .dent-toast-actions {
                    display: flex;
                    align-items: center;
                    gap: 6px;
                    flex-shrink: 0;
                }
                @media (max-width: 500px) {
                    #dent-export-toast {
                        bottom: 16px !important;
                        padding: 7px 10px !important;
                        gap: 8px !important;
                        max-width: calc(100vw - 16px) !important;
                        border-radius: 9px !important;
                    }
                    #dent-export-toast .dent-toast-subtext {
                        display: none !important;
                    }
                    #dent-export-toast .dent-toast-title {
                        font-size: 0.78rem !important;
                    }
                    #dent-export-toast .dent-toast-btn {
                        padding: 4px 8px !important;
                        font-size: 0.71rem !important;
                        gap: 3px !important;
                        border-radius: 7px !important;
                    }
                    #dent-export-toast .dent-toast-actions {
                        gap: 5px !important;
                    }
                }
                @media (max-width: 360px) {
                    #dent-export-toast {
                        padding: 6px 9px !important;
                        gap: 6px !important;
                    }
                    #dent-export-toast .dent-toast-btn {
                        padding: 3px 6px !important;
                        font-size: 0.68rem !important;
                    }
                }
            </style>
            <div onclick="document.getElementById('dent-export-toast')?.remove()" style="display: flex; align-items: center; gap: 7px; min-width: 0; flex-shrink: 0; cursor: pointer;" title="إغلاق التنبيه">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--dent-accent-success, #10b981)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0;"><polyline points="20 6 9 17 4 12"></polyline></svg>
                <span class="dent-toast-title" style="font-weight: 600; font-size: 0.82rem; color: var(--dent-text-primary, #f4f4f5); white-space: nowrap;">${mainTitle}</span>
                ${subText ? `<span class="dent-toast-subtext" style="font-size: 0.72rem; color: var(--dent-text-muted, #71717a); white-space: nowrap;">${subText}</span>` : ''}
            </div>
            <div class="dent-toast-actions">
                ${canShareNative ? `
                    <button id="dent-toast-share-btn" type="button" class="dent-toast-btn" title="مشاركة">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line></svg>
                        <span>مشاركة</span>
                    </button>
                ` : ''}
                ${(fileType === 'png' && canCopyImage && !copiedToClipboard) ? `
                    <button id="dent-toast-copy-btn" type="button" class="dent-toast-btn" title="نسخ للحافظة">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
                        <span>نسخ</span>
                    </button>
                ` : ''}
                ${(fileType === 'png' && copiedToClipboard) ? `
                    <a href="${blobUrl}" download="${dentEscapeHtml(fileName)}" class="dent-toast-btn" title="تنزيل كملف">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                        <span>حفظ</span>
                    </a>
                ` : ''}
                <a href="${blobUrl}" target="_blank" rel="noopener noreferrer" class="dent-toast-btn" title="عرض الملف">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
                    <span>عرض</span>
                </a>
            </div>
        `;

        document.body.appendChild(toast);

        if (canShareNative) {
            const shareBtn = document.getElementById('dent-toast-share-btn');
            if (shareBtn) {
                shareBtn.onclick = async () => {
                    try {
                        await navigator.share({
                            files: [file],
                            title: fileName.replace(/\.[^.]+$/, ''),
                            text: 'جدول الأسابيع القادمة • منصة Dent2025'
                        });
                    } catch(err) {
                        if (err.name !== 'AbortError') console.warn('Toast share failed:', err);
                    }
                };
            }
        }

        if (canCopyImage && !copiedToClipboard) {
            const copyBtn = document.getElementById('dent-toast-copy-btn');
            if (copyBtn) {
                copyBtn.onclick = async () => {
                    try {
                        await navigator.clipboard.write([
                            new ClipboardItem({ 'image/png': blob })
                        ]);
                        copyBtn.innerHTML = '✓ تم النسخ!';
                        copyBtn.style.background = 'rgba(16, 185, 129, 0.15)';
                        copyBtn.style.borderColor = 'rgba(16, 185, 129, 0.3)';
                        copyBtn.style.color = '#34d399';
                        setTimeout(() => {
                            if (toast.parentElement) toast.remove();
                        }, 2000);
                    } catch(err) {
                        console.warn('Clipboard write failed:', err);
                        copyBtn.innerHTML = 'تعذر النسخ';
                    }
                };
            }
        }

        const dismissToast = () => {
            if (toast && toast.parentElement) {
                toast.style.opacity = '0';
                toast.style.transform = 'translate(-50%, 6px)';
                setTimeout(() => {
                    if (toast.parentElement) toast.remove();
                    URL.revokeObjectURL(blobUrl);
                }, 250);
            }
        };

        let autoTimer = setTimeout(dismissToast, 4500);
        toast.addEventListener('mouseenter', () => clearTimeout(autoTimer));
        toast.addEventListener('mouseleave', () => {
            clearTimeout(autoTimer);
            autoTimer = setTimeout(dismissToast, 2500);
        });
    },

    formatEventTitleHtml: function(rawTitle) {
        if (!rawTitle) return '';
        const escaped = dentEscapeHtml(rawTitle);

        // Wrap English phrase runs in clean dir="ltr" spans without capturing punctuation or closing parentheses
        let formatted = escaped.replace(/(&[a-zA-Z0-9#]+;)|([A-Za-z][A-Za-z0-9\s\-_:\/,\.]*[A-Za-z0-9])/g, function(match, entity, english) {
            if (entity) return entity;
            return '<span dir="ltr">' + english.trim() + '</span>';
        });
        return formatted;
    },

    generateTwoWeeksPrintHtml: function(customNotes, announcementData, isMobile = false) {
        return this.generateThreeWeeksPrintHtml(customNotes, announcementData, isMobile);
    },

    generateThreeWeeksPrintHtml: function(customNotes, announcementData, isMobile = false, startSundayOverride = null, weekCount = 3, theme = 'dark') {
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const printCss = (theme === 'light') ? DENT_A4_PRINT_LIGHT_CSS : DENT_A4_PRINT_CSS;

        // 1. Use caller-specified start Sunday (from week picker), or default to smart start Sunday
        const currentSunday = startSundayOverride ? new Date(startSundayOverride) : this._getPrintStartSunday();
        currentSunday.setHours(0, 0, 0, 0);

        // 2. Span = weekCount full weeks (default 3)
        const totalDays = (weekCount * 7) - 1;
        const threeWeeksEnd = new Date(currentSunday);
        threeWeeksEnd.setDate(currentSunday.getDate() + totalDays);
        threeWeeksEnd.setHours(23, 59, 59, 999);

        // 3. Anchor semester start to Sunday 2026-08-23 (Week 1), ensuring consistent week numbering
        const startSunday = new Date(2026, 7, 23);
        startSunday.setHours(0, 0, 0, 0);

        // Calculate dynamic week numbers for badge
        const startWeekNum = Math.floor((currentSunday - startSunday) / (1000 * 60 * 60 * 24 * 7)) + 1;
        const endWeekNum = startWeekNum + weekCount - 1;

        let weeksBadgeText = '';
        if (startWeekNum > 0) {
            const weekNums = Array.from({ length: weekCount }, (_, i) => startWeekNum + i).join('، ');
            weeksBadgeText = `الأسابيع (${weekNums})`;
        }

        // Filter events strictly across the chosen week span
        const rawEvents = Array.isArray(this.eventsData) ? this.eventsData : [];
        const events = rawEvents.filter(ev => {
            const s = this.parseLocalDate(ev.date);
            if (!s) return false;
            s.setHours(0, 0, 0, 0);
            if (ev.end_date) {
                const e = this.parseLocalDate(ev.end_date);
                if (e) {
                    e.setHours(23, 59, 59, 999);
                    return (e >= currentSunday && s <= threeWeeksEnd);
                }
            }
            return (s >= currentSunday && s <= threeWeeksEnd);
        });

        // Derive subtitles from saved student selection
        let sel = {};
        try { sel = JSON.parse(localStorage.getItem('dent2025_selection') || '{}'); } catch(e) {}
        if (!sel || !sel.specialty) {
            sel = { specialty: 'dentistry', year: 3, semester: 1 };
            try { localStorage.setItem('dent2025_selection', JSON.stringify(sel)); } catch(e) {}
        }
        const specNames = { 'dentistry': 'كلية طب الأسنان', 'medicine': 'كلية الطب البشري', 'pre-med': 'السنة التحضيرية' };
        const specTitle = specNames[sel.specialty] || 'كلية طب الأسنان';
        const yearText = (sel.specialty === 'pre-med' || !sel.year) ? '' : ` — السنة ${sel.year}`;
        const semText = sel.semester ? ` (الفصل الدراسي ${sel.semester === 1 || sel.semester === '1' ? 'الأول' : 'الثاني'})` : '';
        const subTitle = `${specTitle}${yearText}${semText}`;

        // Date range string (BiDi safe)
        const startDay = currentSunday.getDate();
        const startMonth = this.gregorianMonthsEN[currentSunday.getMonth()].substring(0, 3);
        const startYear = currentSunday.getFullYear();
        const endDay = threeWeeksEnd.getDate();
        const endMonth = this.gregorianMonthsEN[threeWeeksEnd.getMonth()].substring(0, 3);
        const endYear = threeWeeksEnd.getFullYear();
        const rangeStr = `${startDay} ${startMonth} ${startYear} — ${endDay} ${endMonth} ${endYear}`;

        const groupedWeeks = {};

        // Pre-initialize all N consecutive weeks in order so they all appear even if empty
        for (let i = 0; i < weekCount; i++) {
            const wSunday = new Date(currentSunday);
            wSunday.setDate(currentSunday.getDate() + (i * 7));
            const wNum = startWeekNum + i;
            const sunMonth = this.gregorianMonthsAR[wSunday.getMonth()];
            const sunDay = wSunday.getDate();
            const sunYear = wSunday.getFullYear();
            const weekKey = `${sunYear}-${String(wSunday.getMonth() + 1).padStart(2, '0')}-${String(sunDay).padStart(2, '0')}`;
            const weekName = `الأسبوع ${wNum}`;

            // Derive Hijri label for week header (exact week span, e.g. 9 – 15 ربيع الآخر 1448 هـ)
            const hStart = this.hijriFromGregorian(`${sunYear}-${String(wSunday.getMonth() + 1).padStart(2, '0')}-${String(sunDay).padStart(2, '0')}`);
            const wSat = new Date(wSunday);
            wSat.setDate(wSunday.getDate() + 6);
            const satYear = wSat.getFullYear();
            const satMonth = String(wSat.getMonth() + 1).padStart(2, '0');
            const satDay = String(wSat.getDate()).padStart(2, '0');
            const hEnd = this.hijriFromGregorian(`${satYear}-${satMonth}-${satDay}`);

            let hijriLabel = '';
            if (hStart && hEnd) {
                const p1 = hStart.split('/');
                const p2 = hEnd.split('/');
                if (p1.length >= 3 && p2.length >= 3) {
                    const mIdx1 = parseInt(p1[1], 10) - 1;
                    const mIdx2 = parseInt(p2[1], 10) - 1;
                    const d1 = parseInt(p1[2], 10);
                    const d2 = parseInt(p2[2], 10);
                    const y = p2[0].replace(/[.\s]+$/, '');
                    if (mIdx1 === mIdx2 && mIdx2 >= 0 && mIdx2 < 12) {
                        hijriLabel = `${d1} – ${d2} ${this.hijriMonths[mIdx2]} ${y} هـ`;
                    } else if (mIdx1 >= 0 && mIdx1 < 12 && mIdx2 >= 0 && mIdx2 < 12) {
                        hijriLabel = `${d1} ${this.hijriMonths[mIdx1]} – ${d2} ${this.hijriMonths[mIdx2]} ${y} هـ`;
                    }
                }
            }

            groupedWeeks[weekKey] = {
                weekNum: wNum,
                weekName: weekName,
                hijriLabel: hijriLabel,
                events: []
            };
        }

        events.forEach(ev => {
            const dateObj = this.parseLocalDate(ev.date) || new Date();
            const dayOfWeek = dateObj.getDay();
            const sundayDate = new Date(dateObj);
            sundayDate.setDate(dateObj.getDate() - dayOfWeek);
            sundayDate.setHours(0, 0, 0, 0);

            const sunMonth = this.gregorianMonthsAR[sundayDate.getMonth()];
            const sunDay = sundayDate.getDate();
            const sunYear = sundayDate.getFullYear();
            const weekKey = `${sunYear}-${String(sundayDate.getMonth() + 1).padStart(2, '0')}-${String(sunDay).padStart(2, '0')}`;

            if (!groupedWeeks[weekKey]) {
                const weekNum = Math.floor((sundayDate - startSunday) / (1000 * 60 * 60 * 24 * 7)) + 1;
                groupedWeeks[weekKey] = {
                    weekNum: weekNum,
                    weekName: `الأسبوع ${weekNum}`,
                    hijriLabel: '',
                    events: []
                };
            }
            groupedWeeks[weekKey].events.push(ev);

            if (ev.hijri && !groupedWeeks[weekKey].hijriLabel) {
                const rawParts = ev.hijri.split(/[\/\-]/);
                if (rawParts.length >= 2) {
                    let hYear = rawParts[0];
                    let mStr = rawParts[1];
                    if (parseInt(rawParts[0], 10) < 100 && parseInt(rawParts[2] || '0', 10) > 1000) {
                        hYear = rawParts[2];
                        mStr = rawParts[1];
                    }
                    const mIndex = parseInt(mStr, 10) - 1;
                    if (mIndex >= 0 && mIndex < 12) {
                        const cleanYear = String(hYear).replace(/[.\s]+$/, '');
                        groupedWeeks[weekKey].hijriLabel = `${this.hijriMonths[mIndex]} ${cleanYear} هـ`;
                    }
                }
            }
        });

        let weeksHtml = '';
        const sortedWeeks = Object.keys(groupedWeeks).sort();

        sortedWeeks.forEach(weekKey => {
            const groupData = groupedWeeks[weekKey];
            let rowsHtml = '';

            if (groupData.events.length === 0) {
                rowsHtml = `
                    <tr>
                        <td colspan="3" style="text-align: center; color: #71717a; padding: 12px 10px; font-size: 0.72rem; font-style: italic; background: ${theme === 'light' ? '#ffffff' : '#181818'} !important; border: none !important;">
                            لا توجد اختبارات أو أحداث مجدولة لهذا الأسبوع
                        </td>
                    </tr>
                `;
            } else {
                groupData.events.sort((a, b) => (a.date || '').localeCompare(b.date || ''));

                const daysInWeek = {};
                groupData.events.forEach(ev => {
                    const dayKey = ev.date + (ev.end_date ? '_' + ev.end_date : '');
                    if (!daysInWeek[dayKey]) {
                        daysInWeek[dayKey] = {
                            date: ev.date,
                            end_date: ev.end_date,
                            events: []
                        };
                    }
                    daysInWeek[dayKey].events.push(ev);
                });

                Object.values(daysInWeek).forEach(dayData => {
                    const firstEv = dayData.events[0];
                    const dDate = this.parseLocalDate(firstEv.date) || new Date();
                    const isDayPassed = firstEv.end_date ? (this.parseLocalDate(firstEv.end_date) < today) : (dDate < today);
                    const rowClass = isDayPassed ? ' class="m1-row-passed"' : '';

                    const dayName = dDate.toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { weekday: 'long' });
                    const monthShort = this.gregorianMonthsEN[dDate.getMonth()].substring(0, 3);
                    let gregDateStr = `${dDate.getDate()} ${monthShort}`;
                    if (firstEv.end_date) {
                        const eDate = this.parseLocalDate(firstEv.end_date);
                        if (eDate) {
                            const eMonthShort = this.gregorianMonthsEN[eDate.getMonth()].substring(0, 3);
                            if (dDate.getMonth() === eDate.getMonth()) {
                                gregDateStr = `${dDate.getDate()} – ${eDate.getDate()} ${eMonthShort}`;
                            } else {
                                gregDateStr = `${dDate.getDate()} ${monthShort} – ${eDate.getDate()} ${eMonthShort}`;
                            }
                        }
                    }

                    let rawHijri = '';
                    if (firstEv.hijri) {
                        rawHijri = this.formatHijriDate(firstEv.hijri);
                    } else {
                        const hStart = this.hijriFromGregorian(firstEv.date);
                        if (firstEv.end_date) {
                            const hEnd = this.hijriFromGregorian(firstEv.end_date);
                            rawHijri = this.formatHijriDate(`${hStart} - ${hEnd}`);
                        } else {
                            rawHijri = this.formatHijriDate(hStart);
                        }
                    }
                    const hijriStr = rawHijri || '—';

                    let cellContentHtml = '';
                    if (dayData.events.length >= 2) {
                        // Multi-event day (2+ events): compact side-by-side card grid
                        let cardsHtml = '';
                        const sortedDayEvents = this.sortDayEvents(dayData.events);
                        sortedDayEvents.forEach((ev, index) => {
                            const targetDate = this.parseLocalDate(ev.date) || new Date();
                            targetDate.setHours(0,0,0,0);
                            const diffDays = Math.ceil((targetDate - today) / (1000 * 60 * 60 * 24));
                            let countdownText = '';
                            let countdownClass = 'm1-countdown-normal';
                            if (diffDays === 0) {
                                countdownText = 'اليوم';
                                countdownClass = 'm1-countdown-urgent';
                            } else if (diffDays === 1) {
                                countdownText = 'غداً';
                                countdownClass = 'm1-countdown-urgent';
                            } else if (diffDays === 2) {
                                countdownText = 'بعد يومين';
                                countdownClass = 'm1-countdown-soon';
                            } else if (diffDays >= 3 && diffDays <= 10) {
                                countdownText = `بعد ${diffDays} أيام`;
                            } else if (diffDays > 10) {
                                countdownText = `بعد ${diffDays} يوماً`;
                            } else if (diffDays < 0) {
                                countdownText = 'انتهى';
                                countdownClass = 'm1-countdown-passed';
                            } else {
                                countdownText = 'اليوم';
                            }

                            const typeMeta = this.getEventTypeMeta(ev);
                            const typeLabel = typeMeta.label;
                            const badgeClass = typeMeta.printClass;

                            cardsHtml += `
                                <div class="m1-multi-card">
                                    <div class="m1-card-title"><bdi dir="auto">${this.formatEventTitleHtml(ev.title)}</bdi></div>
                                    <div class="m1-card-badges">
                                        <span class="m1-type-badge ${badgeClass}">${dentEscapeHtml(typeLabel)}</span>
                                        ${index === sortedDayEvents.length - 1 ? `<span class="m1-countdown-badge ${countdownClass}">${dentEscapeHtml(countdownText)}</span>` : ''}
                                    </div>
                                </div>
                            `;
                        });
                        cellContentHtml = `<div class="m1-events-grid">${cardsHtml}</div>`;
                    } else {
                        // Single event on this day: clean row
                        const ev = dayData.events[0];
                        const targetDate = this.parseLocalDate(ev.date) || new Date();
                        targetDate.setHours(0,0,0,0);
                        const diffDays = Math.ceil((targetDate - today) / (1000 * 60 * 60 * 24));
                        let countdownText = '';
                        let countdownClass = 'm1-countdown-normal';
                        if (diffDays === 0) {
                            countdownText = 'اليوم';
                            countdownClass = 'm1-countdown-urgent';
                        } else if (diffDays === 1) {
                            countdownText = 'غداً';
                            countdownClass = 'm1-countdown-urgent';
                        } else if (diffDays === 2) {
                            countdownText = 'بعد يومين';
                            countdownClass = 'm1-countdown-soon';
                        } else if (diffDays >= 3 && diffDays <= 10) {
                            countdownText = `بعد ${diffDays} أيام`;
                        } else if (diffDays > 10) {
                            countdownText = `بعد ${diffDays} يوماً`;
                        } else if (diffDays < 0) {
                            countdownText = 'انتهى';
                            countdownClass = 'm1-countdown-passed';
                        } else {
                            countdownText = 'اليوم';
                        }

                        const typeMeta = this.getEventTypeMeta(ev);
                        const typeLabel = typeMeta.label;
                        const badgeClass = typeMeta.printClass;

                        cellContentHtml = `
                            <div class="m1-single-event">
                                <div class="m1-single-title"><bdi dir="auto">${this.formatEventTitleHtml(ev.title)}</bdi></div>
                                <div class="m1-single-badges">
                                    <span class="m1-type-badge ${badgeClass}">${dentEscapeHtml(typeLabel)}</span>
                                    <span class="m1-countdown-badge ${countdownClass}">${dentEscapeHtml(countdownText)}</span>
                                </div>
                            </div>
                        `;
                    }

                    rowsHtml += `
                        <tr${rowClass}>
                            <td class="m1-day-col">${dentEscapeHtml(dayName)}</td>
                            <td class="m1-date-col">
                                <span class="m1-date-greg" dir="ltr">${dentEscapeHtml(gregDateStr)}</span>
                                <span class="m1-date-hijri">${dentEscapeHtml(hijriStr)}</span>
                            </td>
                            <td class="m1-events-cell">
                                ${cellContentHtml}
                            </td>
                        </tr>
                    `;
                });
            }

            weeksHtml += `
                <div class="m1-week-block">
                    <div class="m1-week-header">
                        <span style="white-space: nowrap !important;"><bdi dir="rtl" style="display:inline; unicode-bidi:isolate; white-space: nowrap !important;">${dentEscapeHtml(groupData.weekName)}</bdi></span>
                    </div>
                    <table class="m1-table">
                        <thead>
                            <tr>
                                <th class="m1-th-day">اليوم</th>
                                <th class="m1-th-date">التاريخ</th>
                                <th class="m1-th-events">الأحداث والاختبارات المجدولة</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${rowsHtml}
                        </tbody>
                    </table>
                </div>
            `;
        });

        // Announcement section (if provided)
        let announcementHtml = '';
        if (announcementData) {
            let cleanAnn = '';
            let lastUpdated = 0;
            if (typeof announcementData === 'object' && announcementData !== null) {
                cleanAnn = String(announcementData.content || '');
                lastUpdated = Number(announcementData.last_updated) || 0;
            } else {
                cleanAnn = String(announcementData || '');
            }

            cleanAnn = cleanAnn
                .replace(/<p>\s*(?:<br\s*\/?>|&nbsp;|\s)*\s*<\/p>/gi, '')
                .replace(/(?:<p>(?:<br\s*\/?>|&nbsp;|\s)*<\/p>|<br\s*\/?>|\s)+$/gi, '')
                .trim();

            if (cleanAnn && cleanAnn !== 'لا يوجد إعلانات حالياً.' && cleanAnn !== '<p></p>' && cleanAnn !== '<br>') {
                let timeBadgeHtml = '';
                if (lastUpdated > 0) {
                    const timeAgoText = formatAnnouncementsTimeAgo(lastUpdated);
                    const dateTooltip = formatAnnouncementsDateTooltip(lastUpdated);
                    if (timeAgoText) {
                        timeBadgeHtml = `<span class="print-ann-time-badge"${dateTooltip ? ` title="آخر تحديث: ${dentEscapeHtml(dateTooltip)}"` : ''}>${dentEscapeHtml(timeAgoText)}</span>`;
                    }
                }

                announcementHtml = `
                    <div class="print-ann-box">
                        ${timeBadgeHtml}
                        <div class="print-ann-content">${cleanAnn}</div>
                    </div>
                `;
            }
        }

        // Notes section (omitted if empty)
        let notesHtml = '';
        if (customNotes) {
            notesHtml = `
                <div class="print-notes-box" style="margin-top: 14px;">
                    <strong class="print-notes-title">ملاحظات وتذكيرات شخصية:</strong>
                    <div class="print-notes-content" style="white-space: pre-wrap;">${dentEscapeHtml(customNotes)}</div>
                </div>
            `;
        }

        const todayMonth = today.toLocaleDateString('en-US', { month: 'short' });
        const todayFormatted = `${today.getDate()} ${todayMonth} ${today.getFullYear()}`;
        const dynamicFileBase = this.getDynamicScheduleFileName('');

        return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=860, initial-scale=0.45, minimum-scale=0.2, maximum-scale=2.0">
    <title>${dentEscapeHtml(dynamicFileBase)}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800&family=Outfit:wght@400;500;600;700&display=swap" rel="stylesheet" crossorigin="anonymous">
    <style>${printCss}</style>
</head>
<body>
    <div class="a4-print-sheet">
        <div class="doc-header">
            <div class="doc-titles">
                <div class="doc-main-heading">التقويم الأكاديمي</div>
                <div class="doc-sub-heading">${dentEscapeHtml(subTitle)}</div>
            </div>
            <div class="doc-meta-badge">
                <span class="period" dir="ltr">${dentEscapeHtml(rangeStr)}</span>
                ${weeksBadgeText ? `<span class="subperiod" dir="rtl"><bdi>${dentEscapeHtml(weeksBadgeText)}</bdi></span>` : ''}
            </div>
        </div>

        ${weeksHtml}

        ${announcementHtml}

        ${notesHtml}

        <div class="doc-footer">
            <span class="doc-footer-right">dent2025.com</span>
            <span class="doc-footer-left" dir="ltr">${dentEscapeHtml(todayFormatted)}</span>
        </div>
    </div>
</body>
</html>`;
    }
};

window.ScheduleApp = ScheduleApp;
window.dentEscapeHtml = dentEscapeHtml;

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => ScheduleApp.init());
} else {
    ScheduleApp.init();
}
/* ]]> */


