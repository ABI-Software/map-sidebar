/**
 * Compare one cell type from the two data sources, field by field, with the values exactly
 * as each API returns them (this comparison is for the people who maintain the data):
 * - NervoSensus ('json'): the fields of the cell type in the NervoSensus data
 * - SCKAN ('api'): the cell precision query 40 row (queries 33-35 in one), and the
 *   query 39 labels of its taxa and phenotypes (`card.apiRecord`, see cellPrecision.js)
 * Nothing is renamed, trimmed or derived; the cards may show the values more readably.
 *
 * Every field is a list of items (a single value is a one-item list). Items are paired
 * between the two sides by a key, so a different order alone is not a difference.
 * Each item has parts that are compared (exactly, but a URI without http/https), and
 * details that are shown but not compared (e.g. an ID only one of the APIs has).
 * Then each item is:
 * - 'same':    on both sides, with the same parts
 * - 'changed': on both sides (same key), with some different parts
 * - 'only':    on this side only
 * A field that one API does not have at all is shown for the other one, and is not a
 * difference (e.g. SCKAN's long label, NervoSensus's preferred label).
 */

import { CELL_CARDS_DATA_SOURCE_NAMES } from '../services/cellCardsDataSource.js';

const EMPTY = '—';

// The column order: NervoSensus, then SCKAN.
const SOURCE_LABELS = {
  json: CELL_CARDS_DATA_SOURCE_NAMES.json,
  api: CELL_CARDS_DATA_SOURCE_NAMES.api,
};

// SCKAN query 40 types (as in cellPrecision.js).
const ATTRIBUTE = {
  GENE: 'ilxtr:hasNucleicAcidExpressionPhenotype',
  EXPRESSION: 'ilxtr:hasExpressionPhenotype',
  AXON: 'ilxtr:hasAxonPhenotype',
  SENSORY_STRUCTURE: 'ilxtr:hasAxonSensorySubcellularStructure',
  THRESHOLD: 'ilxtr:hasThresholdPhenotype',
  ADAPTATION: 'ilxtr:hasAdaptationPhenotype',
  FUNCTIONAL: 'ilxtr:hasFunctionalPhenotype',
  NEUROTRANSMITTER: 'ilxtr:hasNeurotransmitterPhenotype',
  CIRCUIT: 'ilxtr:isMemberOfCircuit',
  DRIVER: 'ilxtr:hasDriverExpressionConstitutivePhenotype',
};
const LOCATION = {
  SOMA: 'ilxtr:hasSomaLocatedIn',
  SENSORY_TERMINAL: 'ilxtr:hasAxonSensorySubcellularElementIn',
  PRESYNAPTIC_TERMINAL: 'ilxtr:hasAxonPresynapticElementIn',
};
const isExpressionLevel = (id) => /^ilxtr:\w+Expression$/.test(String(id || ''));

const compareText = (a, b) =>
  String(a || '').localeCompare(String(b || ''), undefined, {
    sensitivity: 'base',
    numeric: true,
  });

