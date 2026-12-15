/**
 * ทดสอบการบันทึกเวลาใช้งานล่าสุดใน `middleware.ts`
 * ใช้ Supabase client ตัวจริง + จำลองเฉพาะ `fetch` จึงตรวจได้ว่า RPC ใช้ token ชุดล่าสุด
 * (อยู่ใต้ `lib/` เพราะ vitest เก็บเทสเฉพาะ `lib/**` และ `components/**`)
 */
import { NextRequest, type NextFetchEvent } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { middleware } from "../../middleware";
import { LAST_ACTIVE_COOKIE, buildCookieValue } from "./lastActive";

/** ให้บางเทสแทนที่ `rpc` เพื่อจำลองการ reject (ของจริงแปลง error เครือข่ายเป็น `{ error }`) */
const override = vi.hoisted(() => ({ rpc: null as null | (() => Promise<unknown>) }));

vi.mock("@/lib/supabase/middleware", async (importActual) => {
  const actual = await importActual<typeof import("../supabase/middleware")>();
  return {
    createMiddlewareClient: (request: NextRequest) => {
      const client = actual.createMiddlewareClient(request);
      if (override.rpc) client.supabase.rpc = override.rpc as unknown as typeof client.supabase.rpc;
      return client;
    },
  };
});

const USER_ID = "11111111-1111-4111-8111-111111111111";
const ORIGIN = "http://app.test";
const user = { id: USER_ID, aud: "authenticated", role: "authenticated" };

type Profile = { role: string; must_change_password: boolean };
let profile: Profile;
let rpcCalls: string[];
let rpcStatus: number;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const session = (token: string, expiresInSeconds: number) => ({
  access_token: token,
  refresh_token: `refresh-${token}`,
  token_type: "bearer",
  expires_in: expiresInSeconds,
  expires_at: Math.floor(Date.now() / 1000) + expiresInSeconds,
  user,
});

async function stubFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input);
  if (url.includes("/auth/v1/token")) return json(session("new-token", 3600));
  if (url.includes("/auth/v1/user")) return json(user);
  if (url.includes("/auth/v1/logout")) return json({});
  if (url.includes("/rest/v1/profiles")) {
    return json([
      {
        user_id: USER_ID,
        username: "ag-00000",
        display_name: "ทดสอบ",
        position_code: null,
        division_scope: [],
        team_id: null,
        is_active: true,
        last_login: null,
        positions: null,
        ...profile,
      },
    ]);
  }
  if (url.includes("/rest/v1/rpc/touch_last_login")) {
    rpcCalls.push(new Headers(init?.headers).get("authorization") ?? "");
    return rpcStatus < 300
      ? new Response(null, { status: rpcStatus })
      : json({ code: "25006", message: "read-only transaction" }, rpcStatus);
  }
  throw new Error(`unexpected fetch ${url}`);
}

/** ส่งคำขอผ่าน middleware แล้วรอทุกงานที่ฝากไว้กับ `waitUntil` */
async function run(
  path: string,
  { signedIn = true, expired = false, lastActive = "" } = {},
) {
  const cookies: string[] = [];
  if (signedIn) {
    const stored = session("old-token", expired ? -60 : 3600);
    cookies.push(
      `sb-stub-auth-token=base64-${Buffer.from(JSON.stringify(stored)).toString("base64url")}`,
    );
  }
  if (lastActive) cookies.push(`${LAST_ACTIVE_COOKIE}=${encodeURIComponent(lastActive)}`);

  const waiting: Promise<unknown>[] = [];
  const event = { waitUntil: (p: Promise<unknown>) => waiting.push(p) };
  const response = await middleware(
    new NextRequest(`${ORIGIN}${path}`, { headers: { cookie: cookies.join("; ") } }),
    event as unknown as NextFetchEvent,
  );
  await Promise.all(waiting);
  return response;
}

const passedThrough = (response: Response) =>
  response.headers.get("x-middleware-next") === "1" && !response.headers.get("location");

