/**
 * leaderboard.js
 *
 * GET /.netlify/functions/leaderboard
 * Authorization: Bearer <firebase-id-token>   (required — logged-in users only)
 *
 * Query params:
 *   ?type=all|weekly    (default: all — alltime XP)
 *   ?limit=20           (default: 20, max: 50)
 *
 * Returns top users by XP, along with the calling user's rank.
 */

const { db }                           = require("./_firebase");
const { handlePreflight, ok, err, requireAuth } = require("./_helpers");

exports.handler = async (event) => {
  const origin = event.headers.origin || "";

  const pre = handlePreflight(event);
  if (pre) return pre;

  if (event.httpMethod !== "GET") return err(405, "Method not allowed", origin);

  // ── Auth (any logged-in user) ─────────────────────────────────────────────
  let caller;
  try {
    caller = await requireAuth(event, origin);
  } catch (response) {
    return response;
  }

  const type  = event.queryStringParameters?.type === "weekly" ? "weeklyXp" : "leaderboard";
  const limit = Math.min(parseInt(event.queryStringParameters?.limit || "20", 10), 50);

  // ── Fetch from Firebase ───────────────────────────────────────────────────
  let snap;
  try {
    snap = await db.ref(type).orderByChild("xp").limitToLast(limit * 2).once("value");
  } catch (e) {
    console.error("leaderboard: DB read failed", e);
    return err(500, "Database read failed", origin);
  }

  const raw = snap.val() || {};

  // Sort descending
  let entries = Object.entries(raw)
    .map(([uid, data]) => ({
      uid,
      name:   data.name   || data.displayName || "Anonymous",
      avatar: data.avatar || data.avatarColor  || null,
      xp:     data.xp     || 0,
    }))
    .sort((a, b) => b.xp - a.xp)
    .slice(0, limit);

  // Add rank
  entries = entries.map((e, i) => ({ ...e, rank: i + 1 }));

  // Find caller's position (may be outside top N)
  const callerEntry = entries.find(e => e.uid === caller.uid);
  let callerRank = callerEntry?.rank || null;

  if (!callerRank) {
    // Fetch caller's own XP to compute rank
    try {
      const callerSnap = await db.ref(`${type}/${caller.uid}`).once("value");
      const callerData = callerSnap.val();
      if (callerData) {
        const callerXp = callerData.xp || 0;
        // Count users with more XP
        const allSnap = await db.ref(type).orderByChild("xp").startAt(callerXp + 1).once("value");
        const ahead   = Object.keys(allSnap.val() || {}).length;
        callerRank = ahead + 1;
      }
    } catch {
      // Non-fatal — just omit caller rank
    }
  }

  return ok({
    type,
    entries,
    callerUid:  caller.uid,
    callerRank,
  }, origin);
};
