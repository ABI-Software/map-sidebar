/**
 * Links from a cell card to the NervoSensus app (Interactive Sensory Neuron Cell Type Explorer),
 * which reads these URL queries when it starts:
 * - ?detail=<id>: the cell type's full detail page (ids are the same npokb CURIEs as ours)
 * - ?view=concordance&anchor=<source>&compare=<source|source>: how the cell types of one
 *   source publication line up with the other atlases
 * - ?view=compare&anchor=<source>&compare=<source|source>: the cell types of one source
 *   publication side by side with their counterparts in the other atlases
 * The app's URL is a setting (NERVOSENSUS_URL), as it can change.
 */
import { SOURCE_PUBLICATIONS, getDoi } from './cellPrecision.js';

// The source publications in NervoSensus, by its names for them.
const NERVOSENSUS_SOURCES = Object.values(SOURCE_PUBLICATIONS)
  .map((publication) => publication.nervoSensusLabel)
  .filter(Boolean);

function buildUrl(baseUrl, params) {
  const base = String(baseUrl || '').trim();
  if (!base) return '';
  try {
    const url = new URL(base);
    Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
    return url.toString();
  } catch {
    return '';
  }
}

/**
 * The NervoSensus name of the card's source publication (matched by DOI, as the SCKAN data
 * has other names for them), or '' if NervoSensus does not have it.
 */
function getNervoSensusSourceLabel(cellType) {
  return SOURCE_PUBLICATIONS[getDoi(cellType?.sourceNomenclature)]?.nervoSensusLabel || '';
}

/**
 * The cell type's full detail page in NervoSensus, or ''.
 * @param {Set<string>|null} [knownIds] the cell type ids NervoSensus has, when known
 */
function getCellTypeDetailUrl(baseUrl, cellType, knownIds = null) {
  const id = String(cellType?.id || '').trim();
  if (!id.startsWith('npokb:')) return '';
  if (knownIds && !knownIds.has(id)) return '';
  return buildUrl(baseUrl, { detail: id });
}

/**
 * A NervoSensus view ('concordance' or 'compare') anchored on the card's source publication,
 * with the other sources as the columns, or ''.
 */
function getSourceViewUrl(baseUrl, cellType, view) {
  const anchor = getNervoSensusSourceLabel(cellType);
  if (!anchor) return '';
  return buildUrl(baseUrl, {
    view,
    anchor,
    compare: NERVOSENSUS_SOURCES.filter((source) => source !== anchor).join('|'),
  });
}

const NO_LINKS = { detail: '', concordance: '', compare: '', sourceLabel: '' };

/**
 * The card's links to NervoSensus ('' when none):
 * { detail, concordance, compare, sourceLabel: the NervoSensus name of the card's source }
 */
function getNervoSensusLinks(baseUrl, cellType, knownIds = null) {
  if (!String(baseUrl || '').trim()) return { ...NO_LINKS };
  return {
    detail: getCellTypeDetailUrl(baseUrl, cellType, knownIds),
    concordance: getSourceViewUrl(baseUrl, cellType, 'concordance'),
    compare: getSourceViewUrl(baseUrl, cellType, 'compare'),
    sourceLabel: getNervoSensusSourceLabel(cellType),
  };
}

export { NO_LINKS, getCellTypeDetailUrl, getSourceViewUrl, getNervoSensusLinks };
