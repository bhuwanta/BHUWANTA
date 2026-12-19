/** CRM theme colours (ported from the Mee Sampadha CRM). Per user; applied as CSS variables on the CRM shell. */

export interface ColorPalette {
  id: string;
  name: string;
  primary: string;      // Main dark tone (sidebar, headers)
  accent: string;       // Accent tone (gold, blue, green, etc.)
  accentHover: string;
  accentBg: string;     // Soft light background
  previewGradient: string;
}

export const COLOR_PALETTES: ColorPalette[] = [
  {
    id: 'gold',
    name: 'Executive Gold',
    primary: '#0f1d33',
    accent: '#c4a55a',
    accentHover: '#b39449',
    accentBg: '#fffdfa',
    previewGradient: 'from-[#0f1d33] to-[#c4a55a]',
  },
  {
    id: 'emerald',
    name: 'Emerald Wealth',
    primary: '#064e3b',
    accent: '#10b981',
    accentHover: '#059669',
    accentBg: '#ecfdf5',
    previewGradient: 'from-[#064e3b] to-[#10b981]',
  },
  {
    id: 'sapphire',
    name: 'Royal Sapphire',
    primary: '#1e3a8a',
    accent: '#3b82f6',
    accentHover: '#2563eb',
    accentBg: '#eff6ff',
    previewGradient: 'from-[#1e3a8a] to-[#3b82f6]',
  },
  {
    id: 'violet',
    name: 'Electric Violet',
    primary: '#3b0764',
    accent: '#8b5cf6',
    accentHover: '#7c3aed',
    accentBg: '#f5f3ff',
    previewGradient: 'from-[#3b0764] to-[#8b5cf6]',
  },
  {
    id: 'crimson',
    name: 'Ruby Crimson',
    primary: '#4c0519',
    accent: '#e11d48',
    accentHover: '#be123c',
    accentBg: '#fff1f2',
    previewGradient: 'from-[#4c0519] to-[#e11d48]',
  },
  {
    id: 'amber',
    name: 'Midnight Amber',
    primary: '#18181b',
    accent: '#f59e0b',
    accentHover: '#d97706',
    accentBg: '#fffbeb',
    previewGradient: 'from-[#18181b] to-[#f59e0b]',
  },
  {
    id: 'teal',
    name: 'Ocean Teal',
    primary: '#134e4a',
    accent: '#14b8a6',
    accentHover: '#0d9488',
    accentBg: '#f0fdfa',
    previewGradient: 'from-[#134e4a] to-[#14b8a6]',
  },
  {
    id: 'slate',
    name: 'Titanium Slate',
    primary: '#0f172a',
    accent: '#0284c7',
    accentHover: '#0369a1',
    accentBg: '#f8fafc',
    previewGradient: 'from-[#0f172a] to-[#0284c7]',
  },
];

export interface ThemeSettings {
  paletteId: string
  /** Optional custom colours (#rrggbb). Override the palette's accent / dark tone. */
  customAccent?: string
  customPrimary?: string
}

export const DEFAULT_THEME: ThemeSettings = { paletteId: 'gold' }
export const THEME_CACHE_KEY = 'crm_theme_v1'
export const THEME_EVENT = 'crm:theme'
const HEX = /^#[0-9a-fA-F]{6}$/

export function isHex(v: unknown): v is string { return typeof v === 'string' && HEX.test(v) }

/** Validates untrusted input into a safe ThemeSettings. */
export function sanitizeTheme(input: any): ThemeSettings {
  const palette = COLOR_PALETTES.find(p => p.id === input?.paletteId) ? input.paletteId : 'gold'
  const out: ThemeSettings = { paletteId: palette }
  if (isHex(input?.customAccent)) out.customAccent = input.customAccent.toLowerCase()
  if (isHex(input?.customPrimary)) out.customPrimary = input.customPrimary.toLowerCase()
  return out
}

/** CSS variable values for the CRM shell. */
export function themeVars(t: ThemeSettings): Record<string, string> {
  const p = COLOR_PALETTES.find(x => x.id === t.paletteId) || COLOR_PALETTES[0]
  return { '--crm-primary': t.customPrimary || p.primary, '--crm-accent': t.customAccent || p.accent }
}
