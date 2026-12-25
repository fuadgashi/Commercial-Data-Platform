/**
 * The measures and columns of the semantic model "Commercial-Model" that the chat offers.
 *
 * catalogue.json is written by `node scripts/chat-schema.mjs` from the TMDL definition of the model;
 * never edit it by hand. The chat function shows the catalogue to Claude, and the browser builds
 * every DAX query of the chat from these names.
 */
import catalogue from './catalogue.json' with { type: 'json' };

export interface CatalogueMeasure {
  name: string;
  description: string;
  folder: string;
  /** The static format string of the measure; empty when the model formats it at run time. */
  format: string;
}

export type CatalogueColumnType = 'string' | 'int64' | 'double' | 'decimal' | 'dateTime' | 'boolean';

export interface CatalogueColumn {
  table: string;
  column: string;
  type: CatalogueColumnType;
  description: string;
}

export interface CatalogueTable {
  name: string;
  description: string;
}

/** One item of a calculation group: a time window or a comparison that applies to the measures of a query. */
export interface CatalogueItem {
  name: string;
  description: string;
  /** The format string of the item; empty when the item keeps the format of the measure. */
  format: string;
  /** The format string that the item gives a measure of a percentage; empty when `format` holds for every measure. */
  percentFormat: string;
}

export interface CatalogueGroup {
  table: string;
  column: string;
  description: string;
  items: CatalogueItem[];
}

export interface CatalogueData {
  model: string;
  source: string;
  tables: CatalogueTable[];
  measures: CatalogueMeasure[];
  columns: CatalogueColumn[];
  calculationGroups: CatalogueGroup[];
}

export const catalogueData = catalogue as CatalogueData;
