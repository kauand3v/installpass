import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "InstallPass",
  description: "Installation Passport & Infrastructure Intelligence",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
