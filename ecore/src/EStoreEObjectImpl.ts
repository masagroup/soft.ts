// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import {
    ECacheProvider,
    EClass,
    EDynamicProperties,
    EList,
    EMap,
    EObject,
    EObjectImpl,
    EOperation,
    EOPPOSITE_FEATURE_BASE,
    EStore,
    EStoreList,
    EStoreMap,
    EStoreProvider,
    EStructuralFeature,
    isECacheProvider,
    isEReference,
    isMapType,
    isSetValue,
    NO_INDEX
} from "./internal.js"

// noCachedValues is the cache of the objects caching no value.
const noCachedValues: Map<number, any> = new Map()

// EStoreEObjectImpl is an object whose features are all reflective, and whose values are held by
// a store, when it has one: generated classes with reflective feature delegation extend it. It
// caches the values it reads from its store, until clearCache is called.
export class EStoreEObjectImpl extends EObjectImpl implements EDynamicProperties, EStoreProvider, ECacheProvider {
    private _store: EStore | null = null
    private _clz: EClass | null = null
    private _cache: boolean = true
    // The cached values by feature ID. An object caching none shares noCachedValues, never
    // written: its own map is made at its first cached value. An empty map for each object is
    // 185 bytes, as much as the object, for the many objects whose features are fields of their
    // generated class or are never read.
    private _cachedValues: Map<number, any> = noCachedValues
    private _containerInitialized: boolean = false

    constructor() {
        super()
    }

    eClass(): EClass {
        return this._clz ?? this.eStaticClass()
    }

    setEClass(clz: EClass): void {
        this._clz = clz
    }

    eStaticFeatureCount(): number {
        return 0
    }

    eFeatureID(feature: EStructuralFeature): number {
        return this.eClass().getFeatureID(feature)
    }

    eOperationID(operation: EOperation): number {
        return this.eClass().getOperationID(operation)
    }

    eDynamicProperties(): EDynamicProperties {
        return this
    }

    getEStore(): EStore | null {
        return this._store
    }

    // setEStore sets the store of the object, and of the lists it holds: a list read before the
    // object was added to a store wrote to no store, and its elements were lost (soft.go audit E03).
    // The lists and maps of the transient features are kept out of the store. Not caching, the
    // single values are read from the new store, except the transient ones, which are nowhere else
    // (soft.go audit E07). Detached, the object keeps its lists and maps, read
    // or not, with the elements of its previous store (soft.go audit E10), and its single values,
    // read from the previous store when not cached (soft.go audit I08). Attached, the container known
    // in memory is written to the new store. As soft.go SetEStoreLocked (soft.ts audit C05).
    setEStore(store: EStore | null): void {
        if (this._store === store) {
            return
        }
        const oldStore = this._store
        this._store = store
        if (!store && oldStore) {
            // detached: the lists and maps not read yet are created on the previous store, and all
            // of them keep their elements without store; the ones not read yet were created empty
            // after the detach (soft.go audit E10). The single values not cached are read from the
            // previous store: without store, the cache is the only place they are kept
            const count = this.eClass().getFeatureCount() - this.eStaticFeatureCount()
            for (let id = 0; id < count; id++) {
                const feature = this.eDynamicFeature(id)
                if (feature.isTransient() || this._cachedValues.has(id)) {
                    continue
                }
                if (feature.isMany()) {
                    this.ownCachedValues().set(
                        id,
                        isMapType(feature) ? this.eCreateMap(feature, oldStore) : this.eCreateList(feature, oldStore)
                    )
                } else if (oldStore.isSet(this, feature)) {
                    const value = oldStore.get(this, feature, NO_INDEX)
                    if (value !== undefined && value !== null) {
                        this.ownCachedValues().set(id, value)
                    }
                }
            }
            for (const [id, v] of this._cachedValues) {
                if (v instanceof EStoreList && !this.eDynamicFeature(id).isTransient()) {
                    v.setEStore(null)
                }
            }
        } else if (store) {
            if (!this._cache) {
                this.dropCachedValues((feature) => feature.isMany() || feature.isTransient())
            }
            for (const [id, v] of this._cachedValues) {
                if (v instanceof EStoreList && !this.eDynamicFeature(id).isTransient()) {
                    v.setEStore(store)
                }
            }
            // the container known in memory: an unknown one is the one the store has
            if (this._containerInitialized) {
                this.setContainerInStore(super.eInternalContainer(), super.eInternalContainerFeatureID())
            }
        }
    }

