/* importer.js — 资源库文件导入：Excel / CSV / Word / PDF 浏览器端解析与智能字段识别 */
(function (global) {
  'use strict';

  var TYPE_LABELS = { hotel: '酒店', ticket: '门票', car: '用车', meal: '餐饮', guide: '导游/服务', other: '其他' };

  /* 中英文表头别名，用于自动匹配列 */
  var ALIASES = {
    name: ['名称', '资源名称', '项目', '项目名称', '酒店名称', '景区', '景点', '产品', '品名', 'name', 'title', 'item', 'resource'],
    type: ['类型', '类别', '分类', '资源类型', 'category', 'type'],
    cost: ['成本', '成本价', '底价', '进价', '采购价', '结算价', '成本单价', 'cost', 'purchase', 'net', 'buy'],
    sale: ['售价', '报价', '对外报价', '销售价', '门市价', '价格', '单价', 'sale', 'price', 'sell', 'quote'],
    city: ['城市', '目的地', '地区', '所在城市', '地点', 'city', 'location', 'destination'],
    unit: ['单位', '计价单位', 'unit'],
    pricing: ['计价属性', '属性', '成本属性', '固定', '变动', 'pricing'],
    mode: ['数量来源', '来源', 'mode'],
    highlights: ['亮点', '说明', '备注', '描述', '特色', '包含', 'highlights', 'remark', 'description', 'note', 'memo'],
    tags: ['标签', 'tags']
  };

  var TYPE_KEYWORDS = [
    { type: 'hotel', re: /酒店|宾馆|民宿|客栈|度假|房间|客房|住宿|hotel|inn|resort/i },
    { type: 'ticket', re: /门票|景区|景点|乐园|大世界|冰雪|雪乡|滑雪|观光|游览|演出|博物馆|展览|ticket|attraction/i },
    { type: 'car', re: /用车|包车|大巴|商务车|车辆|接送|司机|car|bus|vehicle|transport/i },
    { type: 'meal', re: /餐|餐饮|围餐|宴|美食|meal|dining|food/i },
    { type: 'guide', re: /导游|讲解|领队|guide/i },
    { type: 'other', re: /保险|签证|杂费|insurance|other/i }
  ];

  function clean(v) { return String(v == null ? '' : v).trim(); }

  function num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    var s = String(v == null ? '' : v).replace(/[¥￥,\s元]/g, '');
    var m = s.match(/-?\d+(\.\d+)?/);
    return m ? parseFloat(m[0]) : 0;
  }

  function guessType(text) {
    var s = String(text || '');
    for (var i = 0; i < TYPE_KEYWORDS.length; i++) {
      if (TYPE_KEYWORDS[i].re.test(s)) return TYPE_KEYWORDS[i].type;
    }
    return 'other';
  }

  function norm(s) {
    return String(s == null ? '' : s).replace(/[\s\u3000_\-()（）:：]/g, '').toLowerCase();
  }

  function matchField(header) {
    var h = norm(header);
    var keys = Object.keys(ALIASES);
    for (var i = 0; i < keys.length; i++) {
      for (var j = 0; j < ALIASES[keys[i]].length; j++) {
        if (h.indexOf(norm(ALIASES[keys[i]][j])) >= 0) return keys[i];
      }
    }
    return '';
  }

  function defaultMode(type, pricing) {
    if (global.Store && global.Store.defaultMode) return global.Store.defaultMode(type, pricing);
    if (type === 'hotel') return 'rooms';
    if (type === 'ticket' || type === 'meal' || type === 'other') return 'pax';
    return 'manual';
  }

  /**
   * 识别「房型 × 日期阶段」价格矩阵（酒店供应商报价单的典型结构）。
   * 表头的多个日期列由 Season 解析，每个房型生成一条带 ratePlans 的资源。
   * 返回 null 表示不是阶段价矩阵，交由普通表格解析。
   */
  function fromRateMatrix(matrix, ctx) {
    if (!global.Season) return null;
    var S = global.Season;
    ctx = ctx || {};
    var seasonYear = num(ctx.seasonYear) || S.guessSeasonYear(ctx.title || '');
    var rows = (matrix || []).filter(function (r) {
      return Array.isArray(r) && r.some(function (c) { return clean(c) !== ''; });
    });
    if (rows.length < 2) return null;

    // 在前 4 行中找日期阶段最多的一行作为表头
    var headerIdx = -1, headerInfo = null, best = 1;
    for (var i = 0; i < Math.min(rows.length, 4); i++) {
      var parsed = rows[i].map(function (h) { return S.parseRange(clean(h), seasonYear); });
      var cnt = parsed.filter(Boolean).length;
      if (cnt > best) { best = cnt; headerIdx = i; headerInfo = parsed; }
    }
    if (headerIdx < 0 || best < 2) return null;

    var header = rows[headerIdx].map(clean);
    var nextClean = rows[headerIdx + 1] ? rows[headerIdx + 1].map(clean) : [];
    // 双行表头：第一行是日期段，第二行把每段拆成「平日 / 周末」两列（合并单元格常见于 Word 报价单）
    var dual = nextClean.some(function (x) { return /^平日$/.test(x); }) &&
               nextClean.some(function (x) { return /^周末$/.test(x); }) &&
               nextClean.length >= header.length;

    var nameCol = 0, qtyCol = -1, bedCol = -1, noteCol = -1;
    header.forEach(function (h, j) {
      if (headerInfo[j]) return;
      if (/数量|房间数|间数|qty/i.test(h)) qtyCol = j;
      else if (/床|规格|bed/i.test(h)) bedCol = j;
      else if (/备注|说明|note|remark/i.test(h)) noteCol = j;
      if (/^(房\s*型|房类|房间类型|项目名称|产品|品名|类型)/.test(h)) nameCol = j;
    });

    // slots: {info, label, weekdayOnly, weekendOnly, col}
    var slots = [];
    if (dual) {
      var dateCols = [];
      headerInfo.forEach(function (p, j) { if (p && j !== nameCol) dateCols.push({ p: p, j: j }); });
      var col = 1;
      dateCols.forEach(function (dc) {
        slots.push({ info: dc.p, label: dc.p.label + ' 平日', weekdayOnly: true, weekendOnly: false, col: col });
        slots.push({ info: dc.p, label: dc.p.label + ' 周末', weekdayOnly: false, weekendOnly: true, col: col + 1 });
        col += 2;
      });
      for (; col < nextClean.length; col++) {
        var t = nextClean[col];
        if (!t) continue;
        var pr = S.parseRange(t, seasonYear);
        if (pr) slots.push({ info: pr, label: pr.label, weekdayOnly: false, weekendOnly: false, col: col });
      }
      noteCol = nextClean.length - 1;
      rows = rows.slice(0, headerIdx + 1).concat(rows.slice(headerIdx + 2));
    } else {
      headerInfo.forEach(function (p, j) {
        if (!p) return;
        var cellHead = header[j] || '';
        slots.push({
          info: p, label: p.label,
          weekdayOnly: /平日|weekday/i.test(cellHead) && !/平日\s*\/\s*周末/.test(cellHead),
          weekendOnly: /周末|weekend/i.test(cellHead) && !/平日\s*\/\s*周末/.test(cellHead),
          col: j
        });
      });
      if (noteCol < 0 && header.length && header[header.length - 1] === '') noteCol = header.length - 1;
    }

    var out = [], groupPrefix = '';
    for (var r = headerIdx + 1; r < rows.length; r++) {
      var row = rows[r];
      var name = clean(row[nameCol]);
      if (!name) continue;
      if (/^(合计|总计|小计|共计|备注|说明|序号|以上|以下)/.test(name)) continue;

      var stages = [], anyPrice = false;
      slots.forEach(function (sl) {
        var pv = S.parsePrice(row[sl.col]);
        stages.push({
          id: 'rp-' + sl.col, label: sl.label, from: sl.info.from, to: sl.info.to, spans: sl.info.spans,
          weekendHint: sl.info.weekendHint, weekdayOnly: sl.weekdayOnly, weekendOnly: sl.weekendOnly,
          cost: pv.weekday, sale: Math.round(pv.weekday * 1.15 * 100) / 100,
          weekendCost: pv.weekend, weekendSale: Math.round(pv.weekend * 1.15 * 100) / 100
        });
        if (pv.weekday > 0 || pv.weekend > 0) anyPrice = true;
      });

      // 分组标题行（如「裸房价格」「套餐产品价格」）无价格，作为后续房型前缀
      if (!anyPrice) {
        if (name.length <= 60 && /价格|套餐|产品|裸房|房型/.test(name)) {
          groupPrefix = name.replace(/价格.*$/, '').trim();
        }
        continue;
      }

      // 合并分开的「平日列 + 周末列」为同一阶段
      for (var k = 0; k < stages.length; k++) {
        if (!stages[k].weekendOnly) continue;
        for (var m = k - 1; m >= 0; m--) {
          if (stages[m].weekdayOnly && stages[m].from === stages[k].from && stages[m].to === stages[k].to) {
            stages[m].weekendCost = stages[k].cost;
            stages[m].weekendSale = stages[k].sale;
            stages.splice(k, 1); k--; break;
          }
        }
      }

      var base = null;
      for (var si = 0; si < stages.length; si++) { if (stages[si].cost > 0) { base = stages[si]; break; } }
      if (!base) base = stages[0] || { cost: 0, sale: 0 };
      var qtyRaw = qtyCol >= 0 ? clean(row[qtyCol]) : '';
      var bedRaw = bedCol >= 0 ? clean(row[bedCol]) : '';
      var prefix = ctx.hotelName ? ctx.hotelName + ' · ' : (groupPrefix ? groupPrefix + ' · ' : '');
      out.push({
        name: prefix + name, type: 'hotel',
        cost: base.cost, sale: Math.max(base.sale, Math.round(base.cost * 1.15 * 100) / 100),
        city: ctx.city || '', unit: '间夜', pricing: 'fixed', mode: 'rooms',
        priceMode: 'byDate', ratePlans: stages, seasonYear: seasonYear,
        roomCount: qtyRaw, bedSpec: bedRaw,
        highlights: [bedRaw, qtyRaw ? qtyRaw + '间' : '', noteCol >= 0 ? clean(row[noteCol]) : '', ctx.title || ''].filter(Boolean).join(' · '),
        tags: ['日期阶段价']
      });
    }
    return out.length ? out : null;
  }

  /** 从二维数组构建资源候选：自动识别表头列映射 */
  function fromMatrix(matrix, ctx) {
    var rows = (matrix || []).filter(function (r) {
      return Array.isArray(r) && r.some(function (c) { return clean(c) !== ''; });
    });
    if (!rows.length) return [];

    // 优先识别酒店报价单的日期阶段矩阵
    var rated = fromRateMatrix(rows, ctx);
    if (rated) return rated;

    var header = rows[0].map(clean);
    var mapping = {};
    header.forEach(function (h, i) {
      var f = matchField(h);
      if (f && mapping[f] === undefined) mapping[f] = i;
    });
    if (mapping.name === undefined) mapping.name = 0;
    var hasHeader = Object.keys(mapping).length >= 1;
    var dataRows = hasHeader ? rows.slice(1) : rows;

    var out = [];
    dataRows.forEach(function (row) {
      var get = function (f) { return mapping[f] === undefined ? '' : row[mapping[f]]; };
      var name = clean(get('name'));
      if (!name || /^(合计|总计|小计|共计|备注|说明|序号)$/.test(name)) return;

      var typeRaw = clean(get('type'));
      var type = TYPE_LABELS[typeRaw] ? typeRaw : guessType(typeRaw + ' ' + name);
      var cost = num(get('cost'));
      var sale = num(get('sale'));
      var pricingRaw = clean(get('pricing'));
      var pricing = /变动|按人|perPerson/i.test(pricingRaw) ? 'perPerson' :
        (/固定|fixed/i.test(pricingRaw) ? 'fixed' :
          (type === 'ticket' || type === 'meal' || type === 'other' ? 'perPerson' : 'fixed'));
      var modeRaw = clean(get('mode'));
      var mode = /按人数|人数|pax/i.test(modeRaw) ? 'pax' :
        /按房间|房间|rooms/i.test(modeRaw) ? 'rooms' :
          /按天数|天数|days/i.test(modeRaw) ? 'days' :
            /手工|固定|manual/i.test(modeRaw) ? 'manual' : defaultMode(type, pricing);

      out.push({
        name: name,
        type: type,
        cost: cost,
        sale: sale || Math.round(cost * 1.15 * 100) / 100,
        city: clean(get('city')),
        unit: clean(get('unit')) || (type === 'hotel' ? '间夜' : (type === 'car' || type === 'guide' ? '天' : '人')),
        pricing: pricing,
        mode: mode,
        highlights: clean(get('highlights')),
        tags: clean(get('tags')).split(/[,，、;；]/).map(function (s) { return s.trim(); }).filter(Boolean)
      });
    });
    return out;
  }

  /** CSV / TSV 解析，支持引号与逗号、制表符、分号 */
  function parseCSV(text) {
    var s = String(text || '').replace(/^\uFEFF/, '');
    var firstLine = s.split(/\r?\n/)[0] || '';
    var delim = firstLine.indexOf('\t') >= 0 ? '\t' : (firstLine.indexOf(';') >= 0 && firstLine.indexOf(',') < 0 ? ';' : ',');
    var rows = [], row = [], cur = '', quoted = false;
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (c === '"') {
        if (quoted && s[i + 1] === '"') { cur += '"'; i++; }
        else quoted = !quoted;
      } else if (c === delim && !quoted) {
        row.push(cur); cur = '';
      } else if ((c === '\n' || c === '\r') && !quoted) {
        if (c === '\r' && s[i + 1] === '\n') i++;
        row.push(cur); rows.push(row); row = []; cur = '';
      } else cur += c;
    }
    row.push(cur); rows.push(row);
    return fromMatrix(rows);
  }

  /** 从纯文本按行提取候选资源（Word 段落 / PDF 文本） */
  function fromText(text) {
    var lines = String(text || '').split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var out = [];
    lines.forEach(function (line) {
      if (line.length < 4 || line.length > 160) return;
      if (/^(第[一二三四五六七八九十\d]+[章节部分]|合计|总计|小计|备注|说明|目录|序号|附件|以下|如下|价格表)/.test(line)) return;

      var parts = line.split(/\t+| {2,}|[、,，|]/).map(function (s) { return s.trim(); }).filter(Boolean);
      if (parts.length >= 3 && num(parts[1]) > 0 && num(parts[2]) > 0) {
        out.push(makeFromText(parts[0], num(parts[1]), num(parts[2])));
        return;
      }
      // 名称 + 成本 + 售价（单空格分隔）
      var m2 = line.match(/^(.{2,50}?)\s+([\d,.]+)\s+([\d,.]+)\s*$/);
      if (m2 && num(m2[2]) > 0 && num(m2[3]) > 0) {
        out.push(makeFromText(m2[1], num(m2[2]), num(m2[3])));
        return;
      }
      // 名称 + 单一价格（当作售价）
      var m1 = line.match(/^(.{2,50}?)\s+([\d,.]+)\s*(?:元|\/人|\/间)?$/);
      if (m1 && num(m1[2]) > 0) out.push(makeFromText(m1[1], 0, num(m1[2])));
    });
    return out;
  }

  function makeFromText(name, cost, sale) {
    var t = guessType(name);
    return {
      name: clean(name), type: t, cost: cost, sale: sale || Math.round(cost * 1.15 * 100) / 100,
      city: '', unit: t === 'hotel' ? '间夜' : (t === 'car' || t === 'guide' ? '天' : '人'),
      pricing: '', mode: '', highlights: '', tags: []
    };
  }

  /** 从 HTML 表格提取（Word .docx）；逐表解析并沿用最近的酒店标题 */
  function fromHtml(html) {
    var doc = new global.DOMParser().parseFromString(String(html || ''), 'text/html');
    var seasonYear = global.Season ? global.Season.guessSeasonYear(doc.body.textContent || '') : 0;
    var all = [], hotelName = '', title = '';

    // 遍历 body 子节点：段落作为标题，表格作为报价矩阵
    var nodes = Array.prototype.slice.call(doc.body.children || []);
    nodes.forEach(function (node) {
      if (node.tagName === 'TABLE') {
        var matrix = [];
        Array.prototype.forEach.call(node.querySelectorAll('tr'), function (tr) {
          var row = [];
          Array.prototype.forEach.call(tr.querySelectorAll('th,td'), function (cell) {
            row.push(clean(cell.textContent));
          });
          if (row.length) matrix.push(row);
        });
        var res = fromMatrix(matrix, { hotelName: hotelName, title: title, seasonYear: seasonYear });
        if (res.length) all = all.concat(res);
      } else {
        var t = clean(node.textContent);
        if (!t || t.length > 120) return;
        title = t;
        // 酒店名特征：含"酒店/度假/宾馆/民宿/别墅/山庄/庄园/公寓"且不太长
        if (t.length <= 40 && /酒店|度假|宾馆|民宿|客栈|别墅|山庄|庄园|公寓|小镇/.test(t)) {
          hotelName = t.replace(/^20\d{2}年?新?酒店?\s*/, '').replace(/（[^）]*）/g, '').trim();
        }
      }
    });
    if (all.length) return all;

    var tables = doc.querySelectorAll('table');
    if (tables.length) {
      var matrix = [];
      Array.prototype.forEach.call(tables[0].querySelectorAll('tr'), function (tr) {
        var row = [];
        Array.prototype.forEach.call(tr.querySelectorAll('th,td'), function (cell) { row.push(clean(cell.textContent)); });
        if (row.length) matrix.push(row);
      });
      var res = fromMatrix(matrix, { seasonYear: seasonYear });
      if (res.length) return res;
    }
    return fromText(doc.body.textContent || '');
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      if (/xlsx/.test(src) && global.XLSX) return resolve();
      if (/mammoth/.test(src) && global.mammoth) return resolve();
      if (/pdf\.min/.test(src) && global.pdfjsLib) return resolve();
      var s = document.createElement('script');
      s.src = src;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('解析组件加载失败，请确认 vendor 目录已一同上传')); };
      document.head.appendChild(s);
    });
  }

  function readAsArrayBuffer(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(new Error('文件读取失败')); };
      r.readAsArrayBuffer(file);
    });
  }

  function readAsText(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(new Error('文件读取失败')); };
      r.readAsText(file, 'UTF-8');
    });
  }

  function parseExcel(file) {
    return loadScript('vendor/xlsx.full.min.js').then(function () {
      return readAsArrayBuffer(file);
    }).then(function (buf) {
      var wb = global.XLSX.read(buf, { type: 'array' });
      var ws = wb.Sheets[wb.SheetNames[0]];
      var matrix = global.XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
      var res = fromMatrix(matrix);
      if (!res.length) res = fromText(global.XLSX.utils.sheet_to_csv(ws));
      return res;
    });
  }

  function parseWord(file) {
    return loadScript('vendor/mammoth.browser.min.js').then(function () {
      return readAsArrayBuffer(file);
    }).then(function (buf) {
      return global.mammoth.convertToHtml({ arrayBuffer: buf });
    }).then(function (result) {
      return fromHtml(result.value);
    });
  }

  function withTimeout(promise, ms, message) {
    return Promise.race([
      promise,
      new Promise(function (_, reject) {
        setTimeout(function () { reject(new Error(message)); }, ms);
      })
    ]);
  }

  /** 将 PDF 文本片段按坐标重建为行×列矩阵 */
  function pdfItemsToMatrix(items) {
    var rows = [];
    (items || []).forEach(function (it) {
      if (!it.str || !it.transform) return;
      var x = it.transform[4], y = it.transform[5];
      var row = null;
      for (var i = 0; i < rows.length; i++) {
        if (Math.abs(rows[i].y - y) <= 3) { row = rows[i]; break; }
      }
      if (!row) { row = { y: y, cells: [] }; rows.push(row); }
      row.cells.push({ x: x, text: it.str, width: it.width || 0 });
    });
    rows.sort(function (a, b) { return b.y - a.y; }); // PDF 坐标自下而上
    return rows.map(function (r) {
      r.cells.sort(function (a, b) { return a.x - b.x; });
      var cells = [], cur = null;
      r.cells.forEach(function (c) {
        if (cur && c.x - cur.end <= 2) { cur.text += c.text; cur.end = c.x + c.width; }
        else { cur = { text: c.text, x: c.x, end: c.x + c.width }; cells.push(cur); }
      });
      return cells.map(function (c) { return clean(c.text); });
    });
  }

  function parsePDF(file) {
    var seasonYear = global.Season ? global.Season.guessSeasonYear(file.name || '') : 0;
    var work = loadScript('vendor/pdf.min.js').then(function () {
      if (global.pdfjsLib.GlobalWorkerOptions) {
        global.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
      }
      return readAsArrayBuffer(file);
    }).then(function (buf) {
      return global.pdfjsLib.getDocument({ data: buf }).promise;
    }).then(function (pdf) {
      var pages = [], chain = Promise.resolve();
      for (var i = 1; i <= pdf.numPages; i++) {
        (function (n) {
          chain = chain.then(function () {
            return pdf.getPage(n).then(function (page) { return page.getTextContent(); })
              .then(function (tc) { pages.push(pdfItemsToMatrix(tc.items)); });
          });
        })(i);
      }
      return chain.then(function () {
        var all = [], hotelName = '';
        pages.forEach(function (matrix) {
          // 页首独立文本行常为酒店名（如"亚布力哈雪谷"水印在末行，需排除）
          for (var i = 0; i < Math.min(2, matrix.length); i++) {
            var line = (matrix[i] || []).join(' ');
            if (line.length <= 30 && /酒店|度假|宾馆|民宿|别墅|山庄|庄园|公寓|小镇/.test(line)) {
              hotelName = clean(line.replace(/（[^）]*）/g, ''));
              break;
            }
          }
          var res = fromMatrix(matrix, { hotelName: hotelName, title: file.name, seasonYear: seasonYear });
          if (res.length) all = all.concat(res);
        });
        return all.length ? all : fromText(pages.map(function (m) { return m.map(function (r) { return r.join(' '); }).join('\n'); }).join('\n'));
      });
    }).catch(function (e) {
      if (/worker|fetch|file:/i.test(e.message || '')) {
        throw new Error('PDF 解析需要在线使用（本地双击打开时浏览器限制），或改用 Excel/Word/CSV');
      }
      throw e;
    });
    return withTimeout(work, 12000, 'PDF 解析超时，请在线使用，或改用 Excel / Word / CSV');
  }

  function parseFile(file) {
    var name = (file.name || '').toLowerCase();
    var ext = name.split('.').pop();
    if (ext === 'xlsx' || ext === 'xls' || ext === 'xlsm') return parseExcel(file);
    if (ext === 'csv' || ext === 'txt') return readAsText(file).then(function (t) { return parseCSV(t); });
    if (ext === 'docx') return parseWord(file);
    if (ext === 'doc') return Promise.reject(new Error('旧版 .doc 请先另存为 .docx'));
    if (ext === 'pdf') return parsePDF(file);
    if (ext === 'json') return readAsText(file).then(function (t) {
      var d = JSON.parse(t);
      return Array.isArray(d) ? d : (d.resources || []);
    });
    return Promise.reject(new Error('不支持的格式 .' + ext + '，请用 Excel / CSV / Word / PDF'));
  }

  /** 把候选数据规范化为资源库对象（保留日期阶段价） */
  function normalize(list, StoreRef) {
    return (list || []).map(function (r) {
      var type = TYPE_LABELS[r.type] ? r.type : 'other';
      var pricing = r.pricing === 'perPerson' ? 'perPerson' : 'fixed';
      var mode = r.mode || defaultMode(type, pricing);
      var plans = Array.isArray(r.ratePlans) ? r.ratePlans.map(function (p) {
        return {
          id: p.id || StoreRef.uid('rp'),
          label: clean(p.label), from: clean(p.from), to: clean(p.to),
          spans: Array.isArray(p.spans) ? p.spans : [{ from: p.from, to: p.to }],
          cost: num(p.cost), sale: num(p.sale),
          weekendCost: num(p.weekendCost), weekendSale: num(p.weekendSale)
        };
      }) : [];
      var out = {
        id: StoreRef.uid('res'),
        type: type,
        name: clean(r.name),
        city: clean(r.city),
        cost: num(r.cost),
        sale: num(r.sale),
        unit: clean(r.unit) || '项',
        pricing: pricing,
        mode: mode,
        highlights: clean(r.highlights),
        tags: Array.isArray(r.tags) ? r.tags : [],
        updatedAt: StoreRef.todayISO()
      };
      if (plans.length) {
        out.ratePlans = plans;
        out.priceMode = 'byDate';
        out.seasonYear = num(r.seasonYear) || 0;
        out.roomCount = clean(r.roomCount);
        out.bedSpec = clean(r.bedSpec);
      }
      return out;
    }).filter(function (r) { return r.name; });
  }

  global.Importer = {
    parseFile: parseFile,
    parseCSV: parseCSV,
    fromMatrix: fromMatrix,
    fromRateMatrix: fromRateMatrix,
    fromText: fromText,
    fromHtml: fromHtml,
    pdfItemsToMatrix: pdfItemsToMatrix,
    guessType: guessType,
    matchField: matchField,
    normalize: normalize,
    TYPE_LABELS: TYPE_LABELS
  };
})(window);
