// One representative glyph per Fontsource unicode range. Keep the preload URLs,
// font-display policy and FontFaceSet.load requests in sync without loading the
// entire Korean font or downloading administrator-only ranges on the login page.
export const signInFonts = { 115: '밀', 116: '또', 117: '디', 118: '그', 119: '로', latin: 'A' }
export const memberFonts = { 110: '캘', 111: '젝', 112: '읽', 113: '룹', 114: '웨' }
export const managementFonts = { ...memberFonts, 105: '깁', 107: '괄', 109: '숫' }
