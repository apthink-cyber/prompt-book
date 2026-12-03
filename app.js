/* 나만의 프롬프트 북 — 로컬 데이터 병합 + 검색/필터/1클릭 복사
 * 기본 데이터: prompts.json (배포된 파일)
 * 사용자 데이터: localStorage (추가 / 수정 / 숨김)
 */
(function () {
  'use strict';

  var LS_KEY = 'promptbook.local.v1';
  var THEME_KEY = 'promptbook.theme';
  var ALL = '전체';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var base = { version: 1, updated: '', prompts: [] };
  var local = { adds: [], edits: {}, hidden: [], hiddenAt: {}, deleted: {}, updatedAt: '' };
  var state = { q: '', cat: ALL, open: {}, fill: {}, editingId: null, ready: false };

  var grid = $('#grid');
  var tabsEl = $('#tabs');
  var countEl = $('#count');
  var searchEl = $('#search');
  var searchWrap = $('#searchWrap');
  var toastEl = $('#toast');
  var editor = $('#editor');
  var dataSheet = $('#dataSheet');

  /* ---------------- helpers ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var VAR_RE = /\[([^\[\]\n]{1,40})\]/g;

  function varsOf(text) {
    var out = [], m;
    VAR_RE.lastIndex = 0;
    while ((m = VAR_RE.exec(String(text || '')))) {
      var v = m[1].trim();
      if (v && out.indexOf(v) === -1) out.push(v);
    }
    return out;
  }

  function fillText(text, fills) {
    return String(text || '').replace(VAR_RE, function (whole, name) {
      var v = fills && fills[name.trim()];
      v = (v == null ? '' : String(v)).trim();
      return v ? v : whole;
    });
  }

  function previewHTML(text, fills) {
    var s = String(text || '');
    var out = '', last = 0, m;
    VAR_RE.lastIndex = 0;
    while ((m = VAR_RE.exec(s))) {
      out += esc(s.slice(last, m.index));
      var name = m[1].trim();
      var v = fills && fills[name] != null ? String(fills[name]).trim() : '';
      out += v ? '<span class="var filled" title="채운 값">' + esc(v) + '</span>'
               : '<span class="var">' + esc(m[0]) + '</span>';
      last = m.index + m[0].length;
    }
    return out + esc(s.slice(last));
  }

  function toast(msg, ms) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { toastEl.classList.remove('show'); }, ms || 1900);
  }

  function genId() {
    return 'u-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  /* ---------------- storage ---------------- */
  function nowIso() { return new Date().toISOString(); }

  function loadLocal() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (!raw) return;
      var o = JSON.parse(raw);
      var stamp = o.updatedAt || nowIso();
      local.adds = Array.isArray(o.adds) ? o.adds.filter(function (p) { return p && p.title && p.content; }).map(function (p) {
        return Object.assign({}, p, { updatedAt: p.updatedAt || stamp });
      }) : [];
      local.edits = {};
      if (o.edits && typeof o.edits === 'object') {
        Object.keys(o.edits).forEach(function (id) {
          var e = o.edits[id] || {};
          local.edits[id] = Object.assign({}, e, { updatedAt: e.updatedAt || stamp });
        });
      }
      local.hidden = Array.isArray(o.hidden) ? o.hidden.slice() : [];
      local.hiddenAt = (o.hiddenAt && typeof o.hiddenAt === 'object') ? o.hiddenAt : {};
      local.deleted = (o.deleted && typeof o.deleted === 'object') ? o.deleted : {};
      local.updatedAt = o.updatedAt || stamp;
      /* 예전 형식(hidden 배열만) → 숨긴 시각 채우기 */
      local.hidden.forEach(function (id) { if (!local.hiddenAt[id]) local.hiddenAt[id] = stamp; });
    } catch (e) { /* 깨진 저장값은 무시 */ }
  }
  function saveLocal() {
    try {
      local.updatedAt = local.updatedAt || nowIso();
      localStorage.setItem(LS_KEY, JSON.stringify(local));
    } catch (e) {
      toast('저장 공간이 부족해 저장하지 못했어요');
    }
  }

  /* ---------------- merge ---------------- */
  function merged() {
    var list = [];
    (base.prompts || []).forEach(function (p) {
      if (!p || !p.id) return;
      if (local.hidden.indexOf(p.id) !== -1) return;
      var item = {
        id: p.id, title: p.title, category: p.category || '기타',
        tags: Array.isArray(p.tags) ? p.tags : [],
        description: p.description || '', content: p.content || '',
        _base: true
      };
      var ed = local.edits[p.id];
      if (ed) {
        item.title = ed.title || item.title;
        item.category = ed.category || item.category;
        item.tags = Array.isArray(ed.tags) ? ed.tags : item.tags;
        item.description = ed.description != null ? ed.description : item.description;
        item.content = ed.content || item.content;
        item._edited = true;
      }
      list.push(item);
    });
    (local.adds || []).forEach(function (p) {
      if (!p) return;
      list.push({
        id: p.id, title: p.title, category: p.category || '기타',
        tags: Array.isArray(p.tags) ? p.tags : [],
        description: p.description || '', content: p.content || '',
        _mine: true
      });
    });
    return list;
  }

  function categoriesOf(list) {
    var out = [];
    (base.categories || []).forEach(function (c) { if (c && out.indexOf(c) === -1) out.push(c); });
    list.forEach(function (p) { if (p.category && out.indexOf(p.category) === -1) out.push(p.category); });
    return out;
  }

  function visible() {
    var list = merged();
    var q = state.q.trim().toLowerCase();
    return list.filter(function (p) {
      if (state.cat !== ALL && p.category !== state.cat) return false;
      if (!q) return true;
      var hay = [p.title, p.description, p.content, p.category, (p.tags || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
    });
  }

  /* ---------------- render ---------------- */
  function renderTabs() {
    var list = merged();
    var cats = categoriesOf(list);
    if (state.cat !== ALL && cats.indexOf(state.cat) === -1) state.cat = ALL;
    var counts = {};
    list.forEach(function (p) { counts[p.category] = (counts[p.category] || 0) + 1; });

    var html = tabHTML(ALL, list.length, state.cat === ALL);
    cats.forEach(function (c) { html += tabHTML(c, counts[c] || 0, state.cat === c); });
    tabsEl.innerHTML = html;
  }
  function tabHTML(name, n, on) {
    return '<button class="tab" role="tab" type="button" data-cat="' + esc(name) + '" aria-selected="' + (on ? 'true' : 'false') + '">' +
      esc(name) + '<span class="n">' + n + '</span></button>';
  }

  function cardHTML(p) {
    var isOpen = !!state.open[p.id];
    var fills = state.fill[p.id] || {};
    var vars = varsOf(p.content);
    var tags = (p.tags || []).map(function (t) { return '<span class="tag">#' + esc(t) + '</span>'; }).join('');
    var flag = p._mine ? '<span class="flag">내가 추가</span>' : (p._edited ? '<span class="flag">수정됨</span>' : '');

    var body = '';
    if (isOpen) {
      var varFields = vars.map(function (v) {
        return '<div class="field"><label for="v-' + esc(p.id) + '-' + esc(v) + '">' + esc(v) + '</label>' +
          '<input data-var="' + esc(v) + '" id="v-' + esc(p.id) + '-' + esc(v) + '" value="' + esc(fills[v] || '') + '" placeholder="' + esc(v) + '" autocomplete="off"></div>';
      }).join('');
      body = '<div class="card-body">' +
        '<div class="preview" data-preview>' + previewHTML(p.content, fills) + '</div>' +
        (vars.length
          ? '<div class="vars-title">변수 채우기 <span class="line"></span>' + vars.length + '개</div>' +
            '<div class="vars' + (vars.length > 1 ? ' two' : '') + '">' + varFields + '</div>'
          : '<div class="note">이 프롬프트에는 [대괄호] 변수가 없습니다. 그대로 복사해 쓰면 됩니다.</div>') +
        '<div class="card-tools">' +
          '<button class="btn sm" type="button" data-act="edit">수정</button>' +
          '<button class="btn sm danger" type="button" data-act="del">' + (p._mine ? '삭제' : '숨기기') + '</button>' +
          '<span class="spacer"></span>' +
          '<span class="hint-text" style="margin:0">' + (p._mine ? '내가 추가한 프롬프트' : (p._edited ? '기본 프롬프트 · 수정본' : '기본 프롬프트')) + '</span>' +
        '</div>' +
      '</div>';
    }

    return '<article class="card' + (isOpen ? ' open' : '') + '" data-id="' + esc(p.id) + '">' +
      '<div class="card-top"><span class="chip">' + esc(p.category) + '</span>' + flag + '<span class="spacer"></span></div>' +
      '<h3>' + esc(p.title) + '</h3>' +
      (p.description ? '<p class="desc">' + esc(p.description) + '</p>' : '<p class="desc"></p>') +
      '<div class="tags">' + tags + '</div>' +
      '<div class="card-foot">' +
        '<button class="copy" type="button" data-act="copy">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>' +
          '복사</button>' +
        '<button class="toggle" type="button" data-act="toggle" aria-expanded="' + (isOpen ? 'true' : 'false') + '">' +
          (isOpen ? '접기' : '보기') +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>' +
        '</button>' +
      '</div>' + body + '</article>';
  }

  function renderGrid() {
    var list = visible();
    if (!state.ready) {
      grid.innerHTML = '<div class="empty"><p>불러오는 중…</p></div>';
      return;
    }
    if (!list.length) {
      var isSearch = !!state.q.trim() || state.cat !== ALL;
      grid.innerHTML = '<div class="empty">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
        '<p>' + (isSearch ? '조건에 맞는 프롬프트가 없어요' : '아직 프롬프트가 없어요') + '</p>' +
        '<small>' + (isSearch ? '검색어를 줄이거나 다른 카테고리를 눌러 보세요.' : '오른쪽 위 “새 프롬프트”로 추가할 수 있어요.') + '</small>' +
        '</div>';
    } else {
      grid.innerHTML = list.map(cardHTML).join('');
    }
    countEl.innerHTML = '<b>' + list.length + '</b> / ' + merged().length + '개';
    searchWrap.classList.toggle('has-value', !!state.q);
  }

  function renderAll() {
    renderTabs();
    renderGrid();
  }

  /* ---------------- copy ---------------- */
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      ok ? resolve() : reject(new Error('copy failed'));
    });
  }

  function handleCopy(btn, id) {
    var p = merged().filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    var text = fillText(p.content, state.fill[id] || {});
    copyText(text).then(function () {
      var original = btn.innerHTML;
      btn.classList.add('done');
      btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m20 6-11 11-5-5"/></svg>복사됨 ✓';
      toast('클립보드에 복사했어요');
      clearTimeout(btn._t);
      btn._t = setTimeout(function () {
        btn.classList.remove('done');
        btn.innerHTML = original;
      }, 1700);
    }).catch(function () {
      toast('복사에 실패했어요 · 길게 눌러 직접 복사해 주세요');
    });
  }

  /* ---------------- editor ---------------- */
  var fTitle = $('#fTitle'), fCat = $('#fCat'), fNewCat = $('#fNewCat'),
      newCatField = $('#newCatField'), fTags = $('#fTags'), fDesc = $('#fDesc'),
      fContent = $('#fContent'), varHint = $('#varHint');

  function buildCatOptions(selected) {
    var cats = categoriesOf(merged());
    if (selected && cats.indexOf(selected) === -1) cats.push(selected);
    fCat.innerHTML = cats.map(function (c) {
      return '<option value="' + esc(c) + '">' + esc(c) + '</option>';
    }).join('') + '<option value="__new">＋ 새 카테고리…</option>';
    if (selected) fCat.value = selected;
    toggleNewCat();
  }
  function toggleNewCat() {
    var isNew = fCat.value === '__new';
    newCatField.hidden = !isNew;
    if (isNew) setTimeout(function () { fNewCat.focus(); }, 30);
  }
  fCat.addEventListener('change', toggleNewCat);

  function openEditor(id) {
    state.editingId = id || null;
    var p = id ? merged().filter(function (x) { return x.id === id; })[0] : null;
    $('#editorTitle').textContent = p ? '프롬프트 수정' : '새 프롬프트';
    fTitle.value = p ? p.title : '';
    buildCatOptions(p ? p.category : (state.cat !== ALL ? state.cat : (categoriesOf(merged())[0] || '기타')));
    fNewCat.value = '';
    fTags.value = p ? (p.tags || []).join(', ') : '';
    fDesc.value = p ? p.description : '';
    fContent.value = p ? p.content : '';
    updateVarHint();
    editor.showModal();
    setTimeout(function () { fTitle.focus(); }, 40);
  }

  function updateVarHint() {
    var vs = varsOf(fContent.value);
    varHint.textContent = vs.length ? '감지된 변수 ' + vs.length + '개: ' + vs.map(function (v) { return '[' + v + ']'; }).join(' ') : '감지된 변수: 없음';
  }
  fContent.addEventListener('input', updateVarHint);

  $('#editorForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var title = fTitle.value.trim();
    var content = fContent.value.trim();
    if (!title || !content) { toast('제목과 내용을 입력해 주세요'); return; }
    var cat = fCat.value === '__new' ? (fNewCat.value.trim() || '기타') : fCat.value;
    var tags = fTags.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 8);
    var payload = { title: title, category: cat, tags: tags, description: fDesc.value.trim(), content: content };
    var id = state.editingId;
    var stamp = nowIso();

    if (id) {
      var isBase = (base.prompts || []).some(function (b) { return b.id === id; });
      if (isBase) {
        local.edits[id] = Object.assign({}, payload, { updatedAt: stamp });
        local.hidden = local.hidden.filter(function (x) { return x !== id; });
        delete local.hiddenAt[id];
      } else {
        var i = local.adds.findIndex(function (a) { return a.id === id; });
        if (i >= 0) local.adds[i] = Object.assign({}, local.adds[i], payload, { updatedAt: stamp });
        else local.adds.push(Object.assign({ id: id, updatedAt: stamp }, payload));
      }
    } else {
      local.adds.push(Object.assign({ id: genId(), updatedAt: stamp }, payload));
      state.cat = ALL;
    }
    delete local.deleted[id];
    local.updatedAt = stamp;
    saveLocal();
    editor.close();
    renderAll();
    toast(id ? '수정했어요' : '프롬프트를 추가했어요');
    scheduleSyncPush();
  });

  $('#addBtn').addEventListener('click', function () { openEditor(null); });
  $('#editorClose').addEventListener('click', function () { editor.close(); });
  $('#editorCancel').addEventListener('click', function () { editor.close(); });
  editor.addEventListener('click', function (ev) { if (ev.target === editor) editor.close(); });

  /* ---------------- delete ---------------- */
  function deletePrompt(id) {
    var p = merged().filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    var isBase = (base.prompts || []).some(function (b) { return b.id === id; });
    var msg = isBase
      ? '「' + p.title + '」을 목록에서 숨길까요?\n\n데이터 관리 → 기본값으로 되돌리기로 복원할 수 있습니다.'
      : '「' + p.title + '」을 삭제할까요?\n\n이 작업은 되돌릴 수 없습니다.';
    if (!confirm(msg)) return;
    if (isBase) {
      if (local.hidden.indexOf(id) === -1) local.hidden.push(id);
      local.hiddenAt[id] = nowIso();
      delete local.edits[id];
    } else {
      local.adds = local.adds.filter(function (a) { return a.id !== id; });
      local.deleted[id] = nowIso();
    }
    local.updatedAt = nowIso();
    delete state.open[id];
    delete state.fill[id];
    saveLocal();
    renderAll();
    toast(isBase ? '목록에서 숨겼어요' : '삭제했어요');
    scheduleSyncPush();
  }

  /* ---------------- grid events ---------------- */
  grid.addEventListener('click', function (ev) {
    var btn = ev.target.closest('[data-act]');
    if (!btn) return;
    var card = btn.closest('.card');
    var id = card && card.getAttribute('data-id');
    var act = btn.getAttribute('data-act');
    if (act === 'copy') return handleCopy(btn, id);
    if (act === 'edit') return openEditor(id);
    if (act === 'del') return deletePrompt(id);
    if (act === 'toggle') {
      if (state.open[id]) {
        delete state.open[id];
        var prev = $('#grid .card[data-id="' + cssEscape(id) + '"]');
        var body = prev && prev.querySelector('.card-body');
        if (prev && body) {
          prev.classList.remove('open');
          body.remove();
          var t = prev.querySelector('.toggle');
          t.setAttribute('aria-expanded', 'false');
          t.innerHTML = '보기<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
        } else {
          renderGrid();
        }
      } else {
        state.open[id] = true;
        renderGrid();
        setTimeout(function () {
          var el = $('#grid .card[data-id="' + cssEscape(id) + '"]');
          if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }, 30);
      }
      return;
    }
  });

  grid.addEventListener('input', function (ev) {
    var inp = ev.target.closest('[data-var]');
    if (!inp) return;
    var card = inp.closest('.card');
    var id = card && card.getAttribute('data-id');
    if (!id) return;
    var name = inp.getAttribute('data-var');
    state.fill[id] = state.fill[id] || {};
    state.fill[id][name] = inp.value;
    var p = merged().filter(function (x) { return x.id === id; })[0];
    var prev = card.querySelector('[data-preview]');
    if (p && prev) prev.innerHTML = previewHTML(p.content, state.fill[id]);
  });

  function cssEscape(s) {
    if (window.CSS && CSS.escape) return CSS.escape(s);
    return String(s).replace(/["\\]/g, '\\$&');
  }

  /* ---------------- tabs / search ---------------- */
  tabsEl.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-cat]');
    if (!b) return;
    state.cat = b.getAttribute('data-cat');
    renderAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  searchEl.addEventListener('input', function () {
    state.q = searchEl.value;
    renderGrid();
  });
  $('#clearSearch').addEventListener('click', function () {
    searchEl.value = '';
    state.q = '';
    renderGrid();
    searchEl.focus();
  });
  document.addEventListener('keydown', function (ev) {
    var tag = (ev.target.tagName || '').toLowerCase();
    var typing = tag === 'input' || tag === 'textarea' || tag === 'select' || ev.target.isContentEditable;
    if (ev.key === '/' && !typing) {
      ev.preventDefault();
      searchEl.focus();
      searchEl.select();
    }
    if (ev.key === 'Escape' && document.activeElement === searchEl && searchEl.value) {
      searchEl.value = '';
      state.q = '';
      renderGrid();
    }
  });

  /* ---------------- theme ---------------- */
  var themeBtn = $('#themeBtn');
  function applyThemeIcon() {
    var dark = document.documentElement.getAttribute('data-theme') === 'dark';
    $('#themeIcon').outerHTML = dark
      ? '<svg id="themeIcon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>'
      : '<svg id="themeIcon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
    themeBtn.setAttribute('aria-label', dark ? '라이트 모드로 전환' : '다크 모드로 전환');
  }
  themeBtn.addEventListener('click', function () {
    var dark = document.documentElement.getAttribute('data-theme') === 'dark';
    var next = dark ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
    applyThemeIcon();
  });
  applyThemeIcon();

  /* ---------------- data sheet ---------------- */
  function plainPrompt(p) {
    return {
      id: p.id,
      title: p.title,
      category: p.category,
      tags: p.tags || [],
      description: p.description || '',
      content: p.content
    };
  }
  function exportObject() {
    return {
      version: base.version || 1,
      updated: new Date().toISOString().slice(0, 10),
      categories: categoriesOf(merged()),
      prompts: merged().map(plainPrompt)
    };
  }

  function renderStats() {
    var m = merged();
    var mine = m.filter(function (p) { return p._mine; }).length;
    var edited = Object.keys(local.edits).length;
    var hidden = local.hidden.length;
    $('#stats').innerHTML =
      '<span class="stat">전체 <b>' + m.length + '</b></span>' +
      '<span class="stat">기본 <b>' + (base.prompts || []).length + '</b></span>' +
      '<span class="stat">내가 추가 <b>' + mine + '</b></span>' +
      '<span class="stat">수정 <b>' + edited + '</b></span>' +
      '<span class="stat">숨김 <b>' + hidden + '</b></span>';
  }

  $('#dataBtn').addEventListener('click', function () {
    renderStats();
    dataSheet.showModal();
  });
  $('#dataClose').addEventListener('click', function () { dataSheet.close(); });
  dataSheet.addEventListener('click', function (ev) { if (ev.target === dataSheet) dataSheet.close(); });

  $('#exportFile').addEventListener('click', function () {
    var data = JSON.stringify(exportObject(), null, 2);
    var blob = new Blob([data], { type: 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'prompts-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    toast('JSON 파일로 저장했어요');
  });

  $('#exportClip').addEventListener('click', function () {
    copyText(JSON.stringify(exportObject(), null, 2))
      .then(function () { toast('JSON을 복사했어요 · 채팅에 붙여넣으세요'); })
      .catch(function () { toast('복사에 실패했어요'); });
  });

  var importText = $('#importText');
  $('#importFile').addEventListener('change', function (ev) {
    var f = ev.target.files && ev.target.files[0];
    if (!f) return;
    var r = new FileReader();
    r.onload = function () { importText.value = String(r.result || ''); toast('파일을 읽었어요 · “가져오기 적용”을 누르세요'); };
    r.readAsText(f, 'utf-8');
  });

  function normalizeImported(raw) {
    var obj;
    try { obj = JSON.parse(raw); } catch (e) { return { error: 'JSON 형식이 올바르지 않습니다.' }; }
    var arr = Array.isArray(obj) ? obj : (obj && Array.isArray(obj.prompts) ? obj.prompts : null);
    if (!arr) return { error: '"prompts" 배열을 찾을 수 없습니다.' };
    var out = [], skipped = 0;
    arr.forEach(function (p, i) {
      if (!p || !p.title || !p.content) { skipped++; return; }
      out.push({
        id: p.id ? String(p.id) : 'imp-' + Date.now().toString(36) + '-' + i,
        title: String(p.title).slice(0, 120),
        category: p.category ? String(p.category).slice(0, 30) : '기타',
        tags: Array.isArray(p.tags) ? p.tags.map(String).slice(0, 8) : [],
        description: p.description ? String(p.description).slice(0, 300) : '',
        content: String(p.content),
        updatedAt: nowIso()
      });
    });
    if (!out.length) return { error: '가져올 수 있는 프롬프트가 없습니다. (title, content 필요)' };
    return { items: out, skipped: skipped, categories: obj && Array.isArray(obj.categories) ? obj.categories : null };
  }

  $('#importApply').addEventListener('click', function () {
    var raw = importText.value.trim();
    if (!raw) { toast('가져올 JSON을 붙여넣거나 파일을 선택하세요'); return; }
    var res = normalizeImported(raw);
    if (res.error) { toast(res.error); return; }
    var mode = (document.querySelector('input[name="importMode"]:checked') || {}).value || 'merge';
    var baseIds = (base.prompts || []).map(function (b) { return b.id; });

    if (mode === 'replace') {
      if (!confirm('현재 목록을 모두 지우고 가져온 ' + res.items.length + '개로 교체할까요?')) return;
      local.adds = [];
      local.edits = {};
      local.hidden = [];
      res.items.forEach(function (p) {
        if (baseIds.indexOf(p.id) !== -1) {
          local.edits[p.id] = { title: p.title, category: p.category, tags: p.tags, description: p.description, content: p.content };
        } else {
          local.adds.push(p);
        }
      });
      local.hidden = baseIds.filter(function (id) {
        return !res.items.some(function (p) { return p.id === id; });
      });
    } else {
      var added = 0, updated = 0;
      res.items.forEach(function (p) {
        if (baseIds.indexOf(p.id) !== -1) {
          local.edits[p.id] = { title: p.title, category: p.category, tags: p.tags, description: p.description, content: p.content };
          local.hidden = local.hidden.filter(function (x) { return x !== p.id; });
          updated++;
        } else {
          var i = local.adds.findIndex(function (a) { return a.id === p.id; });
          if (i >= 0) { local.adds[i] = Object.assign({}, local.adds[i], p); updated++; }
          else { local.adds.push(p); added++; }
        }
      });
      res.skipped = (res.skipped || 0);
    }
    saveLocal();
    importText.value = '';
    $('#importFile').value = '';
    local.updatedAt = nowIso();
    renderStats();
    renderAll();
    toast(mode === 'replace' ? '목록을 교체했어요 (' + res.items.length + '개)' : '가져왔어요 (+' + res.items.length + '개)');
    scheduleSyncPush();
  });

  $('#resetBtn').addEventListener('click', function () {
    if (!confirm('내가 추가·수정·숨긴 내용을 모두 지우고 기본 목록으로 되돌릴까요?\n\n동기화를 켜 두었다면 다른 기기에도 이 상태로 반영됩니다.')) return;
    local = { adds: [], edits: {}, hidden: [], hiddenAt: {}, deleted: {}, updatedAt: nowIso() };
    try { localStorage.removeItem(LS_KEY); } catch (e) {}
    saveLocal();
    renderStats();
    renderAll();
    toast('기본 목록으로 되돌렸어요');
    scheduleSyncPush();
  });

  /* ---------------- GitHub 동기화 (apthink-cyber/my-sync-data) ---------------- */
  var SYNC_PATH = 'prompt-book/state.json';
  var syn = { status: 'off', busy: false, at: '', message: '', timer: null };

  function sEl(id) { return document.getElementById(id); }

  function timeLabel(iso) {
    try {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return '';
      return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
    } catch (e) { return ''; }
  }

  function syncStateText() {
    var cfg = GHSync.readCfg();
    if (!cfg) return '설정 필요 · GitHub 토큰을 넣으면 PC·폰이 같은 목록을 씁니다';
    if (syn.busy) return '동기화 중…';
    if (syn.status === 'error' && syn.message) return syn.message;
    var t = syn.at ? timeLabel(syn.at) : '';
    return '연결됨 ✓ ' + cfg.owner + '/' + cfg.repo + (t ? ' · 마지막 동기화 ' + t : '');
  }

  function renderSyncUI() {
    var cfg = GHSync.readCfg();
    var btn = sEl('syncBtn');
    if (btn) {
      btn.classList.toggle('sync-on', !!cfg);
      btn.classList.toggle('sync-busy', !!syn.busy);
      btn.classList.toggle('sync-err', !!(cfg && syn.status === 'error' && !syn.busy));
      var label = sEl('syncLabel');
      if (label) label.textContent = !cfg ? '동기화' : (syn.busy ? '동기화 중' : (syn.status === 'error' ? '동기화 오류' : '연결됨'));
      btn.title = syncStateText();
    }
    var info = sEl('syncInfo');
    if (info) {
      info.textContent = syncStateText();
      info.className = 'sync-info' + (cfg && syn.status === 'error' && !syn.busy ? ' err' : (cfg ? ' ok' : ''));
    }
    var name = sEl('syncRepoName');
    if (name) name.textContent = (cfg ? cfg.owner : GHSync.OWNER) + '/' + (cfg ? cfg.repo : GHSync.REPO);
  }

  function syncMsg(text, kind) {
    var el = sEl('syncMsg');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'sync-msg' + (kind ? ' ' + kind : '');
    el.hidden = !text;
  }

  function emptyDoc() {
    return { app: 'prompt-book', version: 1, updatedAt: '', adds: [], edits: {}, hidden: {}, deleted: {} };
  }

  function docFromLocal() {
    var d = emptyDoc();
    var fallback = local.updatedAt || nowIso();
    d.updatedAt = local.updatedAt || '';
    (local.adds || []).forEach(function (p) {
      d.adds.push({
        id: p.id, title: p.title, category: p.category || '기타',
        tags: Array.isArray(p.tags) ? p.tags : [], description: p.description || '', content: p.content || '',
        updatedAt: p.updatedAt || fallback
      });
    });
    Object.keys(local.edits || {}).forEach(function (id) {
      var e = local.edits[id] || {};
      d.edits[id] = {
        title: e.title || '', category: e.category || '', tags: Array.isArray(e.tags) ? e.tags : [],
        description: e.description || '', content: e.content || '', updatedAt: e.updatedAt || fallback
      };
    });
    d.hidden = Object.assign({}, local.hiddenAt || {});
    (local.hidden || []).forEach(function (id) { if (!d.hidden[id]) d.hidden[id] = fallback; });
    d.deleted = Object.assign({}, local.deleted || {});
    return d;
  }

  function mergeDoc(a, b) {
    var A = a || emptyDoc(), B = b || emptyDoc();
    var out = emptyDoc();
    out.updatedAt = [A.updatedAt, B.updatedAt].filter(Boolean).sort().pop() || '';

    var adds = {}, del = {};
    [A, B].forEach(function (D) {
      (D.adds || []).forEach(function (p) {
        if (!p || !p.id || !p.title || !p.content) return;
        var ts = p.updatedAt || D.updatedAt || '';
        if (!adds[p.id] || ts >= adds[p.id].updatedAt) {
          adds[p.id] = {
            id: p.id, title: p.title, category: p.category || '기타',
            tags: Array.isArray(p.tags) ? p.tags : [], description: p.description || '',
            content: p.content, updatedAt: ts
          };
        }
      });
      Object.keys(D.deleted || {}).forEach(function (id) {
        var ts = D.deleted[id] || '';
        if (!del[id] || ts > del[id]) del[id] = ts;
      });
    });
    Object.keys(adds).forEach(function (id) {
      if (del[id] && del[id] >= adds[id].updatedAt) { out.deleted[id] = del[id]; return; }
      out.adds.push(adds[id]);
    });
    Object.keys(del).forEach(function (id) { if (!out.deleted[id] && !adds[id]) out.deleted[id] = del[id]; });

    var edits = {}, hid = {};
    [A, B].forEach(function (D) {
      Object.keys(D.edits || {}).forEach(function (id) {
        var e = D.edits[id] || {};
        var ts = e.updatedAt || D.updatedAt || '';
        if (!edits[id] || ts >= edits[id].updatedAt) {
          edits[id] = {
            title: e.title || '', category: e.category || '', tags: Array.isArray(e.tags) ? e.tags : [],
            description: e.description || '', content: e.content || '', updatedAt: ts
          };
        }
      });
      Object.keys(D.hidden || {}).forEach(function (id) {
        var ts = D.hidden[id] || D.updatedAt || '';
        if (!hid[id] || ts >= hid[id]) hid[id] = ts;
      });
    });
    var ids = {};
    Object.keys(edits).forEach(function (id) { ids[id] = 1; });
    Object.keys(hid).forEach(function (id) { ids[id] = 1; });
    Object.keys(ids).forEach(function (id) {
      var e = edits[id], h = hid[id];
      if (h && (!e || h >= e.updatedAt)) { out.hidden[id] = h; return; }
      if (e) out.edits[id] = e;
    });

    var cut = new Date(Date.now() - 180 * 864e5).toISOString();
    Object.keys(out.deleted).forEach(function (id) {
      if (!out.deleted[id] || out.deleted[id] < cut) delete out.deleted[id];
    });
    return out;
  }

  function docKey(d) {
    var o = d || {};
    return JSON.stringify({
      adds: (o.adds || []).map(function (p) { return [p.id, p.updatedAt, p.title, p.category, p.content]; }).sort(),
      edits: Object.keys(o.edits || {}).sort().map(function (id) { var e = o.edits[id]; return [id, e.updatedAt, e.title, e.category, e.content]; }),
      hidden: Object.keys(o.hidden || {}).sort().map(function (id) { return [id, o.hidden[id]]; }),
      deleted: Object.keys(o.deleted || {}).sort().map(function (id) { return [id, o.deleted[id]]; })
    });
  }

  function applyDoc(doc) {
    var d = doc || emptyDoc();
    local.adds = (d.adds || []).map(function (p) {
      return {
        id: p.id, title: p.title, category: p.category || '기타',
        tags: Array.isArray(p.tags) ? p.tags : [], description: p.description || '',
        content: p.content, updatedAt: p.updatedAt
      };
    });
    local.edits = {};
    Object.keys(d.edits || {}).forEach(function (id) {
      var e = d.edits[id] || {};
      local.edits[id] = {
        title: e.title, category: e.category, tags: Array.isArray(e.tags) ? e.tags : [],
        description: e.description || '', content: e.content, updatedAt: e.updatedAt
      };
    });
    local.hidden = Object.keys(d.hidden || {});
    local.hiddenAt = Object.assign({}, d.hidden || {});
    local.deleted = Object.assign({}, d.deleted || {});
    local.updatedAt = d.updatedAt || nowIso();
    saveLocal();
    renderAll();
  }

  async function pushDoc(doc, sha, cfg) {
    doc.updatedAt = nowIso();
    var res = await GHSync.put(SYNC_PATH, doc, sha, 'prompt-book 동기화 ' + doc.updatedAt, cfg);
    if (!res.conflict) return res;
    /* 다른 기기가 먼저 올림 → 다시 읽어 병합 후 한 번 더 */
    var again = await GHSync.pull(SYNC_PATH, cfg);
    var m = mergeDoc(again.missing ? emptyDoc() : again.doc, docFromLocal());
    applyDoc(m);
    m.updatedAt = nowIso();
    var res2 = await GHSync.put(SYNC_PATH, m, again.sha, 'prompt-book 동기화 ' + m.updatedAt, cfg);
    if (res2.conflict) throw new Error('다른 기기와 동시에 수정했어요. 잠시 후 다시 시도해 주세요.');
    return res2;
  }

  async function doSync(opts) {
    opts = opts || {};
    var cfg = GHSync.readCfg();
    if (!cfg) { syn.status = 'off'; renderSyncUI(); return { ok: false, reason: 'noconfig' }; }
    if (syn.busy) return { ok: false, reason: 'busy' };
    syn.busy = true;
    renderSyncUI();
    try {
      var remote = await GHSync.pull(SYNC_PATH, cfg);
      var mine = docFromLocal();
      var merged = mergeDoc(remote.missing ? emptyDoc() : remote.doc, mine);
      var localDiff = docKey(merged) !== docKey(mine);
      var remoteDiff = !!remote.missing || docKey(merged) !== docKey(remote.doc);
      if (localDiff) applyDoc(merged);
      if (remoteDiff) await pushDoc(merged, remote.sha, cfg);
      syn.at = nowIso();
      syn.status = 'ok';
      syn.message = '';
      if (!opts.silent) toast(localDiff ? '다른 기기 내용을 받아왔어요' : '동기화했어요');
      return { ok: true, pulled: localDiff, pushed: remoteDiff };
    } catch (e) {
      var msg = GHSync.describe(e);
      syn.message = msg;
      syn.status = 'error';
      if (!opts.silent) toast(msg);
      return { ok: false, reason: 'error', message: msg };
    } finally {
      syn.busy = false;
      renderSyncUI();
    }
  }

  function scheduleSyncPush() {
    if (!GHSync.readCfg()) return;
    clearTimeout(syn.timer);
    syn.timer = setTimeout(function () {
      if (syn.busy) { scheduleSyncPush(); return; }
      doSync({ silent: true });
    }, 1100);
  }

  function openSyncModal() {
    var cfg = GHSync.readCfg();
    var tok = sEl('syncToken');
    if (tok) { tok.value = ''; tok.placeholder = cfg ? '저장된 토큰이 있어요 · 바꿀 때만 새로 입력' : 'github_pat_... 토큰을 붙여넣기'; }
    syncMsg('', '');
    renderSyncUI();
    var m = sEl('syncModal');
    if (m) m.showModal();
  }

  function saveToken(e) {
    if (e) e.preventDefault();
    var tokEl = sEl('syncToken');
    var token = (tokEl && tokEl.value || '').trim();
    var cfg = GHSync.readCfg();
    if (!token && !cfg) { syncMsg('토큰을 먼저 입력해 주세요.', 'err'); return; }
    var candidate = { token: token || cfg.token, owner: (cfg && cfg.owner) || GHSync.OWNER, repo: (cfg && cfg.repo) || GHSync.REPO, branch: (cfg && cfg.branch) || GHSync.BRANCH };
    syncMsg('연결을 확인하는 중…', '');
    GHSync.test(candidate).then(function (t) {
      if (!t.ok) { syncMsg(t.message, 'err'); return; }
      GHSync.writeCfg(candidate);
      if (tokEl) tokEl.value = '';
      syncMsg(t.message, 'ok');
      renderSyncUI();
      doSync({ silent: false }).then(function (r) {
        if (r && r.ok) syncMsg('연결했어요 · 이제 추가·수정한 프롬프트가 자동으로 저장됩니다.', 'ok');
        else if (r && r.message) syncMsg(r.message, 'err');
      });
    });
  }

  function initSync() {
    var btn = sEl('syncBtn');
    if (btn) btn.addEventListener('click', openSyncModal);
    var close = sEl('syncClose');
    if (close) close.addEventListener('click', function () { sEl('syncModal').close(); });
    var footClose = sEl('syncFootClose');
    if (footClose) footClose.addEventListener('click', function () { sEl('syncModal').close(); });
    var modal = sEl('syncModal');
    if (modal) modal.addEventListener('click', function (ev) { if (ev.target === modal) modal.close(); });
    var form = sEl('syncForm');
    if (form) form.addEventListener('submit', saveToken);
    var show = sEl('syncShow');
    if (show) show.addEventListener('click', function () {
      var t = sEl('syncToken');
      t.type = t.type === 'password' ? 'text' : 'password';
      show.textContent = t.type === 'password' ? '보기' : '숨기기';
    });
    var testBtn = sEl('syncTestBtn');
    if (testBtn) testBtn.addEventListener('click', function () {
      var tokEl = sEl('syncToken');
      var token = (tokEl && tokEl.value || '').trim();
      var cfg = GHSync.readCfg();
      if (!token && !cfg) { syncMsg('토큰을 먼저 입력해 주세요.', 'err'); return; }
      syncMsg('연결을 확인하는 중…', '');
      GHSync.test({ token: token || cfg.token }).then(function (t) {
        syncMsg(t.message + (t.ok ? ' · 저장 버튼을 누르면 이 토큰으로 연결돼요.' : ''), t.ok ? 'ok' : 'err');
      });
    });
    var nowBtn = sEl('syncNowBtn');
    if (nowBtn) nowBtn.addEventListener('click', function () {
      if (!GHSync.readCfg()) { syncMsg('먼저 토큰을 저장해 주세요.', 'err'); return; }
      syncMsg('동기화 중…', '');
      doSync({ silent: false }).then(function (r) {
        syncMsg(r && r.ok ? '동기화했어요 · ' + timeLabel(syn.at) : (r && r.message) || '동기화하지 못했어요', r && r.ok ? 'ok' : 'err');
      });
    });
    var offBtn = sEl('syncOffBtn');
    if (offBtn) offBtn.addEventListener('click', function () {
      if (!confirm('이 브라우저에서 동기화 연결을 끊을까요?\n\n저장소의 데이터는 그대로 남고, 이 기기의 로컬 데이터도 지워지지 않아요.')) return;
      GHSync.clearCfg();
      syn.status = 'off'; syn.at = ''; syn.message = '';
      syncMsg('연결을 끊었어요. 이 브라우저에서는 로컬로만 저장됩니다.', 'ok');
      renderSyncUI();
    });

    GHSync.onConfigChange(function (cfg) {
      renderSyncUI();
      if (cfg) doSync({ silent: true });
    });

    renderSyncUI();

    /* 대화로 받은 `#sync=토큰` 링크로 들어오면 저장 → 해시 제거 → 바로 동기화 */
    GHSync.autoConnect({
      onSaved: function () { renderSyncUI(); },
      sync: function () { return doSync({ silent: true }); },
      onResult: function (r) {
        if (!r || !r.ok) return;
        if (r.sync && r.sync.ok) {
          toast('자동 연결 완료 ✓', 2600);
        } else {
          toast('연결은 저장했어요 · ' + ((r.sync && r.sync.message) || '동기화는 다음에 다시 시도할게요'), 4200);
        }
      }
    }).then(function (r) {
      if (!r || !r.ok) {
        if (GHSync.readCfg()) setTimeout(function () { doSync({ silent: true }); }, 600);
      }
    });

    /* 다른 기기에서 바뀐 내용 받아오기: 화면이 보일 때 60초마다 가볍게 확인 */
    setInterval(function () {
      if (document.visibilityState !== 'visible') return;
      if (!GHSync.readCfg() || syn.busy) return;
      if (syn.at && (Date.now() - new Date(syn.at).getTime()) < 45000) return;
      doSync({ silent: true });
    }, 60000);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') return;
      if (!GHSync.readCfg() || syn.busy) return;
      doSync({ silent: true });
    });
  }

  /* 진단용 (토큰은 노출하지 않음) */
  window.__pbSync = {
    status: function () { return { configured: !!GHSync.readCfg(), state: syn.status, busy: !!syn.busy, at: syn.at, message: syn.message }; },
    now: function () { return doSync({ silent: true }); },
    localDoc: function () { return docFromLocal(); }
  };

  /* ---------------- boot ---------------- */
  function loadBase() {
    return fetch('prompts.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (data) {
        var arr = Array.isArray(data) ? data : (data && Array.isArray(data.prompts) ? data.prompts : []);
        base = {
          version: (data && data.version) || 1,
          updated: (data && data.updated) || '',
          categories: (data && Array.isArray(data.categories)) ? data.categories : [],
          prompts: arr.filter(function (p) { return p && p.title && p.content; }).map(function (p, i) {
            return {
              id: p.id ? String(p.id) : 'base-' + i,
              title: p.title,
              category: p.category || '기타',
              tags: Array.isArray(p.tags) ? p.tags : [],
              description: p.description || '',
              content: p.content
            };
          })
        };
        state.ready = true;
        $('#stamp').textContent = base.updated ? ('기본 데이터 업데이트 ' + base.updated + ' · v' + base.version) : ('v' + base.version);
        renderAll();
      })
      .catch(function (err) {
        state.ready = true;
        grid.innerHTML = '<div class="empty"><p>프롬프트 데이터를 불러오지 못했어요</p>' +
          '<small>prompts.json 요청 실패 (' + esc(err.message) + ') · 새로고침해 주세요.</small></div>';
        countEl.textContent = '';
        $('#stamp').textContent = '데이터 로드 실패';
      });
  }

  loadLocal();
  loadBase();
  initSync();
})();
