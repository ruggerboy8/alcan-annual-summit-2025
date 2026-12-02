// Drafts may be incomplete. Delivery is guarded separately.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { unauthorized, verifyAdminToken } from "../_shared/admin-auth.ts";

const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
const schema = z.object({
  id: z.string().uuid().nullable().optional(),
  subject: z.string().max(1000), html: z.string().max(1000000),
  prompt: z.string().max(20000).nullable().optional(),
  preheader: z.string().max(2000).nullable().optional(),
  text_fallback: z.string().max(1000000).nullable().optional(),
  recipient_filter: z.enum(["all", "staff", "guests"]).default("all"),
});
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (!(await verifyAdminToken(req))) return unauthorized();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Invalid draft details. Check the subject, body, and audience." }, 400);
  const { id, ...content } = parsed.data;
  const row = { ...content, name: content.subject.trim() || "No subject yet" };
  if (id) {
    const { data: existing, error } = await supabase.from("email_campaigns").select("status, archived_at").eq("id", id).maybeSingle();
    if (error) return json({ error: error.message }, 500);
    if (!existing) return json({ error: "Draft not found." }, 404);
    if (existing.status === "sent" || existing.archived_at) return json({ error: "This email is locked. Duplicate it as a new draft to make changes." }, 400);
    const { data, error: updateError } = await supabase.from("email_campaigns").update(row).eq("id", id).eq("status", "draft").is("archived_at", null).select("*").maybeSingle();
    if (updateError) return json({ error: updateError.message }, 400);
    if (!data) return json({ error: "This draft is no longer editable." }, 409);
    return json({ campaign: data });
  }
  const { data, error } = await supabase.from("email_campaigns").insert({ ...row, status: "draft" }).select("*").single();
  if (error) return json({ error: error.message }, 500);
  return json({ campaign: data });
});
