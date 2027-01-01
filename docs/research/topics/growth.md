# 사용자와 자료가 늘 때의 동작

확인: 2027-01-01. 관련 이슈: [#293](https://github.com/dhkim1522/mingle/issues/293)

## 완료한 업무

- **Linear** 팀마다 정한 기간이 지나면 닫은 이슈를 자동으로 보관하고, 팀의 보관함에서 다시 본다. — [Linear 문서](https://linear.app/docs/delete-archive-issues)
- **Jira** 팀 관리형 칸반은 완료 이슈가 14일 뒤 보드에서 빠진다고 기능 요청 글에 적혀 있다. 요청이 해결로 닫혀 지금 동작은 확인하지 못했다. — [Atlassian 이슈](https://jira.atlassian.com/browse/JRACLOUD-85712)

## 로그인 시도 한도

- **Auth0** 접속한 IP마다 실패한 로그인만 센다. — [Auth0 문서](https://auth0.com/docs/secure/attack-protection/suspicious-ip-throttling)
- **Microsoft Entra** 계정마다 실패 10회에 60초 잠그고, 반복되면 길어진다. 익숙한 위치와 낯선 위치를 따로 센다. — [Microsoft 문서](https://learn.microsoft.com/en-us/entra/identity/authentication/howto-password-smart-lockout)

## 켜 둔 화면과 새 배포

- **Vercel** 열려 있는 화면의 요청은 그 화면을 준 배포로 보내고, 새로고침하면 최신 배포를 준다. 기본 유지 기간은 Pro 12시간, Enterprise 1일이다. — [Vercel 문서](https://vercel.com/docs/skew-protection)
