// Resolve links curtos compartilhados pelo Google Maps para coordenadas do pino.
// Projeto exclusivo do Shopee Route; não utiliza nem altera a API do Gama Drive.
const ALLOWED_HOSTS = new Set(["maps.app.goo.gl", "goo.gl", "www.google.com", "google.com", "maps.google.com"]);

function coordinatesFrom(value) {
  const text = String(value || "").replace(/&amp;/g, "&");
  const patterns = [
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/i,
    /@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
    /[?&](?:q|query|destination|ll|center)=(-?\d{1,2}\.\d+)(?:%2C|,|%252C)(-?\d{1,3}\.\d+)/i,
    /(?:^|[^\d])(-?\d{1,2}\.\d{3,})\s*[,;]\s*(-?\d{1,3}\.\d{3,})(?!\d)/
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const lat = Number(match[1]), lng = Number(match[2]);
    if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
  }
  return null;
}

function placeNameFrom(value) {
  const match = String(value || "").match(/\/place\/([^/?#]+)/i);
  if (!match) return "";
  try { return decodeURIComponent(match[1].replace(/\+/g, " ")).trim(); }
  catch (_) { return match[1].replace(/\+/g, " ").trim(); }
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Método não permitido." });

  try {
    const input = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    const raw = String(input?.url || "").trim();
    if (!raw || raw.length > 2048) return res.status(400).json({ error: "Link ausente ou muito longo." });

    let source;
    try { source = new URL(raw); } catch (_) { return res.status(400).json({ error: "Link inválido." }); }
    if (source.protocol !== "https:" || !ALLOWED_HOSTS.has(source.hostname.toLowerCase())) {
      return res.status(400).json({ error: "Somente links HTTPS do Google Maps são aceitos." });
    }
    if (source.hostname === "goo.gl" && !source.pathname.startsWith("/maps")) {
      return res.status(400).json({ error: "O link goo.gl não é um compartilhamento de mapas." });
    }

    const response = await fetch(source.toString(), {
      redirect: "follow",
      signal: AbortSignal.timeout(12000),
      headers: {
        "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36",
        "Accept": "text/html,application/xhtml+xml"
      }
    });
    const resolvedUrl = response.url || source.toString();
    let finalUrl;
    try { finalUrl = new URL(resolvedUrl); } catch (_) { throw new Error("O Google não concluiu o redirecionamento do link."); }
    if (finalUrl.protocol !== "https:" || !ALLOWED_HOSTS.has(finalUrl.hostname.toLowerCase())) {
      throw new Error("O link redirecionou para um endereço que não pertence ao Google Maps.");
    }

    let html = "";
    try { html = (await response.text()).slice(0, 1800000); } catch (_) {}
    const pin = coordinatesFrom(resolvedUrl) || coordinatesFrom(html);
    if (!pin) return res.status(422).json({ error: "O Google abriu o link, mas não disponibilizou as coordenadas desse pino. Compartilhe novamente o local pelo Google Maps." });

    return res.status(200).json({
      ...pin,
      placeName: placeNameFrom(resolvedUrl) || placeNameFrom(html),
      resolvedUrl
    });
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    return res.status(502).json({
      error: timedOut ? "O Google demorou para responder. Tente novamente." : (error?.message || "Falha ao resolver o link do Google Maps.")
    });
  }
};