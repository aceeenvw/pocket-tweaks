import { deleteWorldInfo, world_info, world_names } from '../../../../world-info.js';
import { getContext, getSettings, t, warn } from './core.js';
import { avatarStem, linkUsers, loadChats, lorebookLinks } from './lore-links.js';

let unbindEvent = null;
let clicks = null;
let observer = null;
let observerTimer = 0;
let pending = null;

function linkedBooks(ctx) {
    const char = ctx.characters?.[ctx.characterId];
    if (!char?.avatar) return null;
    const extra = world_info.charLore?.find(e => e?.name === avatarStem(char.avatar))?.extraBooks ?? [];
    const names = [...new Set([char.data?.extensions?.world, ...extra])].filter(n => n && world_names?.includes(n));
    return { avatar: char.avatar, names };
}

function stopWatching() {
    observer?.disconnect();
    observer = null;
    clearTimeout(observerTimer);
}

async function addOptions(popup, target, scan) {
    const saved = await scan;
    const anchor = popup.dlg.querySelector('#del_char_checkbox')?.closest('label');
    if (!saved || !anchor || !popup.dlg.open) return;
    const ctx = getContext();
    const links = lorebookLinks(ctx, saved, target.avatar);
    const boxes = [];
    let last = anchor;
    for (const name of target.names) {
        const users = linkUsers(links.get(name));
        const label = document.createElement('label');
        label.className = 'checkbox_label justifyCenter pt_delete_lore';
        const input = document.createElement('input');
        input.type = 'checkbox';
        const text = document.createElement('small');
        if (users.length) {
            input.disabled = true;
            text.textContent = t('cleanDelete.shared', { name, users: users.join(', ') });
        } else {
            text.textContent = t('cleanDelete.book', { name });
            boxes.push({ name, input });
        }
        label.append(input, text);
        last.after(label);
        last = label;
    }
    pending = { popup, avatar: target.avatar, boxes, saved };
}

function onDeleteClick(e) {
    if (!(e.target instanceof Element) || !e.target.closest('#delete_button')) return;
    stopWatching();
    pending = null;
    const ctx = getContext();
    const target = ctx && linkedBooks(ctx);
    if (!target?.names.length || !ctx.Popup) return;
    const scan = loadChats(ctx);
    const before = new Set(ctx.Popup.util.popups);
    observer = new MutationObserver(() => {
        const popup = ctx.Popup.util.popups.find(p => !before.has(p) && p.dlg?.querySelector('#del_char_checkbox'));
        if (!popup) return;
        stopWatching();
        addOptions(popup, target, scan).catch(err => warn('lorebook-delete', err));
    });
    observer.observe(document.body, { childList: true });
    observerTimer = setTimeout(stopWatching, 5000);
}

async function onCharacterDeleted(data) {
    const avatar = data?.character?.avatar;
    if (!avatar) return;
    const ctx = getContext();

    // ST keeps the deleted card in the editor form; a later lorebook delete would save it back.
    const form = document.getElementById('avatar_url_pole');
    const world = document.getElementById('character_world');
    if (form instanceof HTMLInputElement && world instanceof HTMLInputElement && form.value === avatar) world.value = '';

    const lore = world_info.charLore;
    const index = Array.isArray(lore) ? lore.findIndex(e => e?.name === avatarStem(avatar)) : -1;
    if (index >= 0) {
        lore.splice(index, 1);
        ctx?.saveSettingsDebounced?.();
    }

    const job = pending;
    pending = null;
    if (!job || job.avatar !== avatar || job.popup.result !== ctx?.POPUP_RESULT?.AFFIRMATIVE || !getSettings().cleanDelete) return;
    const links = lorebookLinks(ctx, job.saved, avatar);
    for (const { name, input } of job.boxes) {
        if (!input.checked || !world_names?.includes(name) || links.has(name)) continue;
        try {
            const ok = await deleteWorldInfo(name);
            const key = ok ? 'cleanDelete.done' : 'cleanDelete.failed';
            globalThis.toastr?.[ok ? 'info' : 'error']?.(t(key, { name }), undefined, { escapeHtml: true });
        } catch (err) {
            warn('lorebook-delete', err);
        }
    }
}

export function syncCleanDelete() {
    const ctx = getContext();
    const ev = ctx?.eventSource;
    const name = ctx?.eventTypes?.CHARACTER_DELETED;
    if (!ev?.on || !name) return false;
    if (!unbindEvent) {
        ev.on(name, onCharacterDeleted);
        unbindEvent = () => ev.removeListener?.(name, onCharacterDeleted);
    }
    if (getSettings().cleanDelete) {
        if (!clicks) {
            clicks = new AbortController();
            document.addEventListener('click', onDeleteClick, { capture: true, signal: clicks.signal });
        }
    } else {
        clicks?.abort();
        clicks = null;
        stopWatching();
        pending = null;
    }
    return true;
}

export function cleanupCleanDelete() {
    unbindEvent?.();
    unbindEvent = null;
    clicks?.abort();
    clicks = null;
    stopWatching();
    pending = null;
}
