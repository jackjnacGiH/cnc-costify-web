/**
 * Shared proxy logic — forwards a request to the backend (VPS server.js).
 * Preserves: query string, cookies, body, headers; forwards Set-Cookie + Location.
 */
import { NextRequest, NextResponse } from "next/server";

const BACKEND_URL = process.env.BACKEND_API_URL || "http://localhost:5000";

export async function proxyToBackend(req: NextRequest, backendPath: string): Promise<NextResponse> {
  try {
    const fwd = req.headers.get("x-forwarded-for") || "";
    const ip = fwd.split(",")[0].trim() || "unknown";
    const ua = req.headers.get("user-agent") || "";
    const cookie = req.headers.get("cookie") || "";
    const auth = req.headers.get("authorization") || "";

    const search = req.nextUrl.search || "";
    const contentType = req.headers.get("content-type") || "";
    const isMultipart = /multipart\/form-data/i.test(contentType);

    const upstreamHeaders: Record<string, string> = {
      "Content-Type": contentType || "application/json",
      "X-Forwarded-For": ip,
      "User-Agent": ua,
      Cookie: cookie,
    };
    if (auth) upstreamHeaders.Authorization = auth;

    // For multipart/form-data we need to pass the raw body bytes through
    // (req.text() would corrupt binary file data). For everything else, text
    // is fine and avoids the duplex-stream complications.
    let body: BodyInit | undefined;
    if (req.method !== "GET" && req.method !== "HEAD") {
      if (isMultipart) {
        const buf = await req.arrayBuffer();
        body = buf;
      } else {
        body = await req.text();
      }
    }

    const upstream = await fetch(`${BACKEND_URL}${backendPath}${search}`, {
      method: req.method,
      headers: upstreamHeaders,
      body,
      redirect: "manual",
      signal: typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
        ? AbortSignal.timeout(30000)
        : undefined,
    });

    const status = upstream.status;
    if ([301, 302, 303, 307, 308].includes(status)) {
      const location = upstream.headers.get("location") || "/";
      const res = NextResponse.redirect(
        new URL(location, req.nextUrl.origin),
        status as 301 | 302 | 303 | 307 | 308,
      );
      const setCookies = upstream.headers.getSetCookie?.() || [];
      for (const c of setCookies) res.headers.append("set-cookie", c);
      if (setCookies.length === 0) {
        const sc = upstream.headers.get("set-cookie");
        if (sc) res.headers.set("set-cookie", sc);
      }
      return res;
    }

    // Preserve binary slips/PDFs exactly; decoding as text corrupts their bytes.
    const data = req.method === "HEAD" || status === 204 || status === 304
      ? null : await upstream.arrayBuffer();
    const res = new NextResponse(data, {
      status,
      headers: {
        "Content-Type": upstream.headers.get("content-type") || "application/json",
      },
    });
    for (const name of ["content-disposition", "cache-control", "etag", "last-modified"]) {
      const value = upstream.headers.get(name);
      if (value) res.headers.set(name, value);
    }
    const setCookies = upstream.headers.getSetCookie?.() || [];
    for (const c of setCookies) res.headers.append("set-cookie", c);
    if (setCookies.length === 0) {
      const sc = upstream.headers.get("set-cookie");
      if (sc) res.headers.set("set-cookie", sc);
    }
    return res;
  } catch (err) {
    console.error(`[proxy ${backendPath}] failed:`, err);
    return NextResponse.json(
      { ok: false, error: "backend_unreachable" },
      { status: 502 },
    );
  }
}
