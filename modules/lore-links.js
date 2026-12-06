import { deleteWorldInfo, openWorldInfoEditor, selected_world_info, world_info, world_names } from '../../../../world-info.js';
import { getContext, getSettings, node, t, themePopup, warn } from './core.js';

let observer = null;
let chats = null;
let opening = false;

const ICON = 'fa-solid fa-book-open-reader';
const KINDS = { character: 'fa-user', chat: 'fa-comments', persona: 'fa-id-badge', memory: 'fa-book-bookmark', global: 'fa-globe' };

export const avatarStem = (avatar) => String(avatar).replace(/\.[^/.]+$/, '');
const entriesOf = (value) => (value && typeof value === 'object' ? Object.entries(value) : []);

/** Metadata of every saved chat, read once until chats change. Resolves to null if it couldn't be read. */
export function loadChats(ctx = getContext()) {
    if (chats) return chats;
    const request = fetch('/api/chats/recent', {
        method: 'POST',
        headers: ctx.getRequestHeaders(),
        body: JSON.stringify({ metadata: true }),
        cache: 'no-cache',
    }).then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
    }).then(list => {
        if (!Array.isArray(list) || list.some(chat => typeof chat?.file_id !== 'string')) throw new Error('Invalid chat list');
        return list;
    }).catch((err) => {
        warn('lore-links', err);
        if (chats === request) chats = null;
        return null;
    });
    return (chats = request);
}

export function forgetChats() {
    chats = null;
}

/** Saved chats with the open one swapped for its live metadata. */
function withOpenChat(ctx, saved) {
    const id = ctx.getCurrentChatId?.();
    if (!id) return saved;
    const open = ctx.groupId ? { group: ctx.groupId } : { avatar: ctx.characters?.[ctx.characterId]?.avatar };
    const isOpen = c => c.file_id === id && (open.group ? c.group === open.group : c.avatar === open.avatar);
    return [...saved.filter(c => !isOpen(c)), { ...open, file_id: id, chat_metadata: ctx.chatMetadata }];
}

/** Who uses each lorebook, as lorebook → kind → names: characters, personas, the global list, chats and Memory Books. */
export function lorebookLinks(ctx, savedChats, exceptAvatar = '') {
    const links = new Map();
    const add = (name, kind, who) => {
        if (!name || typeof name !== 'string') return;
        if (!links.has(name)) links.set(name, new Map());
        const byKind = links.get(name);
        if (!byKind.has(kind)) byKind.set(kind, new Set());
        if (who) byKind.get(kind).add(who);
    };
    const names = new Map();
    const extras = new Map((Array.isArray(world_info.charLore) ? world_info.charLore : []).map(e => [e?.name, e?.extraBooks]));
    for (const c of ctx.characters ?? []) {
        if (!c?.avatar) continue;
        names.set(c.avatar, c.name);
        if (c.avatar === exceptAvatar) continue;
        add(c.data?.extensions?.world, 'character', c.name);
        const extra = extras.get(avatarStem(c.avatar));
        if (Array.isArray(extra)) extra.forEach(name => add(name, 'character', c.name));
    }
    const pu = ctx.powerUserSettings ?? {};
    for (const [id, desc] of entriesOf(pu.persona_descriptions)) add(desc?.lorebook, 'persona', pu.personas?.[id] || id);
    for (const name of selected_world_info) add(name, 'global');

    const groups = new Map((ctx.groups ?? []).map(g => [g.id, g.name]));
    const ownerOf = (chat) => {
        if (chat.group) return groups.get(chat.group) ?? chat.group;
        if (!chat.avatar) return chat.file_id;
        return names.get(chat.avatar) ?? t('links.deleted', { name: avatarStem(chat.avatar) });
    };
    for (const chat of withOpenChat(ctx, savedChats)) {
        const who = ownerOf(chat);
        const meta = chat.chat_metadata, memory = meta?.STMemoryBooks;
        add(meta?.world_info, 'chat', who);
        add(memory?.manualLorebook, 'chat', who);
        for (const [, name] of entriesOf(memory?.manualCharacterLorebooks)) add(name, 'chat', who);
    }
    for (const [avatar, lock] of entriesOf(ctx.extensionSettings?.STMemoryBooks?.characterMemoryBookLocks)) {
        if (avatar !== exceptAvatar) add(lock?.lorebookName, 'memory', lock?.characterName || avatar);
    }
    return links;
}

