import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CourseMentor — A little guidance. A deeper understanding.",
  description: "Your course-grounded study workspace. Explore concepts, follow the sources, and find your next step with CourseMentor AI.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
