/* app.js — 主应用：导航、渲染、交互 */
(function (global) {
  'use strict';

  var db = Store.load();
  var S = {
    view: 'dashboard',
    resFilter: 'all',
    resQuery: '',
    selectedRes: {},
    activeQuoteId: db.ui && db.ui.activeQuoteId || (db.quotes[0] && db.quotes[0].id) || '',
    activeDayId: db.ui && db.ui.activeDayId || '',
    aiPlans: [],
    showCost: false,
    showBrand: true
  };

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  var toastTimer = null;
  function toast(msg, isError) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.style.background = isError ? '#b91c1c' : '#111827';
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2800);
  }

  function persist() {
    db.ui = { activeQuoteId: S.activeQuoteId, activeDayId: S.activeDayId };
    var ok = Store.save();
    var el = $('#saveStatus');
    if (el) el.textContent = ok ? '● 本地已保存' : '● 保存失败';
    if (!ok) toast('保存失败：浏览器存储可能已满或被禁用', true);
  }

  /* ---------- 模态框 ---------- */
  function openModal(title, bodyHtml, buttons) {
    var back = $('#modalBackdrop');
    if (!back) return;
    $('#modalTitle').textContent = title;
    $('#modalBody').innerHTML = bodyHtml;
    var foot = $('#modalFoot');
    foot.innerHTML = '';
    (buttons || [{ label: '关闭', cls: 'btn-ghost' }]).forEach(function (b) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn ' + (b.cls || 'btn-ghost');
      btn.textContent = b.label;
      btn.addEventListener('click', function () {
        if (!b.onClick || b.onClick() !== false) closeModal();
      });
      foot.appendChild(btn);
    });
    back.hidden = false;
  }
  function closeModal() {
    var back = $('#modalBackdrop');
    if (back) back.hidden = true;
  }

  /* ---------- 导航 ---------- */
  function switchView(name) {
    S.view = name;
    $$('.nav-item').forEach(function (b) { b.classList.toggle('active', b.dataset.view === name); });
    $$('.view').forEach(function (v) { v.classList.toggle('active', v.id === 'view-' + name); });
    if (name === 'dashboard') renderDashboard();
    if (name === 'resources') renderResources();
    if (name === 'planning') renderPlanning();
    if (name === 'quotes') renderQuotes();
    if (name === 'settings') renderSettings();
    try { global.scrollTo(0, 0); } catch (e) { /* 部分嵌入式 WebView 不支持 scrollTo */ }
  }

  function getActiveQuote() {
    return db.quotes.filter(function (q) { return q.id === S.activeQuoteId; })[0] || db.quotes[0] || null;
  }

  function getActiveDay(quote) {
    if (!quote) return null;
    return (quote.days || []).filter(function (d) { return d.id === S.activeDayId; })[0] || quote.days[0] || null;
  }

  /* ---------- 工作台 ---------- */
  function renderDashboard() {
    var quotes = db.quotes.slice().sort(function (a, b) { return (b.createdAt || '').localeCompare(a.createdAt || ''); });
    var totalRev = 0, totalCost = 0, totalProfit = 0;
    quotes.forEach(function (q) {
      var st = Pricing.calcQuote(q);
      totalRev += st.totalRevenue; totalCost += st.totalCost; totalProfit += st.grossProfit;
    });
    var margin = totalRev > 0 ? (totalProfit / totalRev * 100).toFixed(1) : '0.0';

    var kpis = [
      { label: '报价单总数', value: quotes.length, sub: '含草稿与已确认', cls: '' },
      { label: '累计报价金额', value: Pricing.money(totalRev), sub: '按当前人数测算', cls: '' },
      { label: '预估毛利', value: Pricing.money(totalProfit), sub: '综合毛利率 ' + margin + '%', cls: 'ok' },
      { label: '资源库条目', value: db.resources.length, sub: '成本价均已维护', cls: 'accent' }
    ];
    var kg = $('#kpiGrid');
    if (kg) kg.innerHTML = kpis.map(function (k) {
      return '<div class="kpi ' + k.cls + '"><div class="k-label">' + esc(k.label) + '</div><div class="k-value">' + esc(k.value) + '</div><div class="k-sub">' + esc(k.sub) + '</div></div>';
    }).join('');

    var rt = $('#recentQuotesTable');
    if (rt) {
      rt.innerHTML = '<thead><tr><th>方案名称</th><th>目的地</th><th class="num">人数</th><th class="num">人均报价</th><th class="num">毛利率</th><th>状态</th></tr></thead><tbody>' +
        (quotes.length ? quotes.slice(0, 6).map(function (q) {
          var st = Pricing.calcQuote(q);
          return '<tr><td><strong>' + esc(q.name) + '</strong></td><td>' + esc(q.destination) + '</td><td class="num">' + q.adults + '</td><td class="num">' + Pricing.money(st.perPersonPrice) + '</td><td class="num">' + Pricing.pct(st.margin) + '</td><td><span class="tag ' + (q.status === 'confirmed' ? 'green' : '') + '">' + (q.status === 'confirmed' ? '已确认' : '草稿') + '</span></td></tr>';
        }).join('') : '<tr class="empty"><td colspan="6">暂无报价单</td></tr>') + '</tbody>';
    }

    var ro = $('#resourceOverview');
    if (ro) {
      ro.innerHTML = Object.keys(Store.RES_TYPE_LABEL).map(function (type) {
        var n = db.resources.filter(function (r) { return r.type === type; }).length;
        return '<div class="res-row"><span class="r-name">' + Store.RES_TYPE_LABEL[type] + '</span><span class="r-count">' + n + ' 项</span></div>';
      }).join('');
    }

    var pc = $('#profitChart');
    if (pc) {
      var last = quotes.slice(0, 8).reverse();
      var max = Math.max(1, last.reduce(function (m, q) { return Math.max(m, Math.abs(Pricing.calcQuote(q).grossProfit)); }, 0));
      pc.innerHTML = last.length ? last.map(function (q) {
        var st = Pricing.calcQuote(q);
        var h = Math.max(4, Math.round(Math.abs(st.grossProfit) / max * 120));
        return '<div class="chart-col"><div class="chart-val">' + Math.round(st.grossProfit / 1000) + 'k</div><div class="chart-bar' + (st.grossProfit < 0 ? ' neg' : '') + '" style="height:' + h + 'px"></div><div class="chart-label">' + esc(q.name.slice(0, 8)) + '</div></div>';
      }).join('') : '<div class="empty-state">暂无数据</div>';
    }
  }

  /* ---------- 资源库 ---------- */
  function visibleResources() {
    var q = (S.resQuery || '').toLowerCase();
    return db.resources.filter(function (r) {
      if (S.resFilter !== 'all' && r.type !== S.resFilter) return false;
      if (!q) return true;
      return [r.name, r.city, r.highlights, (r.tags || []).join(' ')].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }

  function syncResourceSelection() {
    var valid = {};
    db.resources.forEach(function (r) { valid[r.id] = true; });
    Object.keys(S.selectedRes).forEach(function (id) {
      if (!valid[id] || !S.selectedRes[id]) delete S.selectedRes[id];
    });
  }

  function selectedResourceIds() {
    syncResourceSelection();
    return Object.keys(S.selectedRes).filter(function (id) { return S.selectedRes[id]; });
  }

  function selectedResourcesByIds(ids) {
    return db.resources.filter(function (r) { return ids.indexOf(r.id) >= 0; });
  }

  function setResourcesSelected(list, on) {
    list.forEach(function (r) {
      if (on) S.selectedRes[r.id] = true;
      else delete S.selectedRes[r.id];
    });
  }

  function clearResourceSelection() { S.selectedRes = {}; }

  function countResourceReferences(ids) {
    var n = 0;
    db.quotes.forEach(function (q) {
      (q.days || []).forEach(function (d) {
        (d.items || []).forEach(function (it) {
          if (ids.indexOf(it.resourceId) >= 0) n++;
        });
      });
    });
    return n;
  }

  function exportResources() {
    Exporter.downloadJSON({ resources: db.resources }, '大东北旅行家-资源库-' + Store.todayISO() + '.json');
    toast('资源库已导出');
  }

  function renderResources() {
    syncResourceSelection();
    var list = visibleResources();
    var selectedIds = selectedResourceIds();
    var selectedVisible = list.filter(function (r) { return S.selectedRes[r.id]; }).length;
    var allVisible = list.length > 0 && selectedVisible === list.length;
    var someVisible = selectedVisible > 0 && !allVisible;
    var t = $('#resTable');
    if (!t) return;
    t.innerHTML = '<thead><tr>' +
      '<th class="res-check-col"><input type="checkbox" id="resSelectAll" class="res-check"' + (allVisible ? ' checked' : '') + ' aria-label="全选当前结果"></th>' +
      '<th>类型</th><th>名称 / 亮点</th><th>城市</th><th class="num">成本价</th><th class="num">对外报价</th><th>计价属性</th><th>单位</th><th>更新</th><th>操作</th></tr></thead><tbody>' +
      (list.length ? list.map(function (r) {
        var picked = !!S.selectedRes[r.id];
        return '<tr class="' + (picked ? 'res-selected' : '') + '">' +
          '<td class="res-check-col"><input type="checkbox" class="res-check" data-res-check="' + r.id + '"' + (picked ? ' checked' : '') + ' aria-label="选择 ' + esc(r.name) + '"></td>' +
          '<td><span class="tag">' + Store.RES_TYPE_LABEL[r.type] + '</span></td>' +
          '<td><strong>' + esc(r.name) + '</strong>' +
          (Array.isArray(r.ratePlans) && r.ratePlans.length ? '<span class="tag blue" style="margin-left:6px">📅 ' + r.ratePlans.length + ' 段价</span>' : '') +
          '<div style="font-size:11px;color:#6b7280">' + esc(r.highlights || '') + '</div></td>' +
          '<td>' + esc(r.city || '') + '</td><td class="num">' + Pricing.money(r.cost, 2) + (Array.isArray(r.ratePlans) && r.ratePlans.length ? '<div style="font-size:10px;color:#2563eb">按日期</div>' : '') + '</td><td class="num"><strong>' + Pricing.money(r.sale, 2) + '</strong></td>' +
          '<td>' + (Pricing.isVariable(r) ? '<span class="tag orange">变动·随人数</span>' : '<span class="tag green">固定</span>') +
          '<div style="font-size:11px;color:#6b7280;margin-top:3px">数量：' + esc(Pricing.MODE_LABEL[Pricing.normalizeMode(r)] || '手工') + '</div></td>' +
          '<td>' + esc(r.unit || '') + '</td><td>' + esc(r.updatedAt || '') + '</td>' +
          '<td class="actions"><button data-res-edit="' + r.id + '" type="button">编辑</button><button class="del" data-res-del="' + r.id + '" type="button">删除</button></td></tr>';
      }).join('') : '<tr class="empty"><td colspan="10">没有匹配的资源，试试调整筛选或新增资源</td></tr>') + '</tbody>';
    var headBox = $('#resSelectAll', t);
    if (headBox) headBox.indeterminate = someVisible;
    var sc = $('#resSelectedCount');
    if (sc) sc.textContent = '已选 ' + selectedIds.length + ' 项' + (selectedIds.length > selectedVisible ? '（含 ' + (selectedIds.length - selectedVisible) + ' 项不在当前结果）' : '');
    var vc = $('#resVisibleCount');
    if (vc) vc.textContent = '当前显示 ' + list.length + ' 项 / 共 ' + db.resources.length + ' 项';
    var delSel = $('#btnResDeleteSelected');
    if (delSel) delSel.disabled = selectedIds.length === 0;
    var delAll = $('#btnResDeleteAll');
    if (delAll) delAll.disabled = db.resources.length === 0;
    var btnAll = $('#btnResSelectAll');
    if (btnAll) btnAll.disabled = list.length === 0;
    var btnNone = $('#btnResDeselectAll');
    if (btnNone) btnNone.disabled = selectedIds.length === 0;
  }

  function openResourceModal(res) {
    var r = res || { type: 'hotel', name: '', city: '', cost: '', sale: '', unit: '项', pricing: 'fixed', mode: 'rooms', highlights: '', tags: [] };
    var opts = Object.keys(Store.RES_TYPE_LABEL).map(function (k) {
      return '<option value="' + k + '"' + (r.type === k ? ' selected' : '') + '>' + Store.RES_TYPE_LABEL[k] + '</option>';
    }).join('');
    var modeOpts = Object.keys(Pricing.MODE_LABEL).map(function (k) {
      return '<option value="' + k + '"' + (Pricing.normalizeMode(r) === k ? ' selected' : '') + '>' + Pricing.MODE_LABEL[k] + '</option>';
    }).join('');
    var body =
      '<label class="field-label">资源类型<select id="fType">' + opts + '</select></label>' +
      '<label class="field-label">资源名称<input type="text" id="fName" value="' + esc(r.name) + '" placeholder="例如：哈尔滨香格里拉大酒店"></label>' +
      '<div class="form-row two"><label>城市<input type="text" id="fCity" value="' + esc(r.city) + '" placeholder="哈尔滨"></label><label>单位<input type="text" id="fUnit" value="' + esc(r.unit || '') + '" placeholder="间夜 / 人 / 天"></label></div>' +
      '<div class="form-row two"><label>成本价（元）<input type="number" id="fCost" min="0" step="0.01" value="' + esc(r.cost) + '"></label><label>对外报价（元）<input type="number" id="fSale" min="0" step="0.01" value="' + esc(r.sale) + '"></label></div>' +
      '<label class="field-label">计价属性<select id="fPricing"><option value="fixed"' + (r.pricing !== 'perPerson' ? ' selected' : '') + '>固定成本（不随人数变化，如车费/导游/间夜）</option><option value="perPerson"' + (r.pricing === 'perPerson' ? ' selected' : '') + '>变动成本（随人数变化，如门票/餐/保险）</option></select></label>' +
      '<label class="field-label">数量来源<select id="fMode">' + modeOpts + '</select></label>' +
      '<p class="hint">按人数＝成团人数×倍数；按房间＝⌈人数÷2⌉×倍数；按天数＝行程天数×倍数；手工＝固定数量。</p>' +
      '<label class="field-label">亮点说明<textarea id="fHigh" rows="2" placeholder="用于报价单展示，如：含双早、步行可达滑雪场">' + esc(r.highlights || '') + '</textarea></label>' +
      '<label class="field-label">标签（用逗号分隔）<input type="text" id="fTags" value="' + esc((r.tags || []).join(',')) + '" placeholder="四星,江景,滑雪"></label>';

    // 日期阶段价明细（导入报价单后自动带入）
    if (Array.isArray(r.ratePlans) && r.ratePlans.length) {
      var planRows = r.ratePlans.map(function (p) {
        var span = (p.spans && p.spans.length ? p.spans : [{ from: p.from, to: p.to }]).map(function (s) {
          return (s.from || '').slice(5).replace('-', '.') + '–' + (s.to || '').slice(5).replace('-', '.');
        }).join(' / ');
        var we = Pricing.num(p.weekendCost) > 0 ? ' / 周末 ' + Pricing.money(p.weekendCost, 2) : '';
        return '<tr><td>' + esc(p.label || span) + '<div style="font-size:10px;color:#6b7280">' + esc(span) + '</div></td>' +
          '<td class="num">' + Pricing.money(p.cost, 2) + we + '</td>' +
          '<td class="num">' + Pricing.money(p.sale, 2) + (Pricing.num(p.weekendSale) > 0 ? ' / 周末 ' + Pricing.money(p.weekendSale, 2) : '') + '</td></tr>';
      }).join('');
      body += '<div class="rate-plan-box"><div class="rp-title">📅 日期阶段价（' + r.ratePlans.length + ' 段）· 行程按入住日期自动匹配</div>' +
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>日期阶段</th><th class="num">成本价</th><th class="num">对外价</th></tr></thead><tbody>' + planRows + '</tbody></table></div>' +
        '<p class="hint" style="margin:6px 0 0">此资源从报价单导入，价格已按日期阶段完整保存。上方成本/售价为默认展示价，实际算价以入住日期命中的阶段为准。</p></div>';
    }

    openModal(res ? '编辑资源' : '新增资源', body, [
      { label: '取消', cls: 'btn-ghost' },
      {
        label: '保存', cls: 'btn-primary', onClick: function () {
          var name = $('#fName').value.trim();
          if (!name) { toast('请填写资源名称', true); return false; }
          var obj = {
            id: r.id || Store.uid('res'),
            type: $('#fType').value,
            name: name,
            city: $('#fCity').value.trim(),
            unit: $('#fUnit').value.trim() || '项',
            cost: Pricing.num($('#fCost').value),
            sale: Pricing.num($('#fSale').value),
            pricing: $('#fPricing').value,
            mode: $('#fMode').value,
            highlights: $('#fHigh').value.trim(),
            tags: $('#fTags').value.split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean),
            updatedAt: Store.todayISO()
          };
          // 保留报价单导入的日期阶段价
          if (Array.isArray(r.ratePlans) && r.ratePlans.length) {
            obj.ratePlans = r.ratePlans;
            obj.priceMode = r.priceMode;
            obj.seasonYear = r.seasonYear;
            obj.roomCount = r.roomCount;
            obj.bedSpec = r.bedSpec;
          }
          if (res) db.resources[db.resources.indexOf(res)] = obj;
          else db.resources.push(obj);
          persist(); renderResources();
          toast('资源已保存');
        }
      }
    ]);
  }

  /* ---------- 资源库文件导入 ---------- */
  function openImportWizard() {
    var body =
      '<div class="import-drop" id="importDrop" role="button" tabindex="0">' +
        '<div class="import-drop-icon">📥</div>' +
        '<strong>拖拽文件到这里，或点击选择文件</strong>' +
        '<p class="hint">支持 Excel / CSV / Word / PDF / JSON。自动识别「房型 × 日期阶段」报价矩阵，多段价格与平日/周末价完整保留</p>' +
        '<input type="file" id="importFileInput" accept=".xlsx,.xls,.xlsm,.csv,.txt,.docx,.pdf,.json" hidden>' +
      '</div>' +
      '<div class="import-format-grid">' +
        '<div><b>📅 酒店报价单专用</b>识别「房型 × 日期段」矩阵，含平日/周末双价、春节/圣诞等节日价，入住时自动匹配</div>' +
        '<div><b>普通表格也支持</b>Excel / CSV 按行列映射名称、成本、售价等字段，导入前可逐项修改</div>' +
      '</div>' +
      '<div class="import-json-row"><span>原有 JSON 备份文件？</span><button class="btn btn-ghost btn-sm" id="btnImportJsonOld" type="button">选择 JSON 导入</button></div>' +
      '<div id="importStatus" class="import-status"></div>';
    openModal('导入资源库', body, [{ label: '取消', cls: 'btn-ghost' }]);

    var drop = $('#importDrop');
    var input = $('#importFileInput');
    drop.addEventListener('click', function () { input.click(); });
    drop.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); }
    });
    ['dragenter', 'dragover'].forEach(function (evt) {
      drop.addEventListener(evt, function (e) { e.preventDefault(); drop.classList.add('over'); });
    });
    ['dragleave', 'drop'].forEach(function (evt) {
      drop.addEventListener(evt, function (e) { e.preventDefault(); drop.classList.remove('over'); });
    });
    drop.addEventListener('drop', function (e) {
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handleImportFile(f);
    });
    input.addEventListener('change', function () { if (this.files && this.files[0]) handleImportFile(this.files[0]); });
    $('#btnImportJsonOld').addEventListener('click', function () {
      input.setAttribute('accept', '.json');
      input.click();
    });
  }

  function handleImportFile(file) {
    var status = $('#importStatus');
    if (!status) return;
    status.textContent = '正在解析 ' + file.name + '…';
    status.className = 'import-status working';
    Importer.parseFile(file).then(function (items) {
      if (!items || !items.length) {
        status.textContent = '未识别到资源行。请检查文件是否包含名称与价格，或改用 Excel/CSV 表格。';
        status.className = 'import-status error';
        return;
      }
      renderImportPreview(items, file.name);
    }).catch(function (e) {
      status.textContent = '解析失败：' + (e.message || e);
      status.className = 'import-status error';
    });
  }

  function renderImportPreview(items, fileName) {
    var typeOpts = Object.keys(Store.RES_TYPE_LABEL).map(function (k) {
      return '<option value="' + k + '">' + Store.RES_TYPE_LABEL[k] + '</option>';
    }).join('');
    var modeOpts = Object.keys(Pricing.MODE_LABEL).map(function (k) {
      return '<option value="' + k + '">' + Pricing.MODE_LABEL[k] + '</option>';
    }).join('');
    var rows = items.map(function (r, i) {
      var rateTag = Array.isArray(r.ratePlans) && r.ratePlans.length ? '<span class="tag blue">📅 ' + r.ratePlans.length + ' 段价</span>' : '';
      return '<tr>' +
        '<td><input type="checkbox" class="imp-check" checked aria-label="选择第' + (i + 1) + '条"></td>' +
        '<td><select class="imp-type">' + typeOpts + '</select></td>' +
        '<td><input type="text" class="imp-name" value="' + esc(r.name) + '">' + rateTag + '</td>' +
        '<td><input type="number" class="imp-cost" min="0" step="0.01" value="' + esc(r.cost) + '"></td>' +
        '<td><input type="number" class="imp-sale" min="0" step="0.01" value="' + esc(r.sale) + '"></td>' +
        '<td><input type="text" class="imp-city" value="' + esc(r.city || '') + '"></td>' +
        '<td><input type="text" class="imp-unit" value="' + esc(r.unit || '') + '"></td>' +
        '<td><select class="imp-pricing"><option value="fixed">固定</option><option value="perPerson">变动</option></select></td>' +
        '<td><select class="imp-mode">' + modeOpts + '</select></td>' +
        '<td><input type="text" class="imp-high" value="' + esc(r.highlights || '') + '"></td>' +
        '</tr>';
    }).join('');
    var body =
      '<p class="hint" style="margin-top:0">已从 <b>' + esc(fileName) + '</b> 识别到 <b>' + items.length + '</b> 条资源，请核对并勾选需要导入的行。</p>' +
      '<div class="import-toolbar"><button class="btn btn-ghost btn-sm" id="impAll" type="button">全选</button>' +
      '<button class="btn btn-ghost btn-sm" id="impNone" type="button">全不选</button><span id="impCount"></span></div>' +
      '<div class="table-wrap"><table class="data-table import-preview" id="importTable"><thead><tr>' +
      '<th></th><th>类型</th><th>名称</th><th>成本价</th><th>对外报价</th><th>城市</th><th>单位</th><th>属性</th><th>数量来源</th><th>亮点</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<p class="hint">提示：售价留空时自动按成本 ×1.15 生成；导入后可在资源库中继续修改。</p>';

    openModal('确认导入资源', body, [
      { label: '返回', cls: 'btn-ghost', onClick: function () { setTimeout(openImportWizard, 0); return false; } },
      { label: '取消', cls: 'btn-ghost' },
      { label: '确认导入', cls: 'btn-primary', onClick: function () {
        var picked = [];
        $$('#importTable tbody tr').forEach(function (tr, i) {
          if (!tr.querySelector('.imp-check').checked) return;
          var src = items[i] || {};
          var obj = {
            type: tr.querySelector('.imp-type').value,
            name: tr.querySelector('.imp-name').value.trim(),
            cost: Pricing.num(tr.querySelector('.imp-cost').value),
            sale: Pricing.num(tr.querySelector('.imp-sale').value),
            city: tr.querySelector('.imp-city').value.trim(),
            unit: tr.querySelector('.imp-unit').value.trim(),
            pricing: tr.querySelector('.imp-pricing').value,
            mode: tr.querySelector('.imp-mode').value,
            highlights: tr.querySelector('.imp-high').value.trim(),
            tags: []
          };
          // 保留日期阶段价（报价单导入的核心数据）
          if (Array.isArray(src.ratePlans) && src.ratePlans.length) {
            obj.ratePlans = src.ratePlans;
            obj.priceMode = src.priceMode;
            obj.seasonYear = src.seasonYear;
            obj.roomCount = src.roomCount;
            obj.bedSpec = src.bedSpec;
          }
          picked.push(obj);
        });
        if (!picked.length) { toast('请至少勾选一条资源', true); return false; }
        var list = Importer.normalize(picked, Store);
        db.resources = db.resources.concat(list);
        persist(); renderResources(); toast('已导入 ' + list.length + ' 条资源');
      } }
    ]);
    var modal = $('#modalBackdrop .modal');
    if (modal) modal.classList.add('wide');

    $$('#importTable tbody tr').forEach(function (tr, i) {
      var r = items[i];
      tr.querySelector('.imp-type').value = r.type;
      tr.querySelector('.imp-pricing').value = r.pricing || 'fixed';
      tr.querySelector('.imp-mode').value = r.mode || Pricing.normalizeMode(r);
    });

    function updateCount() {
      var n = $$('#importTable .imp-check:checked').length;
      var el = $('#impCount');
      if (el) el.textContent = '已选 ' + n + ' / ' + items.length + ' 条';
    }
    $('#impAll').addEventListener('click', function () {
      $$('#importTable .imp-check').forEach(function (c) { c.checked = true; }); updateCount();
    });
    $('#impNone').addEventListener('click', function () {
      $$('#importTable .imp-check').forEach(function (c) { c.checked = false; }); updateCount();
    });
    $('#importTable').addEventListener('change', function (e) {
      if (e.target.classList.contains('imp-check')) updateCount();
    });
    updateCount();
  }

  /* ---------- 日程卡 ---------- */
  function fillQuoteSelects() {
    var opts = db.quotes.map(function (q) { return '<option value="' + q.id + '"' + (q.id === S.activeQuoteId ? ' selected' : '') + '>' + esc(q.name) + '</option>'; }).join('');
    ['#planQuoteSelect', '#quoteSelect'].forEach(function (sel) {
      var el = $(sel);
      if (el) el.innerHTML = opts || '<option value="">暂无报价单</option>';
    });
  }

  function renderPlanning() {
    fillQuoteSelects();
    var q = getActiveQuote();
    if (!q) {
      $('#dayList').innerHTML = '<div class="empty-state">请先新建报价</div>';
      $('#dayItemsTable').innerHTML = '';
      $('#calcPanel').innerHTML = '<div class="empty-state">暂无数据</div>';
      return;
    }
    if ($('#planName').getAttribute('data-qid') !== q.id || !$('#planName').value) {
      $('#planName').value = q.name || '';
      $('#planDestination').value = q.destination || '';
      $('#planStartDate').value = q.startDate || '';
      $('#planAdults').value = q.adults || 10;
      $('#planMarkup').value = q.markup || 1.15;
      $('#planChildren').value = q.children || 0;
      $('#planChildPrice').value = q.childPrice || 0;
      $('#planSingleDiff').value = q.singleRoomDiff || 0;
      $('#planSingleQty').value = q.singleRoomQty || 0;
      $('#planOtherIncome').value = q.otherIncome || 0;
      $('#planName').setAttribute('data-qid', q.id);
    }
    if (!getActiveDay(q) && q.days.length) S.activeDayId = q.days[0].id;
    renderDayList();
    renderDayDetail();
    renderCalcPanel();
  }

  function renderDayList() {
    var q = getActiveQuote();
    var el = $('#dayList');
    if (!q || !el) return;
    el.innerHTML = (q.days || []).map(function (d, i) {
      return '<button class="day-item' + (d.id === S.activeDayId ? ' active' : '') + '" data-day="' + d.id + '" type="button">' +
        '<div><div class="d-num">第 ' + (i + 1) + ' 天</div><div class="d-title">' + esc(d.title || '未命名') + '</div></div><span style="color:#94a3b8">›</span></button>';
    }).join('') || '<div class="empty-state">还没有行程，点击上方添加一天</div>';
  }

  function renderDayDetail() {
    var q = getActiveQuote();
    var day = getActiveDay(q);
    if (!day) {
      $('#dayItemsTable').innerHTML = '';
      $('#dayTitle').value = '';
      $('#dayNote').value = '';
      return;
    }
    var idx = q.days.indexOf(day) + 1;
    $('#dayDetailTitle').textContent = '第 ' + idx + ' 天';
    $('#dayTitle').value = day.title || '';
    $('#dayNote').value = day.note || '';
    var t = $('#dayItemsTable');
    var dayIdx = (q.days || []).findIndex(function (d) { return d.id === day.id; });
    t.innerHTML = '<thead><tr><th>项目</th><th>属性</th><th>数量来源</th><th class="num">成本单价</th><th class="num">对外单价</th><th class="num">数量</th><th class="num">单项毛利</th><th>操作</th></tr></thead><tbody>' +
      ((day.items || []).length ? day.items.map(function (it) {
        var c = Pricing.calcItem(it, q.adults, q.markup, q.days.length, { quote: q, dayIndex: dayIdx });
        var rateInfo = c.byDate ? '<div style="font-size:10px;color:#2563eb">📅 ' + esc(c.priceLabel || '阶段价') + (c.isWeekend ? ' · 周末' : '') + ' · ' + esc(c.priceDate) + '</div>' : '';
        return '<tr><td><strong>' + esc(it.name) + '</strong>' + (it.note ? '<div style="font-size:11px;color:#6b7280">' + esc(it.note) + '</div>' : '') + rateInfo + '</td>' +
          '<td>' + (Pricing.isVariable(it) ? '<span class="tag orange">变动</span>' : '<span class="tag green">固定</span>') + '</td>' +
          '<td><span class="tag">' + esc(Pricing.MODE_LABEL[c.mode] || '手工') + '</span></td>' +
          '<td class="num">' + Pricing.money(c.unitCost, 2) + (c.byDate ? '<div style="font-size:10px;color:#2563eb">按日期</div>' : '') + '</td><td class="num">' + Pricing.money(c.unitSale, 2) + '</td>' +
          '<td class="num"><strong>' + c.times + '</strong> ' + esc(it.unit || '') + (c.mode === 'manual' ? '' : '<div style="font-size:10px;color:#0f9d76">自动</div>') + '</td>' +
          '<td class="num' + (c.inverted ? ' inverted' : '') + '">' + Pricing.money(c.profit) + (c.inverted ? ' ⚠' : '') + '</td>' +
          '<td class="actions"><button data-item-edit="' + it.id + '" type="button">编辑</button><button class="del" data-item-del="' + it.id + '" type="button">删</button></td></tr>';
      }).join('') : '<tr class="empty"><td colspan="8">当日暂无项目，点击「从资源库添加」</td></tr>') + '</tbody>';
  }

  function renderCalcPanel() {
    var q = getActiveQuote();
    var el = $('#calcPanel');
    if (!q || !el) return;
    var st = Pricing.calcQuote(q);
    var sens = Pricing.sensitivity(q);
    var warnHtml = st.invertedCount ? '<div class="calc-alert">⚠ ' + st.invertedCount + ' 项售价低于成本，请核实后再对客</div>' : '';
    var rows = [
      ['固定成本', Pricing.money(st.fixedCost)],
      ['变动成本（按 ' + st.adults + ' 人）', Pricing.money(st.variableCost)],
      ['成本合计', Pricing.money(st.totalCost)],
      ['对外总营收', Pricing.money(st.totalRevenue)],
      ['预估毛利', Pricing.money(st.grossProfit)],
      ['毛利率', Pricing.pct(st.margin)],
      ['人均成本', Pricing.money(st.perPersonCost)],
      ['人均报价', Pricing.money(st.perPersonPrice)],
      ['补充营收（单房差/儿童/其他）', Pricing.money(st.extraRevenue)],
      ['倒挂项目', st.invertedCount + ' 项'],
      ['保本人次', st.breakEven + ' 人']
    ];
    el.innerHTML = warnHtml + rows.map(function (r, i) {
      return '<div class="calc-line"><span>' + esc(r[0]) + '</span><span style="' + (i === 4 ? 'color:#0f9d76' : '') + '">' + esc(r[1]) + '</span></div>';
    }).join('') +
      '<div class="calc-total"><div class="row"><span>团队总报价</span><span>' + Pricing.money(st.totalRevenue) + '</span></div>' +
      '<div class="row"><span>预计毛利</span><span>' + Pricing.money(st.grossProfit) + '</span></div>' +
      '<div class="row grand"><span>人均报价</span><span>' + Pricing.money(st.perPersonPrice) + '</span></div></div>' +
      '<div class="section-subhead"><strong>人数敏感性测算</strong></div>' +
      '<div class="calc-line" style="font-size:11px"><span>人数</span><span>成本 / 毛利 / 盈亏</span></div>' +
      sens.map(function (s) {
        return '<div class="calc-line" style="font-size:11px"><span>' + s.people + ' 人</span><span style="color:' + (s.loss ? '#dc2626' : '#0f9d76') + '">' + (s.loss ? '亏 ' : '') + Pricing.money(Math.abs(s.profit)) + '</span></div>';
      }).join('') +
      '<div class="calc-note">固定成本不随人数变化；变动成本按当前结构线性外推。保本人次用于判断最低成团人数。</div>';
  }

  function openPickerModal() {
    var q = getActiveQuote();
    var day = getActiveDay(q);
    if (!day) return;
    var dayIdx = (q.days || []).findIndex(function (d) { return d.id === day.id; });
    // 用户可能已改了出发日期但尚未点保存，以界面值为准
    var startDateInput = $('#planStartDate');
    if (startDateInput && startDateInput.value) q.startDate = startDateInput.value;
    var list = db.resources.map(function (r) {
      var rateTag = Array.isArray(r.ratePlans) && r.ratePlans.length ? '<span class="tag blue">📅 ' + r.ratePlans.length + ' 段</span>' : '';
      return '<tr><td><span class="tag">' + Store.RES_TYPE_LABEL[r.type] + '</span></td><td><strong>' + esc(r.name) + '</strong> ' + rateTag + '<div style="font-size:11px;color:#6b7280">' + esc(r.highlights || '') + '</div></td><td class="num">' + Pricing.money(r.cost) + '</td><td class="num">' + Pricing.money(r.sale) + '</td><td><button class="btn btn-primary btn-sm" data-pick="' + r.id + '" type="button">添加</button></td></tr>';
    }).join('');
    openModal('从资源库添加项目', '<p class="hint" style="margin-top:0">带 📅 标记的资源含多日期阶段价，添加后按入住日期自动取价。</p><div class="table-wrap"><table class="data-table"><thead><tr><th>类型</th><th>资源</th><th class="num">成本</th><th class="num">报价</th><th></th></tr></thead><tbody>' + list + '</tbody></table></div>', [{ label: '完成', cls: 'btn-ghost' }]);
    $$('#modalBody [data-pick]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var res = db.resources.filter(function (r) { return r.id === btn.dataset.pick; })[0];
        if (!res) return;
        day.items = day.items || [];
        day.items.push(makeItemFromResource(res, q, dayIdx));
        persist(); renderDayDetail(); renderCalcPanel();
        toast('已添加：' + res.name);
      });
    });
  }

  function makeItemFromResource(res, q, dayIndex) {
    var mode = res.mode || Store.defaultMode(res.type);
    var checkIn = dayIndex !== undefined ? Pricing.dateOfDay(q && q.startDate, dayIndex) : '';
    var hasPlans = Array.isArray(res.ratePlans) && res.ratePlans.length;
    var item = {
      id: Store.uid('item'), type: res.type, resourceId: res.id, name: res.name,
      cost: Pricing.num(res.cost), sale: Pricing.num(res.sale), qty: 1, mode: mode,
      unit: res.unit || '项', pricing: res.pricing === 'perPerson' ? 'perPerson' : 'fixed',
      note: mode === 'rooms' ? '按人数自动算房间数（2人/间）' : ''
    };
    if (hasPlans) {
      item.priceMode = 'byDate';
      item.ratePlans = res.ratePlans;
      item.seasonYear = res.seasonYear;
      item.checkIn = checkIn;
      item.note = '按入住日期自动匹配阶段价' + (checkIn ? '（' + checkIn + '）' : '');
    }
    return item;
  }

  function openItemModal(item) {
    var modeOpts = Object.keys(Pricing.MODE_LABEL).map(function (k) {
      return '<option value="' + k + '"' + (Pricing.normalizeMode(item) === k ? ' selected' : '') + '>' + Pricing.MODE_LABEL[k] + '</option>';
    }).join('');
    var hasPlans = item.priceMode === 'byDate' && Array.isArray(item.ratePlans) && item.ratePlans.length;
    var body =
      '<label class="field-label">项目名称<input type="text" id="iName" value="' + esc(item.name) + '"></label>' +
      '<div class="form-row two"><label>成本单价（元）<input type="number" id="iCost" min="0" step="0.01" value="' + esc(item.cost) + '"></label><label>对外单价（元）<input type="number" id="iSale" min="0" step="0.01" value="' + esc(item.sale) + '"></label></div>' +
      '<div class="form-row two"><label>数量来源<select id="iMode">' + modeOpts + '</select></label><label>数量 / 倍数<input type="number" id="iQty" min="0" step="1" value="' + esc(item.qty) + '"></label></div>' +
      '<p class="hint">按人数＝成团人数 × 倍数；按房间＝⌈人数÷2⌉ × 倍数；按天数＝行程天数 × 倍数；手工＝固定数量。改人数或天数后自动重算。</p>' +
      '<div class="form-row two"><label>单位<input type="text" id="iUnit" value="' + esc(item.unit || '') + '"></label><label>计价属性<select id="iPricing"><option value="fixed"' + (item.pricing !== 'perPerson' ? ' selected' : '') + '>固定成本</option><option value="perPerson"' + (item.pricing === 'perPerson' ? ' selected' : '') + '>变动成本</option></select></label></div>';
    if (hasPlans) {
      var opts = item.ratePlans.map(function (p) {
        var span = (p.spans && p.spans.length ? p.spans : [{ from: p.from, to: p.to }]).map(function (s) {
          return (s.from || '').slice(5).replace('-', '.') + '–' + (s.to || '').slice(5).replace('-', '.');
        }).join(' / ');
        var we = Pricing.num(p.weekendCost) > 0 ? '（平日 ' + Pricing.money(p.cost, 2) + ' / 周末 ' + Pricing.money(p.weekendCost, 2) + '）' : '';
        return '<option value="' + esc(p.from) + '"' + (item.checkIn && item.checkIn >= p.from && item.checkIn <= p.to ? ' selected' : '') + '>' + esc(p.label || span) + ' ' + esc(span) + we + '</option>';
      }).join('');
      body += '<div class="rate-plan-box"><div class="rp-title">📅 入住日期自动匹配阶段价（共 ' + item.ratePlans.length + ' 段）</div>' +
        '<label class="field-label">选择入住日期<select id="iCheckIn"><option value="">按行程开始日期自动推算</option>' + opts + '</select></label>' +
        '<label class="field-label">或指定具体日期<input type="date" id="iCheckInDate" value="' + esc(item.checkIn || '') + '"></label>' +
        '<p class="hint" style="margin:6px 0 0">选定后，系统按该日期命中对应阶段价（含平日/周末双价），上方成本/售价仅作参考。</p></div>';
    }
    body += '<label class="field-label">备注<input type="text" id="iNote" value="' + esc(item.note || '') + '"></label>';
    openModal('编辑行程项目', body, [
      { label: '取消', cls: 'btn-ghost' },
      {
        label: '保存', cls: 'btn-primary', onClick: function () {
          item.name = $('#iName').value.trim() || item.name;
          item.cost = Pricing.num($('#iCost').value);
          item.sale = Pricing.num($('#iSale').value);
          item.qty = Pricing.num($('#iQty').value) || 1;
          item.mode = $('#iMode').value;
          item.unit = $('#iUnit').value.trim();
          item.pricing = $('#iPricing').value;
          item.note = $('#iNote').value.trim();
          if (hasPlans) {
            var dateVal = $('#iCheckInDate').value.trim();
            var checkIn = dateVal || $('#iCheckIn').value;
            item.checkIn = checkIn;
          }
          persist(); renderDayDetail(); renderCalcPanel(); renderQuotePaper();
          toast('项目已更新');
        }
      }
    ]);
  }

  /* ---------- AI 方案 ---------- */
  function renderAI() { /* 表单值由用户输入保持，无需重置 */ }

  function aiParams() {
    return {
      destination: ($('#aiDest').value || '').trim(),
      days: Pricing.num($('#aiDays').value),
      budget: Pricing.num($('#aiBudget').value),
      style: $('#aiStyle').value,
      people: Pricing.num($('#aiPeople').value),
      extra: ($('#aiExtra').value || '').trim()
    };
  }

  function generatePlans() {
    var params = aiParams();
    if (!params.destination) { toast('请填写目的地', true); return; }
    if (params.days < 1) { toast('天数至少为 1', true); return; }
    var status = $('#aiStatus');
    status.textContent = '生成中…';
    status.className = 'badge warn';
    S.aiPlans = AIPlanner.generate(params, db.resources).map(function (p) { p.params = params; return p; });
    renderAIResults();
    status.textContent = '已生成 3 套';
    status.className = 'badge ok';

    if ($('#aiUseLLM').checked) {
      var cfg = db.settings;
      if (!cfg.apiBase || !cfg.apiKey || !cfg.model) {
        toast('未配置外部模型，已用内置引擎生成', true);
        return;
      }
      status.textContent = '模型润色中…';
      Promise.all(S.aiPlans.map(function (p) {
        return AIPlanner.polish(p, params, cfg).catch(function () { return p; });
      })).then(function () {
        renderAIResults();
        status.textContent = '已完成（含模型润色）';
        status.className = 'badge ok';
      });
    }
  }

  function renderAIResults() {
    var el = $('#aiResults');
    if (!el) return;
    if (!S.aiPlans.length) {
      el.innerHTML = '<div class="empty-state">填写左侧需求后点击「生成 3 套方案」</div>';
      return;
    }
    el.innerHTML = S.aiPlans.map(function (p, idx) {
      var outline = p.days.slice(0, 5).map(function (d) { return '<li>' + esc(d.title) + '</li>'; }).join('') +
        (p.days.length > 5 ? '<li>…… 共 ' + p.days.length + ' 天</li>' : '');
      var fitCls = p.budgetDiff > 0 && p.budgetDiff > p.params.budget * 0.12 ? 'warn' : 'ok';
      return '<div class="scheme"><div class="scheme-head"><strong>' + (idx + 1) + '. ' + esc(p.title) + '</strong><span class="badge ' + fitCls + '">' + esc(p.budgetFit) + '</span></div>' +
        '<div class="meta">' + esc(p.tagline) + ' · ' + p.days.length + ' 天 · ' + p.params.people + ' 人 · 成本 ' + Pricing.money(p.stats.totalCost) + '</div>' +
        '<ol>' + outline + '</ol>' +
        '<div class="scheme-foot"><span class="scheme-price">' + Pricing.money(p.stats.perPersonPrice) + ' <small style="font-size:11px;color:#6b7280">/ 人</small></span>' +
        '<button class="btn btn-primary btn-sm" data-adopt="' + p.id + '" type="button">采纳为报价单</button></div></div>';
    }).join('');
  }

  function adoptPlan(planId) {
    var p = S.aiPlans.filter(function (x) { return x.id === planId; })[0];
    if (!p) return;
    var q = {
      id: Store.uid('q'),
      name: p.params.destination + ' · ' + p.title,
      destination: p.params.destination,
      startDate: '',
      adults: p.params.people,
      children: 0, childPrice: 0, singleRoomDiff: 0, singleRoomQty: 0, otherIncome: 0,
      markup: p.markup,
      status: 'draft',
      days: Store.deepClone(p.days),
      createdAt: Store.todayISO(),
      updatedAt: Store.todayISO()
    };
    db.quotes.unshift(q);
    S.activeQuoteId = q.id;
    S.activeDayId = q.days.length ? q.days[0].id : '';
    persist();
    switchView('planning');
    toast('已采纳方案，可继续手动调整行程与价格');
  }

  /* ---------- 报价单 ---------- */
  function renderQuotes() {
    fillQuoteSelects();
    var q = getActiveQuote();
    $('#showCostToggle').checked = S.showCost;
    $('#showBrandToggle').checked = S.showBrand;
    $('#quoteSelect').value = S.activeQuoteId;
    renderQuotePaper(q);
  }

  function validUntilText() {
    var d = new Date();
    d.setDate(d.getDate() + (Number(db.settings.validDays) || 7));
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function renderQuotePaper(q) {
    var paper = $('#quotePaper');
    if (!paper) return;
    q = q || getActiveQuote();
    if (!q) { paper.innerHTML = '<div class="empty-state">暂无报价单，请先新建</div>'; return; }
    var st = Pricing.calcQuote(q);
    var set = db.settings;
    var html = '';

    if (S.showBrand) {
      html += '<div class="qp-head"><div class="qp-brand"><h1>' + esc(set.brand || '大东北旅行家') + '</h1><p>' + esc(set.slogan || '') + '</p></div>' +
        '<div class="qp-contact"><strong>' + esc(set.agent || '') + '</strong><br>电话：' + esc(set.phone || '') + '<br>制表日期：' + esc(Store.todayISO()) + '</div></div>';
    }

    html += '<div class="qp-title">旅 游 行 程 报 价 单</div>' +
      '<div class="qp-info">' +
      '<div><b>方案名称</b>' + esc(q.name) + '</div>' +
      '<div><b>目的地</b>' + esc(q.destination) + '</div>' +
      '<div><b>出发日期</b>' + esc(q.startDate || '待定') + '</div>' +
      '<div><b>行程天数</b>' + q.days.length + ' 天</div>' +
      '<div><b>成团人数</b>' + q.adults + ' 人</div>' +
      '<div><b>报价有效期</b>至 ' + validUntilText() + '</div>' +
      '<div><b>币种</b>' + esc(set.currency || 'CNY') + '</div>' +
      '<div><b>报价状态</b>' + (q.status === 'confirmed' ? '已确认' : '草稿') + '</div>' +
      '</div>';

    html += '<div class="qp-section-title">行 程 安 排</div>';
    q.days.forEach(function (d, i) {
      html += '<div class="qp-day"><div class="qp-day-title"><span>第 ' + (i + 1) + ' 天 · ' + esc(d.title || '') + '</span><span>' + esc(d.note || '') + '</span></div><ul>';
      (d.items || []).forEach(function (it) {
        html += '<li>' + esc(it.name) + (it.qty && it.qty !== 1 ? '（' + it.qty + esc(it.unit || '') + '）' : '') + '</li>';
      });
      html += '</ul></div>';
    });

    html += '<div class="qp-section-title">报 价 总 览</div>' +
      '<div class="qp-price-box">' +
      '<div class="qp-price-card"><div class="lbl">成人价（元/人）</div><div class="val">' + Pricing.money(st.perPersonPrice) + '</div></div>' +
      '<div class="qp-price-card"><div class="lbl">儿童价</div><div class="val" style="font-size:15px">' +
      (Pricing.num(q.children) > 0 && Pricing.num(q.childPrice) > 0 ? Pricing.money(q.childPrice) + '/人' : '另议') + '</div></div>' +
      '<div class="qp-price-card"><div class="lbl">成团人数</div><div class="val">' + q.adults + ' 成人' +
      (Pricing.num(q.children) > 0 ? ' / ' + q.children + ' 儿童' : '') + '</div></div>' +
      '<div class="qp-price-card"><div class="lbl">团队总报价</div><div class="val">' + Pricing.money(st.totalRevenue) + '</div></div>' +
      '</div>';

    if (st.extraRevenue > 0) {
      var extraParts = [];
      if (Pricing.num(q.singleRoomDiff) > 0 && Pricing.num(q.singleRoomQty) > 0) extraParts.push('单房差 ' + Pricing.money(q.singleRoomDiff) + '/间 × ' + q.singleRoomQty + ' 间');
      if (Pricing.num(q.childPrice) > 0 && Pricing.num(q.children) > 0) extraParts.push('儿童价 ' + Pricing.money(q.childPrice) + '/人 × ' + q.children + ' 人');
      if (Pricing.num(q.otherIncome) > 0) extraParts.push('其他收入 ' + Pricing.money(q.otherIncome));
      html += '<div class="qp-extra"><b>补充营收</b>' + esc(extraParts.join(' · ')) + '，合计 ' + Pricing.money(st.extraRevenue) + '</div>';
    }

    var included = [];
    q.days.forEach(function (d) {
      (d.items || []).forEach(function (it) {
        if (included.indexOf(it.name) < 0) included.push(it.name);
      });
    });
    var hasSingle = Pricing.num(q.singleRoomDiff) > 0 && Pricing.num(q.singleRoomQty) > 0;
    if (hasSingle) included.push('单房差（' + Pricing.money(q.singleRoomDiff) + '/间）');
    if (Pricing.num(q.otherIncome) > 0) included.push('其他约定费用');
    var notIncluded = ['往返大交通（机票/火车票）及个人消费'];
    notIncluded.push(hasSingle ? '行程外自选项目' : '单房差、行程外自选项目');
    notIncluded.push('因不可抗力产生的额外费用');
    html += '<div class="qp-section-title">费 用 包 含</div><ul style="font-size:12px;columns:2;column-gap:24px;padding-left:20px;margin:8px 0">' +
      (included.length ? included.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') : '<li>详见行程安排</li>') + '</ul>' +
      '<div class="qp-section-title">费 用 不 含</div><ul style="font-size:12px;padding-left:20px;margin:8px 0">' +
      notIncluded.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>';

    if (S.showCost) {
      html += '<div class="internal-only"><div class="qp-section-title">内 部 核 算 明 细（请勿外发）</div>' +
        '<table class="qp-cost-table"><thead><tr><th>天数</th><th>项目</th><th>属性</th><th class="num">成本</th><th class="num">报价</th><th class="num">毛利</th></tr></thead><tbody>';
      q.days.forEach(function (d, i) {
        (d.items || []).forEach(function (it) {
          var c = Pricing.calcItem(it, q.adults, q.markup, q.days.length, { quote: q, dayIndex: i });
          var rateTag = c.byDate ? '<div style="font-size:10px;color:#2563eb">📅 ' + esc(c.priceLabel || '阶段价') + ' · ' + esc(c.priceDate) + (c.isWeekend ? ' · 周末' : '') + '</div>' : '';
          html += '<tr><td>D' + (i + 1) + '</td><td>' + esc(it.name) + rateTag + '</td><td>' + (Pricing.isVariable(it) ? '变动' : '固定') + '</td><td class="num">' + Pricing.money(c.cost) + '</td><td class="num">' + Pricing.money(c.revenue) + '</td><td class="num">' + Pricing.money(c.revenue - c.cost) + (c.inverted ? ' ⚠' : '') + '</td></tr>';
        });
      });
      if (st.extraRevenue > 0) {
        html += '<tr><td>补充</td><td>单房差 / 儿童价 / 其他收入</td><td>营收</td><td class="num">¥0</td><td class="num">' + Pricing.money(st.extraRevenue) + '</td><td class="num">' + Pricing.money(st.extraRevenue) + '</td></tr>';
      }
      html += '</tbody><tfoot><tr><th colspan="3">合计</th><th class="num">' + Pricing.money(st.totalCost) + '</th><th class="num">' + Pricing.money(st.totalRevenue) + '</th><th class="num">' + Pricing.money(st.grossProfit) + '</th></tr></tfoot></table>' +
        '<div style="font-size:11px;color:#6b7280;margin-top:6px">固定成本 ' + Pricing.money(st.fixedCost) + ' · 变动成本 ' + Pricing.money(st.variableCost) + ' · 毛利率 ' + Pricing.pct(st.margin) + ' · 保本人次 ' + st.breakEven + ' 人</div></div>';
    }

    html += '<div class="qp-note"><strong>温馨提示：</strong>本报价按约定成团人数核算，人数不足需重新核价；行程、酒店及用车以最终确认件为准；' +
      '如遇政策性调价或不可抗力，价格另行协商。签证、保险及安全信息请以官方发布为准。<br>' +
      '<strong>报价有效期：</strong>至 ' + validUntilText() + '。</div>' +
      '<div class="qp-foot"><div>客户确认签字：____________________</div><div>定制师：' + esc(set.agent || '') + '　' + esc(set.phone || '') + '</div></div>' +
      (S.showBrand ? '<div class="qp-brand-footer">' + esc(set.brand || '大东北旅行家') + ' · ' + esc(set.slogan || '') + '</div>' : '');

    paper.innerHTML = html;
  }

  /* ---------- 设置 ---------- */
  function renderSettings() {
    var s = db.settings;
    $('#setBrand').value = s.brand || '';
    $('#setAgent').value = s.agent || '';
    $('#setPhone').value = s.phone || '';
    $('#setSlogan').value = s.slogan || '';
    $('#setValidDays').value = s.validDays || 7;
    $('#setCurrency').value = s.currency || 'CNY';
    $('#setRate').value = s.rate || 7.15;
    $('#setApiBase').value = s.apiBase || '';
    $('#setApiKey').value = s.apiKey || '';
    $('#setModel').value = s.model || '';
    $('#brandName').textContent = s.brand || '大东北旅行家';
  }

  function pickFile(callback) {
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.addEventListener('change', function () {
      var f = input.files && input.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        try { callback(JSON.parse(reader.result)); }
        catch (e) { toast('文件解析失败：' + e.message, true); }
      };
      reader.readAsText(f);
    });
    input.click();
  }

  /* ---------- 事件绑定 ---------- */
  function bindEvents() {
    /** 人数/补充营收等表单变更后即时重算，不必先点保存 */
    function applyPlanMeta(silent) {
      var q = getActiveQuote();
      if (!q) return;
      q.adults = Math.max(1, Pricing.num($('#planAdults').value) || 1);
      q.markup = Math.max(1, Pricing.num($('#planMarkup').value) || 1);
      q.children = Math.max(0, Pricing.num($('#planChildren').value));
      q.childPrice = Math.max(0, Pricing.num($('#planChildPrice').value));
      q.singleRoomDiff = Math.max(0, Pricing.num($('#planSingleDiff').value));
      q.singleRoomQty = Math.max(0, Pricing.num($('#planSingleQty').value));
      q.otherIncome = Math.max(0, Pricing.num($('#planOtherIncome').value));
      q.updatedAt = Store.todayISO();
      persist(); renderDayDetail(); renderCalcPanel(); renderQuotePaper(); renderDashboard();
      if (!silent) toast('行程与价格已保存');
    }

    $$('.nav-item').forEach(function (b) { b.addEventListener('click', function () { switchView(b.dataset.view); }); });
    $$('[data-goto]').forEach(function (b) { b.addEventListener('click', function () { switchView(b.dataset.goto); }); });
    $('#modalClose').addEventListener('click', closeModal);
    $('#modalBackdrop').addEventListener('click', function (e) { if (e.target === this) closeModal(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModal(); });

    $('#btnHelp').addEventListener('click', function () {
      openModal('使用指引 · 4 步上手', '<ol style="padding-left:20px;line-height:2;font-size:13px">' +
        '<li><strong>资源库</strong>：手动录入，或点「导入」上传 Excel / CSV / Word / PDF。酒店报价单的「房型 × 日期阶段」矩阵会自动识别，平日/周末双价、春节/圣诞等节日价完整保留。列表支持勾选批量管理：全选当前结果、取消全选、删除所选（部分删除）与全部删除。</li>' +
        '<li><strong>日程卡</strong>：新建报价 → 填写出发日期 → 添加天数 → 从资源库添加项目 → 右侧实时看成本、毛利与保本人次。带 📅 的酒店按入住日期自动匹配阶段价，项目可设「数量来源」，改人数/天数后数量自动带出。</li>' +
        '<li><strong>补充营收</strong>：儿童价、单房差、其他收入单独填写，自动并入总报价；单项售价低于成本会标红预警。</li>' +
        '<li><strong>AI 方案</strong>：输入目的地/天数/预算/偏好，生成 3 套草案，采纳后可继续手动改。</li>' +
        '<li><strong>报价单</strong>：默认隐藏内部成本，打印存 PDF 或导出长图；定期在设置中导出备份。</li></ol>' +
        '<p class="hint">重要：AI 生成仅为草案，供应商价格与余位必须人工核实后再对客报价。</p>', [{ label: '知道了', cls: 'btn-primary' }]);
    });
    $('#btnQuickExport').addEventListener('click', function () { switchView('quotes'); });
    $('#btnNewQuote').addEventListener('click', function () {
      var q = {
        id: Store.uid('q'), name: '新报价方案', destination: '', startDate: '', adults: 10, children: 0,
        childPrice: 0, singleRoomDiff: 0, singleRoomQty: 0, otherIncome: 0,
        markup: 1.15, status: 'draft', days: [], createdAt: Store.todayISO(), updatedAt: Store.todayISO()
      };
      q.days.push({ id: Store.uid('day'), title: '第 1 天', note: '', items: [] });
      db.quotes.unshift(q);
      S.activeQuoteId = q.id; S.activeDayId = q.days[0].id;
      persist(); switchView('planning');
      $('#planName').value = ''; $('#planDestination').value = '';
      toast('已新建报价，请填写方案信息');
    });

    // 资源库
    $('#resTabs').addEventListener('click', function (e) {
      var b = e.target.closest('[data-type]');
      if (!b) return;
      S.resFilter = b.dataset.type;
      $$('#resTabs .tab').forEach(function (t) { t.classList.toggle('active', t === b); });
      renderResources();
    });
    $('#resSearch').addEventListener('input', function () { S.resQuery = this.value; renderResources(); });
    $('#btnAddRes').addEventListener('click', function () { openResourceModal(null); });
    $('#resTable').addEventListener('click', function (e) {
      var ed = e.target.closest('[data-res-edit]');
      var dl = e.target.closest('[data-res-del]');
      if (ed) {
        openResourceModal(db.resources.filter(function (r) { return r.id === ed.dataset.resEdit; })[0]);
      } else if (dl) {
        var r = db.resources.filter(function (x) { return x.id === dl.dataset.resDel; })[0];
        if (!r) return;
        openModal('删除资源', '<p>确认删除「' + esc(r.name) + '」？已引用该资源的行程项目不会被删除，但名称与价格会保留原值。</p>', [
          { label: '取消', cls: 'btn-ghost' },
          { label: '确认删除', cls: 'btn-danger-ghost', onClick: function () {
            db.resources = db.resources.filter(function (x) { return x.id !== r.id; });
            persist(); renderResources(); toast('资源已删除');
          } }
        ]);
      }
    });
    $('#resTable').addEventListener('change', function (e) {
      var head = e.target.closest('#resSelectAll');
      if (head) {
        setResourcesSelected(visibleResources(), head.checked);
        renderResources();
        return;
      }
      var row = e.target.closest('[data-res-check]');
      if (!row) return;
      setResourcesSelected([{ id: row.dataset.resCheck }], row.checked);
      renderResources();
    });
    $('#btnResSelectAll').addEventListener('click', function () {
      var list = visibleResources();
      if (!list.length) { toast('当前结果为空，没有可全选的资源', true); return; }
      setResourcesSelected(list, true);
      renderResources();
      toast('已全选当前结果 ' + list.length + ' 项');
    });
    $('#btnResDeselectAll').addEventListener('click', function () {
      clearResourceSelection();
      renderResources();
      toast('已取消全选');
    });
    $('#btnResDeleteSelected').addEventListener('click', function () {
      var ids = selectedResourceIds();
      if (!ids.length) { toast('请先勾选要删除的资源', true); return; }
      var picked = selectedResourcesByIds(ids);
      var preview = picked.slice(0, 8).map(function (r) { return '· ' + esc(r.name); }).join('<br>');
      if (picked.length > 8) preview += '<br>· 等共 ' + picked.length + ' 项';
      var refs = countResourceReferences(ids);
      openModal('部分删除：删除所选资源',
        '<p>确认删除以下 <strong>' + picked.length + '</strong> 项资源？</p>' +
        '<div class="delete-preview">' + preview + '</div>' +
        '<p class="hint">' + (refs ? '其中 ' + refs + ' 处行程项目引用了这些资源；引用不会被删除，名称与价格会保留原值。' : '当前没有行程项目引用这些资源。') + '删除后无法撤销。</p>', [
          { label: '取消', cls: 'btn-ghost' },
          { label: '先导出备份', cls: 'btn-ghost', onClick: function () { exportResources(); return false; } },
          { label: '确认删除 ' + picked.length + ' 项', cls: 'btn-danger-ghost', onClick: function () {
            db.resources = db.resources.filter(function (r) { return ids.indexOf(r.id) < 0; });
            clearResourceSelection();
            persist(); renderResources();
            toast('已删除 ' + picked.length + ' 项资源');
          } }
        ]);
    });
    $('#btnResDeleteAll').addEventListener('click', function () {
      var ids = db.resources.map(function (r) { return r.id; });
      if (!ids.length) { toast('资源库已经是空的', true); return; }
      var refs = countResourceReferences(ids);
      openModal('全部删除：清空资源库',
        '<p><strong>警告：</strong>这将删除资源库中的全部 <strong>' + ids.length + '</strong> 项资源，且无法撤销。</p>' +
        '<p class="hint">' + (refs ? '当前有 ' + refs + ' 处行程项目引用了资源库条目；引用不会被删除，名称与价格会保留原值。' : '当前没有行程项目引用资源库条目。') + '建议先导出备份。</p>', [
          { label: '取消', cls: 'btn-ghost' },
          { label: '先导出备份', cls: 'btn-ghost', onClick: function () { exportResources(); return false; } },
          { label: '确认清空全部', cls: 'btn-danger-ghost', onClick: function () {
            db.resources = [];
            clearResourceSelection();
            persist(); renderResources();
            toast('资源库已清空，共删除 ' + ids.length + ' 项');
          } }
        ]);
    });
    $('#btnExportRes').addEventListener('click', exportResources);
    $('#btnImportRes').addEventListener('click', openImportWizard);

    // 日程卡
    $('#planQuoteSelect').addEventListener('change', function () {
      S.activeQuoteId = this.value;
      var q = getActiveQuote();
      S.activeDayId = q && q.days.length ? q.days[0].id : '';
      $('#planName').value = '';
      persist(); renderPlanning();
    });
    $('#btnSavePlan').addEventListener('click', function () {
      var q = getActiveQuote();
      if (!q) return;
      q.name = $('#planName').value.trim() || q.name;
      q.destination = $('#planDestination').value.trim();
      q.startDate = $('#planStartDate').value;
      applyPlanMeta(false);
      fillQuoteSelects();
    });
    ['#planAdults', '#planMarkup', '#planChildren', '#planChildPrice', '#planSingleDiff', '#planSingleQty', '#planOtherIncome'].forEach(function (sel) {
      $(sel).addEventListener('change', function () { applyPlanMeta(true); });
    });
    $('#btnAddDay').addEventListener('click', function () {
      var q = getActiveQuote();
      if (!q) return;
      var d = { id: Store.uid('day'), title: '第 ' + (q.days.length + 1) + ' 天', note: '', items: [] };
      q.days.push(d); S.activeDayId = d.id;
      persist(); renderDayList(); renderDayDetail(); renderCalcPanel();
    });
    $('#btnDelDay').addEventListener('click', function () {
      var q = getActiveQuote(); var day = getActiveDay(q);
      if (!q || !day) return;
      openModal('删除行程日', '<p>确认删除该天及其全部项目？</p>', [
        { label: '取消', cls: 'btn-ghost' },
        { label: '确认删除', cls: 'btn-danger-ghost', onClick: function () {
          q.days = q.days.filter(function (d) { return d.id !== day.id; });
          S.activeDayId = q.days.length ? q.days[0].id : '';
          persist(); renderPlanning();
        } }
      ]);
    });
    $('#dayList').addEventListener('click', function (e) {
      var b = e.target.closest('[data-day]');
      if (!b) return;
      S.activeDayId = b.dataset.day;
      persist(); renderDayList(); renderDayDetail();
    });
    $('#dayTitle').addEventListener('change', function () {
      var d = getActiveDay(getActiveQuote());
      if (!d) return;
      d.title = this.value.trim(); persist(); renderDayList(); renderQuotePaper();
    });
    $('#dayNote').addEventListener('change', function () {
      var d = getActiveDay(getActiveQuote());
      if (!d) return;
      d.note = this.value.trim(); persist(); renderQuotePaper();
    });
    $('#btnPickResource').addEventListener('click', openPickerModal);
    $('#dayItemsTable').addEventListener('click', function (e) {
      var q = getActiveQuote(); var day = getActiveDay(q);
      if (!day) return;
      var ed = e.target.closest('[data-item-edit]');
      var dl = e.target.closest('[data-item-del]');
      if (ed) {
        var item = (day.items || []).filter(function (i) { return i.id === ed.dataset.itemEdit; })[0];
        if (item) openItemModal(item);
      } else if (dl) {
        day.items = (day.items || []).filter(function (i) { return i.id !== dl.dataset.itemDel; });
        persist(); renderDayDetail(); renderCalcPanel(); renderQuotePaper();
      }
    });

    // AI
    $('#btnGenerate').addEventListener('click', generatePlans);
    $('#aiResults').addEventListener('click', function (e) {
      var b = e.target.closest('[data-adopt]');
      if (b) adoptPlan(b.dataset.adopt);
    });

    // 报价单
    $('#quoteSelect').addEventListener('change', function () {
      S.activeQuoteId = this.value;
      var q = getActiveQuote();
      S.activeDayId = q && q.days.length ? q.days[0].id : '';
      persist(); renderQuotes();
    });
    $('#showCostToggle').addEventListener('change', function () { S.showCost = this.checked; renderQuotePaper(); });
    $('#showBrandToggle').addEventListener('change', function () { S.showBrand = this.checked; renderQuotePaper(); });
    $('#btnPrintQuote').addEventListener('click', function () { renderQuotePaper(); global.print(); });
    $('#btnExportLong').addEventListener('click', function () {
      var paper = $('#quotePaper');
      if (!paper || !paper.querySelector('.qp-title')) { toast('请先生成报价单', true); return; }
      var q = getActiveQuote();
      Exporter.exportLongImage(paper, (q.name || '报价单') + '-长图.png', function (m) { toast(m); })
        .then(function () { toast('长图已导出'); })
        .catch(function (e) { toast(e.message || '导出失败', true); });
    });
    $('#btnCopyLink').addEventListener('click', function () {
      var q = getActiveQuote();
      if (!q) return;
      Exporter.copyText(Exporter.shareText(q, db.settings, Pricing.calcQuote(q)))
        .then(function () { toast('分享文案已复制，可直接发给客户'); })
        .catch(function () { toast('复制失败，请手动选择文本', true); });
    });
    $('#btnDelQuote').addEventListener('click', function () {
      var q = getActiveQuote();
      if (!q) return;
      openModal('删除报价单', '<p>确认删除「' + esc(q.name) + '」？此操作不可撤销。</p>', [
        { label: '取消', cls: 'btn-ghost' },
        { label: '确认删除', cls: 'btn-danger-ghost', onClick: function () {
          db.quotes = db.quotes.filter(function (x) { return x.id !== q.id; });
          S.activeQuoteId = db.quotes.length ? db.quotes[0].id : '';
          persist(); renderQuotes(); renderDashboard(); toast('报价单已删除');
        } }
      ]);
    });

    // 设置
    $('#btnSaveBrand').addEventListener('click', function () {
      db.settings.brand = $('#setBrand').value.trim() || '大东北旅行家';
      db.settings.agent = $('#setAgent').value.trim();
      db.settings.phone = $('#setPhone').value.trim();
      db.settings.slogan = $('#setSlogan').value.trim();
      db.settings.validDays = Math.max(1, Pricing.num($('#setValidDays').value) || 7);
      persist(); $('#brandName').textContent = db.settings.brand;
      toast('品牌信息已保存');
    });
    $('#btnSaveRate').addEventListener('click', function () {
      db.settings.currency = $('#setCurrency').value;
      db.settings.rate = Math.max(0, Pricing.num($('#setRate').value));
      persist(); toast('汇率设置已保存');
    });
    $('#btnSaveAI').addEventListener('click', function () {
      db.settings.apiBase = $('#setApiBase').value.trim();
      db.settings.apiKey = $('#setApiKey').value.trim();
      db.settings.model = $('#setModel').value.trim();
      persist(); toast('AI 配置已保存到本机浏览器');
    });
    $('#btnBackup').addEventListener('click', function () {
      Exporter.downloadJSON(db, '大东北旅行家-数据备份-' + Store.todayISO() + '.json');
      toast('完整数据已导出');
    });
    $('#btnRestore').addEventListener('click', function () {
      pickFile(function (data) {
        try {
          Store.replaceAll(data);
          db = Store.load();
          S.activeQuoteId = db.quotes.length ? db.quotes[0].id : '';
          persist(); renderSettings(); renderDashboard(); renderQuotes();
          toast('数据已恢复');
        } catch (e) { toast('恢复失败：' + e.message, true); }
      });
    });
    $('#btnClearAll').addEventListener('click', function () {
      openModal('清空全部数据', '<p><strong>警告：</strong>这将删除全部资源库与报价单，且无法撤销。请先导出备份。确认继续？</p>', [
        { label: '取消', cls: 'btn-ghost' },
        { label: '确认清空', cls: 'btn-danger-ghost', onClick: function () {
          db.resources = []; db.quotes = [];
          S.activeQuoteId = ''; S.activeDayId = '';
          persist(); renderSettings(); renderDashboard(); renderQuotes();
          toast('已清空全部数据，可开始录入真实资源');
        } }
      ]);
    });
    $('#btnReset').addEventListener('click', function () {
      openModal('恢复示例数据', '<p>这会清空当前所有资源与报价，恢复为初始示例数据。建议先导出备份。确认继续？</p>', [
        { label: '取消', cls: 'btn-ghost' },
        { label: '确认恢复', cls: 'btn-danger-ghost', onClick: function () {
          Store.reset(); db = Store.load();
          S.activeQuoteId = db.quotes[0].id; S.activeDayId = db.quotes[0].days[0].id;
          persist(); renderSettings(); renderDashboard(); renderQuotes(); toast('已恢复示例数据');
        } }
      ]);
    });
  }

  function init() {
    bindEvents();
    var q = getActiveQuote();
    if (q && !q.days.some(function (d) { return d.id === S.activeDayId; })) {
      S.activeDayId = q.days.length ? q.days[0].id : '';
    }
    $('#brandName').textContent = db.settings.brand || '大东北旅行家';
    switchView('dashboard');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
