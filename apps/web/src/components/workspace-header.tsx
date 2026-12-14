"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { campaignRequest } from "../lib/campaign-api";
import type { Account } from "../lib/character-library";
import { AccountSecurity } from "./account-security";
import { AccountAccess, type AccountAccessMode } from "./account-access";

export type AccountSection = "settings" | "campaigns" | "admin";

export function WorkspaceHeader({
  storage,
  rulesLabel,
  account,
  accountAvailable,
  onNavigate,
  onSignedIn,
  children,
}: {
  storage: string;
  rulesLabel?: string | undefined;
  account?: Account | undefined;
  accountAvailable?: boolean | undefined;
  onNavigate?: (section: AccountSection) => void;
  onSignedIn?: () => void;
  children?: ReactNode;
}) {
  const [access, setAccess] = useState<{ mode: AccountAccessMode; code?: string }>();
  const [security, setSecurity] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [online, setOnline] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");
  const menuId = useId();
  const menuRoot = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    function openAccountLink() {
      const link = new URLSearchParams(window.location.hash.slice(1));
      const reset = link.get("reset");
      const register = link.get("register");
      if (reset !== null) setAccess({ mode: "reset", code: reset });
      else if (register !== null) setAccess({ mode: "register", code: register });
    }
    function updateConnection() {
      setOnline(navigator.onLine);
    }
    openAccountLink();
    updateConnection();
    window.addEventListener("hashchange", openAccountLink);
    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);
    return () => {
      window.removeEventListener("hashchange", openAccountLink);
      window.removeEventListener("online", updateConnection);
      window.removeEventListener("offline", updateConnection);
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !menuRoot.current?.contains(event.target))
        setMenuOpen(false);
    }
    document.addEventListener("pointerdown", dismissOutside);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
    };
  }, [menuOpen]);

  function closeAccess() {
    if (access?.code !== undefined) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    setAccess(undefined);
  }

  function navigate(section: AccountSection) {
    setMenuOpen(false);
    trigger.current?.focus();
    onNavigate?.(section);
  }

  async function signOut() {
    setSigningOut(true);
    setError("");
    try {
      await campaignRequest("/api/logout", {});
      setMenuOpen(false);
    } catch {
      setError("Could not sign out. Check your connection and try again.");
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <>
      <header className="app-header">
        <a className="brand" href="#top">
          <span className="brand-mark" aria-hidden="true">
            A
          </span>
          <span>
            <strong>Adventurer&apos;s Ledger</strong>
            {rulesLabel && <small>{rulesLabel}</small>}
          </span>
        </a>
        <div className="header-account">
          <span className="header-storage" title="Current sheet storage">
            {storage}
          </span>
          {account ? (
            <div
              className="account-menu"
              ref={menuRoot}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false);
              }}
              onKeyDown={(event) => {
                if (event.key !== "Escape" || !menuOpen) return;
                event.preventDefault();
                setMenuOpen(false);
                trigger.current?.focus();
              }}
            >
              <button
                className="button secondary account-menu-trigger"
                type="button"
                aria-label={`Account menu for ${account.name}`}
                aria-expanded={menuOpen}
                aria-controls={menuId}
                ref={trigger}
                onClick={() => {
                  setMenuOpen((open) => !open);
                }}
              >
                <span>{account.name}</span>
              </button>
              <nav
                id={menuId}
                className="account-menu-options"
                aria-label="Account menu"
                hidden={!menuOpen}
              >
                <button
                  type="button"
                  onClick={() => {
                    navigate("settings");
                  }}
                >
                  Settings
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigate("campaigns");
                  }}
                >
                  Campaigns
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setSecurity(true);
                  }}
                >
                  Account security
                </button>
                {account.admin > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      navigate("admin");
                    }}
                  >
                    Admin
                  </button>
                )}
                <button
                  className="account-sign-out"
                  type="button"
                  disabled={signingOut}
                  onClick={() => void signOut()}
                >
                  Sign out
                </button>
                {error && <p role="status">{error}</p>}
              </nav>
            </div>
          ) : (
            <button
              className="button primary"
              type="button"
              onClick={() => {
                setAccess({ mode: "login" });
              }}
            >
              Sign in
            </button>
          )}
        </div>
        {children}
      </header>
      {account && security && (
        <AccountSecurity
          key={account.id}
          account={account}
          close={() => {
            setSecurity(false);
          }}
        />
      )}
      {access && (
        <AccountAccess
          key={access.mode + (access.code ?? "")}
          initialMode={access.mode}
          code={access.code}
          available={accountAvailable !== false && online}
          onClose={closeAccess}
          onSuccess={() => {
            closeAccess();
            onSignedIn?.();
          }}
        />
      )}
    </>
  );
}
