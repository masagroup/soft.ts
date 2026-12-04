// *****************************************************************************
// Copyright(c) 2026 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import {
    EClass,
    EMap,
    EMapEntry,
    EObject,
    EReference,
    EStore,
    EStoreEObjectImpl,
    EStoreMap,
    getEcoreFactory,
    getEcorePackage
} from "./internal.js"
import { MemoryStore } from "./testing/MemoryStore.js"

// a class with a map feature, of EStringToStringMapEntry entries
function newModel(): { eClass: EClass; map: EReference } {
    const f = getEcoreFactory()
    const eClass = f.createEClass()
    eClass.setName("Holder")
    const map = f.createEReference()
    map.setName("map")
    map.setEType(getEcorePackage().getEStringToStringMapEntry())
    map.setContainment(true)
    map.setUpperBound(-1)
    eClass.getEStructuralFeatures().add(map)
    f.createEPackage().getEClassifiers().add(eClass)
    return { eClass, map }
}

function newObject(eClass: EClass, store: EStore | null, cache: boolean): EStoreEObjectImpl {
    const o = new EStoreEObjectImpl()
    o.setEClass(eClass)
    o.setCache(cache)
    o.setEStore(store)
    return o
}

// newEntry creates an entry, as another writer of the store does
function newEntry(key: string, value: string): EMapEntry<string, string> & EObject {
    const e = getEcoreFactory().createEStringToStringMapEntry() as any as EMapEntry<string, string> & EObject
    e.setKey(key)
    e.setValue(value)
    return e
}

// keys returns the keys of the entries the store holds for the map of o
function keys(store: EStore, o: EObject, map: EReference): string[] {
    return store.toArray(o, map).map((e: EMapEntry<string, string>) => e.getKey())
}

describe("EStoreMap", () => {
    test("the map of a store object is an EStoreMap held by its store", () => {
        const { eClass, map } = newModel()
        const store = new MemoryStore()
        const o = newObject(eClass, store, false)
        const m = o.eGet(map) as EMap<string, string>
        expect(m).toBeInstanceOf(EStoreMap)
        expect((m as EStoreMap<string, string>).getEStore()).toBe(store)
    })

    // a map read the entries a recorder wrote to the store, in a view: the map was kept in memory,
    // out of the store, and was empty
    test.each([false, true])("reads the entries written to the store, cache %s", (cache) => {
        const { eClass, map } = newModel()
        const store = new MemoryStore()
        const o = newObject(eClass, store, cache)
        store.add(o, map, 0, newEntry("a", "1"))
        store.add(o, map, 1, newEntry("b", "2"))

        const m = o.eGet(map) as EMap<string, string>
        expect(m.size()).toBe(2)
        expect(m.getValue("a")).toBe("1")
        expect(m.getValue("b")).toBe("2")
        expect(m.containsKey("c")).toBe(false)
        expect(m.containsValue("2")).toBe(true)
        expect([...m.toMap()]).toEqual([
            ["a", "1"],
            ["b", "2"]
        ])
        expect(o.eIsSet(map)).toBe(true)
    })

    // not caching, the store holds the entries and another writer may change them after a lookup
    test("not caching, a lookup sees the entries written to the store after it", () => {
        const { eClass, map } = newModel()
        const store = new MemoryStore()
        const o = newObject(eClass, store, false)
        const m = o.eGet(map) as EMap<string, string>
        expect(m.getValue("a")).toBeUndefined()
        store.add(o, map, 0, newEntry("a", "1"))
        expect(m.getValue("a")).toBe("1")
        store.remove(o, map, 0, false)
        expect(m.containsKey("a")).toBe(false)
        expect(m.toMap().size).toBe(0)
    })

    test.each([false, true])("put, getValue and removeKey write to the store, cache %s", (cache) => {
        const { eClass, map } = newModel()
        const store = new MemoryStore()
        const o = newObject(eClass, store, cache)
        const m = o.eGet(map) as EMap<string, string>

        m.put("a", "1")
        m.put("b", "2")
        expect(keys(store, o, map)).toEqual(["a", "b"])
        // a put of a key replaces the value of its entry
        m.put("a", "3")
        expect(keys(store, o, map)).toEqual(["a", "b"])
        expect(m.getValue("a")).toBe("3")

        expect(m.removeKey("a")).toBe("3")
        expect(keys(store, o, map)).toEqual(["b"])
        expect(m.containsKey("a")).toBe(false)
        expect(m.getValue("b")).toBe("2")

        m.clear()
        expect(keys(store, o, map)).toEqual([])
        expect(m.containsKey("b")).toBe(false)
    })

    // the index of a caching map is built from the entries of its store, then follows the changes
    // of the list: a removal by index too
    test("caching, the index follows the changes of the list", () => {
        const { eClass, map } = newModel()
        const store = new MemoryStore()
        const o = newObject(eClass, store, false)
        store.add(o, map, 0, newEntry("a", "1"))
        o.setCache(true)
        const m = o.eGet(map) as EMap<string, string>
        expect(m.getValue("a")).toBe("1")
        m.add(newEntry("b", "2"))
        expect(m.getValue("b")).toBe("2")
        m.removeAt(0)
        expect(m.containsKey("a")).toBe(false)
        m.set(0, newEntry("c", "3"))
        expect(m.containsKey("b")).toBe(false)
        expect(m.getValue("c")).toBe("3")
        expect(keys(store, o, map)).toEqual(["c"])
    })

    // a new store, or a change of caching, gives other entries: the index built before is dropped
    test("a new store gives its entries", () => {
        const { eClass, map } = newModel()
        const store = new MemoryStore()
        const o = newObject(eClass, store, false)
        store.add(o, map, 0, newEntry("a", "1"))
        o.setCache(true)
        const m = o.eGet(map) as EMap<string, string>
        expect(m.getValue("a")).toBe("1")

        o.setCache(false)
        const other = new MemoryStore()
        other.add(o, map, 0, newEntry("b", "2"))
        o.setEStore(other)
        const m2 = o.eGet(map) as EMap<string, string>
        expect(m2.getValue("b")).toBe("2")
        expect(m2.containsKey("a")).toBe(false)
    })

    // detached, the object keeps the entries of its previous store, the map read or not (soft.go
    // audit E10), as its lists
    test.each([false, true])("detached, the map keeps the entries of the store, read %s", (read) => {
        const { eClass, map } = newModel()
        const store = new MemoryStore()
        const o = newObject(eClass, store, false)
        store.add(o, map, 0, newEntry("a", "1"))
        if (read) {
            expect((o.eGet(map) as EMap<string, string>).getValue("a")).toBe("1")
        }
        o.setEStore(null)
        store.clear(o, map)
        const m = o.eGet(map) as EMap<string, string>
        expect(m.getValue("a")).toBe("1")
        m.put("b", "2")
        expect(m.getValue("b")).toBe("2")
        expect(keys(store, o, map)).toEqual([])
    })

    // without store, the map holds its entries, as BasicEObjectMap
    test("without store", () => {
        const { eClass, map } = newModel()
        const o = newObject(eClass, null, false)
        const m = o.eGet(map) as EMap<string, string>
        m.put("a", "1")
        m.put("a", "2")
        expect(m.size()).toBe(1)
        expect(m.getValue("a")).toBe("2")
        expect(o.eIsSet(map)).toBe(true)
        expect(m.removeKey("a")).toBe("2")
        expect(m.isEmpty()).toBe(true)
    })
})
