import "server-only";
import { applicationDefault, cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { firebaseConfig } from "./config";

export function adminApp() {
  const existing = getApps().find((app) => app.name === "workspace");
  if (existing) return existing;
  const config = firebaseConfig(process.env);
  const { projectId } = config;
  return initializeApp(
    {
      projectId,
      ...(config.emulated
        ? {}
        : {
            credential: config.account ? cert(config.account) : applicationDefault(),
          }),
    },
    "workspace",
  );
}

export function adminDb() {
  return getFirestore(adminApp());
}

export function adminAuth() {
  return getAuth(adminApp());
}
