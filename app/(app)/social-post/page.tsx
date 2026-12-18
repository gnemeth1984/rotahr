"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Megaphone, Upload, ImageIcon, Plus, Trash2, Loader2, Download, Sparkles, X, Share2 } from "lucide-react";
import { TEMPLATE_OPTIONS, ACCENT_PRESETS, type SocialPostTemplateId } from "@/lib/social-post/types";
import { BENEDICT_FORMATS, BENEDICT_MAX_SPECIALS, BENEDICT_PALETTE, renderBenedictPost, type BenedictFormat } from "@/lib/social-post/benedict";

const HEADLINE_PRESETS = ["Today's Specials", "Join us for a Feast", "This Weekend's Specials", "Sunday Roast"] as const;

interface DishOption {
  id: string;
  name: string;
  imageUrl: string | null;
}

interface MenuSpecialOption {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
}

interface SpecialLine {
  key: string;
  title: string;
  description?: string;
}

// Proxy private Vercel Blob photos through the server for display (store is private-access only)
function displaySrc(url: string | null): string {
  if (!url) return "";
  if (url.includes("blob.vercel-storage.com")) {
    return `/api/menu/dishes/image-url?url=${encodeURIComponent(url)}`;
  }
  return url;
}

export default function SocialPostPage() {
  const [businessName, setBusinessName] = useState("Our Place");
  const [dishes, setDishes] = useState<DishOption[]>([]);
  const [specialOptions, setSpecialOptions] = useState<MenuSpecialOption[]>([]);
  const [loadingOptions, setLoadingOptions] = useState(true);

  // Photo
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Specials to include
  const [lines, setLines] = useState<SpecialLine[]>([]);
  const [customTitle, setCustomTitle] = useState("");
  const [customDesc, setCustomDesc] = useState("");

  // Copy
  const [headline, setHeadline] = useState<string>(HEADLINE_PRESETS[0]);
  const [tagline, setTagline] = useState("Come for a drink and a bite!");
  const [hashtagsInput, setHashtagsInput] = useState("");

  // Style
  const [templateId, setTemplateId] = useState<SocialPostTemplateId>("classic");
  const [accentIdx, setAccentIdx] = useState(0);
  const [benedict, setBenedict] = useState(false);
  const [format, setFormat] = useState<BenedictFormat>("feed");
  const [logo, setLogo] = useState<File>();
  const [titleFont, setTitleFont] = useState<File>();
  const logoInputRef = useRef<HTMLInputElement>(null);
  const titleFontInputRef = useRef<HTMLInputElement>(null);
  const [bodyFont, setBodyFont] = useState<File>();
  const [useCondensed, setUseCondensed] = useState(false);


  // Generation
  const [generating, setGenerating] = useState(false);
  const [results, setResults] = useState<{ blob: Blob; url: string; filename: string }[]>([]);
  const [slide, setSlide] = useState(0);
  const activeResult = results[slide];
  const resultUrl = activeResult?.url;
  const resultFilename = activeResult?.filename;
  useEffect(() => () => results.forEach(({ url }) => URL.revokeObjectURL(url)), [results]);
  const [sharing, setSharing] = useState(false);
  const [shareUnsupported, setShareUnsupported] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const [bizRes, dishRes, specialRes] = await Promise.all([
          fetch("/api/business/settings"),
          fetch("/api/menu/dishes"),
          fetch("/api/menu-specials"),
        ]);
        if (bizRes.ok) {
          const biz = await bizRes.json();
          if (biz.name) setBusinessName(biz.name);
          if (biz.name) setHashtagsInput(`#${biz.name.replace(/\s+/g, "")}`);
        }
        if (dishRes.ok) {
          const data = await dishRes.json();
          setDishes((data.dishes || []).filter((d: DishOption) => d.imageUrl));
        }
        if (specialRes.ok) {
          const data = await specialRes.json();
          setSpecialOptions((Array.isArray(data) ? data : []).slice(0, 30));
        }
      } catch {
        // non-fatal — form still usable
      } finally {
        setLoadingOptions(false);
      }
    }
    load();
  }, []);

  async function handleUpload(file: File) {
    setUploading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/menu/dishes/upload-image", { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Upload failed");
      setPhotoUrl(data.url);
    } catch (e: any) {
      setError(e.message || "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  function addExistingSpecial(s: MenuSpecialOption) {
    if (lines.some((l) => l.key === s.id)) return;
    setLines((prev) => [...prev, { key: s.id, title: s.title, description: s.description || undefined }]);
    if (!photoUrl && s.imageUrl) setPhotoUrl(s.imageUrl);
  }

  function addCustomLine() {
    if (!customTitle.trim()) return;
    setLines((prev) => [
      ...prev,
      { key: `custom-${Date.now()}`, title: customTitle.trim(), description: customDesc.trim() || undefined },
    ]);
    setCustomTitle("");
    setCustomDesc("");
  }

  function removeLine(key: string) {
    setLines((prev) => prev.filter((l) => l.key !== key));
  }

  async function generate() {
    if (!benedict && !photoUrl) {
      setError("Pick or upload a photo first.");
      return;
    }
    if ((!benedict || format === "carousel") && lines.length === 0) {
      setError("Add at least one special.");
      return;
    }
    if (benedict && format !== "reel" && lines.length > BENEDICT_MAX_SPECIALS) {
      setError(`Benedict Social supports up to ${BENEDICT_MAX_SPECIALS} specials per export.`);
      return;
    }
    if (benedict && useCondensed && !bodyFont) {
      setError("Attach Times New Roman MT Condensed, or switch back to Arimo.");
      return;
    }
    setError(null);
    setGenerating(true);
    setResults([]);
    setSlide(0);
    setShareUnsupported(false);
    try {
      if (benedict) {
        const access = await fetch("/api/social-post/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ intent: "benedict-local-export" }),
        });
        if (access.status !== 204) {
          const data = await access.json().catch(() => ({}));
          throw new Error(data.message || data.error || "Social Post export is unavailable.");
        }
        const blobs = await renderBenedictPost({
          format, headline, tagline, specials: lines,
          photoSrc: photoUrl ? displaySrc(photoUrl) : undefined,
          logo, titleFont, bodyFont: useCondensed ? bodyFont : undefined,
        });
        setResults(blobs.map((blob, index) => ({
          blob, url: URL.createObjectURL(blob),
          filename: `benedict-${format}${blobs.length > 1 ? `-${index + 1}` : ""}.png`,
        })));
        return;
      }
      const preset = ACCENT_PRESETS[accentIdx];
      const hashtags = hashtagsInput
        .split(/[\s,]+/)
        .map((h) => h.trim())
        .filter(Boolean);

      const res = await fetch("/api/social-post/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          photoUrl,
          templateId,
          businessName,
          headline,
          tagline,
          hashtags,
          accent: preset.accent,
          panelColor: preset.panel,
          specials: lines.map((l) => ({ title: l.title, description: l.description })),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to generate image");
      }
      const blob = await res.blob();
      setResults([{ blob, url: URL.createObjectURL(blob), filename: "rotahr-social-post.png" }]);
    } catch (e: any) {
      setError(e.message || "Failed to generate image");
    } finally {
      setGenerating(false);
    }
  }

  async function shareImage() {
    if (!activeResult) return;
    setError(null);
    setSharing(true);
    try {
      const file = new File([activeResult.blob], activeResult.filename, { type: "image/png" });
      const shareText = tagline || headline || "Check out our specials!";

      if (typeof navigator !== "undefined" && (navigator as any).canShare?.({ files: [file] })) {
        await (navigator as any).share({ files: [file], title: headline, text: shareText });
      } else if (typeof navigator !== "undefined" && navigator.share) {
        // Browser can't share files (e.g. some desktop browsers) — share text/title instead.
        await navigator.share({ title: headline, text: shareText });
        setShareUnsupported(true);
      } else {
        setShareUnsupported(true);
      }
    } catch (e: any) {
      if (e?.name !== "AbortError") setError(e?.message || "Couldn't open the share sheet on this device.");
    } finally {
      setSharing(false);
    }
  }

  return (
    <div className="max-w-xl mx-auto p-4 space-y-6 pb-24">
      <div className="flex items-center gap-3">
        <Megaphone className="w-7 h-7 text-orange-500" />
        <div>
          <h1 className="text-2xl font-bold">Social Post Creator</h1>
          <p className="text-sm text-muted-foreground">
            Turn today's specials into a ready-to-share image for Facebook &amp; Instagram.
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-6">
        {/* Left: builder */}
        <div className="space-y-5">
          {/* Photo */}
          <Card className="p-4 space-y-3">
            <Label className="text-base font-semibold flex items-center gap-2">
              <ImageIcon className="w-4 h-4" /> Photo{benedict ? " (optional)" : ""}
            </Label>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
                {uploading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Upload className="w-4 h-4 mr-2" />}
                Upload new photo
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleUpload(f);
                }}
              />
            </div>
            {dishes.length > 0 && (
              <div>
                <p className="text-xs text-muted-foreground mb-2">Or use an existing dish photo:</p>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {dishes.map((d) => (
                    <button
                      key={d.id}
                      onClick={() => setPhotoUrl(d.imageUrl)}
                      className={`relative flex-shrink-0 w-20 h-20 rounded-md overflow-hidden border-2 ${
                        photoUrl === d.imageUrl ? "border-orange-500" : "border-transparent"
                      }`}
                      title={d.name}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={displaySrc(d.imageUrl)} alt={d.name} className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>
            )}
            {photoUrl && (
              <div className="relative w-full h-40 rounded-md overflow-hidden border">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={displaySrc(photoUrl)} alt="Selected" className={`w-full h-full ${benedict ? "object-contain" : "object-cover"}`} />
                <button
                  aria-label="Remove selected photo"
                  onClick={() => setPhotoUrl(null)}
                  className="absolute top-2 right-2 bg-black/60 text-white rounded-full p-1"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}
          </Card>

          {/* Specials */}
          <Card className="p-4 space-y-3">
            <Label className="text-base font-semibold">Specials to feature</Label>
            {specialOptions.length > 0 && (
              <div>
                <p className="text-xs text-muted-foreground mb-2">Add from your Menu Specials:</p>
                <div className="flex flex-wrap gap-2">
                  {specialOptions.map((s) => (
                    <Badge
                      key={s.id}
                      variant="outline"
                      className="cursor-pointer hover:bg-orange-50"
                      onClick={() => addExistingSpecial(s)}
                    >
                      + {s.title}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 gap-2 border rounded-md p-3">
              <p className="text-xs text-muted-foreground">Or type a new one:</p>
              <Input placeholder="Title (e.g. BBQ Wings)" value={customTitle} onChange={(e) => setCustomTitle(e.target.value)} />
              <Textarea
                placeholder="Description (optional)"
                value={customDesc}
                onChange={(e) => setCustomDesc(e.target.value)}
                rows={2}
              />
              <Button size="sm" variant="secondary" onClick={addCustomLine} disabled={!customTitle.trim()}>
                <Plus className="w-4 h-4 mr-1" /> Add
              </Button>
            </div>

            {lines.length > 0 && (
              <div className="space-y-2 mt-2">
                {lines.map((l) => (
                  <div key={l.key} className="flex items-start justify-between gap-2 bg-muted/40 rounded-md p-2">
                    <div>
                      <p className="font-medium text-sm">{l.title}</p>
                      {l.description && <p className="text-xs text-muted-foreground">{l.description}</p>}
                    </div>
                    <button onClick={() => removeLine(l.key)} className="text-muted-foreground hover:text-red-500">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Copy */}
          <Card className="p-4 space-y-3">
            <Label className="text-base font-semibold">Wording</Label>
            <div className="space-y-2">
              {benedict && (
                <div>
                  <Label htmlFor="social-headline-preset" className="text-xs">Headline preset</Label>
                  <Select value={HEADLINE_PRESETS.find((preset) => preset === headline) ?? ""} onValueChange={setHeadline}>
                    <SelectTrigger id="social-headline-preset"><SelectValue placeholder="Choose a headline" /></SelectTrigger>
                    <SelectContent>{HEADLINE_PRESETS.map((preset) => <SelectItem key={preset} value={preset}>{preset}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              )}
              <div>
                <Label htmlFor="social-headline" className="text-xs">Headline</Label>
                <Input id="social-headline" value={headline} onChange={(e) => setHeadline(e.target.value)} />
              </div>
            </div>
            <div>
              <Label className="text-xs">Tagline (optional)</Label>
              <Input value={tagline} onChange={(e) => setTagline(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Hashtags</Label>
              <Input value={hashtagsInput} onChange={(e) => setHashtagsInput(e.target.value)} placeholder="#yourpub #specials" />
            </div>
          </Card>

          {/* Style */}
          <Card className="p-4 space-y-3">
            <Label className="text-base font-semibold">Style</Label>
            <button type="button" aria-pressed={benedict} onClick={() => { setBenedict(true); setError(null); }}
              className={`w-full text-left border rounded-md p-3 ${benedict ? "border-orange-500 bg-orange-50" : "border-muted"}`}>
              <p className="font-medium text-sm">Benedict Social</p>
              <p className="text-xs text-muted-foreground">Orange script, charcoal layout and optional logo. Post, carousel, Story or Reel cover.</p>
            </button>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-80 overflow-y-auto pr-1">
              {TEMPLATE_OPTIONS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={!benedict && templateId === t.id}
                  onClick={() => { setTemplateId(t.id); setBenedict(false); setError(null); }}
                  className={`text-left border rounded-md p-3 ${
                    !benedict && templateId === t.id ? "border-orange-500 bg-orange-50" : "border-muted"
                  }`}
                >
                  <p className="font-medium text-sm">{t.label}</p>
                  <p className="text-xs text-muted-foreground">{t.description}</p>
                </button>
              ))}
            </div>
            {benedict ? (
              <div className="space-y-4 border-t pt-4">
                <div className="flex flex-wrap gap-3 text-xs" aria-label="Graphic colors">
                  {Object.entries(BENEDICT_PALETTE).map(([name, color]) => (
                    <span key={name} className="flex items-center gap-1.5"><span className="w-4 h-4 rounded-full border" style={{ backgroundColor: color }} />{color}</span>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">These colors apply to the design only. The full photo keeps its original colors and proportions. Use a high-resolution photo for the sharpest export.</p>
                <div className="space-y-1">
                  <Label htmlFor="benedict-format">Format</Label>
                  <Select value={format} onValueChange={(value) => setFormat(value as BenedictFormat)}>
                    <SelectTrigger id="benedict-format"><SelectValue /></SelectTrigger>
                    <SelectContent>{BENEDICT_FORMATS.map((option) => <SelectItem key={option.id} value={option.id}>{option.label}</SelectItem>)}</SelectContent>
                  </Select>
                  {format === "carousel" && <p className="text-xs text-muted-foreground">Exports a cover and one downloadable slide per special.</p>}
                  {format === "reel" && <p className="text-xs text-muted-foreground">Exports a cover image, not a video.</p>}
                </div>
                <div className="space-y-1">
                  <Label htmlFor="benedict-logo">Upload logo (optional)</Label>
                  <Input ref={logoInputRef} id="benedict-logo" type="file" accept=".png,.svg,image/png,image/svg+xml" onChange={(event) => setLogo(event.target.files?.[0])} />
                  <p className="text-xs text-muted-foreground">PNG or SVG, up to 4 MB. Your logo appears in the upper-left of each export. A transparent orange or white logo works best with this palette.</p>
                  {logo && <Button type="button" variant="ghost" size="sm" onClick={() => { setLogo(undefined); if (logoInputRef.current) logoInputRef.current.value = ""; }}>Remove {logo.name}</Button>}
                </div>
                <div className="space-y-1">
                  <Label htmlFor="benedict-font">Upload a different title font (optional)</Label>
                  <p className="text-xs text-muted-foreground">Oooh Baby is the built-in title font. No upload needed.</p>
                  <Input ref={titleFontInputRef} id="benedict-font" type="file" accept=".ttf,.otf" onChange={(event) => setTitleFont(event.target.files?.[0])} />
                  {titleFont && <Button type="button" variant="ghost" size="sm" onClick={() => { setTitleFont(undefined); if (titleFontInputRef.current) titleFontInputRef.current.value = ""; }}>Remove {titleFont.name}</Button>}
                </div>
                <div className="space-y-1">
                  <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={useCondensed} onChange={(event) => setUseCondensed(event.target.checked)} /> Use Times New Roman MT Condensed instead of Arimo</label>
                  {useCondensed && <div className="space-y-1"><Label htmlFor="benedict-body-font">Times New Roman MT Condensed font</Label><Input id="benedict-body-font" type="file" accept=".ttf,.otf" onChange={(event) => setBodyFont(event.target.files?.[0])} />{bodyFont && <p className="text-xs text-muted-foreground">Selected: {bodyFont.name}</p>}</div>}
                  <p className="text-xs text-muted-foreground">Logo and font attachments stay in this browser session. Attach a licensed font file for an exact match.</p>
                </div>
              </div>
            ) : <div>
              <Label className="text-xs mb-1 block">Color theme</Label>
              <Select value={String(accentIdx)} onValueChange={(v) => setAccentIdx(Number(v))}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ACCENT_PRESETS.map((p, i) => (
                    <SelectItem key={p.label} value={String(i)}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>}
          </Card>

          {error && <p role="alert" className="text-sm text-red-500">{error}</p>}

          <Button onClick={generate} disabled={generating || loadingOptions} className="w-full" size="lg">
            {generating ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Sparkles className="w-4 h-4 mr-2" />}
            {benedict && format === "carousel" ? "Generate carousel" : "Generate image"}
          </Button>
        </div>

        {/* Preview */}
        <div className="space-y-3">
          <Label className="text-base font-semibold">Preview</Label>
          <Card className="p-4 flex items-center justify-center min-h-[420px] bg-muted/30">
            {resultUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={resultUrl} alt="Generated social post" className="max-w-full max-h-[560px] rounded-md shadow" />
            ) : (
              <p className="text-sm text-muted-foreground text-center">
                Fill in the details on the left and click "Generate image" to see your post here.
              </p>
            )}
          </Card>
          {results.length > 1 && (
            <div className="flex flex-wrap gap-2" aria-label="Carousel slides">
              {results.map(({ filename }, index) => <Button type="button" variant={slide === index ? "default" : "outline"} size="sm" aria-pressed={slide === index} key={filename} onClick={() => setSlide(index)}>{index === 0 ? "Cover" : `Slide ${index + 1}`}</Button>)}
            </div>
          )}
          {resultUrl && (
            <div className="flex gap-2">
              <Button onClick={shareImage} disabled={sharing} className="flex-1">
                {sharing ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Share2 className="w-4 h-4 mr-2" />}
                Share
              </Button>
              <Button asChild variant="outline" className="flex-1"><a href={resultUrl} download={resultFilename}><Download className="w-4 h-4 mr-2" /> Download</a></Button>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {shareUnsupported
              ? "Direct image sharing isn't supported in this browser — download the image and upload it manually on Facebook, Instagram, etc."
              : "Share opens your device's share sheet — pick Facebook, Instagram, WhatsApp, X or any app you have installed. On desktop, use Download and post manually."}
          </p>
        </div>
      </div>

      {/* Sticky action bar — always reachable regardless of scroll position, mirrors the buttons above */}
      {resultUrl && (
        <div className="fixed bottom-0 left-0 right-0 z-50 bg-white border-t shadow-[0_-4px_12px_rgba(0,0,0,0.08)] p-3">
          <div className="max-w-xl mx-auto flex gap-2">
            <Button onClick={shareImage} disabled={sharing} className="flex-1">
              {sharing ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Share2 className="w-4 h-4 mr-2" />}
              Share
            </Button>
            <Button asChild variant="outline" className="flex-1"><a href={resultUrl} download={resultFilename}><Download className="w-4 h-4 mr-2" /> Download</a></Button>
          </div>
        </div>
      )}
    </div>
  );
}
