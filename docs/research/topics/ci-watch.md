# CI가 느려진 것을 알아채는 방법

조사일 2027-01-02 · 범위: 실행 시간 감시와 자동 조정. 공식 문서와 공개 이슈로 확인했고 직접 써 보지는 않았다.

| 항목 | 다른 서비스 | 밍글(조사 당시) | 판단 |
| --- | --- | --- | --- |
| 측정 | GitHub: 작업별 평균 실행 시간, 대기 시간, 실패율 [문서](https://docs.github.com/en/actions/concepts/metrics) | 필요할 때 사람이 요청 | 확정(2027-01-02): 병합하고 배포를 확인한 뒤 작업 세션에서 재기 |
| 알림 | Datadog: 정한 시간이나 실패율을 넘으면 알림 [블로그](https://www.datadoghq.com/blog/configure-pipeline-alerts-with-ci-monitors/). Buildkite: 일정 기간의 시험 시간이 기준을 넘으면 감지 [변경 기록](https://buildkite.com/resources/changelog/349-duration-threshold-monitor-for-test-engine-workflows/). GitLab: 3개월 이동 평균에서 ±10% 벗어나면 알리자는 제안, 적용 여부는 확인 못 함 [이슈](https://gitlab.com/gitlab-org/gitlab/-/issues/361665) | 없음 | 확정(2027-01-02): 기준을 넘을 때만 에이전트가 개선안을 제안 |
| 자동 조정 | CircleCI: 지난 실행 시간으로 시험을 고르게 나눔 [문서](https://circleci.com/docs/guides/optimize/parallelism-faster-jobs/) | 제품 검사를 손으로 두 묶음으로 나눔 | 검토 중: 검사가 앞 검사의 자료를 이어 써서 지금은 적용할 수 없음 |
