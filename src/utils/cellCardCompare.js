/**
 * Compare one cell card from the two data sources ('json' and 'api'), field by field,
 * for what a card shows.
 *
 * Every field is a list of items (a single value is a one-item list). Items are matched
 * between the two sides by a key, so a different order alone is not a difference.
 * Each item also has named parts that are compared (e.g. a marker gene's name, expression
 * and URI), and details shown under its text (e.g. the URI and the ID).
 * Then each item is:
 * - 'same':    on both sides, with the same parts
 * - 'changed': on both sides (same key), with some different parts
 *              (e.g. a marker gene with the same name and a different URI)
 * - 'only':    on this side only
 */

const EMPTY = '—';

const SOURCE_LABELS = { json: 'JSON', api: 'API' };

const compareText = (a, b) =>
  String(a || '').localeCompare(String(b || ''), undefined, {
    sensitivity: 'base',
    numeric: true,
  });

const asText = (value) => (value === null || value === undefined ? '' : String(value).trim());

const asArray = (value) => {
  if (Array.isArray(value)) return value;
  if (value === null || value === undefined || value === '') return [];
  return [value];
};

const toKey = (value) => asText(value).toLowerCase();

/**
 * A URI as the card links it: without an expression level after it (some JSON gene URIs
 * end with e.g. " high", which the card removes). Compared without http/https.
 */
