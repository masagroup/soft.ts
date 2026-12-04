// *****************************************************************************
// Copyright(c) 2026 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { EMapIndex } from "./EMapIndex.js"
import {
    EClass,
    EMap,
    EMapEntry,
    EObject,
    EStore,
    EStoreList,
    EStoreListSharedState,
    EStructuralFeature,
    getClassFactory,
    isECacheProvider
} from "./internal.js"

// sameKey reports whether two keys are the same key, as a Map compares them
function sameKey(a: any, b: any): boolean {
    return a === b || (a !== a && b !== b)
}

// EStoreMap is the map of a map feature of a store object: its entries are the elements of a list
// held by the store, as soft.go EStoreMap, so that the entries written to the store, by this map or
// by another writer of the store, are the entries of the map.
//
// Caching, or without store, the map indexes its entries by key: the index is built from the
// entries at the first lookup, and kept up to date by the changes of the list. Not caching with a
// store, the store holds the entries and may change without the map: a lookup scans the entries
// the store gives.
export class EStoreMap<K, V> extends EStoreList<EMapEntry<K, V> & EObject> implements EMap<K, V> {
    private _index = new EMapIndex<K, EMapEntry<K, V> & EObject>(() => this)
    private _indexed = false

    constructor(owner: EObject, shared: EStoreListSharedState)
    constructor(owner: EObject, feature: EStructuralFeature, store: EStore | null, cache?: boolean)
    constructor(
        owner: EObject,
        featureOrShared: EStructuralFeature | EStoreListSharedState,
        store: EStore | null = null,
        cache: boolean = false
    ) {
        super(owner, featureOrShared as any, store, cache)
    }

    put(key: K, value: V): void {
        const e = this.getEntry(key)
        if (e) {
            e.setValue(value)
        } else {
            // a new entry is not in the list: no duplicate scan
            this.addUnique(this.newEntry(key, value))
        }
    }

    getValue(key: K): V | undefined {
        return this.getEntry(key)?.getValue()
    }

    removeKey(key: K): V | undefined {
        const e = this.getEntry(key)
        if (e) {
            this.remove(e)
            return e.getValue()
        }
        return undefined
    }

    containsKey(key: K): boolean {
        return this.getEntry(key) !== undefined
    }

    containsValue(value: V): boolean {
        for (const e of this.toArray()) {
            if (e.getValue() == value) {
                return true
            }
        }
        return false
    }

    toMap(): Map<K, V> {
        const m = new Map<K, V>()
        const entries = this.isIndexed() ? this.index().values() : this.toArray()
        for (const e of entries) {
            m.set(e.getKey(), e.getValue())
        }
        return m
    }

    setEStore(newStore: EStore | null): void {
        super.setEStore(newStore)
        this.dropIndex()
    }

    setCache(cache: boolean): void {
        super.setCache(cache)
        this.dropIndex()
    }

    // getEntry returns the entry of key: the last one, when several have it
    private getEntry(key: K): (EMapEntry<K, V> & EObject) | undefined {
        if (this.isIndexed()) {
            return this.index().get(key)
        }
        let result: (EMapEntry<K, V> & EObject) | undefined
        for (const e of this.toArray()) {
            if (sameKey(e.getKey(), key)) {
                result = e
            }
        }
        return result
    }

    // isIndexed reports whether the map indexes its entries: it holds them, caching or without
    // store
    private isIndexed(): boolean {
        return this.isCache() || !this.getEStore()
    }

    // index returns the index of the entries, built from them at the first lookup
    private index(): EMapIndex<K, EMapEntry<K, V> & EObject> {
        if (!this._indexed) {
            this._index.clear()
            for (const e of this.toArray()) {
                this._index.add(e)
            }
            this._indexed = true
        }
        return this._index
    }

    // dropIndex drops the index: the entries are another list (a new store, or a change of caching)
    private dropIndex(): void {
        // called by the constructor of the list, before the fields of the map are initialized
        this._index?.clear()
        this._indexed = false
    }

    protected newEntry(key: K, value: V): EMapEntry<K, V> & EObject {
        const entryClass = this.getFeature()!.getEType() as EClass
        // the package of the entry class has a factory
        const eFactory = getClassFactory(this.getOwner(), entryClass)!
        const eEntry = eFactory.create(entryClass) as any as EMapEntry<K, V> & EObject
        // an entry of a class without a store, such as EStringToStringMapEntry, has no cache
        if (isECacheProvider(eEntry)) {
            eEntry.setCache(this.isCache())
        }
        eEntry.setKey(key)
        eEntry.setValue(value)
        return eEntry
    }

    protected didAdd(index: number, e: EMapEntry<K, V> & EObject): void {
        if (this._indexed) {
            this._index.add(e)
        }
        super.didAdd(index, e)
    }

    protected didRemove(index: number, e: EMapEntry<K, V> & EObject): void {
        if (this._indexed) {
            this._index.remove(e)
        }
        super.didRemove(index, e)
    }

    protected didClear(elements: (EMapEntry<K, V> & EObject)[]): void {
        if (this._indexed) {
            this._index.clear()
        }
        super.didClear(elements)
    }

    protected didSet(index: number, newE: EMapEntry<K, V> & EObject, oldE: EMapEntry<K, V> & EObject): void {
        if (this._indexed) {
            this._index.remove(oldE)
            this._index.add(newE)
        }
        super.didSet(index, newE, oldE)
    }
}
