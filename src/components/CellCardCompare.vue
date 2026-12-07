<template>
  <el-dialog
    :model-value="Boolean(cardId)"
    width="min(1100px, 90vw)"
    top="5vh"
    :append-to="dialogContainer"
    destroy-on-close
    :show-close="false"
    class="cell-card-compare-dialog"
    @close="$emit('close')"
  >
    <template #header>
      <div class="compare-title-row">
        <div class="compare-title">{{ title }}</div>
        <!-- The same Close button as on the cell cards -->
        <el-popover width="auto" trigger="hover" :teleported="false" popper-class="popover-map-pin">
          <template #reference>
            <el-button class="button-circle" circle aria-label="Close" @click="$emit('close')">
              <el-icon color="white">
                <el-icon-close />
              </el-icon>
            </el-button>
          </template>
          <span>Close</span>
        </el-popover>
      </div>
      <div class="compare-toolbar">
        <span class="compare-toolbar-item">
          <span class="id-tag">{{ cardId }}</span>
        </span>
        <span class="compare-separator" aria-hidden="true">·</span>
        <span class="compare-toolbar-item compare-summary">
          {{ loading ? 'Loading…' : summary }}
        </span>
        <span class="compare-separator" aria-hidden="true">·</span>
        <el-switch
          v-model="onlyDifferences"
          size="small"
          class="compare-toolbar-item"
          active-text="Only show differences"
        />
        <span class="compare-separator" aria-hidden="true">·</span>
        <!--
          Like CopyToClipboard (map-utilities), but its tooltip is from our Element Plus and
          inside the dialog: CopyToClipboard's tooltip opens behind the dialog.
        -->
        <div>
          Copy this comparison
          <el-tooltip
            ref="copyTooltip"
            :content="copyLabel"
            placement="bottom"
            effect="clipboard-tooltip"
            :hide-after="copyHideAfter"
            :teleported="false"
            @hide="resetCopyLabel"
          >
            <el-button
              class="compare-toolbar-item compare-copy-button"
              size="small"
              :disabled="!copyContent"
              :aria-label="copyLabel"
              @click="copyMarkdown"
            >
              <el-icon :color="copyContent ? '#8300bf' : '#dab3ec'">
                <el-icon-copy-document />
              </el-icon>
            </el-button>
          </el-tooltip>
        </div>
        <div>
          Download all comparisons
          <!-- Every card's comparison in one Markdown file, as the switch shows them. -->
          <el-tooltip
            ref="downloadTooltip"
            :content="downloadLabel"
            placement="bottom"
            effect="clipboard-tooltip"
            :hide-after="downloadHideAfter"
            :teleported="false"
            @hide="resetDownloadLabel"
          >
            <el-button
              class="compare-toolbar-item compare-copy-button"
              size="small"
              :disabled="!downloadAvailable"
              :aria-label="downloadLabel"
              @click="downloadAllComparisons"
            >
              <el-icon :color="downloadAvailable ? '#8300bf' : '#dab3ec'">
                <el-icon-download />
              </el-icon>
            </el-button>
          </el-tooltip>
        </div>
      </div>
    </template>

    <div v-loading="loading" class="compare-body">
      <template v-if="!loading">
        <div class="compare-columns compare-columns--heading">
          <div v-for="side in SIDES" :key="side.key" class="compare-column-heading">
            <div class="compare-column-name">
              {{ side.label }} Data
              <span v-if="!sides[side.key].card" class="compare-missing">
                {{ sides[side.key].note }}
              </span>
            </div>
            <!-- The data version, e.g. v0.1.0-beta (2026-10-02) or sckan-2026-11-11 -->
            <div v-if="dataVersions[side.key]" class="compare-column-version">
              {{ dataVersions[side.key] }}
            </div>
          </div>
        </div>

        <div v-if="!visibleRows.length" class="compare-empty">No differences</div>

        <div
          v-for="row in visibleRows"
          :key="row.key"
          class="card-section"
          :class="{ 'is-different': row.differs }"
        >
          <div class="card-section-title">
            {{ row.label }}
            <span v-if="row.differs" class="compare-differs-chip">Differs</span>
          </div>
          <!-- Where the two APIs give this section differently -->
          <div v-if="row.note" class="compare-note">{{ row.note }}</div>
          <div class="compare-columns">
            <div v-for="side in SIDES" :key="side.key" class="card-list-items">
              <!-- A field this API does not have (not a difference) -->
              <span v-if="row.absent?.[side.key]" class="compare-missing">
                Not in {{ side.label }} data
              </span>
              <span v-else-if="!row[side.key]" class="compare-missing">{{ EMPTY }}</span>
              <span v-else-if="!row[side.key].length" class="compare-missing">{{ EMPTY }}</span>
              <div
                v-else
                v-for="item in row[side.key]"
                :key="item.key"
                class="card-list-item"
                :class="`is-${item.status}`"
              >
                <div class="card-list-item-text">
                  <span>{{ item.text }}</span>
                  <span
                    v-for="detail in item.details || []"
                    :key="detail.label"
                    class="card-list-item-detail"
                  >
                    <span class="card-list-item-detail-label">{{ detail.label }}:</span>
                    {{ detail.value }}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </template>
    </div>
  </el-dialog>
