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
 * @returns {Promise<{source: string, cellTypes: Array<Object>, genes: Array<Object>|null}>}
 *          `genes` is the JSON's DEFAULT_GENES list, or null for the API.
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
    return { source, cellTypes, genes: data?.DEFAULT_GENES || [] };
  }

  const endpoint = envVars?.CELL_CARDS_API;
  if (!endpoint) {
    throw new Error('SCKAN data URL (CELL_CARDS_API) is not configured.');
  }

  const cellTypes = await fetchCellCards(endpoint, envVars?.CELL_CARDS_SOURCE_ID);
  return { source, cellTypes, genes: null };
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

export {
  CELL_CARDS_DATA_SOURCE_NAMES,
  CELL_CARDS_DATA_SOURCES,
  getCellCardsDataSource,
  isCompareAvailable,
  loadCellCards,
  loadCellCardsFrom,
};
