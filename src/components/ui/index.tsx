"use client";
import {
  useEffect,
  useRef,
  useSyncExternalStore,
  type ComponentProps,
  type ReactNode,
} from "react";
import { AlertCircle, CheckCircle2, LoaderCircle, X } from "lucide-react";
import type { NotificationType } from "@/types";
export { Modal, Confirm } from "./modal";
export { ItemArt, ItemDetails } from "./item";

const noSubscription = () => () => {};
export function useHydrated() {
  return useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
}

type ButtonProps = ComponentProps<"button"> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "lg" | "icon";
};
export function Button({
  type = "button",
  variant = "primary",
  size,
  className = "",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={["btn", "btn-" + variant, size && "btn-" + size, className]
        .filter(Boolean)
        .join(" ")}
      {...props}
    />
  );
}

export function Title({ children, focus = false }: { children: ReactNode; focus?: boolean }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) {
      window.scrollTo({ top: 0, behavior: "instant" });
      ref.current?.focus({ preventScroll: true });
    }
  }, [focus]);
  return (
    <h1 className="page-title" tabIndex={-1} ref={ref}>
      {children}
      <svg
        className="burst"
        aria-hidden="true"
        viewBox="0 0 38 38"
        fill="none"
        stroke="currentColor"
        strokeWidth="5.8"
        strokeLinecap="round"
      >
        <path d="M5 15 12 3M13 23l15-10M18 32l15-2" />
      </svg>
    </h1>
  );
}

export function Loading({ children }: { children: ReactNode }) {
  return (
    <output className="loading">
      <LoaderCircle className="spinner" size={22} />
      {children}
    </output>
  );
}

export function Problem({
  children,
  retry,
  reveal = false,
}: {
  children: ReactNode;
  retry?: () => void;
  reveal?: boolean;
}) {
  const alert = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reveal) alert.current?.scrollIntoView({ block: "nearest" });
  }, [children, reveal]);
  return (
    <div ref={alert} role="alert" className="problem">
      <AlertCircle size={20} />
      <span>{children}</span>
      {retry && (
        <Button variant="secondary" size="sm" onClick={retry}>
          再試行
        </Button>
      )}
    </div>
  );
}

export function Notification({
  type,
  message,
  onClose,
}: NonNullable<NotificationType> & { onClose: () => void }) {
  useEffect(() => {
    if (type === "error") return;
    const timer = setTimeout(onClose, 4500);
    return () => clearTimeout(timer);
  }, [message, onClose, type]);
  return (
    <div className={"notice " + type}>
      {type === "error" ? <AlertCircle size={21} /> : <CheckCircle2 size={21} />}
      {type === "error" ? <span role="alert">{message}</span> : <output>{message}</output>}
      <Button variant="ghost" size="icon" aria-label="通知を閉じる" onClick={onClose}>
        <X size={18} />
      </Button>
    </div>
  );
}