/** One readable label per user of a lorebook. */
export const linkUsers = (byKind) => [...byKind ?? []].flatMap(([kind, who]) => kind === 'character' ? [...who]
    : who.size ? [...who].map(name => t(`links.${kind}`, { name })) : [t(`links.${kind}`)]);

function regroup(select, links) {
    const chosen = new Set([...select.selectedOptions].map(o => o.value));
    const free = document.createElement('optgroup');
    const used = document.createElement('optgroup');
    free.label = t('links.free');
    used.label = t('links.used');
    for (const option of [...select.options]) {
        const name = option.value === '' ? undefined : world_names?.[Number(option.value)];
        if (name === undefined || option.parentElement !== select) continue;
        (links.has(name) ? used : free).append(option);
    }
    for (const group of [used, free]) if (group.childElementCount) select.append(group);
    for (const option of select.options) option.selected = chosen.has(option.value);
}

/** Shorter wording, with fresh nodes so SillyTavern's i18n doesn't translate them back. */
function tidyWorldPanel(panel) {
    const [title, primary, extra] = panel.querySelectorAll('h3, h4');
    const [mainHint, extraHint] = panel.querySelectorAll('.range-block-counter');
    if (!extra || !extraHint) return;
    const heading = node('h3', t('world.title', { name: panel.querySelector('.character_name')?.textContent ?? '' }));
    heading.prepend(node('i', '', 'fa-solid fa-book-open'));
    title.replaceWith(heading);
    primary.replaceWith(node('h4', t('world.primary')));
    extra.replaceWith(node('h4', t('world.extra')));
    const more = node('details', '', 'pt_world_hint');
    more.append(node('summary', t('world.primaryHint')), node('p', t('world.primaryMore')));
    mainHint.replaceWith(more);
    extraHint.replaceWith(node('p', t('world.extraHint'), 'pt_world_hint'));
}

async function groupLinkWindow(dlg) {
    const panel = dlg.querySelector('.character_world');
    if (!panel) return;
    themePopup(dlg, 'pt-world-popup');
    tidyWorldPanel(panel);
    const selects = panel.querySelectorAll(':is(.character_world_info_selector, .character_extra_world_info_selector)');
    const ctx = getContext();
    const saved = await loadChats(ctx);
    if (!saved || !dlg.isConnected) return;
    const links = lorebookLinks(ctx, saved);
    selects.forEach(select => regroup(select, links));
}

async function deleteUnlinked(ctx, names) {
    const list = node('ul', '', 'pt_lore_doomed');
    list.append(...names.map(name => node('li', name)));
    const box = node('div');
    box.append(node('h3', t('links.deleteTitle')), node('p', t('links.deleteConfirm', { count: names.length })), list);
    const confirm = new ctx.Popup(box, ctx.POPUP_TYPE.CONFIRM, '', { okButton: t('links.delete'), cancelButton: ctx.translate('Cancel'), defaultResult: ctx.POPUP_RESULT.NEGATIVE });
    themePopup(confirm.dlg, 'pt-lore-confirm');
    if (await confirm.show() !== ctx.POPUP_RESULT.AFFIRMATIVE) return null;
    // Check again with fresh chats, so nothing linked in the meantime gets deleted.
    forgetChats();
    const saved = await loadChats(ctx);
    if (!saved) {
        globalThis.toastr?.warning?.(t('links.failed'));
        return null;
    }
    const links = lorebookLinks(ctx, saved);
    const editing = document.getElementById('character_world')?.value;
    const failed = [];
    let done = 0;
    for (const name of names) {
        if (links.has(name) || name === editing || !world_names?.includes(name)) continue;
        const ok = await deleteWorldInfo(name).catch((err) => { warn('lore-links', err); return false; });
        if (ok) done++;
        else failed.push(name);
    }
    if (done) globalThis.toastr?.info?.(t('links.removed', { count: done }));
    if (failed.length) globalThis.toastr?.error?.(t('links.removeFailed', { names: failed.join(', ') }), undefined, { escapeHtml: true });
    return links;
}

