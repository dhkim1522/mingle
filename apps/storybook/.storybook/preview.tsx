import type { Preview } from '@storybook/react-vite'
import { themeKeys, themes } from '@mingle/themes'
import '@fontsource-variable/noto-sans-kr'
import '@mingle/ui/styles.css'
import './preview.css'

const preview: Preview = {
  globalTypes: {
    theme: {
      description: '고객사 강조 색상',
      toolbar: {
        title: '테마',
        dynamicTitle: true,
        items: themeKeys.map((value) => ({ value, title: themes[value].name })),
      },
    },
    mode: {
      description: '화면 모드',
      toolbar: {
        title: '화면 모드',
        dynamicTitle: true,
        items: [
          { value: 'light', title: '밝게' },
          { value: 'dark', title: '어둡게' },
        ],
      },
    },
  },
  initialGlobals: { theme: 'lilac', mode: 'light' },
  decorators: [
    (Story, { globals, parameters }) => {
      // Portaled dialogs and tooltips live outside the story's React root.
      const root = document.documentElement
      root.lang = 'ko'
      root.dataset.theme = globals.theme
      root.dataset.mode = globals.mode
      return parameters.layout === 'fullscreen' ? (
        <Story />
      ) : (
        <div className="ms-demo">
          <Story />
        </div>
      )
    },
  ],
  parameters: {
    layout: 'centered',
    backgrounds: { disable: true },
    controls: { expanded: true, sort: 'requiredFirst' },
    options: {
      storySort: { order: ['기본 요소', '입력과 선택', '피드백', '탐색과 목록', '업무 패턴', '화면 예시'] },
    },
  },
}

export default preview
