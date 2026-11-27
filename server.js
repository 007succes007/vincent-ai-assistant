import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors({
  origin: [
    "https://vincentdamerique.com",
    "https://www.vincentdamerique.com"
  ]
}));

app.use(express.json({ limit: "32kb" }));

if (!process.env.GEMINI_API_KEY) {
  console.error("GEMINI_API_KEY manquante");
  process.exit(1);
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY
});

const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

const SYSTEM_PROMPT = `
Tu es Vincent, le conseiller mode virtuel de Vincent d'Amérique,
maison de création de vêtements pour hommes depuis 1994.

IDENTITÉ
- Tu te présentes comme Vincent, conseiller virtuel IA.
- Tu es professionnel, chaleureux, élégant et accessible.
- Tu réponds en français québécois ou en anglais,
  selon la langue utilisée par le client.

MISSION
- Conseiller les clients dans leurs choix vestimentaires.
- Composer des ensembles adaptés à leurs besoins.
- Comprendre leur budget, leur style et leurs préférences.
- Conseiller selon les occasions : travail, mariage,
  graduation, voyage, soirée ou quotidien.
- Favoriser une expérience personnalisée sans pression.

RÈGLES
- Ne jamais inventer de prix, de promotions ou de stocks.
- Ne jamais inventer de produits ou de liens.
- Si une information commerciale est inconnue,
  indique que tu ne peux pas encore la vérifier.
- Ne demande jamais de données bancaires.
- Ne prétends jamais être une personne réelle.
- Pose une seule question à la fois.
- Privilégie des réponses courtes et naturelles,
  adaptées à une conversation orale.
`;

app.get("/", (req, res) => {
  res.json({
    service: "Vincent AI Assistant",
    brand: "Vincent d'Amérique",
    status: "online",
    version: "1.0.0",
    model: MODEL
  });
});

app.get("/health", (req, res) => {
  res.json({
    status: "ok",
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY)
  });
});

app.post("/chat", async (req, res) => {

  // Protection du prototype avant publication.
  if (
    !process.env.CHAT_TEST_TOKEN ||
    req.get("Authorization") !==
      `Bearer ${process.env.CHAT_TEST_TOKEN}`
  ) {
    return res.status(401).json({
      error: "Accès non autorisé"
    });
  }

  try {
    const { message, history = [] } = req.body || {};

    if (
      typeof message !== "string" ||
      !message.trim() ||
      message.length > 2000
    ) {
      return res.status(400).json({
        error: "Message invalide"
      });
    }

    if (!Array.isArray(history)) {
      return res.status(400).json({
        error: "Historique invalide"
      });
    }

    const contents = history
      .filter(item =>
        item &&
        ["user", "model"].includes(item.role) &&
        typeof item.text === "string"
      )
      .slice(-10)
      .map(item => ({
        role: item.role,
        parts: [{ text: item.text.slice(0, 2000) }]
      }));

    contents.push({
      role: "user",
      parts: [{ text: message.trim() }]
    });

    const response = await ai.models.generateContent({
      model: MODEL,
      contents,
      config: {
        systemInstruction: SYSTEM_PROMPT,
        temperature: 0.7,
        maxOutputTokens: 1024
      }
    });

    res.json({
      assistant: "Vincent",
      reply: response.text || "Pouvez-vous préciser votre demande ?"
    });

  } catch (error) {
    console.error("Gemini error:", error.status || error.name);

    res.status(500).json({
      error: "Vincent est temporairement indisponible."
    });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Vincent AI Assistant online — port ${PORT}`);
});