    // setCache sets whether the object caches the values it reads from its store. Not caching with a
    // store, the single values are read again from it; the lists and maps, switched to the new
    // caching, are kept, as their holders keep them: the next read made a second list (soft.go
    // audit E06), and the transient values, which are nowhere else (soft.go audit E07).
    setCache(cache: boolean): void {
        if (this._cache != cache) {
            this._cache = cache
            for (const v of this._cachedValues.values()) {
                if (isECacheProvider(v)) {
                    v.setCache(cache)
                }
            }
            if (!cache && this.getEStore()) {
                this.dropCachedValues((feature) => feature.isMany() || feature.isTransient())
            }
        }
    }

    // ownCachedValues returns the map of the cached values of the object, to write to: its own.
    private ownCachedValues(): Map<number, any> {
        if (this._cachedValues === noCachedValues) {
            this._cachedValues = new Map()
        }
        return this._cachedValues
    }

    // dropCachedValues drops the cached values of the features keep does not report.
    private dropCachedValues(keep: (feature: EStructuralFeature) => boolean): void {
        for (const id of [...this._cachedValues.keys()]) {
            if (!keep(this.eDynamicFeature(id))) {
                this._cachedValues.delete(id)
            }
        }
    }

    isCache(): boolean {
        return this._cache
    }

    // clearCache drops the cached values: they are read again from the store. The values of the
    // transient features, which the store does not hold, are kept: they are the only copy (soft.go
    // audit E07), as are all the values of an object without store.
    clearCache(): void {
        if (this.getEStore()) {
            this.dropCachedValues((feature) => feature.isTransient())
        }
    }

    eDynamicGet(dynamicFeatureID: number): any {
        let result = this._cachedValues.get(dynamicFeatureID)
        if (result === undefined || result === null) {
            let shouldCache = false
            const feature = this.eDynamicFeature(dynamicFeatureID)
            const store = feature.isTransient() ? null : this.getEStore()
            if (feature.isMany()) {
                result = isMapType(feature) ? this.eCreateMap(feature, store) : this.eCreateList(feature, store)
                shouldCache = true
            } else if (store) {
                result = store.get(this, feature, NO_INDEX)
                shouldCache = this._cache
            }
            if (shouldCache && result !== undefined && result !== null) {
                this.ownCachedValues().set(dynamicFeatureID, result)
            }
        }
        return result ?? null
    }

    eDynamicSet(dynamicFeatureID: number, newValue: any): void {
        const feature = this.eDynamicFeature(dynamicFeatureID)
        if (!feature.isTransient()) {
            const store = this.getEStore()
            if (store) {
                store.set(this, feature, NO_INDEX, newValue, false)
            }
        }
        if (this._cache || !this.getEStore() || feature.isTransient()) {
            this.ownCachedValues().set(dynamicFeatureID, newValue)
        }
    }

    // eDynamicIsSet answers from a cached value first, as soft.go: a value set before the store was
    // set is in the cache only (soft.ts audit C05). Not for an unsettable feature with a store: its
    // cached value may be the default read from the store, which only the store knows is unset.
    eDynamicIsSet(dynamicFeatureID: number): boolean {
        const feature = this.eDynamicFeature(dynamicFeatureID)
        const store = feature.isTransient() ? null : this.getEStore()
        const cached = this._cachedValues.get(dynamicFeatureID)
        if (cached !== undefined && cached !== null && !(store && feature.isUnsettable())) {
            return isSetValue(feature, cached)
        }
        if (store) {
            return store.isSet(this, feature)
        }
        return isSetValue(feature, this._cachedValues.get(dynamicFeatureID))
    }

