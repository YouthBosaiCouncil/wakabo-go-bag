import { initializeApp } from "firebase/app";
import {
  browserLocalPersistence,
  browserSessionPersistence,
  connectAuthEmulator,
  indexedDBLocalPersistence,
  initializeAuth,
  signInAnonymously,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";

const instances = new Map<"participant" | "admin", Auth>();
let anonymousPromise: Promise<User> | undefined;

function authFor(role: "participant" | "admin") {
  const existing = instances.get(role);
  if (existing) return existing;
  const config = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  };
  if (Object.values(config).some((value) => !value))
    throw new Error("Firebaseの接続設定が不足しています。管理者にお問い合わせください。");
  const local = process.env.NEXT_PUBLIC_USE_EMULATORS === "true";
  if (
    (!local && config.projectId?.startsWith("demo-")) ||
    (local &&
      (config.projectId !== "demo-wakabo" ||
        !["localhost", "127.0.0.1"].includes(location.hostname)))
  )
    throw new Error("ローカル用の設定はこの環境では使えません。");

  // Classrooms often share a device. The admin session belongs only to this
  // tab and never supplies a participant request, even when both views are open.
  const app = initializeApp(config, role === "admin" ? "wakabo-admin" : "[DEFAULT]");
  const auth = initializeAuth(app, {
    persistence:
      role === "admin"
        ? browserSessionPersistence
        : [indexedDBLocalPersistence, browserLocalPersistence],
  });
  if (local) connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  instances.set(role, auth);
  return auth;
}

export function clientAuth() {
  return authFor("admin");
}

export async function participantUser(): Promise<User> {
  const auth = authFor("participant");
  await auth.authStateReady();
  if (auth.currentUser?.isAnonymous) return auth.currentUser;
  anonymousPromise ??= (async () => {
    // Clear persistent admin credentials left by older, single-app clients.
    if (auth.currentUser) await signOut(auth);
    return (await signInAnonymously(auth)).user;
  })().finally(() => {
    anonymousPromise = undefined;
  });
  return anonymousPromise;
}