const asText = (value) => (value === null || value === undefined ? '' : String(value));
const asArray = (value) => {
  if (Array.isArray(value)) return value;
  if (value === null || value === undefined || value === '') return [];
  return [value];
};
const toKey = (value) => asText(value).trim().toLowerCase();
// Links are the same with http or https (they open the same page).
const uriKey = (uri) => toKey(uri).replace(/^https?:\/\//, '');

/** Plain values: the text is the value, compared exactly. */
const textItems = (values) =>
  asArray(values)
    .map(asText)
    .filter((text) => text.trim())
    .map((text) => ({ key: toKey(text), text, parts: { text } }));

/** Labelled terms (SCKAN), e.g. a location: its label, with its id shown (not compared). */
const termItems = (terms) =>
  terms
    .filter((term) => asText(term.label).trim() || asText(term.id).trim())
    .map(({ id, label }) => {
      const text = asText(label) || asText(id);
      return {
        key: toKey(text),
        text,
        details: id && id !== text ? [{ label: 'ID', value: id }] : [],
        parts: { text },
      };
    });

/** Links, compared by URI; a label is shown when the API has one (not compared). */
const linkItems = (links) =>
  links
    .filter((link) => asText(link.uri).trim() || asText(link.label).trim())
    .map(({ uri, label }) => {
      const text = asText(label) || asText(uri);
      return {
        key: uri ? uriKey(uri) : toKey(label),
        text,
        details: label && uri ? [{ label: 'URI', value: uri }] : [],
        parts: { URI: uriKey(uri) },
      };
    });

/** Cell type references, compared by id; a label is shown when the API has one. */
const cellRefItems = (refs) =>
  refs
    .filter((ref) => asText(ref.id).trim())
    .map(({ id, label }) => ({
      key: toKey(id),
      text: asText(label) || asText(id),
      details: label ? [{ label: 'ID', value: id }] : [],
      parts: { id: toKey(id) },
    }));

/**
 * Marker genes, paired by name ("Sstr2" with SCKAN's "Sstr2 (indicator)"), compared by
 * name and expression. The URI (NervoSensus) or ID (SCKAN) is shown, not compared: each
 * API has only one of them.
 */
const geneName = (name) => toKey(name).replace(/\s*\(indicator\)$/, '');
const geneItems = (genes) => {
  const nameCounts = new Map();
  genes.forEach(({ name }) =>
    nameCounts.set(geneName(name), (nameCounts.get(geneName(name)) || 0) + 1),
  );
  return genes
    .filter((gene) => asText(gene.name).trim())
    .map(({ name, expression, uri, id }) => {
      const text = expression ? `${name}^${expression}` : asText(name);
      const pairKey =
        nameCounts.get(geneName(name)) > 1
          ? `${geneName(name)}^${toKey(expression)}`
          : geneName(name);
      return {
        key: pairKey,
        text,
        details: [
          ...(uri !== undefined ? [{ label: 'URI', value: asText(uri) || EMPTY }] : []),
          ...(id !== undefined ? [{ label: 'ID', value: asText(id) || EMPTY }] : []),
        ],
        parts: { name: asText(name), expression: asText(expression) },
      };
    });
};

// ---- SCKAN: from the query 40 row (card.apiRecord) ----

const sckanAttributes = (record, type) =>
  asArray(record?.descriptive_attribute)
    .filter((attribute) => attribute?.[0] === type)
    .map(([, , id, label]) => ({ id, label }));

const sckanNodes = (record, type) =>
  asArray(record?.node)
    .filter((node) => node?.[0] === type)
    .map(([, , id, label]) => ({ id, label }));

/** Terms the row has by id only (taxa, phenotypes), with their query 39 labels. */
const sckanLabelled = (record, ids) =>
  asArray(ids).map((id) => ({ id, label: record?.termLabels?.[id] || '' }));

/** Genes with their expression level: rows of the same combination_id. */
function sckanGenes(record) {
  const combinations = new Map();
  asArray(record?.descriptive_attribute)
    .filter((row) => row?.[0] === ATTRIBUTE.GENE || row?.[0] === ATTRIBUTE.EXPRESSION)
    .forEach(([, combinationId, id, label]) => {
      const key = combinationId || id;
      if (!combinations.has(key)) combinations.set(key, { genes: [], expression: '' });
      const combination = combinations.get(key);
      if (isExpressionLevel(id)) combination.expression = id;
      else combination.genes.push({ id, name: label });
    });
  return [...combinations.values()].flatMap(({ genes, expression }) =>
    genes.map((gene) => ({ ...gene, expression })),
  );
}

/** Alerts come back as a Postgres array literal, e.g. '{"note one","note two"}'. */
function sckanAlerts(alert) {
  if (!alert) return [];
  if (Array.isArray(alert)) return alert;
  const text = String(alert).trim();
  if (!(text.startsWith('{') && text.endsWith('}'))) return [text];
  const notes = [];
  const pattern = /"((?:[^"\\]|\\.)*)"|([^,]+)/g;
  let match;
  while ((match = pattern.exec(text.slice(1, -1))) !== null) {
    notes.push(match[1] !== undefined ? match[1].replace(/\\(.)/g, '$1') : match[2]);
  }
  return notes;
}

/**
 * The sections of the cell card, in its order, with the items of each side from the
 * NervoSensus cell type (`ns`) and the SCKAN record (`sk`):
 * - `undefined` for a side: the API has no such field
 * - note: shown under the section where the two APIs give it differently (text, or a
 *   function of the two records)
 * - compare: false to show both sides without comparing them
 */
