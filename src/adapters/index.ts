import { getBcbAdapter } from './bcb.adapter.js';
import { getBankAggregatorAdapter } from './bank-aggregator.adapter.js';
import { getComplianceHandoffAdapter } from './compliance-handoff.adapter.js';
import { getSumsubAdapter } from './sumsub.adapter.js';
import { RoutingAdapterFactory } from './routing.adapter.js';

export { getBcbAdapter, getBankAggregatorAdapter, getComplianceHandoffAdapter, getSumsubAdapter, RoutingAdapterFactory };

export function getFiatRailsAdapter() {
  return getBcbAdapter();
}

export function getRoutingAdapter() {
  return RoutingAdapterFactory.getAdapter();
}