    eDynamicUnset(dynamicFeatureID: number): void {
        this._cachedValues.delete(dynamicFeatureID)
        const feature = this.eDynamicFeature(dynamicFeatureID)
        if (!feature.isTransient()) {
            const store = this.getEStore()
            if (store) {
                store.unSet(this, feature)
            }
        }
    }

    // eCreateList creates the list of a many-valued feature, held by store when there is one.
    protected eCreateList(feature: EStructuralFeature, store: EStore | null): EList<any> {
        return new EStoreList<any>(this, feature, store, this._cache)
    }

    // eCreateMap creates the map of a map feature, whose entries are held by store when there is
    // one, as the elements of a list (soft.go EStoreMap).
    protected eCreateMap(feature: EStructuralFeature, store: EStore | null): EMap<any, any> {
        return new EStoreMap<any, any>(this, feature, store, this._cache)
    }

    eInternalContainer(): EObject | null {
        this.initializeContainerFromStore()
        return super.eInternalContainer()
    }

    eInternalContainerFeatureID(): number {
        this.initializeContainerFromStore()
        return super.eInternalContainerFeatureID()
    }

    eSetInternalContainer(container: EObject | null, containerFeatureID: number): void {
        super.eSetInternalContainer(container, containerFeatureID)
        this._containerInitialized = true
        this.setContainerInStore(container, containerFeatureID)
    }

    private eDynamicFeature(dynamicFeatureID: number): EStructuralFeature {
        // the dynamic feature ids are the ids of features of the class of this object
        return this.eClass().getEStructuralFeature(this.eStaticFeatureCount() + dynamicFeatureID)!
    }

    // eResetContainer drops the container known in memory: it is read again from the store on
    // the next access, for an object whose container the store changed.
    protected eResetContainer(): void {
        if (this.getEStore()) {
            super.eSetInternalContainer(null, -1)
            this._containerInitialized = false
        }
    }

    private initializeContainerFromStore(): void {
        if (this._containerInitialized) {
            return
        }
        const store = this.getEStore()
        if (store) {
            // a store failing to read the container leaves it to be read again
            const [container, feature] = store.getContainer(this)
            this._containerInitialized = true
            if (container && feature) {
                let featureID = EOPPOSITE_FEATURE_BASE - container.eClass().getFeatureID(feature)
                if (isEReference(feature)) {
                    const opposite = feature.getEOpposite()
                    if (opposite) {
                        featureID = this.eClass().getFeatureID(opposite)
                    }
                }
                super.eSetInternalContainer(container, featureID)
            }
        }
    }

    private setContainerInStore(container: EObject | null, containerFeatureID: number): void {
        const store = this.getEStore()
        if (store) {
            let containerFeature: EStructuralFeature | null = null
            if (container) {
                if (containerFeatureID <= EOPPOSITE_FEATURE_BASE) {
                    containerFeature = container.eClass().getEStructuralFeature(EOPPOSITE_FEATURE_BASE - containerFeatureID)
                } else {
                    const feature = this.eClass().getEStructuralFeature(containerFeatureID)
                    containerFeature = isEReference(feature) ? feature.getEOpposite() : null
                }
            }
            store.setContainer(this, container, containerFeature)
        }
    }

    // isCached returns whether a value of the feature is cached, for the tests.
    protected isCached(dynamicFeatureID: number): boolean {
        return this._cachedValues.has(dynamicFeatureID)
    }
}

export function isEStoreEObject(o: any): o is EStoreEObjectImpl {
    return o instanceof EStoreEObjectImpl
}
