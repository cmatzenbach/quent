// SPDX-FileCopyrightText: Copyright (c) 2026, NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vite-plus/test';
import { GlobalViewSchema, GlobalViewSettingsSchema } from './globalViews.schema';

const RULE = {
  search: 'join',
  typeNames: ['HashJoin'],
  plans: [],
  workers: [],
  statConditions: [{ field: 'tasks_processed', mode: 'topN', value: 3 }],
};

describe('global view settings', () => {
  it('keeps the portable fields', () => {
    const parsed = GlobalViewSettingsSchema.parse({
      rule: RULE,
      dag: { nodeColorField: 'rows', layoutDirection: 'top-to-bottom' },
      operatorTable: { aggregation: 'sum' },
      resourceFilter: { search: 'gpu', showOthers: false },
      rootResourceType: 'node',
      showNestedChartRows: true,
      longEntityDensity: 2,
    });
    expect(parsed.rule?.typeNames).toEqual(['HashJoin']);
    expect(parsed.resourceFilter?.search).toBe('gpu');
    expect(parsed.longEntityDensity).toBe(2);
  });

  it('drops anything tied to one query', () => {
    const parsed = GlobalViewSettingsSchema.parse({
      rule: RULE,
      operatorNodeIds: ['n1'],
      ruleNodeIds: ['n2'],
      expandedRowIds: ['r1'],
      zoomRange: { start: 0, end: 10 },
      route: { engineId: 'e', queryId: 'q', tab: 'timeline' },
    });
    expect(Object.keys(parsed)).toEqual(['rule']);
  });

  it('accepts an empty view', () => {
    expect(GlobalViewSettingsSchema.parse({})).toEqual({});
  });
});

describe('global view', () => {
  const base = {
    id: crypto.randomUUID(),
    name: '  Top joins  ',
    createdAt: 10,
    updatedAt: 20,
    settings: { rule: RULE },
  };

  it('trims the name', () => {
    expect(GlobalViewSchema.parse(base).name).toBe('Top joins');
  });

  it('rejects an empty name', () => {
    expect(GlobalViewSchema.safeParse({ ...base, name: '   ' }).success).toBe(false);
  });

  it('rejects an update time before the creation time', () => {
    expect(GlobalViewSchema.safeParse({ ...base, updatedAt: 5 }).success).toBe(false);
  });
});
