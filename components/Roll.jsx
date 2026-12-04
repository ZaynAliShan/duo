"use client";

/** A number that settles into place. Every character has its final width from the first frame (equal-width digits,
 *  one line), so nothing around it ever moves; each one only rises and fades in, a beat after the one before. When the
 *  value changes, only the characters that changed do it again. Still under "reduce motion" (see .roll in the CSS). */
export default function Roll({ text, className = "" }) {
  const chars = [...String(text ?? "")];
  return (
    <span className={"roll " + className} role="img" aria-label={String(text ?? "")}>
      {chars.map((ch, i) => <span key={i + ":" + ch} aria-hidden="true" style={{ animationDelay: i * 35 + "ms" }}>{ch === " " ? " " : ch}</span>)}
    </span>
  );
}
