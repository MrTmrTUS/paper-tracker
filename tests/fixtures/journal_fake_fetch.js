/* fetch giả cho OpenAlex / Crossref, dữ liệu rút gọn từ phản hồi thật của OpenAlex (29/12/2026). */
const ENERGY_REPORTS = {
  id: "https://openalex.org/S2898434319", issn_l: "2352-4847", issn: ["2352-4847"],
  display_name: "Energy Reports", host_organization_name: "Elsevier BV",
  summary_stats: { "2yr_mean_citedness": 9.54, h_index: 171, i10_index: 6135 },
  is_oa: true, is_in_doaj: true, is_core: true, is_suspected_hijacked: false,
  homepage_url: "https://www.journals.elsevier.com/energy-reports",
  apc_prices: [{ price: 3700, currency: "USD" }], apc_usd: 3700, country_code: "NL", type: "journal",
  abbreviated_title: null,
  topics: [{ display_name: "Integrated Energy Systems Optimization" }, { display_name: "Electric Power System Optimization" }],
};
const IEEE_ACCESS = {
  id: "https://openalex.org/S2485537415", issn_l: "2169-3536", issn: ["2169-3536"], display_name: "IEEE Access",
  host_organization_name: "Institute of Electrical and Electronics Engineers", summary_stats: { h_index: 447 },
  is_oa: true, is_in_doaj: true, is_core: true, is_suspected_hijacked: false,
  homepage_url: "http://ieeexplore.ieee.org/servlet/opac?punumber=6287639", apc_usd: 2075, country_code: "US", type: "journal",
};
const FAKE_HIJACKED = { ...ENERGY_REPORTS, id: "https://openalex.org/S1", display_name: "Energy Reportss", is_suspected_hijacked: true, homepage_url: "https://energy-reportss.example" };

function json(status, body) {
  return Promise.resolve({ status, ok: status >= 200 && status < 300, json: () => Promise.resolve(body) });
}

function makeJournalFetch(log, { openalexDown = false } = {}) {
  return (u) => {
    const url = new URL(String(u));
    if (url.hostname === "api.openalex.org" || url.hostname === "api.crossref.org") log.push(url.href);
    if (url.hostname === "api.openalex.org") {
      if (openalexDown) return Promise.reject(new TypeError("Failed to fetch"));
      if (url.pathname === "/sources/issn:2352-4847") return json(200, ENERGY_REPORTS);
      if (url.pathname.startsWith("/sources/issn:")) return json(404, { error: "not found" });
      const q = (url.searchParams.get("search") || "").toLowerCase();
      if (url.pathname === "/sources" && q.includes("energy")) return json(200, { meta: { count: 2 }, results: [ENERGY_REPORTS, FAKE_HIJACKED] });
      if (url.pathname === "/sources" && q.includes("ieee")) return json(200, { meta: { count: 1 }, results: [IEEE_ACCESS] });
      return json(200, { meta: { count: 0 }, results: [] });
    }
    if (url.hostname === "api.crossref.org") {
      if (url.pathname === "/journals/2352-4847/works") {
        // 3 bài có lịch sử (60, 90, 120 ngày tới chấp nhận; 10, 20 ngày tới đăng), 1 bài không có
        const h = (rec, acc, pub) => [{ name: "received", value: rec }, { name: "accepted", value: acc }, ...(pub ? [{ name: "published_online", value: pub }] : [])];
        return json(200, { message: { items: [
          { DOI: "10.1/a", assertion: h("2026-01-01", "2026-03-02", "2026-03-12") },
          { DOI: "10.1/b", assertion: h("1 February 2026", "2 May 2026"), "published-online": { "date-parts": [[2026, 5, 22]] } },
          { DOI: "10.1/c", assertion: h("March 1, 2026", "June 29, 2026") },
          { DOI: "10.1/d", assertion: [{ name: "publisher", value: "X" }] },
        ] } });
      }
      if (url.pathname === "/journals/2169-3536/works") return json(200, { message: { items: [{ DOI: "10.1/e", assertion: [] }] } });
      if (url.pathname === "/journals") return json(200, { message: { items: [{ title: "Energy Reports", publisher: "Elsevier BV", ISSN: ["2352-4847"], subjects: [] }] } });
      return json(404, {});
    }
    return null; // không phải nguồn tra cứu
  };
}
module.exports = { makeJournalFetch };
