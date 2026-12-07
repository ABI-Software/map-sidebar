<template>
  <el-card :body-style="bodyStyle" class="content-card">
    <template #header>
      <div class="header">
        <div class="search-input-container" :class="{ 'is-focus': searchInput }">
          <el-input
            class="search-input"
            placeholder="Search"
            v-model="searchInput"
            @keyup="searchEvent"
            clearable
            @clear="clearSearchClicked"
          ></el-input>
          <el-popover width="350" trigger="hover" popper-class="filter-help-popover">
            <template #reference>
              <MapSvgIcon icon="help" class="help" />
            </template>
            <div>
              <strong>Search rules:</strong>
              <ul>
                <li>
                  <strong>Multiple Terms:</strong>
                  Separate terms with a comma (
                  <code>,</code>
                  ). This will find cell cards that match any of the terms (an "OR" search).
                </li>
                <li>
                  <strong>Exact Phrase:</strong>
                  Terms within a comma block will be matched as an exact phrase.
                </li>
              </ul>
              <br />
              <strong>Examples:</strong>
              <ul>
                <li>
                  <strong>To find by exact phrase:</strong>
                  Searching for
                  <code>soma location</code>
                  will find any card containing
                  <code>"soma location"</code>
                  .
                </li>
                <li>
                  <strong>To find by multiple terms:</strong>
                  Searching for
                  <code>mouse, vagal</code>
                  will find cards that contain either
                  <code>mouse</code>
                  OR
                  <code>vagal</code>
                  .
                </li>
              </ul>
            </div>
          </el-popover>
        </div>
        <el-button type="primary" class="button" @click="searchEvent" size="large">
          Search
        </el-button>
        <el-button link class="el-button-link" @click="onResetClick" size="large">Reset</el-button>
      </div>
    </template>

    <SearchFilters
      class="filters"
      ref="filtersRef"
      :entry="filterEntry"
      :envVars="envVars"
      @filterResults="filterUpdate"
      @numberPerPage="numberPerPageUpdate"
      @loading="filtersLoading"
      @cascaderReady="cascaderReady"
    ></SearchFilters>

    <SearchHistory
      ref="searchHistory"
      localStorageKey="sparc.science-cell-card-search-history"
      @search="searchHistorySearch"
    ></SearchHistory>

    <div class="content scrollbar" v-loading="loadingCards" ref="content">
      <CellCard
        v-for="cellType in cellTypes"
        :key="cellType.id"
        :cellType="cellType"
        :isActive="activeCardId === cellType.id"
        :showCompare="compareAvailable"
        :nervoSensusLinks="getCardNervoSensusLinks(cellType)"
        @compare="compareCardId = $event"
        @open="openCard(cellType.id)"
        @close="closeCard"
        @dataset-search="onDatasetSearch"
        @connectivity-search="onConnectivitySearch"
        @soma-location-hovered="showSomaLocation"
        @related-cell-click="onRelatedCellClick"
        @cell-connectivity-search="onCellConnectivitySearch"
      />
      <el-pagination
        class="pagination"
        v-model:current-page="page"
        hide-on-single-page
        large
        layout="prev, pager, next"
        :page-size="numberPerPage"
        :total="totalFilteredCount"
        @current-change="pageChange"
      ></el-pagination>
    </div>

    <CellCardCompare
      v-if="compareAvailable"
      :cardId="compareCardId"
      :envVars="envVars"
      @close="compareCardId = ''"
    />
  </el-card>
</template>

<script>
import 'element-plus/es/components/message/style/css';
import { ElMessage } from 'element-plus';
import SearchFilters from './SearchFilters.vue';
import SearchHistory from './SearchHistory.vue';
import EventBus from './EventBus.js';
import CellCard from './CellCard.vue';
import CellCardCompare from './CellCardCompare.vue';
import { capitalise } from '../utils/common.js';
import { fetchCellPaths } from '../services/cellPrecisionQueries.js';
import {
  isCompareAvailable,
  loadCellCards,
  loadNervoSensusIds,
} from '../services/cellCardsDataSource.js';
import { getNervoSensusLinks } from '../utils/nervoSensusLinks.js';
import { MapSvgIcon } from '@abi-software/svg-sprite';

