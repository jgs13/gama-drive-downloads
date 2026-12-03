/* Shopee Route - extras.js
   Novidades (carregado depois do app.js, sem alterar o que já funciona):
   1) Importar outra planilha (.xlsx/.csv) escolhendo as colunas de endereço e as que aparecem
   2) Colunas visíveis (nas paradas e na planilha personalizada)
   3) Filtros na lista de paradas e na tela da rota
   4) Exportar planilha personalizada com as colunas escolhidas
   5) Tocar e segurar no mapa da rota para adicionar uma nova parada
*/
(function () {
  "use strict";
  var $x = function (id) { return document.getElementById(id); };

  /* ---------- estilos ---------- */
  var css = document.createElement("style");
  css.textContent =
    ".ex-sheet{max-height:88vh;overflow-y:auto}" +
    ".ex-rows{border:1px solid rgba(128,128,128,.35);border-radius:12px;margin:10px 0;max-height:46vh;overflow:auto}" +
    ".ex-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border-bottom:1px solid rgba(128,128,128,.25);font-size:14px}" +
    ".ex-row:last-child{border-bottom:0}" +
    ".ex-row .ex-name{min-width:0;flex:1}" +
    ".ex-row small{display:block;opacity:.7;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
    ".ex-row label{display:flex;align-items:center;gap:6px;font-size:12px;margin:0;flex:none}" +
    ".ex-row input[type=checkbox]{width:22px;height:22px;flex:none;margin:0}" +
    ".ex-head{display:flex;justify-content:flex-end;gap:22px;font-size:12px;opacity:.7;padding:0 12px}" +
    ".ex-chiprow{display:flex;gap:8px;overflow-x:auto;padding:6px 0}" +
    ".ex-chip{flex:none;border:1px solid rgba(128,128,128,.5);background:transparent;color:inherit;border-radius:18px;padding:7px 12px;font-size:13px;font-weight:600;cursor:pointer}" +
    ".ex-chip.on{background:#1688ff;color:#fff;border-color:#1688ff}" +
    ".ex-toolbar{display:grid;gap:8px;margin:12px 0}" +
    ".ex-filter{display:grid;gap:8px;margin:10px 0}" +
    ".ex-filter input,.ex-filter select,.ex-routefilter input{width:100%;padding:11px 12px;border-radius:12px;border:1px solid rgba(128,128,128,.5);background:transparent;color:inherit;font:inherit}" +
    ".ex-count{font-size:13px;opacity:.75}" +
    ".ex-note{font-size:13px;opacity:.8;margin:6px 0;line-height:1.4}" +
    ".ex-failed{max-height:140px;overflow:auto;font-size:13px;opacity:.85;border:1px solid rgba(128,128,128,.35);border-radius:10px;padding:8px 10px;margin-top:8px;white-space:pre-wrap}" +
    ".ex-routefilter{display:grid;gap:6px;margin:8px 0}" +
    ".ex-mapnote{font-size:13px;opacity:.8;margin:8px 0}";
  document.head.appendChild(css);

  /* ---------- utilidades ---------- */
  function uniq(a) {
    var seen = {}, out = [];
    a.forEach(function (v) {
      var s = String(v == null ? "" : v).trim();
      if (s && !seen[s]) { seen[s] = 1; out.push(s); }
    });
    return out;
  }
  function norm(s) { return normalize(String(s == null ? "" : s)); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function modal(title, subtitle) {
    var overlay = el("div", "route-edit-overlay");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    var sheet = el("div", "route-edit-sheet ex-sheet");
    var head = el("div", "route-edit-head");
    var h = el("div");
    h.append(el("small", "", subtitle || ""), el("h2", "", title));
    var close = el("button", "route-edit-close", "×");
    close.type = "button";
    close.setAttribute("aria-label", "Fechar");
    head.append(h, close);
    sheet.append(head);
    overlay.append(sheet);
    document.body.append(overlay);
    var dismiss = function () { overlay.remove(); };
    close.onclick = dismiss;
    overlay.addEventListener("click", function (e) { if (e.target === overlay) dismiss(); });
    return { overlay: overlay, sheet: sheet, dismiss: dismiss };
  }
  function button(text, cls, handler) {
    var b = el("button", cls, text);
    b.type = "button";
    if (handler) b.onclick = handler;
    return b;
  }

  /* ---------- colunas visíveis ---------- */
  var COLS_KEY = "shopeeRouteColumns";
  var BASE_COLS = [
    { key: "ordem", label: "Ordem na rota", def: true, exportOnly: true },
    { key: "status", label: "Status (entregue / pendente)", def: true, exportOnly: true },
    { key: "bairro", label: "Bairro", def: true },
    { key: "cidade", label: "Cidade", def: true },
    { key: "cep", label: "CEP", def: false },
    { key: "pacotes", label: "Quantidade de pacotes", def: true },
    { key: "paradas", label: "Parada(s) Shopee", def: true },
    { key: "obs", label: "Observação", def: true },
    { key: "atid", label: "AT ID", def: false },
    { key: "spx", label: "SPX TN", def: false },
    { key: "lat", label: "Latitude", def: true, exportOnly: true },
    { key: "lng", label: "Longitude", def: true, exportOnly: true }
  ];
  var colPrefs = {};
  try { colPrefs = JSON.parse(localStorage.getItem(COLS_KEY) || "{}") || {}; } catch (e) { colPrefs = {}; }
  function saveColPrefs() { try { localStorage.setItem(COLS_KEY, JSON.stringify(colPrefs)); } catch (e) {} }
  function extraKeys() {
    var set = {}, out = [];
    stops.forEach(function (s) {
      Object.keys(s.extra || {}).forEach(function (k) { if (!set[k]) { set[k] = 1; out.push(k); } });
    });
    return out;
  }
  function catalog() {
    return BASE_COLS.concat(extraKeys().map(function (k) {
      return { key: "x:" + k, label: k, def: false, extra: true };
    }));
  }
  function isOn(col) { return colPrefs[col.key] !== undefined ? !!colPrefs[col.key] : col.def; }
  function onKey(key) {
    var c = BASE_COLS.filter(function (b) { return b.key === key; })[0];
    return c ? isOn(c) : false;
  }

  /* ---------- dados por parada (grupo) ---------- */
  function routeStopForGroup(g) {
    if (typeof activeRoute === "undefined" || !activeRoute || !activeRoute.stops || !g._sourceIndexes) return null;
    var first = g._sourceIndexes[0];
    var found = activeRoute.stops.filter(function (s) {
      return Array.isArray(s.sourceIndexes) && s.sourceIndexes.indexOf(first) >= 0;
    })[0];
    return found || null;
  }
  function groupValue(g, key) {
    var items = g.items || [];
    switch (key) {
      case "bairro": return g.neighborhood || (items[0] && items[0].neighborhood) || "";
      case "cidade": return g.city || (items[0] && items[0].city) || "Anápolis";
      case "cep": return uniq(items.map(function (i) { return i.values && i.values[7]; })).join(" / ");
      case "pacotes": return String(items.length);
      case "paradas": return uniq(g.stopNumbers || items.map(function (i) { return i.stop; })).join(" / ");
      case "obs": return uniq(items.map(function (i) { return i.observation; })).join(" / ");
      case "atid": return uniq(items.map(function (i) { return i.values && i.values[0]; })).join(", ");
      case "spx": return uniq(items.map(function (i) { return i.values && i.values[3]; })).join(", ");
    }
    if (key.indexOf("x:") === 0) {
      var k = key.slice(2);
      return uniq(items.map(function (i) { return i.extra && i.extra[k]; })).join(" / ");
    }
    return "";
  }
  function isLineExtra(c) { return c.key === "cep" || c.key === "atid" || c.key === "spx" || c.extra; }
  function haystack(g) {
    var parts = [g.address];
    catalog().forEach(function (c) { if (!c.exportOnly) parts.push(groupValue(g, c.key)); });
    return norm(parts.join(" "));
  }

  /* ---------- lista principal: colunas + filtros ---------- */
  var F = { q: "", bairro: "", type: "all" };

  function afterRender() {
    var cards = document.querySelectorAll("#stopsList .stop-card");
    var groups = groupStops();
    var cat = catalog();
    cards.forEach(function (card, i) {
      var g = groups[i];
      if (!g) return;
      card.dataset.gi = String(i);
      var info = card.querySelector(".stop-info");
      if (!info) return;
      Array.prototype.forEach.call(info.querySelectorAll("[data-ex]"), function (n) { n.remove(); });
      var ps = Array.prototype.slice.call(info.querySelectorAll("p"));
      var desc = ps.filter(function (p) { return !p.classList.contains("subline"); })[0];
      var obsP = ps.filter(function (p) { return p.classList.contains("subline") && p.textContent.indexOf("Observação:") === 0; })[0];
      var subP = ps.filter(function (p) { return p.classList.contains("subline") && p.textContent.indexOf("Pacotes:") === 0; })[0];
      var tag = info.querySelector(".group-tag");
      if (desc) {
        var t = [onKey("bairro") ? groupValue(g, "bairro") : "", onKey("cidade") ? (g.city || "Anápolis-GO") : ""].filter(Boolean).join(" • ");
        desc.textContent = t;
        desc.style.display = t ? "" : "none";
      }
      if (obsP) obsP.style.display = onKey("obs") ? "" : "none";
      if (subP) {
        var parts = [];
        if (onKey("pacotes")) parts.push("Pacotes: " + g.items.length);
        if (onKey("paradas")) parts.push("Parada(s) Shopee: " + (groupValue(g, "paradas") || "não informada(s)"));
        subP.textContent = parts.join(" • ");
        subP.style.display = parts.length ? "" : "none";
      }
      if (tag) tag.style.display = onKey("pacotes") ? "" : "none";
      cat.forEach(function (c) {
        if (!isLineExtra(c) || !isOn(c)) return;
        var v = groupValue(g, c.key);
        if (!v) return;
        var p = el("p", "subline", c.label + ": " + v);
        p.dataset.ex = "1";
        info.appendChild(p);
      });
    });
    refreshFilterOptions();
    applyFilters();
  }

  function refreshFilterOptions() {
    var sel = $x("exFilterBairro");
    if (!sel) return;
    var groups = groupStops();
    var list = uniq(groups.map(function (g) { return groupValue(g, "bairro"); })).sort(function (a, b) { return a.localeCompare(b, "pt-BR"); });
    var sig = list.join("|");
    if (sel.dataset.sig === sig) return;
    sel.dataset.sig = sig;
    sel.replaceChildren();
    var all = el("option", "", "Todos os bairros");
    all.value = "";
    sel.append(all);
    list.forEach(function (b) {
      var o = el("option", "", b);
      o.value = b;
      sel.append(o);
    });
    if (F.bairro && list.indexOf(F.bairro) < 0) F.bairro = "";
    sel.value = F.bairro;
  }

  function applyFilters() {
    var groups = groupStops();
    var shown = 0, total = 0;
    var q = norm(F.q);
    document.querySelectorAll("#stopsList .stop-card").forEach(function (card) {
      var g = groups[Number(card.dataset.gi)];
      if (!g) return;
      total++;
      var ok = true;
      if (F.bairro && norm(groupValue(g, "bairro")) !== norm(F.bairro)) ok = false;
      if (ok && F.type === "multi" && g.items.length < 2) ok = false;
      if (ok && F.type === "single" && g.items.length !== 1) ok = false;
      if (ok && q && haystack(g).indexOf(q) < 0) ok = false;
      card.style.display = ok ? "" : "none";
      if (ok) shown++;
    });
    var c = $x("exFilterCount");
    if (c) c.textContent = (F.q || F.bairro || F.type !== "all") ? "Mostrando " + shown + " de " + total + " paradas" : "";
  }

  /* ---------- tela da rota: extras + filtro de status ---------- */
  var RF = { status: "all", q: "" };
  function routeAfterRender() {
    var list = $x("routeStopsList");
    if (!list || typeof activeRoute === "undefined" || !activeRoute) return;
    var cat = catalog();
    var q = norm(RF.q);
    list.querySelectorAll(".route-stop-row").forEach(function (row, i) {
      var s = activeRoute.stops[i];
      if (!s) return;
      var items = (s.sourceIndexes || []).map(function (ix) { return stops[ix]; }).filter(Boolean);
      var g = { items: items, neighborhood: s.neighborhood, city: items[0] && items[0].city, stopNumbers: items.map(function (x) { return x.stop; }) };
      var info = row.querySelector(".route-stop-info");
      var extraText = [];
      if (info) {
        Array.prototype.forEach.call(info.querySelectorAll("[data-ex]"), function (n) { n.remove(); });
        if (items.length) {
          cat.forEach(function (c) {
            if (!isLineExtra(c)) return;
            var v = groupValue(g, c.key);
            if (v) extraText.push(v);
            if (!isOn(c) || !v) return;
            var p = el("p", "", c.label + ": " + v);
            p.dataset.ex = "1";
            info.appendChild(p);
          });
        }
      }
      var ok = true;
      if (RF.status !== "all" && s.status !== RF.status) ok = false;
      if (ok && q) {
        var hay = norm([s.address, s.neighborhood, s.observation, s.stopNumber].concat(extraText).join(" "));
        if (hay.indexOf(q) < 0) ok = false;
      }
      row.style.display = ok ? "" : "none";
    });
    document.querySelectorAll("#exRouteChips .ex-chip").forEach(function (b) {
      b.classList.toggle("on", b.getAttribute("data-s") === RF.status);
    });
  }

  /* ---------- modal: colunas visíveis ---------- */
  function openColumns() {
    var m = modal("Colunas visíveis", "PERSONALIZAR");
    m.sheet.append(el("p", "ex-note", "As colunas marcadas aparecem em cada parada e vão na planilha personalizada. O endereço sempre aparece. Colunas marcadas como “planilha” só entram na exportação."));
    var rows = el("div", "ex-rows");
    var boxes = [];
    catalog().forEach(function (c) {
      var r = el("div", "ex-row");
      var name = el("div", "ex-name");
      name.append(el("span", "", c.label));
      if (c.exportOnly) name.append(el("small", "", "só na planilha"));
      var lab = el("label");
      var cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = isOn(c);
      lab.append(cb);
      r.append(name, lab);
      rows.append(r);
      boxes.push({ c: c, cb: cb });
    });
    m.sheet.append(rows);
    var foot = el("div", "route-edit-footer");
    var cancel = button("Cancelar", "route-edit-cancel", m.dismiss);
    var save = button("Aplicar", "route-edit-save", function () {
      boxes.forEach(function (b) { colPrefs[b.c.key] = b.cb.checked; });
      saveColPrefs();
      m.dismiss();
      render();
      if (typeof activeRoute !== "undefined" && activeRoute) routeRender();
    });
    foot.append(cancel, save);
    m.sheet.append(foot);
  }

  /* ---------- exportar planilha personalizada ---------- */
  function statusLabel(s) {
    return s === "delivered" ? "Entregue" : s === "failed" ? "Não entregue" : s === "pending" ? "Pendente" : "";
  }
  async function exportCustom() {
    if (!stops.length) { alert("Não há paradas para exportar."); return; }
    if (!window.ExcelJS) { alert("A biblioteca Excel não carregou. Conecte-se à internet e atualize a página."); return; }
    var btn = $x("exExportCustom");
    var oldText = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "Gerando planilha..."; }
    try {
      var groups = groupStops();
      var withRoute = groups.map(function (g, i) { return { g: g, i: i, rs: routeStopForGroup(g) }; });
      if (typeof activeRoute !== "undefined" && activeRoute && activeRoute.stops) {
        withRoute.sort(function (a, b) {
          var ia = a.rs ? activeRoute.stops.indexOf(a.rs) : 1e9 + a.i;
          var ib = b.rs ? activeRoute.stops.indexOf(b.rs) : 1e9 + b.i;
          return ia - ib;
        });
      }
      var cols = catalog().filter(isOn);
      var headers = ["Endereço"].concat(cols.map(function (c) { return c.label; }));
      var rows = withRoute.map(function (o, n) {
        var g = o.g, rs = o.rs;
        var coord = coordinates(g.items[0]) || (rs && { lat: rs.lat, lng: rs.lng }) || null;
        var line = [g.address || ""];
        cols.forEach(function (c) {
          var v;
          if (c.key === "ordem") v = rs ? activeRoute.stops.indexOf(rs) + 1 : n + 1;
          else if (c.key === "status") v = rs ? statusLabel(rs.status) : "";
          else if (c.key === "lat") v = coord ? coord.lat : "";
          else if (c.key === "lng") v = coord ? coord.lng : "";
          else v = groupValue(g, c.key);
          line.push(v);
        });
        return line;
      });
      var wb = new ExcelJS.Workbook();
      var ws = wb.addWorksheet("Rota");
      ws.addRow(headers);
      ws.getRow(1).font = { bold: true };
      ws.views = [{ state: "frozen", ySplit: 1 }];
      rows.forEach(function (r) { ws.addRow(r); });
      ws.columns.forEach(function (col, idx) {
        var max = String(headers[idx] || "").length;
        rows.forEach(function (r) { max = Math.max(max, String(r[idx] == null ? "" : r[idx]).length); });
        col.width = Math.min(60, Math.max(10, max + 2));
      });
      var out = await wb.xlsx.writeBuffer();
      var blob = new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = "Shopee_Rota_Personalizada_" + new Date().toISOString().slice(0, 10) + ".xlsx";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      alert("Erro ao exportar: " + (err.message || err));
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = oldText; }
    }
  }

  /* ---------- importar outra planilha, escolhendo colunas ---------- */
  var ADDR_RE = /endere|address|logradouro|\brua\b|street|bairro|cidade|city|munic[ií]pio|\bcep\b|zip|postal/i;
  var SHOW_RE = /nome|name|pedido|order|rastre|track|destinat|recipient|telefone|phone|obs|produto|item|volume|peso|janela|window/i;

  function parseCsv(text) {
    text = text.replace(/^\uFEFF/, "");
    var first = text.split(/\r?\n/)[0] || "";
    var delim = [";", "\t", ","].map(function (c) { return [c, first.split(c).length]; })
      .sort(function (a, b) { return b[1] - a[1]; })[0][0];
    var rows = [], row = [], cell = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === delim) { row.push(cell); cell = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text[i + 1] === "\n") i++;
        row.push(cell); cell = "";
        if (row.some(function (v) { return v.trim() !== ""; })) rows.push(row);
        row = [];
      } else cell += ch;
    }
    row.push(cell);
    if (row.some(function (v) { return v.trim() !== ""; })) rows.push(row);
    return rows.map(function (r) { return r.map(function (v) { return v.trim(); }); });
  }
  window.__exParseCsv = parseCsv;

  async function readSheet(file) {
    var name = file.name.toLowerCase();
    if (/\.(csv|txt|tsv)$/.test(name)) return parseCsv(await file.text());
    if (!window.ExcelJS) throw new Error("A biblioteca Excel não carregou. Conecte-se à internet e tente novamente.");
    var wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await file.arrayBuffer());
    var sheet = wb.worksheets[0];
    if (!sheet) throw new Error("Não encontrei nenhuma aba na planilha.");
    var rows = [];
    var colCount = sheet.columnCount;
    sheet.eachRow({ includeEmpty: false }, function (row) {
      var vals = [];
      for (var c = 1; c <= colCount; c++) {
        var t = row.getCell(c).text;
        vals.push(t == null ? "" : String(t).trim());
      }
      rows.push(vals);
    });
    return rows;
  }

  function nextStopNumber() {
    var max = 0;
    stops.forEach(function (s) {
      var n = String(s.stop == null ? "" : s.stop).trim();
      if (/^\d+$/.test(n)) max = Math.max(max, Number(n));
    });
    return max + 1;
  }

  async function onImportFile(file) {
    try {
      var rows = await readSheet(file);
      if (rows.length < 2) throw new Error("A planilha está vazia ou só tem o cabeçalho.");
      var seen = {};
      var cols = rows[0].map(function (c, i) {
        var n = String(c || "").trim() || ("Coluna " + (i + 1));
        if (seen[n]) { seen[n]++; n = n + " (" + seen[n] + ")"; } else seen[n] = 1;
        return n;
      });
      var data = rows.slice(1).filter(function (r) { return r.some(function (v) { return String(v).trim() !== ""; }); })
        .map(function (r) { return cols.map(function (_, i) { return String(r[i] == null ? "" : r[i]).trim(); }); });
      if (!data.length) throw new Error("Não encontrei linhas com dados.");
      openImportModal(file.name, cols, data);
    } catch (err) {
      alert("Não foi possível ler a planilha: " + (err.message || err));
    }
  }

  function openImportModal(fileName, cols, data) {
    var m = modal("Importar planilha", "ESCOLHER COLUNAS");
    m.sheet.append(el("p", "ex-note", fileName + " • " + data.length + " linhas. Marque as colunas que formam o endereço e as que quer ver em cada parada. Os pacotes serão somados à rota atual."));
    var head = el("div", "ex-head");
    head.append(el("span", "", "Endereço"), el("span", "", "Mostrar"));
    m.sheet.append(head);
    var rowsBox = el("div", "ex-rows");
    var ctrl = [];
    cols.forEach(function (c, i) {
      var sample = "";
      for (var r = 0; r < data.length && !sample; r++) sample = data[r][i];
      var a = ADDR_RE.test(c), s = !a && SHOW_RE.test(c);
      var row = el("div", "ex-row");
      var name = el("div", "ex-name");
      name.append(el("strong", "", c), el("small", "", sample));
      var la = el("label"), ca = document.createElement("input");
      ca.type = "checkbox"; ca.checked = a; la.append(ca);
      var ls = el("label"), cs = document.createElement("input");
      cs.type = "checkbox"; cs.checked = s; ls.append(cs);
      row.append(name, la, ls);
      rowsBox.append(row);
      ctrl.push({ a: ca, s: cs });
    });
    m.sheet.append(rowsBox);
    var status = el("p", "ex-note");
    var failedBox = el("div", "ex-failed");
    failedBox.hidden = true;
    m.sheet.append(status, failedBox);
    var foot = el("div", "route-edit-footer");
    var cancel = button("Fechar", "route-edit-cancel", function () { cancelled = true; m.dismiss(); });
    var go = button("Importar " + data.length + " paradas", "route-edit-save");
    foot.append(cancel, go);
    m.sheet.append(foot);
    var running = false, cancelled = false;

    go.onclick = async function () {
      if (running) return;
      var addr = [], show = [];
      ctrl.forEach(function (c, i) { if (c.a.checked) addr.push(i); if (c.s.checked) show.push(i); });
      if (!addr.length) { alert("Marque pelo menos uma coluna de endereço."); return; }
      if (!navigator.onLine) { alert("Conecte-se à internet para localizar os endereços."); return; }
      if (typeof routeGeocode !== "function") { alert("Função de busca de endereços indisponível."); return; }
      running = true; cancelled = false; go.disabled = true;
      var bairroIdx = cols.findIndex(function (c) { return /^bairro/i.test(c); });
      var total = data.length, done = 0, next = 0, out = new Array(total);
      var showProgress = function () { status.textContent = "Localizando endereços: " + done + " de " + total; };
      showProgress();
      async function worker() {
        while (!cancelled && next < total) {
          var i = next++, row = data[i];
          var text = addr.map(function (c) { return row[c]; }).filter(Boolean).join(", ");
          var nb = bairroIdx >= 0 ? row[bairroIdx] : "";
          var res = null;
          if (text) {
            try { res = await routeGeocode(text, ""); } catch (e) { res = null; }
          }
          out[i] = { text: text, nb: nb, res: res };
          done++; showProgress();
        }
      }
      await Promise.all([worker(), worker(), worker()]);
      running = false;
      if (cancelled) return;
      var base = stops.length, num = nextStopNumber(), added = [], failed = [];
      out.forEach(function (o, i) {
        if (!o) return;
        if (!o.res) { failed.push("Linha " + (i + 2) + ": " + (o.text || "sem endereço")); return; }
        var extra = {};
        cols.forEach(function (c, k) { if (data[i][k] !== "") extra[c] = data[i][k]; });
        var number = String(num++);
        added.push({
          stop: number, address: o.text, neighborhood: o.nb || "", city: "Anápolis", observation: "",
          values: ["", "", number, "", o.text, o.nb || "", "Anápolis", "", o.res.lat, o.res.lng],
          _lat: o.res.lat, _lng: o.res.lng, extra: extra
        });
      });
      if (added.length) {
        cols.forEach(function (c, k) { colPrefs["x:" + c] = show.indexOf(k) >= 0; });
        saveColPrefs();
        added.forEach(function (it) { stops.push(it); });
        save();
        var addedToRoute = 0;
        if (typeof activeRoute !== "undefined" && activeRoute && !activeRoute.finishedAt) {
          groupStops(added).forEach(function (g, gi) {
            var first = g.items[0], c = coordinates(first);
            if (!c) return;
            activeRoute.stops.push({
              id: "i" + Date.now().toString(36) + gi,
              stopNumber: (g.stopNumbers || []).join(", "),
              address: g.address, neighborhood: g.neighborhood || "", observation: "",
              packages: g.items.length, lat: c.lat, lng: c.lng, status: "pending",
              sourceIndexes: (g._sourceIndexes || []).map(function (x) { return base + x; })
            });
            addedToRoute++;
          });
          activeRoute.geometry = [];
          routeSave(); routeRender();
          if (typeof routeMap !== "undefined" && routeMap) routeDraw();
        }
        status.textContent = added.length + " pacotes adicionados" + (failed.length ? " • " + failed.length + " não localizados" : "") + ".";
        go.textContent = "Concluído";
        if (addedToRoute && confirm(addedToRoute + " paradas novas entraram no fim da rota em andamento. Reotimizar as pendentes agora?")) {
          routeReoptimize();
        }
      } else {
        status.textContent = "Nenhum endereço foi localizado.";
        go.disabled = false;
      }
      if (failed.length) { failedBox.textContent = failed.join("\n"); failedBox.hidden = false; }
    };
  }

  /* ---------- tocar e segurar no mapa da rota: nova parada ---------- */
  function attachLongPress() {
    if (typeof routeMap === "undefined" || !routeMap || routeMap.__exLP) return;
    routeMap.__exLP = true;
    var mc = routeMap.getContainer(), timer = null, x0 = 0, y0 = 0, active = {};
    var cancel = function () { clearTimeout(timer); timer = null; };
    mc.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    mc.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (e.target.closest(".leaflet-marker-icon,.leaflet-control,.leaflet-popup,.leaflet-tooltip")) return;
      active[e.pointerId] = 1;
      if (Object.keys(active).length > 1) { cancel(); return; }
      x0 = e.clientX; y0 = e.clientY;
      var ev = { clientX: e.clientX, clientY: e.clientY };
      cancel();
      timer = setTimeout(function () { timer = null; addStopFromMap(routeMap.mouseEventToLatLng(ev)); }, 700);
    }, { passive: true });
    mc.addEventListener("pointermove", function (e) {
      if (timer && (Math.abs(e.clientX - x0) > 10 || Math.abs(e.clientY - y0) > 10)) cancel();
    }, { passive: true });
    ["pointerup", "pointercancel", "pointerleave"].forEach(function (t) {
      mc.addEventListener(t, function (e) { delete active[e.pointerId]; cancel(); }, { passive: true });
    });
  }

  function addStopFromMap(ll) {
    try { if (navigator.vibrate) navigator.vibrate(40); } catch (_) {}
    if (typeof activeRoute === "undefined" || !activeRoute || activeRoute.finishedAt) return;
    var point = { lat: ll.lat, lng: ll.lng };
    var m = modal("Nova parada neste ponto", "ADICIONAR NO MAPA");
    var fallback = "Ponto no mapa (" + point.lat.toFixed(5) + ", " + point.lng.toFixed(5) + ")";
    var touched = false, city = "Anápolis", postal = "";

    var lAddr = el("label", "", "Endereço");
    var addr = el("input", "route-edit-input");
    addr.placeholder = "Consultando endereço...";
    addr.addEventListener("input", function () { touched = true; });
    var lNb = el("label", "", "Bairro");
    var nb = el("input", "route-edit-input");
    nb.placeholder = "Bairro";
    var lNum = el("label", "", "Número da parada / identificação");
    var num = el("input", "route-edit-input");
    num.inputMode = "numeric";
    var n0 = nextStopNumber();
    num.value = stops.length ? String(n0) : "";
    var lObs = el("label", "", "Observação (opcional)");
    var obs = el("input", "route-edit-input");
    obs.placeholder = "Ex.: Quadra 12, lote 08";
    var info = el("p", "ex-note", "A nova parada entra no fim da rota. Depois você pode reotimizar as pendentes.");

    m.sheet.append(lAddr, addr, lNb, nb, lNum, num, lObs, obs, info);
    var foot = el("div", "route-edit-footer");
    var cancel = button("Cancelar", "route-edit-cancel", m.dismiss);
    var add = button("Adicionar parada", "route-edit-save");
    foot.append(cancel, add);
    m.sheet.append(foot);

    (async function () {
      try {
        var r = await geoapifyReverse(point);
        if (!touched) addr.value = r.address || fallback;
        if (!nb.value) nb.value = r.neighborhood || "";
        city = r.city || city; postal = r.postal || "";
      } catch (e) {
        if (!touched && !addr.value) addr.value = fallback;
      }
    })();

    add.onclick = function () {
      var address = addr.value.trim() || fallback;
      var number = num.value.trim();
      if (number && stops.some(function (s) { return String(s.stop) === number; })) {
        alert("Já existe uma parada com esse número. Escolha outro.");
        return;
      }
      var neighborhood = nb.value.trim(), observation = obs.value.trim();
      var item = {
        stop: number, address: address, neighborhood: neighborhood, city: city, observation: observation,
        values: ["", "", number, "", address, neighborhood, city, postal, point.lat, point.lng],
        _lat: point.lat, _lng: point.lng, extra: {}
      };
      var idx = stops.length;
      stops.push(item);
      save();
      activeRoute.stops.push({
        id: "m" + Date.now().toString(36), stopNumber: number, address: address, neighborhood: neighborhood,
        observation: observation, packages: 1, lat: point.lat, lng: point.lng, status: "pending", sourceIndexes: [idx]
      });
      activeRoute.geometry = [];
      routeSave(); routeRender(); routeDraw();
      m.dismiss();
      if (routePending().length > 1 && confirm("Parada adicionada no fim da rota. Reotimizar as pendentes agora?")) {
        routeReoptimize();
      }
    };
  }

  /* ---------- montar a interface ---------- */
  function installUI() {
    // 1) importar outra planilha
    var importStatus = $x("importStatus");
    if (importStatus && !$x("exImportButton")) {
      var file = document.createElement("input");
      file.type = "file"; file.id = "exImportFile"; file.hidden = true;
      file.accept = ".xlsx,.csv,.tsv,.txt";
      file.addEventListener("change", function () {
        var f = file.files && file.files[0];
        file.value = "";
        if (f) onImportFile(f);
      });
      var btn = button("Importar outra planilha (escolher colunas)", "secondary", function () { file.click(); });
      btn.id = "exImportButton";
      var hint = el("p", "hint", "Para planilhas que não são da Shopee: você escolhe quais colunas formam o endereço e quais aparecem em cada parada. Os pacotes são somados à rota atual.");
      importStatus.parentNode.insertBefore(btn, importStatus);
      importStatus.parentNode.insertBefore(file, importStatus);
      importStatus.parentNode.insertBefore(hint, importStatus);
    }
    // 2) ferramentas e filtros no resumo da rota
    var empty = $x("emptyState");
    if (empty && !$x("exSummaryTools")) {
      var tools = el("div");
      tools.id = "exSummaryTools";
      var bar = el("div", "ex-toolbar");
      var bCols = button("Colunas visíveis", "secondary", openColumns);
      bCols.id = "exColsButton";
      var bExp = button("Exportar planilha personalizada", "secondary", exportCustom);
      bExp.id = "exExportCustom";
      bar.append(bCols, bExp);
      var filter = el("div", "ex-filter");
      var q = document.createElement("input");
      q.id = "exFilterText"; q.type = "search"; q.placeholder = "Filtrar por endereço, bairro, pacote...";
      q.addEventListener("input", function () { F.q = q.value.trim(); applyFilters(); });
      var sb = document.createElement("select");
      sb.id = "exFilterBairro";
      sb.addEventListener("change", function () { F.bairro = sb.value; applyFilters(); });
      var st = document.createElement("select");
      st.id = "exFilterType";
      [["all", "Todas as paradas"], ["multi", "Só com 2 ou mais pacotes"], ["single", "Só com 1 pacote"]].forEach(function (o) {
        var op = el("option", "", o[1]); op.value = o[0]; st.append(op);
      });
      st.addEventListener("change", function () { F.type = st.value; applyFilters(); });
      var count = el("span", "ex-count"); count.id = "exFilterCount";
      filter.append(q, sb, st, count);
      tools.append(bar, filter);
      empty.parentNode.insertBefore(tools, empty);
    }
    // 3) filtro na tela da rota
    var list = $x("routeStopsList");
    if (list && !$x("exRouteFilter")) {
      var rf = el("div", "ex-routefilter");
      rf.id = "exRouteFilter";
      var chips = el("div", "ex-chiprow");
      chips.id = "exRouteChips";
      [["all", "Todas"], ["pending", "Pendentes"], ["delivered", "Entregues"], ["failed", "Não entregues"]].forEach(function (o) {
        var c = button(o[1], "ex-chip" + (o[0] === "all" ? " on" : ""), function () { RF.status = o[0]; routeAfterRender(); });
        c.setAttribute("data-s", o[0]);
        chips.append(c);
      });
      var rq = document.createElement("input");
      rq.type = "search"; rq.placeholder = "Filtrar paradas da rota";
      rq.addEventListener("input", function () { RF.q = rq.value.trim(); routeAfterRender(); });
      rf.append(chips, rq);
      list.parentNode.insertBefore(rf, list);
    }
    // 4) dica do toque longo
    var canvas = $x("routeMapCanvas");
    if (canvas && !$x("exMapNote")) {
      var note = el("p", "ex-mapnote", "Dica: toque e segure no mapa para adicionar uma nova parada.");
      note.id = "exMapNote";
      canvas.parentNode.insertBefore(note, canvas.nextSibling);
    }
  }

  /* ---------- ligar nas funções do app.js ---------- */
  var _render = window.render;
  window.render = function () {
    var r = _render.apply(this, arguments);
    try { afterRender(); } catch (e) { console.warn("extras.render:", e); }
    return r;
  };
  var _routeRender = window.routeRender;
  window.routeRender = function () {
    var r = _routeRender.apply(this, arguments);
    try { routeAfterRender(); } catch (e) { console.warn("extras.routeRender:", e); }
    return r;
  };
  var _routeInitMap = window.routeInitMap;
  window.routeInitMap = async function () {
    var r = await _routeInitMap.apply(this, arguments);
    try { attachLongPress(); } catch (e) { console.warn("extras.longpress:", e); }
    return r;
  };

  installUI();
  render();
})();