const FIELDS = [
  {
    key: 'title',
    label: 'Title',
    note: 'NervoSensus: preferredLabel. SCKAN has no preferred label: its card shows its label (cell_label) without the citation.',
    json: (ns) => textItems(ns.preferredLabel),
    api: (sk) => textItems(sk.cell_label),
  },
  { key: 'id', label: 'ID', json: (ns) => textItems(ns.id), api: (sk) => textItems(sk.cell_id) },
  {
    key: 'entity',
    label: 'Entity',
    note: 'SCKAN: cell_label.',
    json: (ns) => textItems(ns.entity),
    api: (sk) => textItems(sk.cell_label),
  },
  {
    key: 'species',
    label: 'Species',
    note: 'SCKAN gives the taxon; it is matched to the species as in the map viewer, so not compared.',
    compare: false,
    json: (ns) => textItems(ns.species),
    api: (sk) => termItems(sckanLabelled(sk, sk.taxon_id)),
  },
  {
    key: 'somaLocation',
    label: 'Soma Location',
    json: (ns) => textItems(ns.somaLocations),
    api: (sk) => termItems(sckanNodes(sk, LOCATION.SOMA)),
  },
  {
    key: 'centralTerminals',
    label: 'Axon Terminals: Central (presynaptic)',
    json: (ns) => textItems(ns.axonTerminalLocations),
    api: (sk) => termItems(sckanNodes(sk, LOCATION.PRESYNAPTIC_TERMINAL)),
  },
  {
    key: 'peripheralTerminals',
    label: 'Axon Terminals: Peripheral (sensory)',
    note: 'The sensory ending types are only in SCKAN.',
    json: (ns) => textItems(ns.sensoryTerminalLocations),
    api: (sk) => [
      ...termItems(sckanNodes(sk, LOCATION.SENSORY_TERMINAL)),
      // Marked as sensory ending types (SCKAN hasAxonSensorySubcellularStructure).
      ...termItems(sckanAttributes(sk, ATTRIBUTE.SENSORY_STRUCTURE)).map((item) => ({
        ...item,
        details: item.details.map((detail) => ({
          ...detail,
          label: `Sensory ending type, ${detail.label}`,
        })),
      })),
    ],
  },
  {
    key: 'circuitRole',
    label: 'Circuit Role',
    note: 'SCKAN gives circuits (isMemberOfCircuit), e.g. "nociceptive circuit".',
    json: (ns) => textItems(ns.circuitRole),
    api: (sk) => termItems(sckanAttributes(sk, ATTRIBUTE.CIRCUIT)),
  },
  {
    key: 'neurotransmitter',
    label: 'Neurotransmitter',
    json: (ns) => textItems(ns.neurotransmitter),
    api: (sk) => termItems(sckanAttributes(sk, ATTRIBUTE.NEUROTRANSMITTER)),
  },
  {
    key: 'creLine',
    label: 'Cre Line',
    json: (ns) => textItems(ns.creLine),
    api: (sk) => termItems(sckanAttributes(sk, ATTRIBUTE.DRIVER)),
  },
  {
    key: 'markerGenes',
    label: 'Marker Genes',
    note: 'The URI (NervoSensus) and ID (SCKAN) are shown, not compared: each API has only one of them. The cards link and describe the genes from NCBI Gene (by the ID or URI).',
    json: (ns) =>
      geneItems(
        asArray(ns.markerGenes).map((gene) => ({
          name: gene?.name,
          expression: gene?.expression,
          uri: gene?.uri,
        })),
      ),
    api: (sk) => geneItems(sckanGenes(sk)),
  },
  {
    key: 'axonPhenotype',
    label: 'Axon Phenotype',
    json: (ns) => textItems(ns.fiberTypeString),
    api: (sk) => termItems(sckanAttributes(sk, ATTRIBUTE.AXON)),
  },
  {
    key: 'physiology',
    label: 'Physiology',
    note: 'SCKAN gives the threshold, adaptation and functional phenotypes separately.',
    // NervoSensus lists them in one text, separated by " + ".
    json: (ns) => textItems(asText(ns.physiologyString).split(' + ')),
    api: (sk) =>
      termItems([
        ...sckanAttributes(sk, ATTRIBUTE.THRESHOLD),
        ...sckanAttributes(sk, ATTRIBUTE.ADAPTATION),
        ...sckanAttributes(sk, ATTRIBUTE.FUNCTIONAL),
      ]),
  },
  {
    key: 'relatedCells',
    label: 'Related Species Variants',
    note: 'Not in SCKAN data: the SCKAN card lists the other subclasses of its superclass.',
    compare: false,
    json: (ns) =>
      cellRefItems(asArray(ns.relatedCells).map((r) => ({ id: r?.id, label: r?.label }))),
    api: () => undefined,
  },
  {
    key: 'equivalentCells',
    label: 'Equivalent Cell Types',
    note: 'NervoSensus: mapsTo, SCKAN: maps_to_id. The cards also list the cell types that map to this one.',
    json: (ns) => cellRefItems(asArray(ns.mapsTo).map((r) => ({ id: r?.id, label: r?.label }))),
    api: (sk) => cellRefItems(asArray(sk.maps_to_id).map((id) => ({ id }))),
  },
  {
    key: 'sourcePublication',
    label: 'Source Publication',
    // The SCKAN card names the publication by the citation at the end of its label.
    note: (ns, sk) => {
      const citation = asText(sk?.cell_label).match(/\(([^()]*)\)\s*$/)?.[1] || '';
      return citation
        ? `Compared by link; SCKAN gives only the link (reference), no name: its card shows the citation from its label (${citation}).`
        : 'Compared by link; SCKAN gives only the link (reference), no name.';
    },
    json: (ns) =>
      linkItems(
        ns.sourceNomenclature || ns.sourceNomenclatureLabel
          ? [{ uri: ns.sourceNomenclature, label: ns.sourceNomenclatureLabel }]
          : [],
      ),
    api: (sk) => linkItems(asArray(sk.reference).map((uri) => ({ uri }))),
  },
  {
    key: 'sourceData',
    label: 'Source Data',
    note: 'Compared by link; SCKAN gives only the links (dataset_id), no names.',
    json: (ns) => linkItems(asArray(ns.sourceData).map((d) => ({ uri: d?.uri, label: d?.label }))),
    api: (sk) => linkItems(asArray(sk.dataset_id).map((uri) => ({ uri }))),
  },
  {
    key: 'alertNotes',
    label: 'Notes: Alert',
    json: (ns) => textItems(ns.alertNotes),
    api: (sk) => textItems(sckanAlerts(sk.alert)),
  },
  {
    key: 'curatorNotes',
    label: 'Notes: Curator',
    json: (ns) => textItems(ns.curatorNotes),
    api: (sk) => textItems(sk.curator_note),
  },
];