export default {
  components: {
    SearchFilters,
    SearchHistory,
    CellCard,
    CellCardCompare,
    MapSvgIcon,
  },
  name: 'CellCardExplorer',
  emits: ['soma-location-hovered', 'dataset-search', 'connectivity-search', 'soma-locations-ready'],
  props: {
    envVars: {
      type: Object,
      default: () => {},
    },
    activeSpecies: {
      type: Array,
      default: () => [],
    },
  },
  data: function () {
    return {
      bodyStyle: {
        flex: '1 1 auto',
        'flex-flow': 'column',
        display: 'flex',
      },
      allCellTypes: [],
      // The card shown in the compare dialog (JSON vs API); empty when it is closed.
      compareCardId: '',
      cellTypes: [],
      filterOptions: [],
      activeFilters: [],
      searchInput: '',
      numberPerPage: 10,
      page: 1,
      start: 0,
      totalFilteredCount: 0,
      loadingCards: false,
      activeCardId: null,
      // Card to open after SearchFilters emits the filters set by syncCascaderFromActiveFilters.
      pendingCardId: null,
      // openCellType called while the cards are loading: done once they are loaded.
      pendingOpenCellType: null,
      // The card opened by openCellType (e.g. from a link). It stays open when the map's
      // species change, until the search, filters, page or open card change.
      linkedCardId: null,
      // The cell type ids NervoSensus has (null: not known), for the links to it.
      nervoSensusIds: null,
      cascaderIsReady: false,
      geneBaseToDisplay: {},
      geneDisplayToBase: {},
    };
  },
  computed: {
    // The Compare button (JSON vs API) is a dev option; it does not reload the cards.
    compareAvailable: function () {
      return isCompareAvailable(this.envVars);
    },
    // The NervoSensus app's URL, for the links from the cards to it ('' hides them).
    nervoSensusUrl: function () {
      return String(this.envVars?.NERVOSENSUS_URL || '').trim();
    },
    // Changes when the NervoSensus app or its data change: the known ids are loaded again.
    nervoSensusKey: function () {
      return [this.nervoSensusUrl, this.envVars?.CELL_CARDS_JSON_API].join('|');
    },
    // Changes when the data source ('api' or 'json') or its URLs change.
    cellCardsDataSourceKey: function () {
      return [
        this.envVars?.CELL_CARDS_DATA_SOURCE,
        this.envVars?.CELL_CARDS_API,
        this.envVars?.CELL_CARDS_SOURCE_ID,
        this.envVars?.CELL_CARDS_JSON_API,
      ].join('|');
    },
    filterEntry: function () {
      return {
        numberOfHits: this.totalFilteredCount,
        filterFacets: this.activeFilters,
        showFilters: true,
        options: this.filterOptions,
        helper: {
          within: "'mouse' OR 'human'",
          between: "'species' AND 'soma location'",
        },
      };
    },
  },
  watch: {
    activeSpecies: {
      deep: true,
      immediate: true,
      handler: 'syncActiveSpeciesFilters',
    },
    cellCardsDataSourceKey: function (newKey, oldKey) {
      if (newKey !== oldKey) {
        this.reloadCellTypes();
      }
    },
    nervoSensusKey: {
      handler: 'fetchNervoSensusIds',
      immediate: true,
    },
  },
  mounted: function () {
    this.fetchCellTypes();
  },
  methods: {
    syncCascaderFromActiveFilters: function () {
      if (!this.cascaderIsReady || !this.$refs.filtersRef) {
        return;
      }

      if (this.activeFilters.length) {
        this.$refs.filtersRef.setCascader(this.activeFilters);
        return;
      }

      this.$refs.filtersRef.checkShowAllBoxes();
    },
    syncActiveSpeciesFilters: function () {
      this.page = 1;
      this.start = 0;
      const normalizedActiveSpecies = this.getValidatedActiveSpecies();
      const nonSpeciesFilters = this.activeFilters.filter((activeFilter) => {
        return activeFilter?.term?.toLowerCase() !== 'species';
      });

      let speciesFilters = normalizedActiveSpecies.map((species) => {
        return {
          facetPropPath: 'species',
          facet: capitalise(species),
          term: 'Species',
          tagLabel: capitalise(species),
        };
      });

      // The map's species do not hide a card opened from a link (e.g. a mouse cell type on
      // the human map): the species filters are left out, as openCellType does.
      const linkedCard =
        this.linkedCardId && this.allCellTypes.find((ct) => ct.id === this.linkedCardId);
      if (
        linkedCard &&
        speciesFilters.length &&
        !speciesFilters.some((filter) => this.matchFieldFilter(linkedCard, filter))
      ) {
        speciesFilters = [];
      }

      this.activeFilters = [...nonSpeciesFilters, ...speciesFilters];
      this.syncCascaderFromActiveFilters();
      this.applyFilters(this.activeFilters);
      if (linkedCard) {
        this.revealCard(linkedCard.id);
        // SearchFilters emits the filters again (filterUpdate), which would close the card.
        this.pendingCardId = linkedCard.id;
      }
      this.emitSomaLocations(this.filterOptions);
    },
    /**
     * Load the cards from the data source.
     * @param {boolean} keepFilters keep the filters the user has (a data source change);
     *   otherwise the species filters are set from the map (first load).
     */
    fetchCellTypes: async function (keepFilters = false) {
      const requestKey = this.cellCardsDataSourceKey;
      this.loadingCards = true;
      try {
        const { cellTypes, genes } = await loadCellCards(this.envVars);
        // Ignore the result if the data source changed while loading.
        if (requestKey !== this.cellCardsDataSourceKey) return;

        this.setGeneMappings(cellTypes, genes);
        this.allCellTypes = cellTypes;
        this.filterOptions = this.buildFilterOptions(cellTypes);
        if (keepFilters) {
          // A data source change only changes the data: the filters stay as they are.
          this.applyFilters(this.activeFilters);
          this.syncCascaderFromActiveFilters();
          this.emitSomaLocations(this.filterOptions);
        } else {
          this.emitSomaLocations(this.filterOptions);
          this.syncActiveSpeciesFilters();
        }

        if (this.pendingOpenCellType) {
          const { cellTypeId, filters, query } = this.pendingOpenCellType;
          this.pendingOpenCellType = null;
          this.openCellType(cellTypeId, filters, query);
        }
      } catch (error) {
        console.error('Error fetching cell types:', error);
      } finally {
        if (requestKey === this.cellCardsDataSourceKey) {
          this.loadingCards = false;
        }
      }
    },
    /**
     * Reload the cards after the data source changes ('api' <-> 'json').
     * Search and filters (including species) are kept; the open card and paging are reset.
     */
    reloadCellTypes: function () {
      this.allCellTypes = [];
      this.cellTypes = [];
      this.filterOptions = [];
      this.totalFilteredCount = 0;
      this.activeCardId = null;
      this.linkedCardId = null;
      this.page = 1;
      this.start = 0;
      this.emitSomaLocations(this.filterOptions);
      this.fetchCellTypes(true);
    },
    activateCard: function (cardId) {
      this.pendingCardId = null;
      this.linkedCardId = null;
      this.activeCardId = this.activeCardId === cardId ? null : cardId;
    },
    openCard: function (cardId) {
      this.pendingCardId = null;
      if (cardId !== this.linkedCardId) this.linkedCardId = null;
      this.activeCardId = cardId;
    },
    closeCard: function () {
      this.pendingCardId = null;
      this.linkedCardId = null;
      this.activeCardId = null;
    },
    openSearch: function (filters, query) {
      this.linkedCardId = null;
      this.page = 1;
      this.start = 0;
      this.searchInput = String(query || '').trim();

      const openSearchFilters = (filters || []).map((filter) => {
        const facetPropPath = filter.facetPropPath || this.getFacetPropPath(filter.term);
        // A gene is shown by its display name (e.g. TRPM8), as in the filter options.
        const facet =
          facetPropPath === 'geneBaseNames'
            ? this.geneBaseToDisplay[String(filter.facet || '').toLowerCase()] ||
              capitalise(filter.facet || '')
            : capitalise(filter.facet || '');
        return {
          facetPropPath,
          facet,
          term: filter.term || '',
          tagLabel: facet,
        };
      });
      const normalizedActiveSpecies = this.getValidatedActiveSpecies();
      const speciesFilters = normalizedActiveSpecies.map((species) => {
        return {
          facetPropPath: 'species',
          facet: capitalise(species),
          term: 'Species',
          tagLabel: capitalise(species),
        };
      });

      this.activeFilters = [...openSearchFilters, ...speciesFilters];
      this.syncCascaderFromActiveFilters();
      this.applyFilters(this.activeFilters);
      this.emitSomaLocations(this.filterOptions);
      this.searchHistoryUpdate(this.activeFilters, this.searchInput);
      this.$nextTick(() => this.scrollToTop());
    },
    /**
     * The card property a filter term is about; soma location for any other term
     * (as the soma location filters from the map, which have no facetPropPath).
     */
    getFacetPropPath: function (term) {
      const facetPropPaths = {
        species: 'species',
        'soma location': 'somaLocations',
        gene: 'geneBaseNames',
        source: 'sourceNomenclatureLabel',
      };
      return facetPropPaths[this.normalizeFacetValue(term)] || 'somaLocations';
    },
    /**
     * Open the explorer on a cell type (e.g. from a URL or a share link), with a search and
     * filters ({ facet, term: 'Species' | 'Soma location' | 'Gene' | 'Source' }).
     * The card is opened even when the search or filters would hide it: those are relaxed.
     */
    openCellType: function (cellTypeId, filters = [], query = '') {
      const id = String(cellTypeId || '').trim();
      // The cards are loading: open it once they are loaded (with the filters, as loading
      // sets the species filters from the map again).
      if (!this.allCellTypes.length && this.loadingCards) {
        this.pendingOpenCellType = { cellTypeId: id, filters, query };
        return;
      }

      this.openSearch(filters, query);
      if (!id) return;

      const cellType = this.allCellTypes.find((ct) => ct.id === id);
      if (!cellType) {
        ElMessage({
          message: `Cell type ${id} is not in the cell type explorer.`,
          type: 'info',
          showClose: true,
          duration: 3000,
        });
        return;
      }

      if (!this.matchSearchQuery(cellType, this.normalizeSearchTerms(this.searchInput))) {
        this.searchInput = '';
      }
      // Drop the filter groups (terms) that would hide the card.
      const termsHidingCard = new Set(
        this.activeFilters
          .filter((filter) => this.normalizeFacetValue(filter.facet) !== 'show all')
          .map((filter) => this.normalizeFacetValue(filter.term))
          .filter((term) => {
            return !this.activeFilters.some((filter) => {
              return (
                this.normalizeFacetValue(filter.term) === term &&
                this.matchFieldFilter(cellType, filter)
              );
            });
          }),
      );
      if (termsHidingCard.size) {
        this.activeFilters = this.activeFilters.filter((filter) => {
          return !termsHidingCard.has(this.normalizeFacetValue(filter.term));
        });
      }

      this.revealCard(id);
      // SearchFilters emits the filters again (filterUpdate), which would close the card.
      this.pendingCardId = id;
      this.linkedCardId = id;
      this.syncCascaderFromActiveFilters();
      this.emitSomaLocations(this.filterOptions);
    },
    fetchNervoSensusIds: async function () {
      const key = this.nervoSensusKey;
      if (!this.nervoSensusUrl) {
        this.nervoSensusIds = null;
        return;
      }
      const ids = await loadNervoSensusIds(this.envVars);
      if (key === this.nervoSensusKey) {
        this.nervoSensusIds = ids;
      }
    },
    getCardNervoSensusLinks: function (cellType) {
      return getNervoSensusLinks(this.nervoSensusUrl, cellType, this.nervoSensusIds);
    },
    clearSearchClicked: function () {
      this.searchInput = '';
      this.searchAndFilterUpdate();
    },
    searchEvent: function (event = false) {
      if (event.keyCode === 13 || event instanceof MouseEvent) {
        this.searchInput = this.searchInput.trim();
        this.searchAndFilterUpdate();
      }
    },
    onResetClick: function () {
      this.pendingCardId = null;
      this.linkedCardId = null;
      this.searchInput = '';
      this.activeFilters = [];
      this.page = 1;
      this.start = 0;
      this.$refs.filtersRef?.checkShowAllBoxes();
      if (this.$refs.searchHistory) {
        this.$refs.searchHistory.selectValue = 'Search history';
      }
      this.applyFilters(this.activeFilters);
      this.emitSomaLocations(this.filterOptions);

      EventBus.emit('trackEvent', {
        event_name: `portal_maps_action_filter`,
        category: `reset`,
        location: 'map_sidebar_cell_type',
      });
    },
    searchAndFilterUpdate: function () {
      this.pendingCardId = null;
      this.linkedCardId = null;
      this.page = 1;
      this.start = 0;
      this.applyFilters(this.activeFilters);
      this.emitSomaLocations(this.filterOptions);
      this.searchHistoryUpdate(this.activeFilters, this.searchInput);
    },
    filterUpdate: function (filters) {
      this.activeFilters = [...filters];
      this.page = 1;
      this.start = 0;
      this.applyFilters(this.activeFilters);

      // SearchFilters emits the filters set by syncCascaderFromActiveFilters about 600 ms later.
      // Going back to page 1 would close a card opened from a related or equivalent cell.
      if (this.pendingCardId) {
        const cardId = this.pendingCardId;
        this.pendingCardId = null;
        this.revealCard(cardId);
      } else {
        // The user changed the filters.
        this.linkedCardId = null;
      }

      this.emitSomaLocations(this.filterOptions);
      this.searchHistoryUpdate(this.activeFilters, this.searchInput);
      this.loadingCards = false;
    },
    numberPerPageUpdate: function (value) {
      this.numberPerPage = parseInt(value, 10) || 10;

      EventBus.emit('trackEvent', {
        event_name: `portal_maps_cell_type_perPage`,
        category: value + '',
        location: 'map_sidebar_cell_type',
      });

      const preventPaginationTracking = this.page === 1;
      this.pageChange(1, preventPaginationTracking);
    },
    pageChange: function (page, preventTracking = false) {
      this.pendingCardId = null;
      this.linkedCardId = null;
      this.page = page;
      this.start = (page - 1) * this.numberPerPage;
      this.applyFilters(this.activeFilters);
      this.scrollToTop();

      if (!preventTracking) {
        EventBus.emit('trackEvent', {
          event_name: `portal_maps_cell_type_pagination`,
          category: `page_${this.page}`,
          location: 'map_sidebar_cell_type',
        });
      }
    },
    scrollToTop: function () {
      if (this.$refs.content) {
        this.$refs.content.scroll({ top: 0, behavior: 'smooth' });
      }
    },
    filtersLoading: function () {
      // SearchFilters only emits loading:true and never emits false.
      // CellCardExplorer filters synchronously, so loading is reset in filterUpdate.
    },
    searchHistoryUpdate: function (filters, search) {
      if (this.$refs.searchHistory) {
        this.$refs.searchHistory.selectValue = 'Search history';
        // save history only if there has value
        if (filters.length || search?.trim()) {
          this.$refs.searchHistory.addSearchToHistory(filters, search);
        }
      }
    },
    searchHistorySearch: function (item) {
      this.searchInput = item.search || '';
      this.activeFilters = Array.isArray(item.filters) ? [...item.filters] : [];
      this.page = 1;
      this.start = 0;
      this.applyFilters(this.activeFilters);

      if (this.$refs.filtersRef) {
        if (this.activeFilters.length) {
          this.$refs.filtersRef.setCascader(this.activeFilters);
        } else {
          this.$refs.filtersRef.checkShowAllBoxes();
        }
      }

      this.emitSomaLocations(this.filterOptions);
    },
    cascaderReady: function () {
      this.cascaderIsReady = true;
      this.syncCascaderFromActiveFilters();
    },
    normalizeFacetValue: function (value) {
      return String(value || '')
        .trim()
        .toLowerCase();
    },
    getSelectedSomaLocationFilters: function () {
      return (this.activeFilters || [])
        .filter((filter) => {
          return (
            this.normalizeFacetValue(filter?.term) === 'soma location' &&
            this.normalizeFacetValue(filter?.facet) !== 'show all'
          );
        })
        .map((filter) => this.normalizeFacetValue(filter?.facet))
        .filter(Boolean);
    },
    getAvailableSpeciesSet: function () {
      const availableSpecies = new Set();

      this.allCellTypes.forEach((cellType) => {
        const species = this.normalizeFacetValue(cellType?.species);
        if (species) {
          availableSpecies.add(species);
        }
      });

      return availableSpecies;
    },
    getValidatedActiveSpecies: function () {
      const availableSpecies = this.getAvailableSpeciesSet();
      const normalizedActiveSpecies = this.activeSpecies
        .map((species) => this.normalizeActiveSpeciesFilterTerm(species))
        .filter(Boolean);

      return [...new Set(normalizedActiveSpecies)].filter((species) => {
        return availableSpecies.has(species);
      });
    },
    getCellTypesForActiveSpecies: function () {
      const normalizedActiveSpecies = this.getValidatedActiveSpecies();
      if (!normalizedActiveSpecies.length) {
        return this.allCellTypes;
      }

      const activeSpeciesSet = new Set(normalizedActiveSpecies);
      return this.allCellTypes.filter((cellType) => {
        const normalizedCellTypeSpecies = this.normalizeActiveSpeciesFilterTerm(cellType?.species);
        return activeSpeciesSet.has(normalizedCellTypeSpecies);
      });
    },
    // To update the species from the flatmap,
    // mainly from "human male" and "human female" to "human".
    normalizeActiveSpeciesFilterTerm: function (value) {
      const normalized = this.normalizeFacetValue(value);
      if (normalized === 'human male' || normalized === 'human female') {
        return 'human';
      }
      return normalized;
    },
    setGeneMappings: function (cellTypes, genes = null) {
      const baseToDisplay = {};
      const displayToBase = {};

      // Demo JSON: use its DEFAULT_GENES list ({ base, display }).
      if (Array.isArray(genes)) {
        genes.forEach((gene) => {
          const base = this.normalizeFacetValue(gene?.base);
          const display = String(gene?.display || '').trim();
          if (!base) return;

          baseToDisplay[base] = display || base;
          if (display) {
            displayToBase[this.normalizeFacetValue(display)] = base;
          }
        });

        this.geneBaseToDisplay = baseToDisplay;
        this.geneDisplayToBase = displayToBase;
        return;
      }

      // API: build the mapping from the marker genes of the cards.
      (Array.isArray(cellTypes) ? cellTypes : []).forEach((cellType) => {
        (cellType?.markerGenes || []).forEach((gene) => {
          const display = String(gene?.name || '').trim();
          const base = this.normalizeFacetValue(display);
          if (!base || baseToDisplay[base]) return;

          baseToDisplay[base] = display;
          displayToBase[base] = base;
        });
      });

      this.geneBaseToDisplay = baseToDisplay;
      this.geneDisplayToBase = displayToBase;
    },
    normalizeSearchTerms: function (query) {
      return String(query || '')
        .split(',')
        .map((term) => term.trim().toLowerCase())
        .filter(Boolean);
    },
    getCellTypeSearchText: function (cellType) {
      const relatedCellLabels = (cellType.relatedCells || [])
        .map((relatedCell) => relatedCell.label)
        .filter(Boolean)
        .join(' ');
      const equivalentCellLabels = (cellType.equivalentCells || [])
        .map((equivalentCell) => equivalentCell.label)
        .filter(Boolean)
        .join(' ');

      return [
        cellType.id,
        cellType.preferredLabel,
        cellType.entity,
        cellType.species,
        (cellType.somaLocations || []).join(' '),
        (cellType.sensoryTerminalLocations || []).join(' '),
        (cellType.sensoryTerminalStructures || []).join(' '),
        (cellType.axonTerminalLocations || []).join(' '),
        cellType.circuitRole,
        cellType.neurotransmitter,
        cellType.creLine,
        cellType.geneExpressionString,
        cellType.fiberTypeString,
        cellType.physiologyString,
        cellType.sourceNomenclatureLabel,
        relatedCellLabels,
        equivalentCellLabels,
        // Synonyms of genes, locations and phenotypes (query 39), e.g. "parvalbumin" for Pvalb.
        (cellType.synonyms || []).join(' '),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
    },
    matchSearchQuery: function (cellType, searchTerms) {
      if (!searchTerms.length) {
        return true;
      }

      const searchableText = this.getCellTypeSearchText(cellType);
      return searchTerms.some((term) => searchableText.includes(term));
    },
    buildFacetChildren: function (cellTypes, key) {
      const values = new Set();

      cellTypes.forEach((cellType) => {
        const fieldValue = cellType[key];
        if (Array.isArray(fieldValue)) {
          fieldValue.forEach((item) => {
            const normalized = String(item || '').trim();
            if (normalized) values.add(normalized);
          });
          return;
        }

        const normalized = String(fieldValue || '').trim();
        if (normalized) values.add(normalized);
      });

      return [...values]
        .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
        .map((value) => ({ label: value }));
    },
    hasSourceData: function (cellType) {
      return (cellType?.sourceData || []).some((dataset) => dataset?.uri);
    },
    buildFilterOptions: function (cellTypes) {
      const options = [
        {
          key: 'species',
          label: 'Species',
          children: this.buildFacetChildren(cellTypes, 'species'),
        },
        {
          key: 'somaLocations',
          label: 'Soma location',
          children: this.buildFacetChildren(cellTypes, 'somaLocations'),
        },
        {
          key: 'geneBaseNames',
          label: 'Gene',
          children: this.buildGeneFacetChildren(cellTypes),
        },
        {
          key: 'sourceNomenclatureLabel',
          label: 'Source',
          children: this.buildFacetChildren(cellTypes, 'sourceNomenclatureLabel'),
        },
        {
          key: 'notes',
          label: 'Notes',
          children: [{ label: 'with notes' }, { label: 'without notes' }],
        },
        {
          key: 'sourceData',
          label: 'Source data',
          // Only shown when some cards have source data (dataset links from the API).
          children: cellTypes.some((cellType) => this.hasSourceData(cellType))
            ? [{ label: 'with source data' }, { label: 'without source data' }]
            : [],
        },
      ];

      return options.filter((option) => option.children.length > 0);
    },
    emitSomaLocations: function (filterOptions) {
      const somaLocationOption = (filterOptions || []).find(
        (option) => option.key === 'somaLocations',
      );
      const availableData = this.getAvailableNameCurieMapping();
      const selectedSomaLocationFilters = this.getSelectedSomaLocationFilters();
      const shouldFilterBySelectedSomaLocations =
        (this.activeFilters || []).length > 0 && selectedSomaLocationFilters.length > 0;
      const selectedSomaLocationSet = new Set(selectedSomaLocationFilters);
      const filteredCellTypes = this.getFilteredCellTypes(this.activeFilters, this.searchInput);
      // UBERON curies come from the API (query 35); localStorage lookup is only a fallback.
      const somaLocationCuries = this.allCellTypes.reduce((curies, cellType) => {
        (cellType?.somaLocationTerms || []).forEach((term) => {
          const normalizedLabel = this.normalizeFacetValue(term?.label);
          if (normalizedLabel && term?.curie && !curies.has(normalizedLabel)) {
            curies.set(normalizedLabel, term.curie);
          }
        });
        return curies;
      }, new Map());
      const somaLocationCounts = filteredCellTypes.reduce((counts, cellType) => {
        (Array.isArray(cellType?.somaLocations) ? cellType.somaLocations : []).forEach(
          (location) => {
            const normalizedLocation = String(location || '')
              .trim()
              .toLowerCase();
            if (!normalizedLocation) return;
            counts.set(normalizedLocation, (counts.get(normalizedLocation) || 0) + 1);
          },
        );
        return counts;
      }, new Map());
      const somaLocations = (somaLocationOption?.children || [])
        .map((child) => String(child?.label || '').trim())
        .filter(Boolean)
        .filter((label) => {
          if (!shouldFilterBySelectedSomaLocations) {
            return true;
          }

          return selectedSomaLocationSet.has(label.toLowerCase());
        })
        .map((label) => {
          const curie =
            somaLocationCuries.get(label.toLowerCase()) ||
            Object.keys(availableData).find(
              (curie) => String(availableData[curie] || '').toLowerCase() === label.toLowerCase(),
            ) ||
            '';

          return {
            label,
            curie,
            count: somaLocationCounts.get(label.toLowerCase()) || 0,
          };
        });

      const uniqueSomaLocations = [
        ...new Map(somaLocations.map((item) => [item.label.toLowerCase(), item])).values(),
      ];

      this.$emit('soma-locations-ready', uniqueSomaLocations);
    },
    getAvailableNameCurieMapping: function () {
      try {
        const availableDataRaw = localStorage.getItem('available-name-curie-mapping');
        return availableDataRaw ? JSON.parse(availableDataRaw) : {};
      } catch {
        return {};
      }
    },
    buildGeneFacetChildren: function (cellTypes) {
      const values = new Set();

      cellTypes.forEach((cellType) => {
        (cellType.geneBaseNames || []).forEach((geneBaseName) => {
          const normalizedBase = this.normalizeFacetValue(geneBaseName);
          if (normalizedBase) values.add(normalizedBase);
        });
      });

      return [...values]
        .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
        .map((base) => ({
          label: this.geneBaseToDisplay[base] || base,
        }));
    },
    matchFieldFilter: function (cellType, filter) {
      const filterFacet = this.normalizeFacetValue(filter.facet);
      const filterTerm = this.normalizeFacetValue(filter.term);

      if (!filterFacet || filterFacet === 'show all') {
        return true;
      }

      if (filterTerm === 'species') {
        return this.normalizeFacetValue(cellType.species) === filterFacet;
      }

      if (filterTerm === 'soma location') {
        return (cellType.somaLocations || []).some((location) => {
          return this.normalizeFacetValue(location) === filterFacet;
        });
      }

      if (filterTerm === 'gene') {
        const selectedGeneBase = this.geneDisplayToBase[filterFacet] || filterFacet;
        return (cellType.geneBaseNames || []).some((geneBaseName) => {
          return this.normalizeFacetValue(geneBaseName) === selectedGeneBase;
        });
      }

      if (filterTerm === 'circuit role') {
        return this.normalizeFacetValue(cellType.circuitRole) === filterFacet;
      }

      if (filterTerm === 'source') {
        return this.normalizeFacetValue(cellType.sourceNomenclatureLabel) === filterFacet;
      }

      if (filterTerm === 'notes') {
        const hasNotes = cellType.alertNotes?.length > 0 || cellType.curatorNotes?.length > 0;
        if (filterFacet === 'with notes') return hasNotes;
        if (filterFacet === 'without notes') return !hasNotes;
        return false;
      }

      if (filterTerm === 'source data') {
        const hasSourceData = this.hasSourceData(cellType);
        if (filterFacet === 'with source data') return hasSourceData;
        if (filterFacet === 'without source data') return !hasSourceData;
        return false;
      }

      return false;
    },
    getFilteredCellTypes: function (filters = this.activeFilters, searchInput = this.searchInput) {
      const searchTerms = this.normalizeSearchTerms(searchInput);
      const activeFilters = (filters || []).filter((filter) => {
        return (
          filter?.term && filter?.facet && this.normalizeFacetValue(filter.facet) !== 'show all'
        );
      });

      const filtersByTerm = activeFilters.reduce((grouped, filter) => {
        const termKey = this.normalizeFacetValue(filter.term);
        if (!grouped[termKey]) {
          grouped[termKey] = [];
        }
        grouped[termKey].push(filter);
        return grouped;
      }, {});

      const filterGroups = Object.values(filtersByTerm);

      return this.allCellTypes
        .filter((cellType) => {
          return filterGroups.every((termGroup) => {
            return termGroup.some((filter) => this.matchFieldFilter(cellType, filter));
          });
        })
        .filter((cellType) => this.matchSearchQuery(cellType, searchTerms));
    },
    applyFilters: function (filters) {
      const filtered = this.getFilteredCellTypes(filters, this.searchInput);

      this.totalFilteredCount = filtered.length;
      this.cellTypes = filtered.slice(this.start, this.start + this.numberPerPage);

      if (!this.cellTypes.some((cellType) => cellType.id === this.activeCardId)) {
        this.activeCardId = null;
      }

      this.$emit('search-changed', {
        query: this.searchInput,
        filter: filters,
        tabType: 'cellType',
      });
    },
    onRelatedCellClick: function (relatedCell) {
      const species = relatedCell.species;
      const label = relatedCell.label;

      // Normalize species (e.g., "human male" -> "human")
      const normalizedSpecies = this.normalizeActiveSpeciesFilterTerm(species);

      // Check if this species filter already exists
      const speciesFilterExists = this.activeFilters.some(function (filter) {
        return (
          this.normalizeFacetValue(filter.term) === 'species' &&
          this.normalizeFacetValue(filter.facet) === this.normalizeFacetValue(normalizedSpecies)
        );
      }, this);

      // Add species filter if not already present
      if (!speciesFilterExists && normalizedSpecies) {
        this.activeFilters.push({
          facetPropPath: 'species',
          facet: capitalise(normalizedSpecies),
          term: 'Species',
          tagLabel: capitalise(normalizedSpecies),
        });
      }

      // Clear search input to avoid text search interfering
      this.searchInput = '';

      // Find the matching cell type by id (or preferredLabel) and open its card
      const matchingCellType = this.allCellTypes.find(function (ct) {
        if (relatedCell.id) {
          return ct.id === relatedCell.id;
        }
        return (ct.preferredLabel || '').toLowerCase() === (label || '').toLowerCase();
      });

      // Keep only the species filters when the other filters would hide the card.
      if (
        matchingCellType &&
        !this.getFilteredCellTypes(this.activeFilters).some((ct) => ct.id === matchingCellType.id)
      ) {
        this.activeFilters = this.activeFilters.filter((filter) => {
          return this.normalizeFacetValue(filter.term) === 'species';
        });
      }

      if (matchingCellType) {
        this.revealCard(matchingCellType.id);
        this.pendingCardId = matchingCellType.id;
      } else {
        this.page = 1;
        this.start = 0;
        this.applyFilters(this.activeFilters);
        this.$nextTick(() => this.scrollToTop());
      }

      // Sync cascader UI. SearchFilters then emits the same filters to filterUpdate,
      // which opens the pending card again.
      this.syncCascaderFromActiveFilters();
      this.emitSomaLocations(this.filterOptions);
    },
    /**
     * Go to the page that has the card, open it and scroll to it.
     * @returns {boolean} false when the current filters and search hide the card
     */
    revealCard: function (cardId) {
      const filtered = this.getFilteredCellTypes(this.activeFilters, this.searchInput);
      const index = filtered.findIndex((cellType) => cellType.id === cardId);
      if (index < 0) {
        return false;
      }

      this.page = Math.floor(index / this.numberPerPage) + 1;
      this.start = (this.page - 1) * this.numberPerPage;
      this.applyFilters(this.activeFilters);
      this.activeCardId = cardId;
      this.$nextTick(() => this.scrollToCard(cardId));
      return true;
    },
    scrollToCard: function (cardId) {
      const indexOnPage = this.cellTypes.findIndex((cellType) => cellType.id === cardId);
      const cardElement = this.$refs.content?.querySelectorAll(':scope > .card')[indexOnPage];
      if (indexOnPage > 0 && cardElement) {
        cardElement.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'nearest' });
      } else {
        this.scrollToTop();
      }
    },
    showSomaLocation: function (name, curie) {
      this.$emit('soma-location-hovered', name, curie);
    },
    onDatasetSearch: function (query) {
      this.$emit('dataset-search', query);
    },
    onConnectivitySearch: function (query) {
      this.$emit('connectivity-search', query);
    },
    /**
     * q37 returns short path ids (e.g. "pain1:12") while connectivity ids are
     * like "ilx:composer/uris/set/pain1/12", so search with "pain1/12".
     * Full ilx/ilxtr ids are kept as they are.
     */
    toConnectivitySearchTerm: function (pathId) {
      const id = String(pathId || '').trim();
      if (id.startsWith('ilx:') || id.startsWith('ilxtr:')) {
        return id;
      }
      return id.replace(/:/g, '/');
    },
    /**
     * Open the connectivity explorer with the neuron populations
     * that share nodes with a cell (query 37).
     */
    onCellConnectivitySearch: async function (cellType) {
      const endpoint = this.envVars?.CELL_CARDS_API;
      if (!endpoint || !cellType?.id) {
        return;
      }

      try {
        const { pathIds } = await fetchCellPaths(
          endpoint,
          this.envVars?.CELL_CARDS_SOURCE_ID,
          cellType.id,
        );

        if (!pathIds.length) {
          ElMessage({
            message: `No neuron populations found for ${cellType.preferredLabel}.`,
            type: 'info',
            showClose: true,
            duration: 3000,
          });
          return;
        }

        this.$emit('connectivity-search', {
          facets: [],
          query: pathIds.map((pathId) => this.toConnectivitySearchTerm(pathId)).join(', '),
        });

        EventBus.emit('trackEvent', {
          event_name: `portal_maps_cell_card_connectivity_search`,
          category: cellType.id,
          location: 'map_sidebar_cell_card',
        });
      } catch (error) {
        console.error('Error fetching neuron populations for cell:', error);
        ElMessage({
          message: 'Unable to load neuron populations for this cell type.',
          type: 'error',
          showClose: true,
          duration: 3000,
        });
      }
    },
    getSearch: function () {
      return this.searchInput;
    },
    getActiveCardId: function () {
      return this.activeCardId || '';
    },
    getFilters: function () {
      const hasFilters = this.activeFilters.some((f) => f.facet.toLowerCase() !== 'show all');
      return hasFilters ? this.activeFilters : [];
    },
  },
};
</script>

