import { Badge, Disclosure, Notice } from '@mingle/ui'
import { ArrowRight } from 'lucide-react'
import { Fragment } from 'react'
import type { PersonLabel } from './business-common'
import { comparePolicy, type Item, type Line, policyItems, type PolicyRules } from './policy-changes'

function Lines({ lines }: { lines: Line[] }) {
  return lines.map((line, i) => (
    <span className="biz-diff-line" key={String(i)}>
      {line.map((part, j) =>
        part.gone ? (
          <Fragment key={String(j)}>
            {/* A line through the dot between two values would read as a dash. */}
            {part.text.split(' · ').map((value, k) => (
              <Fragment key={String(k)}>
                {k > 0 && ' · '}
                <s>{value}</s>
              </Fragment>
            ))}
            {!line[j + 1]?.gone && <span className="msw-sr">(삭제됨)</span>}
          </Fragment>
        ) : (
          part.text
        ),
      )}
    </span>
  ))
}
function Items({ items }: { items: Item[] }) {
  return (
    <div className="biz-diff">
      <ul>
        {items.map((item, i) => (
          <li className="biz-diff-row biz-diff-pair" key={item.name + String(i)}>
            <span className="biz-diff-name">{item.name}</span>
            <span>
              <Lines lines={item.lines} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

type Props = {
  title: string
  original: { rules: PolicyRules | null; version: number }
  next: PolicyRules
  /** Those who left included. */
  names: PersonLabel[]
  /** The chosen teams no longer share one version to compare with. */
  split: boolean
  /** Length of a working day, to show amounts of leave in days. */
  dailyMinutes?: number
}
/** One policy in the review before publishing: the items that change, then the untouched ones folded. */
export function PolicyReview({ title, original, next, names, split, dailyMinutes }: Props) {
  const compared =
    !split && original.rules ? comparePolicy(original.rules, next, names, dailyMinutes) : undefined
  return (
    <section className="biz-separator biz-review">
      <div className="biz-review-title">
        <h3>{title}</h3>
        {!split && <Badge tone="neutral">{compared ? `${compared.changed.length}개 변경` : '첫 발행'}</Badge>}
      </div>
      {split ? (
        <Notice tone="warning">조직별 정책이 변경됐어요. 적용 대상을 다시 선택해 주세요.</Notice>
      ) : compared ? (
        <>
          <div className="biz-diff">
            {/* Every value below names its own side, so the column titles are only for the eye. */}
            <div className="biz-diff-row biz-diff-head" aria-hidden="true">
              <span>항목</span>
              <span>기존 v{original.version}</span>
              <span />
              <span>변경 후</span>
            </div>
            <ul>
              {compared.changed.map((item, i) => (
                <li className="biz-diff-row" key={item.name + String(i)}>
                  <span className="biz-diff-name">
                    {item.name}
                    {item.scope && <small>{item.scope}</small>}
                  </span>
                  <span className="biz-diff-old">
                    <span className="msw-sr">기존 </span>
                    <Lines lines={item.before} />
                  </span>
                  <ArrowRight size={16} aria-hidden="true" />
                  <span className="biz-diff-new">
                    <span className="msw-sr">변경 후 </span>
                    <Lines lines={item.after} />
                  </span>
                </li>
              ))}
            </ul>
          </div>
          {compared.same.length > 0 && (
            <Disclosure className="biz-same" label={`그대로인 항목 ${compared.same.length}개`}>
              <Items items={compared.same} />
            </Disclosure>
          )}
        </>
      ) : (
        <Items items={policyItems(next, names, dailyMinutes)} />
      )}
    </section>
  )
}
