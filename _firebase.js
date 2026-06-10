/**
 * _firebase.js — shared Firebase Admin SDK initializer
 * All functions import this instead of initializing their own app.
 *
 * Required environment variables (set in Netlify dashboard → Site settings → Environment variables):
 *   FIREBASE_PROJECT_ID       e.g. lex-academy-3dbba
 *   FIREBASE_CLIENT_EMAIL     from your service account JSON
 *   FIREBASE_PRIVATE_KEY      from your service account JSON (include \n newlines)
 *   FIREBASE_DATABASE_URL     e.g. https://lex-academy-3dbba-default-rtdb.firebaseio.com
 */

const admin = require("firebase-admin");

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert({
      projectId:   process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      // Netlify stores env vars as strings — replace escaped \n with real newlines
      privateKey:  (process.env.FIREBASE_PRIVATE_KEY || "").replace(/\\n/g, "\n"),
    }),
    databaseURL: process.env.FIREBASE_DATABASE_URL,
  });
}

const db   = admin.database();
const auth = admin.auth();

module.exports = { admin, db, auth };
