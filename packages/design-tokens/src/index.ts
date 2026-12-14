export const space = [4, 8, 12, 16, 20, 24, 32, 40, 48, 64]
export const radii = [6, 10, 12, 16, 18, 24]
export const typeScale = [
  { role: 'page', name: '화면 제목', size: 24, weight: 700, line: 36 },
  { role: 'section', name: '섹션 제목', size: 20, weight: 700, line: 30 },
  { role: 'message', name: '대화 본문', size: 16, weight: 400, line: 26 },
  { role: 'body', name: '목록과 입력', size: 14, weight: 500, line: 22 },
  { role: 'caption', name: '시간과 상태', size: 12, weight: 500, line: 18 },
  { role: 'group', name: '항목 제목', size: 16, weight: 700, line: 24 },
  { role: 'helper', name: '보조 정보', size: 13, weight: 400, line: 20 },
]
export const motion = { quick: 120, base: 180, panel: 240 }
export const layout = { nav: 94, list: 262, drawer: 444, management: 278, compact: 1024, split: 1280 }
export const modes = {
  light: {
    ink: '#232537',
    muted: '#64677D',
    line: '#E8E9F0',
    surface: '#FFFFFF',
    canvas: '#F8F9FC',
    soft: '#F3F4F9',
    success: '#087359',
    warning: '#985309',
    danger: '#B12C47',
    shadow: '0 12px 40px #24234215',
  },
  dark: {
    ink: '#F3F3FC',
    muted: '#B0B3CD',
    line: '#3B3D52',
    surface: '#202133',
    canvas: '#151624',
    soft: '#2B2C41',
    success: '#79DEC1',
    warning: '#FFCC87',
    danger: '#FF99AC',
    shadow: '0 12px 40px #08091955',
  },
}
export type Mode = keyof typeof modes
export const tokens = { space, radii, typeScale, motion, layout, modes }