</template>

<script>
// The copy tooltip's look (.el-popper.is-clipboard-tooltip), as on the cards.
import '@abi-software/map-utilities/dist/style.css';
import {
  formatDataVersion,
  getCellCardsDataSource,
  loadCellCardsFrom,
} from '../services/cellCardsDataSource.js';
import {
  EMPTY,
  SOURCE_LABELS,
  allComparisonsToMarkdown,
  compareCellCards,
  comparisonSummary,
  comparisonToMarkdown,
} from '../utils/cellCardCompare.js';
import { downloadTextFile } from '../utils/common.js';

const SIDES = Object.entries(SOURCE_LABELS).map(([key, label]) => ({ key, label }));

// card: the card from that source, or null; note: why there is none;
// version: the source's data version ({ label, date }), when it loaded.
const emptySide = () => ({ card: null, note: '', version: null });

const COPY_LABEL = "Copy this card's comparison as Markdown";
const DOWNLOAD_LABEL = 'Download the comparison of all cards as a Markdown file';

// Text safe in a file name: "v0.1.0-beta (2026-10-02)" -> "v0.1.0-beta-2026-10-02"
const fileNamePart = (text) =>
  String(text || '')
    .trim()
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '');

/**
 * Read-only comparison of one cell card from the JSON and the API, in the card's style.
 */
