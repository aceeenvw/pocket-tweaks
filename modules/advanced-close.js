import { getSettings } from './core.js';

// Clicks on the panel, its own button, or windows opened from it keep it open.
const KEEP_OPEN = '#character_popup, #advanced_div, .popup, dialog, #shadow_popup, #toast-container, .select2-container, .ui-widget';
let listeners;

function closeOnClickAway(e) {
    if (e.button !== 0 || !(e.target instanceof Element)) return;
    const panel = document.getElementById('character_popup');
    if (panel?.style.display === 'flex' && !e.target.closest(KEEP_OPEN)) document.getElementById('character_cross')?.click();
}

export function syncAdvancedClose() {
    if (!getSettings().advancedClose) {
        cleanupAdvancedClose();
        return;
    }
    if (listeners) return;
    listeners = new AbortController();
    document.addEventListener('pointerdown', closeOnClickAway, { capture: true, passive: true, signal: listeners.signal });
}

export function cleanupAdvancedClose() {
    listeners?.abort();
    listeners = undefined;
}
