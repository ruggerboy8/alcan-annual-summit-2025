import { assertEquals, assertNotEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { campaignContentError, campaignHash, campaignSendError, visibleEmailText } from "../functions/_shared/campaign-safety.ts";

const content = {
  subject: "The Summit — email safety verification",
  html: "<p>This is a single test of The Summit email safeguards. No attendee broadcast will be sent.</p>",
  preheader: "Email safeguard test", text_fallback: "Single test only.", recipient_filter: "all",
};

Deno.test("unfinished drafts cannot broadcast with an empty subject", () => {
  assertEquals(campaignContentError({ ...content, subject: "  " }), "Add a subject before sending this email.");
});
Deno.test("Untitled draft subject is blocked in any case", () => {
  for (const subject of ["Untitled draft", "UNTITLED DRAFT", " untitled Draft "]) {
    assertStringIncludes(campaignContentError({ ...content, subject }) ?? "", "placeholder subject");
  }
});
Deno.test("TEST-prefixed subjects cannot broadcast", () => {
  assertStringIncludes(campaignContentError({ ...content, subject: "[test] The Summit" }) ?? "", "Remove [TEST]");
});
Deno.test("empty bodies cannot broadcast", () => {
  assertEquals(campaignContentError({ ...content, html: " " }), "Add an email body before sending.");
});
Deno.test("legacy placeholder body cannot broadcast even with a real subject", () => {
  assertStringIncludes(campaignContentError({ ...content, html: "<p>Start by writing your AI prompt below, or edit this HTML directly.</p>" }) ?? "", "placeholder body");
});
Deno.test("minimum body text is exactly 40 visible characters, not HTML or styles", () => {
  assertStringIncludes(campaignContentError({ ...content, html: `<style>${"x".repeat(100)}</style><p>${"x".repeat(39)}</p>` }) ?? "", "40 characters");
  assertEquals(campaignContentError({ ...content, html: `<p>${"x".repeat(40)}</p>` }), null);
  assertEquals(visibleEmailText("<!-- invisible --><head><title>not body</title></head><p>&nbsp;</p>"), "");
});
Deno.test("a valid email remains locked until a successful test of that version", async () => {
  assertEquals(await campaignSendError(content), "Send yourself a test of this version first.");
  const hash = await campaignHash(content);
  assertEquals(await campaignSendError({ ...content, last_test_hash: hash }), "Send yourself a test of this version first.");
  assertEquals(await campaignSendError({ ...content, last_test_hash: hash, last_test_at: "2026-12-02T19:22:00Z" }), null);
});
Deno.test("editing one word re-locks a tested email", async () => {
  const tested = { ...content, last_test_hash: await campaignHash(content), last_test_at: "2026-12-02T19:22:00Z" };
  assertEquals(await campaignSendError({ ...tested, html: content.html.replace("single", "updated") }), "Send yourself a test of this version first.");
});
Deno.test("subject, preheader, text fallback and audience changes all require another test", async () => {
  const hash = await campaignHash(content);
  for (const edited of [{ ...content, subject: "Updated subject" }, { ...content, preheader: "Updated preview" }, { ...content, text_fallback: "Updated text" }, { ...content, recipient_filter: "guests" }]) {
    assertNotEquals(await campaignHash(edited), hash);
    assertEquals(await campaignSendError({ ...edited, last_test_hash: hash, last_test_at: "2026-12-02T19:22:00Z" }), "Send yourself a test of this version first.");
  }
});
Deno.test("hash uses unambiguous field boundaries and normalizes nullable optional fields", async () => {
  assertNotEquals(await campaignHash({ ...content, subject: "ab", html: "c" }), await campaignHash({ ...content, subject: "a", html: "bc" }));
  assertEquals(await campaignHash({ ...content, preheader: null, text_fallback: null }), await campaignHash({ ...content, preheader: "", text_fallback: "" }));
});