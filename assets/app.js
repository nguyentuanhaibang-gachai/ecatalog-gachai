/* Gach.AI E-Catalog · vanilla JS, không cần build */
(() => {
  'use strict';
  const CFG = window.GACH_CONFIG || {};
  const CACHE_KEY = 'gach_ecat_cache_v1';
  const FAV_KEY = 'gach_ecat_fav_v1';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const PRINT = /[?&]print\b/.test(location.search);
  const reduceMotion = PRINT || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const BASE_TITLE = document.title;
  const priceOn = () => !DATA || !DATA.meta || DATA.meta.showPrice !== false;

  let DATA = null, BY_CODE = new Map(), COLS = new Map();
  let current = null, currentList = [], gIndex = 0;
  const filters = { q: '', size: new Set(), surface: new Set(), origin: new Set() };
  const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
  let favs = new Set((() => { try { return JSON.parse(store.get(FAV_KEY) || '[]'); } catch { return []; } })());

  /* ---------- helpers ---------- */
  const SURFACE_VI = { 'matt': 'Mờ (Matt)', 'polished': 'Bóng kiếng (Polished)', 'glossy': 'Bóng (Glossy)', 'baby skin': 'Mịn lụa (Baby Skin)', 'lappato': 'Bán bóng (Lappato)', 'satin': 'Satin', 'sugar': 'Nhám đường (Sugar)', 'carving': 'Khắc vân (Carving)', 'rustic': 'Nhám (Rustic)' };
  const surfaceVi = s => SURFACE_VI[String(s || '').toLowerCase()] || s || '';
  const cm = mm => { if (!mm) return ''; const x = Math.round(mm / 10 * 2) / 2; return String(x).replace('.', ','); };
  const sizeLabel = p => (p.w && p.l) ? `${cm(p.w)}×${cm(p.l)}` : (p.size || '');
  const money = n => n ? new Intl.NumberFormat('vi-VN').format(n) + 'đ' : '';
  const unitLabel = u => /viên/i.test(u || '') ? 'viên' : (/bộ|bo/i.test(u || '') ? 'bộ' : 'm²');
  const num = n => n == null || n === '' ? '' : String(n).replace('.', ',');

  function imgUrl(src, w) {
    if (!src) return '';
    if (src.startsWith('drive:')) return `https://lh3.googleusercontent.com/d/${src.slice(6)}=w${w}`;
    if (/lh3\.googleusercontent\.com\/d\/[^=]+$/.test(src)) return `${src}=w${w}`;
    if (/^img\/.+\.webp$/.test(src) && w <= 700) return src.replace(/\.webp$/, '-s.webp');
    return src;
  }
  function placeholder(code) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="#e6e3dc"/><path d="M0 200h400M200 0v400" stroke="#d6d2c8" stroke-width="2"/><text x="200" y="210" font-family="sans-serif" font-size="26" text-anchor="middle" fill="#8a867d">${String(code).replace(/[<&>]/g, '')}</text></svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2200);
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok; }
  }
  function loadImg(img) {
    const done = () => { img.classList.add('ok'); img.parentElement && img.parentElement.classList.add('ok'); };
    if (img.complete && img.naturalWidth) done(); else { img.addEventListener('load', done, { once: true }); img.addEventListener('error', () => { img.parentElement && img.parentElement.classList.add('ok'); }, { once: true }); }
  }

  /* ---------- data ---------- */
  async function loadData() {
    const cached = (() => { try { return JSON.parse(store.get(CACHE_KEY)); } catch { return null; } })();
    if (CFG.API_URL) {
      if (cached && cached.products) {
        boot(cached);
        fetchFresh().then(fresh => { if (fresh && JSON.stringify(fresh) !== JSON.stringify(cached)) { boot(fresh, true); } }).catch(() => {});
        return;
      }
      try { const fresh = await fetchFresh(); if (fresh) return boot(fresh); } catch (e) { console.warn('API lỗi, dùng data.json', e); }
    }
    const r = await fetch('data.json', { cache: 'no-cache' });
    boot(await r.json());
  }
  async function fetchFresh() {
    const r = await fetch(CFG.API_URL + (CFG.API_URL.includes('?') ? '&' : '?') + 't=' + Math.floor(Date.now() / 60000));
    const d = await r.json();
    if (!d || !d.products) throw new Error('Dữ liệu không hợp lệ');
    store.set(CACHE_KEY, JSON.stringify(d));
    return d;
  }

  let LOCAL_IMG = null;
  async function fillFallback(data) {
    if (!data.meta || data.meta.source !== 'sheet' || data.meta.fallbackImages === false) return;
    if (!data.products.some(p => !p.images || !p.images.length)) return;
    if (!LOCAL_IMG) {
      LOCAL_IMG = {};
      try { const d = await (await fetch('data.json')).json(); d.products.forEach(p => { LOCAL_IMG[p.code.toUpperCase()] = p.images; }); } catch {}
    }
    data.products.forEach(p => { if ((!p.images || !p.images.length) && LOCAL_IMG[p.code.toUpperCase()]) p.images = LOCAL_IMG[p.code.toUpperCase()]; });
  }
  /* Ảnh bìa bộ sưu tập / ảnh chương: chưa có trong Drive thì dùng ảnh đi kèm web */
  async function fillLocalCovers(data) {
    if (!data.meta || data.meta.source !== 'sheet') return;
    // Ảnh bìa do script tự lấy từ hình sản phẩm (không phải file "BST ...") thì bỏ, dùng ảnh bìa đã chọn sẵn
    data.collections.forEach(c => {
      if (c.cover && data.products.some(p => p.col === c.id && (p.images || []).includes(c.cover))) c.cover = '';
    });
    if (!LOCAL_DATA) { try { LOCAL_DATA = await (await fetch('data.json')).json(); } catch { LOCAL_DATA = {}; } }
    const keys = ['cover', 'storyImage', 'collectionsImage', 'techImage'];
    // Ảnh ghép chương Câu chuyện: dùng đúng bộ ảnh đã chọn ở bản demo (khi sheet chưa đặt ảnh riêng)
    if (!data.meta.storyImage) {
      const lc = (LOCAL_DATA.collections || []).map(c => (LOCAL_DATA.products || []).filter(p => p.col === c.id && p.images && p.images[0]).sort((a, b) => (a.order || 999) - (b.order || 999)));
      const picks = [];
      for (let r = 0; picks.length < 12 && r < 10; r++) lc.forEach(items => { const p = items[r]; if (p && picks.length < 12) picks.push(p.images[0]); });
      if (picks.length) data.meta.storyPicks = picks;
    }
    const byId = new Map((LOCAL_DATA.collections || []).map(c => [c.id, c]));
    data.collections.forEach(c => { if (!c.cover) { const l = byId.get(c.id); if (l && l.cover) c.cover = l.cover; else { const p = data.products.find(x => x.col === c.id && x.images && x.images[0]); if (p) c.cover = p.images[0]; } } });
    const lm = LOCAL_DATA.meta || {};
    keys.forEach(k => { if (!data.meta[k] && lm[k]) data.meta[k] = lm[k]; });
  }

  let LOCAL_DATA = null;
  async function fillLocalText(data) {
    if (!data.meta || data.meta.source !== 'sheet') return;
    const needTech = !data.tech || !data.tech.length;
    const needStory = data.collections.some(c => !c.story);
    if (!needTech && !needStory) return;
    if (!LOCAL_DATA) { try { LOCAL_DATA = await (await fetch('data.json')).json(); } catch { LOCAL_DATA = {}; } }
    if (needTech) data.tech = LOCAL_DATA.tech || [];
    const byId = new Map((LOCAL_DATA.collections || []).map(c => [c.id, c]));
    data.collections.forEach(c => { const l = byId.get(c.id); if (!l) return; ['storyTitle', 'story', 'spaces', 'pairing', 'tone'].forEach(k => { if (!c[k]) c[k] = l[k]; }); });
  }

  async function boot(data, rerender) {
    await fillFallback(data);
    await fillLocalText(data);
    await fillLocalCovers(data);
    data.products.forEach(p => { if (!p.images || !p.images.length) p.images = [placeholder(p.code)]; });
    DATA = data;
    BY_CODE = new Map(); COLS = new Map();
    data.collections.forEach((c, i) => COLS.set(c.id, { ...c, idx: i, items: [] }));
    data.products.forEach(p => {
      if (!COLS.has(p.col)) return;
      BY_CODE.set(p.code.toUpperCase(), p);
      COLS.get(p.col).items.push(p);
    });
    COLS.forEach(c => c.items.sort((a, b) => (a.order || 999) - (b.order || 999)));
    renderHero(); renderIndex(); renderNav(); renderCollections(); renderTech(); renderFilters(); renderMeta(); updateFavUI();
    if (!rerender) { setupObservers(); route(); } else { observeReveals(); }
  }

  /* ---------- render ---------- */
  const T = (k, d) => { const t = (DATA && DATA.meta && DATA.meta.texts) || {}; return fillT(t[k] != null && String(t[k]).trim() !== '' ? String(t[k]) : d); };
  function fillT(s) { return String(s).replace(/\{so_ma\}/g, DATA ? DATA.products.length : '').replace(/\{so_bst\}/g, COLS.size); }
  function applyTexts() {
    const t = (DATA.meta && DATA.meta.texts) || {};
    $$('[data-t]').forEach(el => { if (!el.dataset.d) el.dataset.d = el.textContent; const v = t[el.dataset.t]; el.textContent = fillT(v != null && String(v).trim() !== '' ? v : el.dataset.d); });
    $$('[data-tp]').forEach(el => { if (!el.dataset.d) el.dataset.d = el.placeholder; const v = t[el.dataset.tp]; el.placeholder = v != null && String(v).trim() !== '' ? v : el.dataset.d; });
  }
  function renderMeta() {
    const m = DATA.meta || {};
    if (m.slogan && !(m.texts && m.texts.hero_slogan)) { m.texts = m.texts || {}; m.texts.hero_slogan = m.slogan; }
    applyTexts();
    $('#statCodes').textContent = DATA.products.length;
    $('#statCols').textContent = COLS.size;
    const tel = (m.hotline || '').replace(/\D/g, '');
    $('#fPhone').textContent = m.hotline || ''; $('#fPhone').href = 'tel:' + tel;
    $('#fMail').textContent = m.email || ''; $('#fMail').href = 'mailto:' + (m.email || '');
    $('#fAddr').textContent = m.address || '';
    const pdf = m.pdfUrl || CFG.PDF_URL;
    $('#pdfDownload').hidden = !pdf; if (pdf) $('#pdfDownload').href = pdf;
    $('#fSample').href = 'https://zalo.me/' + (m.zalo || tel);
    $('#fSample').target = '_blank';
    if (m.updated) $('#fUpdated').textContent = '· Cập nhật ' + new Date(m.updated).toLocaleDateString('vi-VN');
  }

  function bg(el, src, w) { if (el && src) el.style.backgroundImage = `url("${imgUrl(src, w).replace(/"/g, '%22')}")`; }
  function colCover(id) { const c = COLS.get(id); return c && (c.cover || (c.items[0] && c.items[0].images[0])); }
  function firstCover(skip) { for (const c of COLS.values()) if (c.cover && !skip.includes(c.id)) return c.cover; return ''; }
  function renderHero() {
    const m = DATA.meta || {};
    const pick = (src, pref) => src || colCover(pref) || firstCover([]);
    bg($('#coverImg'), pick(m.cover, 'travertine'), 2000);
    // Anh tự chọn ảnh ghép ở tab NOI_DUNG, khoá anh_cau_chuyen: liệt kê mã, cách nhau dấu phẩy hoặc xuống dòng.
    // "612DI41M" = hình đầu tiên của mã; "612DI41M (3)" = hình thứ 3 của mã.
    const chosen = String(T('anh_cau_chuyen', '') || '').split(/[,;\n]+/).map(x => x.trim()).filter(Boolean).map(tok => {
      const mm = tok.match(/^(.*?)\s*\(\s*(\d+)\s*\)$/);
      const p = BY_CODE.get((mm ? mm[1] : tok).replace(/\s+/g, '').toUpperCase());
      const src = p && p.images && p.images[(mm ? Number(mm[2]) : 1) - 1];
      return src && !src.startsWith('data:') ? src : '';
    }).filter(Boolean);
    if (chosen.length && !m.storyImage) m.storyPicks = chosen.slice(0, 12);
    if (m.storyImage) bg($('#storyImg'), m.storyImage, 1400);
    else {
      const picks = []; const cols = [...COLS.values()];
      for (let r = 0; picks.length < 12 && r < 10; r++) cols.forEach(c => { const p = c.items[r]; if (p && picks.length < 12) picks.push(p); });
      $('#storyImg').classList.add('co-collage');
      const srcs = m.storyPicks || picks.map(p => p.images[0]);
      $('#storyImg').innerHTML = srcs.map(src => `<img src="${esc(imgUrl(src, 520))}" alt="" loading="${PRINT ? 'eager' : 'lazy'}" decoding="async">`).join('');
    }
    bg($('#colsImg'), pick(m.collectionsImage, 'marble'), 1400);
    bg($('#techImg'), pick(m.techImage, 'stone'), 1400);
  }

  function renderIndex() {
    let i = 0, html = '', sub = '';
    COLS.forEach(c => {
      i++;
      const cover = c.cover ? imgUrl(c.cover, i === 1 ? 1200 : 700) : (c.items[0] ? imgUrl(c.items[0].images[0], 700) : '');
      html += `<a class="idx" href="#bst-${esc(c.id)}">
        <img src="${esc(cover)}" alt="${esc(c.name)}" loading="${PRINT ? 'eager' : 'lazy'}" decoding="async">
        <span class="idx-n">${String(i).padStart(2, '0')}</span>
        <div class="idx-body"><h3>${esc(c.name)}</h3><span>${c.items.length} mẫu</span></div></a>`;
      sub += `<li><a href="#bst-${esc(c.id)}"><span>2.${i} ${esc(c.name)}</span><small>${c.items.length}</small></a></li>`;
    });
    $('#indexGrid').innerHTML = html;
    $('#tocSub').innerHTML = sub;
  }

  function renderNav() {
    let html = '';
    COLS.forEach(c => { html += `<a class="cn" href="#bst-${esc(c.id)}" data-col="${esc(c.id)}">${esc(c.name)} <small>${c.items.length}</small></a>`; });
    $('#colnavTrack').innerHTML = html;
  }

  function cardHTML(p, i) {
    const img = p.images && p.images[0] ? imgUrl(p.images[0], 520) : '';
    const alt = p.images && p.images[1] ? imgUrl(p.images[1], 520) : '';
    const fav = favs.has(p.code);
    return `<div class="card reveal${fav ? ' is-fav' : ''}" tabindex="0" role="button" data-code="${esc(p.code)}" aria-label="Xem chi tiết ${esc(p.code)}" style="--d:${(i % 5) * 0.09}s">
      <div class="card-img"${img && !PRINT ? ` style="--bg:url('${esc(imgUrl(p.images[0], 120))}')"` : ''}>
        ${p.hot ? `<span class="card-hot">${esc(T('badge_hot', 'Nổi bật'))}</span>` : ''}
        <img class="main" src="${esc(img)}" alt="Gạch ${esc(p.code)}" loading="${PRINT ? 'eager' : 'lazy'}" decoding="async">
        ${alt && !PRINT ? `<img class="alt" src="${esc(alt)}" alt="" loading="lazy" decoding="async">` : ''}
        <span class="card-zoom">${esc(T('card_hover', 'Xem chi tiết'))}</span>
      </div>
      <button class="card-fav ${fav ? 'on' : ''}" data-fav="${esc(p.code)}" aria-label="Thêm ${esc(p.code)} vào danh sách"><svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z"/></svg></button>
      <div class="card-body"><div class="card-code">${esc(p.name || p.code)}</div>
        <div class="card-meta"><span>${esc(sizeLabel(p))} cm</span>${p.surface ? `<i>·</i><span>${esc(p.surface)}</span>` : ''}</div>
        ${priceOn() && p.price ? `<div class="card-price">${esc(money(p.price))}<small>/${unitLabel(p.unit)}</small></div>` : ''}</div>
    </div>`;
  }

  function isDark(hex) {
    const m = String(hex || '').trim().match(/^#?([0-9a-f]{6})$/i); if (!m) return false;
    const n = parseInt(m[1], 16); const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) < 140;
  }
  const uniq = a => [...new Set(a.filter(Boolean))];
  /* Mỗi bộ sưu tập một bố cục: 5 kiểu luân phiên */
  const LAYOUTS = ['split', 'full', 'mirror', 'edit', 'tri'];
  function renderCollections() {
    let i = 0, html = '';
    const total = COLS.size;
    const L = PRINT ? 'eager' : 'lazy';
    COLS.forEach(c => {
      i++;
      const lay = LAYOUTS[(i - 1) % LAYOUTS.length];
      const cover = c.cover ? imgUrl(c.cover, 1600) : (c.items[0] ? imgUrl(c.items[0].images[0], 1400) : '');
      const sizes = uniq(c.items.map(sizeLabel));
      const surfaces = uniq(c.items.map(p => p.surface));
      const types = uniq(c.items.map(p => p.type));
      const paras = String(c.story || c.desc || '').split(/\n+/).map(x => x.trim()).filter(Boolean);
      const tone = c.tone || '#e9e5dc';
      const dark = isDark(tone);
      const n2 = String(i).padStart(2, '0');
      const kick = `<div class="col-kick"><span>${esc(T('col_label', 'Bộ sưu tập'))} ${n2}</span><span>${n2} / ${String(total).padStart(2, '0')}</span></div>`;
      const name = `<h2 class="col-name"><span class="reveal">${esc(c.name)}</span></h2>${c.tagline ? `<p class="col-tag reveal" style="--d:.25s">${esc(c.tagline)}</p>` : ''}`;
      const sheet = `<div class="col-sheet reveal" style="--d:.4s">
          <div><b>${c.items.length}</b><span>${esc(T('sheet_codes', 'Mẫu'))}</span></div>
          <div><b>${sizes.length}</b><span>${esc(T('sheet_sizes', 'Kích thước'))}</span><small>${esc(sizes.slice(0, 3).join(' · '))}${sizes.length > 3 ? '…' : ''}</small></div>
          <div><b>${surfaces.length}</b><span>${esc(T('sheet_surfaces', 'Bề mặt'))}</span><small>${esc(surfaces.slice(0, 3).join(' · '))}</small></div>
          <div><b>${types.length || '—'}</b><span>${esc(T('sheet_types', 'Loại xương'))}</span><small>${esc(types.slice(0, 2).join(' · '))}</small></div>
        </div>`;
      const coverEl = (cls = '') => `<div class="col-cover ${cls}"><div class="px" data-px="0.12"><img src="${esc(cover)}" alt="Không gian ${esc(c.name)}" loading="${L}" decoding="async"></div></div>`;
      const facts = (c.spaces || c.pairing) ? `<dl class="col-facts reveal" style="--d:.3s">
          ${c.spaces ? `<div><dt>${esc(T('facts_spaces', 'Không gian phù hợp'))}</dt><dd>${esc(c.spaces)}</dd></div>` : ''}
          ${c.pairing ? `<div><dt>${esc(T('facts_pairing', 'Gợi ý phối'))}</dt><dd>${esc(c.pairing)}</dd></div>` : ''}
        </dl>` : '';
      const ps = paras.map((p, k) => `<p class="reveal" style="--d:${0.1 + k * 0.15}s">${esc(p)}</p>`).join('');
      const sTitle = esc(c.storyTitle || c.tagline || c.name);
      const label = `<p class="eyebrow">${esc(T('story_label', 'Câu chuyện'))}</p>`;
      let open = '', story = '';
      if (lay === 'split' || lay === 'mirror') {
        open = `<div class="col-open v-split ${lay === 'mirror' ? 'rev' : ''}">
          <div class="col-panel ${dark ? 'dark' : ''}" style="--tone:${esc(tone)}">${kick}<div>${name}</div>${sheet}</div>
          ${coverEl(lay === 'mirror' ? 'rv-wipe from-left' : 'rv-wipe')}</div>`;
        story = `<div class="col-story s-${lay === 'mirror' ? 'rev' : 'std'}">
          <div class="cs-title">${label}<h3 class="reveal">${sTitle}</h3></div>
          <div class="col-story-text">${ps}${facts}</div></div>`;
      } else if (lay === 'full') {
        open = `<div class="col-open v-full">${coverEl('rv-zoom')}<div class="vf-shade"></div>
          <div class="vf-over">${kick}<div class="vf-name">${name}</div>${sheet}</div></div>`;
        story = `<div class="col-story s-quote">
          <blockquote class="reveal"><span class="qm">“</span>${sTitle}</blockquote>
          <div class="col-story-text cols2">${ps}</div>${facts}</div>`;
      } else if (lay === 'edit') {
        open = `<div class="col-open v-edit" style="--tone:${esc(tone)}">
          <div class="ve-head">${kick}<div class="ve-name">${name}</div></div>
          <div class="ve-body">${coverEl('rv-wipe up')}<div class="ve-side">${label}<h3 class="reveal">${sTitle}</h3>${sheet}</div></div></div>`;
        story = `<div class="col-story s-drop"><div class="col-story-text cols2 dropcap">${ps}</div>${facts}</div>`;
      } else {
        const extra = [];   // chỉ giữ 1 ảnh không gian lớn, không ghép thêm ảnh viên gạch
        open = `<div class="col-open v-tri">
          <div class="vt-head">${kick}<div class="vt-name">${name}</div></div>
          <div class="vt-strip">${coverEl('rv-wipe up vt-a')}${extra.map((src, k) => `<figure class="vt-f rv-wipe up" style="--d:${0.25 + k * 0.2}s"><img src="${esc(src)}" alt="" loading="${L}" decoding="async"></figure>`).join('')}</div>
          ${sheet}</div>`;
        story = `<div class="col-story s-center">${label}<h3 class="reveal">${sTitle}</h3><div class="col-story-text">${ps}</div>${facts}</div>`;
      }
      const feat = (lay === 'full' || lay === 'edit') && c.items.length === 10;
      html += `<section class="col-sec lay-${lay}" id="bst-${esc(c.id)}" data-col="${esc(c.id)}">
        ${open}
        <div class="col-body wrap">
          ${story}
          <div class="grid-head reveal"><h4>${esc(T('grid_title', 'Mẫu nổi bật'))} · ${esc(c.name)}</h4><span>${c.items.length} ${esc(T('grid_count', 'mẫu'))}</span></div>
          <div class="grid ${feat ? 'grid-feat' : ''}">${c.items.map(cardHTML).join('')}</div>
        </div></section>`;
    });
    $('#collections').innerHTML = html;
    $$('#collections img, #indexGrid img').forEach(loadImg);
  }

  /* ---------- tech ---------- */
  function renderTech() {
    const rows = DATA.tech || [];
    if (!rows.length) return;
    const groups = new Map();
    rows.forEach(r => {
      const g = String(r.group || '').trim(); if (!g) return;
      if (!groups.has(g)) groups.set(g, { intro: '', items: [] });
      if (!String(r.name || '').trim()) { groups.get(g).intro = r.desc || ''; groups.get(g).head = r.value || ''; }
      else groups.get(g).items.push(r);
    });
    let k = 0, html = '';
    groups.forEach((g, name) => {
      k++;
      const tips = g.items.every(r => !String(r.value || '').trim());
      const rlike = g.items.some(r => /^R\d+$/.test(String(r.name).trim()));
      const hd = String(g.head || '').split('|').map(x => x.trim());
      const thead = !tips && hd.length === 3 && hd[0] ? `<thead><tr>${hd.map((h, i) => `<th scope="col"${i === 2 ? ' class="v"' : ''}>${esc(h)}</th>`).join('')}</tr></thead>` : '';
      const body = tips
        ? `<div class="tips">${g.items.map(r => `<div class="tip"><b>${esc(r.name)}</b><p>${esc(r.desc)}</p></div>`).join('')}</div>`
        : `<table class="tt ${rlike ? 'r' : ''}">${thead}<tbody>${g.items.map(r => `<tr><th scope="row">${esc(r.name)}</th><td>${esc(r.desc)}</td><td class="v">${esc(r.value)}</td></tr>`).join('')}</tbody></table>`;
      html += `<div class="tg ${k === 3 ? 'pb' : ''}"><div class="tg-head reveal"><span class="tg-n">3.${k}</span><h3>${esc(name)}</h3>${g.intro ? `<p>${esc(g.intro)}</p>` : ''}</div><div class="reveal">${body}</div></div>`;
    });
    $('#techBody').innerHTML = html;
  }

  /* ---------- filters ---------- */
  function renderFilters() {
    const all = DATA.products;
    const count = (arr) => { const m = new Map(); arr.forEach(v => v && m.set(v, (m.get(v) || 0) + 1)); return [...m.entries()]; };
    const sizes = count(all.map(sizeLabel)).sort((a, b) => b[1] - a[1]).slice(0, 10).map(x => x[0]);
    const surfaces = count(all.map(p => p.surface)).sort((a, b) => b[1] - a[1]).map(x => x[0]);
    const origins = count(all.map(p => p.origin)).sort((a, b) => b[1] - a[1]).map(x => x[0]);
    const chips = (vals, key) => vals.map(v => `<button class="chip ${filters[key].has(v) ? 'on' : ''}" data-f="${key}" data-v="${esc(v)}">${esc(v)}</button>`).join('');
    $('#fSize').innerHTML = chips(sizes, 'size');
    $('#fSurface').innerHTML = chips(surfaces, 'surface');
    $('#fOrigin').innerHTML = chips(origins, 'origin');
  }
  const filterActive = () => filters.q || filters.size.size || filters.surface.size || filters.origin.size;
  function applyFilters() {
    const on = filterActive();
    $('#filterToggle').classList.toggle('has', !!on);
    $('#results').hidden = !on; $('#collections').hidden = !!on;
    if (!on) return;
    const q = filters.q.trim().toUpperCase().replace(/\s+/g, '');
    const list = DATA.products.filter(p => COLS.has(p.col) &&
      (!q || p.code.toUpperCase().includes(q) || (p.name || '').toUpperCase().replace(/\s+/g, '').includes(q) || (COLS.get(p.col).name.toUpperCase().includes(q))) &&
      (!filters.size.size || filters.size.has(sizeLabel(p))) &&
      (!filters.surface.size || filters.surface.has(p.surface)) &&
      (!filters.origin.size || filters.origin.has(p.origin)));
    $('#resultsTitle').textContent = `${list.length} mẫu phù hợp`;
    $('#resultsGrid').innerHTML = list.length ? list.map(cardHTML).join('') : '<p class="empty">Không có mẫu nào khớp. Thử bỏ bớt bộ lọc hoặc nhắn Gach.AI để được tìm giúp trong kho 3.000+ mẫu.</p>';
    $$('#resultsGrid img').forEach(loadImg);
    $$('#resultsGrid .reveal').forEach(el => el.classList.add('in'));
  }
  function clearFilters() {
    filters.q = ''; filters.size.clear(); filters.surface.clear(); filters.origin.clear();
    $('#q').value = ''; renderFilters(); applyFilters();
  }
  function toggleFilters(force) {
    const f = $('#filters'); const open = force ?? f.hidden;
    f.hidden = !open; $('#filterToggle').setAttribute('aria-expanded', open);
    if (open) setTimeout(() => $('#q').focus({ preventScroll: true }), 50);
  }

  /* ---------- detail ---------- */
  const FEAT_ICON = '<svg viewBox="0 0 24 24"><path d="m5 12 5 5 9-10"/></svg>';
  function autoDesc(p, c) {
    const parts = [];
    parts.push(`Mã ${p.code} thuộc bộ sưu tập ${c.name}, ${p.type ? 'xương ' + p.type.toLowerCase() + ', ' : ''}khổ ${sizeLabel(p)} cm${p.t ? ', dày ' + num(p.t) + ' mm' : ''}.`);
    if (p.surface) parts.push(`Bề mặt ${surfaceVi(p.surface).toLowerCase()}${p.color ? ', tông ' + p.color.toLowerCase() : ''}.`);
    if (p.water) parts.push(`Độ hút nước ${p.water}${p.slip ? ', chống trượt ' + p.slip : ''}.`);
    if (p.feats && p.feats.length) parts.push(`Tính năng: ${p.feats.join(', ').toLowerCase()}.`);
    return parts.join(' ');
  }
  function openDetail(code, fromEl, push = true) {
    const p = BY_CODE.get(String(code).toUpperCase());
    if (!p) return;
    const c = COLS.get(p.col);
    const wasOpen = !$('#detail').hidden;
    current = p;
    currentList = filterActive() ? $$('#resultsGrid .card').map(el => BY_CODE.get(el.dataset.code.toUpperCase())) : c.items;
    trackView(p, c);
    const doRender = () => {
      fillDetail(p, c);
      const d = $('#detail'); d.hidden = false; d.classList.remove('closing');
      document.body.classList.add('lock');
      if (wasOpen) { const panel = $('#detailPanel'); panel.classList.remove('swap'); void panel.offsetWidth; panel.classList.add('swap'); }
    };
    if (push) try { history.pushState({ code: p.code }, '', '#/ma/' + encodeURIComponent(p.code)); } catch {}
    const srcImg = !wasOpen && !reduceMotion && fromEl && fromEl.querySelector('img.main.ok');
    if (srcImg && srcImg.naturalWidth && document.body.animate) { $('#detail').classList.add('zooming'); doRender(); zoomOpen(srcImg); }
    else { if (!wasOpen) $('#detail').classList.remove('zooming'); doRender(); }
    setTimeout(() => $('.detail-close').focus({ preventScroll: true }), 60);
  }
  /* Báo cho Google Analytics biết khách vừa mở mã nào (mỗi lần mở chỉ tính một lần) */
  let lastTracked = '';
  function trackView(p, c) {
    if (p.code === lastTracked || typeof window.gtag !== 'function') return;
    lastTracked = p.code;
    window.gtag('event', 'view_item', { items: [{ item_id: p.code, item_name: p.name || p.code, item_category: c.name }] });
  }
  function fillDetail(p, c) {
    const m = DATA.meta || {};
    $('#dCol').textContent = `Bộ sưu tập ${c.name}`;
    $('#dCode').textContent = p.name || p.code;
    $('#dSub').textContent = [p.name ? p.code : '', `${sizeLabel(p)} cm`, surfaceVi(p.surface), p.type].filter(Boolean).join(' · ');
    const showPrice = m.showPrice !== false && p.price;
    $('#dPrice').innerHTML = showPrice ? `${esc(money(p.price))} <small>/ ${unitLabel(p.unit)} · ${esc(T('price_note', 'giá niêm yết'))}</small>` : `<small>${esc(T('price_contact', 'Liên hệ để nhận báo giá'))}</small>`;
    const specs = [
      ['Kích thước', sizeLabel(p) ? sizeLabel(p) + ' cm' : ''],
      ['Độ dày', p.t ? num(p.t) + ' mm' : ''],
      ['Bề mặt', surfaceVi(p.surface)],
      ['Xương gạch', p.type],
      ['Xuất xứ', p.origin],
      ['Màu chủ đạo', p.color],
      ['Quy cách thùng', [p.pcsBox ? p.pcsBox + ' viên' : '', p.m2Box ? num(p.m2Box) + ' m²' : ''].filter(Boolean).join(' · ')],
      ['Độ hút nước', p.water],
      ['Độ cứng Mohs', p.mohs],
      ['Chống trượt', p.slip],
      ['Kháng mài mòn', p.pei ? 'PEI ' + p.pei : '']
    ].filter(x => x[1]);
    $('#dSpecs').innerHTML = specs.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
    $('#dFeats').innerHTML = (p.feats || []).map(f => `<span class="feat">${FEAT_ICON}${esc(f)}</span>`).join('');
    $('#dDesc').textContent = p.desc || autoDesc(p, c);
    $('#dSample').href = 'https://zalo.me/' + (m.zalo || (m.hotline || '').replace(/\D/g, ''));
    updateDetailFav();
    const idx = currentList.indexOf(p);
    $('#dPos').textContent = `${idx + 1} / ${currentList.length}`;
    // gallery
    const imgs = (p.images && p.images.length ? p.images : ['']);
    gIndex = 0;
    $('#gTrack').innerHTML = imgs.map((src, i) => `<div class="g-slide" data-i="${i}"><div class="g-bg" style="background-image:url('${esc(imgUrl(src, 200))}')"></div><img src="${esc(imgUrl(src, 1600))}" alt="${esc(p.code)} ảnh ${i + 1}" ${i > 1 ? 'loading="lazy"' : ''} decoding="async"><span class="g-label">${i === 0 ? 'Viên gạch' : 'Phối cảnh ' + i}</span></div>`).join('');
    $('#gThumbs').innerHTML = imgs.length > 1 ? imgs.map((src, i) => `<button class="${i ? '' : 'on'}" data-gi="${i}" aria-label="Ảnh ${i + 1}"><img src="${esc(imgUrl(src, 160))}" alt="" loading="lazy"></button>`).join('') : '';
    $('#gThumbs').style.display = imgs.length > 1 ? '' : 'none';
    $('#gDots').innerHTML = imgs.length > 1 ? imgs.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('') : '';
    $('#gPrev').hidden = $('#gNext').hidden = imgs.length < 2;
    $('#gTrack').scrollLeft = 0;
    $$('#gTrack img').forEach(loadImg);
    $('#info').scrollTop = 0; $('#detailPanel').scrollTop = 0;
    document.title = `${p.code} · ${c.name} · Gach.AI E-Catalog`;
  }
  /* Hiệu ứng mở/đóng: ảnh gạch bung từ ô nhỏ ra khung lớn (một chuyển động duy nhất, chỉ dùng transform) */
  const EASE_ZOOM = 'cubic-bezier(.22,1,.36,1)';
  function fitBox(r, nw, nh) {
    const s = Math.min(r.width / nw, r.height / nh), w = nw * s, h = nh * s;
    return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, width: w, height: h };
  }
  function slideBox(slide, nw, nh) {
    // khớp với CSS .g-slide img: left/right clamp(20px,3.5%,48px), top/bottom clamp(20px,4.5%,55px)
    const r = slide.getBoundingClientRect();
    const px = Math.min(48, Math.max(20, r.width * .035)), py = Math.min(55, Math.max(20, r.height * .045));
    return fitBox({ left: r.left + px, top: r.top + py, width: r.width - 2 * px, height: r.height - 2 * py }, nw, nh);
  }
  function makeGhost(src, box) {
    const g = document.createElement('img');
    g.src = src; g.className = 'zoom-ghost'; g.alt = '';
    Object.assign(g.style, { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', height: box.height + 'px' });
    document.body.appendChild(g); return g;
  }
  const delta = (a, b) => `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width})`;
  function zoomOpen(srcImg) {
    const d = $('#detail'), panel = $('#detailPanel'), slide = $('#gTrack .g-slide'), real = slide && slide.querySelector('img');
    if (!slide) { d.classList.remove('zooming'); return; }
    const nw = srcImg.naturalWidth, nh = srcImg.naturalHeight;
    const from = fitBox(srcImg.getBoundingClientRect(), nw, nh), to = slideBox(slide, nw, nh);
    const ghost = makeGhost(srcImg.currentSrc || srcImg.src, to);
    real.style.visibility = 'hidden'; srcImg.style.visibility = 'hidden';
    const dur = 760;
    const ga = ghost.animate([{ transform: delta(from, to), borderRadius: '10px' }, { transform: 'none', borderRadius: '3px' }], { duration: dur, easing: EASE_ZOOM });
    panel.animate([{ opacity: 0, transform: 'scale(.985)' }, { opacity: 1, transform: 'none' }], { duration: dur * .8, delay: 60, easing: EASE_ZOOM, fill: 'backwards' });
    $('#info').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: dur * .45, easing: 'ease-out', fill: 'backwards' });
    const done = () => {
      srcImg.style.visibility = '';
      // ảnh thật nằm đúng vị trí, đúng kích thước của ảnh bay: đổi chỗ tức thì, không mờ dần, không nháy
      let shown = false;
      const reveal = () => { if (shown) return; shown = true; real.style.transition = 'none'; real.classList.add('ok'); real.style.visibility = ''; requestAnimationFrame(() => { ghost.remove(); real.style.transition = ''; }); };
      if (real.complete && real.naturalWidth) reveal(); else { real.addEventListener('load', reveal, { once: true }); real.addEventListener('error', reveal, { once: true }); setTimeout(reveal, 2500); }
    };
    ga.finished.then(done, done);
  }
  function zoomClose(cardEl) {
    const srcImg = cardEl && cardEl.querySelector('img.main'), slide = $('#gTrack .g-slide'), real = slide && slide.querySelector('img');
    if (!srcImg || !real || gIndex !== 0 || !srcImg.naturalWidth || !real.naturalWidth) return null;
    const r = cardEl.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) return null;
    const nw = srcImg.naturalWidth, nh = srcImg.naturalHeight;
    const from = slideBox(slide, nw, nh), to = fitBox(srcImg.getBoundingClientRect(), nw, nh);
    const ghost = makeGhost(real.currentSrc || real.src, to);
    real.style.visibility = 'hidden'; srcImg.style.visibility = 'hidden';
    $('#detailPanel').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 380, easing: 'ease-out', fill: 'forwards' });
    const a = ghost.animate([{ transform: delta(from, to), borderRadius: '3px' }, { transform: 'none', borderRadius: '10px' }], { duration: 620, easing: EASE_ZOOM });
    const end = () => { srcImg.style.visibility = ''; ghost.remove(); };
    a.finished.then(end, end);
    return a;
  }
  function closeDetail(fromPop) {
    const d = $('#detail'); if (d.hidden) return;
    const cardEl = current && $(`.card[data-code="${CSS.escape(current.code)}"]`);
    const anim = !reduceMotion && cardEl ? zoomClose(cardEl) : null;
    d.classList.add(anim ? 'zout' : 'closing');
    const finish = () => { d.hidden = true; d.classList.remove('closing', 'zout', 'zooming'); const pn = $('#detailPanel'); pn.getAnimations().forEach(x => x.cancel()); $('#gTrack').innerHTML = ''; };
    if (anim) anim.finished.then(finish, finish); else setTimeout(finish, reduceMotion ? 0 : 300);
    document.body.classList.remove('lock');
    document.title = BASE_TITLE;
    if (!fromPop && location.hash.startsWith('#/ma/')) history.back();
    const card = current && $(`.card[data-code="${CSS.escape(current.code)}"]`);
    if (card) card.focus({ preventScroll: true });
    current = null; lastTracked = '';
  }
  function stepProduct(dir) {
    if (!current || !currentList.length) return;
    const i = currentList.indexOf(current);
    const n = currentList[(i + dir + currentList.length) % currentList.length];
    try { history.replaceState({ code: n.code }, '', '#/ma/' + encodeURIComponent(n.code)); } catch {}
    openDetail(n.code, null, false);
  }
  function goSlide(i) {
    const track = $('#gTrack'); const n = track.children.length; if (!n) return;
    gIndex = (i + n) % n;
    track.scrollTo({ left: track.clientWidth * gIndex, behavior: reduceMotion ? 'auto' : 'smooth' });
    syncGallery();
  }
  function syncGallery() {
    $$('#gThumbs button').forEach((b, i) => b.classList.toggle('on', i === gIndex));
    $$('#gDots i').forEach((b, i) => b.classList.toggle('on', i === gIndex));
  }

  /* ---------- favourites ---------- */
  function saveFavs() { store.set(FAV_KEY, JSON.stringify([...favs])); updateFavUI(true); }
  function toggleFav(code) {
    if (favs.has(code)) { favs.delete(code); toast(`Đã bỏ ${code} khỏi danh sách`); }
    else { favs.add(code); toast(`Đã thêm ${code} vào danh sách`); }
    saveFavs();
  }
  function updateFavUI(pop) {
    const b = $('#favCount'); b.textContent = favs.size; b.hidden = !favs.size;
    if (pop) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); }
    $$('.card-fav').forEach(el => el.classList.toggle('on', favs.has(el.dataset.fav)));
    updateDetailFav(); renderFavList();
  }
  function updateDetailFav() {
    if (!current) return;
    const on = favs.has(current.code);
    $('#dFav').classList.toggle('on', on);
    $('#dFav span').textContent = on ? 'Đã có trong danh sách' : 'Thêm vào danh sách';
  }
  function renderFavList() {
    const list = [...favs].map(c => BY_CODE.get(c.toUpperCase())).filter(Boolean);
    $('#favList').innerHTML = list.length ? list.map(p => `<li><img src="${esc(imgUrl(p.images[0], 160))}" alt=""><div class="fl-main" data-open="${esc(p.code)}"><b>${esc(p.code)}</b><span>${esc(COLS.get(p.col).name)} · ${esc(sizeLabel(p))} cm</span></div><button class="icon-btn" data-unfav="${esc(p.code)}" aria-label="Bỏ ${esc(p.code)}"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></li>`).join('') : '<li class="muted small">Chưa có mẫu nào. Bấm biểu tượng trái tim trên từng mẫu để thêm.</li>';
  }

  /* ---------- observers ---------- */
  let revealIO;
  const RV = '.reveal:not(.in), .rv-wipe:not(.in), .rv-zoom:not(.in)';
  function observeReveals() { if (PRINT) { $$(RV).forEach(el => el.classList.add('in')); return; } $$(RV).forEach(el => {
      // clip-path ẩn hoàn toàn phần tử nên trình duyệt coi như không nhìn thấy: theo dõi khung cha thay thế
      if (el.classList.contains('rv-wipe') && el.parentElement) { (el.parentElement._wipe ||= []).push(el); wipeIO.observe(el.parentElement); }
      else revealIO.observe(el);
    }); setupParallax(); }
  /* Parallax nhẹ cho ảnh lớn */
  let pxEls = [], pxTick = false, wipeIO;
  function setupParallax() {
    pxEls = reduceMotion ? [] : $$('[data-px]');
    if (!setupParallax.bound) { setupParallax.bound = true; addEventListener('scroll', () => { if (!pxTick) { pxTick = true; requestAnimationFrame(runParallax); } }, { passive: true }); addEventListener('resize', runParallax); }
    runParallax();
  }
  function runParallax() {
    pxTick = false; const vh = innerHeight;
    for (const el of pxEls) {
      const r = el.parentElement.getBoundingClientRect();
      if (r.bottom < -100 || r.top > vh + 100) continue;
      const k = parseFloat(el.dataset.px) || 0.1;
      const lim = el.offsetHeight * 0.05;
      let off = ((r.top + r.height / 2) - vh / 2) * -k;
      off = Math.max(-lim, Math.min(lim, off));
      el.style.transform = `translate3d(0,${off.toFixed(1)}px,0)`;
    }
  }
  function setupObservers() {
    revealIO = new IntersectionObserver(es => es.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add('in'); revealIO.unobserve(e.target); }
    }), { rootMargin: '0px 0px -10% 0px', threshold: 0.12 });
    wipeIO = new IntersectionObserver(es => es.forEach(e => {
      if (e.isIntersecting) { (e.target._wipe || []).forEach(w => w.classList.add('in')); e.target._wipe = []; wipeIO.unobserve(e.target); }
    }), { rootMargin: '0px 0px -12% 0px', threshold: 0 });
    observeReveals();
    // active collection in nav
    const secIO = new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting) return;
      const id = e.target.dataset.col;
      $$('.cn').forEach(a => a.classList.toggle('active', a.dataset.col === id));
      const a = $(`.cn[data-col="${CSS.escape(id)}"]`);
      if (a) { const t = $('#colnavTrack'); t.scrollTo({ left: a.offsetLeft - t.clientWidth / 2 + a.clientWidth / 2, behavior: 'smooth' }); }
    }), { rootMargin: '-45% 0px -50% 0px' });
    $$('.col-sec').forEach(el => secIO.observe(el));
    // topbar
    const heroIO = new IntersectionObserver(([e]) => $('#topbar').classList.toggle('solid', !e.isIntersecting), { rootMargin: '-64px 0px 0px 0px' });
    heroIO.observe($('.cover'));
    requestAnimationFrame(() => setTimeout(() => $$('.cover .rv').forEach(el => el.classList.add('in')), 80));
    // chapter rail
    const chIO = new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting) return;
      const id = e.target.dataset.chapter;
      $$('#rail a').forEach(a => a.classList.toggle('on', a.dataset.ch === id));
    }), { rootMargin: '-40% 0px -55% 0px' });
    $$('[data-chapter]').forEach(el => chIO.observe(el));
  }

  /* ---------- routing ---------- */
  function route() {
    const m = location.hash.match(/^#\/ma\/(.+)$/);
    if (m) openDetail(decodeURIComponent(m[1]), null, false);
    else closeDetail(true);
  }
  addEventListener('popstate', route);

  /* ---------- events ---------- */
  document.addEventListener('click', e => {
    const favBtn = e.target.closest('[data-fav]');
    if (favBtn) { e.stopPropagation(); toggleFav(favBtn.dataset.fav); return; }
    const card = e.target.closest('.card');
    if (card) { openDetail(card.dataset.code, card); return; }
    if (e.target.closest('[data-close]')) { closeDetail(); return; }
    const chip = e.target.closest('.chip');
    if (chip) { const s = filters[chip.dataset.f]; const v = chip.dataset.v; s.has(v) ? s.delete(v) : s.add(v); chip.classList.toggle('on'); applyFilters(); scrollToResults(); return; }
    const gi = e.target.closest('[data-gi]');
    if (gi) { goSlide(+gi.dataset.gi); return; }
    const slide = e.target.closest('.g-slide');
    if (slide) {
      const img = slide.querySelector('img'); const r = slide.getBoundingClientRect();
      img.style.transformOrigin = `${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`;
      slide.classList.toggle('zoomed'); return;
    }
    const nav = e.target.closest('a[href^="#bst-"], a[href="#muc-luc"], a[href="#lien-he"], a[href="#top"], a[href="#cau-chuyen"], a[href="#bo-suu-tap"], a[href="#ky-thuat"]');
    if (nav) {
      e.preventDefault();
      if (filterActive() && nav.getAttribute('href').startsWith('#bst-')) clearFilters();
      const t = $(nav.getAttribute('href')); if (t) t.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
      return;
    }
    if (e.target.closest('[data-close-fav]')) { $('#favDrawer').hidden = true; document.body.classList.remove('lock'); return; }
    const open = e.target.closest('[data-open]');
    if (open) { $('#favDrawer').hidden = true; openDetail(open.dataset.open); return; }
    const unfav = e.target.closest('[data-unfav]');
    if (unfav) { favs.delete(unfav.dataset.unfav); saveFavs(); }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('card')) { openDetail(e.target.dataset.code, e.target); }
    if ($('#detail').hidden) {
      if (e.key === 'Escape' && !$('#favDrawer').hidden) { $('#favDrawer').hidden = true; document.body.classList.remove('lock'); }
      if (e.key === '/' && document.activeElement.tagName !== 'INPUT') { e.preventDefault(); toggleFilters(true); }
      return;
    }
    if (e.key === 'Escape') closeDetail();
    if (e.key === 'ArrowRight') stepProduct(1);
    if (e.key === 'ArrowLeft') stepProduct(-1);
  });
  function scrollToResults() { if (filterActive()) $('#colnav').scrollIntoView({ behavior: 'smooth' }); }

  $('#filterToggle').addEventListener('click', () => toggleFilters());
  $('#openSearch').addEventListener('click', () => { $('#colnav').scrollIntoView({ behavior: 'smooth' }); toggleFilters(true); });
  let qT; $('#q').addEventListener('input', e => { clearTimeout(qT); qT = setTimeout(() => { filters.q = e.target.value; applyFilters(); }, 140); });
  $('#q').addEventListener('keydown', e => { if (e.key === 'Enter') { const first = $('#resultsGrid .card'); if (first && $$('#resultsGrid .card').length === 1) openDetail(first.dataset.code, first); } });
  $('#clearFilters').addEventListener('click', clearFilters);
  $('#clearFilters2').addEventListener('click', clearFilters);
  $('#gPrev').addEventListener('click', () => goSlide(gIndex - 1));
  $('#gNext').addEventListener('click', () => goSlide(gIndex + 1));
  $('#gTrack').addEventListener('scroll', e => { const t = e.target; const i = Math.round(t.scrollLeft / t.clientWidth); if (i !== gIndex) { gIndex = i; syncGallery(); $$('.g-slide.zoomed').forEach(s => s.classList.remove('zoomed')); } }, { passive: true });
  $('#dPrevP').addEventListener('click', () => stepProduct(-1));
  $('#dNextP').addEventListener('click', () => stepProduct(1));
  $('#dFav').addEventListener('click', () => current && toggleFav(current.code));
  $('#dCopy').addEventListener('click', async () => { if (current && await copy(current.code)) toast(`Đã sao chép mã ${current.code}`); });
  $('#dShare').addEventListener('click', async () => {
    if (!current) return;
    const url = location.origin + location.pathname + '#/ma/' + encodeURIComponent(current.code);
    if (navigator.share) { try { await navigator.share({ title: `Gạch ${current.code} · Gach.AI`, url }); } catch {} }
    else if (await copy(url)) toast('Đã sao chép đường dẫn mẫu này');
  });
  $('#dSample').addEventListener('click', () => { if (current) copy(T('sample_message', 'Gach.AI ơi, mình muốn nhận mẫu thử mã {ma}').replace(/\{ma\}/g, current.code)).then(() => toast('Đã sao chép lời nhắn, dán vào Zalo để gửi')); });
  $('#openFav').addEventListener('click', () => { renderFavList(); $('#favDrawer').hidden = false; document.body.classList.add('lock'); });
  $('#favClear').addEventListener('click', () => { favs.clear(); saveFavs(); });
  $('#favSend').addEventListener('click', async () => {
    const list = [...favs].map(c => BY_CODE.get(c.toUpperCase())).filter(Boolean);
    if (!list.length) return toast('Danh sách đang trống');
    const text = T('fav_message_intro', 'Gach.AI ơi, mình quan tâm các mẫu sau:') + '\n' + list.map((p, i) => `${i + 1}. ${p.code} (${COLS.get(p.col).name}, ${sizeLabel(p)} cm)`).join('\n') + '\n' + T('fav_message_end', 'Nhờ tư vấn và gửi mẫu giúp mình.');
    await copy(text); toast('Đã sao chép danh sách, dán vào Zalo để gửi');
    const m = DATA.meta || {}; setTimeout(() => window.open('https://zalo.me/' + (m.zalo || ''), '_blank', 'noopener'), 600);
  });
  // swipe down to close on phones
  (() => {
    let y0 = null; const panel = $('#detailPanel');
    panel.addEventListener('touchstart', e => { y0 = panel.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
    panel.addEventListener('touchend', e => { if (y0 != null && e.changedTouches[0].clientY - y0 > 110 && innerWidth <= 900) closeDetail(); y0 = null; }, { passive: true });
  })();

  /* ---------- PDF ---------- */
  function openPdfBox() { $('#pdfBox').hidden = false; document.body.classList.add('lock'); }
  function closePdfBox() { $('#pdfBox').hidden = true; document.body.classList.remove('lock'); }
  function preparePrint() {
    $$('.reveal, .rv, .rv-wipe, .rv-zoom').forEach(el => el.classList.add('in'));
    $$('img[loading="lazy"]').forEach(img => { img.loading = 'eager'; });
  }
  addEventListener('beforeprint', preparePrint);
  function waitImages(scope, ms) {
    const imgs = $$('img', scope).filter(img => img.offsetParent !== null || img.closest('.fav-sheet'));
    const bgs = $$('.cover-img,.co-img', scope).map(el => (el.style.backgroundImage.match(/url\("?(.*?)"?\)/) || [])[1]).filter(Boolean);
    const ps = imgs.map(img => img.complete ? Promise.resolve() : new Promise(r => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); }));
    bgs.forEach(src => ps.push(new Promise(r => { const i = new Image(); i.onload = i.onerror = r; i.src = src; })));
    let done = 0; const total = ps.length;
    ps.forEach(p => p.then(() => { done++; $('#printingText').textContent = `${T('pdf_loading', 'Đang chuẩn bị bản PDF…')} ${Math.round(done / total * 100)}%`; }));
    return Promise.race([Promise.all(ps), new Promise(r => setTimeout(r, ms))]);
  }
  async function printNow(favOnly) {
    closePdfBox(); if (!$('#detail').hidden) closeDetail();
    if (filterActive()) clearFilters();
    document.body.classList.toggle('print-fav', !!favOnly);
    $('#printing').hidden = false;
    preparePrint();
    await waitImages(favOnly ? $('.fav-sheet') : document, 30000);
    $('#printing').hidden = true;
    await new Promise(r => setTimeout(r, 120));
    try { window.print(); } catch { toast('Trình duyệt không hỗ trợ in. Hãy dùng nút Tải bản PDF đầy đủ.'); }
  }
  addEventListener('afterprint', () => { document.body.classList.remove('print-fav'); const f = $('.fav-sheet'); if (f) f.remove(); });
  function buildFavSheet() {
    const list = [...favs].map(c => BY_CODE.get(c.toUpperCase())).filter(Boolean);
    const m = DATA.meta || {};
    const old = $('.fav-sheet'); if (old) old.remove();
    const el = document.createElement('section'); el.className = 'fav-sheet';
    el.innerHTML = `<header class="fs-head"><img src="assets/logo-black.png" alt="gach.ai"><div><h2>${esc(T('fav_pdf_title', 'Danh sách mẫu đã chọn'))}</h2><p>${esc(T('top_label', 'E-Catalog 2027'))} · ${new Date().toLocaleDateString('vi-VN')} · ${list.length} mẫu</p></div></header>
      <div class="fs-list">${list.map((p, i) => {
        const c = COLS.get(p.col);
        const sp = [['Kích thước', sizeLabel(p) + ' cm'], ['Bề mặt', surfaceVi(p.surface)], ['Xương', p.type], ['Độ dày', p.t ? num(p.t) + ' mm' : ''], ['Xuất xứ', p.origin], ['Quy cách', [p.pcsBox ? p.pcsBox + ' viên' : '', p.m2Box ? num(p.m2Box) + ' m²' : ''].filter(Boolean).join(' · ')]].filter(x => x[1]);
        return `<article class="fs-item"><img src="${esc(imgUrl(p.images[0], 700))}" alt=""><div><span class="fs-n">${String(i + 1).padStart(2, '0')} · ${esc(c.name)}</span><h3>${esc(p.name || p.code)}</h3>${priceOn() && p.price ? `<p class="fs-price">${esc(money(p.price))} / ${unitLabel(p.unit)}</p>` : ''}<dl>${sp.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></div></article>`;
      }).join('')}</div>
      <footer class="fs-foot"><b>${esc(T('company_name', 'Công ty Cổ phần Giải pháp Gạch Thông minh'))}</b><span>Hotline/Zalo ${esc(m.hotline || '')} · ${esc(m.email || '')} · gach.ai</span><span>${esc(m.address || '')}</span></footer>`;
    $('#main').appendChild(el);
  }
  $('#openPdf').addEventListener('click', openPdfBox);
  $('#pdfPrint').addEventListener('click', () => printNow(false));
  $('#pdfFav').addEventListener('click', () => {
    if (!favs.size) { closePdfBox(); toast('Bạn chưa chọn mẫu nào. Bấm trái tim trên mẫu để thêm.'); return; }
    buildFavSheet(); printNow(true);
  });
  $('#pdfDownload').addEventListener('click', () => setTimeout(closePdfBox, 300));
  document.addEventListener('click', e => { if (e.target.closest('[data-close-pdf]')) closePdfBox(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#pdfBox').hidden) closePdfBox(); });

  loadData().catch(err => { console.error(err); document.querySelector('#collections').innerHTML = '<p class="wrap empty">Không tải được dữ liệu catalog. Vui lòng thử lại sau.</p>'; });
})();
