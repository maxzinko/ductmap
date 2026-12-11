// Fills <svg data-shape="cookie12" data-fill="#2e9b5a"> with the M3 status shapes (same formula as src/lib/shapes.ts).
(function () {
  var S = {
    flower: { n: 8, rin: .76, m: 'fat', q: 1.7 }, clover4: { n: 4, rin: .68, m: 'fat', q: 2.4 },
    sunny: { n: 8, rin: .84, m: 'thin', q: 1.5 }, cookie12: { n: 12, rin: .89, m: 'sin', q: 1 }
  };
  function d(name, rot) {
    var s = S[name], out = '';
    for (var k = 0; k < 144; k++) {
      var th = k / 144 * Math.PI * 2, u = (1 + Math.cos(s.n * th)) / 2;
      var f = s.m === 'fat' ? 1 - Math.pow(1 - u, s.q) : s.m === 'thin' ? Math.pow(u, s.q) : u;
      var r = 50 * (s.rin + (1 - s.rin) * f), a = th + (rot || 0) * Math.PI / 180 - Math.PI / 2;
      out += (k ? 'L' : 'M') + (50 + r * Math.cos(a)).toFixed(1) + ' ' + (50 + r * Math.sin(a)).toFixed(1);
    }
    return out + 'Z';
  }
  document.querySelectorAll('svg[data-shape]').forEach(function (el) {
    el.setAttribute('viewBox', '0 0 100 100');
    el.innerHTML = '<path fill="' + (el.dataset.fill || 'currentColor') + '" d="' + d(el.dataset.shape, +el.dataset.rot || 0) + '"/>' + (el.innerHTML || '');
  });
})();
// Fills <svg data-mark="light|dark|violet|white|pale"> with the three bars (h = 12, gaps h/4, a 42 square).
(function () {
  var SETS = {
    light: ['#5a3cf0', '#f2a33a', '#2e9b5a'], dark: ['#aca0fb', '#f3bf48', '#82b97a'], violet: ['#ffffff', '#ffb963', '#73dc93'],
    white: ['#fff', '#fff', '#fff'], pale: ['#e4dfff', '#e4dfff', '#e4dfff'], ghost: ['#6a4ffc', '#6a4ffc', '#6a4ffc']
  };
  var B = [[0, 0, 30], [9, 15, 33], [0, 30, 24]];
  function pill(x, y, w) { return 'M' + (x + 6) + ' ' + y + 'h' + (w - 12) + 'a6 6 0 0 1 0 12h' + -(w - 12) + 'a6 6 0 0 1 0-12z'; }
  document.querySelectorAll('svg[data-mark]').forEach(function (el) {
    var c = SETS[el.dataset.mark] || SETS.light;
    el.setAttribute('viewBox', '0 0 42 42');
    el.innerHTML = B.map(function (b, i) { return '<path fill="' + c[i] + '" d="' + pill(b[0], b[1], b[2]) + '"/>'; }).join('');
  });
})();