/** Unique by key, sorted by text. */
function normalize(items) {
  const byKey = new Map();
  items.forEach((item) => {
    if (!byKey.has(item.key)) byKey.set(item.key, item);
  });
  return [...byKey.values()].sort((a, b) => compareText(a.text, b.text));
}

/** Whether two paired items differ in any of their parts. */
const itemsDiffer = (item, other) =>
  Object.keys({ ...item.parts, ...other.parts }).some(
    (part) => (item.parts?.[part] ?? '') !== (other.parts?.[part] ?? ''),
  );

function compareField(field, nervoSensusCellType, sckanRecord) {
  const json = nervoSensusCellType ? field.json(nervoSensusCellType) : null;
  const api = sckanRecord ? field.api(sckanRecord) : null;
  // A field one API does not have: shown for the other, not a difference.
  const absent = { json: json === undefined, api: api === undefined };
  const jsonItems = json ? normalize(json) : json;
  const apiItems = api ? normalize(api) : api;

  // Shown on both sides without comparing them (e.g. species and taxon).
  if (field.compare === false && jsonItems && apiItems !== null) {
    const mark = (items) => items && items.map((item) => ({ ...item, status: 'same' }));
    return { json: mark(jsonItems), api: mark(apiItems), absent, differs: false };
  }

  if (!jsonItems || !apiItems) {
    const missingCard = jsonItems === null || apiItems === null;
    const mark = (items) =>
      items && items.map((item) => ({ ...item, status: missingCard ? 'only' : 'same' }));
    return { json: mark(jsonItems), api: mark(apiItems), absent, differs: missingCard };
  }

  const mark = (items, others) => {
    const othersByKey = new Map(others.map((item) => [item.key, item]));
    return items.map((item) => {
      const other = othersByKey.get(item.key);
      if (!other) return { ...item, status: 'only' };
      return { ...item, status: itemsDiffer(item, other) ? 'changed' : 'same' };
    });
  };
  const jsonMarked = mark(jsonItems, apiItems);
  const apiMarked = mark(apiItems, jsonItems);
  const differs = [...jsonMarked, ...apiMarked].some((item) => item.status !== 'same');
  return { json: jsonMarked, api: apiMarked, absent, differs };
}

