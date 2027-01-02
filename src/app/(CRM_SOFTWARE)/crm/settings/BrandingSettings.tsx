'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  Palette,
  Upload,
  RotateCcw,
  Save,
  CheckCircle2,
  Trash2,
  Search,
  Eye,
  X,
  Loader2,
  Lock,
} from 'lucide-react';
import { toast } from 'sonner';
import { COLOR_PALETTES, DEFAULT_THEME, THEME_CACHE_KEY, THEME_EVENT, hslToHex, hexToHsl, parseColorSearch, type ThemeSettings } from '@/lib/crm-theme';
import { EMPTY_PUBLIC_BRANDING, type LogoCropSettings, type PublicBranding } from '@/lib/branding-types';
import { useBranding } from '@/components/branding/BrandingProvider';
import { BrandLogo } from '@/components/branding/BrandLogo';
import { getMyTheme, saveMyTheme } from './theme-actions';
import { getBranding, removeCompanyLogo } from './branding-actions';
import LogoCropModal from './LogoCropModal';
import BackCloses from '@/components/BackCloses';

const WHEEL_SIZE = 200;
const RADIUS = WHEEL_SIZE / 2;

export default function BrandingSettings({ canManageLogo = false }: { canManageLogo?: boolean }) {
  const router = useRouter();
  const { branding, updateBranding } = useBranding();
  const [theme, setTheme] = useState<ThemeSettings>(DEFAULT_THEME);
  const logoUrl = branding.logoUrl || '';
  const companyName = branding.name || '';
  const [, setSaved] = useState<ThemeSettings>(DEFAULT_THEME);
  const [currentHex, setCurrentHex] = useState('#c4a55a');
  const [hsl, setHsl] = useState({ h: 42, s: 50, l: 56 });
  const [searchQuery, setSearchQuery] = useState('');
  const [isSaved, setIsSaved] = useState(false);
  const [isDraggingWheel, setIsDraggingWheel] = useState(false);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [showRemoveConfirm, setShowRemoveConfirm] = useState(false);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [isRemovingLogo, setIsRemovingLogo] = useState(false);

  // Circular Logo Studio state
  const [showCropModal, setShowCropModal] = useState(false);
  const [cropImageSrc, setCropImageSrc] = useState<string | null>(null);
  const [cropImgElement, setCropImgElement] = useState<HTMLImageElement | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Load this user's saved theme and confirm latest company branding from the server
  useEffect(() => {
    getMyTheme().then((t) => {
      setTheme(t); setSaved(t);
      const hex = t.customAccent || (COLOR_PALETTES.find((p) => p.id === t.paletteId) || COLOR_PALETTES[0]).accent;
      setCurrentHex(hex); setHsl(hexToHsl(hex));
    }).catch(() => {});
    getBranding().then((b) => {
      if (b.logoUrl !== branding.logoUrl || b.name !== branding.name) {
        updateBranding({
          name: b.name,
          version: b.assets?.version || (b.logoUrl ? 'legacy' : 'default'),
          logoUrl: b.logoUrl,
          logoSolidUrl: b.assets?.logoSolidUrl || b.logoUrl,
          icon192Url: b.assets?.icon192Url || b.logoUrl,
          icon32Url: b.assets?.icon32Url || b.logoUrl,
          icon16Url: b.assets?.icon16Url || b.logoUrl,
          appleIconUrl: b.assets?.appleIconUrl || b.logoUrl,
          faviconIcoUrl: b.assets?.faviconIcoUrl || '',
        });
      }
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Draw the RGB circular color wheel on canvas
  const drawColorWheel = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const imgData = ctx.createImageData(WHEEL_SIZE, WHEEL_SIZE);
    const data = imgData.data;

    for (let y = 0; y < WHEEL_SIZE; y++) {
      for (let x = 0; x < WHEEL_SIZE; x++) {
        const dx = x - RADIUS;
        const dy = y - RADIUS;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const idx = (y * WHEEL_SIZE + x) * 4;

        if (dist <= RADIUS - 2) {
          // Angle in degrees 0..360
          const angle = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
          const sat = Math.min(1, dist / (RADIUS - 2));
          const light = hsl.l / 100;

          // HSL to RGB
          const c = (1 - Math.abs(2 * light - 1)) * sat;
          const hPrime = angle / 60;
          const xVal = c * (1 - Math.abs((hPrime % 2) - 1));
          let r1 = 0, g1 = 0, b1 = 0;

          if (hPrime >= 0 && hPrime < 1) { r1 = c; g1 = xVal; }
          else if (hPrime >= 1 && hPrime < 2) { r1 = xVal; g1 = c; }
          else if (hPrime >= 2 && hPrime < 3) { g1 = c; b1 = xVal; }
          else if (hPrime >= 3 && hPrime < 4) { g1 = xVal; b1 = c; }
          else if (hPrime >= 4 && hPrime < 5) { r1 = xVal; b1 = c; }
          else { r1 = c; b1 = xVal; }

          const m = light - c / 2;
          data[idx] = Math.round((r1 + m) * 255);
          data[idx + 1] = Math.round((g1 + m) * 255);
          data[idx + 2] = Math.round((b1 + m) * 255);
          const alpha = dist > RADIUS - 4 ? Math.round((1 - (dist - (RADIUS - 4)) / 2) * 255) : 255;
          data[idx + 3] = alpha;
        } else {
          data[idx + 3] = 0;
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
  }, [hsl.l]);

  useEffect(() => {
    drawColorWheel();
  }, [drawColorWheel]);

  // Handle color selection on the wheel
  const handleWheelPick = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left - RADIUS;
    const y = clientY - rect.top - RADIUS;
    const dist = Math.min(RADIUS - 2, Math.sqrt(x * x + y * y));
    const angle = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
    const sat = Math.round((dist / (RADIUS - 2)) * 100);

    const newHsl = { h: Math.round(angle), s: sat, l: hsl.l };
    setHsl(newHsl);
    const hex = hslToHex(newHsl.h, newHsl.s, newHsl.l);
    setCurrentHex(hex);
    applyColor(hex);
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    setIsDraggingWheel(true);
    handleWheelPick(e.clientX, e.clientY);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDraggingWheel) return;
    handleWheelPick(e.clientX, e.clientY);
  };

  const handleMouseUp = () => {
    setIsDraggingWheel(false);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length > 0) {
      handleWheelPick(e.touches[0].clientX, e.touches[0].clientY);
    }
  };

  const getCursorPos = () => {
    const angleRad = (hsl.h * Math.PI) / 180;
    const dist = (hsl.s / 100) * (RADIUS - 2);
    return {
      x: RADIUS + dist * Math.cos(angleRad),
      y: RADIUS + dist * Math.sin(angleRad),
    };
  };

  const cursorPos = getCursorPos();

  const applyColor = (hex: string) => {
    const next: ThemeSettings = { ...theme, customAccent: hex.toLowerCase() };
    setTheme(next);
    window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: next })); // live preview across the CRM
    setIsSaved(false);
  };

  // Search color handler
  const handleSearchSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!searchQuery.trim()) return;

    const matched = parseColorSearch(searchQuery);
    if (matched) {
      setCurrentHex(matched.hex);
      const newHsl = hexToHsl(matched.hex);
      setHsl(newHsl);
      applyColor(matched.hex);
      toast.success(`Applied ${matched.label} (${matched.hex})`);
    } else {
      toast.error(`Color "${searchQuery}" not recognized. Try a name (gold, blue, ruby) or hex (#ff5500).`);
    }
  };

  const handleLightnessChange = (newL: number) => {
    const updatedHsl = { ...hsl, l: newL };
    setHsl(updatedHsl);
    const hex = hslToHex(updatedHsl.h, updatedHsl.s, newL);
    setCurrentHex(hex);
    applyColor(hex);
  };

  // Logo file selection handler: Validates file and launches interactive Circle Format Adjuster
  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // 1. "Remove First" enforcement check
    if (logoUrl) {
      toast.error('An active company logo already exists. You must remove the current logo before uploading a new one.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    // 2. Strict PNG & JPEG format check (SVG, WebP, GIF strictly rejected)
    const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/jpg'];
    if (!ALLOWED_TYPES.includes(file.type.toLowerCase())) {
      toast.error('Invalid format: Only PNG and JPEG images are allowed (SVG, WebP, GIF, etc. are not accepted).');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    // 3. Strict 5MB file size limit check
    const MAX_SIZE_BYTES = 5 * 1024 * 1024;
    if (file.size > MAX_SIZE_BYTES) {
      toast.error(`File size exceeds 5MB limit (${(file.size / (1024 * 1024)).toFixed(2)} MB). Please select an image under 5MB.`);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    // Read and open Circular Logo Studio modal (with corrupt-file error guard)
    const reader = new FileReader();
    reader.onerror = () => {
      toast.error('Could not read the selected image file.');
      if (fileInputRef.current) fileInputRef.current.value = '';
    };
    reader.onload = (event) => {
      const dataUrl = event.target?.result as string;
      if (!dataUrl) return;
      const img = new Image();
      img.onerror = () => {
        toast.error('The selected file is corrupted or not a valid PNG/JPEG image.');
        if (fileInputRef.current) fileInputRef.current.value = '';
      };
      img.onload = () => {
        setCropImageSrc(dataUrl);
        setCropImgElement(img);
        setShowCropModal(true);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  // Upload cropped circular PNG + resized source to Route Handler (avoids Server Action 1 MB limit)
  const handleApplyCropAndUpload = async (payload: {
    croppedBlob: Blob;
    sourceBlob: Blob | null;
    crop: LogoCropSettings;
  }) => {
    setIsUploadingLogo(true);
    try {
      const formData = new FormData();
      formData.append('file', new File([payload.croppedBlob], 'company-logo-circle.png', { type: 'image/png' }));
      if (payload.sourceBlob) {
        formData.append('source', new File([payload.sourceBlob], 'company-logo-source.png', { type: 'image/png' }));
      }
      formData.append('crop', JSON.stringify(payload.crop));

      const response = await fetch('/api/crm/branding/logo', {
        method: 'POST',
        body: formData,
      });
      const res = (await response.json()) as {
        success: boolean;
        branding?: PublicBranding;
        deletedOldCount?: number;
        error?: string;
      };

      if (!response.ok || !res.success || !res.branding) {
        toast.error(res.error || 'Failed to upload the logo.');
        return;
      }

      updateBranding(res.branding);
      router.refresh();
      setIsSaved(true);
      setShowCropModal(false);
      const purgedNote = res.deletedOldCount
        ? ` Removed ${res.deletedOldCount} old storage file${res.deletedOldCount === 1 ? '' : 's'}.`
        : '';
      toast.success(`Logo updated across Website, CRM, BDCP, favicons & receipts!${purgedNote}`);
      setTimeout(() => setIsSaved(false), 3000);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      toast.error('Failed to process logo: ' + message);
    } finally {
      setIsUploadingLogo(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemoveLogo = async () => {
    setIsRemovingLogo(true);
    try {
      const res = await removeCompanyLogo();
      if (!res.success) {
        toast.error(res.error || 'Failed to remove the logo.');
      } else {
        setShowRemoveConfirm(false);
        updateBranding({ ...EMPTY_PUBLIC_BRANDING, name: companyName });
        router.refresh();
        if (fileInputRef.current) fileInputRef.current.value = '';
        setIsSaved(true);
        const count = res.deletedCount || 0;
        toast.success(
          count > 0
            ? `Logo removed (${count} storage file${count === 1 ? '' : 's'} deleted). You can now upload a new logo.`
            : 'Logo removed. You can now upload a new logo.'
        );
        setTimeout(() => setIsSaved(false), 3000);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      toast.error('Failed to remove logo: ' + message);
    } finally {
      setIsRemovingLogo(false);
    }
  };

  const handleSaveAll = async () => {
    const res = await saveMyTheme(theme);
    if (!res.success || !res.theme) { toast.error(res.error || 'Could not save branding. Please try again.'); return; }
    setTheme(res.theme); setSaved(res.theme);
    try { localStorage.setItem(THEME_CACHE_KEY, JSON.stringify(res.theme)); } catch {}
    setIsSaved(true);
    toast.success('Branding saved. It now applies on every device you sign in on.');
    setTimeout(() => setIsSaved(false), 3000);
  };

  const handleResetDefaults = async () => {
    const def = DEFAULT_THEME;
    const hex = COLOR_PALETTES[0].accent;
    setTheme(def); setCurrentHex(hex); setHsl(hexToHsl(hex));
    window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: def }));
    const res = await saveMyTheme(def);
    if (res.success) { setSaved(def); try { localStorage.setItem(THEME_CACHE_KEY, JSON.stringify(def)); } catch {} }
    setIsSaved(true);
    toast.info('Reset branding to default theme');
    setTimeout(() => setIsSaved(false), 3000);
  };

  return (
    <div className="bg-white rounded-2xl border border-[#e8ecf2] p-6 shadow-sm space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#f1f4f8]">
        <div>
          <div className="flex items-center gap-2">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center text-white"
              style={{ backgroundColor: currentHex }}
            >
              <Palette size={18} />
            </div>
            <h2 className="text-xl font-bold text-[#0f1d33]">Branding & Appearance</h2>
          </div>
          <p className="text-xs text-[#5a6a80] mt-1">
            {canManageLogo ? "Customize your company logo and choose your RGB color palette." : "Choose your RGB color palette."}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="flex items-center gap-1.5 px-3 py-1.5 max-lg:min-h-10 text-xs font-semibold text-[#5a6a80] hover:text-[#0f1d33] bg-[#f8fafc] hover:bg-[#edf2f7] rounded-lg border border-[#e2e8f0] transition-colors"
          >
            <RotateCcw size={13} />
            Reset
          </button>
          <button
            type="button"
            onClick={handleSaveAll}
            className="flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white rounded-xl shadow-sm transition-all hover:opacity-90 active:scale-95"
            style={{ backgroundColor: currentHex }}
          >
            {isSaved ? <CheckCircle2 size={16} /> : <Save size={16} />}
            {isSaved ? 'Saved!' : 'Save Changes'}
          </button>
        </div>
      </div>

      {/* SECTION 1: COMPANY LOGO (Super Admin only; exact 3-row layout keeping Remove-First flow) */}
      {canManageLogo && (
      <div className="space-y-3">
        <div className="flex flex-col gap-3 p-4 bg-[#f8fafc] border border-[#e8ecf2] rounded-xl">
          {/* Row 1: Heading + status badge directly beside it */}
          <div className="flex items-center gap-2.5 flex-nowrap">
            <h3 className="text-sm font-bold text-[#0f1d33] whitespace-nowrap">Company Logo</h3>
            {logoUrl ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200 shrink-0 whitespace-nowrap">
                <CheckCircle2 size={12} /> Active Logo
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 shrink-0 whitespace-nowrap">
                No logo yet
              </span>
            )}
          </div>

          {/* Row 2: Single-line helper message */}
          <p className="text-xs text-[#5a6a80] sm:whitespace-nowrap overflow-x-auto">
            {logoUrl
              ? 'To upload a new company logo, you must first remove the current active logo.'
              : 'Accepts PNG and JPEG only. Max file size: 5MB.'}
          </p>

          {/* Row 3: The 3 action buttons below */}
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg"
              onChange={handleLogoUpload}
              disabled={Boolean(logoUrl) || isUploadingLogo || isRemovingLogo}
              className="hidden"
            />

            {/* If no custom logo: Show Upload Button */}
            {!logoUrl ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploadingLogo}
                title="Upload PNG or JPEG logo (Max 5MB)"
                className="px-3.5 py-1.5 max-lg:min-h-10 text-xs font-semibold text-white rounded-lg shadow-xs hover:opacity-90 disabled:opacity-50 transition-all flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                style={{ backgroundColor: currentHex }}
              >
                {isUploadingLogo ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                {isUploadingLogo ? 'Uploading...' : 'Upload Logo'}
              </button>
            ) : (
              /* If custom logo exists: Locked Button + Remove Button */
              <>
                <button
                  type="button"
                  disabled={true}
                  title="Remove current logo first before uploading a new one"
                  className="px-3 py-1.5 text-xs font-semibold text-[#8c9ba5] bg-[#edf2f7] border border-[#d5dce6] rounded-lg flex items-center gap-1.5 cursor-not-allowed opacity-80"
                >
                  <Lock size={13} />
                  <span>Upload Locked</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowRemoveConfirm(true)}
                  disabled={isRemovingLogo}
                  title="Remove company logo across the entire app"
                  className="px-3 py-1.5 text-xs font-semibold text-red-700 hover:text-red-800 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors flex items-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-50"
                >
                  {isRemovingLogo ? <Loader2 size={13} className="animate-spin text-red-600" /> : <Trash2 size={13} />}
                  <span>{isRemovingLogo ? 'Removing...' : 'Remove Logo'}</span>
                </button>
              </>
            )}

            {/* Preview Button */}
            <button
              type="button"
              onClick={() => setShowPreviewModal(true)}
              title="Preview logo across Website, CRM, BDCP, favicons, and receipts"
              className="px-3 py-1.5 max-lg:min-h-10 text-xs font-semibold text-[#0f1d33] hover:text-black bg-white hover:bg-[#edf2f7] border border-[#d5dce6] rounded-lg transition-colors flex items-center gap-1.5 shadow-2xs cursor-pointer"
            >
              <Eye size={14} />
              Preview
            </button>
          </div>
        </div>
      </div>
      )}

      {/* SECTION 2: CHOOSE YOUR COLOR PALETTE (RGB WHEEL + COLOR SEARCH BAR, NO QUICK PICKS) */}
      <div className="space-y-4 pt-3 border-t border-[#f1f4f8]">
        <div>
          <h3 className="text-sm font-bold uppercase tracking-wider text-[#0f1d33] flex items-center gap-2">
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: currentHex }} />
            Choose Your Color Palette
          </h3>
          <p className="text-xs text-[#5a6a80] mt-0.5">
            Select a color using the interactive RGB circle with your mouse, or enter your color code below.
          </p>
        </div>

        {/* Color Code Input Bar */}
        <div>
          <form onSubmit={handleSearchSubmit} className="relative flex items-center">
            <Search className="absolute left-3.5 text-[#8c9ba5]" size={16} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                const match = parseColorSearch(e.target.value);
                if (match) {
                  setCurrentHex(match.hex);
                  setHsl(hexToHsl(match.hex));
                  applyColor(match.hex);
                }
              }}
              placeholder="Enter your color code here (e.g. #C4A55A, gold, rgb(196, 165, 90))..."
              className="w-full pl-10 pr-24 py-2 max-lg:min-h-12 text-sm bg-[#f8fafc] border border-[#d5dce6] rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f1d33] transition-all"
            />
            <button
              type="submit"
              className="absolute right-2 px-3 py-1 max-lg:right-1.5 max-lg:min-h-9 text-xs font-semibold text-white rounded-lg shadow-sm"
              style={{ backgroundColor: currentHex }}
            >
              Apply
            </button>
          </form>
        </div>

        {/* RGB Circle & Interactive Sliders Layout */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 bg-[#f8fafc] border border-[#e8ecf2] rounded-2xl p-5">
          {/* Column 1: Interactive RGB Circle */}
          <div className="flex flex-col items-center justify-center select-none">
            <span className="text-xs font-bold uppercase tracking-wider text-[#5a6a80] mb-3">
              Interactive RGB Color Circle
            </span>

            <div
              className="relative cursor-crosshair rounded-full shadow-md p-1 bg-white border border-[#e2e8f0]"
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onTouchMove={handleTouchMove}
            >
              <canvas
                ref={canvasRef}
                width={WHEEL_SIZE}
                height={WHEEL_SIZE}
                className="rounded-full block"
              />

              {/* Glowing Pointer Cursor */}
              <div
                className="absolute w-5 h-5 rounded-full border-2 border-white shadow-lg pointer-events-none -translate-x-1/2 -translate-y-1/2 transition-transform"
                style={{
                  left: cursorPos.x + 4,
                  top: cursorPos.y + 4,
                  backgroundColor: currentHex,
                  boxShadow: '0 0 0 1px rgba(0,0,0,0.3), 0 2px 6px rgba(0,0,0,0.4)',
                }}
              />
            </div>
            <p className="text-[11px] text-[#5a6a80] mt-3 whitespace-nowrap text-center">
              Click or drag inside the circle to choose any color.
            </p>
          </div>

          {/* Column 2: Brightness Slider, Active Hex & Values */}
          <div className="flex flex-col justify-between space-y-4">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-[#5a6a80]">
                Lightness & Tone
              </span>
              <div className="mt-2 space-y-1.5">
                <div className="flex items-center justify-between text-xs text-[#5a6a80]">
                  <span>Dark</span>
                  <span className="font-mono font-semibold text-[#0f1d33]">{hsl.l}%</span>
                  <span>Bright</span>
                </div>
                <input
                  type="range"
                  min="15"
                  max="85"
                  value={hsl.l}
                  onChange={(e) => handleLightnessChange(Number(e.target.value))}
                  className="w-full h-2.5 rounded-lg appearance-none cursor-pointer bg-gradient-to-r from-black via-current to-white"
                  style={{
                    color: hslToHex(hsl.h, hsl.s, 50),
                  }}
                />
              </div>
            </div>

            {/* Active Color Preview & Code Display */}
            <div className="bg-white rounded-xl border border-[#e2e8f0] p-4">
              <div className="flex items-center gap-3.5">
                <div
                  className="w-12 h-12 rounded-xl shadow-inner border border-black/10 shrink-0"
                  style={{ backgroundColor: currentHex }}
                />
                <div>
                  <div className="text-xs text-[#5a6a80] uppercase font-bold tracking-wider">
                    Selected Accent Color
                  </div>
                  <div className="text-xl font-mono font-extrabold text-[#0f1d33] uppercase">
                    {currentHex}
                  </div>
                </div>
              </div>
            </div>

            {/* Live UI Test Badges */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#5a6a80]">
                Live Preview Across CRM Elements
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="px-3 py-1.5 text-xs font-semibold text-white rounded-lg shadow-sm"
                  style={{ backgroundColor: currentHex }}
                >
                  Primary Button
                </button>
                <div
                  className="px-2.5 py-1 text-xs font-semibold rounded-lg border"
                  style={{
                    backgroundColor: `${currentHex}15`,
                    color: currentHex,
                    borderColor: `${currentHex}40`,
                  }}
                >
                  Active Status
                </div>
                <span
                  className="text-xs font-bold underline cursor-pointer"
                  style={{ color: currentHex }}
                >
                  Text Link
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* CIRCULAR LOGO STUDIO MODAL */}
      {showCropModal && cropImageSrc && cropImgElement && (
        <LogoCropModal
          imageSrc={cropImageSrc}
          imgElement={cropImgElement}
          accentColor={currentHex}
          companyName={companyName}
          isUploading={isUploadingLogo}
          onClose={() => {
            setShowCropModal(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
          }}
          onConfirm={handleApplyCropAndUpload}
        />
      )}

      {/* REMOVE LOGO CONFIRMATION MODAL */}
      {showRemoveConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={() => { if (!isRemovingLogo) setShowRemoveConfirm(false); }}
        >
          <BackCloses onBack={() => { if (!isRemovingLogo) setShowRemoveConfirm(false) }} />
          <div
            className="bg-white rounded-2xl border border-[#e8ecf2] shadow-2xl max-w-md w-full p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Remove Company Logo"
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-red-50 border border-red-200 flex items-center justify-center text-red-600 shrink-0">
                <Trash2 size={18} />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#0f1d33]">Remove Active Logo?</h3>
                <p className="text-xs text-[#5a6a80] mt-1 leading-relaxed">
                  This permanently deletes all logo and favicon files from Supabase Storage. Until you upload a new logo, the Website, CRM, BDCP Platform, favicons, emails, and receipts will show the monogram fallback.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#f1f4f8]">
              <button
                type="button"
                disabled={isRemovingLogo}
                onClick={() => setShowRemoveConfirm(false)}
                className="px-3.5 py-2 text-xs font-semibold text-[#5a6a80] bg-[#f8fafc] hover:bg-[#edf2f7] rounded-xl border border-[#e2e8f0]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isRemovingLogo}
                onClick={handleRemoveLogo}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {isRemovingLogo ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                {isRemovingLogo ? 'Deleting...' : 'Delete Everywhere'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MULTI-SURFACE LOGO PREVIEW MODAL */}
      {showPreviewModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150"
          onClick={() => setShowPreviewModal(false)}
        >
          <BackCloses onBack={() => setShowPreviewModal(false)} />
          <div
            className="bg-white rounded-2xl border border-[#e8ecf2] shadow-2xl max-w-lg w-full p-5 sm:p-6 space-y-5 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Logo Preview"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#f1f4f8]">
              <div className="flex items-center gap-2">
                <div
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-white"
                  style={{ backgroundColor: currentHex }}
                >
                  <Eye size={15} />
                </div>
                <h3 className="text-base font-bold text-[#0f1d33]">App-Wide Logo Preview</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPreviewModal(false)}
                className="crm-tap text-[#8a99ad] hover:text-[#0f1d33] p-1.5 rounded-lg hover:bg-[#f1f4f8] transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#5a6a80] block mb-1.5">
                  Website Navbar & Receipt
                </span>
                <div className="flex flex-col items-center justify-center p-5 bg-[#00291e] rounded-xl min-h-[112px] gap-2">
                  <BrandLogo src={logoUrl} name={companyName} size={56} />
                  <span className="text-[10px] text-white/75">Dark green surface</span>
                </div>
              </div>

              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#5a6a80] block mb-1.5">
                  CRM & BDCP Sidebars
                </span>
                <div className="flex flex-col items-center justify-center p-5 bg-white border border-[#e8ecf2] rounded-xl min-h-[112px] gap-2">
                  <div className="flex items-center gap-4">
                    <BrandLogo src={logoUrl} name={companyName} size={56} />
                    <BrandLogo src={logoUrl} name={companyName} size={32} />
                  </div>
                  <span className="text-[10px] text-[#5a6a80]">Expanded & collapsed</span>
                </div>
              </div>

              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#5a6a80] block mb-1.5">
                  Browser Tab Favicon
                </span>
                <div className="flex items-center justify-center p-5 bg-[#eef2f6] border border-[#dce3ec] rounded-xl min-h-[88px]">
                  <div className="inline-flex items-center gap-2 rounded-t-lg bg-white px-3 py-1.5 border border-[#dce3ec] shadow-2xs">
                    <BrandLogo src={logoUrl} name={companyName} size={18} />
                    <span className="text-xs font-semibold text-[#0f1d33]">{companyName || 'Bhuwanta'}</span>
                  </div>
                </div>
              </div>

              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#5a6a80] block mb-1.5">
                  Email & Login Card
                </span>
                <div className="flex items-center justify-center p-5 bg-[#f7f8fa] border border-[#e8ecf2] rounded-xl min-h-[88px]">
                  <BrandLogo src={logoUrl} name={companyName} size={52} />
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setShowPreviewModal(false)}
                className="px-4 py-2 text-xs font-semibold text-white rounded-xl shadow-xs hover:opacity-90 transition-all"
                style={{ backgroundColor: currentHex }}
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
