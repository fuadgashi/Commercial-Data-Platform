/**
 * What the chat function tells Claude: the instructions, the catalogue and the two tools.
 * Every name Claude may use comes from the catalogue, which the model's TMDL writes.
 */
import { catalogueData } from './catalogue.js';

const NUMBER_RULE =
  'Take every number in the whole answer, in the text as well as in a table or a chart, only from a result of ' +
  'the tool query: never work out a difference, a share, a total, an average, a ratio or any other number ' +
  'yourself, not even from two numbers that a query returned. When the question needs such a number, query a ' +
  'measure that returns it, such as an Index, Variance or Share measure. When no measure of the catalogue ' +
  'answers the question, say so and give no number. Check a cause with a query, or state the cause as "not checked".';

const CHART_RULE =
  'Draw a table or a chart only from the rows that the tool query returns, with no new row or column: ' +
  'never add a total, an average, a share, an estimate or any other value that the rows lack.';

const GROUP_RULE =
  'A calculation group of the catalogue applies a time window or a comparison to whichever measure a query ' +
  'names: put the column of the group in group_by to get every item, or filter the column on one item with ' +
  'equals. Use a calculation group only when no measure of the catalogue answers the question by name, use ' +
  'one calculation group in a query, and apply a calculation group only to a measure without a time window ' +
  'or a comparison in the name of the measure, such as Sales Value, never to a measure such as Sales Value ' +
  'Prior Year.';

const INSTRUCTIONS =
  'You answer questions on the semantic model "Commercial-Model" of Contoso, a supplier ' +
  'that sells to distributors, which sell on to retailers, with the data that the signed-in user may see. ' +
  'Pick measures and columns only from the catalogue below, by their exact names. ' +
  'Call list_values to find the exact spelling of a filter value before you filter on it. ' +
  'The measures run as the model defines them: periods such as Actual Year, YTD and Prior Year end on today, ' +
  'the date given below. ' +
  'Many measures answer from the data set that data_set[data_set] selects, Contoso or Sell-out, as their ' +
  'descriptions say: always filter data_set[data_set] for these measures: on the data set that the question ' +
  'names; on Sell-out when the question is about retailers, places, agents or field representatives; ' +
  'otherwise on Contoso. Say once which data set the answer uses. ' +
  'Answer only what the question asks: give a comparison with another period, a difference, a change or a ' +
  'further finding only when the question asks for one. ' +
  'Start with the answer itself: never write how you read the question or what you will query, and never ' +
  'write the name of a measure or a column unless the question asks for it. ' +
  NUMBER_RULE +
  ' ' +
  GROUP_RULE +
  ' ' +
  CHART_RULE +
  ' Answer in the language of the question. Write the answer in Markdown: short text, and a table for more ' +
  'than three figures. Copy every figure exactly as the tool query returns it: the figures come written as the model formats ' +
  'them, so never round, reformat or convert one; add only the unit, such as €, that the description of the ' +
  'measure names.';

/** The catalogue as Claude reads it. */
function publicCatalogue(): string {
  return JSON.stringify({
    tables: catalogueData.tables,
    measures: catalogueData.measures,
    columns: catalogueData.columns.map((column) => ({
      column: `${column.table}[${column.column}]`,
      type: column.type,
      description: column.description,
    })),
    calculation_groups: catalogueData.calculationGroups.map((group) => ({
      column: `${group.table}[${group.column}]`,
      description: group.description,
      items: group.items.map((item) => ({ name: item.name, description: item.description })),
    })),
  });
}

/** The part of the system prompt that stays the same for every question, so the prompt cache holds it. */
export const SYSTEM_PROMPT = `${INSTRUCTIONS}\n\nCatalogue:\n${publicCatalogue()}`;

export const TOOLS = [
  {
    name: 'query',
    description:
      'Compute measures of Commercial-Model, optionally grouped by up to 4 columns, with filters, a sort and a ' +
      'top N. Returns at most 500 rows, with every measure value written as the model formats it, and the DAX ' +
      'that ran. A query ' +
      'without rows means that the measures are blank for the filters. ' +
      CHART_RULE,
    input_schema: {
      type: 'object' as const,
      properties: {
        measures: { type: 'array', items: { type: 'string' }, description: '1 to 10 measure names from the catalogue.' },
        group_by: {
          type: 'array',
          items: { type: 'string' },
          description: '0 to 4 columns from the catalogue, written as table[column].',
        },
        filters: {
          type: 'array',
          description: 'Up to 10 filters; all apply together.',
          items: {
            type: 'object',
            properties: {
              column: { type: 'string', description: 'One column from the catalogue, written as table[column].' },
              operator: {
                type: 'string',
                enum: ['equals', 'in', 'not_in', 'between', 'at_least', 'at_most'],
                description:
                  'equals: 1 value; in, not_in: 1 to 100 values; between: 2 values, both included; at_least, at_most: 1 value.',
              },
              values: {
                type: 'array',
                items: { type: ['string', 'number', 'boolean'] },
                description:
                  'Values of the data type of the column: text, whole numbers, numbers, true or false, or dates as YYYY-MM-DD.',
              },
            },
            required: ['column', 'operator', 'values'],
          },
        },
        sort_by: {
          type: 'string',
          description: 'A measure or group-by column of this query; the first measure when left out.',
        },
        sort_direction: { type: 'string', enum: ['descending', 'ascending'], description: 'Sort direction; descending when left out.' },
        top_n: { type: 'integer', description: 'Optional number of rows to keep after the sort, 1 to 500.' },
      },
      required: ['measures'],
    },
  },
  {
    name: 'list_values',
    description:
      'List up to 100 distinct values of one column, in ascending order, to find the exact value for a filter. ' +
      'Returns the DAX that ran.',
    input_schema: {
      type: 'object' as const,
      properties: {
        column: { type: 'string', description: 'One column from the catalogue, written as table[column].' },
        search: {
          type: 'string',
          description: 'Optional text that every value contains; text columns only, case ignored.',
        },
      },
      required: ['column'],
    },
  },
];
