// SPDX-FileCopyrightText: Copyright (c) 2026, NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { MAX_GLOBAL_VIEWS } from './globalViews.schema';
import { createGlobalViewsRepository, GLOBAL_VIEWS_STORAGE_KEY } from './globalViews.repository';

function createStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: key => values.get(key) ?? null,
    key: index => [...values.keys()][index] ?? null,
    removeItem: key => values.delete(key),
    setItem: (key, value) => values.set(key, value),
  };
}

const SETTINGS = { resourceFilter: { search: 'gpu' } };

describe('global views repository', () => {
  let storage: Storage;
  let clock: number;
  let repository: ReturnType<typeof createGlobalViewsRepository>;

  beforeEach(() => {
    storage = createStorage();
    clock = 1000;
    repository = createGlobalViewsRepository({ getStorage: () => storage, now: () => clock });
  });

  function views() {
    const result = repository.read();
    if (!result.ok) {
      throw new Error(result.message);
    }
    return result.value.views;
  }

  it('starts empty', () => {
    expect(views()).toEqual([]);
  });

  it('creates a view and reads it back', () => {
    const created = repository.create({ name: ' Gpu only ', settings: SETTINGS });
    expect(created.ok).toBe(true);
    expect(views()).toMatchObject([{ name: 'Gpu only', settings: SETTINGS, createdAt: 1000 }]);
  });

  it('is shared by every query: nothing in the key names an engine or query', () => {
    repository.create({ name: 'a', settings: SETTINGS });
    expect(storage.getItem(GLOBAL_VIEWS_STORAGE_KEY)).not.toBeNull();
    expect(storage.length).toBe(1);
  });

  it('updates settings and bumps the update time only', () => {
    const created = repository.create({ name: 'a', settings: SETTINGS });
    if (!created.ok) {
      throw new Error('create failed');
    }
    clock = 2000;
    const next = { dag: { layoutDirection: 'top-to-bottom' as const } };
    expect(repository.update(created.id, next).ok).toBe(true);
    expect(views()[0]).toMatchObject({ settings: next, createdAt: 1000, updatedAt: 2000 });
  });

  it('refuses invalid settings instead of hiding the view', () => {
    const created = repository.create({ name: 'a', settings: SETTINGS });
    if (!created.ok) {
      throw new Error('create failed');
    }
    const bad = { dag: { layoutDirection: 'sideways' } } as never;
    expect(repository.update(created.id, bad)).toMatchObject({ ok: false, kind: 'invalid' });
    expect(views()).toHaveLength(1);
  });

  it('renames a view', () => {
    const created = repository.create({ name: 'a', settings: SETTINGS });
    if (!created.ok) {
      throw new Error('create failed');
    }
    expect(repository.rename(created.id, ' b ').ok).toBe(true);
    expect(views()[0].name).toBe('b');
  });

  it('removes a view', () => {
    const created = repository.create({ name: 'a', settings: SETTINGS });
    if (!created.ok) {
      throw new Error('create failed');
    }
    expect(repository.remove(created.id).ok).toBe(true);
    expect(views()).toEqual([]);
  });

  it('reports a view that no longer exists', () => {
    const result = repository.remove(crypto.randomUUID());
    expect(result).toMatchObject({ ok: false, kind: 'missing' });
  });

  it('rejects a blank name', () => {
    expect(repository.create({ name: '  ', settings: SETTINGS })).toMatchObject({
      ok: false,
      kind: 'invalid',
    });
  });

  it('stops at the view limit', () => {
    for (let i = 0; i < MAX_GLOBAL_VIEWS; i++) {
      repository.create({ name: `v${i}`, settings: SETTINGS });
    }
    expect(repository.create({ name: 'one more', settings: SETTINGS })).toMatchObject({
      ok: false,
      kind: 'limit',
    });
  });

  it('keeps a corrupt entry instead of dropping it when saving another view', () => {
    storage.setItem(
      GLOBAL_VIEWS_STORAGE_KEY,
      JSON.stringify({
        schema: 'quent.global-views',
        version: 1,
        views: [{ nonsense: true }],
      })
    );
    const read = repository.read();
    expect(read.ok && read.value.invalidEntries).toHaveLength(1);
    repository.create({ name: 'a', settings: SETTINGS });
    expect(JSON.parse(storage.getItem(GLOBAL_VIEWS_STORAGE_KEY)!).views).toHaveLength(2);
  });

  it('refuses to overwrite a document from a newer version', () => {
    storage.setItem(
      GLOBAL_VIEWS_STORAGE_KEY,
      JSON.stringify({ schema: 'quent.global-views', version: 99, views: [] })
    );
    expect(repository.read()).toMatchObject({ ok: false, kind: 'unsupported' });
    expect(repository.create({ name: 'a', settings: SETTINGS })).toMatchObject({
      ok: false,
      kind: 'unsupported',
    });
  });

  it('reports unreadable storage without throwing', () => {
    const broken = {
      getItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
      removeItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
    } as unknown as Storage;
    const blocked = createGlobalViewsRepository({ getStorage: () => broken });
    expect(blocked.read()).toMatchObject({ ok: false, kind: 'unavailable' });
    expect(blocked.create({ name: 'a', settings: SETTINGS })).toMatchObject({ ok: false });
  });
});
