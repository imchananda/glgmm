import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { trackerApi } from "../server/tracker-api.ts";

const cookieName = "__Host-tracker-admin";
const sessionSeconds = 8 * 60 * 60;

const digest = (value: string) => createHash("sha256").update(value).digest();
const sign = (expiry: string, key: string) =>
  createHmac("sha256", key).update("tracker-admin:" + expiry).digest("base64url");

function isAdmin(request: Request, key: string) {
  if (!key) return false;
  const cookie = request.headers.get("cookie")?.split(/;\s*/).find(part => part.startsWith(cookieName + "="));
  const [expiry, signature] = cookie?.slice(cookieName.length + 1).split(".") ?? [];
  if (!expiry || !signature || !/^\d{10}$/.test(expiry) || Number(expiry) <= Math.floor(Date.now() / 1000)) return false;
  return timingSafeEqual(digest(signature), digest(sign(expiry, key)));
}

function loginPage(status = 200, error = "") {
  return new Response(
    '<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>เข้าสู่ระบบแอดมิน · GMMTV Series Tracker</title><link rel="stylesheet" href="/tracker.css">' +
    '<main class="shell"><h1>เข้าสู่ระบบแอดมิน</h1><form method="post" action="/api/tracker?login=1">' +
    '<p><label for="password">รหัสผ่านแอดมิน</label></p><input id="password" name="password" type="password" required maxlength="256" autocomplete="current-password"> ' +
    '<button class="ctrl primary" type="submit">เข้าสู่ระบบ</button></form>' +
    (error ? '<p role="alert">' + error + '</p>' : '') + '<p><a href="/">กลับหน้าไทม์ไลน์</a></p></main></html>',
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  );
}

async function login(request: Request, key: string) {
  if (request.method === "GET") return loginPage();
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "GET, POST" } });

  const form = new URLSearchParams(await request.text());
  const password = form.get("password") ?? "";
  if (!key) return loginPage(503, "ยังไม่ได้ตั้งค่ารหัสผ่านแอดมิน");
  if (password.length > 256 || !timingSafeEqual(digest(password), digest(key))) {
    return loginPage(401, "รหัสผ่านไม่ถูกต้อง");
  }
  const expiry = String(Math.floor(Date.now() / 1000) + sessionSeconds);
  return new Response(null, {
    status: 303,
    headers: {
      Location: "/#admin",
      "Cache-Control": "no-store",
      "Set-Cookie": cookieName + "=" + expiry + "." + sign(expiry, key) +
        "; Max-Age=" + sessionSeconds + "; Path=/; HttpOnly; Secure; SameSite=Lax",
    },
  });
}

export default {
  async fetch(request: Request) {
    const url = new URL(request.url);
    if (request.method === "POST" && request.headers.get("origin") !== url.origin) {
      return Response.json({ message: "คำขอนี้มาจากคนละเว็บไซต์" }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }
    const password = process.env.TRACKER_ADMIN_PASSWORD?.trim() ?? "";
    const key = password.length >= 24 ? password : "";
    if (url.searchParams.get("login") === "1") return login(request, key);

    const admin = isAdmin(request, key);
    if (request.method === "POST" && !admin) {
      return Response.json({ message: "กรุณาเข้าสู่ระบบแอดมิน" }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }
    return trackerApi(request, process.env, admin);
  },
};