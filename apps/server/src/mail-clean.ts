import sanitize from 'sanitize-html'

// The screen cleans the original of an answer before it sends it, and again before it shows one. The mail may
// also leave the company, so what is stored never depends on the screen having done so.
const tags =
  'a abbr address article aside b bdi bdo big blockquote br caption center cite code col colgroup dd del details dfn div dl dt em figcaption figure font footer h1 h2 h3 h4 h5 h6 header hr i img ins kbd li main mark nav ol p pre q rp rt ruby s samp section small span strike strong style sub summary sup table tbody td tfoot th thead time tr tt u ul var wbr'
const attributes =
  'style class id dir lang title align valign width height bgcolor color face size border cellpadding cellspacing colspan rowspan scope span start type value reversed nowrap hspace vspace alt datetime'
// Everything inside these goes too. Of any other tag not listed above only the text stays.
const gone =
  'script title iframe frameset object applet portal select textarea button audio video template noscript noembed noframes xmp plaintext svg math option'

/** Nothing a style can load from outside. An escape could spell one of these names another way. */
const style = (css: string) =>
  css
    .replaceAll('\\', '')
    .replace(/@import\b[^;]*;?/gi, '')
    .replace(/(?:-webkit-)?image-set\s*\(/gi, 'none(')
    .replace(/(?:src|url)\s*\((?!\s*["']?\s*data:image\/(?!svg))/gi, 'none(')

/** The original a mail answers or forwards, without what could run, load or send anything. */
export function cleanOriginal(html: string) {
  return sanitize(html, {
    allowedTags: tags.split(' '),
    allowedAttributes: { '*': attributes.split(' '), a: ['href', 'target', 'rel'], img: ['src'] },
    nonTextTags: gone.split(' '),
    // A letter's own styles stay. They are cleaned here and below.
    allowVulnerableTags: true,
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesByTag: { img: ['data'] },
    allowProtocolRelative: false,
    transformTags: {
      '*': (tagName, attribs) => ({
        tagName,
        attribs: attribs.style ? { ...attribs, style: style(attribs.style) } : attribs,
      }),
    },
    exclusiveFilter: ({ tag, attribs }) =>
      tag === 'img' && !/^data:image\/(?!svg)/i.test(attribs.src?.trim() ?? ''),
  }).replace(/(<style[^>]*>)([^<]*)(<\/style>)/gi, (_, open, css, close) => open + style(css) + close)
}
