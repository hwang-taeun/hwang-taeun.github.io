/*
 * 사이트 검색 — 프로젝트·스킬 페이지 본문까지 키워드로 찾기
 *
 * 사용법: 페이지에 아래 두 줄만 넣으면 됩니다.
 *   <div class="site-search" data-index="/search.json"></div>
 *   <script src="/assets/search.js" defer></script>
 *
 * 동작
 *  - search.json(Jekyll 자동 생성)에 적힌 페이지를 처음 검색할 때 한 번 받아 와서 본문을 색인
 *  - 받은 색인은 sessionStorage 에 저장 → 같은 탭에서는 다시 받지 않음
 *  - 띄어쓰기로 여러 단어 입력 시 모두 들어 있는 항목만 (AND)
 *  - 결과 클릭 시 해당 페이지로 이동하며 키워드 위치로 스크롤·강조 (#:~:text= 텍스트 조각)
 *  - 단축키: "/" 검색창으로 이동, ↑↓ 선택, Enter 열기, Esc 닫기
 */
(function () {
  "use strict";

  var CACHE_KEY = "site-search-v1";
  var MAX_RESULTS = 30;

  var box = document.querySelector(".site-search");
  if (!box) return;

  var indexUrl = box.getAttribute("data-index") || "/search.json";

  box.innerHTML =
    '<div class="ss-field">' +
    '  <svg class="ss-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>' +
    '  <input type="search" class="ss-input" placeholder="프로젝트·스킬 검색 (예: WAF, Galera, 인증서, PAM)" ' +
    '         autocomplete="off" spellcheck="false" aria-label="프로젝트·스킬 검색" />' +
    '  <kbd class="ss-kbd">/</kbd>' +
    "</div>" +
    '<div class="ss-status" aria-live="polite"></div>' +
    '<ul class="ss-results" role="listbox"></ul>';

  var input = box.querySelector(".ss-input");
  var statusEl = box.querySelector(".ss-status");
  var list = box.querySelector(".ss-results");

  var docs = null;       // 색인된 문서 목록
  var loading = null;    // 색인 중인 Promise
  var active = -1;       // 키보드로 선택된 결과
  var current = [];      // 현재 결과

  /* ---------- 색인 만들기 ---------- */

  function norm(s) {
    return (s || "").replace(/\s+/g, " ").trim();
  }

  function cleanUrl(u) {
    return u.replace(/index\.html$/, "");
  }

  function kindOf(url) {
    if (url.indexOf("/projects/") === 0) return "프로젝트";
    if (url.indexOf("/skills/") === 0) return "스킬";
    return "목록";
  }

  function textOf(el) {
    if (!el) return "";
    var c = el.cloneNode(true);
    c.querySelectorAll("script, style, nav, .side-toc, .back-link, .to-toc, .site-search, .tagline").forEach(function (n) {
      n.remove();
    });
    // 표 칸·목록이 붙어 버리지 않게 텍스트 조각 사이에 공백을 넣어 이어 붙임
    var parts = [];
    var walker = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) parts.push(walker.currentNode.nodeValue);
    return norm(parts.join(" "));
  }

  function parsePage(url, html) {
    var d = new DOMParser().parseFromString(html, "text/html");
    var out = [];

    // skill.html / projects.html → 상세 페이지가 없는 항목만 개별 결과로
    if (url === "/skill.html") {
      d.querySelectorAll("li[id^='skill-']").forEach(function (li) {
        if (li.querySelector("a")) return; // 상세 페이지가 따로 색인됨
        var group = li.closest("ul") && li.closest("ul").previousElementSibling;
        out.push({
          url: url + "#" + li.id,
          title: norm(li.textContent),
          desc: group ? norm(group.textContent) : "",
          body: "",
          kind: "스킬 목록"
        });
      });
      return out;
    }
    if (url === "/projects.html") {
      d.querySelectorAll("article.project[id]").forEach(function (a) {
        if (a.querySelector(".detail-link a")) return;
        var h = a.querySelector("h3");
        out.push({
          url: url + "#" + a.id,
          title: h ? norm(h.textContent) : a.id,
          desc: "",
          body: textOf(a),
          kind: "프로젝트 목록"
        });
      });
      return out;
    }

    var main = d.querySelector("main") || d.body;
    var h1 = main && main.querySelector("h1");
    var title = h1 ? norm(h1.textContent) : norm((d.title || url).replace(/\s*[—-]\s*황태운\s*$/, ""));
    var meta = d.querySelector('meta[name="description"]');
    out.push({
      url: url,
      title: title,
      desc: meta ? norm(meta.getAttribute("content")) : "",
      body: textOf(main),
      kind: kindOf(url)
    });
    return out;
  }

  function loadIndex() {
    if (docs) return Promise.resolve(docs);
    if (loading) return loading;

    try {
      var cached = sessionStorage.getItem(CACHE_KEY);
      if (cached) {
        docs = JSON.parse(cached);
        return Promise.resolve(docs);
      }
    } catch (e) { /* 저장소 사용 불가 → 그냥 새로 받음 */ }

    setStatus("검색 색인을 불러오는 중…");
    loading = fetch(indexUrl)
      .then(function (r) {
        if (!r.ok) throw new Error(indexUrl + " " + r.status);
        return r.json();
      })
      .then(function (urls) {
        var seen = {};
        urls = urls.map(cleanUrl).filter(function (u) {
          if (seen[u]) return false;
          seen[u] = true;
          return true;
        });
        return Promise.all(
          urls.map(function (u) {
            return fetch(u)
              .then(function (r) { return r.ok ? r.text() : ""; })
              .then(function (html) { return html ? parsePage(u, html) : []; })
              .catch(function () { return []; });
          })
        );
      })
      .then(function (parts) {
        docs = [].concat.apply([], parts);
        try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(docs)); } catch (e) {}
        setStatus("");
        return docs;
      })
      .catch(function (err) {
        loading = null;
        setStatus("검색 색인을 불러오지 못했습니다. (" + err.message + ")");
        throw err;
      });
    return loading;
  }

  /* ---------- 검색 ---------- */

  function score(doc, terms) {
    var t = doc.title.toLowerCase();
    var m = doc.desc.toLowerCase();
    var b = doc.body.toLowerCase();
    var total = 0;
    for (var i = 0; i < terms.length; i++) {
      var w = terms[i];
      var inT = t.indexOf(w) !== -1;
      var inM = m.indexOf(w) !== -1;
      var nB = count(b, w);
      if (!inT && !inM && !nB) return 0; // 모든 단어가 있어야 함
      total += (inT ? 10 : 0) + (inM ? 4 : 0) + Math.min(nB, 10);
    }
    return total;
  }

  function count(hay, needle) {
    var n = 0, i = 0;
    while ((i = hay.indexOf(needle, i)) !== -1) { n++; i += needle.length; }
    return n;
  }

  function search(q) {
    var terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    return docs
      .map(function (d) { return { doc: d, s: score(d, terms) }; })
      .filter(function (r) { return r.s > 0; })
      .sort(function (a, b) { return b.s - a.s; })
      .slice(0, MAX_RESULTS)
      .map(function (r) { return r.doc; });
  }

  /* ---------- 표시 ---------- */

  function esc(s) {
    return s.replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function reEsc(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function mark(text, terms) {
    var safe = esc(text);
    if (!terms.length) return safe;
    var re = new RegExp("(" + terms.map(function (t) { return reEsc(esc(t)); }).join("|") + ")", "gi");
    return safe.replace(re, "<mark>$1</mark>");
  }

  // 본문에서 첫 번째 키워드 주변 문장을 잘라 보여 줌
  function snippet(doc, terms) {
    var src = doc.body || doc.desc;
    var low = src.toLowerCase();
    var pos = -1;
    for (var i = 0; i < terms.length && pos === -1; i++) pos = low.indexOf(terms[i]);
    if (pos === -1) return doc.desc ? doc.desc.slice(0, 120) : src.slice(0, 120);
    var start = Math.max(0, pos - 45);
    var end = Math.min(src.length, pos + 85);
    return (start > 0 ? "…" : "") + src.slice(start, end) + (end < src.length ? "…" : "");
  }

  // 이동한 페이지에서 키워드 위치로 스크롤·강조 (Chrome·Edge·Safari·Firefox 131+)
  function linkFor(doc, terms) {
    var body = (doc.body || "").toLowerCase();
    var hit = null;
    for (var i = 0; i < terms.length; i++) {
      if (body.indexOf(terms[i]) !== -1) { hit = terms[i]; break; }
    }
    if (!hit) return doc.url;
    var frag = ":~:text=" + encodeURIComponent(hit).replace(/-/g, "%2D");
    return doc.url + (doc.url.indexOf("#") === -1 ? "#" : "") + frag;
  }

  function render(q) {
    var terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    current = search(q);
    active = -1;

    if (!current.length) {
      list.innerHTML = "";
      setStatus('"' + q + '" 검색 결과가 없습니다.');
      box.classList.add("open");
      return;
    }

    setStatus(current.length + "건" + (current.length === MAX_RESULTS ? " 이상" : ""));
    list.innerHTML = current
      .map(function (d, i) {
        return (
          '<li role="option" id="ss-opt-' + i + '">' +
          '<a href="' + esc(linkFor(d, terms)) + '">' +
          '<span class="ss-kind ss-kind-' + (d.kind.indexOf("프로젝트") === 0 ? "p" : "s") + '">' + esc(d.kind) + "</span>" +
          '<span class="ss-title">' + mark(d.title, terms) + "</span>" +
          '<span class="ss-snippet">' + mark(snippet(d, terms), terms) + "</span>" +
          "</a></li>"
        );
      })
      .join("");
    box.classList.add("open");
  }

  function setStatus(msg) {
    statusEl.textContent = msg;
  }

  function close() {
    box.classList.remove("open");
    active = -1;
  }

  function move(delta) {
    var items = list.querySelectorAll("li");
    if (!items.length) return;
    if (active >= 0) items[active].classList.remove("active");
    active = (active + delta + items.length) % items.length;
    items[active].classList.add("active");
    items[active].scrollIntoView({ block: "nearest" });
    input.setAttribute("aria-activedescendant", items[active].id);
  }

  /* ---------- 이벤트 ---------- */

  var timer;
  input.addEventListener("input", function () {
    clearTimeout(timer);
    var q = input.value.trim();
    if (!q) { list.innerHTML = ""; setStatus(""); close(); return; }
    timer = setTimeout(function () {
      loadIndex().then(function () {
        if (input.value.trim() === q) render(q);
      });
    }, 150);
  });

  // 검색창에 들어가면 미리 색인 받기
  input.addEventListener("focus", function () {
    loadIndex().catch(function () {});
    if (input.value.trim() && current.length) box.classList.add("open");
  });

  input.addEventListener("keydown", function (e) {
    if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
    else if (e.key === "Enter") {
      var items = list.querySelectorAll("li a");
      var target = items[active >= 0 ? active : 0];
      if (target) { e.preventDefault(); window.location.href = target.href; }
    } else if (e.key === "Escape") {
      if (input.value) { input.value = ""; list.innerHTML = ""; setStatus(""); }
      close();
      input.blur();
    }
  });

  document.addEventListener("keydown", function (e) {
    var tag = (e.target.tagName || "").toLowerCase();
    if (e.key === "/" && tag !== "input" && tag !== "textarea" && !e.target.isContentEditable) {
      e.preventDefault();
      input.focus();
      input.select();
    }
  });

  document.addEventListener("click", function (e) {
    if (!box.contains(e.target)) close();
  });
})();
