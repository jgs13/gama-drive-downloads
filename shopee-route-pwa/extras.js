/* Gama Route - extras.js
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
    ".ex-mapnote{position:absolute;top:calc(env(safe-area-inset-top,0px) + 96px);left:12px;right:76px;z-index:999;max-width:340px;margin:0;padding:7px 12px;border-radius:999px;background:rgba(255,255,255,.94);box-shadow:0 2px 10px #0002;font-size:12px;line-height:1.35;color:#33465c;pointer-events:none}";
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
      var filename = "Shopee_Rota_Personalizada_" + new Date().toISOString().slice(0, 10) + ".xlsx";
      if (typeof window.shopeeRouteExportFile !== "function") throw new Error("O módulo de exportação não carregou. Feche e abra o Gama Route novamente.");
      window.shopeeRouteExportFile(blob, filename);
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
        var r = await mapboxReverse(point);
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
  if(typeof _routeInitMap==="function"){
   window.routeInitMap = async function () {
    var r = await _routeInitMap.apply(this, arguments);
    try { attachLongPress(); } catch (e) { console.warn("extras.longpress:", e); }
    return r;
   };
  }

  installUI();
  render();
})();
/* Circuit-style map home, drawer, route history and package outcome icons. */
(function(){
"use strict";
const $=id=>document.getElementById(id),H="shopeeRouteHistory",A="shopeeRouteActivePlan";
let homeMap=null,homeLocationMarker=null,homeAccuracyCircle=null,previousActive=null,historyView=false,historyViewItemId=null;
const css=document.createElement("style");
css.textContent=[
"#circuitHome{position:fixed;inset:0;z-index:8800;background:#eef1f4;color:#17212b;display:flex;flex-direction:column}",
"#circuitHome[hidden],#circuitDrawer[hidden]{display:none!important}",
".ch-map-wrap{position:relative;flex:1;min-height:0}#circuitHomeMap{position:absolute;inset:0;background:#e9edf1}#circuitHomeMap .leaflet-container{width:100%;height:100%}",
".ch-top{position:absolute;z-index:500;top:calc(10px + env(safe-area-inset-top,0px));left:12px;right:12px;display:flex;align-items:center;gap:12px;pointer-events:none}",
".ch-menu{pointer-events:auto;width:48px;height:48px;border:0;border-radius:50%;background:#fff;color:#17212b;box-shadow:0 2px 10px #0004;font-size:25px;transition:transform .15s ease,box-shadow .15s ease}.ch-menu:active{transform:scale(.94)}",
".ch-brand{pointer-events:auto;background:#fff;border-radius:999px;padding:9px 13px;box-shadow:0 2px 10px #0002;font-weight:800}.ch-brand small{display:block;font-size:10px;color:#687586;font-weight:600;margin-top:2px}",
".ch-location{position:absolute;z-index:450;right:14px;top:76px;width:46px;height:46px;border:0;border-radius:50%;background:#fff;box-shadow:0 2px 10px #0004;font-size:20px;color:#1874ff;transition:transform .15s ease,box-shadow .15s ease}.ch-location:active{transform:scale(.94)}",
".ch-bottom{position:absolute;z-index:450;left:12px;right:12px;bottom:calc(14px + env(safe-area-inset-bottom,0px));display:flex;justify-content:center}.ch-add{width:min(100%,440px);min-height:54px;border:0;border-radius:16px;background:#1874ff;color:#fff;font-size:16px;font-weight:800;box-shadow:0 6px 18px rgba(24,116,255,.28);transition:transform .15s ease,box-shadow .15s ease}.ch-add:active{transform:scale(.97)}",
".ch-continue-wrap{position:absolute;z-index:450;left:12px;right:12px;bottom:calc(82px + env(safe-area-inset-bottom,0px));display:flex;justify-content:center}.ch-continue{width:min(100%,440px);min-height:50px;border:0;border-radius:16px;background:#fff;color:#1874ff;font-size:15px;font-weight:800;box-shadow:0 2px 10px #0002;transition:transform .15s ease,box-shadow .15s ease}.ch-continue:active{transform:scale(.97)}.ch-continue[hidden]{display:none!important}",
"#circuitDrawer{position:fixed;inset:0;z-index:10000;background:#0b142455;display:flex}.ch-drawer{width:min(86vw,370px);height:100%;background:#fff;box-shadow:8px 0 30px #0003;display:flex;flex-direction:column;padding:calc(18px + env(safe-area-inset-top,0px)) 16px calc(14px + env(safe-area-inset-bottom,0px));overflow:auto}",
".ch-drawer-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:22px}.ch-drawer-head strong{font-size:20px}.ch-close{width:40px;height:40px;border:0;border-radius:10px;background:#f1f3f6;font-size:22px}",
".ch-new{width:100%;min-height:50px;border:0;border-radius:12px;background:#1874ff;color:white;font-size:15px;font-weight:800;text-align:left;padding:0 16px}.ch-history-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:24px 0 10px}.ch-history-title{font-size:12px;letter-spacing:.08em;color:#748092;font-weight:800;margin:0 4px}.ch-clear-history{border:0;background:#fff0f0;color:#b42318;border-radius:8px;padding:7px 9px;font-size:11px;font-weight:800}.ch-history-list{display:flex;flex-direction:column;gap:8px}",
".ch-history-item{border:1px solid #e4e8ee;border-radius:12px;background:#fff;padding:12px;text-align:left;color:#17212b}.ch-history-item strong{display:block;font-size:14px}.ch-history-item span{display:block;font-size:12px;color:#6b7786;margin-top:5px}.ch-empty{padding:16px 10px;color:#7a8796;font-size:13px;line-height:1.45}",
".ch-account{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin-bottom:18px;padding-bottom:16px;border-bottom:1px solid #edf0f3}",
".ch-account-info{min-width:0}.ch-account-info strong{display:block;font-size:15px;overflow-wrap:anywhere}.ch-account-info small{display:block;font-size:12px;color:#748092;margin-top:3px}",
".ch-account-actions{display:flex;gap:6px;flex-shrink:0}.ch-icon-btn{width:38px;height:38px;border:0;border-radius:10px;background:#f1f3f6;color:#17212b;font-size:18px;font-weight:800}",
".ch-history-month{font-size:12px;letter-spacing:.06em;color:#748092;font-weight:800;margin:14px 4px 6px}",
".ch-history-item{display:grid;grid-template-columns:auto 1fr;gap:1px 10px;align-items:baseline;text-align:left}",
".ch-history-item .ch-history-date{grid-column:1;grid-row:1;color:#748092;font-size:12px;font-weight:700;white-space:nowrap}",
".ch-history-item strong{grid-column:2;grid-row:1;font-size:14px}",
".ch-history-item>span:not(.ch-history-date){grid-column:2;grid-row:2;font-size:12px;color:#6b7786;margin-top:2px}",
".ch-history-item .ch-history-more{position:absolute;top:6px;right:6px;width:34px;height:34px;border:0;border-radius:9px;background:transparent;color:#5b6b7c;font-size:20px;font-weight:800}",
".ch-history-detail{position:fixed;inset:0;z-index:10100;background:#10182877;display:flex;align-items:flex-end}.ch-history-sheet{background:#fff;width:100%;max-height:78dvh;overflow:auto;border-radius:20px 20px 0 0;padding:20px 16px calc(20px + env(safe-area-inset-bottom,0px))}.ch-history-sheet h2{font-size:19px;margin:0 0 6px}.ch-history-sheet p{font-size:13px;color:#687586}.ch-history-stop{padding:10px 0;border-bottom:1px solid #edf0f3;font-size:13px}.ch-history-stop b{display:block;margin-bottom:3px}.ch-history-actions{display:flex;gap:8px;margin-top:16px}.ch-history-actions button{flex:1;min-height:44px;border-radius:10px;border:1px solid #d8e0e9;background:#fff;font-weight:700}.ch-history-actions .primary{background:#1874ff;color:#fff;border:0}",
".ch-back{position:fixed;z-index:8900;top:calc(12px + env(safe-area-inset-top,0px));left:12px;min-height:42px;border:0;border-radius:12px;background:#fff;color:#17212b;padding:0 14px;box-shadow:0 3px 14px #14202e30;font-weight:700}",
"#routeDelivered,#routeFailed{display:flex!important;align-items:center;justify-content:center;min-height:48px!important;font-size:0!important;padding:5px!important;border-radius:12px!important}#routeDelivered svg,#routeFailed svg{width:29px;height:29px;display:block}#routeDelivered{background:#e9f8ef!important;border:1px solid #b8e8c8!important;color:#159447!important}#routeFailed{background:#fff0f0!important;border:1px solid #f1c3c3!important;color:#d83232!important}.route-actions{grid-template-columns:1fr 1fr!important}",
"@media(min-width:700px){.ch-drawer{width:390px}.ch-top{left:20px;right:20px}.ch-bottom{bottom:24px}}"
].join("\n");
document.head.append(css);
function historyItems(){try{return JSON.parse(localStorage.getItem(H)||"[]")||[]}catch(_){return[]}}
function persistHistoryView(){
 if(!historyView||!historyViewItemId||!activeRoute||!Array.isArray(activeRoute.stops))return false;
 const items=historyItems();
 const index=items.findIndex(item=>String(item.id||item.createdAt||item.finishedAt)===String(historyViewItemId));
 if(index<0)return false;
 const snapshot=JSON.parse(JSON.stringify(activeRoute));
 items[index].routeSnapshot=snapshot;
 items[index].stops=snapshot.stops.map(stop=>({...stop}));
 items[index].total=snapshot.stops.length;
 items[index].delivered=snapshot.stops.filter(stop=>stop.status==="delivered").length;
 items[index].failed=snapshot.stops.filter(stop=>stop.status==="failed").length;
 localStorage.setItem(H,JSON.stringify(items));
 return true;
}
if(typeof routeSave==="function"){
 const saveActiveRoute=routeSave;
 routeSave=function(){
  const result=saveActiveRoute.apply(this,arguments);
  if(persistHistoryView())window.refreshHistory();
  try{if(typeof updateContinueRouteButton==="function")updateContinueRouteButton();}catch(_){}
  return result;
 };
}
function dateLabel(v){const d=new Date(v);return Number.isNaN(d.getTime())?"Data não informada":d.toLocaleDateString("pt-BR",{weekday:"short",day:"2-digit",month:"short",year:"numeric"})}
function drawer(show){$("circuitDrawer").hidden=!show;if(show)window.refreshHistory()}
window.gamaRouteOpenDrawer=drawer;
function historyMonthKey(v){const d=new Date(v);if(Number.isNaN(d.getTime()))return "";return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0");}
function historyMonthLabel(v){
 const d=new Date(v);if(Number.isNaN(d.getTime()))return "Sem data";
 const now=new Date();
 if(d.getFullYear()===now.getFullYear()&&d.getMonth()===now.getMonth())return "Início deste mês";
 return d.toLocaleDateString("pt-BR",{month:"short",year:"numeric"});
}
function historyItemName(item){
 if(item.name)return item.name;
 const d=new Date(item.createdAt||item.finishedAt);
 if(Number.isNaN(d.getTime()))return "Rota";
 return d.toLocaleDateString("pt-BR",{weekday:"long"});
}
function refreshHistory(){
 const list=$("chHistoryList");if(!list)return;list.replaceChildren();const items=historyItems();
 if(!items.length){const p=document.createElement("div");p.className="ch-empty";p.textContent="As rotas finalizadas ou interrompidas aparecerão aqui, organizadas por data.";list.append(p);return}
 let lastMonth="";
 items.forEach((item,i)=>{
  const key=historyMonthKey(item.createdAt||item.finishedAt);
  if(key&&key!==lastMonth){lastMonth=key;const h=document.createElement("div");h.className="ch-history-month";h.textContent=historyMonthLabel(item.createdAt||item.finishedAt);list.append(h);}
  const b=document.createElement("button");b.type="button";b.className="ch-history-item";
  const d=new Date(item.createdAt||item.finishedAt);
  const date=document.createElement("span");date.className="ch-history-date";date.textContent=Number.isNaN(d.getTime())?"—":d.toLocaleDateString("pt-BR",{day:"2-digit",month:"short"});
  const name=document.createElement("strong");name.textContent=historyItemName(item);
  const s=document.createElement("span");s.textContent=(item.total||item.stops?.length||0)+" paradas • "+(item.delivered||0)+" entregues • "+(item.failed||0)+" não entregues";
  b.append(date,name,s);b.onclick=()=>showHistory(item);list.append(b);
 });
}
window.refreshHistory=refreshHistory; // exposta para installHistoryActions decorá-la (a IIFE não a enxerga fora do escopo)
// installHistoryActions (outra IIFE) também usa estes nomes — o botão ⋮ e as
// ações Editar/Duplicar/Excluir do histórico dependem deles. historyView e
// previousActive usam getter+setter para continuarem sincronizados com as
// variáveis locais desta IIFE (não basta copiar o valor).
window.H=H;window.dateLabel=dateLabel;window.historyItems=historyItems;
window.reopenSnapshot=reopenSnapshot;window.addHomeBack=addHomeBack;
Object.defineProperty(window,"historyView",{get:()=>historyView,set:v=>{historyView=v;},configurable:true});
Object.defineProperty(window,"previousActive",{get:()=>previousActive,set:v=>{previousActive=v;},configurable:true});
function makeHome(){
 if($("circuitHome"))return;
 const home=document.createElement("section");home.id="circuitHome";
 home.innerHTML='<div class="ch-map-wrap"><div id="circuitHomeMap" aria-label="Mapa principal"></div><div id="circuitHomeMapStatus" class="ch-map-status" role="status" aria-live="polite" hidden></div><div class="ch-top"><button class="ch-menu" id="chOpenDrawer" aria-label="Abrir menu">☰</button><div class="ch-brand">Gama Route<small>Mapa de entregas</small></div></div><button class="ch-location" id="chRecenter" aria-label="Centralizar mapa">◎</button><div class="ch-continue-wrap"><button class="ch-continue" id="chContinueRoute" type="button" hidden>▶ Continuar rota</button></div><div class="ch-bottom"><button class="ch-add" id="chAddRoute">＋ Adicionar nova rota</button></div></div>';
 document.body.append(home);
 const dr=document.createElement("div");dr.id="circuitDrawer";dr.hidden=true;
 dr.innerHTML='<aside class="ch-drawer" aria-label="Menu de rotas"><div class="ch-account"><div class="ch-account-info"><strong id="chAccountEmail">jardellgama13@gmail.com</strong><small>Conta Gama Drive • Gama Route</small></div><div class="ch-account-actions"><button class="ch-icon-btn" id="chOpenHelp" type="button" aria-label="Ajuda">?</button><button class="ch-icon-btn" id="chOpenSettings" type="button" aria-label="Configurações">⚙</button></div></div><div class="ch-drawer-head"><strong>Minhas rotas</strong><button class="ch-close" id="chCloseDrawer" aria-label="Fechar menu">×</button></div><button class="ch-new" id="chNewRoute">＋ Criar rota</button><div class="ch-history-head"><div class="ch-history-title">HISTÓRICO DE ROTAS</div><button class="ch-clear-history" id="chClearHistory" type="button">Limpar histórico</button></div><div class="ch-history-list" id="chHistoryList"></div></aside>';
 document.body.append(dr);
 $("chOpenDrawer").onclick=()=>drawer(true);$("chCloseDrawer").onclick=()=>drawer(false);dr.addEventListener("click",e=>{if(e.target===dr)drawer(false)});
 /* E-mail da conta, quando a sessão do Gama Drive o informa; senão, o e-mail da
    conta usada no aparelho (o mesmo exibido nas telas de referência). */
 try{const auth=JSON.parse(localStorage.getItem("shopeeRouteAuth")||"null");const em=auth&&(auth.email||auth.userEmail||auth.user?.email);if(em)$("chAccountEmail").textContent=em;}catch(_){}
 $("chOpenSettings").onclick=()=>{drawer(false);if(typeof window.gamaRouteOpenSettings==="function")window.gamaRouteOpenSettings();};
 $("chOpenHelp").onclick=()=>{drawer(false);if(typeof window.shopeeSheet==="function"){window.shopeeSheet("Ajuda",(sh,close)=>{const p=document.createElement("p");p.className="hint";p.textContent="Gama Route v170. Importe a planilha da Shopee, monte a rota e acompanhe as entregas no mapa. As rotas ficam salvas neste aparelho e sincronizam com a nuvem do Gama Drive.";sh.append(p);const b=document.createElement("button");b.type="button";b.className="route-edit-save";b.textContent="Fechar";b.onclick=close;sh.append(b);});}};
 $("chAddRoute").onclick=()=>{if(typeof window.gamaRouteOpenCreateRoute==="function")window.gamaRouteOpenCreateRoute();else beginNewRoute();};$("chNewRoute").onclick=()=>{if(typeof window.gamaRouteOpenCreateRoute==="function")window.gamaRouteOpenCreateRoute();else beginNewRoute();};
 $("chContinueRoute").onclick=()=>openActiveRouteScreen();
 $("chClearHistory").onclick=()=>{
  const items=historyItems();
  if(!items.length){alert("O histórico já está vazio.");return;}
  if(!confirm("Apagar todas as rotas do histórico? Esta ação não pode ser desfeita."))return;
  localStorage.setItem(H,"[]");window.refreshHistory();window.dispatchEvent(new Event("shopee-route-local-change"));
 };
$("chRecenter").onclick=()=>locateHome(true);
 window.refreshHistory();
}
/* ---------- troca entre a tela inicial (visão geral da rota) e Adicionar ---------- */
/* A visão geral da rota é a tela inicial: mapa, busca, resumo e lista. Sem rota
   ativa ela abre vazia, com os atalhos para criar uma. */
function updateContinueRouteButton(){
 const b=$("chContinueRoute");if(!b)return;
 const hasActive=typeof activeRoute!=="undefined"&&activeRoute&&!activeRoute.finishedAt;
 if(!hasActive){b.hidden=true;return;}
 const stops=activeRoute.stops||[];
 const pending=stops.filter(s=>s.status==="pending").length;
 b.hidden=false;
 b.textContent="▶ Continuar rota • "+pending+" de "+stops.length+" paradas pendentes";
}
window.gamaRouteUpdateContinueRoute=updateContinueRouteButton;
/* Abrir a tela da rota ativa a partir da home (botão "Continuar rota").
   A home continua sendo a tela inicial; a rota só abre por este botão. */
function openActiveRouteScreen(){
 const screen=$("routeScreen"),main=document.querySelector("main"),home=$("circuitHome");
 if(!screen||!main||!home)return;
 if(typeof activeRoute!=="undefined"&&activeRoute&&!activeRoute.finishedAt)$("routeTitle").textContent="Retomar rota";
 home.hidden=true;
 screen.classList.remove("hidden");
 main.classList.add("hidden");
 document.body.classList.add("route-home");
 const canvas=$("routeMapCanvas");
 canvas?.classList.add("map-visible");
 if($("routeToggleMap"))$("routeToggleMap").textContent="Ocultar mapa";
 if(typeof window.refreshRouteHomeState==="function")window.refreshRouteHomeState();
 if(typeof window.gamaRouteEnsureRouteMap==="function")window.gamaRouteEnsureRouteMap();
 try{if(!history.state||history.state.shopeeRoute!=="screen")history.pushState({shopeeRoute:"screen"},"","#route-screen");}catch(_){}
}
window.gamaRouteShowRouteScreen=openActiveRouteScreen;
function showRouteHome(push){
 const screen=$("routeScreen"),main=document.querySelector("main"),home=$("circuitHome");
 if(!screen||!main||!home)return;
 main.classList.add("hidden");
 try{window.scrollTo(0,0);}catch(_){}
 /* O mapa da home é a tela inicial sempre, mesmo com rota ativa.
    A rota ativa continua salva e é aberta pelo botão "Continuar rota". */
 screen.classList.add("hidden");
 home.hidden=false;
 document.body.classList.remove("route-home");
 updateContinueRouteButton();
 initHomeMap().then(()=>{try{homeMap?.invalidateSize();}catch(_){}});
 if(push){try{if(!history.state||history.state.shopeeRoute!=="route-home")history.pushState({shopeeRoute:"route-home"},"","#rota");}catch(_){}}
}
/* Adicionar: a antiga tela inicial (importar planilha, adicionar pacote e resumo),
   agora uma tela à parte, aberta pela barra de busca, pelo ＋ ou por Criar rota. */
function showAddScreen(section){
 const main=document.querySelector("main"),screen=$("routeScreen"),home=$("circuitHome");
 if(!main)return;
 /* Esconde o mapa principal enquanto o usuário cadastra endereços.
    showRouteHome() o reabre depois que o cadastro termina. */
 if(home)home.hidden=true;
 screen?.classList.add("hidden");
 document.body.classList.remove("route-home");
 main.classList.remove("hidden");
 try{window.scrollTo(0,0);}catch(_){}
 if(section==="manual"){
  const form=$("stopForm");
  if(form&&form.classList.contains("hidden")){form.classList.remove("hidden");const t=$("toggleManualForm");if(t)t.textContent="Fechar";}
  setTimeout(()=>$("mapboxAddressSearch")?.focus(),80);
 }else if(section==="import"){
  const panel=$("importPanel"),toggle=$("toggleImportPanel");
  if(panel&&toggle&&panel.classList.contains("is-collapsed"))toggle.click();
  setTimeout(()=>$("importPanel")?.scrollIntoView({block:"start"}),60);
 }
 try{if(!history.state||history.state.shopeeRoute!=="add")history.pushState({shopeeRoute:"add"},"","#adicionar");}catch(_){}
}
window.gamaRouteShowRouteHome=showRouteHome;
window.gamaRouteShowAddScreen=showAddScreen;
function wireRouteHome(){
 const back=$("backToRouteHome");
 if(back&&!back.dataset.bound){back.dataset.bound="true";back.onclick=()=>showRouteHome(true);}
 const edit=$("routeFloatEdit");
 if(edit&&!edit.dataset.bound){edit.dataset.bound="true";edit.onclick=()=>showAddScreen("manual");}
 const layers=$("routeFloatLayers");
 if(layers&&!layers.dataset.bound){layers.dataset.bound="true";layers.onclick=()=>{if(typeof routeToggleMapDark==="function")routeToggleMapDark();};}
 const center=$("routeFloatCenter");
 if(center&&!center.dataset.bound){center.dataset.bound="true";center.onclick=()=>{if(typeof window.gamaRouteRecenterOnGps==="function")window.gamaRouteRecenterOnGps(center);};}
}
function beginNewRoute(){
 drawer(false);
 if(historyView){persistHistoryView();activeRoute=previousActive;historyView=false;historyViewItemId=null;$("chBackHome")?.remove()}
 // Ao pedir uma nova rota, arquiva a anterior integralmente e separa a lista nova.
 const storedActive=(()=>{try{return JSON.parse(localStorage.getItem(A)||"null")}catch(_){return null}})();
 if(typeof activeRoute!=="undefined"&&activeRoute){
  if(!activeRoute.finishedAt){
   const snapshot=JSON.parse(JSON.stringify(activeRoute));
   const items=historyItems(),id=String(snapshot.createdAt||Date.now());
   if(!items.some(item=>String(item.id||item.createdAt)===id)){
    const done=(snapshot.stops||[]).filter(s=>s.status==="delivered").length;
    const failed=(snapshot.stops||[]).filter(s=>s.status==="failed").length;
    items.unshift({id,createdAt:snapshot.createdAt,finishedAt:new Date().toISOString(),interrupted:true,name:snapshot.name||null,routeDate:snapshot.routeDate||null,stops:(snapshot.stops||[]).map(s=>({...s})),total:(snapshot.stops||[]).length,delivered:done,failed,routeSnapshot:snapshot});
    localStorage.setItem(H,JSON.stringify(items.slice(0,100)));
    window.dispatchEvent(new Event("shopee-route-local-change"));
   }
   try{routePauseNavigation?.();routeStopGPS?.();}catch(_){}
  }
  activeRoute=null;localStorage.removeItem(A);routeSelectedId=null;
  if(typeof stops!=="undefined"){try{if(typeof registerDeletedStops==="function")registerDeletedStops(stops.map(s=>s&&s._syncId));}catch(_){}stops=[];localStorage.setItem("shopeeRouteStops","[]");try{save();}catch(_){try{render();}catch(__){}}}
 }else if(storedActive&&storedActive.finishedAt){
  // Migração: versões anteriores mantinham os pacotes da rota finalizada na lista de entrada.
  try{if(typeof registerDeletedStops==="function")registerDeletedStops(stops.map(s=>s&&s._syncId));}catch(_){}
  localStorage.removeItem(A);stops=[];localStorage.setItem("shopeeRouteStops","[]");try{save();}catch(_){try{render();}catch(__){}}
 }
 showAddScreen("manual");
 window.refreshHistory();
}
window.gamaRouteBeginNewRoute=beginNewRoute;
/* Sair da visualização de uma rota do histórico e voltar para a rota em
   andamento (ou para a tela inicial vazia), como o botão "← Mapa". */
window.gamaRouteExitHistoryView=function(){
 window.gamaRouteConsumeRouteScreenEntry?.();
 persistHistoryView();routePauseNavigation?.();routeStopGPS?.();
 if(historyView){activeRoute=previousActive;historyView=false;historyViewItemId=null;$("chBackHome")?.remove();}
 if(typeof window.gamaRouteShowRouteHome==="function")window.gamaRouteShowRouteHome(false);
 else{$("routeScreen").classList.add("hidden");$("circuitHome").hidden=true;document.querySelector("main").classList.remove("hidden");}
 if(typeof routeRender==="function")routeRender();
 if(typeof window.gamaRouteEnsureRouteMap==="function")window.gamaRouteEnsureRouteMap();
 window.refreshHistory();
};
async function exportHistoryExcel(item){
 const routeStops=item.routeSnapshot?.stops||item.stops||[];
 if(!routeStops.length){alert("Esta rota não possui paradas para exportar.");return;}
 if(!window.ExcelJS){alert("A biblioteca Excel não carregou. Conecte-se à internet e tente novamente.");return;}
 try{
  const workbook=new ExcelJS.Workbook(),sheet=workbook.addWorksheet("Sheet1");
  const headers=["AT ID","Sequence","Stop","SPX TN","Destination Address","Bairro","City","Zipcode/Postal code","Latitude","Longitude"];
  sheet.addRow(headers);sheet.getRow(1).font={bold:true};sheet.views=[{state:"frozen",ySplit:1}];
  routeStops.forEach((stop,index)=>{
   const count=Math.max(1,Math.floor(Number(stop.packages)||1));
   for(let packageIndex=0;packageIndex<count;packageIndex++){
    sheet.addRow(["",index+1,stop.stopNumber||index+1,"",stop.address||"",""+(stop.neighborhood||""),"Anápolis","",stop.lat??"",stop.lng??""]);
   }
  });
  sheet.autoFilter={from:"A1",to:"J"+Math.max(1,sheet.rowCount)};
  const output=await workbook.xlsx.writeBuffer();
  const blob=new Blob([output],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
  const date=new Date(item.createdAt||item.finishedAt||Date.now()).toISOString().slice(0,10);
  const filename="Shopee_Rota_Historico_"+date+".xlsx";
  if(typeof window.shopeeRouteExportFile==="function")await window.shopeeRouteExportFile(blob,filename);
  else throw new Error("O recurso de download não está disponível nesta versão.");
 }catch(error){alert("Não foi possível gerar o Excel: "+(error.message||error));}
}
function showHistory(item){
 drawer(false);const overlay=document.createElement("div");overlay.className="ch-history-detail";const sheet=document.createElement("section");sheet.className="ch-history-sheet";
 const h=document.createElement("h2");h.textContent="Rota de "+dateLabel(item.createdAt||item.finishedAt);const p=document.createElement("p");p.textContent=(item.total||item.stops?.length||0)+" paradas • "+(item.delivered||0)+" entregues • "+(item.failed||0)+" não entregues";sheet.append(h,p);
 (item.stops||[]).forEach((s,i)=>{const row=document.createElement("div");row.className="ch-history-stop";const b=document.createElement("b");b.textContent=(i+1)+". "+(s.address||"Endereço");const t=document.createElement("span");t.textContent=[s.neighborhood,s.packages?s.packages+" pacote(s)":null,s.status==="delivered"?"Entregue":s.status==="failed"?"Não entregue":"Pendente"].filter(Boolean).join(" • ");row.append(b,t);sheet.append(row)});
 const actions=document.createElement("div");actions.className="ch-history-actions";const close=document.createElement("button");close.textContent="Fechar";close.onclick=()=>overlay.remove();actions.append(close);const download=document.createElement("button");download.className="primary";download.textContent="Baixar Excel";download.onclick=()=>exportHistoryExcel(item);actions.append(download);
 if(item.routeSnapshot?.stops?.length){const open=document.createElement("button");open.className="primary";open.textContent="Abrir rota no mapa";open.onclick=()=>{overlay.remove();reopenSnapshot(item)};actions.append(open)}
 else{const note=document.createElement("p");note.textContent="Registro antigo: endereços e resumo disponíveis. Esta rota ainda não possui coordenadas salvas para reabrir no mapa.";sheet.append(note)}
 sheet.append(actions);overlay.append(sheet);overlay.onclick=e=>{if(e.target===overlay)overlay.remove()};document.body.append(overlay);
}
function reopenSnapshot(item){
 if(typeof activeRoute==="undefined"||typeof routePrepare!=="function")return;
 previousActive=activeRoute?JSON.parse(JSON.stringify(activeRoute)):null;
 historyViewItemId=String(item.id||item.createdAt||item.finishedAt);activeRoute=JSON.parse(JSON.stringify(item.routeSnapshot));activeRoute.finishedAt=null;activeRoute.historyViewedAt=new Date().toISOString();
 routeSelectedId=activeRoute.stops.find(s=>s.status==="pending")?.id||activeRoute.stops[0]?.id||null;historyView=true;
 $("circuitHome").hidden=true;$("routeTitle").textContent="Histórico • "+dateLabel(item.createdAt||item.finishedAt);if(location.hash!=="#route-screen")history.pushState({shopeeRoute:"screen"},"","#route-screen");$("routeScreen").classList.remove("hidden");document.querySelector("main").classList.add("hidden");document.body.classList.add("route-home");$("routeMapCanvas")?.classList.add("map-visible");
 routeInitMap().then(()=>{routeRender();routeDraw()}).catch(e=>console.warn("Não foi possível abrir o mapa do histórico:",e));addHomeBack();
}
function addHomeBack(){
 if($("chBackHome"))return;const b=document.createElement("button");b.id="chBackHome";b.className="ch-back";b.textContent="← Mapa";b.onclick=()=>{
  window.gamaRouteConsumeRouteScreenEntry?.();
  persistHistoryView();routePauseNavigation?.();routeStopGPS?.();
  if(historyView){activeRoute=previousActive;historyView=false;historyViewItemId=null;$("chBackHome")?.remove()}
  b.remove();
  if(typeof window.gamaRouteShowRouteHome==="function")window.gamaRouteShowRouteHome(false);
  else{$("routeScreen").classList.add("hidden");$("circuitHome").hidden=true;document.querySelector("main").classList.remove("hidden");}
  if(typeof routeRender==="function")routeRender();
  if(typeof window.gamaRouteEnsureRouteMap==="function")window.gamaRouteEnsureRouteMap();
  window.refreshHistory();setTimeout(()=>homeMap?.invalidateSize(),100);
 };document.body.append(b);
}
async function initHomeMap(){
  const status=$("circuitHomeMapStatus");
  const report=message=>{if(status){status.textContent=message;status.hidden=!message;}};
  try{
   if(typeof loadLeaflet!=="function")throw new Error("A biblioteca do mapa não carregou.");
   await mapboxTokenReady;
   const token=mapboxToken();if(!token)throw new Error(window.__GAMA_ROUTE_MAPBOX_ERROR||"Mapbox não está disponível.");
   const L=await loadLeaflet();
   if(!homeMap){
    /* Zoom em meios-passos (estilo Circuit): o zoom fica mais suave, sem saltos. */
    homeMap=L.map("circuitHomeMap",{zoomControl:false,scrollWheelZoom:true,zoomSnap:.5,zoomDelta:.5}).setView([-16.3281,-48.9530],13);
    /* Atribuição no canto superior esquerdo, abaixo da barra superior — igual
       à tela da rota no circuit.css — para não cobrir o botão de baixo. */
    if(homeMap.attributionControl)homeMap.attributionControl.setPosition("topleft");
    const tiles=L.tileLayer("https://api.mapbox.com/styles/v1/mapbox/streets-v12/tiles/256/{z}/{x}/{y}?access_token="+encodeURIComponent(token),{attribution:"© Mapbox © OpenStreetMap contributors",maxZoom:20,tileSize:256});
    tiles.on("tileerror",()=>report("O Mapbox não conseguiu carregar as imagens do mapa. Confira a conexão e a autorização do token."));
    tiles.addTo(homeMap);
   }
   report("");
   [80,250,700].forEach(delay=>setTimeout(()=>homeMap?.invalidateSize(),delay));
   locateHome(false);
  }catch(error){console.warn("Mapa inicial indisponível:",error);report("Não foi possível abrir o mapa: "+(error.message||"erro de inicialização"))}
}
window.gamaRouteRefreshHomeMap=()=>initHomeMap().then(()=>{try{homeMap?.invalidateSize();}catch(_){}});
 function locateHome(showError){
  const button=$("chRecenter");
  if(!homeMap)return;
  if(!navigator.geolocation){if(showError)alert("Este navegador não disponibiliza localização. Verifique as permissões do aparelho.");return;}
  if(button){button.disabled=true;button.textContent="…";}
  navigator.geolocation.getCurrentPosition(p=>{
   const lat=Number(p.coords.latitude),lng=Number(p.coords.longitude),accuracy=Math.max(10,Number(p.coords.accuracy)||30);
   if(button){button.disabled=false;button.textContent="◎";}
   if(!Number.isFinite(lat)||!Number.isFinite(lng)){if(showError)alert("O GPS retornou uma posição inválida.");return;}
   const L=window.L;if(!L)return;
   if(homeLocationMarker)homeLocationMarker.setLatLng([lat,lng]);
   else homeLocationMarker=L.circleMarker([lat,lng],{radius:9,color:"#fff",weight:3,fillColor:"#1874ff",fillOpacity:1}).addTo(homeMap).bindPopup("Você está aqui");
   if(homeAccuracyCircle)homeAccuracyCircle.setLatLng([lat,lng]).setRadius(accuracy);
   else homeAccuracyCircle=L.circle([lat,lng],{radius:accuracy,color:"#1874ff",weight:1,opacity:.35,fillColor:"#1874ff",fillOpacity:.10,interactive:false}).addTo(homeMap);
   homeLocationMarker.bringToFront();homeMap.setView([lat,lng],16,{animate:true});
   if(button)button.title="Sua localização atual";
  },e=>{
   if(showError){const message=e.code===1?"Permita a localização do Gama Route nas configurações do navegador/aparelho.":e.code===3?"O GPS demorou para responder. Ative a localização e tente novamente.":"Não foi possível obter sua localização. Confira se o GPS do aparelho está ativado.";alert(message);}
   if(button){button.disabled=false;button.textContent="◎";}
  },{enableHighAccuracy:true,timeout:20000,maximumAge:5000});
 }
function outcomeIcons(){
 const d=$("routeDelivered"),f=$("routeFailed");
 if(d){d.innerHTML='<svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m4 10 12-6 12 6v13l-12 6-12-6z"/><path d="m4 10 12 6 12-6M16 16v13M10 7l12 6"/><path d="m12 20 3 3 6-7" stroke-width="2.8"/></svg>';d.title="Marcar como entregue";d.setAttribute("aria-label","Marcar como entregue")}
 if(f){f.innerHTML='<svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m4 10 12-6 12 6v13l-12 6-12-6z"/><path d="m4 10 12 6 12-6M16 16v13M10 7l12 6"/><path d="m12 18 8 8m0-8-8 8" stroke-width="2.8"/></svg>';f.title="Marcar como não entregue";f.setAttribute("aria-label","Marcar como não entregue")}
}
function captureHistorySnapshot(){
 document.addEventListener("click",event=>{
  if(!event.target.closest("#finishRoute"))return;
  const snapshot=typeof activeRoute!=="undefined"&&activeRoute?JSON.parse(JSON.stringify(activeRoute)):null;
  setTimeout(()=>{if(!snapshot)return;const items=historyItems(),i=items.findIndex(x=>x.id===snapshot.createdAt);if(i>=0){items[i].routeSnapshot=snapshot;items[i].stops=snapshot.stops.map(s=>({...s}));localStorage.setItem(H,JSON.stringify(items));window.refreshHistory()}},0);
 },true);
}
function boot(){
 makeHome();outcomeIcons();captureHistorySnapshot();
 const top=$("routeScreen")?.querySelector(".route-topline");if(top&&!$("chRouteMenu")){const m=document.createElement("button");m.id="chRouteMenu";m.type="button";m.className="subtle";m.textContent="☰";m.setAttribute("aria-label","Abrir menu de rotas");m.onclick=()=>drawer(true);top.prepend(m)}
 $("closeRouteScreen")?.addEventListener("click",()=>setTimeout(()=>{if(historyView){persistHistoryView();activeRoute=previousActive;historyView=false;historyViewItemId=null;$("chBackHome")?.remove()}if(typeof window.gamaRouteShowRouteHome==="function")window.gamaRouteShowRouteHome(false);else{$("routeScreen").classList.add("hidden");$("circuitHome").hidden=true;document.querySelector("main").classList.remove("hidden");}window.refreshHistory();homeMap?.invalidateSize()},0));
 $("finishRoute")?.addEventListener("click",()=>setTimeout(()=>{if($("routeScreen").classList.contains("hidden")||activeRoute?.finishedAt){window.gamaRouteConsumeRouteScreenEntry?.();if(typeof window.gamaRouteShowRouteHome==="function")window.gamaRouteShowRouteHome(false);else{$("routeScreen").classList.add("hidden");$("circuitHome").hidden=true;document.querySelector("main").classList.remove("hidden");}}window.refreshHistory()},0));
 /* A tela inicial é sempre o mapa da home, mesmo com rota ativa salva.
    A rota em andamento não é apagada nem pulada: ela fica no botão
    "Continuar rota" na home, com o progresso preservado. */
 wireRouteHome();
 showRouteHome(false);
 $("openRouteHistory")?.addEventListener("click",()=>drawer(true));
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot,{once:true});else boot();
})();

/* ---------- correção do traçado e estabilidade do mapa ---------- */
(function installRouteMapFix(){
 "use strict";
 if(typeof routeInitMap!=="function"||typeof routeDrawProgress!=="function")return;
 var roadOverlay=null;
 var originalInit=routeInitMap;
 routeInitMap=async function(){
  var result=await originalInit.apply(this,arguments);
  if(typeof routeMap!=="undefined"&&routeMap){
   // Mantém o mapa norte-acima: a rotação do Leaflet deixa áreas sem tiles em alguns celulares.
   /* A rotação é controlada pelo GPS durante a navegação; não desativar setBearing aqui. */
   setTimeout(function(){
    try{
     routeMap.invalidateSize({pan:false});
     if(typeof routeMapTileLayer!=="undefined"&&routeMapTileLayer&&routeMapTileLayer.redraw)routeMapTileLayer.redraw();
    }catch(_){}
   },220);
  }
  return result;
 };
 function drawRoadOverlay(){
  if(typeof routeMap==="undefined"||!routeMap||typeof window.L==="undefined")return;
  var legFeature=(typeof activeRoute!=="undefined"&&activeRoute&&(activeRoute.currentLegGeometry||activeRoute.currentLeg))||
    (typeof routeNavLeg!=="undefined"?routeNavLeg:null);
  var hasFull=typeof activeRoute!=="undefined"&&activeRoute&&activeRoute.geometry&&activeRoute.geometry.length;
  // Traçado completo quando existe; mas se ele ainda é só retas e já existe o
  // trecho atual real, o overlay mostra só o trecho (o routeLine desenha as
  // retas embaixo) para não aparecerem duas linhas divergentes no trecho atual.
  var geometries=[];
  if(hasFull&&!(activeRoute.geometryStraight&&legFeature)){
   activeRoute.geometry.forEach(function(feature){if(feature&&feature.geometry)geometries.push(feature.geometry);});
  }else if(legFeature&&legFeature.geometry){
   geometries.push(legFeature.geometry);
  }else if(hasFull){
   activeRoute.geometry.forEach(function(feature){if(feature&&feature.geometry)geometries.push(feature.geometry);});
  }
  var paths=[];
  geometries.forEach(function(geometry){
   var raw=geometry&&geometry.coordinates;
   if(!raw||!raw.length)return;
   var lines=geometry.type==="MultiLineString"?raw:[raw];
   lines.forEach(function(line){var path=line.filter(function(p){return Array.isArray(p)&&Number.isFinite(Number(p[0]))&&Number.isFinite(Number(p[1]));}).map(function(p){return [Number(p[1]),Number(p[0])];});if(path.length>1)paths.push(path);});
  });
  if(!paths.length)return;
  if(!roadOverlay)roadOverlay=window.L.polyline(paths,{color:"#087cff",weight:8,opacity:1,lineCap:"round",lineJoin:"round",smoothFactor:1,interactive:false}).addTo(routeMap);
  else roadOverlay.setLatLngs(paths);
  roadOverlay.bringToFront();
 }
 var originalProgress=routeDrawProgress;
 routeDrawProgress=function(){
  var result=originalProgress.apply(this,arguments);
  drawRoadOverlay();
  return result;
 };
 if(typeof routeFetchNavigationLeg==="function"){
  var originalFetch=routeFetchNavigationLeg;
  routeFetchNavigationLeg=async function(){
   var result=await originalFetch.apply(this,arguments);
   drawRoadOverlay();
   if(typeof routeMap!=="undefined"&&routeMap){
    routeMap.invalidateSize({pan:false});
    if(roadOverlay)roadOverlay.bringToFront();
   }
   return result;
  };
 }
 document.addEventListener("visibilitychange",function(){
  if(document.visibilityState==="visible"&&typeof routeMap!=="undefined"&&routeMap){
   /* (v175) Duas invalidações ao voltar para o app: o tamanho da WebView
      pode ainda estar assentando aos 180ms, e sem o redesenho os azulejos
      voltavam cinza. */
   [180,700].forEach(function(delay){setTimeout(function(){try{routeMap.invalidateSize({pan:false});if(typeof routeMapTileLayer!=="undefined"&&routeMapTileLayer&&routeMapTileLayer.redraw)routeMapTileLayer.redraw();drawRoadOverlay();}catch(_){}},delay);});
  }
 });
})();


/* ---------- correção visual dos estados e do desfazer ---------- */
(function installStopOutcomeFix(){
 "use strict";
 var style=document.createElement("style");
 style.textContent=[
  ".route-number-marker.failed{background:#8b949e!important;border:3px solid #fff!important;color:#fff!important;opacity:1!important;filter:none!important}",
  ".route-number-marker.failed .route-failed-x{display:flex!important;align-items:center;justify-content:center;color:#e53935!important;font-size:25px!important;font-weight:950!important;line-height:1!important;text-shadow:0 1px 2px #0008!important}",
  ".route-number-marker.delivered{background:#8b949e!important}",
  ".route-stop-row.failed{opacity:1!important}",
  ".route-stop-row.pending,.route-stop-row:not(.completed){opacity:1!important}"
 ].join("\n");
 document.head.append(style);
 function refreshStopVisual(stop){
  if(!stop||typeof activeRoute==="undefined"||!activeRoute)return;
  try{routeDrawSignature="";}catch(_){}
  try{routeRender();}catch(_){}
  try{routeDraw();}catch(_){}
 }
 if(typeof routeUndoDelivered==="function"){
  var undoDelivered=routeUndoDelivered;
  routeUndoDelivered=async function(stop){
   await undoDelivered.apply(this,arguments);
   if(stop&&stop.status==="pending"){delete stop.updatedAt;delete stop.failureReason;refreshStopVisual(stop);if(typeof routeSave==="function")routeSave();}
  };
 }
 if(typeof routeUndoFailed==="function"){
  var undoFailed=routeUndoFailed;
  routeUndoFailed=async function(stop){
   await undoFailed.apply(this,arguments);
   if(stop&&stop.status==="pending"){delete stop.updatedAt;delete stop.failureReason;refreshStopVisual(stop);if(typeof routeSave==="function")routeSave();}
  };
 }
 if(typeof routeRender==="function"){
  var render=routeRender;
  routeRender=function(){
   var result=render.apply(this,arguments);
   try{
    document.querySelectorAll("#routeStopsList .route-stop-row").forEach(function(card,index){
     var stop=activeRoute&&activeRoute.stops[index];if(!stop)return;
     card.classList.toggle("failed",stop.status==="failed");
     card.classList.toggle("completed",stop.status==="delivered"||stop.status==="failed");
     card.classList.toggle("pending",stop.status==="pending");
    });
   }catch(_){}
   return result;
  };
 }
})();


/* ---------- confirmação imediata de entregue / não entregue ---------- */
(function installImmediateOutcomeCommit(){
 "use strict";
 if(typeof routeMark!=="function")return;
 var originalMark=routeMark,markBusy=false;
 routeMark=async function(status){
  if(markBusy)return;
  var target=typeof routeCurrentStop==="function"?routeCurrentStop():null;
  if(!target)return;
  markBusy=true;
  var delivered=$("routeDelivered"),failed=$("routeFailed");
  if(delivered)delivered.disabled=true;
  if(failed)failed.disabled=true;
  try{
   await originalMark.apply(this,arguments);
   // Reaplica o resultado à parada exata que estava selecionada no primeiro toque.
   if(target.status!==status){
    target.status=status;
    target.updatedAt=new Date().toISOString();
   }
   if(typeof routeSave==="function")routeSave();
   try{routeDrawSignature="";}catch(_){}
   if(typeof routeRender==="function")routeRender();
   if(typeof routeDraw==="function")routeDraw();
  }finally{
   markBusy=false;
   if(typeof routeRender==="function")routeRender();
  }
 };
})();


/* ---------- ações do histórico: editar, excluir, copiar, compartilhar e duplicar ---------- */
(function installHistoryActions(){
 "use strict";
 var pressTimer=null,longPressed=false;
 function activeInProgress(){return typeof activeRoute!=="undefined"&&activeRoute&&!activeRoute.finishedAt&&!historyView;}
 function saveItems(items){localStorage.setItem(H,JSON.stringify(items));window.refreshHistory();}
 function routeText(item){
  return ["Rota — "+dateLabel(item.createdAt||item.finishedAt),
   (item.total||item.stops?.length||0)+" paradas",
   ...(item.stops||[]).map((s,i)=>(i+1)+". "+(s.address||"Endereço")+" — "+(s.status==="delivered"?"Entregue":s.status==="failed"?"Não entregue":"Pendente"))].join("\n");
 }
 function actionSheet(item){
  document.querySelector(".ch-route-actions")?.remove();
  const overlay=document.createElement("div");overlay.className="ch-history-detail ch-route-actions";
  const sheet=document.createElement("section");sheet.className="ch-history-sheet";
  const title=document.createElement("h2");title.textContent="O que deseja fazer com esta rota?";
  const sub=document.createElement("p");sub.textContent=dateLabel(item.createdAt||item.finishedAt);
  sheet.append(title,sub);
  const add=(label,fn,danger)=>{const b=document.createElement("button");b.type="button";b.className=danger?"ch-action danger":"ch-action";b.textContent=label;b.onclick=()=>{overlay.remove();fn()};sheet.append(b)};
  add("✎ Editar rota novamente",()=>{
   if(!item.routeSnapshot){alert("Esta rota antiga não tem dados completos para edição.");return;}
   if(activeInProgress()&&!confirm("Existe outra rota em andamento. Deseja substituí-la?"))return;
   reopenSnapshot(item);
  });
  add("⧉ Duplicar rota",()=>{
   if(!item.routeSnapshot){alert("Esta rota antiga não tem dados completos para duplicação.");return;}
   if(activeInProgress()&&!confirm("Existe outra rota em andamento. Deseja substituí-la?"))return;
   const copy=JSON.parse(JSON.stringify(item.routeSnapshot));
   copy.createdAt=new Date().toISOString();delete copy.finishedAt;delete copy.historyViewedAt;
   copy.stops=(copy.stops||[]).map(s=>({...s,status:"pending",updatedAt:null,failureReason:""}));
   activeRoute=copy;historyView=false;previousActive=null;routeSelectedId=copy.stops[0]?.id||null;
   if(typeof routeSave==="function")routeSave();
   overlay.remove();$("circuitHome").hidden=true;if(location.hash!=="#route-screen")history.pushState({shopeeRoute:"screen"},"","#route-screen");$("routeScreen").classList.remove("hidden");document.querySelector("main").classList.add("hidden");document.body.classList.add("route-home");$("routeMapCanvas")?.classList.add("map-visible");
   routeInitMap().then(()=>{routeRender();routeDraw();}).catch(e=>alert(e.message||String(e)));
   addHomeBack();
  });
  add("▤ Copiar rota",async()=>{
   const value=routeText(item);
   try{await navigator.clipboard.writeText(value);alert("Dados da rota copiados.");}
   catch(_){const area=document.createElement("textarea");area.value=value;document.body.append(area);area.select();document.execCommand("copy");area.remove();alert("Dados da rota copiados.");}
  });
  add("↗ Compartilhar rota",async()=>{
   const value=routeText(item);
   try{if(navigator.share)await navigator.share({title:"Rota Gama Route",text:value});else{await navigator.clipboard.writeText(value);alert("Compartilhamento não disponível. Dados copiados para você enviar.");}}
   catch(e){if(e.name!=="AbortError")alert("Não foi possível compartilhar esta rota.");}
  });
  add("Excluir esta rota do histórico",()=>{
   if(!confirm("Apagar esta rota do histórico? Esta ação não pode ser desfeita."))return;
   const items=historyItems();const index=items.findIndex(x=>String(x.id||x.finishedAt||x.createdAt)===String(item.id||item.finishedAt||item.createdAt));
   if(index>=0){items.splice(index,1);saveItems(items);window.dispatchEvent(new Event("shopee-route-local-change"));}
  },true);
  const close=document.createElement("button");close.textContent="Cancelar";close.onclick=()=>overlay.remove();sheet.append(close);
  overlay.append(sheet);overlay.onclick=e=>{if(e.target===overlay)overlay.remove()};document.body.append(overlay);
 }
 var originalRefresh=window.refreshHistory;
 window.refreshHistory=function(){
  originalRefresh();
  const list=$("chHistoryList");if(!list)return;
  Array.from(list.querySelectorAll(".ch-history-item")).forEach((b,index)=>{
   const item=historyItems()[index];if(!item)return;
   b.style.position="relative";b.style.paddingRight="52px";
   const more=document.createElement("button");more.type="button";more.className="ch-history-more";more.textContent="⋮";more.setAttribute("aria-label","Ações da rota");more.onclick=e=>{e.stopPropagation();actionSheet(item);};
   b.append(more);
   b.addEventListener("pointerdown",()=>{longPressed=false;pressTimer=setTimeout(()=>{longPressed=true;actionSheet(item);},650);});
   ["pointerup","pointercancel","pointerleave"].forEach(type=>b.addEventListener(type,()=>clearTimeout(pressTimer)));
   b.addEventListener("click",e=>{if(longPressed){e.preventDefault();e.stopImmediatePropagation();longPressed=false;}},{capture:true});
  });
 };
 window.refreshHistory();
})();


/* ---------- proteção local contra perda acidental durante exportações ---------- */
(function installLocalExportSafety(){
  "use strict";
  var BACKUP_KEY = "shopeeRouteLocalSafetyBackup";
  // Solicita ao navegador que preserve os dados locais do PWA contra limpeza por pressão de armazenamento.
  try{if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(function(){});}catch(_){}
  function clone(value){return value==null?value:JSON.parse(JSON.stringify(value));}
  function makeBackup(){
    try{
      var savedStops = typeof stops !== "undefined" && Array.isArray(stops) ? clone(stops) : [];
      var savedRoute = typeof activeRoute !== "undefined" && activeRoute ? clone(activeRoute) : null;
      // Nunca substitui uma cópia válida por um estado vazio.
      if(!savedStops.length && !(savedRoute && Array.isArray(savedRoute.stops) && savedRoute.stops.length)) return;
      localStorage.setItem(BACKUP_KEY, JSON.stringify({
        version: 1,
        savedAt: new Date().toISOString(),
        stops: savedStops,
        activeRoute: savedRoute
      }));
    }catch(error){console.warn("Não foi possível criar a cópia local de segurança:",error);}
  }
  if(typeof save === "function"){
    var originalSave = save;
    save = function(){
      var result = originalSave.apply(this, arguments);
      makeBackup();
      return result;
    };
  }
  if(typeof routeSave === "function"){
    var originalRouteSave = routeSave;
    routeSave = function(){
      var result = originalRouteSave.apply(this, arguments);
      makeBackup();
      return result;
    };
  }
  document.addEventListener("click",function(event){
    if(event.target && event.target.closest && event.target.closest("#exportButton,#csvButton,#exExportCustom")) makeBackup();
  },true);
  window.addEventListener("pagehide",makeBackup);
  // Primeira cópia dos dados que já estão salvos neste aparelho.
  makeBackup();
})();

/* v192: garantir build com CSS de altura do mapa e diagnóstico visual. */