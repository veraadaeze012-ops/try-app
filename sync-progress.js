/**
 * sync-progress.js
 *
 * POST /.netlify/functions/sync-progress
 * Authorization: Bearer <firebase-id-token>
 * Body: { lessons?, quizXp?, completedProjects?, streak? }
 *
 * Saves the calling user's learning progress to Firebase.
 * The server validates and sanitizes all values before writing,
 * so users can only update their own data and can't fake huge XP values.
 *
 * Also updates the leaderboard and weeklyXp nodes.
 */

const { db }                           = require("./_firebase");
const { handlePreflight, ok, err, requireAuth } = require("./_helpers");

// Maximum XP a user can earn per lesson (anti-cheat)
const MAX_XP_PER_LESSON  = 100;
const MAX_TOTAL_LESSONS  = 28;   // 4 weeks × 7 lessons
const MAX_QUIZ_XP        = MAX_XP_PER_LESSON * MAX_TOTAL_LESSONS; // 2800

exports.handler = async (event) => {
  const origin = event.headers.origin || "";

  const pre = handlePreflight(event);
  if (pre) return pre;

  if (event.httpMethod !== "POST") return err(405, "Method not allowed", origin);

  // ── Auth ──────────────────────────────────────────────────────────────────
  let caller;
  try {
    caller = await requireAuth(event, origin);
  } catch (response) {
    return response;
  }

  // ── Parse & validate body ─────────────────────────────────────────────────
  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch {
    return err(400, "Invalid JSON body", origin);
  }

  const uid = caller.uid;

  // Read current user data to do server-side XP validation
  let current;
  try {
    const snap = await db.ref(`users/${uid}`).once("value");
    current = snap.val() || {};
  } catch (e) {
    console.error("sync-progress: DB read failed", e);
    return err(500, "Database read failed", origin);
  }

  // Build sanitized update object
  const update = { lastActive: Date.now() };

  // ── Lessons ───────────────────────────────────────────────────────────────
  if (body.lessons !== undefined) {
    if (typeof body.lessons !== "object" || Array.isArray(body.lessons)) {
      return err(400, "lessons must be an object", origin);
    }
    // Whitelist: only allow setting lesson keys to true/false
    const sanitizedLessons = {};
    for (const [key, val] of Object.entries(body.lessons)) {
      if (/^[\w-]{1,40}$/.test(key) && typeof val === "boolean") {
        sanitizedLessons[key] = val;
      }
    }
    update["progress/lessons"] = {
      ...(current.progress?.lessons || {}),
      ...sanitizedLessons,
    };
  }

  // ── Quiz XP ───────────────────────────────────────────────────────────────
  if (body.quizXp !== undefined) {
    const newXp = parseInt(body.quizXp, 10);
    if (isNaN(newXp) || newXp < 0) return err(400, "quizXp must be a non-negative integer", origin);
    const clamped = Math.min(newXp, MAX_QUIZ_XP);

    // Never allow XP to decrease (anti-cheat)
    const currentXp = current.profile?.quizXp || 0;
    if (clamped > currentXp) {
      update["profile/quizXp"] = clamped;

      // Update leaderboard
      update._leaderboardXp = clamped; // handled below separately
    }
  }

  // ── Completed projects ────────────────────────────────────────────────────
  if (body.completedProjects !== undefined) {
    if (!Array.isArray(body.completedProjects)) {
      return err(400, "completedProjects must be an array", origin);
    }
    const sanitized = body.completedProjects
      .filter(p => typeof p === "string" && /^[\w-]{1,40}$/.test(p))
      .slice(0, 50);
    update["progress/completedProjects"] = sanitized;
  }

  // ── Streak ────────────────────────────────────────────────────────────────
  if (body.streak !== undefined) {
    const streak = parseInt(body.streak, 10);
    if (!isNaN(streak) && streak >= 0 && streak <= 3650) {
      update["profile/streak"] = streak;
    }
  }

  // ── Write to Firebase ─────────────────────────────────────────────────────
  try {
    const leaderboardXp = update._leaderboardXp;
    delete update._leaderboardXp;

    // Write user progress
    await db.ref(`users/${uid}`).update(update);

    // Update leaderboard if XP changed
    if (leaderboardXp !== undefined) {
      const displayName = current.profile?.displayName || caller.name || caller.email || "Anonymous";
      const avatarColor = current.profile?.avatarColor || "#8b5cf6";

      await db.ref(`leaderboard/${uid}`).update({
        xp:   leaderboardXp,
        name: displayName,
        avatar: avatarColor,
      });

      // Weekly XP: reset each Monday
      const weekKey = getWeekKey();
      const weekSnap = await db.ref(`weeklyXp/${uid}`).once("value");
      const weekData  = weekSnap.val() || {};
      if (weekData.week !== weekKey) {
        // New week — start fresh
        await db.ref(`weeklyXp/${uid}`).set({
          week:   weekKey,
          xp:     leaderboardXp,
          name:   displayName,
          avatar: avatarColor,
        });
      } else {
        // Same week — only increase
        const weekXp = Math.max(weekData.xp || 0, leaderboardXp);
        await db.ref(`weeklyXp/${uid}`).update({ xp: weekXp, name: displayName });
      }
    }

    return ok({ message: "Progress saved", uid }, origin);

  } catch (e) {
    console.error("sync-progress: DB write failed", e);
    return err(500, "Database write failed", origin);
  }
};

// Returns "2025-W23" style key for the current ISO week
function getWeekKey() {
  const now  = new Date();
  const jan4 = new Date(now.getFullYear(), 0, 4);
  const week = Math.ceil(((now - jan4) / 86400000 + jan4.getDay() + 1) / 7);
  return `${now.getFullYear()}-W${String(week).padStart(2, "0")}`;
}
