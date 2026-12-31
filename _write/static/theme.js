// 블로그에서 고른 밝기를 주소 뒤(#theme=dark)로 넘겨받는다. 주소가 달라 저장 공간을 함께 쓸 수 없다.
try {
  var m = location.hash.match(/theme=(light|dark|auto)/), t;
  if (m) { m[1] === "auto" ? localStorage.removeItem("rd-theme") : localStorage.setItem("rd-theme", m[1]); history.replaceState(null, "", location.pathname + location.search); }
  t = localStorage.getItem("rd-theme"); if (t === "light" || t === "dark") document.documentElement.dataset.theme = t;
} catch (e) {}
