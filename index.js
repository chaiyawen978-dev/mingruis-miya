// 批量清理 · SillyTavern / TauriTavern 前端扩展
// 角色卡（可连带世界书、聊天记录）、世界书、美化（UI 主题 + 正则脚本）多选，一次确认全部删除。
const MODULE = 'batch_cleaner';
const VERSION = '1.1.0';
const TITLE = '批量清理';
const CHANGELOG = [
    '新增「预设」页：对话补全、文本补全、指令/上下文模板、系统提示词、推理格式等预设都能多选批量删除',
    '正在使用的预设会标出并自动保留，不会误删',
    '全新扩展「批量清理」上线',
    '角色卡多选删除，可连带删除绑定的世界书和聊天记录',
    '世界书被其他角色共用时自动保留，不会误删',
    '世界书、UI 主题、正则美化都能多选删除',
    '所有选中的内容只需确认一次，一键删完，带进度条',
];

/* ---------------- 基础 ---------------- */
const ctx = () => SillyTavern.getContext();
function S() {
    const all = ctx().extensionSettings;
    if (!all[MODULE] || typeof all[MODULE] !== 'object') all[MODULE] = {};
    const s = all[MODULE];
    if (s.withWorld === undefined) s.withWorld = true;
    if (s.withChats === undefined) s.withChats = true;
    return s;
}
const save = () => { try { ctx().saveSettingsDebounced(); } catch (e) { /* ignore */ } };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
const headers = () => { try { return ctx().getRequestHeaders(); } catch (e) { return { 'Content-Type': 'application/json' }; } };
async function post(url, body) {
    const r = await fetch(url, { method: 'POST', headers: headers(), body: JSON.stringify(body ?? {}), cache: 'no-cache' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r;
}
function toast(msg, kind = 'info') {
    try { if (window.toastr) { window.toastr[kind](msg, TITLE); return; } } catch (e) { /* ignore */ }
    let t = document.getElementById('bc-mini-toast');
    if (!t) { t = el('<div id="bc-mini-toast"></div>'); document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2400);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const stem = f => String(f || '').replace(/\.[^.]+$/, '');

const ICON = {
    broom: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 3.5l6 6"/><path d="M17.5 6.5l-5 5"/><path d="M12.5 11.5l-6.2 1.6a3 3 0 0 0-2 1.7L3 20.5l5.7-1.3a3 3 0 0 0 1.7-2l1.6-6.2"/><path d="M6 17l2-2"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/><path d="M8 7h7"/></svg>',
    brush: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 3l2 2-9.5 9.5-2-2z"/><path d="M9.5 12.5c-2 0-3.5 1.5-3.5 3.5 0 1.5-1 2.5-3 3 2.5 1.5 7 1 8.5-1 .8-1.2.5-3.5-2-5.5z"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
    warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.01"/></svg>',
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4z"/></svg>',
};

/* ---------------- 酒馆模块（可选，失败则走接口） ---------------- */
let wiMod = null;
async function loadWorldInfoModule() {
    if (wiMod !== null) return wiMod;
    wiMod = false;
    try {
        // 只导入酒馆已经加载过的同一个模块文件，避免重复执行
        const loadedUrls = new Set(performance.getEntriesByType('resource').map(e => e.name.split('?')[0]));
        const cands = [new URL('../../../world-info.js', import.meta.url).href, new URL('scripts/world-info.js', document.baseURI).href];
        for (const u of cands) {
            if (!loadedUrls.has(u)) continue;
            const m = await import(u);
            if (typeof m.deleteWorldInfo === 'function') { wiMod = m; break; }
        }
    } catch (e) { console.warn('[批量清理] world-info 模块不可用，使用接口删除', e); }
    return wiMod;
}

/* ---------------- 数据 ---------------- */
const data = { chars: [], worlds: [], themes: [], regex: [], charLore: [], presets: [] };
const sel = { chars: new Set(), worlds: new Set(), themes: new Set(), regex: new Set(), presets: new Set() };
const PGROUPS = [
    ['openai', '对话补全预设', s => s?.openai_setting_names],
    ['textgenerationwebui', '文本补全预设', s => s?.textgenerationwebui_preset_names],
    ['instruct', '指令模板', s => (s?.instruct || []).map(x => x?.name)],
    ['context', '上下文模板', s => (s?.context || []).map(x => x?.name)],
    ['sysprompt', '系统提示词', s => (s?.sysprompt || []).map(x => x?.name)],
    ['reasoning', '推理格式', s => (s?.reasoning || []).map(x => x?.name)],
    ['kobold', 'KoboldAI 预设', s => s?.koboldai_setting_names],
    ['novel', 'NovelAI 预设', s => s?.novelai_setting_names],
];
const pmOf = api => { try { return ctx().getPresetManager?.(api) || null; } catch (e) { return null; } };
function presetNames(api, settings, getter) {
    const pm = pmOf(api);
    try {
        if (pm?.getPresetList) {
            const { preset_names } = pm.getPresetList();
            const arr = Array.isArray(preset_names) ? preset_names : Object.keys(preset_names || {});
            if (arr.length) return arr.map(String);
        }
    } catch (e) { /* ignore */ }
    const g = getter(settings);
    return Array.isArray(g) ? g.filter(Boolean).map(String) : [];
}
function activePreset(api) {
    try { const n = pmOf(api)?.getSelectedPresetName?.(); if (n) return String(n); } catch (e) { /* ignore */ }
    try { const o = document.querySelector(`select[data-preset-manager-for="${api}"]`); const t = o?.selectedOptions?.[0]?.textContent; return t ? t.trim() : ''; } catch (e) { return ''; }
}

async function loadData() {
    const c = ctx();
    data.chars = (c.characters || []).filter(x => x && x.avatar).map((x, i) => ({
        idx: i, avatar: x.avatar, name: x.name || x.data?.name || stem(x.avatar),
        world: String(x.data?.extensions?.world || '').trim(), hasBook: !!x.data?.character_book, ref: x,
    }));
    let settings = null;
    try { settings = await (await post('/api/settings/get', {})).json(); } catch (e) { console.warn('[批量清理] settings/get 失败', e); }
    let worlds = Array.isArray(settings?.world_names) ? settings.world_names : null;
    if (!worlds) { try { worlds = c.getWorldInfoNames?.() || []; } catch (e) { worlds = []; } }
    data.worlds = [...new Set(worlds.map(String))].sort((a, b) => a.localeCompare(b, 'zh'));
    data.themes = (Array.isArray(settings?.themes) ? settings.themes : []).filter(t => t && t.name).map(t => ({ name: String(t.name) }));
    data.regex = Array.isArray(c.extensionSettings?.regex) ? c.extensionSettings.regex.filter(r => r && typeof r === 'object') : [];
    data.presets = [];
    for (const [api, label, getter] of PGROUPS) {
        const act = activePreset(api);
        for (const n of [...new Set(presetNames(api, settings, getter))]) data.presets.push({ key: api + '::' + n, api, label, name: n, active: n === act });
    }
    const mod = await loadWorldInfoModule();
    data.charLore = mod && Array.isArray(mod.world_info?.charLore) ? mod.world_info.charLore : [];
    // 清掉已不存在的选择
    const keep = (set, arr, key) => { const ok = new Set(arr.map(key)); [...set].forEach(v => { if (!ok.has(v)) set.delete(v); }); };
    keep(sel.chars, data.chars, x => x.avatar);
    keep(sel.worlds, data.worlds, x => x);
    keep(sel.themes, data.themes, x => x.name);
    keep(sel.regex, data.regex, x => x);
    keep(sel.presets, data.presets, x => x.key);
}

function booksOf(ch) {
    const out = [];
    if (ch.world) out.push(ch.world);
    const lore = data.charLore.find(l => l && l.name === stem(ch.avatar));
    if (lore && Array.isArray(lore.extraBooks)) lore.extraBooks.forEach(b => b && out.push(String(b)));
    return [...new Set(out)].filter(b => data.worlds.includes(b));
}
function linkMap() {
    const m = new Map();
    for (const ch of data.chars) for (const b of booksOf(ch)) { if (!m.has(b)) m.set(b, new Set()); m.get(b).add(ch.avatar); }
    return m;
}
// 计算删除计划
function plan() {
    const s = S();
    const chars = data.chars.filter(c => sel.chars.has(c.avatar));
    const lm = linkMap();
    const cascade = [], shared = [];
    if (s.withWorld) {
        const seen = new Set();
        for (const ch of chars) for (const b of booksOf(ch)) {
            if (seen.has(b)) continue; seen.add(b);
            const others = [...(lm.get(b) || [])].filter(a => !sel.chars.has(a));
            if (others.length) shared.push({ book: b, by: others.map(a => data.chars.find(x => x.avatar === a)?.name || stem(a)) });
            else if (!sel.worlds.has(b)) cascade.push(b);
        }
    }
    const worlds = [...new Set([...data.worlds.filter(w => sel.worlds.has(w)), ...cascade])];
    const themes = data.themes.filter(t => sel.themes.has(t.name)).map(t => t.name);
    const regex = data.regex.filter(r => sel.regex.has(r));
    const active = ctx().powerUserSettings?.theme;
    const remainingThemes = data.themes.map(t => t.name).filter(n => !themes.includes(n));
    let switchTo = null, keptTheme = null;
    if (active && themes.includes(active)) {
        if (remainingThemes.length) switchTo = remainingThemes.find(n => /^default$|默认/i.test(n)) || remainingThemes.find(n => /dark v 1\.0/i.test(n)) || remainingThemes[0];
        else keptTheme = active; // 不能删光所有主题：保留当前主题
    }
    const presets = data.presets.filter(x => sel.presets.has(x.key) && !x.active);
    const keptPresets = data.presets.filter(x => sel.presets.has(x.key) && x.active);
    return { presets, keptPresets, chars, worlds, cascade, shared, themes: keptTheme ? themes.filter(n => n !== keptTheme) : themes, switchTo, keptTheme, regex, withChats: s.withChats };
}

/* ---------------- 删除 ---------------- */
async function closeChatIfNeeded(avatars) {
    const c = ctx();
    const cur = c.characterId !== undefined && c.characterId !== null ? c.characters?.[c.characterId] : null;
    if (!cur || !avatars.has(cur.avatar)) return;
    try {
        if (c.executeSlashCommandsWithOptions) await c.executeSlashCommandsWithOptions('/closechat', { handleParserErrors: false, handleExecutionErrors: false });
        else if (c.executeSlashCommands) await c.executeSlashCommands('/closechat');
        else document.getElementById('option_close_chat')?.click();
    } catch (e) { document.getElementById('option_close_chat')?.click(); }
    await sleep(300);
}

async function deleteWorld(name) {
    const mod = await loadWorldInfoModule();
    if (mod) {
        // 酒馆自带函数：同时清理全局启用列表、人设世界书等引用
        const ok = await mod.deleteWorldInfo(name);
        if (ok === false) throw new Error('删除失败');
        return;
    }
    await post('/api/worldinfo/delete', { name });
}

async function runDelete(p, onStep) {
    const c = ctx();
    const total = p.presets.length + p.chars.length + p.worlds.length + p.themes.length + (p.regex.length ? 1 : 0) + (p.switchTo ? 1 : 0);
    let done = 0; const fails = [];
    const step = (label) => { done++; onStep(done, total, label); };
    const ok = { chars: 0, worlds: 0, themes: 0, regex: 0, presets: 0 };

    // 1) 角色卡
    if (p.chars.length) {
        const avatars = new Set(p.chars.map(x => x.avatar));
        onStep(done, total, '正在关闭当前聊天…');
        await closeChatIfNeeded(avatars);
        for (const ch of p.chars) {
            onStep(done, total, `删除角色卡「${ch.name}」`);
            try {
                await post('/api/characters/delete', { avatar_url: ch.avatar, delete_chats: !!p.withChats });
                ok.chars++;
                try { delete c.tagMap?.[ch.avatar]; } catch (e) { /* ignore */ }
                try { ['AlertWI_', 'AlertRegex_', 'mediaWarningShown:'].forEach(k => c.accountStorage?.removeItem(k + ch.avatar)); } catch (e) { /* ignore */ }
                try {
                    const lore = data.charLore; const i = lore.findIndex(l => l && l.name === stem(ch.avatar));
                    if (i !== -1) lore.splice(i, 1);
                } catch (e) { /* ignore */ }
                try { await c.eventSource?.emit(c.eventTypes?.CHARACTER_DELETED || 'characterDeleted', { id: ch.idx, character: ch.ref }); } catch (e) { /* ignore */ }
            } catch (e) { fails.push(`角色「${ch.name}」：${e.message}`); }
            step();
        }
    }
    // 2) 世界书
    for (const w of p.worlds) {
        onStep(done, total, `删除世界书「${w}」`);
        try { await deleteWorld(w); ok.worlds++; } catch (e) { fails.push(`世界书「${w}」：${e.message}`); }
        step();
    }
    // 3) 主题：先切到默认，再删
    if (p.switchTo) {
        onStep(done, total, `切换主题到「${p.switchTo}」`);
        try {
            const selEl = document.getElementById('themes');
            if (selEl && window.jQuery) { window.jQuery(selEl).val(p.switchTo).trigger('change'); }
            else if (selEl) { selEl.value = p.switchTo; selEl.dispatchEvent(new Event('change', { bubbles: true })); }
            else if (c.powerUserSettings) c.powerUserSettings.theme = p.switchTo;
            save();
            await sleep(200);
        } catch (e) { /* ignore */ }
        step();
    }
    for (const t of p.themes) {
        onStep(done, total, `删除主题「${t}」`);
        try {
            if (c.powerUserSettings?.theme === t) throw new Error('仍在使用中，已跳过');
            await post('/api/themes/delete', { name: t });
            ok.themes++;
            document.querySelectorAll('#themes option').forEach(o => { if (o.value === t) o.remove(); });
        } catch (e) { fails.push(`主题「${t}」：${e.message}`); }
        step();
    }
    // 4) 正则美化
    if (p.regex.length) {
        onStep(done, total, `删除 ${p.regex.length} 个正则美化`);
        try {
            const arr = c.extensionSettings.regex;
            for (const r of p.regex) { const i = arr.indexOf(r); if (i !== -1) { arr.splice(i, 1); ok.regex++; } }
            save();
        } catch (e) { fails.push(`正则：${e.message}`); }
        step();
    }
    // 5) 预设
    for (const x of p.presets) {
        onStep(done, total, `删除${x.label}「${x.name}」`);
        try {
            if (activePreset(x.api) === x.name) throw new Error('仍在使用中，已跳过');
            const pm = pmOf(x.api);
            if (pm?.deletePreset) { const r = await pm.deletePreset(x.name); if (r === false) throw new Error('删除失败'); }
            else {
                await post('/api/presets/delete', { name: x.name, apiId: x.api });
                document.querySelectorAll(`select[data-preset-manager-for="${x.api}"] option`).forEach(o => { if (o.textContent.trim() === x.name) o.remove(); });
            }
            ok.presets++;
        } catch (e) { fails.push(`${x.label}「${x.name}」：${e.message}`); }
        step();
    }
    save();

    // 6) 刷新酒馆界面
    onStep(total, total, '正在刷新酒馆…');
    try { if (p.chars.length) await c.getCharacters?.(); } catch (e) { console.warn(e); }
    try { if (p.worlds.length && !(await loadWorldInfoModule())) await c.updateWorldInfoList?.(); } catch (e) { console.warn(e); }
    try {
        if (p.regex.length) {
            if (c.getCurrentChatId?.()) await c.reloadCurrentChat?.();
            else await c.eventSource?.emit(c.eventTypes?.CHAT_CHANGED || 'chat_id_changed', c.getCurrentChatId?.());
        }
    } catch (e) { console.warn(e); }
    return { ok, fails };
}

/* ---------------- 界面 ---------------- */
let sheet = null;
let tab = 'chars';
let query = { chars: '', worlds: '', fx: '', presets: '' };
let busy = false;

function openManager() {
    if (!sheet) {
        sheet = el(`
<div id="bc-overlay" class="bc-root">
  <div class="bc-sheet" role="dialog" aria-label="${TITLE}">
    <div class="bc-grab"></div>
    <header class="bc-head">
      <div class="bc-title"><span class="bc-logo">${ICON.broom}</span><div><b>${TITLE}</b><small>多选后一次确认，全部删除</small></div></div>
      <button class="bc-icon-btn" data-act="close" aria-label="关闭">${ICON.close}</button>
    </header>
    <nav class="bc-tabs" role="tablist">
      <button data-tab="chars">角色卡<em></em></button>
      <button data-tab="worlds">世界书<em></em></button>
      <button data-tab="fx">美化<em></em></button>
      <button data-tab="presets">预设<em></em></button>
    </nav>
    <div class="bc-body"></div>
    <footer class="bc-foot">
      <div class="bc-sum"></div>
      <button class="bc-btn bc-btn-danger" data-act="ask">${ICON.trash}<span>删除所选</span></button>
    </footer>
    <div class="bc-modal" hidden></div>
  </div>
</div>`);
        document.body.appendChild(sheet);
        bind();
    }
    sheet.querySelector('.bc-body').innerHTML = '<div class="bc-loading"><i></i>读取中…</div>';
    requestAnimationFrame(() => sheet.classList.add('open'));
    loadData().then(render).catch(e => { toast('读取失败：' + e.message, 'error'); render(); });
}
function closeManager() { if (busy) return; sheet?.classList.remove('open'); hideModal(); }

function bind() {
    sheet.addEventListener('click', e => {
        if (e.target === sheet) { closeManager(); return; }
        const tb = e.target.closest('[data-tab]');
        if (tb) { tab = tb.dataset.tab; render(); sheet.querySelector('.bc-body').scrollTop = 0; return; }
        const b = e.target.closest('[data-act]');
        if (b) {
            const a = b.dataset.act;
            if (a === 'close') closeManager();
            else if (a === 'ask') ask();
            else if (a === 'all' || a === 'invert' || a === 'none') bulk(a, b.dataset.kind);
            else if (a === 'gall' || a === 'gnone') { const vis = new Set(visible('presets')); data.presets.filter(x => x.api === b.dataset.api && vis.has(x.key)).forEach(x => a === 'gall' ? sel.presets.add(x.key) : sel.presets.delete(x.key)); renderList(); renderSum(); }
            else if (a === 'cancel') hideModal();
            else if (a === 'confirm') doDelete();
            return;
        }
        const row = e.target.closest('.bc-item');
        if (row) { toggle(row.dataset.kind, row.dataset.key); }
    });
    sheet.addEventListener('input', e => {
        if (e.target.classList.contains('bc-q')) { query[tab] = e.target.value.trim().toLowerCase(); renderList(); }
    });
    sheet.addEventListener('change', e => {
        if (e.target.dataset.opt) { S()[e.target.dataset.opt] = e.target.checked; save(); renderList(); renderSum(); }
    });
}

const kindSet = k => sel[k];
function keyObj(kind, key) {
    if (kind === 'regex') return data.regex[Number(key)];
    return key;
}
function toggle(kind, key) {
    const v = keyObj(kind, key); const s = kindSet(kind);
    if (s.has(v)) s.delete(v); else s.add(v);
    renderList(); renderSum();
}
function visible(kind) {
    const q = kind === 'themes' || kind === 'regex' ? query.fx : query[kind];
    const m = t => !q || String(t).toLowerCase().includes(q);
    if (kind === 'chars') return data.chars.filter(c => m(c.name) || m(c.world)).map(c => c.avatar);
    if (kind === 'worlds') return data.worlds.filter(m);
    if (kind === 'themes') return data.themes.filter(t => m(t.name)).map(t => t.name);
    if (kind === 'regex') return data.regex.filter(r => m(r.scriptName || '')).map(r => r);
    if (kind === 'presets') return data.presets.filter(x => m(x.name) || m(x.label)).map(x => x.key);
    return [];
}
function bulk(a, kind) {
    const s = kindSet(kind); const vis = visible(kind);
    if (a === 'all') vis.forEach(v => s.add(v));
    else if (a === 'none') vis.forEach(v => s.delete(v));
    else vis.forEach(v => s.has(v) ? s.delete(v) : s.add(v));
    renderList(); renderSum();
}

function render() {
    if (!sheet) return;
    sheet.querySelectorAll('.bc-tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    const body = sheet.querySelector('.bc-body');
    const ph = { chars: '搜索角色名或世界书', worlds: '搜索世界书', fx: '搜索主题或正则名称', presets: '搜索预设名称' }[tab];
    const s = S();
    body.innerHTML = `
      ${tab === 'chars' ? `
      <section class="bc-card bc-opts">
        <label class="bc-opt"><span class="bc-opt-ic">${ICON.book}</span><span class="bc-opt-t"><b>连带删除绑定的世界书</b><small>其他角色也在用的世界书会自动保留</small></span>
          <span class="bc-switch"><input type="checkbox" data-opt="withWorld" ${s.withWorld ? 'checked' : ''}><i></i></span></label>
        <label class="bc-opt"><span class="bc-opt-ic">${ICON.chat}</span><span class="bc-opt-t"><b>连带删除聊天记录</b><small>删除该角色的全部聊天文件</small></span>
          <span class="bc-switch"><input type="checkbox" data-opt="withChats" ${s.withChats ? 'checked' : ''}><i></i></span></label>
      </section>` : ''}
      <div class="bc-search"><span>${ICON.search}</span><input class="bc-q" type="search" placeholder="${ph}" value="${esc(query[tab])}" autocomplete="off"></div>
      <div class="bc-lists"></div>`;
    renderList(); renderSum();
}

function toolbar(kind, label, n, total) {
    return `<div class="bc-bar"><div class="bc-bar-t">${label}<span>${n ? `已选 ${n} / ` : ''}${total}</span></div>
      <div class="bc-bar-b"><button data-act="all" data-kind="${kind}">全选</button><button data-act="invert" data-kind="${kind}">反选</button>${n ? `<button data-act="none" data-kind="${kind}">清空</button>` : ''}</div></div>`;
}
const box = on => `<span class="bc-cb ${on ? 'on' : ''}">${on ? ICON.check : ''}</span>`;

function renderList() {
    if (!sheet) return;
    const host = sheet.querySelector('.bc-lists'); if (!host) return;
    const p = plan();
    if (tab === 'chars') {
        const vis = new Set(visible('chars'));
        const arr = data.chars.filter(c => vis.has(c.avatar));
        const lm = linkMap();
        const sharedSet = new Set(p.shared.map(x => x.book));
        const thumb = a => { try { return ctx().getThumbnailUrl('avatar', a); } catch (e) { return `/thumbnail?type=avatar&file=${encodeURIComponent(a)}`; } };
        host.innerHTML = toolbar('chars', '角色卡', sel.chars.size, data.chars.length) + (arr.length ? `<div class="bc-list">${arr.map(c => {
            const on = sel.chars.has(c.avatar);
            const books = booksOf(c);
            const tags = books.map(b => {
                let cls = '', tip = '';
                if (on && S().withWorld) { if (sharedSet.has(b)) { cls = 'keep'; tip = '共用·保留'; } else { cls = 'del'; tip = '一起删'; } }
                else if ((lm.get(b)?.size || 0) > 1) { tip = `${lm.get(b).size} 个角色共用`; }
                return `<span class="bc-chip ${cls}">${ICON.book}<span class="bc-chip-n">${esc(b)}</span>${tip ? `<i>${tip}</i>` : ''}</span>`;
            }).join('');
            return `<div class="bc-item ${on ? 'sel' : ''}" data-kind="chars" data-key="${esc(c.avatar)}">
              ${box(on)}
              <img class="bc-ava" loading="lazy" src="${esc(thumb(c.avatar))}" alt="" onerror="this.classList.add('err');this.removeAttribute('src')">
              <div class="bc-main"><b><span class="bc-nm">${esc(c.name)}</span></b>${tags ? `<div class="bc-chips">${tags}</div>` : `<small>${c.hasBook ? '内嵌世界书（随卡删除）' : '未绑定世界书'}</small>`}</div>
            </div>`;
        }).join('')}</div>` : `<div class="bc-empty">${data.chars.length ? '没有匹配的角色' : '还没有角色卡'}</div>`);
    } else if (tab === 'worlds') {
        const arr = visible('worlds');
        const lm = linkMap();
        const casc = new Set(p.cascade);
        const glob = new Set(wiMod?.selected_world_info || []);
        host.innerHTML = toolbar('worlds', '世界书', sel.worlds.size, data.worlds.length) + (arr.length ? `<div class="bc-list">${arr.map(w => {
            const on = sel.worlds.has(w);
            const n = lm.get(w)?.size || 0;
            const meta = [n ? `${n} 个角色绑定` : '未被角色绑定', glob.has(w) ? '全局启用中' : ''].filter(Boolean).join(' · ');
            return `<div class="bc-item ${on ? 'sel' : ''} ${casc.has(w) ? 'casc' : ''}" data-kind="worlds" data-key="${esc(w)}">
              ${box(on || casc.has(w))}<span class="bc-ic">${ICON.book}</span>
              <div class="bc-main"><b><span class="bc-nm">${esc(w)}</span></b><small>${meta}${casc.has(w) ? '<em class="bc-tag del">随角色删除</em>' : ''}</small></div></div>`;
        }).join('')}</div>` : `<div class="bc-empty">${data.worlds.length ? '没有匹配的世界书' : '还没有世界书'}</div>`);
    } else if (tab === 'presets') {
        const vis = new Set(visible('presets'));
        const arr = data.presets.filter(x => vis.has(x.key));
        let html = toolbar('presets', '全部预设', sel.presets.size, data.presets.length);
        if (!arr.length) html += `<div class="bc-empty">${data.presets.length ? '没有匹配的预设' : '没有预设'}</div>`;
        for (const [api, label] of PGROUPS) {
            const g = arr.filter(x => x.api === api); if (!g.length) continue;
            const n = g.filter(x => sel.presets.has(x.key)).length;
            html += `<div class="bc-gap"></div><div class="bc-bar"><div class="bc-bar-t">${label}<span>${n ? `已选 ${n} / ` : ''}${g.length}</span></div><div class="bc-bar-b"><button data-act="gall" data-api="${api}">全选本组</button>${n ? `<button data-act="gnone" data-api="${api}">清空</button>` : ''}</div></div>`;
            html += `<div class="bc-list">${g.map(x => {
                const on = sel.presets.has(x.key);
                return `<div class="bc-item ${on ? 'sel' : ''}" data-kind="presets" data-key="${esc(x.key)}">${box(on)}<span class="bc-ic">${ICON.brush}</span>
                  <div class="bc-main"><b><span class="bc-nm">${esc(x.name)}</span>${x.active ? '<em class="bc-tag on">使用中</em>' : ''}</b><small>${x.active ? (on ? '正在使用，将保留不删' : '当前使用中') : label}</small></div></div>`;
            }).join('')}</div>`;
        }
        host.innerHTML = html;
    } else {
        const active = ctx().powerUserSettings?.theme;
        const th = visible('themes');
        const rx = visible('regex');
        host.innerHTML =
            toolbar('themes', 'UI 主题', sel.themes.size, data.themes.length) + (th.length ? `<div class="bc-list">${th.map(n => {
                const on = sel.themes.has(n);
                const isAct = n === active;
                const note = isAct ? (on ? (p.switchTo ? `删除前自动切换到「${esc(p.switchTo)}」` : '这是唯一主题，将保留') : '当前使用中') : 'UI 主题文件';
                return `<div class="bc-item ${on ? 'sel' : ''}" data-kind="themes" data-key="${esc(n)}">${box(on)}<span class="bc-ic">${ICON.brush}</span>
                  <div class="bc-main"><b><span class="bc-nm">${esc(n)}</span>${isAct ? '<em class="bc-tag on">使用中</em>' : ''}</b><small>${note}</small></div></div>`;
            }).join('')}</div>` : `<div class="bc-empty">${data.themes.length ? '没有匹配的主题' : '没有 UI 主题'}</div>`)
            + `<div class="bc-gap"></div>`
            + toolbar('regex', '正则美化', sel.regex.size, data.regex.length) + (rx.length ? `<div class="bc-list">${rx.map(r => {
                const i = data.regex.indexOf(r); const on = sel.regex.has(r);
                const find = String(r.findRegex || '').slice(0, 80);
                return `<div class="bc-item ${on ? 'sel' : ''}" data-kind="regex" data-key="${i}">${box(on)}<span class="bc-ic rx">.*</span>
                  <div class="bc-main"><b><span class="bc-nm">${esc(r.scriptName || '（未命名）')}</span>${r.disabled ? '<em class="bc-tag">已禁用</em>' : ''}</b><small class="bc-mono">${esc(find) || '—'}</small></div></div>`;
            }).join('')}</div>` : `<div class="bc-empty">${data.regex.length ? '没有匹配的正则' : '没有全局正则脚本'}</div>`);
    }
    // tab 计数
    const cnt = { chars: sel.chars.size, worlds: sel.worlds.size, fx: sel.themes.size + sel.regex.size, presets: sel.presets.size };
    sheet.querySelectorAll('.bc-tabs button').forEach(b => { b.querySelector('em').textContent = cnt[b.dataset.tab] || ''; });
}

function summaryParts(p) {
    const fx = p.themes.length + p.regex.length;
    return [p.chars.length ? `${p.chars.length} 张角色卡` : '', p.worlds.length ? `${p.worlds.length} 本世界书` : '', fx ? `${fx} 个美化` : '', p.presets.length ? `${p.presets.length} 个预设` : ''].filter(Boolean);
}
function renderSum() {
    if (!sheet) return;
    const p = plan(); const parts = summaryParts(p);
    sheet.querySelector('.bc-sum').innerHTML = parts.length ? `<small>将删除</small><b>${parts.join('、')}</b>` : '<small>未选择</small><b>勾选要删除的内容</b>';
    sheet.querySelector('[data-act="ask"]').disabled = !parts.length || busy;
}

function hideModal() { const m = sheet?.querySelector('.bc-modal'); if (m) { m.hidden = true; m.innerHTML = ''; } }
function ask() {
    const p = plan(); const parts = summaryParts(p);
    if (!parts.length) return;
    const names = (arr, f = x => x) => arr.slice(0, 40).map(x => `<span>${esc(f(x))}</span>`).join('') + (arr.length > 40 ? `<span class="more">等 ${arr.length} 项</span>` : '');
    const sec = (t, arr, f, extra = '') => arr.length ? `<div class="bc-cf-sec"><div class="bc-cf-h">${t}<em>${arr.length}</em></div><div class="bc-cf-names">${names(arr, f)}</div>${extra}</div>` : '';
    const m = sheet.querySelector('.bc-modal');
    m.innerHTML = `
      <div class="bc-dialog" role="alertdialog">
        <div class="bc-dl-ic">${ICON.trash}</div>
        <h3>确认删除</h3>
        <p class="bc-dl-sum">将删除 <b>${parts.join('、')}</b></p>
        <div class="bc-cf">
          ${sec('角色卡', p.chars, c => c.name, p.chars.length ? `<div class="bc-cf-note">${p.withChats ? '聊天记录一起删除' : '保留聊天记录'}</div>` : '')}
          ${sec('世界书', p.worlds, x => x, p.cascade.length ? `<div class="bc-cf-note">其中 ${p.cascade.length} 本随角色卡一起删除</div>` : '')}
          ${p.shared.length ? `<div class="bc-cf-sec keep"><div class="bc-cf-h">共用世界书 · 保留<em>${p.shared.length}</em></div><div class="bc-cf-list">${p.shared.map(x => `<div><b>${esc(x.book)}</b><small>仍被 ${esc(x.by.slice(0, 3).join('、'))}${x.by.length > 3 ? ` 等 ${x.by.length} 个角色` : ''} 使用</small></div>`).join('')}</div></div>` : ''}
          ${sec('UI 主题', p.themes, x => x, p.switchTo ? `<div class="bc-cf-note">当前主题会先自动切换到「${esc(p.switchTo)}」</div>` : (p.keptTheme ? `<div class="bc-cf-note">「${esc(p.keptTheme)}」是最后一个主题，保留</div>` : ''))}
          ${sec('正则美化', p.regex, r => r.scriptName || '（未命名）')}
          ${sec('预设', p.presets, x => x.label + ' · ' + x.name, p.keptPresets.length ? `<div class="bc-cf-note">${p.keptPresets.length} 个正在使用的预设会保留</div>` : '')}
        </div>
        <div class="bc-dl-warn">${ICON.warn}<span>删除后无法恢复</span></div>
        <div class="bc-progress" hidden><div class="bc-pbar"><i></i></div><div class="bc-ptext"></div></div>
        <div class="bc-dl-btns"><button class="bc-btn" data-act="cancel">取消</button><button class="bc-btn bc-btn-danger" data-act="confirm">确定删除</button></div>
      </div>`;
    m.hidden = false;
}

async function doDelete() {
    if (busy) return;
    const p = plan();
    const m = sheet.querySelector('.bc-modal');
    busy = true; m.classList.add('busy');
    m.querySelector('.bc-progress').hidden = false;
    m.querySelector('.bc-dl-btns').hidden = true;
    m.querySelector('.bc-dl-warn').hidden = true;
    const bar = m.querySelector('.bc-pbar i'), txt = m.querySelector('.bc-ptext');
    let res;
    try {
        res = await runDelete(p, (d, t, label) => { bar.style.width = (t ? Math.round(d / t * 100) : 100) + '%'; txt.textContent = `${label || ''}  ${d}/${t}`; });
    } catch (e) { res = { ok: {}, fails: [e.message || String(e)] }; }
    busy = false; m.classList.remove('busy');
    sel.chars.clear(); sel.worlds.clear(); sel.themes.clear(); sel.regex.clear(); sel.presets.clear();
    const o = res.ok;
    const parts = [o.chars ? `${o.chars} 张角色卡` : '', o.worlds ? `${o.worlds} 本世界书` : '', (o.themes + o.regex) ? `${o.themes + o.regex} 个美化` : '', o.presets ? `${o.presets} 个预设` : ''].filter(Boolean);
    if (res.fails.length) {
        console.warn('[批量清理] 失败项', res.fails);
        toast(`${parts.length ? '已删除 ' + parts.join('、') + '；' : ''}${res.fails.length} 项失败：${res.fails.slice(0, 2).join('；')}`, parts.length ? 'warning' : 'error');
    } else toast(`已删除 ${parts.join('、')}`, 'success');
    hideModal();
    await loadData().catch(() => {});
    render(); renderPanel();
}

/* ---------------- 设置面板 + 魔杖菜单 ---------------- */
function renderPanel() {
    const el2 = document.getElementById('bc-panel-state'); if (!el2) return;
    try {
        const c = ctx();
        el2.textContent = `角色卡 ${c.characters?.length || 0} 张 · 正则 ${c.extensionSettings?.regex?.length || 0} 个`;
    } catch (e) { el2.textContent = ''; }
}
function addSettingsPanel() {
    if (document.getElementById('bc-settings')) return;
    const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (!host) return;
    const html = el(`
<div id="bc-settings" class="bc-settings">
  <div class="inline-drawer">
    <div class="inline-drawer-toggle inline-drawer-header">
      <b>${TITLE}</b>
      <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
    </div>
    <div class="inline-drawer-content">
      <div class="bc-panel">
        <div id="bc-panel-state" class="bc-panel-state"></div>
        <div class="bc-panel-tip">角色卡（可连带世界书、聊天）· 世界书 · 主题 / 正则美化 · 预设，多选后确认一次全部删除</div>
        <button class="bc-btn bc-btn-dark bc-open-btn" type="button">打开批量清理</button>
      </div>
    </div>
  </div>
</div>`);
    host.appendChild(html);
    html.querySelector('.bc-open-btn').addEventListener('click', openManager);
    renderPanel();
}
function addWandItem() {
    if (document.getElementById('bc-wand')) return;
    const menu = document.getElementById('extensionsMenu'); if (!menu) return;
    const it = el(`<div id="bc-wand" class="list-group-item flex-container flexGap5 interactable" tabindex="0" title="${TITLE}"><div class="fa-solid fa-broom extensionsMenuExtensionButton"></div><span>${TITLE}</span></div>`);
    it.addEventListener('click', () => { openManager(); try { menu.style.display = 'none'; } catch (e) { /* ignore */ } });
    menu.appendChild(it);
}

/* ---------------- 更新弹窗 ---------------- */
function showChangelog() {
    const s = S();
    if (s.lastSeenVersion === VERSION) return;
    const b = el(`
<div class="bc-root bc-cl-overlay">
  <div class="bc-cl">
    <div class="bc-cl-top"><span class="bc-logo">${ICON.broom}</span><span class="bc-cl-badge">v${VERSION}</span></div>
    <h3>${TITLE} · 更新内容</h3>
    <ul>${CHANGELOG.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    <p class="bc-cl-tip">入口：扩展设置里的「${TITLE}」，或魔杖菜单</p>
    <button class="bc-btn bc-btn-dark" type="button">知道了</button>
  </div>
</div>`);
    const close = () => { b.classList.remove('open'); setTimeout(() => b.remove(), 220); s.lastSeenVersion = VERSION; save(); };
    b.querySelector('button').addEventListener('click', close);
    b.addEventListener('click', e => { if (e.target === b) close(); });
    document.body.appendChild(b);
    requestAnimationFrame(() => b.classList.add('open'));
}

/* ---------------- 启动 ---------------- */
function init() {
    S();
    const ui = () => { addSettingsPanel(); addWandItem(); renderPanel(); };
    ui();
    try {
        const { eventSource, eventTypes } = ctx();
        if (eventSource && eventTypes?.APP_READY) eventSource.on(eventTypes.APP_READY, ui);
        if (eventSource && eventTypes?.CHARACTER_PAGE_LOADED) eventSource.on(eventTypes.CHARACTER_PAGE_LOADED, renderPanel);
    } catch (e) { /* ignore */ }
    let tries = 0;
    const t = setInterval(() => { ui(); if ((document.getElementById('bc-settings') && document.getElementById('bc-wand')) || ++tries > 30) clearInterval(t); }, 1000);
    setTimeout(showChangelog, 1500);
    window.BatchCleaner = { open: openManager, version: VERSION };
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
