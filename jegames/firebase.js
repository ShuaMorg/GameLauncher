// Shared Firebase connection used by the lobby and every game.
// These settings only say where the database is. They are safe to be public:
// the database security rules are what control who can read and write.
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import { getDatabase, ref, onValue } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-database.js";
export * from "https://www.gstatic.com/firebasejs/11.0.2/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyB7DXq8B-yMJwbQ0HNzmS9ExOnc7OjnXcs",
  authDomain: "jegames-acb7e.firebaseapp.com",
  databaseURL: "https://jegames-acb7e-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "jegames-acb7e",
  storageBucket: "jegames-acb7e.firebasestorage.app",
  messagingSenderId: "881217161821",
  appId: "1:881217161821:web:06179841a58dae92bd5bb4"
};

export const db = getDatabase(initializeApp(firebaseConfig));

// Firebase tells each device how far its clock is from the server's,
// so every player can work from the same clock.
let offset = 0;
onValue(ref(db, ".info/serverTimeOffset"), snap => { offset = Number(snap.val()) || 0; });
export const serverNow = () => Date.now() + offset;
