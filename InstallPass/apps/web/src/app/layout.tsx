import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "InstallPass",
  description: "Field Service & Asset Lifecycle Management",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}