# 화면 캡처 도구

조사일 2026-12-22 · 범위: 표시를 그린 뒤 캡처 영역을 바꾸거나 자를 때 영역 밖 표시의 처리, 가림 방식. 앱을 실행하지 않고 공식 자료와 공개 소스로 확인했다.

## Flameshot

- 영역을 옮기거나 크기를 바꿔도 영역 값만 달라지고 표시 목록은 그대로 둔다. — [소스](https://github.com/flameshot-org/flameshot/blob/ef602a517080ba08ac98bdde43a44e9989b19105/src/widgets/capture/capturewidget.cpp#L1354-L1363)
- 표시는 전체 화면 위에 그리고, 결과를 만들 때만 영역대로 자른다. — [표시](https://github.com/flameshot-org/flameshot/blob/ef602a517080ba08ac98bdde43a44e9989b19105/src/widgets/capture/capturewidget.cpp#L1862-L1873), [결과](https://github.com/flameshot-org/flameshot/blob/ef602a517080ba08ac98bdde43a44e9989b19105/src/tools/capturecontext.cpp#L7-L14)
- 픽셀화는 기본적으로 가릴 영역 안쪽 대신 가장자리 색만 써서 원문을 복원할 수 없게 한다. — [소스](https://github.com/flameshot-org/flameshot/blob/ef602a517080ba08ac98bdde43a44e9989b19105/src/tools/pixelate/pixelatetool.cpp#L53-L62)

## Spectacle

- 영역을 확정할 때 이미지를 자르고, 영역 밖 표시는 지우지 않고 숨긴다. 자르기는 실행 취소 이력에 한 단계로 남는다. — [영역 확정](https://github.com/KDE/spectacle/blob/f7fb9407db0ceaae53a171bb061f6b9fd997e546/src/SpectacleCore.cpp#L176), [자르기 설명](https://github.com/KDE/kquickimageeditor/blob/68f88b8fb276e44f056230987560c16172d6b904/src/annotations/annotationdocument.h#L170-L173), [자르기 구현](https://github.com/KDE/kquickimageeditor/blob/68f88b8fb276e44f056230987560c16172d6b904/src/annotations/annotationdocument.cpp#L267-L299)

## ShareX

- 편집기에서 자르기를 실행하면 영역을 완전히 벗어난 표시만 지운다. 일부라도 걸친 표시는 전체를 남긴다. 자르기 전 상태를 이력에 저장한다. — [소스](https://github.com/ShareX/ShareX/blob/9a806cad31da045b8d474f406a2ddc20280a86df/ShareX.ImageEditor/Core/Editor/EditorCore.cs#L1679-L1745)
- 민감한 정보는 가리기보다 잘라 내는 편이 안전하고, 가린 뒤 확대해서 확인하라고 안내한다. — [이미지 편집기](https://getsharex.com/docs/image-editor)

## CleanShot X

- 자른 뒤 영역 밖 표시의 처리: 확인 못 함.
- 픽셀화에 무작위 값을 더하고(3.5, 2021-02) Pixelate·Secure Blur 보안을 개선했다(4.2, 2022-03). — [변경 기록](https://cleanshot.com/changelog)

## Snagit

- 자르면 영역 밖 이미지를 지우며, `.snagx` 파일에서는 잘린 내용을 되살릴 수 있다. 영역 밖 표시의 처리는 확인 못 함. — [자르기](https://www.techsmith.com/learn/tutorials/snagit/crop/), [기능 소개](https://www.techsmith.com/snagit/features/crop-image/)

## 확인 필요

- Snipaste, macOS 마크업: 영역 밖 표시의 처리를 설명한 공식 자료를 찾지 못했다.
