"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@cori.agent/deep-agents-console/auth/AuthContext";
import styles from "./Navbar.module.css";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

const NAV_ITEMS = [
  { title: "Home", url: "/" },
  { title: "Charts & Data", url: "/charts-and-data" },
  { title: "Projects", url: "https://ruralinnovation.us/resources/?_sft_resource-topic=data-analytics-mapping" }, // "/projects" },
  { title: "R Packages", url: "/packages" },
  { title: "Resources", url: "https://ruralinnovation.us/resources/?_sft_resource-topic=data-analytics-mapping" }, // "/resources" },
  { title: "About", url: "/about" },
];

/**
 * Sign In opens the console's sign-in modal; once signed in, the console opens
 * below the site and this becomes Sign Out. Nothing while the session is being
 * checked (the statically exported HTML is in that state), so neither button flashes.
 */
function AuthButton() {
  const { status, openSignIn, signOut } = useAuth();
  if (status === "checking") return null;
  return status === "signed-in" ? (
    <button className={styles.authButton} onClick={() => void signOut()} type="button">
      Sign Out
    </button>
  ) : (
    <button className={styles.authButton} onClick={openSignIn} type="button">
      Sign In
    </button>
  );
}

export default function Navbar() {
  const pathname = usePathname();

  return (
    <header className={styles.header}>
      <div className={styles.container}>
        <div className={styles.branding}>
          <Link href="/" className={styles.siteTitle}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`${basePath}/assets/images/Logo-Mark_CORI_Cream.svg`}
              alt="CORI Logo"
              className={styles.logo}
              width={45}
              height={45}
            />
            <span>Rural Dataverse</span>
          </Link>

        </div>

        <nav className={styles.nav}>
          <ul>
            {NAV_ITEMS.map((item) => (
              <li key={item.title + "-" + item.url}>{ (item.title == "Projects" || item.title == "Resources") ? (
                <a href={item.url} target="_blank">{item.title}</a>
              ) : (
                <Link
                  href={item.url}
                  className={
                    pathname === item.url ||
                    (item.url !== "/" && pathname.startsWith(item.url))
                      ? styles.active
                      : undefined
                  }
                >
                  {item.title}
                </Link>
              )}</li>
            ))}
            <li>
              <AuthButton />
            </li>
          </ul>
        </nav>
      </div>
    </header>
  );
}
