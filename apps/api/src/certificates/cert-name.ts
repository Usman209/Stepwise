/** A12: full name only with consent; otherwise first name + last initial ("Ayesha K."). */
export function certificateName(displayName: string, consent: boolean): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (consent || parts.length < 2) return parts.join(' ');
  const last = parts[parts.length - 1];
  return `${parts[0]} ${[...last][0].toUpperCase()}.`;
}
