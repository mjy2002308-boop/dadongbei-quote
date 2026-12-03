/* season.js — 日期阶段价格：解析供应商报价单里的日期区间、平日/周末双价，并按入住日期匹配 */
(function (global) {
  'use strict';

  /* 默认周末：周五(5)、周六(6)、周日(0)。部分酒店为周日至周四平日，可在资源上覆盖 */
  var DEFAULT_WEEKEND = [5, 6, 0];

  function num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    var m = String(v == null ? '' : v).replace(/[¥￥,\s元]/g, '').match(/-?\d+(?:\.\d+)?/);
    return m ? parseFloat(m[0]) : 0;
  }

  function clean(v) {
    return String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  }

  function pad(n) { return String(n).padStart(2, '0'); }
  function iso(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }

  /** 月份归属年份：11/12 月属起始年，1-3 月属次年 */
  function yearOfMonth(month, seasonYear) {
    if (month >= 11) return seasonYear;
    if (month <= 3) return seasonYear + 1;
    return seasonYear;
  }

  /** 解析单个日期记号：11.1 / 11月1日 / 2026.11.1 → {y,m,d}
   *  年份规则：11/12 月属冬季起始年，1-3 月属次年；显式年份优先。
   *  yearOfMonth 已完成跨年推断，此处不再额外顺延。 */
  function parsePoint(token, seasonYear) {
    var s = clean(token);
    var re = /(?:(\d{4})\s*[.年\-\/])?\s*(\d{1,2})\s*[.月\-\/]\s*(\d{1,2})\s*日?/;
    var m = s.match(re);
    if (!m) return null;
    var month = parseInt(m[2], 10);
    var day = parseInt(m[3], 10);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    var year = m[1] ? parseInt(m[1], 10) : yearOfMonth(month, seasonYear);
    return { y: year, m: month, d: day };
  }

  /**
   * 解析表头中的日期阶段，如：
   *   11.1-11.15 / 12.10-2.28平日/周末 / 12.1-12.10日2.12-2.28日 / 11月份 / 2026.11.15-2027.2.28
   * 返回 { label, from, to, spans:[{from,to}], weekendHint:boolean }
   */
  function parseRange(text, seasonYear) {
    var s = clean(text);
    if (!s) return null;
    seasonYear = num(seasonYear) || new Date().getFullYear();

    // 去掉括号里的节日注释，保留作为标签线索
    var festival = (s.match(/[（(]([^）)]{2,12})[）)]/) || [])[1] || '';
    var weekendHint = /平日\s*\/\s*周末|平日周末|weekday/i.test(s);

    // 只有月份：11月份
    var monthOnly = s.match(/^(\d{1,2})\s*月\s*份?$/);
    if (monthOnly) {
      var mo = parseInt(monthOnly[1], 10);
      var y = yearOfMonth(mo, seasonYear);
      var maxDay = new Date(y, mo, 0).getDate();
      return { label: s, from: iso(y, mo, 1), to: iso(y, mo, maxDay), spans: [{ from: iso(y, mo, 1), to: iso(y, mo, maxDay) }], weekendHint: weekendHint, festival: festival };
    }

    // 抓取所有 a-b 形式的日期段（允许一个单元格里写两段）
    var pairRe = /(\d{4}\s*[.年\-\/]\s*)?(\d{1,2})\s*[.月\-\/]\s*(\d{1,2})\s*日?\s*[-~—至到]\s*(\d{4}\s*[.年\-\/]\s*)?(\d{1,2})\s*[.月\-\/]\s*(\d{1,2})\s*日?/g;
    var spans = [], m;
    while ((m = pairRe.exec(s)) !== null) {
      var a = parsePoint((m[1] || '') + m[2] + '.' + m[3], seasonYear);
      var b = parsePoint((m[4] || '') + m[5] + '.' + m[6], seasonYear);
      if (!a || !b) continue;
      // 结束早于开始且未显式写年份 → 跨年顺延（如 12.31-1.2）
      if (!m[4] && (b.y < a.y || (b.y === a.y && (b.m < a.m || (b.m === a.m && b.d < a.d))))) b.y += 1;
      spans.push({ from: iso(a.y, a.m, a.d), to: iso(b.y, b.m, b.d) });
    }
    if (!spans.length) return null;

    // 整体标签：去掉日期数字后剩下的中文说明（节日名/季节名）
    var label = clean(s.replace(pairRe, '').replace(/平日\s*\/\s*周末|平日周末|日/g, '').replace(/[（）()]/g, '').trim());
    if (!label) label = festival || (spans[0].from.slice(5).replace('-', '.') + '-' + spans[0].to.slice(5).replace('-', '.'));

    return {
      label: label,
      from: spans[0].from,
      to: spans[spans.length > 0 ? spans.length - 1 : 0].to,
      spans: spans,
      weekendHint: weekendHint,
      festival: festival
    };
  }

  /**
   * 解析价格单元格：
   *   650/750 → 平日 650、周末 750
   *   120元   → 平日周末同价 120
   *   空白    → 0（表示不适用，算价时跳过）
   */
  function parsePrice(text) {
    var s = clean(text);
    if (!s || /^[—\-/]+$/.test(s)) return { weekday: 0, weekend: 0 };
    // 形如 108/118元 或 650元/750元
    var parts = s.split('/');
    if (parts.length >= 2) {
      var a = num(parts[0]);
      var b = num(parts.slice(1).join('/'));
      if (a > 0 && b > 0) return { weekday: a, weekend: b };
    }
    var v = num(s);
    return { weekday: v, weekend: v };
  }

  /** 判断日期是平日还是周末 */
  function isWeekend(dateStr, weekendDays) {
    if (!dateStr) return false;
    var d = new Date(dateStr + 'T12:00:00');
    if (isNaN(d.getTime())) return false;
    var days = Array.isArray(weekendDays) && weekendDays.length ? weekendDays : DEFAULT_WEEKEND;
    return days.indexOf(d.getDay()) >= 0;
  }

  /** 日期是否落在某个阶段（支持一个阶段含多个区间） */
  function inPlan(plan, dateStr) {
    if (!plan || !dateStr) return false;
    var spans = plan.spans && plan.spans.length
      ? plan.spans
      : [{ from: plan.from, to: plan.to }];
    for (var i = 0; i < spans.length; i++) {
      if (spans[i].from && spans[i].to && dateStr >= spans[i].from && dateStr <= spans[i].to) return true;
    }
    return false;
  }

  /**
   * 按入住日期匹配价格。
   * 返回 { plan, label, cost, sale, isWeekend }；未匹配返回 null。
   */
  function matchRate(plans, dateStr, weekendDays, fallbackCost, fallbackSale) {
    var list = Array.isArray(plans) ? plans : [];
    var weekend = isWeekend(dateStr, weekendDays);
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (!inPlan(p, dateStr)) continue;
      var c = weekend ? num(p.weekendCost) || num(p.cost) : num(p.cost);
      var s = weekend ? num(p.weekendSale) || num(p.sale) : num(p.sale);
      if (!c && !s) continue; // 该日期段此房型不适用
      return {
        plan: p, label: p.label || '', isWeekend: weekend,
        cost: c || num(fallbackCost), sale: s || num(fallbackSale)
      };
    }
    return null;
  }

  /** 由报价单表头构造日期阶段数组（供导入解析用） */
  function buildPlans(headers, seasonYear) {
    var plans = [];
    (headers || []).forEach(function (h, i) {
      var r = parseRange(h, seasonYear);
      if (!r) return;
      plans.push({
        id: 'rp-' + i, label: r.label, from: r.from, to: r.to,
        spans: r.spans, weekendHint: r.weekendHint, festival: r.festival,
        cost: 0, sale: 0, weekendCost: 0, weekendSale: 0
      });
    });
    return plans;
  }

  /** 推断报价单所属冬季年份：优先取标题里的年份，否则按当前日期 */
  function guessSeasonYear(text) {
    var m = String(text || '').match(/(20\d{2})\s*年?\s*[-~—至]?\s*(20\d{2})?/);
    if (m) return parseInt(m[1], 10);
    var now = new Date();
    return now.getMonth() >= 9 ? now.getFullYear() : now.getFullYear() - 1;
  }

  /** 格式化阶段区间用于展示 */
  function planLabel(plan) {
    if (!plan) return '';
    if (plan.label) return plan.label;
    var a = (plan.from || '').slice(5).replace('-', '.');
    var b = (plan.to || '').slice(5).replace('-', '.');
    return a + '-' + b;
  }

  global.Season = {
    DEFAULT_WEEKEND: DEFAULT_WEEKEND,
    num: num, clean: clean, iso: iso,
    parsePoint: parsePoint, parseRange: parseRange, parsePrice: parsePrice,
    isWeekend: isWeekend, inPlan: inPlan, matchRate: matchRate,
    buildPlans: buildPlans, guessSeasonYear: guessSeasonYear, planLabel: planLabel
  };
})(window);
