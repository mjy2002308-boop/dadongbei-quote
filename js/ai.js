/* ai.js — 方案生成：内置规则引擎（离线）+ 可选外部模型润色 */
(function (global) {
  'use strict';

  var TYPE_LABEL = { hotel: '酒店', ticket: '景点', car: '用车', meal: '餐饮', guide: '导游', other: '其他' };

  function num(v) { return isFinite(Number(v)) ? Number(v) : 0; }

  /** 按目的地与偏好对资源排序打分 */
  function scoreResource(res, dest, style, tier) {
    var city = (res.city || '').toLowerCase();
    var d = (dest || '').toLowerCase();
    var s = 0;
    if (d && city && city !== '通用') {
      if (city.indexOf(d) >= 0 || d.indexOf(city) >= 0) s += 10;
      else if (d.indexOf('哈尔滨') >= 0 && (city.indexOf('亚布力') >= 0 || city.indexOf('雪乡') >= 0)) s += 6;
      else if (d.indexOf('东北') >= 0) s += 5;
    }
    if (city === '通用') s += 3;
    var tags = (res.tags || []).join('') + (res.highlights || '');
    if (style === '亲子休闲' && /温泉|休闲|亲子|轻松/.test(tags)) s += 5;
    if (style === '冰雪摄影' && /雪乡|冰雪|摄影|夜景/.test(tags)) s += 6;
    if (style === '深度美食' && res.type === 'meal') s += 5;
    if (style === '性价比' && res.type === 'ticket') s -= num(res.cost) / 60;
    // 档位：经济选低成本，尊享选高成本
    if (tier === 'economy') s -= num(res.cost) / 80;
    if (tier === 'premium') s += num(res.cost) / 120;
    return s;
  }

  function pickByType(resources, type, dest, style, tier, limit) {
    var list = resources.filter(function (r) { return r.type === type; });
    list.sort(function (a, b) { return scoreResource(b, dest, style, tier) - scoreResource(a, dest, style, tier); });
    return list.slice(0, limit || 1);
  }

  function makeItem(res, qty, note, markup, mode) {
    var m = mode || res.mode || (global.Store && global.Store.defaultMode ? global.Store.defaultMode(res.type) : 'manual');
    return {
      id: global.Store.uid('item'),
      type: res.type,
      resourceId: res.id,
      name: res.name,
      cost: num(res.cost),
      sale: Math.round(num(res.cost) * num(markup) * 100) / 100,
      qty: qty,
      mode: m,
      unit: res.unit || '项',
      pricing: res.pricing === 'perPerson' ? 'perPerson' : 'fixed',
      note: note || ''
    };
  }

  var SCHEMES = [
    { key: 'classic', title: '经典全景 · 均衡推荐', tier: 'standard', markup: 1.15, desc: '覆盖核心景点，节奏适中，适合首次东北行' },
    { key: 'premium', title: '深度体验 · 舒适升级', tier: 'premium', markup: 1.22, desc: '升级住宿与体验项目，适合品质小团' },
    { key: 'economy', title: '高性价比 · 精简实惠', tier: 'economy', markup: 1.08, desc: '保留必玩项目，优化成本，适合预算敏感客群' }
  ];

  /** 生成 3 套方案（同步，资源来自本地资源库） */
  function generate(params, resources) {
    var dest = params.destination || '哈尔滨';
    var days = Math.max(1, Math.min(30, num(params.days) || 5));
    var style = params.style || '经典全景';
    var people = Math.max(1, num(params.people) || 10);
    var extra = params.extra || '';

    return SCHEMES.map(function (scheme) {
      var tickets = pickByType(resources, 'ticket', dest, style, scheme.tier, Math.max(2, Math.ceil(days * 0.8)));
      var hotels = pickByType(resources, 'hotel', dest, style, scheme.tier, 2);
      var cars = pickByType(resources, 'car', dest, style, scheme.tier, 2);
      var meals = pickByType(resources, 'meal', dest, style, scheme.tier, 2);
      var guides = pickByType(resources, 'guide', dest, style, scheme.tier, 1);
      var others = pickByType(resources, 'other', dest, style, scheme.tier, 2);

      var car = cars[0] || null;
      var guide = guides[0] || null;
      var insurance = others.filter(function (r) { return /险/.test(r.name); })[0] || others[0] || null;
      var dayList = [];
      var rooms = Math.max(1, Math.ceil(people / 2));

      for (var i = 1; i <= days; i++) {
        var isFirst = i === 1;
        var isLast = i === days;
        var ticket = tickets.length ? tickets[(i - 1) % tickets.length] : null;
        var hotel = (!isLast && hotels.length) ? hotels[(i - 1) % hotels.length] : null;
        var meal = meals.length ? meals[(i - 1) % meals.length] : null;

        var title = isFirst ? ('抵达 · ' + dest + '接站') : (isLast ? '返程 · 送站结束' : (ticket ? ticket.name : dest + '深度游'));
        if (extra && i === 2) title += ' · ' + extra.slice(0, 12);
        var items = [];

        if (car) {
          items.push(makeItem(car, 1, isFirst ? '接站' : (isLast ? '送站' : '当日用车'), scheme.markup));
        }
        if (ticket && !isFirst && !isLast) {
          items.push(makeItem(ticket, 1, '含门票', scheme.markup));
        }
        if (guide && !isFirst && !isLast) {
          items.push(makeItem(guide, 1, '地接讲解', scheme.markup));
        }
        if (hotel) {
          items.push(makeItem(hotel, 1, rooms + '间 × 1晚（按人数自动带出）', scheme.markup, 'rooms'));
        }
        if (meal && !isLast) {
          items.push(makeItem(meal, 1, '团队餐', scheme.markup));
        }
        if (insurance && isFirst) {
          items.push(makeItem(insurance, 1, '全程保障', scheme.markup));
        }

        dayList.push({
          id: global.Store.uid('day'),
          title: title,
          note: isFirst ? '接站后入住，晚上可自由活动。' : (isLast ? '上午自由活动，午餐后送站。' : '全天游览，注意保暖与防滑。'),
          items: items
        });
      }

      var quoteStub = { adults: people, markup: scheme.markup, days: dayList };
      var stats = global.Pricing.calcQuote(quoteStub);
      var budget = num(params.budget);
      var diff = budget > 0 ? stats.perPersonPrice - budget : 0;

      return {
        id: global.Store.uid('plan'),
        title: scheme.title,
        tagline: scheme.desc,
        tier: scheme.tier,
        markup: scheme.markup,
        days: dayList,
        stats: stats,
        budgetDiff: diff,
        budgetFit: budget <= 0 ? '未设预算' : (Math.abs(diff) <= budget * 0.12 ? '贴合预算' : (diff > 0 ? '高于预算 ' + Math.round(diff) + ' 元/人' : '低于预算 ' + Math.round(-diff) + ' 元/人'))
      };
    });
  }

  /** 可选：调用用户自带 Key 的 OpenAI 兼容模型润色每日标题与备注 */
  function polish(plan, params, settings) {
    if (!settings.apiBase || !settings.apiKey || !settings.model) {
      return Promise.reject(new Error('未配置外部模型，或配置不完整'));
    }
    var outline = plan.days.map(function (d, i) {
      return (i + 1) + '. ' + d.title + '：' + d.note;
    }).join('\n');
    var prompt = '你是东北地接旅行产品经理。请把下面的行程标题和备注改写得更专业、有吸引力，每条不超过40字。' +
      '只输出逐行文本，格式与输入序号一致，不要输出额外说明。目的地：' + (params.destination || '哈尔滨') +
      '，偏好：' + (params.style || '经典全景') + '，天数：' + plan.days.length + '。\n\n' + outline;

    var url = settings.apiBase.replace(/\/$/, '') + '/chat/completions';
    return fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + settings.apiKey
      },
      body: JSON.stringify({
        model: settings.model,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.7,
        max_tokens: 1200
      })
    }).then(function (res) {
      if (!res.ok) throw new Error('模型请求失败：HTTP ' + res.status);
      return res.json();
    }).then(function (json) {
      var text = json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
      if (!text) throw new Error('模型未返回内容');
      var lines = text.split('\n').filter(function (l) { return /^\d+[.、]/.test(l.trim()); });
      if (lines.length) {
        plan.days.forEach(function (d, i) {
          if (lines[i]) d.title = lines[i].replace(/^\s*\d+[.、]\s*/, '').trim();
        });
      }
      plan.polished = true;
      return plan;
    });
  }

  global.AIPlanner = { generate: generate, polish: polish, TYPE_LABEL: TYPE_LABEL };
})(window);
