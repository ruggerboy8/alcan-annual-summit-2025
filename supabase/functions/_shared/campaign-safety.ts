export interface CampaignContent {
  subject: string;
  html: string;
  preheader?: string | null;
  text_fallback?: string | null;
  recipient_filter?: string;
}

// Includes all delivery fields, not just subject/body, so every email edit needs a new test.
export async function campaignHash(c: CampaignContent): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify([
    c.subject, c.html, c.preheader ?? "", c.text_fallback ?? "", c.recipient_filter ?? "all",
  ]));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function visibleEmailText(html: string): string {
  return html.replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(style|script|head)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:nbsp|#160|#xA0);/gi, " ")
    .replace(/&#(?:x[0-9a-f]+|\d+);|&\w+;/gi, "x")
    .replace(/\s+/g, " ").trim();
}

export function campaignContentError(c: CampaignContent): string | null {
  const subject = c.subject.trim();
  if (!subject) return "Add a subject before sending this email.";
  if (subject.toLowerCase() === "untitled draft") return "This email still has the placeholder subject. Change it before sending.";
  if (/^\[test\]/i.test(subject)) return "Remove [TEST] from the subject before sending a broadcast.";
  if (!c.html.trim()) return "Add an email body before sending.";
  if (/start by writing your ai prompt/i.test(c.html)) return "This email still contains the placeholder body. Replace it before sending.";
  if (visibleEmailText(c.html).length < 40) return "The email body needs at least 40 characters of visible text before sending.";
  return null;
}

export async function campaignSendError(c: CampaignContent & { last_test_hash?: string | null; last_test_at?: string | null }): Promise<string | null> {
  return campaignContentError(c) ??
    (!c.last_test_at || c.last_test_hash !== await campaignHash(c)
      ? "Send yourself a test of this version first." : null);
}