<style lang="scss" scoped>
@use '../assets/searchPopover.scss';
@use '../assets/pagination.scss';

.content-card {
  height: 100%;
  flex-flow: column;
  display: flex;
  border: 0;
  border-top-right-radius: 0;
  border-bottom-right-radius: 0;
}

.content-card :deep(.el-card__header) {
  background-color: #292b66;
  padding: 1rem;
}

.content-card :deep(.el-card__body) {
  background-color: #f7faff;
  overflow-y: hidden;
  padding: 1rem;
}

.content {
  // width: 515px;
  flex: 1 1 auto;
  box-shadow: 0 2px 12px 0 rgba(0, 0, 0, 0.06);
  border: solid 1px #e4e7ed;
  background-color: #ffffff;
  overflow-y: scroll;
  scrollbar-width: thin;
  border-radius: var(--el-border-radius-base);
  position: relative;
  max-height: 100%;
}

.scrollbar::-webkit-scrollbar-track {
  border-radius: 10px;
  background-color: #f5f5f5;
}

.scrollbar::-webkit-scrollbar {
  width: 12px;
  right: -12px;
  background-color: #f5f5f5;
}

.scrollbar::-webkit-scrollbar-thumb {
  border-radius: 4px;
  box-shadow: 0 2px 4px 0 rgba(0, 0, 0, 0.06);
  background-color: #979797;
}

.el-button-link {
  color: white !important;
  text-decoration: underline;
  text-underline-offset: 2px;
  border-color: transparent !important;
  background-color: transparent !important;
  padding: 2px !important;
  height: auto !important;

  &:hover {
    text-decoration-color: transparent;
    box-shadow: none !important;
  }
}
</style>
