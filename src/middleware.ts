import { NextResponse, type NextRequest } from "next/server";

const PROTECTED = [
  /^\/dashboard(?:\/|$)/,
  /^\/composer(?:\/|$)/,
  /^\/calendar(?:\/|$)/,
  /^\/media(?:\/|$)/,
  /^\/accounts(?:\/|$)/,
  /^\/personas(?:\/|$)/,
  /^\/drafts(?:\/|$)/,
  /^\/settings(?:\/|$)/,
  /^\/credits(?:\/|$)/,
  /^\/onboarding(?:\/|$)/,
  /^\/studio(?:\/|$)/,
  /^\/ideas(?:\/|$)/,
  /^\/brand(?:\/|$)/,
  /^\/queue(?:\/|$)/,
  /^\/carousels(?:\/|$)/,
  /^\/videos(?:\/|$)/,
  /^\/pipelines(?:\/|$)/,
  /^\/approvals(?:\/|$)/,
  /^\/inbox(?:\/|$)/,
  /^\/analytics(?:\/|$)/,
  /^\/links(?:\/|$)/,
  /^\/billing(?:\/|$)/,
  /^\/ops(?:\/|$)/,
  /^\/members(?:\/|$)/,
];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const session = request.cookies.get("posteady_session")?.value;
  if (PROTECTED.some((pattern) => pattern.test(pathname)) && !session) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|api/|oauth/).*)"],
};
