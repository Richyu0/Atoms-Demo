import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "应用生成智能体",
  description: "用自然语言生成并部署轻量应用",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