/**
 * @param {Object|null} jsonCard the NervoSensus cell type, or null if it is not there
 * @param {Object|null} apiCard  the SCKAN card (with its apiRecord), or null if it is not there
 * @returns {Array<{key, label, note, json, api, absent: {json, api}, differs}>} one row per
 *          card section;
 *          `json` / `api` are the items ({ key, text, details, status }), null for a missing
 *          card, undefined for a field that API does not have. Fields empty on both sides
 *          are left out.
 */
function compareCellCards(jsonCard, apiCard) {
  const sckanRecord = apiCard ? apiCard.apiRecord || null : null;
  return FIELDS.map((field) => ({
    key: field.key,
    label: field.label,
    note: (typeof field.note === 'function' ? field.note(jsonCard, sckanRecord) : field.note) || '',
    ...compareField(field, jsonCard, sckanRecord),
  })).filter((row) => row.json?.length || row.api?.length);
}

// Text in a Markdown table cell: no line breaks, and | escaped.
const escapeCell = (text) =>
  String(text)
    .replace(/\s*\n\s*/g, ' ')
    .replaceAll('|', '\\|');

/**
 * The comparison as a Markdown table. Fields and items that differ are in bold;
 * the items of a field are on separate lines (<br>).
 */
function comparisonToMarkdown({ title, summary, rows, missingNotes = {}, columns = {} }) {
  const item = ({ text, details = [], status }) => {
    const shown = details.map(({ label, value }) => `${label}: ${value}`).join(', ');
    const value = escapeCell(shown ? `${text} (${shown})` : text);
    return status === 'same' ? value : `**${value}**`;
  };
  const cell = (row, side) => {
    const items = row[side];
    if (row.absent?.[side]) return `_Not in ${SOURCE_LABELS[side]} data_`;
    if (!items) return `_${escapeCell(missingNotes[side] || EMPTY)}_`;
    if (!items.length) return EMPTY;
    return items.map(item).join('<br>');
  };

  const lines = [
    `### ${escapeCell(title)}`,
    '',
    `${escapeCell(summary)} (differences in **bold**)`,
    '',
    // The column headings, with the data versions, e.g. "SCKAN data sckan-2026-11-11".
    `| Field | ${escapeCell(columns.json || SOURCE_LABELS.json)} | ${escapeCell(columns.api || SOURCE_LABELS.api)} |`,
    '| --- | --- | --- |',
    ...rows.map((row) => {
      const label = escapeCell(row.label);
      const field =
        (row.differs ? `**${label}**` : label) + (row.note ? `<br>_${escapeCell(row.note)}_` : '');
      return `| ${field} | ${cell(row, 'json')} | ${cell(row, 'api')} |`;
    }),
  ];
  return lines.join('\n');
}

/** The summary of one card's comparison, as the compare dialog shows it. */
const comparisonSummary = (rows) =>
  `${rows.filter((row) => row.differs).length} of ${rows.length} fields differ`;

/**
 * Every card's comparison as one Markdown file: an overview, then a table per card (as the
 * compare dialog copies it), then the cards that are only in one source.
 * @param {Object} options
 * @param {Array<Object>} options.jsonCards the NervoSensus cell types
 * @param {Array<Object>} options.apiCards the SCKAN cards (with their apiRecord)
 * @param {string} options.titleSource 'json' or 'api': the source of the card titles
 * @param {boolean} options.onlyDifferences only the fields that differ in the card tables
 * @param {Object} options.columns the column headings, with the data versions
 * @param {string} options.date the date the file was made, e.g. "2026-12-07"
 */