const linkUri = (uri, expression = '') => {
  let text = asText(uri);
  const level = asText(expression);
  if (level && text.toLowerCase().endsWith(` ${level.toLowerCase()}`)) {
    text = text.slice(0, -(level.length + 1)).trim();
  }
  return text;
};
const uriKey = (uri) => toKey(uri).replace(/^https?:\/\//, '');

/** Items of plain values: the value is the key and the text. */
const textItems = (values) =>
  asArray(values)
    .map((value) =>
      typeof value === 'object' ? asText(value?.label || value?.uri) : asText(value),
    )
    .filter(Boolean)
    .map((text) => ({ key: toKey(text), text, parts: { text } }));

/** Linked cells are matched by id; their label and species are shown. */
const cellItems = (cells) =>
  asArray(cells)
    .filter((cell) => cell?.id || cell?.label)
    .map((cell) => {
      const id = asText(cell.id);
      const species = asText(cell.species);
      return {
        key: toKey(id || cell.label),
        text: asText(cell.label || id),
        details: [
          { label: 'ID', value: id || EMPTY },
          { label: 'Species', value: species || EMPTY },
        ],
        parts: { label: asText(cell.label), species: toKey(species) },
      };
    });

/**
 * Marker genes are matched by name (the API marks some as "<name> (indicator)").
 * A gene listed more than once (at different levels) is matched by name and level.
 * Compared by name, expression and URI (the gene's link on the card).
 * The API builds the URI from the gene's ID (NCBIGene:...), so the ID is only shown when
 * there is no URI, e.g. TEMPIND:Sstr2 (a temporary indicator). The JSON has no gene IDs.
 */
const geneName = (name) => toKey(name).replace(/\s*\(indicator\)$/, '');
const markerGeneItems = (genes) => {
  const list = asArray(genes)
    .map((gene) => ({
      name: asText(gene?.name),
      expression: asText(gene?.expression),
      uri: linkUri(gene?.uri, gene?.expression),
      id: asText(gene?.id),
    }))
    .filter((gene) => gene.name);
  const nameCounts = new Map();
  list.forEach(({ name }) =>
    nameCounts.set(geneName(name), (nameCounts.get(geneName(name)) || 0) + 1),
  );

  return list.map(({ name, expression, uri, id }) => {
    const text = expression ? `${name}^${expression}` : name;
    const key =
      nameCounts.get(geneName(name)) > 1
        ? `${geneName(name)}^${toKey(expression)}`
        : geneName(name);
    return {
      key,
      text,
      details: [
        { label: 'URI', value: uri || EMPTY },
        ...(!uri && id ? [{ label: 'ID', value: id }] : []),
      ],
      parts: { name, expression: toKey(expression), URI: uriKey(uri) },
    };
  });
};

/** Source data links are matched by URI; the label is shown with the URI under it. */
const linkItems = (links) =>
  asArray(links)
    .map((link) => (typeof link === 'object' ? link : { uri: link, label: link }))
    .filter((link) => link?.uri || link?.label)
    .map((link) => ({
      key: link.uri ? uriKey(link.uri) : toKey(link.label),
      text: asText(link.label || link.uri),
      details: [{ label: 'URI', value: asText(link.uri) || EMPTY }],
      parts: { label: asText(link.label) },
    }));

/**
 * label:       the section title, as on the card
 * items(card): the field's items
 * labelOnly:   a 'changed' item is not counted as a difference: the linked cells' labels
 *              and species come from their own cards, which are compared there
 */
const FIELDS = [
  { key: 'id', label: 'ID', items: (card) => textItems(card.id) },
  { key: 'preferredLabel', label: 'Title', items: (card) => textItems(card.preferredLabel) },
  { key: 'entity', label: 'Entity', items: (card) => textItems(card.entity) },
  { key: 'species', label: 'Species', items: (card) => textItems(card.species) },
  { key: 'circuitRole', label: 'Circuit role', items: (card) => textItems(card.circuitRole) },
  {
    key: 'neurotransmitter',
    label: 'Neurotransmitter',
    items: (card) => textItems(card.neurotransmitter),
  },
  { key: 'somaLocations', label: 'Soma locations', items: (card) => textItems(card.somaLocations) },
  {
    key: 'sensoryTerminalLocations',
    label: 'Sensory terminal locations',
    items: (card) => textItems(card.sensoryTerminalLocations),
  },
  {
    key: 'sensoryTerminalStructures',
    label: 'Sensory terminal structures',
    items: (card) => textItems(card.sensoryTerminalStructures),
  },
  {
    key: 'axonTerminalLocations',
    label: 'Axon terminal locations',
    items: (card) => textItems(card.axonTerminalLocations),
  },
  { key: 'markerGenes', label: 'Marker genes', items: (card) => markerGeneItems(card.markerGenes) },
  { key: 'creLine', label: 'Cre line', items: (card) => textItems(card.creLine) },
  {
    key: 'fiberTypeString',
    label: 'Axon phenotype',
    items: (card) => textItems(card.fiberTypeString),
  },
  {
    key: 'physiologyString',
    label: 'Physiology',
    items: (card) => textItems(card.physiologyString),
  },
  { key: 'source', label: 'Source', items: (card) => textItems(card.sourceNomenclatureLabel) },
  {
    key: 'relatedCells',
    label: 'Related species variants',
    items: (card) => cellItems(card.relatedCells),
    labelOnly: true,
  },
  {
    key: 'equivalentCells',
    label: 'Equivalent cell types',
    items: (card) => cellItems(card.equivalentCells),
    labelOnly: true,
  },
  { key: 'alertNotes', label: 'Alert notes', items: (card) => textItems(card.alertNotes) },
  { key: 'curatorNotes', label: 'Curator notes', items: (card) => textItems(card.curatorNotes) },
  { key: 'sourceData', label: 'Source data', items: (card) => linkItems(card.sourceData) },
];

/** Unique by key, sorted by text. */
function normalize(items) {
  const byKey = new Map();
  items.forEach((item) => {
    if (!byKey.has(item.key)) byKey.set(item.key, item);
  });
  return [...byKey.values()].sort((a, b) => compareText(a.text, b.text));
}

/** Whether two matched items differ in any of their parts. */
const itemsDiffer = (item, other) =>
  Object.keys({ ...item.parts, ...other.parts }).some(
    (part) => (item.parts?.[part] || '') !== (other.parts?.[part] || ''),
  );

function compareField(field, jsonCard, apiCard) {
  const jsonItems = jsonCard ? normalize(field.items(jsonCard)) : null;
  const apiItems = apiCard ? normalize(field.items(apiCard)) : null;

  if (!jsonItems || !apiItems) {
    const mark = (items) => items && items.map((item) => ({ ...item, status: 'only' }));
    return { json: mark(jsonItems), api: mark(apiItems), differs: true };
  }

  const mark = (items, others) => {
    const othersByKey = new Map(others.map((item) => [item.key, item]));
    return items.map((item) => {
      const other = othersByKey.get(item.key);
      if (!other) return { ...item, status: 'only' };
      return { ...item, status: itemsDiffer(item, other) ? 'changed' : 'same' };
    });
  };

  const json = mark(jsonItems, apiItems);
  const api = mark(apiItems, jsonItems);
  const differs = [...json, ...api].some(
    (item) => item.status === 'only' || (item.status === 'changed' && !field.labelOnly),
  );
  return { json, api, differs };
}

/**
 * @param {Object|null} jsonCard the card from the JSON, or null if it is not there
 * @param {Object|null} apiCard  the card from the API, or null if it is not there
 * @returns {Array<{key: string, label: string, json: Array<Object>|null,
 *          api: Array<Object>|null, differs: boolean}>}
 *          one row per field; `json` / `api` are the items
 *          ({ key, text, details: [{ label, value }], status }), null for a missing card.
 *          A field empty on both sides is left out.
 */
function compareCellCards(jsonCard, apiCard) {
  return FIELDS.map((field) => ({
    key: field.key,
    label: field.label,
    ...compareField(field, jsonCard, apiCard),
  })).filter((row) => row.json?.length || row.api?.length);
}

const escapeHtml = (text) =>
  String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

// Text in a Markdown table cell: no line breaks, and | escaped.
const escapeCell = (text) =>
  String(text)
    .replace(/\s*\n\s*/g, ' ')
    .replaceAll('|', '\\|');

/**
 * The comparison as a Markdown table. Fields and items that differ are in bold;
 * the items of a field are on separate lines (<br>).
 */
function comparisonToMarkdown({ title, summary, rows, missingNotes = {} }) {
  const item = ({ text, details = [], status }) => {
    const shown = details.map(({ label, value }) => `${label}: ${value}`).join(', ');
    const value = escapeCell(shown ? `${text} (${shown})` : text);
    return status === 'same' ? value : `**${value}**`;
  };
  const cell = (items, side) => {
    if (!items) return `_${escapeCell(missingNotes[side] || EMPTY)}_`;
    if (!items.length) return EMPTY;
    return items.map(item).join('<br>');
  };

  const lines = [
    `### ${escapeCell(title)}`,
    '',
    `${escapeCell(summary)} (differences in **bold**)`,
    '',
    `| Field | ${SOURCE_LABELS.json} | ${SOURCE_LABELS.api} |`,
    '| --- | --- | --- |',
    ...rows.map((row) => {
      const label = escapeCell(row.label);
      return `| ${row.differs ? `**${label}**` : label} | ${cell(row.json, 'json')} | ${cell(row.api, 'api')} |`;
    }),
  ];
  return lines.join('\n');
}

/**
 * Markdown for CopyToClipboard, which copies its content as HTML and as plain text:
 * the HTML shows the Markdown lines as text, and the plain text is the Markdown itself.
 * (CopyToClipboard drops the newlines from the HTML only, so each line ends with <br>.)
 */
function markdownToCopyContent(markdown) {
  return markdown
    .split('\n')
    .map((line) => `${escapeHtml(line)}<br>`)
    .join('\n');
}

export { EMPTY, SOURCE_LABELS, compareCellCards, comparisonToMarkdown, markdownToCopyContent };
