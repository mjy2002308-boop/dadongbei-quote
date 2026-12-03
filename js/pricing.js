/* pricing.js — 算价引擎：固定/变动成本模型、毛利、保本人次 */
(function (global) {
  'use strict';

  function num(v) {
    var n = Number(v);
    return isFinite(n) ? n : 0;
  }

  /** 单项金额计算：fixed 不随人数变化；perPerson 按人数放大 */
  function calcItem(item, adults, markup) {
    var a = Math.max(1, num(adults) || 1);
    var m = Math.max(1, num(markup) || 1);
    var unitCost = num(item.cost);
    var unitSale = num(item.sale) > 0 ? num(item.sale) : unitCost * m;
    var qty = num(item.qty) || 1;
    var times = item.pricing === 'perPerson' ? a * qty : qty;
    return {
      cost: Math.round(unitCost * times * 100) / 100,
      revenue: Math.round(unitSale * times * 100) / 100,
      unitSale: Math.round(unitSale * 100) / 100,
      times: times
    };
  }

  /** 整单核算 */
  function calcQuote(quote, markupOverride) {
    var adults = Math.max(1, num(quote.adults) || 1);
    var markup = num(markupOverride || quote.markup) || 1;
    var result = {
      adults: adults,
      markup: markup,
      totalCost: 0, totalRevenue: 0,
      fixedCost: 0, variableCost: 0,
      fixedRevenue: 0, variableRevenue: 0,
      perDay: [],
      breakEven: 0,
      margin: 0,
      perPersonCost: 0,
      perPersonPrice: 0,
      grossProfit: 0
    };

    (quote.days || []).forEach(function (day) {
      var dayCost = 0, dayRevenue = 0;
      (day.items || []).forEach(function (item) {
        var c = calcItem(item, adults, markup);
        dayCost += c.cost;
        dayRevenue += c.revenue;
        if (item.pricing === 'perPerson') {
          result.variableCost += c.cost;
          result.variableRevenue += c.revenue;
        } else {
          result.fixedCost += c.cost;
          result.fixedRevenue += c.revenue;
        }
      });
      result.totalCost += dayCost;
      result.totalRevenue += dayRevenue;
      result.perDay.push({ id: day.id, title: day.title, cost: dayCost, revenue: dayRevenue });
    });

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
    calcItem: calcItem,
    calcQuote: calcQuote,
    sensitivity: sensitivity,
    money: money,
    pct: pct
  };
})(window);
