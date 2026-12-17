// SPDX-FileCopyrightText: Copyright (c) 2026, NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { browserLocalStorage } from '@/features/view-state/viewState.localStorage';
import {
  GLOBAL_VIEWS_SCHEMA,
  GLOBAL_VIEWS_VERSION,
  GlobalViewSchema,
  GlobalViewSettingsSchema,
  GlobalViewsDocumentHeaderSchema,
  MAX_GLOBAL_VIEWS,
  type GlobalView,
  type GlobalViewSettings,
} from './globalViews.schema';

export const GLOBAL_VIEWS_STORAGE_KEY = 'quent.globalViews.v1';

export type GlobalViewsFailureKind =
  | 'unavailable'
  | 'corrupt'
  | 'unsupported'
  | 'full'
  | 'limit'
  | 'missing'
  | 'invalid';

export interface GlobalViewsFailure {
  ok: false;
  kind: GlobalViewsFailureKind;
  message: string;
}

export interface GlobalViewsContents {
  views: GlobalView[];
  /** Entries that failed validation. They are written back untouched so nothing is lost. */
  invalidEntries: unknown[];
}

export type GlobalViewsReadResult = { ok: true; value: GlobalViewsContents } | GlobalViewsFailure;
export type GlobalViewsWriteResult = { ok: true } | GlobalViewsFailure;
export type GlobalViewsCreateResult = { ok: true; id: string } | GlobalViewsFailure;

export interface NewGlobalView {
  name: string;
  settings: GlobalViewSettings;
}

interface RepositoryOptions {
  getStorage?: () => Storage | null;
  now?: () => number;
  newId?: () => string;
}

function failure(kind: GlobalViewsFailureKind, message: string): GlobalViewsFailure {
  return { ok: false, kind, message };
}

const UNAVAILABLE = failure('unavailable', 'Browser storage is not available.');
const MISSING = failure('missing', 'The view no longer exists.');

function readContents(storage: Storage | null): GlobalViewsReadResult {
  if (!storage) {
    return UNAVAILABLE;
  }
  let raw: string | null;
  try {
    raw = storage.getItem(GLOBAL_VIEWS_STORAGE_KEY);
  } catch {
    return UNAVAILABLE;
  }
  if (raw === null) {
    return { ok: true, value: { views: [], invalidEntries: [] } };
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return failure('corrupt', 'Saved views could not be read.');
  }
  const header = GlobalViewsDocumentHeaderSchema.safeParse(json);
  if (!header.success) {
    return failure('corrupt', 'Saved views could not be read.');
  }
  if (header.data.version > GLOBAL_VIEWS_VERSION) {
    return failure('unsupported', 'Saved views were written by a newer version of this app.');
  }
  const views: GlobalView[] = [];
  const invalidEntries: unknown[] = [];
  for (const entry of header.data.views) {
    const parsed = GlobalViewSchema.safeParse(entry);
    if (parsed.success) {
      views.push(parsed.data);
    } else {
      invalidEntries.push(entry);
    }
  }
  return { ok: true, value: { views, invalidEntries } };
}

function writeContents(storage: Storage | null, contents: GlobalViewsContents) {
  if (!storage) {
    return UNAVAILABLE;
  }
  const document = {
    schema: GLOBAL_VIEWS_SCHEMA,
    version: GLOBAL_VIEWS_VERSION,
    views: [...contents.views, ...contents.invalidEntries],
  };
  try {
    storage.setItem(GLOBAL_VIEWS_STORAGE_KEY, JSON.stringify(document));
    return { ok: true } as const;
  } catch {
    return failure('full', 'Browser storage is full or blocked.');
  }
}

function checkName(name: string): GlobalViewsFailure | null {
  return GlobalViewSchema.shape.name.safeParse(name).success
    ? null
    : failure('invalid', 'Give the view a name of up to 80 characters.');
}

export function createGlobalViewsRepository({
  getStorage = browserLocalStorage,
  now = Date.now,
  newId = () => crypto.randomUUID(),
}: RepositoryOptions = {}) {
  /** Reads, applies `change`, and writes back. A failed read never reaches the write. */
  function modify(
    change: (contents: GlobalViewsContents) => GlobalViewsContents | GlobalViewsFailure
  ): GlobalViewsWriteResult {
    const storage = getStorage();
    const current = readContents(storage);
    if (!current.ok) {
      return current;
    }
    const next = change(current.value);
    if ('ok' in next) {
      return next;
    }
    return writeContents(storage, next);
  }

  function replaceView(id: string, edit: (view: GlobalView) => GlobalView): GlobalViewsWriteResult {
    return modify(({ views, invalidEntries }) => {
      if (!views.some(view => view.id === id)) {
        return MISSING;
      }
      return { views: views.map(view => (view.id === id ? edit(view) : view)), invalidEntries };
    });
  }

  return {
    read: (): GlobalViewsReadResult => readContents(getStorage()),

    create({ name, settings }: NewGlobalView): GlobalViewsCreateResult {
      const invalidName = checkName(name);
      if (invalidName) {
        return invalidName;
      }
      const id = newId();
      const timestamp = now();
      const result = modify(({ views, invalidEntries }) => {
        if (views.length >= MAX_GLOBAL_VIEWS) {
          return failure('limit', `You can save up to ${MAX_GLOBAL_VIEWS} views.`);
        }
        const view = GlobalViewSchema.parse({
          id,
          name,
          createdAt: timestamp,
          updatedAt: timestamp,
          settings,
        });
        return { views: [...views, view], invalidEntries };
      });
      return result.ok ? { ok: true, id } : result;
    },

    update(id: string, settings: GlobalViewSettings): GlobalViewsWriteResult {
      const parsed = GlobalViewSettingsSchema.safeParse(settings);
      if (!parsed.success) {
        return failure('invalid', 'The view settings are not valid.');
      }
      return replaceView(id, view => ({ ...view, settings: parsed.data, updatedAt: now() }));
    },

    rename(id: string, name: string): GlobalViewsWriteResult {
      return (
        checkName(name) ??
        replaceView(id, view => ({ ...view, name: name.trim(), updatedAt: now() }))
      );
    },

    remove(id: string): GlobalViewsWriteResult {
      return modify(({ views, invalidEntries }) => {
        const remaining = views.filter(view => view.id !== id);
        return remaining.length === views.length ? MISSING : { views: remaining, invalidEntries };
      });
    },
  };
}

export type GlobalViewsRepository = ReturnType<typeof createGlobalViewsRepository>;
