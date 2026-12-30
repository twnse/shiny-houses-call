import type { ReactNode } from "react";

export const metadata = {
  title: "Shiny Houses Cleaning Services LLC — Video Walk-Through",
  description:
    "Show Rosa your home on a live video call, room by room, and get your cleaning estimate. Julia confirms your final price in person.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          fontFamily:
            "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
          background: "#fffde7",
          color: "#212121",
        }}
      >
        {children}
      </body>
    </html>
  );
}