export default {
  name: 'CellCardCompare',
  props: {
    // The id of the card to compare; the dialog is open while it is set.
    cardId: {
      type: String,
      default: '',
    },
    envVars: {
      type: Object,
      default: () => {},
    },
  },
  emits: ['close'],
  data: function () {
    return {
      SIDES,
      EMPTY,
      loading: false,
      onlyDifferences: true,
      sides: { json: emptySide(), api: emptySide() },
      rows: [],
      // In the map's container, so it shows in fullscreen too (like CopyToClipboard's tooltip).
      dialogContainer: 'body',
      copyLabel: COPY_LABEL,
      copyHideAfter: 0,
      downloadLabel: DOWNLOAD_LABEL,
      downloadHideAfter: 0,
    };
  },
  computed: {
    // The title from the selected data source (the card the dialog was opened from).
    title: function () {
      const current = getCellCardsDataSource(this.envVars);
      const other = SIDES.find((side) => side.key !== current)?.key;
      const card = this.sides[current]?.card || this.sides[other]?.card;
      return card?.preferredLabel || this.cardId;
    },
    visibleRows: function () {
      return this.onlyDifferences ? this.rows.filter((row) => row.differs) : this.rows;
    },
    summary: function () {
      const missing = SIDES.filter((side) => !this.sides[side.key].card);
      if (missing.length === SIDES.length) return 'This card is in neither source';
      if (missing.length) {
        const present = SIDES.find((side) => this.sides[side.key].card);
        return `Only in ${present.label} data`;
      }
      return comparisonSummary(this.rows);
    },
    // The data version of each source as text, e.g. "v0.1.0-beta (2026-10-02)".
    dataVersions: function () {
      return Object.fromEntries(
        SIDES.map((side) => [side.key, formatDataVersion(this.sides[side.key].version)]),
      );
    },
    // The column headings, with the data versions, e.g. "SCKAN data sckan-2026-11-11".
    columns: function () {
      return Object.fromEntries(
        SIDES.map((side) => [side.key, `${side.label} data ${this.dataVersions[side.key]}`.trim()]),
      );
    },
    // Comparing all cards needs both sources (a source that did not load has no version).
    downloadAvailable: function () {
      return !this.loading && SIDES.every((side) => this.sides[side.key].version);
    },
    // The comparison as a Markdown table (what is shown: see "Only show differences").
    copyContent: function () {
      if (this.loading) return '';
      const columns = this.columns;
      return comparisonToMarkdown({
        title: `${this.title} (${this.cardId})`,
        summary: this.summary,
        rows: this.visibleRows,
        missingNotes: { json: this.sides.json.note, api: this.sides.api.note },
        columns,
      });
    },
  },
  watch: {
    cardId: {
      handler: function (cardId) {
        if (cardId) this.load(cardId);
      },
      immediate: true,
    },
  },
  created: function () {
    this.dialogContainer = document.querySelector('.mapcontent') || 'body';
  },
  methods: {
    // As CopyToClipboard: the tooltip says "Copied!", then hides and goes back to its label.
    copyMarkdown: async function () {
      this.copyHideAfter = 600;
      try {
        await navigator.clipboard.writeText(this.copyContent);
        this.copyLabel = 'Copied!';
      } catch (error) {
        console.error('Could not copy the comparison to the clipboard', error);
        this.copyLabel = 'Error trying to copy to clipboard!';
      }
      // Re-position the tooltip for its new text: Element Plus does not follow the size of
      // a tooltip whose content was mounted when it opened, so its arrow would be off.
      await this.$nextTick();
      this.$refs.copyTooltip?.updatePopper?.();
    },
    resetCopyLabel: function () {
      this.copyHideAfter = 0;
      this.copyLabel = COPY_LABEL;
    },
    // Every card's comparison in one Markdown file. Both sources are cached by now.
    downloadAllComparisons: async function () {
      this.downloadHideAfter = 600;
      try {
        const [json, api] = await Promise.all(
          ['json', 'api'].map((source) => loadCellCardsFrom(this.envVars, source)),
        );
        const date = new Date().toISOString().slice(0, 10);
        const markdown = allComparisonsToMarkdown({
          jsonCards: json.cellTypes,
          apiCards: api.cellTypes,
          titleSource: getCellCardsDataSource(this.envVars),
          onlyDifferences: this.onlyDifferences,
          columns: this.columns,
          date,
        });
        // e.g. "nervosensus-v0.1.0-beta-2026-10-02" and "sckan-2026-11-11" (its version
        // already starts with the source name).
        const versions = SIDES.map((side) => {
          const version = fileNamePart(this.dataVersions[side.key]);
          const name = fileNamePart(side.label);
          if (version.toLowerCase().startsWith(name.toLowerCase())) return version;
          return [name, version].filter(Boolean).join('-');
        });
        const filename = `cell-cards-comparison_${versions.join('_')}.md`.toLowerCase();
        downloadTextFile(markdown, filename);
        this.downloadLabel = 'Downloaded!';
      } catch (error) {
        console.error('Could not download the comparisons', error);
        this.downloadLabel = 'Error trying to download!';
      }
      await this.$nextTick();
      this.$refs.downloadTooltip?.updatePopper?.();
    },
    resetDownloadLabel: function () {
      this.downloadHideAfter = 0;
      this.downloadLabel = DOWNLOAD_LABEL;
    },
    load: async function (cardId) {
      this.loading = true;
      this.sides = { json: emptySide(), api: emptySide() };
      this.rows = [];

      // Both sources are cached after their first load, so this is quick after the first time.
      const results = await Promise.allSettled(
        SIDES.map((side) => loadCellCardsFrom(this.envVars, side.key)),
      );
      // Ignore the result if another card was opened while loading.
      if (cardId !== this.cardId) return;

      const sides = {};
      SIDES.forEach((side, index) => {
        const result = results[index];
        if (result.status === 'rejected') {
          sides[side.key] = {
            card: null,
            note: `Could not load: ${result.reason?.message || result.reason}`,
          };
          return;
        }
        const card = result.value.cellTypes.find((cellType) => cellType.id === cardId) || null;
        sides[side.key] = {
          card,
          note: card ? '' : 'Not in this source',
          version: result.value.version || null,
        };
      });

      this.sides = sides;
      this.rows = compareCellCards(sides.json.card, sides.api.card);
      this.loading = false;
    },
  },
};
</script>

<style lang="scss" scoped>
// .id-tag, as on the cell cards
@use '../assets/connectivity-explorer.scss';

// The same fonts and colours as an open cell card (CellCard.vue).
// The title, as on an open card.
.compare-title-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  margin-bottom: 0.75rem;
}

.compare-title {
  font-family: Asap;
  font-size: 18px;
  font-weight: bold;
  line-height: 1.3em;
  letter-spacing: 1.05px;
  color: $app-primary-color;
}

// The toolbar, in the dialog's header: [id] NervoSensus vs SCKAN · summary · switch · Copy
.compare-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 0.75rem;
  font-family: Asap;
  font-size: 14px;
  color: $text-color;

  :deep(.el-switch) {
    --el-switch-on-color: #{$app-primary-color};
  }

  :deep(.el-switch__label) {
    font-family: Asap;
    color: $mediumGrey;

    &.is-active {
      color: $app-primary-color;
    }
  }
}

