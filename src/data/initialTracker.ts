import { parseCsvText, parseSummaryRows } from '../services/sheetsApi';
import { CURRENT_PARSER_VERSION, LinkedSheet } from '../types/affiliate';

const ATTACHED_AWIN_SUMMARY_CSV = `Monthly Publisher Summary - AWIN (Advertiser 11684),,,,,,,,,,,,,
Yellow cells = you type them (tab name + month). Everything else is formula. Revenue/commission are in the network report currency.,,,,,,,,,,,,,
,,,,,,,,,,,,,
Tab name,Month,Total Revenue,Total Commission,Total Clicks,Transactions,Publishers listed,Publishers with sales,New publishers: revenue,Old publishers: revenue,New publishers with sales,Old publishers with sales,New share of revenue,Revenue change vs prev month
TOTAL,,"649,081.99","67,865.84","1,269,173.00","6,426.00","2,423.00",637.00,"1,281.42","646,156.87",6.00,628.00,0.02,-0.20
March 2026,March 2026,"99,230.77","8,338.22","191,390",899,270,72,0.00,"99,230.77",0,72,0.0%,
April 2026,April 2026,"133,530.93","11,167.92","197,141","1,275",268,72,0.00,"133,140.75",0,71,0.0%,34.6%
May 2026,May 2026,"87,238.21","20,559.85","207,292",943,288,77,0.00,"86,409.91",0,76,0.0%,-34.7%
June 2026,June 2026,"100,685.96","8,428.39","105,163","1,038",278,81,233.39,"100,027.35",1,79,0.2%,15.4%
July 2026,July 2026,"64,945.65","5,575.24","122,026",631,307,82,64.62,"64,881.03",1,81,0.1%,-35.5%
August 2026,August 2026,"64,429.94","5,611.75","130,333",663,314,84,883.58,"63,546.36",2,82,1.4%,-0.8%
September 2026,September 2026,"42,050.36","3,591.70","157,220",429,333,81,38.57,"42,011.79",1,80,0.1%,-34.7%
Oct 2026,October 2026,"56,970.17","4,592.77","158,608",548,365,88,61.26,"56,908.91",1,87,0.1%,35.5%`;

export function getInitialAttachedSheet(): LinkedSheet {
  const grid = parseCsvText(ATTACHED_AWIN_SUMMARY_CSV);
  const { rows: summaryRows, columnMapping } = parseSummaryRows(grid);

  return {
    id: 'attached-awin-11684',
    sourceType: 'csv_import',
    name: 'AWIN DE (Advertiser 11684)',
    network: 'AWIN',
    region: 'DE',
    currency: '€',
    addedAt: '2026-11-23T00:00:00.000Z',
    lastSyncedAt: '2026-11-23T00:00:00.000Z',
    syncStatus: 'synced',
    parserVersion: CURRENT_PARSER_VERSION,
    needsResync: false,
    summaryRows,
    publisherRows: [],
    tabs: [
      {
        title: 'Monthly Publisher Summary',
        rowCount: grid.length,
        detectedType: 'summary',
        headers: grid[3] || [],
        parsedRows: summaryRows.length,
        columnMapping,
      },
    ],
  };
}
