import { NextResponse, type NextRequest } from "next/server";

/**
 * Senha única para publicar sem auth completa. Sem APP_PASSWORD, o app fica aberto
 * (útil no desenvolvimento). Troque por auth real se virar multiusuário.
 */
export function proxy(request: NextRequest) {
  const password = process.env.APP_PASSWORD;
  if (!password) return NextResponse.next();

  const header = request.headers.get("authorization");
  if (header?.startsWith("Basic ")) {
    try {
      const [, pass] = atob(header.slice(6)).split(":");
      if (pass === password) return NextResponse.next();
    } catch {
      /* header malformado */
    }
  }

  return new NextResponse("Área protegida", {
    status: 401,
    headers: {
      "WWW-Authenticate": 'Basic realm="CARAÍ", charset="UTF-8"',
      "cache-control": "no-store",
    },
  });
}

export const config = {
  // /api/cron e /api/collect têm token próprio (Bearer) e não pedem Basic Auth.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/cron|api/collect).*)"],
};
