/**
 * Gene records from NCBI Gene, through the NCBI E-utilities esummary service (the service
 * map-utilities uses for PubMed). The cards use them to link and describe marker genes.
 * They are NCBI's values, shown as coming from NCBI: they never replace the SCKAN or
 * NervoSensus data, and the comparison does not use them.
 *
 * https://www.ncbi.nlm.nih.gov/books/NBK25499/#chapter4.ESummary
 */
const ESUMMARY_URL = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi';
const GENE_PAGE_URL = 'https://www.ncbi.nlm.nih.gov/gene/';
// Ids per request, to keep the URL short. NCBI allows 3 requests a second without a key.
const BATCH_SIZE = 200;

// Gene id -> Promise of its record (null when NCBI has no record for the id).
const cache = new Map();

/**
 * The NCBI Gene id in a SCKAN id or a NervoSensus URI, '' when there is none.
 * "NCBIGene:19293" or "http://www.ncbi.nlm.nih.gov/gene/19293" -> "19293"
 */
export function getNcbiGeneId(idOrUri) {
  const text = String(idOrUri || '').trim();
  const match =
    text.match(/^NCBIGene:(\d+)$/i) ||
    text.match(/^https?:\/\/www\.ncbi\.nlm\.nih\.gov\/gene\/(\d+)\/?$/i);
  return match ? match[1] : '';
}

export function getNcbiGeneUrl(geneId) {
  return geneId ? `${GENE_PAGE_URL}${geneId}` : '';
}

function toRecord(geneId, summary) {
  if (!summary || summary.error) return null;
  const organism = summary.organism || {};
  return {
    id: geneId,
    url: getNcbiGeneUrl(geneId),
    symbol: summary.name || '',
    // NCBI calls the symbol and name "official" when the nomenclature authority (e.g. HGNC,
    // MGI) has approved them.
    isOfficial: summary.nomenclaturestatus === 'Official',
    description: summary.description || '',
    aliases: summary.otheraliases || '',
    organism: organism.commonname || organism.scientificname || '',
    organismScientificName: organism.scientificname || '',
    summary: summary.summary || '',
    // Set when NCBI has replaced this gene record with another one.
    currentId:
      summary.currentid && String(summary.currentid) !== '0' ? String(summary.currentid) : '',
  };
}

async function fetchBatch(geneIds) {
  const url = `${ESUMMARY_URL}?db=gene&id=${geneIds.join(',')}&format=json`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`NCBI Gene request failed: ${response.status} ${response.statusText}`);
  }
  const data = await response.json();
  const result = data?.result || {};
  return new Map(geneIds.map((geneId) => [geneId, toRecord(geneId, result[geneId])]));
}

/**
 * Fetch the NCBI Gene records of the given ids, in batches, cached.
 * @param {Array<string>} geneIds NCBI Gene ids, e.g. ["19293", "5816"]
 * @returns {Promise<Map<string, Object|null>>} id -> record, null when NCBI has no record.
 *          Rejects when NCBI cannot be reached; the failed ids are fetched again next time.
 */
export async function fetchNcbiGenes(geneIds) {
  const ids = [...new Set((geneIds || []).filter(Boolean).map(String))];
  const missing = ids.filter((geneId) => !cache.has(geneId));

  for (let i = 0; i < missing.length; i += BATCH_SIZE) {
    const batch = missing.slice(i, i + BATCH_SIZE);
    const request = fetchBatch(batch);
    batch.forEach((geneId) => {
      cache.set(
        geneId,
        request.then((records) => records.get(geneId) || null),
      );
    });
    request.catch(() => batch.forEach((geneId) => cache.delete(geneId)));
  }

  const entries = await Promise.all(ids.map(async (geneId) => [geneId, await cache.get(geneId)]));
  return new Map(entries);
}
