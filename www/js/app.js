/* BagFit — UI controller (vanilla JS, offline PWA). */
(function () {
  "use strict";
  var core = window.BagFitCore;
  var AIRLINES = null, RULES = null, META = null;

  function lsGet(k, fb) { try { var v = localStorage.getItem(k); return v === null ? fb : JSON.parse(v); } catch (e) { return fb; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } }

  var state = {
    tab: "check",
    lang: lsGet("bf_lang", (navigator.language || "").toLowerCase().indexOf("ko") === 0 ? "ko" : "en"),
    theme: lsGet("bf_theme", "system"),
    dimUnit: lsGet("bf_dim", "cm"),
    wtUnit: lsGet("bf_wt", "kg"),
    check: { h: "55", w: "40", d: "20", wt: "9", airlineId: "ryanair", tierId: "priority", hasResult: false },
    air: { q: "", filter: "all", detail: null },
    rules: { open: null },
    my: { editing: null },
    bags: lsGet("bf_bags", []),
    recent: lsGet("bf_recent", []),
    modal: null
  };
  if (!Array.isArray(state.bags)) state.bags = [];
  if (!Array.isArray(state.recent)) state.recent = [];

  var detailOpens = 0, lastInterstitialAt = 0;

  /* ---------------- helpers ---------------- */
  function L(en, ko) { return state.lang === "ko" ? ko : en; }
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); }
  function num(v, d) { if (!isFinite(v)) return "–"; var f = Math.pow(10, d == null ? 1 : d); return String(Math.round(v * f) / f); }
  function toast(msg) { var el = $("toast"); if (!el) return; el.textContent = msg; el.classList.add("show"); clearTimeout(toast._t); toast._t = setTimeout(function () { el.classList.remove("show"); }, 1800); }
  function setPath(path, val) { var p = path.split("."), o = state; for (var i = 0; i < p.length - 1; i++) o = o[p[i]]; o[p[p.length - 1]] = val; }
  function uid() { return "b" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }
  function lb(obj, base) { if (!obj) return ""; if (state.lang === "ko" && obj[base + "Ko"]) return obj[base + "Ko"]; return obj[base] || ""; }
  function fmtDim(cm) { return state.dimUnit === "in" ? num(cm / 2.54, 1) + " in" : num(cm, 1) + " cm"; }
  function fmtWt(kg) { return kg == null ? "–" : (state.wtUnit === "lb" ? num(kg / 0.45359237, 1) + " lb" : num(kg, 1) + " kg"); }
  function dimStr(cmArr) { return cmArr.map(function (c) { return num(c, 1); }).join("×") + " " + state.dimUnit; }
  function airline(id) { for (var i = 0; i < AIRLINES.length; i++) if (AIRLINES[i].id === id) return AIRLINES[i]; return AIRLINES[0]; }
  function tierOf(a, id) { for (var i = 0; i < a.tiers.length; i++) if (a.tiers[i].id === id) return a.tiers[i]; return a.tiers[0]; }
  function typeLabel(t) { return ({ lcc: L("Low-cost (LCC)", "저가항공 (LCC)"), fsc: L("Full-service", "대형 항공사") })[t] || t; }
  function filterLabel(f) { return ({ all: L("All", "전체"), europe: L("Europe LCC", "유럽 LCC"), asia: L("Asia", "아시아"), "north-america": L("North America", "북미"), "middle-east": L("Middle East", "중동") })[f] || f; }

  /* ---------------- theme ---------------- */
  var mql = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  function applyTheme() {
    var eff = state.theme === "system" ? ((mql && mql.matches) ? "dark" : "light") : state.theme;
    document.documentElement.setAttribute("data-theme", eff);
    var btn = $("themeBtn"); if (btn) btn.textContent = state.theme === "system" ? (eff === "dark" ? "◐" : "☼") : (state.theme === "dark" ? "☾" : "☀");
    var meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.setAttribute("content", eff === "dark" ? "#0c1320" : "#0b6bcb");
  }
  if (mql) { var onScheme = function () { if (state.theme === "system") applyTheme(); }; if (mql.addEventListener) mql.addEventListener("change", onScheme); else if (mql.addListener) mql.addListener(onScheme); }

  /* ---------------- shell ---------------- */
  function renderShell() {
    document.documentElement.lang = state.lang;
    $("appSubtitle").textContent = L("Cabin bag & baggage checker", "기내·위탁 수하물 규격 체커");
    $("dimBtn").textContent = state.dimUnit;
    $("wtBtn").textContent = state.wtUnit;
    $("langBtn").textContent = state.lang === "ko" ? "EN" : "한";
    $("adTitle").textContent = L("Banner ad placement (test)", "배너 광고 자리 (테스트)");
    $("adSub").textContent = L("Fixed at the bottom · never covers safety or rule info · no real ad requests", "하단 고정 · 안전·규정 정보를 가리지 않음 · 실제 광고 요청 없음");
    applyTheme();
    var tabs = [["check", "✓", L("Check", "확인")], ["airlines", "✈", L("Airlines", "항공사")], ["rules", "§", L("Rules", "규정")], ["my", "🧳", L("My Bag", "내 가방")]];
    $("bottomnav").innerHTML = tabs.map(function (t) {
      return '<button type="button" data-set="tab=' + t[0] + '" ' + (state.tab === t[0] ? 'aria-current="page"' : "") + '><span class="ico" aria-hidden="true">' + t[1] + '</span>' + t[2] + "</button>";
    }).join("");
  }

  /* ================================================================== *
   * CHECK TAB
   * ================================================================== */
  function currentBag() { var c = state.check; return core.makeBag(c.h, c.w, c.d, c.wt, state.dimUnit, state.wtUnit); }

  function statusInfo(v) {
    if (v.status === "ok") return { cls: "ok", big: L("Fits in the cabin", "기내 반입 가능"), label: L("OK", "가능") };
    if (v.status === "conditional") return { cls: "conditional", big: L("Fits with an add-on", "조건부 — 추가 구매 필요"), label: L("CONDITIONAL", "조건부") };
    return { cls: "fail", big: L("Does not fit as cabin bag", "기내 반입 불가"), label: L("NOT ALLOWED", "불가") };
  }
  function sideLabel(side) { return ({ largest: L("largest side", "가장 긴 변"), middle: L("middle side", "중간 변"), smallest: L("smallest side", "가장 짧은 변") })[side] || side; }

  function svgBarsHtml(bagSorted, limitSorted) {
    var labels = [L("Smallest", "짧은 변"), L("Middle", "중간 변"), L("Largest", "긴 변")];
    var max = Math.max(bagSorted[2], limitSorted[2], 1) * 1.08;
    var rows = "";
    for (var i = 2; i >= 0; i--) {
      var b = bagSorted[i], l = limitSorted[i] || 1;
      var bw = Math.min(100, b / max * 100), lw = Math.min(100, l / max * 100);
      rows += '<div class="bar-row"><div class="bl">' + labels[i] + '</div><div class="bar-track"><div class="bar-fill' + (b > l + 1e-9 ? " over" : "") + '" style="width:' + bw.toFixed(1) + '%"></div><div class="bar-limit" style="left:' + lw.toFixed(1) + '%"></div></div>' +
        '<div class="bv">' + fmtDim(b) + " / " + fmtDim(l) + "</div></div>";
    }
    return '<div class="bars">' + rows + '</div><div class="bar-legend">' + L("Bar = your bag · line = airline limit (sides sorted small → large)", "막대 = 내 가방 · 선 = 항공사 한도 (세 변을 짧은 순으로 정렬)") + "</div>";
  }

  function reasonsHtml(v) {
    if (!v.reasons || !v.reasons.length) return "";
    return '<ul class="reason-list">' + v.reasons.map(function (r) {
      if (r.type === "dim") return "<li><span>" + esc(sideLabel(r.side) + " " + fmtDim(r.bagCm) + " &gt; " + L("limit", "한도") + " " + fmtDim(r.limitCm)) + "</span><b>+" + esc(fmtDim(r.overCm)) + "</b></li>";
      if (r.type === "weight") return "<li><span>" + esc(L("Weight", "무게") + " " + fmtWt(r.bagKg) + " &gt; " + L("limit", "한도") + " " + fmtWt(r.limitKg)) + "</span><b>+" + esc(fmtWt(r.overKg)) + "</b></li>";
      if (r.type === "weightUnknown") return "<li><span>" + esc(L("Weight not entered — limit is ", "무게 미입력 — 한도 ") + fmtWt(r.limitKg)) + "</span></li>";
      return "";
    }).join("") + "</ul>";
  }

  function allowanceTable(a, t) {
    var h = '<div class="table-wrap"><table><thead><tr><th>' + L("Allowance in this fare", "이 운임의 허용 규격") + '</th><th>' + L("Size", "크기") + "</th><th>" + L("Weight", "무게") + "</th></tr></thead><tbody>";
    t.items.forEach(function (it) {
      h += "<tr><td>" + esc(lb(it, "label")) + (it.underSeat ? ' <span class="badge gray">' + L("under seat", "좌석 아래") + "</span>" : "") + '</td><td class="num">' + esc(dimStr(it.maxCm)) + '</td><td class="num">' + (t.combinedMaxKg != null ? esc(fmtWt(t.combinedMaxKg)) + " " + L("combined", "합산") : (it.maxKg != null ? esc(fmtWt(it.maxKg)) : L("not published", "미공시"))) + "</td></tr>";
    });
    (t.addOns || []).forEach(function (ad) {
      h += "<tr><td>＋ " + esc(lb(ad, "label")) + ' <span class="badge warn">' + L("paid add-on", "유료 추가") + '</span></td><td class="num">' + esc(dimStr(ad.maxCm)) + '</td><td class="num">' + (ad.maxKg != null ? esc(fmtWt(ad.maxKg)) : "–") + "</td></tr>";
    });
    h += "</tbody></table></div>";
    return h;
  }

  function checkedTable(t) {
    if (!t.checkedBags || !t.checkedBags.length) return "";
    var h = '<div class="table-wrap"><table><thead><tr><th>' + L("Checked baggage option", "위탁 수하물") + '</th><th>' + L("Max kg", "최대 무게") + "</th><th>" + L("Included", "포함") + "</th></tr></thead><tbody>";
    t.checkedBags.forEach(function (c) {
      h += "<tr><td>" + esc(lb(c, "label")) + (c.maxPieces > 1 && lb(c, "label").indexOf("×") < 0 ? " ×" + c.maxPieces : "") + '</td><td class="num">' + (c.maxKg > 0 ? esc(fmtWt(c.maxKg)) : "–") + '</td><td>' + (c.included ? '<span class="badge ok">' + L("included", "포함") + "</span>" : '<span class="badge warn">' + L("paid", "유료") + "</span>") + "</td></tr>";
    });
    return h + "</tbody></table></div>";
  }

  function alternativesHtml(v, a, bag) {
    var lines = [];
    if (v.status === "conditional" && v.addOn) {
      lines.push('<b>' + esc(lb(v.addOn, "label")) + "</b> (" + esc(dimStr(v.addOn.maxCm)) + (v.addOn.maxKg != null ? " / " + esc(fmtWt(v.addOn.maxKg)) : "") + ") — " + esc(lb(v.addOn, "note")));
    }
    // another fare tier of the same airline that works without add-ons
    if (v.status === "fail") {
      for (var i = 0; i < a.tiers.length; i++) {
        var t2 = a.tiers[i];
        if (t2.id === v.tier.id) continue;
        var j = core.judge(bag, t2);
        if (j.status === "ok") { lines.push(L("Fare option: ", "운임 옵션: ") + "<b>" + esc(lb(t2, "label")) + "</b> " + L("fits this bag", "에 이 가방이 맞습니다")); break; }
      }
    }
    if (v.checkedAlternative) {
      lines.push(L("Checked bag: ", "위탁 수하물: ") + "<b>" + esc(lb(v.checkedAlternative, "label")) + "</b> (" + esc(fmtWt(v.checkedAlternative.maxKg)) + (v.checkedAlternative.included ? ", " + L("included", "포함") : ", " + L("paid", "유료")) + ")" + (v.checkedAlternative.note ? " — " + esc(lb(v.checkedAlternative, "note")) : ""));
    }
    if (!lines.length) return "";
    return '<div class="section-title">' + L("What you can do", "대안") + '</div><ul class="reason-list">' + lines.map(function (l) { return "<li style=\"display:block\">" + l + "</li>"; }).join("") + "</ul>";
  }

  function verdictHtml() {
    var a = airline(state.check.airlineId), t = tierOf(a, state.check.tierId);
    var bag = currentBag();
    if (!bag) return '<p class="muted">' + L("Enter height, width and depth to check your bag.", "높이·너비·깊이를 입력하면 판정합니다.") + "</p>";
    var v = core.buildVerdict(bag, a, t), s = statusInfo(v);
    var sub = "";
    if (v.status === "ok") {
      sub = esc(lb(v.matchedItem, "label") + " · " + dimStr(v.matchedItem.maxCm)) + (v.check.limitKg != null ? " · " + L("limit", "한도") + " " + fmtWt(v.check.limitKg) : " · " + L("no weight limit published", "무게 제한 미공시"));
      if (v.matchedItem.underSeat) sub += " · " + L("must fit under the seat", "좌석 아래에 들어가야 함");
    } else if (v.status === "conditional") {
      sub = esc(L("Not covered by the free allowance, but fits with: ", "무료 허용량은 아니지만 다음 옵션으로 가능: ") + lb(v.addOn, "label"));
    } else if (v.primary) {
      sub = esc(L("Free limit: ", "무료 한도: ") + lb(v.primary, "label") + " (" + dimStr(v.primary.maxCm) + (v.check && v.check.limitKg != null ? " / " + fmtWt(v.check.limitKg) : "") + ")");
    }
    var h = '<div class="status ' + s.cls + '"><div class="st-label">' + esc(s.label) + ' · ' + esc(a.name) + " — " + esc(lb(t, "label")) + '</div><div class="st-big">' + esc(s.big) + '</div><div class="st-sub">' + sub + "</div>" + reasonsHtml(v) + "</div>";
    // bars
    var cmp = v.status === "ok" ? v.check : (v.status === "conditional" ? v.addOnCheck : v.check);
    if (cmp && cmp.bagSorted && cmp.limitSorted) h += '<div class="card" style="margin-bottom:10px;padding:12px 14px"><div class="section-title" style="margin-top:0">' + L("Bag vs allowance", "가방 vs 허용 크기") + "</div>" + svgBarsHtml(cmp.bagSorted, cmp.limitSorted) + "</div>";
    h += (v.status !== "ok" ? alternativesHtml(v, a, bag) : "");
    h += '<div class="section-title">' + L("Allowance", "허용 규격") + "</div>" + allowanceTable(a, t);
    if (t.combinedMaxKg != null) h += '<p class="note">' + L("Combined weight limit of ", "합산 무게 한도 ") + esc(fmtWt(t.combinedMaxKg)) + L(" applies to the carry-on bag and personal item together.", "이 기내 가방과 개인 소품을 합친 무게입니다.") + "</p>";
    h += '<p class="note">' + esc(lb(t, "notes")) + "</p>";
    h += checkedTable(t);
    h += '<details><summary>' + L("Notes, sources & checked date", "참고·출처·확인일") + "</summary><p class=\"small\">" + esc(a.globalNotes ? (state.lang === "ko" && a.globalNotesKo ? a.globalNotesKo : a.globalNotes) : "") + "</p><ul class=\"src-list\">" +
      a.sources.map(function (s) { return '<li><a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.label) + "</a> · " + L("checked", "확인일") + " " + esc(s.checked) + "</li>"; }).join("") + "</ul>" +
      '<p class="tiny muted">' + L("Airline source checked ", "항공사 출처 확인일 ") + a.checked + " · " + L("next review due ", "다음 검토일 ") + a.reviewDue + "</p></details>";
    h += '<div class="row" style="margin-top:10px"><button type="button" class="btn small" data-act="shareVerdict">' + L("Share result", "결과 공유") + '</button><button type="button" class="btn small" data-act="openAirline:' + a.id + '">' + L("Airline details", "항공사 상세") + '</button><button type="button" class="btn small" data-act="saveBagFromCheck">' + L("Save this bag", "이 가방 저장") + '</button></div>';
    h += '<p class="tiny muted" style="margin-top:8px">' + L("Checked ", "확인일 ") + a.checked + " · " + L("Rules may change — confirm with your airline before you fly. Not affiliated with any airline.", "규정은 바뀔 수 있으니 출발 전 항공사에서 확인하세요. 어떤 항공사와도 제휴 관계가 없습니다.") + "</p>";
    return h;
  }

  function renderCheck() {
    var c = state.check, a = airline(c.airlineId), t = tierOf(a, c.tierId), h = "";
    h += '<section class="card"><h2>' + L("Your bag", "내 가방") + "</h2>";
    if (state.bags.length) {
      h += '<div class="chips">' + state.bags.map(function (b, i) { return '<button type="button" class="chip sm" data-act="loadBag:' + i + '">🧳 ' + esc(b.name) + " · " + esc(b.cm.map(function (x) { return num(x, 1); }).join("×")) + "</button>"; }).join("") + "</div>";
    }
    h += '<div class="grid3"><div class="field"><label>' + L("Height", "높이") + " (" + state.dimUnit + ')</label><input type="text" inputmode="decimal" data-bind="check.h" data-recheck="1" value="' + esc(c.h) + '" placeholder="55"></div>' +
      '<div class="field"><label>' + L("Width", "너비") + " (" + state.dimUnit + ')</label><input type="text" inputmode="decimal" data-bind="check.w" data-recheck="1" value="' + esc(c.w) + '" placeholder="40"></div>' +
      '<div class="field"><label>' + L("Depth", "깊이") + " (" + state.dimUnit + ')</label><input type="text" inputmode="decimal" data-bind="check.d" data-recheck="1" value="' + esc(c.d) + '" placeholder="20"></div></div>';
    h += '<div class="grid2"><div class="field"><label>' + L("Weight (optional)", "무게 (선택)") + " (" + state.wtUnit + ')</label><input type="text" inputmode="decimal" data-bind="check.wt" data-recheck="1" value="' + esc(c.wt) + '" placeholder="9"></div>' +
      '<div class="field"><label>&nbsp;</label><div class="unit-hint">' + L("Include wheels & handles if the airline says so.", "항공사가 바퀴·손잡이 포함이라고 하면 포함해 재세요.") + "</div></div></div></section>";

    h += '<section class="card"><h2>' + L("Airline & fare", "항공사·운임") + '</h2>';
    h += '<div class="field"><label>' + L("Airline", "항공사") + '</label><select data-bind="check.airlineId" data-rerender="1">' + AIRLINES.map(function (x) { return '<option value="' + x.id + '"' + (x.id === c.airlineId ? " selected" : "") + ">" + esc(L(x.name, x.nameKo) + " (" + x.iata + ")") + "</option>"; }).join("") + "</select></div>";
    h += '<div class="chips">' + a.tiers.map(function (tt) { return '<button type="button" class="chip" data-set="check.tierId=' + tt.id + '" aria-pressed="' + (tt.id === c.tierId) + '">' + esc(lb(tt, "label")) + "</button>"; }).join("") + "</div>";
    h += '<p class="note" style="margin-top:0">' + esc(L("Free allowance: ", "무료 기내 허용: ") + (state.lang === "ko" ? a.summary.freeKo : a.summary.free)) + "</p></section>";

    h += '<button type="button" class="btn primary block" data-act="checkNow" style="margin-bottom:12px">' + L("Check my bag", "수하물 확인") + "</button>";
    h += '<section class="card" id="resultCard" aria-live="polite">' + (c.hasResult ? verdictHtml() : '<p class="muted" style="margin:0">' + L("Press Check to see if your bag fits this fare — instantly, offline.", "확인을 누르면 이 운임 기준으로 즉시 판정합니다(오프라인).") + "</p>") + "</section>";
    $("view").innerHTML = h;
  }
  function updateCheckResult() {
    if (!state.check.hasResult) return;
    var el = $("resultCard"); if (el) el.innerHTML = verdictHtml();
  }

  /* ================================================================== *
   * AIRLINES TAB
   * ================================================================== */
  function filteredAirlines() {
    var q = (state.air.q || "").trim().toLowerCase(), f = state.air.filter;
    return AIRLINES.filter(function (a) {
      if (f !== "all") {
        if (f === "europe") { if (a.regions.indexOf("europe") < 0 || a.type !== "lcc") return false; }
        else if (f === "asia") { if (a.regions.indexOf("asia") < 0) return false; }
        else if (f === "north-america") { if (a.regions.indexOf("north-america") < 0) return false; }
        else if (f === "middle-east") { if (a.regions.indexOf("middle-east") < 0) return false; }
        else if (f === "fsc") { if (a.type !== "fsc") return false; }
      }
      if (!q) return true;
      return (a.name + " " + a.nameKo + " " + a.iata + " " + a.id).toLowerCase().indexOf(q) >= 0;
    });
  }
  function renderAirlines() {
    if (state.air.detail) { renderAirlineDetail(state.air.detail); return; }
    var h = '<section class="card"><h2>' + L("Airlines", "항공사") + " (" + AIRLINES.length + ")</h2>";
    h += '<div class="field"><input type="search" data-bind="air.q" data-rerender="1" value="' + esc(state.air.q) + '" placeholder="' + L("Search airline, IATA code…", "항공사명·IATA 검색…") + '" aria-label="Search airlines"></div>';
    h += '<div class="chips">' + [["all", filterLabel("all")], ["europe", filterLabel("europe")], ["asia", filterLabel("asia")], ["fsc", L("Major (FSC)", "대형 항공사")], ["north-america", filterLabel("north-america")], ["middle-east", filterLabel("middle-east")]].map(function (f) {
      return '<button type="button" class="chip sm" data-set="air.filter=' + f[0] + '" aria-pressed="' + (state.air.filter === f[0]) + '">' + f[1] + "</button>";
    }).join("") + "</div>";
    var list = filteredAirlines();
    if (!list.length) h += '<p class="muted">' + L("No airline matches your search.", "검색과 일치하는 항공사가 없습니다.") + "</p>";
    h += list.map(function (a) {
      return '<button type="button" class="air-card" data-act="openAirline:' + a.id + '"><span class="iata">' + esc(a.iata) + '</span><span class="meta"><strong>' + esc(L(a.name, a.nameKo)) + '</strong><span>' + esc(state.lang === "ko" ? a.summary.freeKo : a.summary.free) + '</span></span><span class="chev">›</span></button>';
    }).join("");
    h += '</section><p class="note" style="padding:0 4px">' + L("Sources are official airline pages, checked 2026-12-22. Airline names are used factually; no logos. Not affiliated with any airline.", "출처는 항공사 공식 페이지이며 2026-12-22 확인했습니다. 항공사 이름은 사실적 언급만 하며 로고는 사용하지 않습니다. 제휴 관계가 없습니다.") + "</p>";
    $("view").innerHTML = h;
  }

  function renderAirlineDetail(id) {
    var a = airline(id), h = "";
    h += '<button type="button" class="btn small" data-act="closeAirline">← ' + L("Airlines", "항공사 목록") + "</button>";
    h += '<section class="card" style="margin-top:10px"><h2>' + esc(L(a.name, a.nameKo)) + ' <span class="badge">' + esc(a.iata) + '</span> <span class="badge gray">' + esc(typeLabel(a.type)) + '</span></h2>';
    h += '<p class="small">' + esc(state.lang === "ko" ? a.summary.freeKo : a.summary.free) + "</p>";
    h += '<p class="note">' + esc(L("Source checked ", "출처 확인일 ") + a.checked + " · " + L("next review due ", "다음 검토일 ") + a.reviewDue) + "</p>";
    a.tiers.forEach(function (t) {
      h += '<div class="section-title">' + esc(lb(t, "label")) + "</div>" + allowanceTable(a, t);
      if (t.combinedMaxKg != null) h += '<p class="note">' + L("Combined weight for carry-on + personal item: ", "기내 가방 + 개인 소품 합산 무게: ") + esc(fmtWt(t.combinedMaxKg)) + "</p>";
      if (t.notes) h += '<p class="note">' + esc(lb(t, "notes")) + "</p>";
      h += checkedTable(t);
    });
    if (a.globalNotes) h += '<p class="note">' + esc(state.lang === "ko" && a.globalNotesKo ? a.globalNotesKo : a.globalNotes) + "</p>";
    h += '<details open><summary>' + L("Official sources", "공식 출처") + '</summary><ul class="src-list">' + a.sources.map(function (s) { return '<li><a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.label) + "</a> · " + esc(s.checked) + "</li>"; }).join("") + "</ul></details>";
    h += '<p class="note">' + esc(L(META.disclaimer.en, META.disclaimer.ko)) + "</p>";
    h += '<div class="row"><button type="button" class="btn primary grow" data-act="useAirline:' + a.id + '">' + L("Check a bag for this airline", "이 항공사로 가방 확인") + '</button><a class="btn small" style="display:inline-flex;align-items:center;text-decoration:none" href="mailto:frise4u@gmail.com?subject=BagFit%20rule%20change%20—%20' + encodeURIComponent(a.name) + '">' + L("Report a change", "규정 변경 신고") + "</a></div>";
    h += "</section>";
    $("view").innerHTML = h;
    window.scrollTo(0, 0);
  }

  function maybeInterstitial() {
    detailOpens++;
    var now = Date.now();
    if (detailOpens % 3 === 0 && now - lastInterstitialAt > 180000) {
      lastInterstitialAt = now;
      state.modal = "interstitial";
      $("modalRoot").innerHTML = '<div class="interstitial" role="dialog" aria-modal="true" aria-label="' + L("Google test interstitial ad", "Google 테스트 전면 광고") + '"><div class="interstitial-card"><div class="interstitial-top"><span class="ad-tag">TEST AD</span><span class="tiny muted">Google AdMob · ' + L("simulated", "시뮬레이션") + '</span><button type="button" class="interstitial-close" data-act="closeModal" aria-label="' + L("Close ad", "광고 닫기") + '">✕</button></div><div class="interstitial-body">' + L("Interstitial ad placement preview — shown at most once per 3 airline detail views (min 180 s apart). Never shown over safety or rules cards. No real ad request is made.", "전면 광고 자리 미리보기 — 항공사 상세 3회 열람마다 최대 1회(180초 간격), 안전·규정 카드에는 절대 표시하지 않음. 실제 광고 요청 없음.") + "</div></div></div>";
    }
  }

  /* ================================================================== *
   * RULES TAB
   * ================================================================== */
  function ruleBody(r) {
    var h = '<div class="rule-body"><p class="small" style="margin:0 0 6px">' + esc(state.lang === "ko" ? r.summaryKo : r.summary) + "</p>";
    if (r.effective) h += '<span class="badge warn">' + L("Effective ", "시행일 ") + esc(r.effective) + "</span>";
    if (r.points && r.points.length) h += "<ul>" + r.points.map(function (p) { return "<li>" + esc(state.lang === "ko" ? p.ko : p.en) + "</li>"; }).join("") + "</ul>";
    if (r.airports) {
      h += '<div class="section-title">' + L("UK airport liquid limits", "영국 공항별 액체 한도") + "</div>";
      h += '<div class="airports">' + r.airports.map(function (ap) { return '<span class="ap ' + (ap.limitMl >= 2000 ? "l2000" : "l100") + '" title="' + esc((state.lang === "ko" && ap.noteKo) ? ap.noteKo : ap.note) + '">' + esc(ap.code) + " · " + (ap.limitMl >= 2000 ? "2 L" : "100 mL") + "</span>"; }).join("") + "</div>";
      h += '<p class="note" style="margin-top:0">' + L("Green = containers up to 2 L · Amber = 100 mL. ", "초록 = 용기 2 L까지 · 주황 = 100 mL. ") + esc(state.lang === "ko" ? r.euNoteKo : r.euNote) + "</p>";
    }
    h += '<p class="note" style="margin-top:6px">' + L("Checked ", "확인일 ") + esc(r.checked || (RULES.checked)) + "</p>";
    h += '<ul class="src-list">' + (r.sources || []).map(function (s) { return '<li><a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.label) + "</a> · " + esc(s.checked) + "</li>"; }).join("") + "</ul></div>";
    return h;
  }
  function renderRules() {
    var h = '<section class="card"><h2>' + L("Global rules", "전역 규정") + "</h2><p class=\"small muted\">" + L("Safety and legal rules shown before ads and never covered by ads. Effective dates and official sources are shown on every card.", "안전·법규 규정은 광고보다 우선하며 광고로 가리지 않습니다. 모든 카드에 시행일과 공식 출처를 표시합니다.") + "</p>";
    RULES.rules.forEach(function (r) {
      var open = state.rules.open === r.id;
      h += '<div class="rule-card"><button type="button" class="rule-head" data-act="toggleRule:' + r.id + '" aria-expanded="' + open + '"><span class="ic" aria-hidden="true">' + r.icon + '</span><span class="rt"><strong>' + esc(state.lang === "ko" ? r.titleKo : r.title) + "</strong><span>" + esc(state.lang === "ko" ? r.summaryKo : r.summary) + '</span></span><span style="font-size:18px;color:var(--muted)">' + (open ? "▾" : "▸") + "</span></button>" + (open ? ruleBody(r) : "") + "</div>";
    });
    h += '</section><p class="note" style="padding:0 4px">' + L("Sources checked 2026-12-22. Rules change — always confirm with your airline and departure airport.", "출처 확인일 2026-12-22. 규정은 바뀔 수 있으니 항공사·출발 공항에서 확인하세요.") + "</p>";
    $("view").innerHTML = h;
  }

  /* ================================================================== *
   * MY BAG TAB
   * ================================================================== */
  function bagFormHtml(b) {
    var isNew = !b || !b.id;
    b = b || { id: "", name: "", cm: [55, 40, 20], kg: 9 };
    var f = function (cm) { return state.dimUnit === "in" ? num(cm / 2.54, 1) : num(cm, 1); };
    var w = b.kg == null ? "" : (state.wtUnit === "lb" ? num(b.kg / 0.45359237, 1) : num(b.kg, 1));
    return '<section class="card"><h2>' + (isNew ? L("Save a bag", "가방 저장") : L("Edit bag", "가방 수정")) + '</h2>' +
      '<div class="field"><label>' + L("Name", "이름") + '</label><input id="bagName" type="text" maxlength="30" value="' + esc(b.name) + '" placeholder="' + L("Cabin trolley, Ryanair bag…", "기내 캐리어, 라이언 가방…") + '"></div>' +
      '<div class="grid3"><div class="field"><label>' + L("H", "높이") + " (" + state.dimUnit + ')</label><input id="bagH" type="text" inputmode="decimal" value="' + f(b.cm[0]) + '"></div>' +
      '<div class="field"><label>' + L("W", "너비") + " (" + state.dimUnit + ')</label><input id="bagW" type="text" inputmode="decimal" value="' + f(b.cm[1]) + '"></div>' +
      '<div class="field"><label>' + L("D", "깊이") + " (" + state.dimUnit + ')</label><input id="bagD" type="text" inputmode="decimal" value="' + f(b.cm[2]) + '"></div></div>' +
      '<div class="field"><label>' + L("Weight (optional)", "무게 (선택)") + " (" + state.wtUnit + ')</label><input id="bagKg" type="text" inputmode="decimal" value="' + esc(w) + '"></div>' +
      '<p class="note">' + L("Saved only on this device (localStorage). Up to 5 bags.", "이 기기(localStorage)에만 저장됩니다. 최대 5개.") + "</p>" +
      '<div class="row"><button type="button" class="btn primary grow" data-act="saveBag" data-id="' + esc(b.id) + '">' + L("Save bag", "가방 저장") + '</button><button type="button" class="btn" data-act="cancelBag">' + L("Cancel", "취소") + "</button></div></section>";
  }
  function renderMy() {
    var h = "";
    if (state.my.editing !== null) {
      var eb = state.my.editing === "new" ? null : state.bags.filter(function (b) { return b.id === state.my.editing; })[0];
      $("view").innerHTML = bagFormHtml(eb && JSON.parse(JSON.stringify(eb))); return;
    }
    h += '<section class="card"><h2>' + L("My bags", "내 가방") + "</h2>";
    if (!state.bags.length) h += '<p class="muted">' + L("Save your suitcase or backpack and load it into Check with one tap.", "캐리어·가방을 저장해 두고 확인 화면에서 한 번에 불러오세요.") + "</p>";
    h += state.bags.map(function (b, i) {
      return '<div class="bag-card"><span class="ic" aria-hidden="true">🧳</span><span class="meta"><strong>' + esc(b.name) + "</strong><span>" + b.cm.map(function (x) { return num(x, 1); }).join(" × ") + " cm" + (b.kg != null ? " · " + num(b.kg, 1) + " kg" : "") + '</span></span><button type="button" class="btn small primary" data-act="loadBag:' + i + '">' + L("Load", "불러오기") + '</button><button type="button" class="btn small" data-act="editBag:' + b.id + '">' + L("Edit", "편집") + '</button><button type="button" class="btn small danger" data-act="delBag:' + b.id + '">✕</button></div>';
    }).join("");
    h += '<button type="button" class="btn primary block" data-act="addBag"' + (state.bags.length >= 5 ? " disabled" : "") + ">" + (state.bags.length >= 5 ? L("Maximum 5 bags", "최대 5개") : "＋ " + L("Add bag", "가방 추가")) + "</button></section>";

    var rec = state.recent.map(airline).filter(Boolean);
    if (rec.length) {
      h += '<section class="card"><h2>' + L("Recent airlines", "최근 항공사") + '</h2><div class="chips">' + rec.map(function (a) { return '<button type="button" class="chip" data-act="useAirline:' + a.id + '">' + esc(a.iata) + " " + esc(L(a.name, a.nameKo)) + "</button>"; }).join("") + "</div></section>";
    }

    h += '<section class="card"><h2>' + L("About & privacy", "정보·개인정보") + "</h2>" +
      '<p class="small">' + L("Your bag profiles and recent airlines are stored only in this browser (localStorage). No account, no server, no analytics. The web test edition shows an ad placement preview only — the Android app will use Google AdMob (banner ads; interstitial at most on every 3rd airline detail view, never over safety or rule cards), which may process a device advertising ID as described in the privacy policy.", "가방 프로필과 최근 항공사는 이 브라우저(localStorage)에만 저장됩니다. 계정·서버·분석 도구 없음. 웹 테스트판은 광고 자리 미리보기만 있으며, Android 앱에는 Google AdMob(배너, 항공사 상세 3회마다 최대 1회 전면 — 안전·규정 카드에는 절대 표시 안 함)을 넣을 예정이며 광고 ID를 처리할 수 있습니다(개인정보처리방침 참고).") + "</p>" +
      '<p class="note">' + esc(L(META.disclaimer.en, META.disclaimer.ko)) + "</p>" +
      '<div class="link-row"><a class="link-btn" href="privacy.html">' + L("Privacy policy", "개인정보처리방침") + '</a><a class="link-btn" href="https://ones4u.github.io/sizeswitch-app/">SizeSwitch — ' + L("size converter", "사이즈 변환기") + '</a><a class="link-btn" href="https://eurorailnotes.com/">eurorailnotes.com</a><a class="link-btn" href="mailto:frise4u@gmail.com?subject=BagFit%20rule%20change">' + L("Report a rule change", "규정 변경 신고") + "</a></div>" +
      '<div class="row" style="margin-top:10px"><button type="button" class="btn danger small" data-act="resetAll">' + L("Reset saved data", "저장 데이터 초기화") + '</button><span class="tiny muted">BagFit web test v1.0.0 · ' + L("data checked", "데이터 확인일") + " " + META.checked + "</span></div></section>";
    $("view").innerHTML = h;
  }

  /* ---------------- render ---------------- */
  function render() {
    renderShell();
    if (state.tab === "check") renderCheck();
    else if (state.tab === "airlines") renderAirlines();
    else if (state.tab === "rules") renderRules();
    else renderMy();
  }

  /* ---------------- actions ---------------- */
  function addRecent(id) {
    state.recent = [id].concat(state.recent.filter(function (x) { return x !== id; })).slice(0, 5);
    lsSet("bf_recent", state.recent);
  }
  function shareVerdict() {
    var a = airline(state.check.airlineId), t = tierOf(a, state.check.tierId), bag = currentBag();
    if (!bag) return;
    var v = core.buildVerdict(bag, a, t), s = statusInfo(v);
    var text = "BagFit: " + bag.cm.map(function (x) { return num(x, 1); }).join("×") + " cm" + (bag.kg != null ? ", " + num(bag.kg, 1) + " kg" : "") + " → " + a.name + " (" + t.label + "): " + s.big + ". Checked " + a.checked + " · " + a.sources[0].url;
    if (navigator.share) { navigator.share({ title: "BagFit result", text: text }).catch(function () { copyText(text); }); }
    else copyText(text);
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { toast(L("Copied to clipboard", "클립보드에 복사했습니다")); }).catch(function () { toast(text); });
    else toast(text);
  }
  function convertCheckUnits(newDim, newWt) {
    var c = state.check;
    if (newDim !== state.dimUnit) {
      var f = newDim === "in" ? function (v) { return v / 2.54; } : function (v) { return v * 2.54; };
      ["h", "w", "d"].forEach(function (k) { var v = parseFloat(c[k]); if (!isNaN(v)) c[k] = String(num(f(v), 1)); });
    }
    if (newWt !== state.wtUnit) {
      var g = newWt === "lb" ? function (v) { return v / 0.45359237; } : function (v) { return v * 0.45359237; };
      var wv = parseFloat(c.wt); if (!isNaN(wv)) c.wt = String(num(g(wv), 1));
    }
    state.dimUnit = newDim; state.wtUnit = newWt;
    lsSet("bf_dim", newDim); lsSet("bf_wt", newWt);
  }

  document.addEventListener("click", function (ev) {
    var el = ev.target.closest("[data-act],[data-set]");
    if (!el) return;
    var act = el.getAttribute("data-act");
    if (act) {
      if (act === "checkNow") {
        if (!currentBag()) { toast(L("Enter height, width and depth first", "높이·너비·깊이를 먼저 입력하세요")); return; }
        state.check.hasResult = true; addRecent(state.check.airlineId); updateCheckResult(); window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" }); return;
      }
      if (act === "shareVerdict") { shareVerdict(); return; }
      if (act === "saveBagFromCheck") {
        var bag = currentBag(); if (!bag) return;
        if (state.bags.length >= 5) { toast(L("Maximum 5 bags — delete one first", "최대 5개 — 하나를 지우고 저장하세요")); return; }
        state.bags.push({ id: uid(), name: L("My bag ", "내 가방 ") + (state.bags.length + 1), cm: bag.cm.map(function (x) { return Math.round(x * 10) / 10; }), kg: bag.kg });
        lsSet("bf_bags", state.bags); toast(L("Bag saved in My Bag", "‘내 가방’에 저장했습니다")); return;
      }
      if (act.indexOf("openAirline:") === 0) {
        var id = act.split(":")[1];
        state.tab = "airlines"; state.air.detail = id; state.air.q = "";
        render(); maybeInterstitial(); return;
      }
      if (act === "closeAirline") { state.air.detail = null; render(); return; }
      if (act.indexOf("useAirline:") === 0) {
        var aid = act.split(":")[1];
        state.check.airlineId = aid; state.check.tierId = airline(aid).tiers[0].id; state.check.hasResult = true; state.tab = "check"; addRecent(aid); render(); return;
      }
      if (act === "closeModal") { state.modal = null; $("modalRoot").innerHTML = ""; return; }
      if (act.indexOf("toggleRule:") === 0) { var rid = act.split(":")[1]; state.rules.open = state.rules.open === rid ? null : rid; renderRules(); return; }
      if (act === "addBag") { state.my.editing = "new"; render(); return; }
      if (act === "cancelBag") { state.my.editing = null; render(); return; }
      if (act.indexOf("editBag:") === 0) { state.my.editing = act.split(":")[1]; render(); return; }
      if (act.indexOf("delBag:") === 0) {
        var bid = act.split(":")[1];
        state.bags = state.bags.filter(function (b) { return b.id !== bid; }); lsSet("bf_bags", state.bags); toast(L("Bag deleted", "가방을 삭제했습니다")); render(); return;
      }
      if (act === "saveBag") {
        var name = ($("bagName").value || "").trim() || L("My bag", "내 가방");
        var nb = core.makeBag($("bagH").value, $("bagW").value, $("bagD").value, $("bagKg").value, state.dimUnit, state.wtUnit);
        if (!nb) { toast(L("Enter valid height, width and depth", "높이·너비·깊이를 올바르게 입력하세요")); return; }
        var eid = el.getAttribute("data-id");
        var existing = eid ? state.bags.filter(function (b) { return b.id === eid; })[0] : null;
        if (!existing && state.bags.length >= 5) { toast(L("Maximum 5 bags", "가방은 최대 5개입니다")); return; }
        var rec = existing || { id: uid() };
        rec.name = name; rec.cm = nb.cm.map(function (x) { return Math.round(x * 10) / 10; }); rec.kg = nb.kg != null ? Math.round(nb.kg * 100) / 100 : null;
        if (!existing) state.bags.push(rec);
        lsSet("bf_bags", state.bags); state.my.editing = null; toast(L("Bag saved", "가방을 저장했습니다")); render(); return;
      }
      if (act.indexOf("loadBag:") === 0) {
        var idx = parseInt(act.split(":")[1], 10), b = state.bags[idx]; if (!b) return;
        var d = function (cm) { return state.dimUnit === "in" ? num(cm / 2.54, 1) : num(cm, 1); };
        state.check.h = d(b.cm[0]); state.check.w = d(b.cm[1]); state.check.d = d(b.cm[2]);
        state.check.wt = b.kg == null ? "" : (state.wtUnit === "lb" ? num(b.kg / 0.45359237, 1) : num(b.kg, 1));
        state.check.hasResult = true; state.tab = "check"; render(); return;
      }
      if (act === "resetAll") {
        if (window.confirm(L("Delete all saved bags and recent airlines on this device?", "이 기기에서 저장된 가방과 최근 항공사를 모두 삭제할까요?"))) {
          state.bags = []; state.recent = []; lsSet("bf_bags", []); lsSet("bf_recent", []); toast(L("Saved data cleared", "저장 데이터를 지웠습니다")); render();
        }
        return;
      }
    }
    var set = el.getAttribute("data-set");
    if (set) {
      var kv = set.split("="), key = kv[0], val = kv.slice(1).join("=");
      if (key === "tab") { state.tab = val; if (val !== "airlines") state.air.detail = null; }
      else if (key === "check.tierId") { state.check.tierId = val; if (state.check.hasResult) { /* keep */ } }
      else setPath(key, val);
      render();
      if (key === "check.tierId" && state.check.hasResult) updateCheckResult();
    }
  });

  document.addEventListener("input", function (ev) {
    var el = ev.target;
    var path = el.getAttribute && el.getAttribute("data-bind");
    if (!path) return;
    setPath(path, el.value);
    if (path.indexOf("check.") === 0 && state.check.hasResult) updateCheckResult();
  });
  document.addEventListener("change", function (ev) {
    var el = ev.target;
    var path = el.getAttribute && el.getAttribute("data-bind");
    if (path && el.getAttribute("data-rerender") === "1") {
      if (path === "check.airlineId") {
        state.check.tierId = airline(state.check.airlineId).tiers[0].id;
        state.check.hasResult = false;
      }
      render();
    }
  });

  $("langBtn").addEventListener("click", function () { state.lang = state.lang === "ko" ? "en" : "ko"; lsSet("bf_lang", state.lang); render(); });
  $("dimBtn").addEventListener("click", function () { var to = state.dimUnit === "cm" ? "in" : "cm"; convertCheckUnits(to, state.wtUnit); render(); });
  $("wtBtn").addEventListener("click", function () { var to = state.wtUnit === "kg" ? "lb" : "kg"; convertCheckUnits(state.dimUnit, to); render(); });
  $("themeBtn").addEventListener("click", function () {
    state.theme = state.theme === "system" ? "light" : (state.theme === "light" ? "dark" : "system");
    lsSet("bf_theme", state.theme); applyTheme(); toast(L("Theme: " + state.theme, "테마: " + ({ system: "시스템", light: "밝게", dark: "어둡게" })[state.theme]));
  });

  /* ---------------- boot ---------------- */
  function boot(d1, d2) {
    META = d1; AIRLINES = d1.airlines; RULES = d2;
    if (!airline(state.check.airlineId)) state.check.airlineId = AIRLINES[0].id;
    if (!tierOf(airline(state.check.airlineId), state.check.tierId) || !airline(state.check.airlineId).tiers.some(function (t) { return t.id === state.check.tierId; })) state.check.tierId = airline(state.check.airlineId).tiers[0].id;
    window.__bagFitReady = true;
    render();
  }
  function loadData() {
    Promise.all([
      fetch("data/airlines.json").then(function (r) { return r.json(); }),
      fetch("data/global-rules.json").then(function (r) { return r.json(); })
    ]).then(function (d) { boot(d[0], d[1]); }).catch(function () {
      $("view").innerHTML = '<section class="card"><h2>BagFit</h2><p class="muted">' + L("Could not load the bundled baggage data.", "번들 수하물 데이터를 불러오지 못했습니다.") + "</p></section>";
    });
  }
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () { /* offline cache optional */ }); });
  }
  loadData();
})();
