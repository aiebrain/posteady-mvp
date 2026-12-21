import { clsx } from "clsx";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";

export function Button({
  variant = "primary",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger" }) {
  return <button className={clsx("btn", `btn-${variant}`, className)} {...props} />;
}

export function TextInput({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={clsx("field block", className)} {...props} />;
}

export function TextArea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={clsx("field block min-h-40 resize-y", className)} {...props} />;
}

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "good" | "warn" | "bad" }) {
  const tones = {
    neutral: "bg-[#f3eee4] text-[#5c564c]",
    good: "bg-[#e5f6ee] text-[#0c6b4d]",
    warn: "bg-[#fff1d6] text-[#8a5a00]",
    bad: "bg-[#fde8e4] text-[#9f2d20]",
  };
  return <span className={clsx("badge", tones[tone])}>{children}</span>;
}
