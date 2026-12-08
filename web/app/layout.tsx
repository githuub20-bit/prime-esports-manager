import type { Metadata } from "next";
import "./styles.css";

export const metadata: Metadata = {
  title: "Prime Tanki eSports Manager",
  description: "Prime Tanki eSports staff console",
  referrer: "no-referrer",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
