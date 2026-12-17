import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  const nonce = randomBytes(18).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  const emulator = process.env.NEXT_PUBLIC_USE_EMULATORS === "true" && !process.env.VERCEL;
  const authOrigins = emulator
    ? "http://127.0.0.1:9099"
    : "https://identitytoolkit.googleapis.com https://securetoken.googleapis.com";
  const csp = [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "script-src 'self' 'nonce-" + nonce + "' 'strict-dynamic'" + (dev ? " 'unsafe-eval'" : ""),
    "script-src-attr 'none'",
    dev ? "style-src 'self' 'unsafe-inline'" : "style-src 'self' 'nonce-" + nonce + "'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self' " + authOrigins + (dev ? " ws://localhost:* ws://127.0.0.1:*" : ""),
  ].join("; ");
  // Overwrite client-supplied values before Next extracts its script nonce.
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/((?!api/|_next/static/|_next/image|art/|icon.png|apple-icon.png|favicon.ico).*)"],
};