.compare-toolbar-item {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;

  :deep(.el-switch__label--right) {
    margin-left: 0;
  }
}

// A middle dot between the toolbar items.
.compare-separator {
  color: $lightGrey;
  font-weight: bold;
}

.compare-summary {
  font-weight: 600;
}

// As CopyToClipboard's button on the cards: a round icon button.
.compare-copy-button {
  margin: 0;
  padding: 0.25rem !important;
  font-size: 14px !important;
  border-radius: 50%;
  transition: all 0.25s ease;

  &,
  &:focus,
  &:active {
    color: $app-primary-color !important;
    background: transparent !important;
    border-color: $app-primary-color !important;
    box-shadow: none !important;
  }

  &:hover {
    background: #f3e6f9 !important;
  }

  &.is-disabled {
    border-color: #dab3ec !important;
  }
}

// As the Close button and its hover hint on the cell cards (CellCard.vue).
.button-circle {
  flex-shrink: 0;
  margin: 0;
  width: 24px !important;
  height: 24px !important;
  border: 1px solid $app-primary-color !important;

  &,
  &:hover,
  &:focus,
  &:active {
    background-color: $app-primary-color;
    border-color: $app-primary-color !important;
  }
}

:deep(.el-popper.popover-map-pin) {
  padding: 4px 10px;
  min-width: max-content;
  font-family: Asap;
  font-size: 12px;
  line-height: inherit;
  color: inherit;
  background: #f3ecf6 !important;
  border: 1px solid $app-primary-color;

  & .el-popper__arrow::before {
    border: 1px solid;
    border-color: $app-primary-color;
    background: #f3ecf6;
  }
}

.compare-body {
  min-height: 200px;
  font-family: Asap;
  font-size: 14px;
  color: $text-color;
  display: flex;
  flex-direction: column;
  gap: 1.75rem;
}

.compare-columns {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1rem;
  align-items: start;
}

.compare-columns--heading {
  position: sticky;
  top: 0;
  z-index: 1;
  margin-bottom: -1rem;
  padding: 0.5rem 0;
  background-color: #fff;
  border-bottom: 2px solid $lineColor2;
}

.compare-column-heading {
  display: flex;
  flex-direction: row;
  gap: 0.5rem;
  align-items: center;
}

.compare-column-name {
  font-size: 16px;
  font-weight: 600;
  color: $app-primary-color;

  .compare-missing {
    margin-left: 0.5rem;
    font-size: 13px;
    text-transform: none;
  }
}

// As the details under the values (e.g. URI), so the version reads as information.
.compare-column-version {
  font-size: 14px;
  color: $mediumGrey;
}

.card-section-title {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.75rem;
  font-size: 16px;
  font-weight: 600;
  text-transform: uppercase;
}

.compare-differs-chip {
  padding: 0 8px;
  font-size: 12px;
  font-weight: 500;
  line-height: 20px;
  text-transform: none;
  color: $warning;
  background-color: rgba($warning, 0.08);
  border: 1px solid rgba($warning, 0.4);
  border-radius: 12px;
}

.compare-note {
  margin: -0.25rem 0 0.75rem;
  color: $mediumGrey;
  font-size: 13px;
}

.card-list-items {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

// As .card-list-item on the cards, without the hover and the actions.
.card-list-item {
  position: relative;
  padding: 0.5rem;
  background-color: rgba($app-primary-color, 0.04);
  border-left: 4px solid rgba($app-primary-color, 0.16);
  box-sizing: border-box;

  // Only on one side, or the same item shown differently on the two sides.
  &.is-only,
  &.is-changed {
    background-color: rgba($warning, 0.08);
    border-left-color: $warning;
  }
}

.card-list-item-text {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  word-break: break-word;
}

.card-list-item-detail {
  color: $mediumGrey;
  font-size: 12px;
}

.card-list-item-detail-label {
  color: $lightGrey;
}

.compare-missing {
  color: $lightGrey;
  font-style: italic;
}

.compare-empty {
  color: $mediumGrey;
  text-align: center;
}
</style>

<style lang="scss">
// The dialog itself is teleported, out of the scoped styles' reach.
.cell-card-compare-dialog {
  font-family: Asap;
  border-radius: 5px;
  // Floating above the map.
  box-shadow:
    0 12px 32px rgba(0, 0, 0, 0.18),
    0 2px 8px rgba(0, 0, 0, 0.08);

  .el-dialog__body {
    max-height: 75vh;
    overflow-y: auto;
  }
}
</style>
