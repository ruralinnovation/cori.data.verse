import type { Metadata } from "next";
import { Bitter } from "next/font/google";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import SiteConsoleShell from "@/components/SiteConsoleShell";
import PageContextReporter from "@/components/PageContextReporter";
import "./globals.css";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

const bitter = Bitter({
  subsets: ["latin"],
  variable: "--font-heading",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Rural Dataverse",
    template: "%s | Rural Dataverse",
  },
  description:
    "Your hub for rural innovation data, tools, research, and analysis. Explore datasets, R packages, projects, and blog posts from the CORI MDA team.",
  icons: {
    icon: `${basePath}/assets/images/Logo-Mark_Black.png`,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={bitter.variable}>
      <head>
        <link rel="stylesheet" href={`${basePath}/assets/fonts.css`} />

        {/* Google tag (gtag.js) */}
        <script async src="https://www.googletagmanager.com/gtag/js?id=G-C4SPYSR4GZ"></script>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              window.dataLayer = window.dataLayer || [];
              function gtag(){dataLayer.push(arguments);}
              gtag('js', new Date());
              gtag('config', 'G-C4SPYSR4GZ');
            `,
          }}
        />
      </head>
      <body>
        {/* The deep-agents session console: signing in (navbar) opens it below the site. */}
        <SiteConsoleShell>
          {/* Tells the console which page is showing, with its markdown, for the agent. */}
          <PageContextReporter />
          <Navbar />
          <main>{children}</main>
          <Footer />
        </SiteConsoleShell>
      </body>
    </html>
  );
}
