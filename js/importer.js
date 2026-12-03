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

  /** 从二维数组构建资源候选：自动识别表头列映射 */
  function fromMatrix(matrix) {
    var rows = (matrix || []).filter(function (r) {
      return Array.isArray(r) && r.some(function (c) { return clean(c) !== ''; });
    });
    if (!rows.length) return [];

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

  /** 从 HTML 表格提取（Word .docx） */
  function fromHtml(html) {
    var doc = new global.DOMParser().parseFromString(String(html || ''), 'text/html');
    var tables = doc.querySelectorAll('table');
    if (tables.length) {
      var matrix = [];
      Array.prototype.forEach.call(tables[0].querySelectorAll('tr'), function (tr) {
        var row = [];
        Array.prototype.forEach.call(tr.querySelectorAll('th,td'), function (cell) { row.push(cell.textContent.trim()); });
        if (row.length) matrix.push(row);
      });
      var res = fromMatrix(matrix);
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

  function parsePDF(file) {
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
              .then(function (tc) { pages.push(tc.items.map(function (it) { return it.str; }).join(' ')); });
          });
        })(i);
      }
      return chain.then(function () { return fromText(pages.join('\n')); });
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

  /** 把候选数据规范化为资源库对象 */
  function normalize(list, StoreRef) {
    return (list || []).map(function (r) {
      var type = TYPE_LABELS[r.type] ? r.type : 'other';
      var pricing = r.pricing === 'perPerson' ? 'perPerson' : 'fixed';
      var mode = r.mode || defaultMode(type, pricing);
      return {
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
    }).filter(function (r) { return r.name; });
  }

  global.Importer = {
    parseFile: parseFile,
    parseCSV: parseCSV,
    fromMatrix: fromMatrix,
    fromText: fromText,
    fromHtml: fromHtml,
    guessType: guessType,
    matchField: matchField,
    normalize: normalize,
    TYPE_LABELS: TYPE_LABELS
  };
})(window);
