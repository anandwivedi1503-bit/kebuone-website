"use client";

import {
  useEffect,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { Mic, Square } from "lucide-react";

import {
  digitFieldCap,
  digitFieldValue,
  isDigitInputField,
} from "@/lib/digitField";
import { COMING_THROUGH_OPTIONS } from "@/lib/partnerSegments";
import { useVoiceAssistant } from "../Assistant/useVoiceAssistant";

export const PREMIUM_FIELD =
  "h-14 w-full rounded-2xl border border-slate-200/90 bg-white/80 px-4 pr-12 text-[15px] text-slate-900 shadow-sm outline-none backdrop-blur transition placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:ring-4 focus:ring-emerald-600/10 disabled:bg-slate-100/80 disabled:text-slate-500";

export const PREMIUM_AREA =
  "min-h-28 w-full rounded-2xl border border-slate-200/90 bg-white/80 px-4 py-3 pr-12 text-[15px] text-slate-900 shadow-sm outline-none backdrop-blur transition placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:ring-4 focus:ring-emerald-600/10";

export const PREMIUM_SELECT =
  "h-14 w-full appearance-none rounded-2xl border border-slate-200/90 bg-white/80 px-4 text-[15px] text-slate-900 shadow-sm outline-none backdrop-blur transition focus:border-emerald-600 focus:bg-white focus:ring-4 focus:ring-emerald-600/10";

export const PREMIUM_BTN =
  "inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-700 via-emerald-600 to-teal-600 px-6 text-[15px] font-semibold text-white shadow-[0_14px_34px_rgba(16,115,71,0.22)] transition duration-200 hover:-translate-y-0.5 hover:shadow-[0_18px_42px_rgba(16,115,71,0.3)] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0";

export const PREMIUM_LABEL =
  "mb-2 block text-[11px] font-semibold uppercase tracking-[0.16em] text-[#6B736E]";

export function FieldMic({
  onText,
  disabled,
  label,
}: {
  onText: (text: string) => void;
  disabled?: boolean;
  label?: string;
}) {
  const voice = useVoiceAssistant();
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 7000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  if (disabled) return null;

  return (
    <>
    <button
      type="button"
      aria-label={label ? `Speak ${label}` : "Speak to fill this field"}
      aria-pressed={voice.listening}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setNotice("");
        if (!voice.supported) {
          setNotice("Microphone input is unavailable in this browser. Use a supported browser over HTTPS or type the field.");
          return;
        }
        if (voice.listening) {
          voice.stop();
          return;
        }
        const browserLanguage = (navigator.language || "en-IN").split("-")[0].toLowerCase();
        const language = ["en", "hi", "ta", "te", "mr", "bn", "gu", "kn", "ml", "pa", "ur"].includes(browserLanguage)
          ? browserLanguage : "en";
        void voice.listen(
          (text) => { onText(text); setNotice("Voice input added. Please review it."); },
          language,
          (message) => setNotice(message),
          true,
          18000
        );
      }}
      className={`absolute right-2.5 top-1/2 z-10 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full transition ${
        voice.listening ? "bg-[#1C1917] text-white" : "text-[#1F6B4A] hover:bg-[#E8F3EC]"
      }`}
    >
      {voice.listening ? <Square size={12} fill="currentColor" /> : <Mic size={16} />}
    </button>
    {voice.listening || notice ? (
      <span role="status" className="absolute right-0 top-full z-30 mt-1 max-w-full rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white shadow-lg">
        {voice.listening ? "Listening… tap again to finish." : notice}
      </span>
    ) : null}
    </>
  );
}

export function MicSlot({
  children,
  onText,
  label,
  disabled,
}: {
  children: ReactNode;
  onText: (text: string) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <span className="relative block">
      {children}
      <FieldMic label={label} onText={onText} disabled={disabled} />
    </span>
  );
}

