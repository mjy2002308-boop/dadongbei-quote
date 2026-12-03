/* store.js — 数据层：localStorage 持久化、示例数据、旧数据迁移 */
(function (global) {
  'use strict';

  var KEY = 'dbd-travel-quote-v1';

  var RES_TYPE_LABEL = {
    hotel: '酒店', ticket: '门票', car: '用车', meal: '餐饮', guide: '导游/服务', other: '其他'
  };
  var MODE_LABEL = { manual: '手工', pax: '按人数', rooms: '按房间', days: '按天数' };

  function uid(prefix) {
    return (prefix || 'id') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  /** 按资源类型推荐数量来源 */
  function defaultMode(type, pricing) {
    if (type === 'hotel') return 'rooms';
    if (type === 'ticket' || type === 'meal' || type === 'other') return 'pax';
    return 'manual';
  }

  function defaultData() {
    var resources = [
      { id: 'r-h1', type: 'hotel', name: '哈尔滨香格里拉大酒店', city: '哈尔滨', cost: 480, sale: 620, unit: '间夜', pricing: 'fixed', mode: 'rooms', highlights: '中央大街旁，江景房，含双早', tags: ['四星', '江景'] },
      { id: 'r-h2', type: 'hotel', name: '亚布力温泉度假酒店', city: '亚布力', cost: 520, sale: 680, unit: '间夜', pricing: 'fixed', mode: 'rooms', highlights: '露天温泉，滑雪场步行可达', tags: ['温泉', '滑雪'] },
      { id: 'r-h3', type: 'hotel', name: '雪乡特色民宿', city: '雪乡', cost: 300, sale: 420, unit: '间夜', pricing: 'fixed', mode: 'rooms', highlights: '火炕体验，含早餐', tags: ['特色', '火炕'] },
      { id: 'r-t1', type: 'ticket', name: '哈尔滨冰雪大世界', city: '哈尔滨', cost: 280, sale: 328, unit: '人', pricing: 'perPerson', mode: 'pax', highlights: '世界最大冰雪主题乐园', tags: ['必去', '冰雪'] },
      { id: 'r-t2', type: 'ticket', name: '亚布力滑雪 3 小时', city: '亚布力', cost: 180, sale: 260, unit: '人', pricing: 'perPerson', mode: 'pax', highlights: '含雪具、雪服、教练指导', tags: ['滑雪', '体验'] },
      { id: 'r-t3', type: 'ticket', name: '雪乡景区门票+观光车', city: '雪乡', cost: 110, sale: 150, unit: '人', pricing: 'perPerson', mode: 'pax', highlights: '含景区换乘车', tags: ['门票'] },
      { id: 'r-c1', type: 'car', name: '33 座旅游大巴（含司机）', city: '哈尔滨', cost: 2200, sale: 2800, unit: '天', pricing: 'fixed', mode: 'manual', highlights: '正规营运资质，含油费过路费', tags: ['大巴'] },
      { id: 'r-c2', type: 'car', name: '7 座商务车（含司机）', city: '哈尔滨', cost: 900, sale: 1200, unit: '天', pricing: 'fixed', mode: 'manual', highlights: '适合小团队，灵活接送', tags: ['商务车'] },
      { id: 'r-m1', type: 'meal', name: '东北特色围餐', city: '哈尔滨', cost: 60, sale: 88, unit: '人/餐', pricing: 'perPerson', mode: 'pax', highlights: '锅包肉、铁锅炖、杀猪菜', tags: ['特色餐'] },
      { id: 'r-g1', type: 'guide', name: '地接导游服务', city: '哈尔滨', cost: 400, sale: 600, unit: '天', pricing: 'fixed', mode: 'manual', highlights: '持证地接，全程讲解', tags: ['导游'] },
      { id: 'r-o1', type: 'other', name: '旅游意外险', city: '通用', cost: 10, sale: 18, unit: '人', pricing: 'perPerson', mode: 'pax', highlights: '保额 20 万，含滑雪责任', tags: ['保险'] }
    ].map(function (r) {
      r.updatedAt = todayISO();
      return r;
    });

    var sampleDays = [
      {
        id: 'd1', title: '抵达哈尔滨 · 中央大街',
        note: '接机后入住酒店，晚餐自理，可自行漫步中央大街。',
        items: [
          { id: 'i1', type: 'car', resourceId: 'r-c1', name: '机场接机', cost: 800, sale: 1000, qty: 1, unit: '次', pricing: 'fixed', mode: 'manual', note: '按次计费' },
          { id: 'i2', type: 'hotel', resourceId: 'r-h1', name: '哈尔滨香格里拉大酒店', cost: 480, sale: 620, qty: 1, unit: '间夜', pricing: 'fixed', mode: 'rooms', note: '按人数自动算房间数（2人/间）' },
          { id: 'i3', type: 'meal', resourceId: 'r-m1', name: '东北特色围餐（欢迎晚宴）', cost: 60, sale: 88, qty: 1, unit: '人/餐', pricing: 'perPerson', mode: 'pax', note: '' }
        ]
      },
      {
        id: 'd2', title: '冰雪大世界 · 太阳岛',
        note: '上午太阳岛雪博会，下午冰雪大世界，晚餐后返回酒店。',
        items: [
          { id: 'i4', type: 'car', resourceId: 'r-c1', name: '市内用车', cost: 2200, sale: 2800, qty: 1, unit: '天', pricing: 'fixed', mode: 'manual', note: '' },
          { id: 'i5', type: 'ticket', resourceId: 'r-t1', name: '哈尔滨冰雪大世界', cost: 280, sale: 328, qty: 1, unit: '人', pricing: 'perPerson', mode: 'pax', note: '' },
          { id: 'i6', type: 'guide', resourceId: 'r-g1', name: '地接导游服务', cost: 400, sale: 600, qty: 1, unit: '天', pricing: 'fixed', mode: 'manual', note: '' }
        ]
      },
      {
        id: 'd3', title: '哈尔滨 → 亚布力 · 滑雪体验',
        note: '车程约 3 小时，下午安排滑雪体验，晚上泡温泉。',
        items: [
          { id: 'i7', type: 'car', resourceId: 'r-c1', name: '哈尔滨至亚布力用车', cost: 2200, sale: 2800, qty: 1, unit: '天', pricing: 'fixed', mode: 'manual', note: '' },
          { id: 'i8', type: 'ticket', resourceId: 'r-t2', name: '亚布力滑雪 3 小时', cost: 180, sale: 260, qty: 1, unit: '人', pricing: 'perPerson', mode: 'pax', note: '' },
          { id: 'i9', type: 'hotel', resourceId: 'r-h2', name: '亚布力温泉度假酒店', cost: 520, sale: 680, qty: 1, unit: '间夜', pricing: 'fixed', mode: 'rooms', note: '按人数自动算房间数' }
        ]
      },
      {
        id: 'd4', title: '亚布力 → 雪乡 · 雪乡夜景',
        note: '上午自由活动，中午前往雪乡，傍晚看雪乡夜景。',
        items: [
          { id: 'i10', type: 'car', resourceId: 'r-c1', name: '亚布力至雪乡用车', cost: 2200, sale: 2800, qty: 1, unit: '天', pricing: 'fixed', mode: 'manual', note: '' },
          { id: 'i11', type: 'ticket', resourceId: 'r-t3', name: '雪乡景区门票+观光车', cost: 110, sale: 150, qty: 1, unit: '人', pricing: 'perPerson', mode: 'pax', note: '' },
          { id: 'i12', type: 'hotel', resourceId: 'r-h3', name: '雪乡特色民宿', cost: 300, sale: 420, qty: 1, unit: '间夜', pricing: 'fixed', mode: 'rooms', note: '火炕房，按人数自动算间数' }
        ]
      },
      {
        id: 'd5', title: '雪乡 → 哈尔滨 · 送机',
        note: '上午自由拍摄，午餐后返回哈尔滨，送机结束行程。',
        items: [
          { id: 'i13', type: 'car', resourceId: 'r-c1', name: '雪乡送机用车', cost: 2200, sale: 2800, qty: 1, unit: '天', pricing: 'fixed', mode: 'manual', note: '' },
          { id: 'i14', type: 'other', resourceId: 'r-o1', name: '旅游意外险', cost: 10, sale: 18, qty: 1, unit: '人', pricing: 'perPerson', mode: 'pax', note: '' }
        ]
      }
    ];

    var sampleQuote = {
      id: 'q-sample', name: '哈尔滨冰雪 5 日游 · 经典全景', destination: '哈尔滨 / 亚布力 / 雪乡',
      startDate: '', adults: 10, children: 0, childPrice: 0,
      singleRoomDiff: 0, singleRoomQty: 0, otherIncome: 0,
      markup: 1.15, status: 'draft',
      days: sampleDays, createdAt: todayISO(), updatedAt: todayISO()
    };

    return {
      version: 2,
      settings: {
        brand: '大东北旅行家', agent: '小马老师', phone: '13800000000',
        slogan: '专注东北地接 · 让旅程更简单', validDays: 7,
        currency: 'CNY', rate: 7.15,
        apiBase: '', apiKey: '', model: ''
      },
      resources: resources,
      quotes: [sampleQuote],
      ui: { activeQuoteId: 'q-sample', activeDayId: 'd1' }
    };
  }

  /** 旧版本数据补齐新字段，确保升级后不丢失已有资源与报价 */
  function migrate(data) {
    if (!data || !Array.isArray(data.resources) || !Array.isArray(data.quotes)) return data;
    data.version = 2;
    data.resources.forEach(function (r) {
      if (!r.mode) r.mode = defaultMode(r.type, r.pricing);
    });
    data.quotes.forEach(function (q) {
      if (q.children === undefined) q.children = 0;
      if (q.childPrice === undefined) q.childPrice = 0;
      if (q.singleRoomDiff === undefined) q.singleRoomDiff = 0;
      if (q.singleRoomQty === undefined) q.singleRoomQty = 0;
      if (q.otherIncome === undefined) q.otherIncome = 0;
      (q.days || []).forEach(function (d) {
        (d.items || []).forEach(function (it) {
          if (!it.mode) it.mode = it.pricing === 'perPerson' ? 'pax' : 'manual';
        });
      });
    });
    return data;
  }

  var cache = null;

  function load() {
    if (cache) return cache;
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.resources) && Array.isArray(parsed.quotes) && parsed.settings) {
          // 补齐可能缺失的字段，兼容旧版本数据
          parsed.settings = Object.assign(defaultData().settings, parsed.settings);
          parsed.ui = parsed.ui || { activeQuoteId: parsed.quotes[0] ? parsed.quotes[0].id : '', activeDayId: '' };
          cache = migrate(parsed);
          save();
          return cache;
        }
      }
    } catch (e) {
      console.warn('读取本地数据失败，使用示例数据：', e);
    }
    cache = defaultData();
    save();
    return cache;
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(cache));
      return true;
    } catch (e) {
      console.error('保存失败：', e);
      return false;
    }
  }

  function reset() {
    cache = defaultData();
    save();
    return cache;
  }

  function replaceAll(data) {
    if (!data || !Array.isArray(data.resources) || !Array.isArray(data.quotes)) {
      throw new Error('数据格式不正确');
    }
    cache = data;
    cache.settings = Object.assign(defaultData().settings, data.settings || {});
    cache.ui = data.ui || { activeQuoteId: '', activeDayId: '' };
    migrate(cache);
    save();
    return cache;
  }

  global.Store = {
    KEY: KEY,
    RES_TYPE_LABEL: RES_TYPE_LABEL,
    MODE_LABEL: MODE_LABEL,
    defaultMode: defaultMode,
    uid: uid,
    deepClone: deepClone,
    todayISO: todayISO,
    load: load,
    save: save,
    reset: reset,
    replaceAll: replaceAll,
    migrate: migrate,
    defaultData: defaultData,
    get db() { return load(); }
  };
})(window);
