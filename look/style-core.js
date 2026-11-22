/* 오셔요 스타일 검색(/look/) 순수 함수 (2026-11-22)
   look/index.html 과 tests/style-core.test.mjs 가 같이 쓴다. DOM, fetch 를 만지지 않는다. */
(function (root) {
  "use strict";

  var CATS = ["미용실", "네일", "속눈썹", "왁싱", "반영구", "피부", "애견미용"];
  var MIN_ITEMS = 12; // 이보다 적으면 "사진을 모으는 중" 안내를 같이 보여 준다

  function clean(s, max) {
    s = String(s == null ? "" : s).replace(/[,%_\\<>]/g, "").replace(/\s+/g, " ").trim();
    return s ? s.slice(0, max) : "";
  }

  // 주소창 → 검색 조건. 잘못된 값은 버린다.
  // /look/?cat=네일&area=종로구&tag=누드 베이지&tag=원컬러&q=프렌치
  function parseQuery(href) {
    var u; try { u = new URL(href); } catch (e) { return { cat: "", area: "", tags: [], q: "" }; }
    var cat = clean(u.searchParams.get("cat"), 10);
    if (CATS.indexOf(cat) < 0) cat = "";
    var tags = [];
    u.searchParams.getAll("tag").forEach(function (t) {
      t = clean(t, 20); if (t && tags.indexOf(t) < 0 && tags.length < 5) tags.push(t);
    });
    return { cat: cat, area: clean(u.searchParams.get("area"), 20), tags: tags, q: clean(u.searchParams.get("q"), 20) };
  }

  function toQuery(s) {
    var p = new URLSearchParams();
    if (s.cat) p.set("cat", s.cat);
    if (s.area) p.set("area", s.area);
    (s.tags || []).forEach(function (t) { p.append("tag", t); });
    if (s.q) p.set("q", s.q);
    var q = p.toString();
    return q ? "?" + q : "";
  }

  function toggleTag(tags, t) {
    var out = (tags || []).slice(), i = out.indexOf(t);
    if (i >= 0) out.splice(i, 1); else if (out.length < 5) out.push(t);
    return out;
  }

  function rpcArgs(s, offset) {
    return { p_category: s.cat || null, p_tags: s.tags || [], p_area: s.area || null, p_q: s.q || null,
             p_limit: 30, p_offset: offset || 0 };
  }

  function tagLabel(t) { return String(t || "").replace(/^[cdlm]:/, ""); }

  // 사진에서 그 매장의 같은 스타일 예약으로. 예약을 안 받는 매장은 포트폴리오로.
  function itemHref(it) {
    var st = (it && it.store) || {};
    if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(st.slug || "")) return null;
    if (st.booking && it.bookable !== false) {
      var q = [];
      if (it.service_id) q.push("svc=" + encodeURIComponent(it.service_id));
      var look = [it.service_name].concat((it.tags || []).filter(function (t) { return /^[cd]:/.test(t); }).slice(0, 2).map(tagLabel))
        .filter(Boolean).join(", ").slice(0, 30);
      if (look) q.push("look=" + encodeURIComponent(look));
      q.push("from=look");
      return "/b/" + st.slug + "?" + q.join("&");
    }
    return "/p/" + st.slug;
  }

  function fmtWon(n) {
    if (typeof n !== "number" || !isFinite(n) || n <= 0) return "";
    return n.toLocaleString("ko-KR") + "원부터";
  }

  function publicUrl(base, path) {
    if (!path || /(^|\/)\.\.(\/|$)/.test(path)) return "";
    return base + "/storage/v1/object/public/portfolio/" + String(path).split("/").map(encodeURIComponent).join("/");
  }

  function sparse(total) { return typeof total === "number" && total < MIN_ITEMS; }

  var api = { CATS: CATS, MIN_ITEMS: MIN_ITEMS, parseQuery: parseQuery, toQuery: toQuery, toggleTag: toggleTag,
              rpcArgs: rpcArgs, tagLabel: tagLabel, itemHref: itemHref, fmtWon: fmtWon, publicUrl: publicUrl, sparse: sparse };
  if (typeof module === "object" && module.exports) module.exports = api; else root.StyleCore = api;
})(this);