export function VoiceField({
  label,
  value,
  onChange,
  className = "",
  inputClassName = PREMIUM_FIELD,
  mic = true,
  leading,
  numeric,
  maxDigits,
  ...props
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
  inputClassName?: string;
  mic?: boolean;
  leading?: ReactNode;
  numeric?: boolean;
  maxDigits?: number;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "className">) {
  const digitCap = digitFieldCap({
    numeric,
    type: typeof props.type === "string" ? props.type : undefined,
    maxDigits,
  });
  const apply = (text: string) =>
    onChange(
      isDigitInputField({
        numeric,
        type: typeof props.type === "string" ? props.type : undefined,
        inputMode: typeof props.inputMode === "string" ? props.inputMode : undefined,
      })
        ? digitFieldValue(text, digitCap)
        : text
    );

  return (
    <label className={`block ${className}`}>
      <span className={PREMIUM_LABEL}>{label}</span>
      <span className="relative block">
        {leading ? (
          <span className="pointer-events-none absolute left-4 top-1/2 z-[1] flex -translate-y-1/2 items-center gap-1.5 text-[13px] font-medium text-[#5C635E]">
            {leading}
          </span>
        ) : null}
        <input
          {...props}
          value={value}
          maxLength={props.maxLength ?? digitCap}
          onChange={(event) => apply(event.target.value)}
          className={`${inputClassName} ${leading ? "pl-[4.6rem]" : ""}`}
        />
        {mic ? (
          <FieldMic
            label={label}
            disabled={props.disabled || props.readOnly}
            onText={apply}
          />
        ) : null}
      </span>
    </label>
  );
}

export function VoiceArea({
  label,
  value,
  onChange,
  className = "",
  ...props
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
} & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange" | "className">) {
  return (
    <label className={`block ${className}`}>
      <span className={PREMIUM_LABEL}>{label}</span>
      <span className="relative block">
        <textarea
          {...props}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={PREMIUM_AREA}
        />
        <FieldMic label={label} onText={onChange} />
      </span>
    </label>
  );
}

export function VoiceSelect({
  label,
  className = "",
  children,
  ...props
}: {
  label: string;
  className?: string;
} & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <label className={`block ${className}`}>
      <span className={PREMIUM_LABEL}>{label}</span>
      <select {...props} className={PREMIUM_SELECT}>
        {children}
      </select>
    </label>
  );
}

export function SpeakAllButton({
  onParsed,
}: {
  onParsed: (parts: { name?: string; phone?: string; email?: string; rest?: string }) => void;
}) {
  const voice = useVoiceAssistant();

  return (
    <button
      type="button"
      onClick={() =>
        void voice.listen((text) => {
          const phone = text.match(/[6-9]\d{9}/)?.[0];
          const emailMatch = text
            .toLowerCase()
            .replace(/\s+at\s+/g, "@")
            .replace(/\s+dot\s+/g, ".")
            .match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/);
          let rest = text;
          if (phone) rest = rest.replace(phone, " ");
          if (emailMatch) {
            rest = rest.replace(
              new RegExp(emailMatch[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"),
              " "
            );
          }
          const name = rest.replace(/[,.]+/g, " ").replace(/\s+/g, " ").trim();
          onParsed({
            name: name || undefined,
            phone,
            email: emailMatch?.[0],
            rest: text,
          });
        }, "hi", undefined, true, 18000)
      }
      className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-[#EAF7EF] px-4 text-[13px] font-medium text-[#146C3A]"
    >
      <Mic size={15} />
      Speak name, mobile and email in one go
    </button>
  );
}

export function ComingThroughChips({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <p className={PREMIUM_LABEL}>Coming through</p>
      <div className="flex flex-wrap gap-2">
        {COMING_THROUGH_OPTIONS.map((option) => {
          const on = value === option;
          return (
            <button
              key={option}
              type="button"
              onClick={() => onChange(option)}
              className={`min-h-11 rounded-full px-4 text-[13px] font-medium transition ${
                on
                  ? "bg-[#1C1917] text-white"
                  : "border border-[#E6EBE7] bg-white text-[#3F4A44] hover:border-[#1F6B4A]/40"
              }`}
            >
              {option}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Per-field mics replaced the dock. Kept so leftover imports do not crash. */
export default function FormVoiceDock() {
  return null;
}
