/**
 * admin-user-action.js
 *
 * POST /.netlify/functions/admin-user-action
 * Authorization: Bearer <firebase-id-token>
 * Body: { action, uid }
 *
 * Actions:
 *   grant   — mark user as paid (admin-granted)
 *   revoke  — remove paid access
 *   block   — block user
 *   unblock — unblock user
 *   delete  — delete user from DB (does NOT delete Firebase Auth account)
 *   promote — add uid to config/admins
 *   demote  — remove uid from config/admins
 *
 * Caller must be an admin. An admin cannot act on themselves (safety).
 */

const { db }                           = require("./_firebase");
const { handlePreflight, ok, err, requireAdmin } = require("./_helpers");

exports.handler = async (event) => {
  const origin = event.headers.origin || "";

  const pre = handlePreflight(event);
  if (pre) return pre;

  if (event.httpMethod !== "POST") return err(405, "Method not allowed", origin);

  // ── Auth ──────────────────────────────────────────────────────────────────
  let caller;
  try {
    caller = await requireAdmin(event, db, origin);
  } catch (response) {
    return response;
  }

  // ── Parse body ────────────────────────────────────────────────────────────
  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch {
    return err(400, "Invalid JSON body", origin);
  }

  const { action, uid } = body;

  if (!action || !uid) return err(400, "Missing action or uid", origin);
  if (uid === caller.uid) return err(403, "Cannot perform this action on your own account", origin);

  const VALID_ACTIONS = ["grant", "revoke", "block", "unblock", "delete", "promote", "demote"];
  if (!VALID_ACTIONS.includes(action)) return err(400, `Unknown action: ${action}`, origin);

  try {
    switch (action) {

      case "grant":
        await db.ref(`users/${uid}`).update({
          paid:       true,
          paymentRef: "admin-granted",
          paidAt:     Date.now(),
        });
        break;

      case "revoke":
        await db.ref(`users/${uid}`).update({
          paid:       false,
          paymentRef: null,
          paidAt:     null,
        });
        break;

      case "block":
        await db.ref(`users/${uid}/blocked`).set(true);
        break;

      case "unblock":
        await db.ref(`users/${uid}/blocked`).set(false);
        break;

      case "delete":
        // Removes the DB record only. To also delete Firebase Auth user
        // you'd call admin.auth().deleteUser(uid) — left out as a safety measure.
        await db.ref(`users/${uid}`).remove();
        await db.ref(`leaderboard/${uid}`).remove();
        await db.ref(`weeklyXp/${uid}`).remove();
        break;

      case "promote":
        await db.ref(`config/admins/${uid}`).set(true);
        break;

      case "demote":
        await db.ref(`config/admins/${uid}`).remove();
        break;
    }

    console.log(`admin-user-action: ${caller.uid} performed "${action}" on ${uid}`);
    return ok({ message: `Action "${action}" completed for user ${uid}` }, origin);

  } catch (e) {
    console.error("admin-user-action: DB write failed", e);
    return err(500, "Database write failed", origin);
  }
};
