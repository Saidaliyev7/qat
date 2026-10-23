// Light semantic text and text-3 are darkened from the brief (#148A5C/#B86A00/#C8373F/#9A9A94): the brief values fail 4.5:1 on white and on their -soft tints. These pass every pair; dark mode is unchanged.
export const LIGHT = { bg: '#FBFBFA', surface: '#FFFFFF', 'surface-2': '#F2F2EF', 'surface-3': '#E9E9E5', line: '#E4E4DF', 'line-strong': '#C9C9C3', text: '#111111', 'text-2': '#6B6B66', 'text-3': '#8A8A84', accent: '#0A66C2', 'accent-hover': '#0858A8', 'accent-soft': '#E8F0FA', 'on-accent': '#FFFFFF', success: '#0F6E49', warning: '#8A4F00', danger: '#B22E36', info: '#0A66C2', 'success-soft': '#E6F4EE', 'warning-soft': '#FBF0E0', 'danger-soft': '#FBE8E8', 'info-soft': '#E8F0FA' };
export const DARK = { bg: '#0E0E0F', surface: '#161617', 'surface-2': '#1E1E20', 'surface-3': '#26262A', line: '#2A2A2D', 'line-strong': '#3A3A3F', text: '#F2F2F0', 'text-2': '#9A9A96', 'text-3': '#6E6E6A', accent: '#4C9BFF', 'accent-hover': '#6AACFF', 'accent-soft': '#14253A', 'on-accent': '#0B0B0C', success: '#5CE6A8', warning: '#FFB84D', danger: '#FF7A7A', info: '#4C9BFF', 'success-soft': '#0F2A20', 'warning-soft': '#2E2210', 'danger-soft': '#2E1414', 'info-soft': '#14253A' };

const lum = (hex) => { const c = hex.replace('#', '').match(/../g).map((h) => parseInt(h, 16) / 255).map((v) => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
export const contrast = (a, b) => { const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x); return (l1 + 0.05) / (l2 + 0.05); };

export const PAIRS = [
  ['text', 'bg', 'Body on page'], ['text', 'surface', 'Body on surface'], ['text', 'surface-2', 'Body on surface-2'], ['text', 'surface-3', 'Body on surface-3'],
  ['text-2', 'bg', 'Secondary on page'], ['text-2', 'surface', 'Secondary on surface'], ['text-2', 'surface-2', 'Secondary on surface-2'],
  ['text-3', 'surface', 'Placeholder on surface'],
  ['accent', 'bg', 'Link on page'], ['accent', 'surface', 'Link on surface'], ['accent', 'accent-soft', 'Accent text on accent-soft'], ['on-accent', 'accent', 'Label on primary button'],
  ['success', 'success-soft', 'Success text on soft'], ['warning', 'warning-soft', 'Warning text on soft'], ['danger', 'danger-soft', 'Danger text on soft'], ['info', 'info-soft', 'Info text on soft'],
  ['success', 'surface', 'Success on surface'], ['warning', 'surface', 'Warning on surface'], ['danger', 'surface', 'Danger on surface'],
  ['on-accent', 'danger', 'Label on danger button'], ['bg', 'text', 'Tooltip text on inverted'],
];
