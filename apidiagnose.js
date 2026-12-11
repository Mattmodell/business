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
  const rawTrialUsed = Number(req.headers["x-trial-used"] || 0);
  const trialUsed = Number.isFinite(rawTrialUsed) && rawTrialUsed >= 0 ? Math.floor(rawTrialUsed) : 0;

  const adminEmail = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const adminPass = (process.env.ADMIN_PASSWORD || "").trim();
  const proCode = (process.env.PRO_ACCESS_CODE || "").trim();

  // 1. Admin fiók ellenőrzése -> Automatikus korlátlan PRO
  const isAdmin = Boolean(adminEmail && adminPass && authEmail === adminEmail && authPass === adminPass);

  // 2. Előfizetői (PRO) kód ellenőrzése
  const isProSubscriber = Boolean(proCode && authPass === proCode && !isAdmin);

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
    const { model, contents, systemPrompt, useSearch, payload } = req.body || {};
    const allowedModels = ["gemini-3.5-flash-lite", "gemini-2.0-flash"];
    const targetModel = allowedModels.includes(model) ? model : "gemini-3.5-flash-lite";

    const geminiBody = payload && typeof payload === "object"
      ? payload
      : {
          contents: Array.isArray(contents) ? contents : [],
          ...(systemPrompt ? { systemInstruction: { parts: [{ text: String(systemPrompt) }] } } : {}),
          ...(useSearch ? { tools: [{ google_search: {} }] } : {})
        };

    const googleRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(targetModel)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(geminiBody)
      }
    );

    const data = await googleRes.json();

    if (!googleRes.ok) {
      return res.status(googleRes.status).json({
        error: { message: data?.error?.message || `Gemini API hiba (${googleRes.status})` }
      });
    }

    const parts = data?.candidates?.[0]?.content?.parts || [];
    const text = parts.map(p => p?.text || "").filter(Boolean).join("\n").trim();

    const chunks = data?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const sources = chunks
      .map(c => c?.web)
      .filter(w => w && w.uri)
      .map(w => ({ title: w.title || w.uri, uri: w.uri }));

    const nextTrialUsed = (!isAdmin && !isProSubscriber) ? Math.min(3, trialUsed + 1) : trialUsed;

    return res.status(200).json({
      text,
      sources,
      trialUsed: nextTrialUsed
    });
  } catch (err) {
    return res.status(500).json({ error: { message: "Szerveroldali hálózati hiba: " + err.message } });
  }
}