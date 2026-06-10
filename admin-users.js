/**
 * admin-users.js
 *
 * GET /.netlify/functions/admin-users
 * Authorization: Bearer <firebase-id-token>
 *
 * Returns all users from Firebase. Caller must be an admin
 * (config/admins/{uid} === true).
 *
 * Query params:
 *   ?filter=all|paid|granted|free|blocked   (default: all)
 *   ?q=searchterm                           (searches displayName + email)
 *   ?limit=100                              (default 500)
 */

const { db }                     = require("./_firebase");
const { handlePreflight, ok, err, requireAdmin } = require("./_helpers");

exports.handler = async (event) => {
  const origin = event.headers.origin || "";

  const pre = handlePreflight(event);
  if (pre) return pre;

  if (event.httpMethod !== "GET") return err(405, "Method not allowed", origin);

  // ── Auth ──────────────────────────────────────────────────────────────────
  try {
    await requireAdmin(event, db, origin);
  } catch (response) {
    return response;
  }

  // ── Fetch all users ───────────────────────────────────────────────────────
  let snap;
  try {
    snap = await db.ref("users").once("value");
  } catch (e) {
    console.error("admin-users: DB read failed", e);
    return err(500, "Database read failed", origin);
  }

  const raw = snap.val() || {};

  // Build flat array with uid attached
  let users = Object.entries(raw).map(([uid, data]) => ({ uid, ...data }));

  // ── Filtering ─────────────────────────────────────────────────────────────
  const filter = event.queryStringParameters?.filter || "all";
  if (filter === "paid")    users = users.filter(u => u.paid && u.paymentRef !== "admin-granted");
  if (filter === "granted") users = users.filter(u => u.paid && u.paymentRef === "admin-granted");
  if (filter === "free")    users = users.filter(u => !u.paid && !u.blocked);
  if (filter === "blocked") users = users.filter(u => u.blocked === true);

  // ── Search ────────────────────────────────────────────────────────────────
  const q = (event.queryStringParameters?.q || "").toLowerCase().trim();
  if (q) {
    users = users.filter(u => {
      const name  = (u.profile?.displayName || u.displayName || "").toLowerCase();
      const email = (u.profile?.email       || u.email       || "").toLowerCase();
      return name.includes(q) || email.includes(q);
    });
  }

  // ── Limit ─────────────────────────────────────────────────────────────────
  const limit = Math.min(parseInt(event.queryStringParameters?.limit || "500", 10), 1000);
  users = users.slice(0, limit);

  // ── Stats (always from full unfiltered set) ───────────────────────────────
  const all     = Object.values(raw);
  const paid    = all.filter(u => u.paid);
  const granted = paid.filter(u => u.paymentRef === "admin-granted");
  const blocked = all.filter(u => u.blocked === true);

  return ok({
    users,
    stats: {
      total:   all.length,
      paid:    paid.length - granted.length,
      granted: granted.length,
      blocked: blocked.length,
    },
  }, origin);
};
