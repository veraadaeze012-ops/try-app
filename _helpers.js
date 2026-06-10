/**
 * _helpers.js — shared utilities for all Netlify Functions
 */

const { auth } = require("./_firebase");

// ── CORS headers ──────────────────────────────────────────────────────────────
// Adjust ALLOWED_ORIGIN to your actual Netlify domain or custom domain.
// For local dev, http://localhost:8888 (netlify dev) is also accepted.
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);

function corsHeaders(requestOrigin) {
  const origin =
    ALLOWED_ORIGINS.length === 0
      ? "*"                              // dev fallback: allow all
      : ALLOWED_ORIGINS.includes(requestOrigin)
        ? requestOrigin
        : ALLOWED_ORIGINS[0];           // default to first allowed origin

  return {
    "Access-Control-Allow-Origin":  origin,
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Content-Type": "application/json",
  };
}

// Preflight handler — call at the top of every function
function handlePreflight(event) {
  if (event.httpMethod === "OPTIONS") {
    return {
      statusCode: 204,
      headers: corsHeaders(event.headers.origin || ""),
      body: "",
    };
  }
  return null; // not a preflight
}

// ── Response helpers ──────────────────────────────────────────────────────────
function ok(data, requestOrigin = "") {
  return {
    statusCode: 200,
    headers: corsHeaders(requestOrigin),
    body: JSON.stringify({ ok: true, ...data }),
  };
}

function err(statusCode, message, requestOrigin = "") {
  return {
    statusCode,
    headers: corsHeaders(requestOrigin),
    body: JSON.stringify({ ok: false, error: message }),
  };
}

// ── Auth helpers ──────────────────────────────────────────────────────────────

/**
 * Extract and verify the Firebase ID token from the Authorization header.
 * Returns the decoded token, or throws with a 401 response.
 */
async function requireAuth(event, requestOrigin = "") {
  const authHeader = event.headers.authorization || event.headers.Authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;

  if (!token) throw err(401, "Missing Authorization header", requestOrigin);

  try {
    const decoded = await auth.verifyIdToken(token);
    return decoded;
  } catch (e) {
    throw err(401, "Invalid or expired token", requestOrigin);
  }
}

/**
 * Require the calling user to be an admin (config/admins/{uid} === true).
 * Returns the decoded token if admin, throws 403 response otherwise.
 */
async function requireAdmin(event, db, requestOrigin = "") {
  const decoded = await requireAuth(event, requestOrigin);
  const snap = await db.ref(`config/admins/${decoded.uid}`).once("value");
  if (!snap.val()) throw err(403, "Admin access required", requestOrigin);
  return decoded;
}

// ── Paystack helpers ──────────────────────────────────────────────────────────
const crypto = require("crypto");

/**
 * Verify a Paystack webhook signature.
 * PAYSTACK_SECRET_KEY must be set in env vars.
 */
function verifyPaystackSignature(body, signature) {
  const secret = process.env.PAYSTACK_SECRET_KEY || "";
  const hash = crypto.createHmac("sha512", secret).update(body).digest("hex");
  return hash === signature;
}

module.exports = {
  corsHeaders,
  handlePreflight,
  ok,
  err,
  requireAuth,
  requireAdmin,
  verifyPaystackSignature,
};
