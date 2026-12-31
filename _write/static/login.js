var q = new URLSearchParams(location.search), m = document.getElementById("msg");
var text = q.has("denied") ? q.get("denied") + " 계정에는 글쓰기 권한이 없습니다." : q.has("error") ? "로그인하지 못했습니다. 다시 시도해 주세요." : "";
if (text) { m.textContent = text; m.className = "err"; m.setAttribute("role", "alert"); }
