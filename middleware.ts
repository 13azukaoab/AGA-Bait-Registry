/**
 * ด่านสิทธิ์ฝั่ง server ของทุกคำขอ (SPEC §5) + ต่ออายุ session ของ Supabase
 *
 * Logic summary (ลำดับการตรวจ):
 *   1. ต่ออายุ session และอ่านผู้ใช้จากคุกกี้ (`auth.getUser()` ตรวจ token กับ Supabase จริง
 *      ไม่ใช่เชื่อค่าในคุกกี้)
 *   2. **ยังไม่ล็อกอิน** + ขอหน้าในกลุ่ม `app/(app)` → เด้งไป `/login?next=<path ที่ขอ>`
 *   3. **ล็อกอินแล้ว** → อ่านโปรไฟล์ของตัวเอง (RLS ให้อ่านแถวตัวเอง)
 *        - ไม่มีโปรไฟล์ หรือ `is_active = false` → ออกจากระบบทันทีแล้วเด้งไปหน้าเข้าสู่ระบบ
 *          (บัญชีถูกปิดระหว่างที่ token ยังไม่หมดอายุ ก็ใช้ต่อไม่ได้)
 *        - `must_change_password = true` → บังคับไปหน้าเปลี่ยนรหัสก่อนเข้าหน้าอื่นทุกหน้า
 *          (SPEC §6 `profiles` · เจ้าของตัดสิน 6 พ.ย. 2026)
 *        - อยู่หน้าเข้าสู่ระบบแล้วแต่ล็อกอินอยู่ → ส่งเข้าหน้าแรกของตำแหน่งนั้น
 *        - ขอหน้าที่ตำแหน่งนั้นไม่มีสิทธิ์ → ส่งกลับหน้าแรกของตำแหน่ง (ไม่โชว์หน้าเปล่า)
 *   4. ผ่านทุกด่านและเป็นหน้าในกลุ่ม `app/(app)` → บันทึกเวลาใช้งานล่าสุด (`touch_last_login`)
 *        - ไม่เกินครั้งละ 12 ชม. ต่อเบราว์เซอร์ต่อบัญชี (คุกกี้ · `lib/auth/lastActive.ts`)
 *        - ทำเบื้องหลังด้วย `event.waitUntil` — ช้าหรือพลาดก็ไม่กระทบคำตอบ ไม่ลองซ้ำจนครบ 12 ชม.
 *        - ทำที่นี่เพราะ Server Component เขียนคุกกี้ไม่ได้
 *
 * ⚠ ด่านนี้ไม่ใช่ด่านสุดท้าย — ด่านจริงคือ RLS ในฐานข้อมูล การซ่อนเมนู/เด้งหน้า
 *   เป็นเพียงประสบการณ์ใช้งาน (CLAUDE.md ข้อ 1)
 */
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";

import {
  CHANGE_PASSWORD_PATH,
  LOGIN_PATH,
  LOGOUT_PATH,
  canAccessPath,
  homeForRole,
  isAppPath,
  safeRedirectPath,
} from "@/lib/auth/access";
import {
  LAST_ACTIVE_COOKIE,
  LAST_ACTIVE_MAX_AGE_SECONDS,
  buildCookieValue,
  shouldTouch,
} from "@/lib/auth/lastActive";
import { fetchProfileByUserId } from "@/lib/db";
import { createMiddlewareClient } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest, event: NextFetchEvent) {
  const { pathname, search } = request.nextUrl;
  const { supabase, applyCookies } = createMiddlewareClient(request);

  const redirectTo = (path: string) =>
    applyCookies(NextResponse.redirect(new URL(path, request.url)));
  const carryOn = () => applyCookies(NextResponse.next({ request }));

  const onApp = isAppPath(pathname);
  const onLogin = pathname === LOGIN_PATH;
  const onChangePassword = pathname === CHANGE_PASSWORD_PATH;
  const onLogout = pathname === LOGOUT_PATH;

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // ---------- ยังไม่ล็อกอิน ----------
  if (!user) {
    if (onApp) {
      const next = encodeURIComponent(`${pathname}${search}`);
      return redirectTo(`${LOGIN_PATH}?next=${next}`);
    }
    // หน้าเปลี่ยนรหัส/ออกจากระบบไม่มีความหมายถ้าไม่ได้ล็อกอิน
    if (onChangePassword || onLogout) return redirectTo(LOGIN_PATH);
    return carryOn();
  }

  // ---------- ล็อกอินแล้ว ----------
  const profile = await fetchProfileByUserId(supabase, user.id);

  if (!profile || !profile.isActive) {
    // บัญชีถูกปิด หรือ host ยังไม่ได้ตั้งโปรไฟล์ให้ — ตัด session ทิ้งทันที
    await supabase.auth.signOut();
    const reason = profile ? "disabled" : "no-profile";
    return onLogin ? carryOn() : redirectTo(`${LOGIN_PATH}?reason=${reason}`);
  }

  if (profile.mustChangePassword && !onChangePassword && !onLogout) {
    return redirectTo(CHANGE_PASSWORD_PATH);
  }

  const home = homeForRole(profile.role);

  if (onLogin) {
    return redirectTo(safeRedirectPath(request.nextUrl.searchParams.get("next"), home));
  }

  if (onApp && !canAccessPath(profile.role, pathname)) {
    return redirectTo(home);
  }

  const response = carryOn();

  const now = Date.now();
  if (onApp && shouldTouch(request.cookies.get(LAST_ACTIVE_COOKIE)?.value, user.id, now)) {
    // คำสั่งของ supabase-js เริ่มยิงเมื่อถูก await เท่านั้น — ห่อเป็น promise ที่ไม่มีวัน reject
    event.waitUntil(
      (async () => {
        try {
          await supabase.rpc("touch_last_login");
        } catch {
          // บันทึกไม่ได้ก็ปล่อยผ่าน (error ที่ rpc คืนมาใน `{ error }` ก็ไม่สนใจเช่นกัน)
        }
      })(),
    );
    response.cookies.set(LAST_ACTIVE_COOKIE, buildCookieValue(user.id, now), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: LAST_ACTIVE_MAX_AGE_SECONDS,
    });
  }

  return response;
}

/**
 * ไม่ต้องวิ่งผ่าน middleware: ไฟล์ static, รูป, service worker, manifest
 * และ `/api/cron/*` ที่มีด่านของตัวเอง (`CRON_SECRET` · SPEC §9.2)
 * และ `/api/health` (⚠ matcher ตรงแบบ prefix — ข้าม `/api/health*` ทุกเส้นทาง อย่าตั้งชื่อ route อื่นขึ้นต้นด้วย `health` · เปิดสาธารณะ ไม่ใช้ session — ตัวเฝ้าดูเว็บล่ม M31)
 */
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|api/cron|api/health|favicon.ico|manifest.webmanifest|sw.js|icons/).*)",
  ],
};
