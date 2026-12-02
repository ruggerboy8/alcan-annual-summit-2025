import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ImagePlus, Info, Loader2, Save, Send, Sparkles, Trash2, Wand2, FilePlus, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAdminApi } from "@/lib/admin-api";
import EmailEditor, { renderPreview } from "./EmailEditor";
import { campaignHash, campaignContentError } from "../../../supabase/functions/_shared/campaign-safety";

interface Props {
  token: string;
}

type Filter = "all" | "staff" | "guests";

interface CampaignRow {
  id: string;
  name: string;
  subject: string;
  status: "draft" | "sent";
  recipient_filter: Filter;
  recipient_count: number | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
}

interface CampaignFull extends CampaignRow {
  prompt: string | null;
  preheader: string | null;
  html: string;
  text_fallback: string | null;
  last_test_hash: string | null;
  last_test_at: string | null;
}

const FILTER_LABEL: Record<Filter, string> = {
  all: "All Registrants",
  staff: "Alcan Team Only",
  guests: "Outside Guests Only",
};

export default function ComposeAndSendTab({ token }: Props) {
  const api = useAdminApi(token);

  // List
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [listLoading, setListLoading] = useState(true);

  // Audience counts (for the selector)
  const [counts, setCounts] = useState<Record<Filter, number | null>>({
    all: null,
    staff: null,
    guests: null,
  });

  // Editor state
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [lastTestHash, setLastTestHash] = useState<string | null>(null);
  const [sentRecord, setSentRecord] = useState<CampaignRow | null>(null);
  const [confirmCount, setConfirmCount] = useState("");
  const [currentHash, setCurrentHash] = useState<{ fingerprint: string; hash: string } | null>(null);
  const [prompt, setPrompt] = useState("");
  const [recipientFilter, setRecipientFilter] = useState<Filter>("all");
  const [subject, setSubject] = useState("");
  const [preheader, setPreheader] = useState("");
  const [html, setHtml] = useState("");
  const [textFallback, setTextFallback] = useState("");
  const [composerCollapsed, setComposerCollapsed] = useState(false);
  const [editorResetKey, setEditorResetKey] = useState(0);
  const [hasContent, setHasContent] = useState(false);

  // Uploaded image assets (URLs are passed to the AI and recipients fetch them via public bucket)
  interface Asset { url: string; name: string; size: number; }
  const [assets, setAssets] = useState<Asset[]>([]);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [sendModalOpen, setSendModalOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [testEmail, setTestEmail] = useState("");
  const [testing, setTesting] = useState(false);

  const [dryRun, setDryRun] = useState<{ count: number; preview: { name: string; email: string }[] } | null>(null);
  const [dryRunLoading, setDryRunLoading] = useState(false);
  const [sendProgress, setSendProgress] = useState<{ sent: number; total: number } | null>(null);

  const content = { subject, html, preheader, text_fallback: textFallback, recipient_filter: recipientFilter };
  const fingerprint = JSON.stringify(content);
  const fingerprintRef = useRef(fingerprint);
  fingerprintRef.current = fingerprint;
  const contentError = campaignContentError(content);
  const tested = !!lastTestHash && currentHash?.fingerprint === fingerprint && currentHash.hash === lastTestHash;
  const busy = saving || sending || testing || generating;
  const locked = !!sentRecord;
  const canSend = tested && !contentError && !locked;

  useEffect(() => {
    let cancelled = false;
    campaignHash(content).then((hash) => { if (!cancelled) setCurrentHash({ fingerprint, hash }); });
    return () => { cancelled = true; };
    // The fingerprint covers every delivery field.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fingerprint]);

  useEffect(() => {
    setSendModalOpen(false);
    setConfirmCount("");
  }, [fingerprint, prompt, assets, campaignId]);

  const loadList = async () => {
    setListLoading(true);
    try {
      const data = await api("/admin-campaigns-list");
      setCampaigns(data.campaigns ?? []);
    } catch (err: any) {
      toast.error(err.message ?? "Failed to load campaigns");
    } finally {
      setListLoading(false);
    }
  };

  const loadCounts = async () => {
    const filters: Filter[] = ["all", "staff", "guests"];
    await Promise.all(filters.map(async (f) => {
      try {
        const data = await api("/admin-send-broadcast", {
          method: "POST",
          body: { recipientFilter: f, dryRun: true },
        });
        setCounts((prev) => ({ ...prev, [f]: data.count ?? 0 }));
      } catch {
        setCounts((prev) => ({ ...prev, [f]: null }));
      }
    }));
  };

  useEffect(() => {
    loadList();
    loadCounts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  const startNew = async (duplicate = false) => {
    setSaving(true);
    try {
      const data = await api("/admin-campaign-save", {
        method: "POST",
        body: {
          id: null, prompt: duplicate ? prompt || null : null,
          subject: duplicate ? subject : "", preheader: duplicate ? preheader || null : null,
          html: duplicate ? html : "", text_fallback: duplicate ? textFallback || null : null,
          recipient_filter: duplicate ? recipientFilter : "all",
        },
      });
      const c = data.campaign;
      setCampaignId(c.id);
      setPrompt(c.prompt ?? "");
      setRecipientFilter(c.recipient_filter);
      setSubject(c.subject);
      setPreheader(c.preheader ?? "");
      setHtml(c.html);
      setTextFallback(c.text_fallback ?? "");
      setLastTestHash(null);
      setSentRecord(null);
      setAssets([]);
      setHasContent(true);
      setComposerCollapsed(duplicate);
      setEditorResetKey((k) => k + 1);
      await loadList();
      requestAnimationFrame(() => document.getElementById("ai-composer-anchor")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (err: any) {
      toast.error(err.message ?? "Failed to create draft");
    } finally {
      setSaving(false);
    }
  };

  const deleteCampaign = async (id: string, status: string) => {
    if (status === "sent") {
      toast.error("Sent emails can't be deleted — they're a permanent record.");
      return;
    }
    if (!confirm("Delete this draft? This can't be undone.")) return;
    setDeletingId(id);
    try {
      await api("/admin-campaign-delete", { method: "POST", body: { id } });
      toast.success("Draft deleted.");
      if (campaignId === id) { setCampaignId(null); setHasContent(false); setSubject(""); setHtml(""); setLastTestHash(null); }
      loadList();
    } catch (err: any) {
      toast.error(err.message ?? "Delete failed");
    } finally {
      setDeletingId(null);
    }
  };

  const uploadAsset = async (file: File) => {
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      // useAdminApi expects JSON body; do a manual fetch with token here
      const url = `${(import.meta as any).env.VITE_SUPABASE_URL}/functions/v1/admin-upload-email-asset`;
      const res = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "Upload failed");
      setAssets((prev) => [...prev, { url: data.url, name: data.name, size: data.size }]);
      toast.success(`Uploaded ${data.name}`);
    } catch (err: any) {
      toast.error(err.message ?? "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const removeAsset = (url: string) => {
    setAssets((prev) => prev.filter((a) => a.url !== url));
  };

  const openCampaign = async (id: string) => {
    try {
      const data = await api("/admin-campaign-get", { query: { id } });
      const c: CampaignFull = data.campaign;
      setCampaignId(c.id);
      setLastTestHash(c.last_test_hash ?? null);
      setSentRecord(c.status === "sent" ? c : null);
      setPrompt(c.prompt ?? "");
      setRecipientFilter(c.recipient_filter);
      setSubject(c.subject);
      setPreheader(c.preheader ?? "");
      setHtml(c.html);
      setTextFallback(c.text_fallback ?? "");
      setHasContent(true);
      setComposerCollapsed(true);
      setEditorResetKey((k) => k + 1);
      // Scroll to editor
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err: any) {
      toast.error(err.message ?? "Failed to open campaign");
    }
  };

  const generate = async () => {
    if (!prompt.trim()) {
      toast.error("Tell the AI what the email should say first.");
      return;
    }
    setGenerating(true);
    try {
      const data = await api("/admin-generate-email", {
        method: "POST",
        body: {
          prompt,
          recipientType: recipientFilter,
          assetUrls: assets.map((a) => a.url),
        },
      });
      setSubject(data.subject ?? "");
      setPreheader(data.preheader ?? "");
      setHtml(data.html ?? "");
      setTextFallback(data.text_fallback ?? "");
      setHasContent(true);
      setComposerCollapsed(true);
      setEditorResetKey((k) => k + 1);
      toast.success("Email drafted — review and edit below.");
    } catch (err: any) {
      toast.error(err.message ?? "AI generation failed");
    } finally {
      setGenerating(false);
    }
  };

  const saveDraft = async (quiet = false): Promise<CampaignFull | null> => {
    if (locked) return null;
    const savingFingerprint = fingerprint;
    setSaving(true);
    try {
      const data = await api("/admin-campaign-save", {
        method: "POST",
        body: { id: campaignId, prompt: prompt || null, ...content,
          preheader: preheader || null, text_fallback: textFallback || null },
      });
      setCampaignId(data.campaign.id);
      setLastTestHash(data.campaign.last_test_hash ?? null);
      if (fingerprintRef.current !== savingFingerprint) {
        toast.error("The email changed while saving. Save the new version before continuing.");
        return null;
      }
      if (!quiet) toast.success("Draft saved.");
      void loadList();
      return data.campaign;
    } catch (err: any) {
      toast.error(err.message ?? "Save failed");
      return null;
    } finally { setSaving(false); }
  };

  const sendTest = async () => {
    if (contentError) { toast.error(contentError); return; }
    const testingFingerprint = fingerprint;
    setTesting(true);
    try {
      const saved = await saveDraft(true);
      if (!saved) return;
      const expectedHash = await campaignHash(saved);
      const data = await api("/admin-email-send-test", {
        method: "POST",
        body: { campaignId: saved.id, recipientEmail: testEmail.trim(), expectedHash },
      });
      if (fingerprintRef.current === testingFingerprint) setLastTestHash(data.last_test_hash);
      toast.success(`Test sent to ${testEmail.trim()}.`);
    } catch (err: any) { toast.error(err.message ?? "Test send failed"); }
    finally { setTesting(false); }
  };

  const openSendModal = async () => {
    if (!canSend || busy) return;
    const reviewedFingerprint = fingerprint;
    // Always save exactly the visible editor before showing confirmation.
    const saved = await saveDraft(true);
    if (!saved || saved.last_test_hash !== await campaignHash(saved)) return;
    setDryRun(null);
    setDryRunLoading(true);
    try {
      const data = await api("/admin-send-broadcast", {
        method: "POST", body: { recipientFilter: saved.recipient_filter, dryRun: true },
      });
      if (fingerprintRef.current !== reviewedFingerprint) return;
      setDryRun({ count: data.count ?? 0, preview: data.preview ?? [] });
      setConfirmCount("");
      setSendModalOpen(true);
    } catch (err: any) { toast.error(err.message ?? "Failed to count recipients"); }
    finally { setDryRunLoading(false); }
  };

  const confirmSend = async () => {
    if (!campaignId || !canSend || !dryRun || confirmCount !== String(dryRun.count) || sending) return;
    setSending(true);
    setSendProgress({ sent: 0, total: dryRun?.count ?? 0 });

    // The server sends in bounded batches so a large list cannot exceed the
    // edge function's wall-clock limit, and returns `done` when nobody is left.
    // Each recipient is claimed in the database before it is mailed, so if this
    // loop is interrupted — a closed laptop, a dropped connection — resuming
    // picks up where it stopped rather than mailing anyone twice.
    let sent = 0;
    let failed = 0;
    let rounds = 0;
    const allFailures: Array<{ email: string; error: string }> = [];

    try {
      for (;;) {
        rounds++;
        if (rounds > 200) throw new Error("Send did not finish; please re-open and resume.");

        const data = await api("/admin-send-broadcast", {
          method: "POST",
          body: { campaignId, recipientFilter, dryRun: false, expectedHash: lastTestHash },
        });

        sent += data.sent ?? 0;
        failed += data.failed ?? 0;
        if (Array.isArray(data.failures)) allFailures.push(...data.failures);
        setSendProgress({ sent, total: data.total ?? dryRun?.count ?? sent });

        if (data.done) break;
        // Nothing processed but not done would spin forever.
        if ((data.processed ?? 0) === 0) {
          throw new Error("Send stalled with recipients remaining. Re-open to resume.");
        }
      }

      if (failed > 0) {
        toast.warning(
          `Sent to ${sent} ${sent === 1 ? "person" : "people"}. ${failed} ${failed === 1 ? "address" : "addresses"} failed.`,
        );
        console.warn("Broadcast failures:", allFailures);
      } else {
        toast.success(`Email sent to ${sent} ${sent === 1 ? "person" : "people"}.`);
      }

      setSendModalOpen(false);
      loadList();
      // Keep the exact sent email visible; never silently replace the editor.
      setSentRecord({ id: campaignId, subject, name: subject, status: "sent", recipient_filter: recipientFilter,
        recipient_count: sent, sent_at: new Date().toISOString(), created_at: "", updated_at: "" });
      const result = await api("/admin-campaign-get", { query: { id: campaignId } });
      setSentRecord(result.campaign);
    } catch (err: any) {
      toast.error(
        `${err.message ?? "Send failed"}${sent ? ` (${sent} already sent — resuming will not duplicate them)` : ""}`,
      );
      loadList();
    } finally {
      setSending(false);
      setSendProgress(null);
    }
  };

  const audienceCount = counts[recipientFilter];

  return (
    <div className="space-y-6">
      {/* Previous campaigns */}
      <div className="rounded-lg border border-border bg-card shadow-sm">
        <div className="flex items-center justify-between p-4 border-b border-border">
          <h2 className="font-semibold text-base">Previous emails</h2>
          <Button onClick={() => startNew()} size="sm" variant="outline" disabled={busy}>
            {saving && !campaignId ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : (
              <FilePlus className="mr-1.5 h-4 w-4" />
            )}
            New Email
          </Button>
        </div>
        {listLoading ? (
          <div className="py-10 text-center text-muted-foreground text-sm">
            <Loader2 className="inline mr-1.5 h-4 w-4 animate-spin" /> Loading…
          </div>
        ) : campaigns.length === 0 ? (
          <div className="py-10 text-center text-muted-foreground text-sm">
            No emails yet. Click "New Email" to compose your first.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground bg-muted/40">
                <tr>
                  <th className="px-4 py-2 font-medium">Subject</th>
                  <th className="px-4 py-2 font-medium">Recipients</th>
                  <th className="px-4 py-2 font-medium">Sent / Updated</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                  <th className="px-4 py-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {campaigns.map((c) => (
                  <tr key={c.id} className="hover:bg-muted/30">
                    <td className="px-4 py-2.5">
                      <div className="font-medium break-words">{c.subject || "No subject yet"}</div>
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">
                      {FILTER_LABEL[c.recipient_filter]}
                      {c.recipient_count != null && (
                        <span className="ml-1">({c.recipient_count})</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">
                      {c.sent_at
                        ? new Date(c.sent_at).toLocaleString()
                        : new Date(c.updated_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge
                        variant="outline"
                        className={
                          c.status === "sent"
                            ? "bg-success/10 text-success border-success/20"
                            : "bg-muted text-muted-foreground border-border"
                        }
                      >
                        {c.status === "sent" ? "Sent" : "Draft"}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => openCampaign(c.id)}>
                          {c.status === "sent" ? "View" : "Edit"}
                        </Button>
                        {c.status === "draft" && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => deleteCampaign(c.id, c.status)}
                            disabled={busy || deletingId === c.id}
                            className="text-destructive hover:text-destructive hover:bg-destructive/10"
                            aria-label="Delete draft"
                          >
                            {deletingId === c.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Trash2 className="h-4 w-4" />
                            )}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {sentRecord && (
        <div className="rounded-md border border-success/30 bg-success/10 p-4 space-y-3 text-success" role="status">
          <div className="font-semibold">Sent to {sentRecord.recipient_count ?? 0} people at {sentRecord.sent_at ? new Date(sentRecord.sent_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "—"}. This email is locked.</div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={busy} onClick={() => startNew(true)}>Duplicate as new draft</Button>
            <Button variant="outline" disabled={busy} onClick={() => startNew()}>New blank draft</Button>
          </div>
        </div>
      )}
      {/* AI Composer */}
      {!locked && <fieldset disabled={busy} className="min-w-0">
      <div id="ai-composer-anchor" className="rounded-lg border border-border bg-card shadow-sm p-5 space-y-4 scroll-mt-4">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-semibold text-base">
            <Sparkles className="h-4 w-4 text-primary" />
            AI Composer
          </h2>
          {composerCollapsed && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setComposerCollapsed(false)}
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              Regenerate
            </Button>
          )}
        </div>

        {!composerCollapsed && (
          <>
            <div>
              <Label htmlFor="ai-prompt" className="text-base font-medium mb-1.5 block">
                What do you want this email to say?
              </Label>
              <Textarea
                id="ai-prompt"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={5}
                placeholder="e.g. Remind everyone the event is 3 weeks away, remind them to book their hotel room soon, and get them excited about what's coming."
              />
            </div>

            {/* Image uploads — AI will embed these into the email */}
            <div className="rounded-md border border-dashed border-border bg-muted/20 p-3 space-y-3">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <Label className="text-sm font-medium">Images for this email</Label>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Upload PNG/JPG photos or graphics. The AI will place them in the email (first image is usually the hero banner).
                  </p>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) uploadAsset(f);
                    if (fileInputRef.current) fileInputRef.current.value = "";
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                >
                  {uploading ? (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  ) : (
                    <ImagePlus className="mr-1.5 h-4 w-4" />
                  )}
                  Upload image
                </Button>
              </div>
              {assets.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {assets.map((a, i) => (
                    <div key={a.url} className="relative group rounded-md overflow-hidden border border-border bg-background">
                      <img src={a.url} alt={a.name} className="w-full h-24 object-cover" />
                      <div className="absolute top-1 left-1 bg-background/90 text-[10px] font-medium px-1.5 py-0.5 rounded">
                        {i === 0 ? "Hero" : `#${i + 1}`}
                      </div>
                      <button
                        type="button"
                        onClick={() => removeAsset(a.url)}
                        className="absolute top-1 right-1 bg-background/90 hover:bg-destructive hover:text-destructive-foreground rounded-full p-0.5 opacity-0 group-hover:opacity-100 transition"
                        aria-label={`Remove ${a.name}`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                      <div className="px-1.5 py-1 text-[10px] truncate text-muted-foreground" title={a.name}>
                        {a.name}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
              <div className="sm:w-72">
                <Label htmlFor="audience" className="mb-1.5 block">Send to</Label>
                <Select
                  value={recipientFilter}
                  onValueChange={(v) => setRecipientFilter(v as Filter)}
                >
                  <SelectTrigger id="audience">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(["all", "staff", "guests"] as Filter[]).map((f) => (
                      <SelectItem key={f} value={f}>
                        {FILTER_LABEL[f]}
                        {counts[f] != null && ` (${counts[f]})`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <Button
                onClick={generate}
                disabled={generating || !prompt.trim()}
                className="bg-primary hover:bg-primary/90 text-primary-foreground sm:w-auto w-full"
                size="lg"
              >
                {generating ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Writing your email…
                  </>
                ) : (
                  <>
                    <Wand2 className="mr-2 h-4 w-4" />
                    {hasContent ? "Regenerate Email" : "Generate Email"}
                  </>
                )}
              </Button>
            </div>
          </>
        )}
      </div>

      </fieldset>}

      {/* Editor */}
      {hasContent && (
        <>
          <div className="rounded-lg border border-border bg-card shadow-sm p-5 space-y-4">
            <div>
              <Label htmlFor="email-subject" className="mb-1.5 block">Subject</Label>
              <Input
                id="email-subject"
                value={subject}
                readOnly={locked}
                disabled={busy}
                placeholder="Enter the email subject"
                onChange={(e) => setSubject(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="email-preheader" className="mb-1.5 block">
                Preview text <span className="text-muted-foreground font-normal">(shown in inbox before the email opens)</span>
              </Label>
              <Input
                id="email-preheader"
                value={preheader}
                readOnly={locked}
                disabled={busy}
                onChange={(e) => setPreheader(e.target.value)}
                placeholder="Optional but recommended"
              />
            </div>
          </div>

          {!locked && <div className="max-w-sm">
            <Label htmlFor="broadcast-audience">Audience</Label>
            <Select value={recipientFilter} disabled={busy} onValueChange={(v) => setRecipientFilter(v as Filter)}>
              <SelectTrigger id="broadcast-audience"><SelectValue /></SelectTrigger>
              <SelectContent>{(["all", "staff", "guests"] as Filter[]).map((f) => <SelectItem key={f} value={f}>{FILTER_LABEL[f]} ({counts[f] ?? "…"})</SelectItem>)}</SelectContent>
            </Select>
          </div>}
          <EmailEditor
            readOnly={locked || busy}
            html={html}
            text={textFallback}
            onHtmlChange={setHtml}
            onTextChange={setTextFallback}
            initialView="preview"
            resetKey={editorResetKey}
          />

          {!locked && <div className="rounded-lg border border-border bg-card shadow-sm p-5 space-y-4">
            <div className="rounded-md border border-dashed border-border bg-muted/20 p-3 space-y-2">
              <Label htmlFor="campaign-test-email" className="text-sm font-medium">
                Send a test to yourself first
              </Label>
              <p className="text-xs text-muted-foreground">
                Sends this exact email (subject prefixed with [TEST]) to one address. Nobody on the
                list is emailed.
              </p>
              <div className="flex flex-wrap gap-2">
                <Input
                  id="campaign-test-email"
                  type="email"
                  value={testEmail}
                  onChange={(e) => setTestEmail(e.target.value)}
                  placeholder="you@alcanhearing.com"
                  className="sm:w-72 w-full"
                />
                <Button
                  variant="outline"
                  onClick={sendTest}
                  disabled={busy || !testEmail.trim() || !!contentError}
                >
                  {testing ? (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="mr-1.5 h-4 w-4" />
                  )}
                  Send Test
                </Button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => saveDraft()} disabled={busy}>
                {saving ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <Save className="mr-1.5 h-4 w-4" />
                )}
                Save Draft
              </Button>
              <Button
                onClick={openSendModal}
                disabled={busy || dryRunLoading || !canSend}
                className="bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                <Send className="mr-1.5 h-4 w-4" />
                Send Email
              </Button>
            </div>
            {!canSend && <p className="text-sm text-muted-foreground" role="status">{contentError || "Send yourself a test of this version first"}</p>}
          </div>}
        </>
      )}

      {/* Send confirmation modal */}
      <Dialog open={sendModalOpen} onOpenChange={(open) => { if (!sending) setSendModalOpen(open); }}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto" onEscapeKeyDown={(e) => { if (sending) e.preventDefault(); }} onPointerDownOutside={(e) => { if (sending) e.preventDefault(); }}>
          <DialogHeader>
            <DialogTitle>Send broadcast email</DialogTitle>
            <DialogDescription>Review carefully — this cannot be undone.</DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="rounded-md border border-border bg-muted/30 p-3 text-sm space-y-1">
              <div className="text-xl font-semibold break-words">{subject}</div>
              {preheader && <div className="text-muted-foreground break-words">{preheader}</div>}
              <div><span className="text-muted-foreground">Audience:</span> {FILTER_LABEL[recipientFilter]}</div>
            </div>

            <iframe title="Broadcast confirmation preview" sandbox="" srcDoc={renderPreview(html)} className="w-full h-[400px] rounded-md border border-border bg-background" />

            {dryRunLoading ? (
              <div className="text-sm text-muted-foreground flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" /> Counting recipients…
              </div>
            ) : dryRun ? (
              <div className="text-sm">
                <div className="font-medium mb-1">
                  {dryRun.count} {dryRun.count === 1 ? "person" : "people"} will receive this email.
                </div>
                {dryRun.preview.length > 0 && (
                  <div className="text-muted-foreground">
                    {dryRun.preview.slice(0, 5).map((p) => p.name).join(", ")}
                    {dryRun.count > dryRun.preview.length && `, and ${dryRun.count - dryRun.preview.length} others`}
                  </div>
                )}
              </div>
            ) : null}

            <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0" />
              <div>This action cannot be undone. Each inbox will receive one email.</div>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="confirm-recipient-count">Type {dryRun?.count ?? 0} to confirm the number of recipients</Label>
            <Input id="confirm-recipient-count" inputMode="numeric" value={confirmCount} onChange={(e) => setConfirmCount(e.target.value)} disabled={sending} autoComplete="off" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSendModalOpen(false)} disabled={sending}>
              Cancel
            </Button>
            <Button
              onClick={confirmSend}
              disabled={sending || dryRunLoading || !canSend || !dryRun || dryRun.count === 0 || confirmCount !== String(dryRun.count)}
              className="bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              {sending ? (
                <>
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  {sendProgress && sendProgress.total > 0
                    ? `Sending… ${sendProgress.sent} of ${sendProgress.total}`
                    : "Sending…"}
                </>
              ) : (
                <>Send to {dryRun?.count ?? 0} {dryRun?.count === 1 ? "person" : "people"}</>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
