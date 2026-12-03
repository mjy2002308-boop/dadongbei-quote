/* exporter.js — 导出：打印/PDF、长图、分享文案 */
(function (global) {
  'use strict';

  function saveBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function downloadJSON(obj, filename) {
    saveBlob(new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json;charset=utf-8' }), filename);
  }

  function loadHtml2Canvas() {
    return new Promise(function (resolve, reject) {
      if (global.html2canvas) return resolve(global.html2canvas);
      var script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js';
      script.onload = function () {
        if (global.html2canvas) resolve(global.html2canvas);
        else reject(new Error('长图组件加载失败'));
      };
      script.onerror = function () {
        reject(new Error('无法联网加载长图组件，请改用「打印 / 存为 PDF」'));
      };
      document.head.appendChild(script);
    });
  }

  function exportLongImage(element, filename, onProgress) {
    if (!element) return Promise.reject(new Error('没有可导出的报价单'));
    return loadHtml2Canvas().then(function (html2canvas) {
      if (onProgress) onProgress('正在生成长图…');
      return html2canvas(element, {
        backgroundColor: '#ffffff',
        scale: Math.min(2, (global.devicePixelRatio || 1) * 1.5),
        useCORS: true,
        logging: false,
        windowWidth: element.scrollWidth,
        height: element.scrollHeight
      });
    }).then(function (canvas) {
      return new Promise(function (resolve, reject) {
        canvas.toBlob(function (blob) {
          if (!blob) return reject(new Error('图片生成失败'));
          saveBlob(blob, filename);
          resolve(true);
        }, 'image/png');
      });
    });
  }

  function shareText(quote, settings, stats) {
    var days = (quote.days || []).map(function (d, i) {
      return 'D' + (i + 1) + ' ' + d.title;
    }).join('\n');
    return [
      '【' + (settings.brand || '大东北旅行家') + '】' + quote.name,
      '目的地：' + quote.destination,
      '行程天数：' + quote.days.length + ' 天',
      '出发日期：' + quote.startDate || '待定',
      '成团人数：' + quote.adults + ' 人',
      '',
      '行程概览：',
      days,
      '',
      '参考报价：' + global.Pricing.money(stats.perPersonPrice) + ' / 人',
      '报价有效期：' + (settings.validDays || 7) + ' 天',
      '',
      '定制师：' + (settings.agent || '') + '  电话：' + (settings.phone || ''),
      '（价格以最终确认件为准）'
    ].join('\n');
  }

  function copyText(text) {
    if (global.navigator && navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        ok ? resolve() : reject(new Error('复制失败'));
      } catch (e) {
        document.body.removeChild(ta);
        reject(e);
      }
    });
  }

  global.Exporter = {
    downloadJSON: downloadJSON,
    exportLongImage: exportLongImage,
    shareText: shareText,
    copyText: copyText,
    print: function () { global.print(); }
  };
})(window);
