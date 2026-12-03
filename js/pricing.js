/* pricing.js — 算价引擎：数量来源自动带出、固定/变动成本、单项毛利、补充营收、保本人次 */
(function (global) {
  'use strict';

  function num(v) {
    var n = Number(v);
    return isFinite(n) ? n : 0;
  }

  /* 数量来源：manual 手工 / pax 按人数 / rooms 按房间 / days 按天数 */
  var MODE_LABEL = { manual: '手工', pax: '按人数', rooms: '按房间', days: '按天数' };

  function normalizeMode(item) {
    var m = item && item.mode;
    if (MODE_LABEL[m]) return m;
    /* 兼容旧数据：原 perPerson 项目默认按人数带出 */
    return (item && item.pricing === 'perPerson') ? 'pax' : 'manual';
  }

  /** 根据数量来源自动算出实际份数；qty 作为倍数（手工模式即为固定数量） */
  function qtyOf(item, adults, dayCount) {
    var a = Math.max(1, num(adults) || 1);
    var d = Math.max(1, num(dayCount) || 1);
    var q = num(item && item.qty);
    if (q < 0) q = 0;
    var m = normalizeMode(item);
    if (m === 'pax') return a * q;
    if (m === 'rooms') return Math.ceil(a / 2) * q;
    if (m === 'days') return d * q;
    return q;
  }

  /** 是否随人数变动：按人数/按房间的项目即使原标记为固定，也应按变动成本参与保本测算 */
  function isVariable(item) {
    var m = normalizeMode(item);
    return (item && item.pricing === 'perPerson') || m === 'pax' || m === 'rooms';
  }

  /** 由行程开始日期 + 第几天推算日期（dayIndex 从 0 开始） */
  function dateOfDay(startDate, dayIndex) {
    if (!startDate || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return '';
    var d = new Date(startDate + 'T12:00:00');
    if (isNaN(d.getTime())) return '';
    d.setDate(d.getDate() + Math.max(0, num(dayIndex)));
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  /**
   * 按入住日期从日期阶段价中匹配实际单价。
   * 返回 null 表示不使用阶段价（保持项目固定价）。
   */
  function rateForItem(item, ctx) {
    if (!item || item.priceMode !== 'byDate') return null;
    var plans = item.ratePlans;
    if (!Array.isArray(plans) || !plans.length || !global.Season || !global.Season.matchRate) return null;
    var quote = (ctx && ctx.quote) || {};
    var checkIn = item.checkIn || dateOfDay(quote.startDate, ctx && ctx.dayIndex);
    if (!checkIn) return null;
    var match = global.Season.matchRate(plans, checkIn, item.weekendDays, item.cost, item.sale);
    if (!match) return null;
    return {
      cost: match.cost,
      sale: match.sale,
      label: match.label,
      date: checkIn,
      isWeekend: match.isWeekend
    };
  }

  /** 单项金额计算：数量由 mode 自动带出；阶段价按入住日期覆盖固定单价 */
  function calcItem(item, adults, markup, dayCount, ctx) {
    var m = Math.max(1, num(markup) || 1);
    var times = qtyOf(item, adults, dayCount);
    var rated = rateForItem(item, ctx);
    var unitCost = rated ? rated.cost : num(item.cost);
    var unitSale = rated ? rated.sale : (num(item.sale) > 0 ? num(item.sale) : unitCost * m);
    var cost = Math.round(unitCost * times * 100) / 100;
    var revenue = Math.round(unitSale * times * 100) / 100;
    var profit = Math.round((revenue - cost) * 100) / 100;
    return {
      cost: cost,
      revenue: revenue,
      profit: profit,
      unitCost: unitCost,
      unitSale: Math.round(unitSale * 100) / 100,
      times: times,
      mode: normalizeMode(item),
      inverted: unitSale + 0.005 < unitCost,
      priceLabel: rated ? rated.label : '',
      priceDate: rated ? rated.date : '',
      isWeekend: rated ? rated.isWeekend : false,
      byDate: !!rated
    };
  }

  /** 补充营收：单房差 + 儿童价 + 其他收入（不产生对应成本） */
  function extraRevenueOf(quote) {
    if (!quote) return 0;
    return Math.round((
      num(quote.singleRoomDiff) * num(quote.singleRoomQty) +
      num(quote.childPrice) * num(quote.children) +
      num(quote.otherIncome)
    ) * 100) / 100;
  }

  /** 整单核算 */
  function calcQuote(quote, markupOverride) {
    var adults = Math.max(1, num(quote.adults) || 1);
    var markup = num(markupOverride || quote.markup) || 1;
    var dayCount = (quote.days || []).length;
    var result = {
      adults: adults,
      markup: markup,
      dayCount: dayCount,
      totalCost: 0, totalRevenue: 0,
      itemRevenue: 0, extraRevenue: 0,
      fixedCost: 0, variableCost: 0,
      fixedRevenue: 0, variableRevenue: 0,
      perDay: [],
      invertedCount: 0,
      breakEven: 0,
      margin: 0,
      perPersonCost: 0,
      perPersonPrice: 0,
      grossProfit: 0
    };

    (quote.days || []).forEach(function (day, dayIdx) {
      var dayCost = 0, dayRevenue = 0;
      (day.items || []).forEach(function (item) {
        var c = calcItem(item, adults, markup, dayCount, { quote: quote, dayIndex: dayIdx });
        if (c.inverted) result.invertedCount++;
        dayCost += c.cost;
        dayRevenue += c.revenue;
        if (isVariable(item)) {
          result.variableCost += c.cost;
          result.variableRevenue += c.revenue;
        } else {
          result.fixedCost += c.cost;
          result.fixedRevenue += c.revenue;
        }
      });
      result.totalCost += dayCost;
      result.itemRevenue += dayRevenue;
      result.perDay.push({ id: day.id, title: day.title, cost: dayCost, revenue: dayRevenue });
    });

    result.extraRevenue = extraRevenueOf(quote);
    result.fixedRevenue += result.extraRevenue;
    result.totalRevenue = result.itemRevenue + result.extraRevenue;
    result.grossProfit = result.totalRevenue - result.totalCost;
    result.margin = result.totalRevenue > 0 ? result.grossProfit / result.totalRevenue : 0;
    result.perPersonCost = result.totalCost / adults;
    result.perPersonPrice = result.totalRevenue / adults;

    // 保本人次 = 固定成本 / (人均售价 - 人均变动成本)
    var contribution = result.perPersonPrice - (result.variableCost / adults);
    result.breakEven = contribution > 0 ? Math.ceil(result.fixedCost / contribution) : 0;

    return result;
  }

  /** 人数敏感性测算：对客人均价固定，团队营收 = 人均价 × 人数；成本 = 固定成本 + 人均变动成本 × 人数 */
  function sensitivity(quote, markupOverride) {
    var base = calcQuote(quote, markupOverride);
    var out = [];
    var vPer = base.variableCost / base.adults;
    [Math.max(1, base.adults - 4), Math.max(1, base.adults - 2), base.adults, base.adults + 2, base.adults + 5].forEach(function (n) {
      var cost = base.fixedCost + vPer * n;
      var revenue = base.perPersonPrice * n;
      out.push({
        people: n,
        cost: cost,
        revenue: revenue,
        profit: revenue - cost,
        margin: revenue > 0 ? (revenue - cost) / revenue : 0,
        loss: revenue - cost < 0
      });
    });
    return out;
  }

  function money(n, digits) {
    var d = digits === undefined ? 0 : digits;
    return '¥' + num(n).toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  function pct(n) {
    return (num(n) * 100).toFixed(1) + '%';
  }

  global.Pricing = {
    num: num,
    MODE_LABEL: MODE_LABEL,
    normalizeMode: normalizeMode,
    isVariable: isVariable,
    qtyOf: qtyOf,
    calcItem: calcItem,
    dateOfDay: dateOfDay,
    rateForItem: rateForItem,
    extraRevenueOf: extraRevenueOf,
    calcQuote: calcQuote,
    sensitivity: sensitivity,
    money: money,
    pct: pct
  };
})(window);
