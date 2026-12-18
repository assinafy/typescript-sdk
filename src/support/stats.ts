import { ValidationError } from '../errors';
import type { IDocumentStatsParams } from '../types';
import { assertRecord, cleanParams } from '../utils';

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Validate and serialize the query shared by account and current-user KPI routes. */
export function documentStatsParams(params: IDocumentStatsParams = {}): Record<string, unknown> {
    assertRecord(params, 'statistics parameters');
    const { granularity, month } = params;
    if (granularity !== undefined && granularity !== 'monthly' && granularity !== 'daily') {
        throw new ValidationError('granularity must be monthly or daily');
    }
    if (granularity === 'daily' && !month) {
        throw new ValidationError('month is required when granularity is daily');
    }
    if (month !== undefined && (typeof month !== 'string' || !MONTH_RE.test(month))) {
        throw new ValidationError('month must use YYYY-MM format');
    }
    return cleanParams({ granularity, month });
}
