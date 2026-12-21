import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "포스테디 — SNS 마케팅 자동화",
  description: "소재를 찾고, 글을 쓰고, 여러 채널에 예약 발행하는 마케터용 작업 공간.",
  manifest: "/manifest.webmanifest",
  applicationName: "포스테디",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <head>
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
