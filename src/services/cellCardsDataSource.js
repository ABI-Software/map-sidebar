import { generateUUID } from '../utils/common.js';
import { fetchCellCards } from './cellPrecisionQueries.js';

/**
 * Cell cards can be loaded from:
 * - 'api':  the cell precision competency queries (31-37) on a flatmap server (default)
 * - 'json': the demo cell cards JSON file (DEFAULT_CELL_TYPES, DEFAULT_GENES, ...)
 *
 * The JSON source is kept for comparing the two data sets.
 */
const CELL_CARDS_DATA_SOURCES = {
  API: 'api',
  JSON: 'json',
};

/**
 * The names people see for the sources (the values above stay 'api' and 'json'):
 * - api:  SCKAN data, from the cell precision queries on SCKAN
 * - json: NervoSensus data, copied from the NervoSensus app
 */
const CELL_CARDS_DATA_SOURCE_NAMES = {
  [CELL_CARDS_DATA_SOURCES.JSON]: 'NervoSensus',
  [CELL_CARDS_DATA_SOURCES.API]: 'SCKAN',
};

const jsonCache = new Map();

function getCellCardsDataSource(envVars) {
  const source = String(envVars?.CELL_CARDS_DATA_SOURCE || '')
    .trim()
    .toLowerCase();
  return source === CELL_CARDS_DATA_SOURCES.JSON
    ? CELL_CARDS_DATA_SOURCES.JSON
    : CELL_CARDS_DATA_SOURCES.API;
}

function fetchCellCardsJson(url) {
  if (!jsonCache.has(url)) {
    const request = fetch(url)
      .then((response) => {
        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }
        return response.json();
      })
      .catch((error) => {
        // Do not cache failures, so the next load can retry.
        jsonCache.delete(url);
        throw error;
      });
    jsonCache.set(url, request);
  }
  return jsonCache.get(url);
}

const toCellLink = (cellType) => ({
  id: cellType.id,
  label: cellType.preferredLabel,
  species: cellType.species,
});

/**
 * The JSON's `mapsTo` ({ id, iri, label }) is the API's maps-to: the equivalent cell type
 * from another study, given in one direction only. Fill `equivalentCells` from it the way
 * the API does (see linkCells in utils/cellPrecision.js): both directions, and only
 * cells that have a card.
 */
function addEquivalentCells(cellTypes) {
  const cellTypesById = new Map(cellTypes.map((cellType) => [cellType.id, cellType]));
  const getMapsToIds = (cellType) =>
    (cellType.mapsTo || []).map((target) => target?.id || target?.iri).filter(Boolean);

  const mappedFrom = new Map();
  cellTypes.forEach((cellType) => {
    getMapsToIds(cellType).forEach((targetId) => {
      if (!mappedFrom.has(targetId)) mappedFrom.set(targetId, []);
      mappedFrom.get(targetId).push(cellType.id);
    });
  });

  cellTypes.forEach((cellType) => {
    if (cellType.equivalentCells?.length) return;
    const equivalentIds = [...getMapsToIds(cellType), ...(mappedFrom.get(cellType.id) || [])];
    cellType.equivalentCells = [...new Set(equivalentIds)]
      .filter((id) => id !== cellType.id && cellTypesById.has(id))
      .map((id) => toCellLink(cellTypesById.get(id)));
  });
}

/**
 * Load the cell cards from the selected data source.
 * @returns {Promise<{source: string, cellTypes: Array<Object>, genes: Array<Object>|null,
 *          version: {label: string, date: string}}>}
 *          `genes` is the JSON's DEFAULT_GENES list, or null for the API.
 *          `version` is the data version: the JSON's DATA_VERSION (e.g. v0.1.0-beta, 2026-10-02),
 *          or the API's SCKAN release (e.g. sckan-2026-11-11, no date).
 */
async function loadCellCards(envVars) {
  const source = getCellCardsDataSource(envVars);

  if (source === CELL_CARDS_DATA_SOURCES.JSON) {
    const url = envVars?.CELL_CARDS_JSON_API;
    if (!url) {
      throw new Error('NervoSensus data URL (CELL_CARDS_JSON_API) is not configured.');
    }

    const data = await fetchCellCardsJson(url);
    // Keep the card's own id (e.g. "npokb:916"), as the API does: relatedCells link to it.
    // Only a card without an id gets a generated one, so the list keys stay unique.
    const cellTypes = (data?.DEFAULT_CELL_TYPES || []).map((cellType) => ({
      ...cellType,
      id: String(cellType.id || '').trim() || generateUUID(),
    }));
    addEquivalentCells(cellTypes);
    // The data version, as the NervoSensus app shows it: "v0.1.0-beta (2026-10-02)".
    const dataVersion = String(data?.DATA_VERSION?.version || '').trim();
    const version = {
      label: dataVersion ? `v${dataVersion.replace(/^v/i, '')}` : '',
      date: String(data?.DATA_VERSION?.date || '').trim(),
    };
    return { source, cellTypes, genes: data?.DEFAULT_GENES || [], version };
  }

  const endpoint = envVars?.CELL_CARDS_API;
  if (!endpoint) {
    throw new Error('SCKAN data URL (CELL_CARDS_API) is not configured.');
  }

  const { cards, sckanId } = await fetchCellCards(endpoint, envVars?.CELL_CARDS_SOURCE_ID);
  // The SCKAN release of the data, e.g. "sckan-2026-11-11".
  return { source, cellTypes: cards, genes: null, version: { label: sckanId, date: '' } };
}

/**
 * The data version as text: "v0.1.0-beta (2026-10-02)", "sckan-2026-11-11", or ''.
 * @param {{label: string, date: string}} [version] from loadCellCards
 */
function formatDataVersion(version) {
  const label = String(version?.label || '').trim();
  const date = String(version?.date || '').trim();
  if (label && date) return `${label} (${date})`;
  return label || date;
}

/**
 * Load the cell cards from the given source ('api' or 'json'), whichever source is selected.
 * Uses the same caches as loadCellCards.
 */
function loadCellCardsFrom(envVars, source) {
  return loadCellCards({ ...envVars, CELL_CARDS_DATA_SOURCE: source });
}

/**
 * Comparing a card between the JSON and the API is a dev option (CELL_CARDS_COMPARE),
 * and needs both sources to be configured.
 */
function isCompareAvailable(envVars) {
  return Boolean(
    envVars?.CELL_CARDS_COMPARE && envVars?.CELL_CARDS_API && envVars?.CELL_CARDS_JSON_API,
  );
}

/**
 * The cell type ids in the NervoSensus data (CELL_CARDS_JSON_API), so the cards only link to
 * NervoSensus pages that exist. Uses the same cache as the JSON cell cards.
 * @returns {Promise<Set<string>|null>} null when the NervoSensus data is not configured or
 *          does not load (then the links are not checked)
 */
async function loadNervoSensusIds(envVars) {
  const url = envVars?.CELL_CARDS_JSON_API;
  if (!url) return null;
  try {
    const data = await fetchCellCardsJson(url);
    return new Set(
      (data?.DEFAULT_CELL_TYPES || []).map((cellType) => String(cellType?.id || '').trim()),
    );
  } catch (error) {
    console.warn('NervoSensus cell type ids are not available:', error);
    return null;
  }
}

export {
  CELL_CARDS_DATA_SOURCE_NAMES,
  CELL_CARDS_DATA_SOURCES,
  formatDataVersion,
  getCellCardsDataSource,
  isCompareAvailable,
  loadCellCards,
  loadCellCardsFrom,
  loadNervoSensusIds,
};
