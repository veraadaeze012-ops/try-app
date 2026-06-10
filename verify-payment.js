/**
 * verify-payment.js
 *
 * POST /.netlify/functions/verify-payment
 *
 * Called by Paystack as a webhook when a payment completes.
 * Verifies the signature, then marks the user as paid in Firebase.
 *
 * Set this URL as a webhook in your Paystack dashboard:
 *   https://your-site.netlify.app/.netlify/functions/verify-payment
 *
 * Required env vars:
 *   PAYSTACK_SECRET_KEY
 *   FIREBASE_*  (see _firebase.js)
 */

const { db }                             = require("./_firebase");
const { handlePreflight, ok, err, verifyPaystackSignature } = require("./_helpers");

exports.handler = async (event) => {
  const origin = event.headers.origin || "";

  // Preflight
  const pre = handlePreflight(event);
  if (pre) return pre;

  if (event.httpMethod !== "POST") return err(405, "Method not allowed", origin);

  // ── Verify Paystack signature ─────────────────────────────────────────────
  const signature = event.headers["x-paystack-signature"] || "";
  const rawBody   = event.body || "";

  if (!verifyPaystackSignature(rawBody, signature)) {
    console.warn("verify-payment: invalid Paystack signature");
    return err(400, "Invalid signature", origin);
  }

  // ── Parse event ───────────────────────────────────────────────────────────
  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return err(400, "Invalid JSON", origin);
  }

  const { event: eventType, data } = payload;

  // We only care about successful charges
  if (eventType !== "charge.success") {
    return ok({ message: `Ignored event: ${eventType}` }, origin);
  }

  const { reference, customer, metadata } = data || {};
  const email = customer?.email;
  const uid   = metadata?.uid; // you must pass uid in Paystack metadata when initializing payment

  if (!uid || !reference) {
    console.warn("verify-payment: missing uid or reference in payload", { uid, reference, email });
    return err(400, "Missing uid or reference in payment data", origin);
  }

  try {
    // Mark user as paid in Firebase
    await db.ref(`users/${uid}`).update({
      paid:       true,
      paymentRef: reference,
      paidAt:     Date.now(),
      paidEmail:  email || null,
    });

    console.log(`verify-payment: user ${uid} marked as paid (ref: ${reference})`);
    return ok({ message: "User access granted", uid, reference }, origin);

  } catch (e) {
    console.error("verify-payment: Firebase write failed", e);
    return err(500, "Database write failed", origin);
  }
};
