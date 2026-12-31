fetch("/auth/logout", { method: "POST" }).then(function (r) { if (!r.ok) throw 0; location.replace("https://b0neh3ad.github.io/#write=out"); })
  .catch(function () { var m = document.getElementById("msg"); m.textContent = "로그아웃하지 못했습니다. 새로고침해 주세요."; m.className = "err"; });