describe("middleware — บันทึกเวลาใช้งานล่าสุด", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://stub.test.invalid");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
    vi.stubGlobal("fetch", vi.fn(stubFetch));
    profile = { role: "host", must_change_password: false };
    rpcCalls = [];
    rpcStatus = 204;
    override.rpc = null;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("เปิดหน้าในแอป → เรียก RPC ครั้งเดียว และตั้งคุกกี้ 12 ชม.", async () => {
    const response = await run("/customers");

    expect(passedThrough(response)).toBe(true);
    expect(rpcCalls).toEqual(["Bearer old-token"]);
    const cookie = response.cookies.get(LAST_ACTIVE_COOKIE);
    expect(cookie?.value.startsWith(`${USER_ID}:`)).toBe(true);
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", maxAge: 43200 });
  });

  it("token หมดอายุ → RPC ใช้ token ใหม่ และคุกกี้ session ใหม่ยังอยู่บน response", async () => {
    const response = await run("/customers", { expired: true });

    expect(rpcCalls).toEqual(["Bearer new-token"]);
    expect(response.cookies.get("sb-stub-auth-token")).toBeDefined();
    expect(response.cookies.get(LAST_ACTIVE_COOKIE)).toBeDefined();
  });

  it("บันทึกไปแล้วไม่ถึง 12 ชม. → ไม่เรียกซ้ำ ไม่ตั้งคุกกี้ใหม่", async () => {
    const response = await run("/customers", {
      lastActive: buildCookieValue(USER_ID, Date.now()),
    });

    expect(rpcCalls).toEqual([]);
    expect(response.cookies.get(LAST_ACTIVE_COOKIE)).toBeUndefined();
  });

  it("RPC คืน error (25006) → คำตอบไม่เปลี่ยน คุกกี้ยังถูกตั้ง", async () => {
    rpcStatus = 405;
    const response = await run("/customers");

    expect(passedThrough(response)).toBe(true);
    expect(rpcCalls).toHaveLength(1);
    expect(response.cookies.get(LAST_ACTIVE_COOKIE)).toBeDefined();
  });

  it("RPC reject → คำตอบไม่เปลี่ยน คุกกี้ยังถูกตั้ง", async () => {
    const rpc = vi.fn(() => Promise.reject(new Error("network")));
    override.rpc = rpc;
    const response = await run("/customers");

    expect(rpc).toHaveBeenCalledWith("touch_last_login");
    expect(passedThrough(response)).toBe(true);
    expect(response.cookies.get(LAST_ACTIVE_COOKIE)).toBeDefined();
  });

  it.each([
    ["ยังไม่ล็อกอิน", "/customers", { signedIn: false }],
    ["หน้าเข้าสู่ระบบ (ยังไม่ล็อกอิน)", "/login", { signedIn: false }],
    ["หน้าเข้าสู่ระบบ (ล็อกอินแล้ว)", "/login", {}],
    ["หน้าออกจากระบบ", "/logout", {}],
    ["หน้าเปลี่ยนรหัส", "/change-password", {}],
    ["หน้านอกกลุ่มแอป", "/summary", {}],
  ])("%s → ไม่เรียก RPC", async (_label, path, options) => {
    const response = await run(path, options);

    expect(rpcCalls).toEqual([]);
    expect(response.cookies.get(LAST_ACTIVE_COOKIE)).toBeUndefined();
  });

  it("ต้องเปลี่ยนรหัสก่อน → เด้งโดยไม่เรียก RPC", async () => {
    profile.must_change_password = true;
    const response = await run("/customers");

    expect(response.headers.get("location")).toBe(`${ORIGIN}/change-password`);
    expect(rpcCalls).toEqual([]);
  });

  it("ตำแหน่งไม่มีสิทธิ์เข้าหน้านี้ → เด้งโดยไม่เรียก RPC", async () => {
    profile.role = "viewer";
    const response = await run("/admin/users");

    expect(response.headers.get("location")).toContain("/summary");
    expect(rpcCalls).toEqual([]);
  });
});
