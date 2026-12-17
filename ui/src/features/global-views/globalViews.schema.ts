// SPDX-FileCopyrightText: Copyright (c) 2026, NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';
import {
  DagControlsSchema,
  OperatorRuleSchema,
  OperatorTableSchema,
  ResourceFilterSchema,
} from '@/features/view-state/viewState.schema';

export const GLOBAL_VIEWS_SCHEMA = 'quent.global-views';
export const GLOBAL_VIEWS_VERSION = 1;
export const MAX_GLOBAL_VIEWS = 50;
export const MAX_GLOBAL_VIEW_NAME_LENGTH = 80;

const NameSchema = z.string().min(1).max(256);

/**
 * The part of a view that means the same thing on any query: names, enums and numbers.
 * Operator ids, row ids and absolute times are left out on purpose, and the rule stands
 * in for the nodes it selects so each query works out its own.
 */
export const GlobalViewSettingsSchema = z
  .object({
    rule: OperatorRuleSchema.optional(),
    dag: DagControlsSchema.optional(),
    operatorTable: OperatorTableSchema.optional(),
    resourceFilter: ResourceFilterSchema.optional(),
    rootResourceType: NameSchema.optional(),
    showNestedChartRows: z.boolean().optional(),
    longEntityDensity: z
      .union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)])
      .optional(),
  })
  .strip();

export const GlobalViewSchema = z
  .object({
    id: z.uuid(),
    name: z.string().trim().min(1).max(MAX_GLOBAL_VIEW_NAME_LENGTH),
    createdAt: z.number().int().nonnegative(),
    updatedAt: z.number().int().nonnegative(),
    settings: GlobalViewSettingsSchema,
  })
  .strip()
  .refine(view => view.updatedAt >= view.createdAt, {
    path: ['updatedAt'],
    message: 'Updated time cannot precede created time',
  });

/** Read before the views are checked, so a newer or damaged document is told apart. */
export const GlobalViewsDocumentHeaderSchema = z
  .object({
    schema: z.literal(GLOBAL_VIEWS_SCHEMA),
    version: z.number().int().nonnegative(),
    views: z.array(z.unknown()),
  })
  .passthrough();

export type GlobalViewSettings = z.infer<typeof GlobalViewSettingsSchema>;
export type GlobalView = z.infer<typeof GlobalViewSchema>;
