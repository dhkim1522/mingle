import ts from 'typescript'

// What counts as explanatory copy (docs/working-agreements.md#설명-문구). Shared by the mockup check and
// the product copy test so that a mockup and the product are held to the same rule.

// A sentence ('…포함돼요.') or an input rule written as a phrase ('영문 소문자로 시작하는 3~32자').
const sentence = /[가-힣](?<!필|중|개|수)요(?=$|[\s.,!?)’”"'])|[가-힣][다까오](?=$|[.!?])/
const rule =
  /\d\s*[~–-]\s*\d+\s*자|\d+자\s*(?:이상|이하|이내|까지)|사용\s*(?:가능|불가)|기준(?:이에요|입니다|\s*$|\s*[·,)])/
// A short empty state such as '등록된 팀이 없어요.' stays.
const empty = /^[^.]{1,24}[이가] 없어요\.?$/
export const tidy = (text) => String(text).replace(/\s+/g, ' ').trim()
export function isNote(text) {
  const t = tidy(text)
  return t.split(' ').length > 1 && !empty.test(t) && (sentence.test(t) || rule.test(t))
}

// Names of controls, headings, errors and empty states are not explanations.
const named = /^(?:button|a|option|h[1-6]|th|legend|summary|title|Button|IconButton|FieldError|EmptyState)$/
const wording = /^(?:aria-|className$|placeholder$|alt$|id$|key$|label$|title$|name$|value$|type$|role$)/

// Explanations handed over as data: { label: '…', hint: '…' }
const explains = /^(?:hint|description|help|note|notice)$/
const joins = new Set([
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
  ts.SyntaxKind.PlusToken,
])

/** Explanatory copy written in a .tsx file: element text, and strings shown through children or props. */
export function notesIn(source, file = 'screen.tsx') {
  const root = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const found = new Set()
  const add = (text) => isNote(text) && found.add(tidy(text))
  const template = (node) => node.head.text + node.templateSpans.map((s) => '…' + s.literal.text).join('')
  const constants = new Map()
  const collect = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
      constants.set(node.name.text, [...(constants.get(node.name.text) ?? []), node.initializer])
    ts.forEachChild(node, collect)
  }
  collect(root)
  // Strings an expression can put on screen: 'a', `a ${b}`, x ? 'a' : 'b', x && 'a', a constant, list.map().
  function strings(node) {
    if (ts.isIdentifier(node) && constants.has(node.text)) {
      // The same name in two components: every value counts.
      const values = constants.get(node.text)
      constants.delete(node.text)
      values.forEach(strings)
    }
    if (ts.isCallExpression(node)) for (const f of node.arguments.filter(ts.isArrowFunction)) strings(f.body)
    if (ts.isStringLiteralLike(node)) add(node.text)
    else if (ts.isTemplateExpression(node)) add(template(node))
    else if (ts.isConditionalExpression(node)) [node.whenTrue, node.whenFalse].forEach(strings)
    else if (ts.isBinaryExpression(node) && joins.has(node.operatorToken.kind))
      [node.left, node.right].forEach(strings)
    else if (ts.isParenthesizedExpression(node)) strings(node.expression)
  }
  const alerts = (opening) =>
    opening.attributes.properties.some((p) => /^(?:role="alert"|tone="danger")$/.test(p.getText(root)))
  function visit(node) {
    const opening = ts.isJsxElement(node)
      ? node.openingElement
      : ts.isJsxSelfClosingElement(node)
        ? node
        : null
    if (opening && (alerts(opening) || opening.tagName.getText(root) === 'EmptyState')) return
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      const tag = ts.isJsxElement(node) ? node.openingElement.tagName.getText(root) : ''
      if (!named.test(tag)) {
        // Text split by values reads as one sentence: {name}님에게 보내요 → …님에게 보내요
        let line = ''
        for (const child of node.children) {
          if (ts.isJsxText(child)) line += child.text
          else if (ts.isJsxExpression(child) && child.expression) {
            strings(child.expression)
            line += '…'
          } else if (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child)) {
            const inline =
              ts.isJsxElement(child) &&
              /^(?:b|strong|em|span)$/.test(child.openingElement.tagName.getText(root))
            if (inline) line += child.children.map((c) => (ts.isJsxText(c) ? c.text : '…')).join('')
            else {
              add(line)
              line = ''
            }
          }
        }
        add(line)
      }
    } else if (ts.isPropertyAssignment(node) && explains.test(node.name.getText(root))) {
      strings(node.initializer)
    } else if (ts.isJsxAttribute(node) && node.initializer && !wording.test(node.name.getText(root))) {
      const value = ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer
      if (value) strings(value)
    }
    ts.forEachChild(node, visit)
  }
  visit(root)
  return [...found]
}
