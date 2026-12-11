export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: { message: "Csak POST kérés engedélyezett." } });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: { message: "Szerveroldali GEMINI_API_KEY nincs beállítva." } });
  }

  const authEmail = (req.headers["x-user-email"] || "").trim().toLowerCase();
  const authPass = (req.headers["x-user-pass"] || "").trim();
  const trialUsed = Number(req.headers["x-trial-used"] || 0);

  const adminEmail = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const adminPass = (process.env.ADMIN_PASSWORD || "").trim();
  const proCode = (process.env.PRO_ACCESS_CODE || "").trim();

  // 1. Admin fiók ellenőrzése -> Automatikus korlátlan PRO
  const isAdmin = adminEmail && adminPass && authEmail === adminEmail && authPass === adminPass;

  // 2. Előfizetői (PRO) kód ellenőrzése
  const isProSubscriber = proCode && authPass === proCode && !isAdmin;

  // 3. Ha csak login/státusz ellenőrzés történt
  if (req.body?.checkAuthOnly) {
    if (isAdmin) {
      return res.status(200).json({ role: "admin", plan: "PRO (Admin - Korlátlan)", remaining: 999999 });
    }
    if (isProSubscriber) {
      return res.status(200).json({ role: "pro", plan: "PRO Előfizető", remaining: 999999 });
    }
    if (authEmail && authPass) {
      return res.status(401).json({ error: { message: "Hibás Admin jelszó vagy előfizetői kód." } });
    }
    const left = Math.max(0, 3 - trialUsed);
    return res.status(200).json({ role: "trial", plan: `Ingyenes próba (${left}/3 hátra)`, remaining: left });
  }

  // 4. Jogosultság ellenőrzése elemzés indításakor
  if (!isAdmin && !isProSubscriber) {
    if (trialUsed >= 3) {
      return res.status(402).json({
        error: {
          message: "Lejárt a 3 ingyenes próbaelemzés! Válts PRO előfizetésre a folytatáshoz."
        }
      });
    }
  }

  // 5. Gemini API hívása a szerveren tárolt kulccsal
  try {
    const { model, payload } = req.body || {};
    const allowedModels = ["gemini-3.5-flash-lite", "gemini-2.0-flash"];
    const targetModel = allowedModels.includes(model) ? model : "gemini-3.5-flash-lite";

    const googleRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(targetModel)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      }
    );

    const data = await googleRes.json();
    return res.status(googleRes.status).json(data);
  } catch (err) {
    return res.status(500).json({ error: { message: "Szerveroldali hálózati hiba: " + err.message } });
  }
}