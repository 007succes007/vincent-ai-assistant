import "dotenv/config";

const API_BASE = "https://api.liveavatar.com";

const API_KEY = process.env.LIVEAVATAR_API_KEY;
const AVATAR_ID = process.env.LIVEAVATAR_AVATAR_ID;

// ==========================================
// REQUÊTES API LIVEAVATAR
// ==========================================

async function liveAvatarRequest(
  endpoint,
  { method = "POST", body, token } = {}
) {

  if (!API_KEY && !token) {
    throw new Error("Configuration LiveAvatar manquante");
  }

  const headers = {
    "Content-Type": "application/json",
    "Accept": "application/json"
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  } else {
    headers["X-API-KEY"] = API_KEY;
  }

  const response = await fetch(
    `${API_BASE}${endpoint}`,
    {
      method,
      headers,
      ...(body !== undefined
        ? { body: JSON.stringify(body) }
        : {}),
      signal: AbortSignal.timeout(30000)
    }
  );

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      `LiveAvatar HTTP ${response.status}`
    );
  }

  return result.data || result;
}

// ==========================================
// VÉRIFICATION DE LA CONFIGURATION
// ==========================================

export function isLiveAvatarConfigured() {
  return Boolean(API_KEY && AVATAR_ID);
}

// ==========================================
// CRÉATION DU JETON DE SESSION
// ==========================================

export async function createAvatarSession() {

  if (!isLiveAvatarConfigured()) {
    throw new Error("LiveAvatar non configuré");
  }

  const result = await liveAvatarRequest(
    "/v1/sessions/token",
    {
      body: {
        mode: "LITE",
        avatar_id: AVATAR_ID
      }
    }
  );

  if (!result.session_token || !result.session_id) {
    throw new Error("Session LiveAvatar invalide");
  }

  return {
    sessionId: result.session_id,
    sessionToken: result.session_token
  };
}

// ==========================================
// DÉMARRAGE DE LA SESSION VIDÉO
// ==========================================

export async function startAvatarSession(sessionToken) {

  if (!sessionToken) {
    throw new Error("Jeton de session manquant");
  }

  const result = await liveAvatarRequest(
    "/v1/sessions/start",
    {
      token: sessionToken
    }
  );

  return result;
}

// ==========================================
// FERMETURE DE LA SESSION
// ==========================================

export async function stopAvatarSession(sessionToken) {

  if (!sessionToken) {
    throw new Error("Jeton de session manquant");
  }

  await liveAvatarRequest(
    "/v1/sessions/stop",
    {
      token: sessionToken,
      body: {
        reason: "USER_CLOSED"
      }
    }
  );

  return {
    stopped: true
  };
}