function kindBadge(kind, label) {
    const badge = node('span', label, 'pt_lore_badge');
    badge.prepend(node('i', '', `fa-solid ${KINDS[kind]}`));
    return badge;
}

function usesOf(byKind, labels) {
    const uses = node('span', '', 'pt_lore_uses');
    Object.keys(KINDS).forEach((kind) => {
        const who = byKind.get(kind);
        if (!who) return;
        const row = node('span', '', 'pt_lore_use');
        row.append(kindBadge(kind, labels.get(kind)));
        if (who.size) row.append(node('small', [...who].join(', ')));
        uses.append(row);
    });
    return uses;
}

async function showLinks() {
    const ctx = getContext();
    if (!ctx?.Popup) return;
    const saved = await loadChats(ctx);
    if (!saved) {
        globalThis.toastr?.warning?.(t('links.failed'));
        return;
    }
    let links = lorebookLinks(ctx, saved);
    const kinds = Object.keys(KINDS);
    const labels = new Map(t('links.kinds').split('|').map((label, i) => [kinds[i], label]));
    let tabs = [];
    const split = () => {
        const names = world_names ?? [];
        tabs = [names.filter(name => links.has(name)), names.filter(name => !links.has(name))];
    };
    split();
    let tab = tabs[0].length ? 0 : 1;
    let picked = null;
    let doomed = [];

    const title = node('h3', t('settings.loreLinks'), 'pt_popup_title');
    title.prepend(node('i', '', ICON));
    const head = node('div', '', 'pt_popup_head');
    head.append(title, node('p', t('links.note'), 'pt_popup_hint'));
    const chips = node('div', '', 'pt_chips');
    chips.setAttribute('role', 'group');
    const search = node('input', '', 'text_pole');
    search.type = 'search';
    search.placeholder = t('links.search');
    search.setAttribute('aria-label', search.placeholder);
    const remove = node('button', '', 'menu_button menu_button_icon pt_lore_delete');
    remove.type = 'button';
    remove.append(node('i', '', 'fa-solid fa-trash-can'), node('span'));
    const bar = node('div', '', 'pt_lore_bar');
    bar.append(chips, search, remove);
    const grid = node('div', '', 'pt_lore_grid');
    const status = node('p', '', 'pt_lore_empty');
    status.setAttribute('role', 'status');
    const root = node('div', '', 'pt_popup_shell');
    root.append(head, bar, grid, status);

    const popup = new ctx.Popup(root, ctx.POPUP_TYPE.DISPLAY, '');
    themePopup(popup.dlg, 'pt-lore-popup');
    const chipButtons = tabs.map((_, i) => {
        const chip = node('button', '', 'pt_chip');
        chip.type = 'button';
        chip.addEventListener('click', () => { tab = i; render(); });
        return chip;
    });
    chips.append(...chipButtons);

    function render() {
        const query = search.value.trim().toLocaleLowerCase();
        const shown = tabs.map(list => list.filter(name => name.toLocaleLowerCase().includes(query)));
        chipButtons.forEach((chip, i) => {
            chip.textContent = `${t(i ? 'links.free' : 'links.used')} · ${shown[i].length}`;
            chip.classList.toggle('is-active', i === tab);
            chip.setAttribute('aria-pressed', String(i === tab));
        });
        doomed = tab ? shown[1] : [];
        remove.hidden = !doomed.length;
        remove.lastChild.textContent = `${t('links.deleteAll')} · ${doomed.length}`;
        const tileOf = (name) => {
            const tile = node('button', '', 'pt_lore_tile');
            tile.type = 'button';
            tile.dataset.name = name;
            tile.append(node('strong', name));
            const byKind = links.get(name);
            if (byKind) {
                tile.title = linkUsers(byKind).join(', ');
                tile.append(usesOf(byKind, labels));
            }
            return tile;
        };
        if (tab) {
            grid.replaceChildren(...shown[1].map(tileOf));
        } else {
            // Linked lorebooks sit under their first kind: characters, then chats, and so on.
            const groups = kinds.map(() => []);
            for (const name of shown[0]) groups[kinds.findIndex(kind => links.get(name).has(kind))].push(name);
            grid.replaceChildren(...groups.flatMap((list, i) => {
                if (!list.length) return [];
                const divider = node('h4', '', 'pt_lore_divider');
                divider.append(kindBadge(kinds[i], labels.get(kinds[i])), node('span', String(list.length)));
                return [divider, ...list.map(tileOf)];
            }));
        }
        status.textContent = shown[tab].length ? '' : t(query ? 'links.noMatch' : 'links.none');
    }
    search.addEventListener('input', render);
    remove.addEventListener('click', async () => {
        remove.disabled = true;
        try {
            const fresh = await deleteUnlinked(ctx, doomed);
            if (fresh) {
                links = fresh;
                split();
                render();
            }
        } catch (err) {
            warn('lore-links', err);
        } finally {
            remove.disabled = false;
        }
    });
    grid.addEventListener('click', (e) => {
        const tile = e.target instanceof Element && e.target.closest('.pt_lore_tile');
        if (!tile) return;
        picked = tile.dataset.name;
        popup.completeAffirmative();
    });
    render();
    await popup.show();
    if (!picked || !world_names?.includes(picked)) return;
    const manager = document.getElementById('lmb_modal');
    if (manager && !manager.classList.contains('lmb_hidden')) document.getElementById('lmb_close')?.click();
    openWorldInfoEditor(picked);
}

