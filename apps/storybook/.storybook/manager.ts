import { addons } from 'storybook/manager-api'
import { create } from 'storybook/theming'

addons.setConfig({
  theme: create({
    base: 'light',
    brandTitle: '밍글 디자인 시스템',
    brandUrl: './',
    brandTarget: '_self',
    colorPrimary: '#6451CE',
    colorSecondary: '#5742BD',
    appBg: '#F8F9FC',
    appBorderColor: '#E8E9F0',
    appBorderRadius: 10,
    textColor: '#232537',
    fontBase: '"Apple SD Gothic Neo", "Malgun Gothic", sans-serif',
  }),
})
