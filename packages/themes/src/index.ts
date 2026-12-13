export const themes = {
  lilac: { name: '라일락', accent: '#6451CE', ink: '#5742BD', soft: '#EEEBFF', dark: '#BDAFFF' },
  forest: { name: '포레스트', accent: '#067765', ink: '#046858', soft: '#DFF5ED', dark: '#73DEBD' },
  ocean: { name: '오션', accent: '#255FBC', ink: '#2358AB', soft: '#E6F0FF', dark: '#95C0FF' },
  terracotta: { name: '테라코타', accent: '#B04E3D', ink: '#A04433', soft: '#FCECD9', dark: '#FFB59E' },
}
export type Theme = keyof typeof themes
export const themeKeys = Object.keys(themes) as Theme[]
export type { Mode } from '@mingle/design-tokens'
