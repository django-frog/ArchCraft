import { AWS_CATALOG } from '../data/awsCatalog';
import { getRegionRates } from '../data/pricingData';
import { getNodeCostEstimate } from './natTraffic';
import type { AppNode } from '../store/useArchStore';
import type { AwsPricesFile, AwsServiceType, CostLineItem } from '../types/architecture';

export interface CostRow {
  serviceType: AwsServiceType;
  name: string;
  count: number;
  monthly: number;
}

export interface CostSummary {
  total: number;
  rows: CostRow[];
}

/** Monthly cost of a graph using the same pricing engine as the canvas totals. */
export function summarizeCost(nodes: AppNode[], region: string, prices: AwsPricesFile | null): CostSummary {
  const rates = getRegionRates(region, prices);
  const byType = new Map<AwsServiceType, CostRow>();
  for (const node of nodes) {
    const type = node.data.serviceType;
    const monthly = getNodeCostEstimate(node, nodes, rates).monthly;
    const row = byType.get(type) ?? { serviceType: type, name: AWS_CATALOG[type].name, count: 0, monthly: 0 };
    row.count += 1;
    row.monthly += monthly;
    byType.set(type, row);
  }
  const rows = [...byType.values()].filter((row) => row.monthly > 0).sort((a, b) => b.monthly - a.monthly);
  return { total: rows.reduce((sum, row) => sum + row.monthly, 0), rows };
}

/** Cost of one default NAT Gateway, shown when the learner's design does not include one. */
export function priceOfOneNatGateway(region: string, prices: AwsPricesFile | null): { monthly: number; lines: CostLineItem[] } {
  const rates = getRegionRates(region, prices);
  const estimate = AWS_CATALOG['nat-gateway'].calculateMonthlyCost(AWS_CATALOG['nat-gateway'].defaultConfig, rates);
  return { monthly: estimate.monthly, lines: estimate.lineItems };
}

export const formatUsd = (value: number): string =>
  value.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