function makeButton(tag) {
    const btn = document.createElement(tag);
    btn.title = t('links.button');
    btn.setAttribute('aria-label', btn.title);
    btn.dataset.ptLoreLinks = '';
    btn.addEventListener('click', () => {
        if (opening) return;
        opening = true;
        showLinks().catch(err => warn('lore-links', err)).finally(() => { opening = false; });
    });
    return btn;
}

function mountManagerButton() {
    const close = document.querySelector('#lmb_modal .lmb_toolbar > #lmb_close');
    if (!close || close.previousElementSibling?.matches('[data-pt-lore-links]')) return;
    const btn = makeButton('button');
    btn.type = 'button';
    btn.className = 'menu_button menu_button_icon interactable';
    btn.append(node('i', '', ICON));
    close.before(btn);
}

function onBodyChange(records) {
    for (const record of records) {
        for (const node of record.addedNodes) {
            if (!(node instanceof HTMLElement)) continue;
            if (node.id === 'lmb_modal') mountManagerButton();
            else if (node.matches('dialog')) groupLinkWindow(node).catch(err => warn('lore-links', err));
        }
    }
}

export function syncLoreLinks() {
    if (!getSettings().loreLinks) {
        cleanupLoreLinks();
        return true;
    }
    const duplicate = document.getElementById('world_duplicate');
    if (!duplicate) return false;
    if (!duplicate.nextElementSibling?.matches('[data-pt-lore-links]')) {
        const btn = makeButton('div');
        btn.className = `menu_button ${ICON}`;
        duplicate.after(btn);
    }
    mountManagerButton();
    if (!observer) {
        observer = new MutationObserver(onBodyChange);
        observer.observe(document.body, { childList: true });
    }
    return true;
}

export function cleanupLoreLinks() {
    observer?.disconnect();
    observer = null;
    forgetChats();
    document.querySelectorAll('[data-pt-lore-links]').forEach(btn => btn.remove());
}
