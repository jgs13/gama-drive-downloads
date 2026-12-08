export default function handler(req, res) {
  const token = process.env.MAPBOX_PUBLIC_TOKEN || "";
  if (!token.startsWith("pk.")) {
    res.status(503).json({ error: "Mapbox não está configurado para este ambiente." });
    return;
  }
  res.setHeader("Cache-Control", "public, max-age=300, s-maxage=300");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.status(200).json({ token });
}
