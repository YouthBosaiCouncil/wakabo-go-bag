"use client";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import {
  ArrowLeft,
  Check,
  Grid3X3,
  House,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Settings,
  Sun,
  X,
} from "lucide-react";
import { Button, Confirm, useHydrated } from "./ui";

const links = [
  { path: "/", icon: House, label: "公開ワーク" },
  { path: "/join", icon: Grid3X3, label: "コードで参加" },
  { path: "/admin", icon: Settings, label: "管理者" },
] as const;
type Destination = (typeof links)[number];
const DraftContext = createContext<((dirty: boolean) => void) | null>(null);

// Ask before discarding an unfinished bag. Do not persist private choices
// on a shared device to implement this warning.
export function useDraftWarning(dirty: boolean) {
  const setDirty = useContext(DraftContext);
  useEffect(() => {
    if (!dirty) return;
    setDirty?.(true);
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => {
      setDirty?.(false);
      window.removeEventListener("beforeunload", warn);
    };
  }, [dirty, setDirty]);
}

const modes = [
  { value: "light", label: "ライト", icon: Sun },
  { value: "dark", label: "ダーク", icon: Moon },
  { value: "system", label: "端末に合わせる", icon: Monitor },
];

export default function AppShell({
  children,
  onLogout,
}: {
  children: ReactNode;
  onLogout?: () => void;
}) {
  const path = usePathname();
  const router = useRouter();
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState<Destination | null>(null);
  const { theme, setTheme } = useTheme();
  const hydrated = useHydrated();
  const [panel, setPanel] = useState<"theme" | "nav" | null>(null);
  const tools = useRef<HTMLDivElement>(null);
  const themeButton = useRef<HTMLButtonElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const toggle = (name: "theme" | "nav") => setPanel(panel === name ? null : name);
  useEffect(() => {
    if (!panel) return;
    function dismiss(event: Event) {
      if (!tools.current?.contains(event.target as Node)) setPanel(null);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setPanel(null);
        (panel === "nav" ? menuButton : themeButton).current?.focus();
      }
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [panel]);

  function navigate(destination: Destination) {
    return (event: { preventDefault: () => void }) => {
      if (dirty && path !== destination.path) {
        event.preventDefault();
        if (panel === "nav") menuButton.current?.focus();
        setLeaving(destination);
      }
      setPanel(null);
    };
  }
  const nav = links.map((destination) => {
    const { path: href, label, icon: Icon } = destination;
    const current = path === href || (href === "/admin" && path.startsWith("/admin/"));
    return (
      <Link
        key={href}
        href={href}
        aria-current={current ? "page" : undefined}
        prefetch={false}
        onNavigate={navigate(destination)}
      >
        <Icon size={19} strokeWidth={2.3} />
        {label}
      </Link>
    );
  });
  const logout = onLogout && (
    <Button variant="ghost" onClick={onLogout}>
      <LogOut size={18} />
      ログアウト
    </Button>
  );

  return (
    <>
      <a className="skip-link" href="#main">
        本文に移動
      </a>
      <header className="site-header">
        <div className="wrap header-inner">
          <Link className="brand" href="/" prefetch={false} onNavigate={navigate(links[0])}>
            <picture>
              <img
                src="/art/small/backpack.webp"
                width={40}
                height={40}
                alt=""
                loading="eager"
                decoding="async"
              />
            </picture>
            <span>
              防災
              <wbr />
              もちだし
              <wbr />
              バッグ
            </span>
          </Link>
          <nav className="desktop-nav" aria-label="メインメニュー">
            {nav}
          </nav>
          <div ref={tools} className="header-tools">
            <Button
              ref={themeButton}
              size="icon"
              variant="ghost"
              aria-label="テーマ切り替え"
              aria-expanded={panel === "theme"}
              aria-controls={panel === "theme" ? "theme-options" : undefined}
              disabled={!hydrated}
              onClick={() => toggle("theme")}
            >
              <Moon size={22} className="moon" />
              <Sun size={22} className="sun" />
            </Button>
            {panel === "theme" && (
              <div id="theme-options" className="popover theme-options">
                {modes.map(({ value, label, icon: Icon }) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={theme === value}
                    onClick={() => {
                      setTheme(value);
                      setPanel(null);
                      themeButton.current?.focus();
                    }}
                  >
                    <Icon size={18} />
                    {label}
                    {theme === value && <Check size={16} />}
                  </button>
                ))}
              </div>
            )}
            <div className="desktop-logout">{logout}</div>
            <Button
              ref={menuButton}
              size="icon"
              variant="ghost"
              className="menu-toggle"
              aria-label="メインメニュー"
              aria-expanded={panel === "nav"}
              aria-controls={panel === "nav" ? "mobile-nav" : undefined}
              onClick={() => toggle("nav")}
            >
              {panel === "nav" ? <X size={25} /> : <Menu size={25} />}
            </Button>
            {panel === "nav" && (
              <nav id="mobile-nav" className="popover mobile-nav" aria-label="メインメニュー">
                {nav}
                {logout}
              </nav>
            )}
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="wrap main">
        <DraftContext value={setDirty}>{children}</DraftContext>
        {leaving && (
          <Confirm
            title="選択を破棄して移動しますか？"
            label="移動する"
            danger
            onCancel={() => setLeaving(null)}
            onConfirm={() => {
              setLeaving(null);
              router.push(leaving.path);
            }}
          >
            「{leaving.label}」へ移動すると、今のバッグの中身は失われます。
          </Confirm>
        )}
      </main>
    </>
  );
}

export function EntryPanel({ children }: { children: ReactNode }) {
  return (
    <div className="entry-wrap">
      <section className="surface entry-panel">
        <div className="entry-picture" aria-hidden="true" />
        <div className="entry-content">
          {children}
          <Link className="back-link" href="/" prefetch={false}>
            <ArrowLeft size={16} />
            公開ワークに戻る
          </Link>
        </div>
      </section>
    </div>
  );
}
