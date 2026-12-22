export const selectors = {
    dashboardIndicator: ".dashboard-container, .dashboard-class-indicator, .author-dashboard",
    novelTitle: "h1, .book-title, .novel-title",
    chapterList: ".chapter-list, [class*='chapter-list']",
    chapterItem: ".chapter-item, [class*='chapter-item'], .chapter-row",
    newChapterBtn: "text='Tulis Bab Baru'",
    chapterNumberInput:
        'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="submit"]):not([type="button"])',
    editorContent: ".ProseMirror",
    wordCountIndicator: ".publish-editor-status-count",
    publishBtn: "button:has-text('Menerbitkan'), .arco-btn:has-text('Menerbitkan'), button:has-text('Publish')",
    draftBtn: 'text="Menyimpan naskah"',

    // Modal & Popup selectors (Arco Design)
    modalWrapper: ".arco-modal-wrapper",
    modal: ".arco-modal",
    modalCloseIcon:
        '.arco-modal-close-icon, .arco-modal-close-btn, .arco-dialog-close-btn, [aria-label="Close"], .arco-icon-close',
    popupDismissTexts: ["Pahami", "Paham!", "Paham", "Mengerti", "Tutup", "OK", "Lanjut", "Nanti saja", "Got it"] as const,

    // Scheduling ("Bab Terbit") modal selectors
    schedulingModalIndicator:
        '.arco-picker-input, input[placeholder*="tanggal" i], input[placeholder*="date" i]',
    scheduledRadioNanti: '.arco-radio:has-text("Nanti")',
    pickerInput: ".arco-picker-input input",
    dateInputFallback: 'input[placeholder*="tanggal" i], input[placeholder*="date" i]',
    timeInputFallback: 'input[placeholder*="waktu" i], input[placeholder*="time" i]',
    confirmBtn: 'button:has-text("Konfirmasi"), button:has-text("Confirm")',
    toastSuccess: ".toast-success, .arco-notification-success",
};
