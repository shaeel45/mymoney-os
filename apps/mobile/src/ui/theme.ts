/** Design tokens for MyMoney OS: deep navy ground, charcoal surfaces, one emerald accent on data and the primary action. */
export const colors = {
  bg: '#080E1C',
  bgSoft: '#0C1426',
  surface: '#111A2E',
  raised: '#172338',
  raisedHigh: '#1E2C45',
  border: '#1D2A41',
  borderStrong: '#2A3A56',
  text: '#F4F7FB',
  textDim: '#C6CFDD',
  muted: '#8E9BB0',
  faint: '#6B7890',
  accent: '#3DDC97',
  accentDim: '#2BC488',
  accentSoft: 'rgba(61, 220, 151, 0.12)',
  accentBorder: 'rgba(61, 220, 151, 0.34)',
  onAccent: '#04261A',
  danger: '#FF7A8A',
  dangerSoft: 'rgba(255, 122, 138, 0.12)',
  dangerBorder: 'rgba(255, 122, 138, 0.34)',
  warn: '#F7C15C',
  warnSoft: 'rgba(247, 193, 92, 0.12)',
  warnBorder: 'rgba(247, 193, 92, 0.32)',
  info: '#7CB8FF',
  infoSoft: 'rgba(124, 184, 255, 0.12)',
  overlay: 'rgba(2, 6, 14, 0.72)',
  white: '#FFFFFF',
} as const;

export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 20, xxl: 24, xxxl: 32 } as const;

export const radius = { sm: 10, md: 14, lg: 18, xl: 22, full: 999 } as const;

export const fonts = {
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
} as const;

export const shadow = {
  float: {
    shadowColor: '#000000',
    shadowOpacity: 0.35,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 10,
  },
  toast: {
    shadowColor: '#000000',
    shadowOpacity: 0.4,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
} as const;
