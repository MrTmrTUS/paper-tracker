/* Tra cứu tạp chí (bản 2).
 * - Tra theo tên hoặc ISSN trong dữ liệu mở OpenAlex; nếu OpenAlex lỗi hoặc không thấy thì thử Crossref.
 * - Chỉ gửi đi đúng chữ người dùng gõ vào ô tra cứu. Không gửi dữ liệu bài báo nào.
 * - Link "Hướng dẫn tác giả" và "Template" được tạo từ trang chủ tạp chí theo mẫu của từng nhà xuất bản
 *   (Elsevier, Springer, MDPI, Taylor & Francis, Wiley, IEEE). Không rõ thì đưa link tìm kiếm.
 */
(function (global) {
  "use strict";

  const OPENALEX = "https://api.openalex.org";
  const CROSSREF = "https://api.crossref.org";
    const TIMEOUT_MS = 12000;

  class LookupError extends Error {}

  const { normIssn, cleanJournal } = global.PaperStore;
  const isIssn = (q) => !!normIssn(q);

  const str = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
  function today() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  /* ---------------- gọi API ---------------- */
  async function getJson(url, fetchImpl) {
    const f = fetchImpl || global.fetch.bind(global);
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), TIMEOUT_MS) : null;
    let res;
    try {
      res = await f(url, {
        method: "GET", credentials: "omit", referrerPolicy: "no-referrer", cache: "default",
        headers: { Accept: "application/json" }, signal: ctrl ? ctrl.signal : undefined,
      });
    } catch (e) {
      throw new LookupError("Không kết nối được tới nguồn tra cứu.");
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (res.status === 404) return null;
    if (res.status === 429) throw new LookupError("Nguồn tra cứu đang giới hạn số lần tra, thử lại sau ít phút.");
    if (!res.ok) throw new LookupError(`Nguồn tra cứu báo lỗi (${res.status}).`);
    try { return await res.json(); } catch (e) { throw new LookupError("Nguồn tra cứu trả về dữ liệu lạ."); }
  }

  function fromOpenAlex(s) {
    const meta = cleanJournal({
      source: "openalex",
      source_id: String(s.id || "").split("/").pop(),
      issn_l: s.issn_l,
      issn: s.issn,
      publisher: s.host_organization_name,
      homepage: s.homepage_url,
      type: s.type,
      country: s.country_code,
      is_oa: s.is_oa,
      in_doaj: s.is_in_doaj,
      core: s.is_core,
      hijacked: s.is_suspected_hijacked,
      apc_usd: Number.isFinite(s.apc_usd) ? Math.round(s.apc_usd) : null,
      h_index: s.summary_stats && Number.isFinite(s.summary_stats.h_index) ? Math.round(s.summary_stats.h_index) : null,
      topics: (Array.isArray(s.topics) ? s.topics : []).slice(0, 3).map((t) => t && t.display_name),
      checked_at: today(),
    }) || { source: "openalex" };
    return { name: str(s.display_name, 300), alt: str(s.abbreviated_title, 120), meta };
  }

  function fromCrossref(it) {
    const meta = cleanJournal({
      source: "crossref",
      issn: it.ISSN,
      issn_l: Array.isArray(it.ISSN) ? it.ISSN[0] : "",
      publisher: it.publisher,
      type: "journal",
      topics: (Array.isArray(it.subjects) ? it.subjects : []).map((s) => s && s.name),
      checked_at: today(),
    }) || { source: "crossref" };
    return { name: str(it.title, 300), alt: "", meta };
  }

  async function searchOpenAlex(q, fetchImpl) {
    const issn = normIssn(q);
    if (issn) {
      const s = await getJson(`${OPENALEX}/sources/issn:${issn}`, fetchImpl);
      return s && s.id ? [fromOpenAlex(s)] : [];
    }
    const data = await getJson(`${OPENALEX}/sources?search=${encodeURIComponent(q)}&per_page=8`, fetchImpl);
    return (data && Array.isArray(data.results) ? data.results : []).map(fromOpenAlex).filter((r) => r.name);
  }

  async function searchCrossref(q, fetchImpl) {
    const issn = normIssn(q);
    if (issn) {
      const d = await getJson(`${CROSSREF}/journals/${issn}`, fetchImpl);
      return d && d.message && d.message.title ? [fromCrossref(d.message)] : [];
    }
    const d = await getJson(`${CROSSREF}/journals?query=${encodeURIComponent(q)}&rows=8`, fetchImpl);
    const items = d && d.message && Array.isArray(d.message.items) ? d.message.items : [];
    return items.map(fromCrossref).filter((r) => r.name);
  }

  const cache = new Map();
  /* Trả về { source: "openalex" | "crossref", results: [{ name, alt, meta }] } */
  async function search(query, fetchImpl) {
    const q = String(query ?? "").trim().replace(/\s+/g, " ").slice(0, 200);
    if (q.length < 2) throw new LookupError("Gõ ít nhất 2 ký tự tên tạp chí, hoặc ISSN.");
    const key = q.toLowerCase();
    if (cache.has(key)) return cache.get(key);
    let results = [];
    let firstErr = null;
    try { results = await searchOpenAlex(q, fetchImpl); } catch (e) { firstErr = e; }
    let source = "openalex";
    if (!results.length) {
      try {
        const cr = await searchCrossref(q, fetchImpl);
        if (cr.length || firstErr) { results = cr; source = "crossref"; }
      } catch (e) {
        if (firstErr) throw firstErr;
      }
    }
    const out = { source, results };
    if (results.length) cache.set(key, out);
    return out;
  }

  /* ---------------- link quy định & template ---------------- */
  const google = (q) => "https://www.google.com/search?q=" + encodeURIComponent(q);
  const overleaf = (q) => "https://www.overleaf.com/latex/templates?q=" + encodeURIComponent(q);

  function publisherKind(meta) {
    let host = "";
    try { host = meta.homepage ? new URL(meta.homepage).hostname.toLowerCase() : ""; } catch (e) { /* bỏ qua */ }
    const pub = (meta.publisher || "").toLowerCase();
    const has = (h) => host === h || host.endsWith("." + h);
    if (has("elsevier.com") || has("sciencedirect.com") || pub.includes("elsevier")) return "elsevier";
    if (has("springer.com") || has("springeropen.com") || has("biomedcentral.com") || pub.includes("springer")) return "springer";
    if (has("mdpi.com") || pub.includes("mdpi") || pub.includes("multidisciplinary digital publishing")) return "mdpi";
    if (has("tandfonline.com") || pub.includes("taylor") || pub.includes("informa")) return "tandf";
    if (has("wiley.com") || pub.includes("wiley")) return "wiley";
    if (has("ieee.org") || pub.includes("institute of electrical and electronics engineers") || /\bieee\b/.test(pub)) return "ieee";
    return "";
  }

  /* Link trang hướng dẫn tác giả theo mẫu của nhà xuất bản, nếu suy ra được từ trang chủ tạp chí. */
  function guideUrl(meta) {
    if (!meta || !meta.homepage) return "";
    let u;
    try { u = new URL(meta.homepage); } catch (e) { return ""; }
    const host = u.hostname.toLowerCase();
    const seg = u.pathname.split("/").filter(Boolean);
    const slug = /^[a-z0-9-]{2,80}$/i;
    if ((host === "www.journals.elsevier.com" || host === "journals.elsevier.com") && seg[0] && slug.test(seg[0])) {
      return `https://www.sciencedirect.com/journal/${seg[0].toLowerCase()}/publish/guide-for-authors`;
    }
    if (host.endsWith("sciencedirect.com") && seg[0] === "journal" && seg[1] && slug.test(seg[1])) {
      return `https://www.sciencedirect.com/journal/${seg[1].toLowerCase()}/publish/guide-for-authors`;
    }
    if (/(^|\.)springer\.com$/.test(host) && seg[0] === "journal" && /^\d{1,6}$/.test(seg[1] || "")) {
      return `https://link.springer.com/journal/${seg[1]}/submission-guidelines`;
    }
    if (/(^|\.)mdpi\.com$/.test(host) && seg[0] === "journal" && seg[1] && slug.test(seg[1])) {
      return `https://www.mdpi.com/journal/${seg[1].toLowerCase()}/instructions`;
    }
    if (host === "www.tandfonline.com" && (seg[0] === "toc" || seg[0] === "journals") && /^[a-z0-9]{2,12}$/i.test(seg[1] || "")) {
      return `https://www.tandfonline.com/action/authorSubmission?show=instructions&journalCode=${seg[1].toLowerCase()}`;
    }
    if (host === "onlinelibrary.wiley.com" && seg[0] === "journal" && /^\d{7}[\dX]$/i.test(seg[1] || "")) {
      return `https://onlinelibrary.wiley.com/page/journal/${seg[1].toUpperCase()}/homepage/forauthors.html`;
    }
    return "";
  }

  const PUBLISHER_TEMPLATES = {
    ieee: ["Template bài báo của IEEE (Word, LaTeX)", "https://journals.ieeeauthorcenter.ieee.org/create-your-ieee-journal-article/authoring-tools-and-templates/tools-for-ieee-authors/ieee-article-templates/"],
    mdpi: ["Template LaTeX của MDPI (template Word nằm trong trang hướng dẫn)", "https://www.mdpi.com/authors/latex"],
    elsevier: ["Template Elsevier trên Overleaf", overleaf("elsevier")],
    springer: ["Template Springer Nature trên Overleaf", overleaf("springer nature")],
    tandf: ["Template Taylor & Francis trên Overleaf", overleaf("taylor francis")],
    wiley: ["Template Wiley trên Overleaf", overleaf("wiley")],
  };

  /* Danh sách link cho một tạp chí: [{ group, label, url, kind }]. kind "exact" = link thẳng, "search" = link tìm kiếm. */
  function links(name, meta) {
    meta = meta || {};
    name = String(name || "").trim();
    const issn = meta.issn_l || (meta.issn && meta.issn[0]) || "";
    const out = [];
    const add = (group, label, url, kind = "exact") => { if (url) out.push({ group, label, url, kind }); };
    const kind = publisherKind(meta);

    add("info", "Trang chủ tạp chí", meta.homepage);
    if (meta.source === "openalex" && meta.source_id) add("info", "Hồ sơ trên OpenAlex", `https://openalex.org/${meta.source_id}`);
    if (issn || name) add("info", "Xếp hạng Scimago (Q1–Q4)", `https://www.scimagojr.com/journalsearch.php?q=${encodeURIComponent(issn || name)}`, "search");
    if (meta.in_doaj && issn) add("info", "Hồ sơ trên DOAJ", `https://doaj.org/toc/${issn}`);

    const guide = guideUrl(meta);
    if (guide) add("guide", "Hướng dẫn tác giả (Guide for authors)", guide);
    if (kind === "ieee") add("guide", "IEEE Author Center", "https://journals.ieeeauthorcenter.ieee.org/");
    if (name) add("guide", guide ? "Tìm thêm quy định trên Google" : "Tìm hướng dẫn tác giả trên Google", google(`"${name}" guide for authors`), "search");

    if (PUBLISHER_TEMPLATES[kind]) add("template", PUBLISHER_TEMPLATES[kind][0], PUBLISHER_TEMPLATES[kind][1], kind === "ieee" || kind === "mdpi" ? "exact" : "search");
    if (name) add("template", "Tìm template theo tên tạp chí trên Overleaf", overleaf(name), "search");
    if (name) add("template", "Tìm template Word trên Google", google(`"${name}" template word OR docx`), "search");
    return out;
  }


  /* ---------------- số liệu thời gian xử lý bài ---------------- */
  const STAT_FIELDS = [
    ["days_first_decision", "Ngày tới quyết định đầu tiên", "First decision", "ngày"],
    ["days_first_review", "Ngày tới phản biện đầu tiên", "First review", "ngày"],
    ["days_to_accept", "Ngày từ nộp tới chấp nhận", "Submission to acceptance", "ngày"],
    ["days_accept_to_pub", "Ngày từ chấp nhận tới đăng", "Acceptance to publication", "ngày"],
    ["acceptance_rate", "Tỉ lệ chấp nhận (%)", "Acceptance rate", "%"],
  ];
  const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

  /* Ngày trong lịch sử bài trên Crossref: "2018-03-25", "25 March 2018", "March 25, 2018", hoặc date-parts. */
  function parseDay(v) {
    if (v && Array.isArray(v["date-parts"])) {
      const [y, m, d] = v["date-parts"][0] || [];
      return y && m && d ? Date.UTC(y, m - 1, d) : null;
    }
    const t = String(v ?? "").trim().toLowerCase();
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
    if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
    m = /^(\d{1,2})\s+([a-z]+)\.?\s+(\d{4})$/.exec(t);
    if (m) { const i = MONTHS.findIndex((x) => x.startsWith(m[2].slice(0, 3))); return i >= 0 ? Date.UTC(+m[3], i, +m[1]) : null; }
    m = /^([a-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(t);
    if (m) { const i = MONTHS.findIndex((x) => x.startsWith(m[1].slice(0, 3))); return i >= 0 ? Date.UTC(+m[3], i, +m[2]) : null; }
    return null;
  }
  function median(list) {
    if (!list.length) return null;
    const a = [...list].sort((x, y) => x - y);
    const h = a.length >> 1;
    return Math.round(a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2);
  }

  /* Ước tính số ngày từ nộp (received) tới chấp nhận (accepted), và từ chấp nhận tới đăng online,
   * từ lịch sử của tối đa 100 bài mới nhất trên Crossref. Chỉ gửi ISSN đi.
   * Nhiều nhà xuất bản (VD Elsevier) không công bố các ngày này: khi đó n = 0. */
  async function estimateTimes(issnInput, fetchImpl) {
    const issn = normIssn(issnInput);
    if (!issn) throw new LookupError("Cần ISSN của tạp chí để ước tính.");
    const url = `${CROSSREF}/journals/${issn}/works?filter=type:journal-article&sort=published&order=desc&rows=100&select=DOI,assertion,published-online`;
    let d;
    try {
      d = await getJson(url, fetchImpl);
    } catch (e) {
      // Phòng khi Crossref không nhận tham số select: lấy ít bài hơn, đủ trường.
      if (!/\((400|422)\)/.test(e.message)) throw e;
      d = await getJson(`${CROSSREF}/journals/${issn}/works?filter=type:journal-article&sort=published&order=desc&rows=40`, fetchImpl);
    }
    const items = d && d.message && Array.isArray(d.message.items) ? d.message.items : [];
    const toAccept = [];
    const toPub = [];
    const DAY = 86400000;
    for (const it of items) {
      const h = {};
      for (const a of Array.isArray(it.assertion) ? it.assertion : []) {
        if (a && typeof a.name === "string") h[a.name.toLowerCase()] = a.value;
      }
      const rec = parseDay(h.received);
      const acc = parseDay(h.accepted);
      const pub = parseDay(h.published_online ?? h.first_online ?? h["published online"]) ?? parseDay(it["published-online"]);
      if (rec !== null && acc !== null) {
        const n = (acc - rec) / DAY;
        if (n >= 0 && n < 3650) toAccept.push(n);
      }
      if (acc !== null && pub !== null) {
        const n = (pub - acc) / DAY;
        if (n >= 0 && n < 3650) toPub.push(n);
      }
    }
    return {
      sampled: items.length,
      days_to_accept: median(toAccept), est_n: toAccept.length,
      days_accept_to_pub: median(toPub), est_pub_n: toPub.length,
      est_at: today(),
    };
  }

  /* Nơi xem số liệu do nhà xuất bản công bố (quyết định đầu tiên, tỉ lệ chấp nhận…). */
  function statsLinks(name, meta) {
    const out = [];
    if (meta && meta.homepage) out.push({ label: "Trang chủ tạp chí (thường có mục Journal metrics / Insights)", url: meta.homepage, kind: "exact" });
    if (name) out.push({ label: "Tìm số liệu thời gian xử lý và tỉ lệ chấp nhận", url: google(`"${name}" "first decision" OR "acceptance rate" OR "submission to acceptance"`), kind: "search" });
    return out;
  }

  /* Dòng tóm tắt ngắn: nhà xuất bản · ISSN · OA · APC */
  function summary(meta) {
    if (!meta) return [];
    const bits = [];
    if (meta.publisher) bits.push(meta.publisher);
    const issn = meta.issn && meta.issn.length ? meta.issn.join(", ") : meta.issn_l;
    if (issn) bits.push("ISSN " + issn);
    if (meta.type && meta.type !== "journal") bits.push({ conference: "Hội nghị", "book series": "Bộ sách", repository: "Kho lưu trữ" }[meta.type] || meta.type);
    if (meta.is_oa) bits.push(meta.in_doaj ? "Truy cập mở (có trong DOAJ)" : "Truy cập mở");
    if (meta.apc_usd) bits.push(`APC ${new Intl.NumberFormat("en-US").format(meta.apc_usd)} USD`);
    else if (meta.source === "openalex" && meta.is_oa) bits.push("APC: chưa rõ");
    if (meta.h_index) bits.push("h-index " + meta.h_index);
    return bits;
  }

  global.PaperJournals = { search, links, estimateTimes, statsLinks, STAT_FIELDS, parseDay, guideUrl, summary, cleanJournal, normIssn, isIssn, publisherKind, LookupError, _cache: cache };
})(typeof window !== "undefined" ? window : globalThis);