function allComparisonsToMarkdown({
  jsonCards = [],
  apiCards = [],
  titleSource = 'json',
  onlyDifferences = true,
  columns = {},
  date = '',
}) {
  const bySide = {
    json: new Map(jsonCards.map((card) => [card.id, card])),
    api: new Map(apiCards.map((card) => [card.id, card])),
  };
  const otherSource = titleSource === 'json' ? 'api' : 'json';
  const titleOf = (id) =>
    bySide[titleSource].get(id)?.preferredLabel ||
    bySide[otherSource].get(id)?.preferredLabel ||
    id;

  const ids = [...new Set([...bySide.json.keys(), ...bySide.api.keys()])].sort(compareText);
  const inBoth = ids.filter((id) => bySide.json.has(id) && bySide.api.has(id));
  const onlyIn = {
    json: ids.filter((id) => !bySide.api.has(id)),
    api: ids.filter((id) => !bySide.json.has(id)),
  };

  const comparisons = inBoth.map((id) => ({
    id,
    title: titleOf(id),
    rows: compareCellCards(bySide.json.get(id), bySide.api.get(id)),
  }));
  const differing = comparisons.filter(({ rows }) => rows.some((row) => row.differs));
  const shown = comparisons
    .map((comparison) => ({
      ...comparison,
      shownRows: onlyDifferences ? comparison.rows.filter((row) => row.differs) : comparison.rows,
    }))
    .filter(({ shownRows }) => shownRows.length);

  // A field's note that is the same on every card goes to the field notes at the end;
  // a note specific to a card (e.g. the citation of its source publication) stays in its table.
  const notesByField = new Map();
  comparisons.forEach(({ rows }) =>
    rows.forEach((row) => {
      if (!notesByField.has(row.key)) notesByField.set(row.key, new Set());
      notesByField.get(row.key).add(row.note);
    }),
  );
  const isSharedNote = (row) => row.note && notesByField.get(row.key)?.size === 1;
  const shownKeys = new Set(shown.flatMap(({ shownRows }) => shownRows.map((row) => row.key)));
  const fieldNotes = FIELDS.filter((field) => shownKeys.has(field.key))
    .map((field) => {
      const row = comparisons
        .flatMap(({ rows }) => rows)
        .find((candidate) => candidate.key === field.key);
      return row && isSharedNote(row) ? row : null;
    })
    .filter(Boolean);

  const sourceLine = (side, count) =>
    `- **${escapeCell(columns[side] || SOURCE_LABELS[side])}**: ${count} cards`;
  const noDifferences = inBoth.length - differing.length;

  const lines = [
    `# Cell cards comparison: ${SOURCE_LABELS.json} data vs ${SOURCE_LABELS.api} data`,
    '',
    ...(date ? [`Created ${date}.`, ''] : []),
    sourceLine('json', bySide.json.size),
    sourceLine('api', bySide.api.size),
    `- **In both sources**: ${inBoth.length} cards, compared below. ${differing.length} differ in at least one field, ${noDifferences} are the same.`,
    ...['json', 'api']
      .filter((side) => onlyIn[side].length)
      .map(
        (side) =>
          `- **Only in ${SOURCE_LABELS[side]} data**: ${onlyIn[side].length} cards, listed at the end.`,
      ),
    '',
    `Differences are in **bold**.${onlyDifferences ? ' Only the fields that differ are shown.' : ''}${fieldNotes.length ? ' Notes on the fields are at the end.' : ''}`,
    '',
    '## Cards',
    '',
    '| ID | Title | Fields that differ |',
    '| --- | --- | --- |',
    ...comparisons.map(({ id, title, rows }) => {
      const count = rows.filter((row) => row.differs).length;
      return `| ${escapeCell(id)} | ${escapeCell(title)} | ${count ? `${count} of ${rows.length}` : 'None'} |`;
    }),
    '',
    '## Comparisons',
  ];

  shown.forEach(({ id, title, rows, shownRows }) => {
    lines.push(
      '',
      comparisonToMarkdown({
        title: `${title} (${id})`,
        summary: comparisonSummary(rows),
        rows: shownRows.map((row) => (isSharedNote(row) ? { ...row, note: '' } : row)),
        columns,
      }),
    );
  });

  if (fieldNotes.length) {
    lines.push(
      '',
      '## Notes on the fields',
      '',
      ...fieldNotes.map((row) => `- **${escapeCell(row.label)}**: ${escapeCell(row.note)}`),
    );
  }

  ['json', 'api'].forEach((side) => {
    if (!onlyIn[side].length) return;
    lines.push(
      '',
      `## Only in ${SOURCE_LABELS[side]} data`,
      '',
      ...onlyIn[side].map((id) => `- ${id} ${titleOf(id)}`),
    );
  });

  return `${lines.join('\n')}\n`;
}

export {
  EMPTY,
  SOURCE_LABELS,
  allComparisonsToMarkdown,
  compareCellCards,
  comparisonSummary,
  comparisonToMarkdown,
};
