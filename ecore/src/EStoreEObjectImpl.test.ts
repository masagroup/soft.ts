// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import {
    AbstractEAdapter,
    EAttribute,
    EClass,
    EList,
    EMap,
    ENotification,
    EObject,
    EReference,
    EStore,
    EStoreEObjectImpl,
    EStoreList,
    EStoreListSharedState,
    EStructuralFeature,
    EventType,
    getEcoreFactory,
    getEcorePackage,
    ImmutableEList,
    isEStoreProvider,
    newEStoreListSharedState
} from "./internal.js"
import { MemoryStore } from "./testing/MemoryStore.js"
import { list, newMetaModel } from "./testing/NotifyingLists.js"

class TestObject extends EStoreEObjectImpl {
    isCachedValue(featureID: number): boolean {
        return this.isCached(featureID)
    }
}

interface Model {
    parent: EClass
    child: EClass
    name: EAttribute
    count: EAttribute
    tags: EAttribute
    children: EReference
    owner: EReference
}

function createModel(): Model {
    const f = getEcoreFactory()
    const p = getEcorePackage()
    const pkg = f.createEPackage()
    const parent = f.createEClass()
    parent.setName("Parent")
    const child = f.createEClass()
    child.setName("Child")
    pkg.getEClassifiers().add(parent)
    pkg.getEClassifiers().add(child)

    const name = f.createEAttribute()
    name.setName("name")
    name.setEType(p.getEString())
    const count = f.createEAttribute()
    count.setName("count")
    count.setEType(p.getEInt())
    count.setDefaultValueLiteral("5")
    const tags = f.createEAttribute()
    tags.setName("tags")
    tags.setEType(p.getEString())
    tags.setUpperBound(-1)
    tags.setUnique(false)
    const children = f.createEReference()
    children.setName("children")
    children.setEType(child)
    children.setContainment(true)
    children.setUpperBound(-1)
    const owner = f.createEReference()
    owner.setName("owner")
    owner.setEType(parent)
    children.setEOpposite(owner)
    owner.setEOpposite(children)
    parent.getEStructuralFeatures().add(name)
    parent.getEStructuralFeatures().add(count)
    parent.getEStructuralFeatures().add(tags)
    parent.getEStructuralFeatures().add(children)
    child.getEStructuralFeatures().add(owner)
    return { parent, child, name, count, tags, children, owner }
}

function newObject(eClass: EClass, store: EStore | null): TestObject {
    const o = new TestObject()
    o.setEClass(eClass)
    o.setEStore(store)
    return o
}

describe("EStoreEObjectImpl", () => {
    test("isEStoreProvider", () => {
        expect(isEStoreProvider(new EStoreEObjectImpl())).toBeTruthy()
    })

    test("withoutStore", () => {
        const m = createModel()
        const o = newObject(m.parent, null)
        expect(o.eGet(m.name)).toBe("")
        o.eSet(m.name, "a")
        expect(o.eGet(m.name)).toBe("a")
        expect(o.eIsSet(m.name)).toBeTruthy()
        o.eUnset(m.name)
        expect(o.eIsSet(m.name)).toBeFalsy()
        const tags = o.eGet(m.tags) as EList<string>
        tags.add("x")
        expect(tags.toArray()).toEqual(["x"])
        expect(o.eIsSet(m.tags)).toBeTruthy()
    })

    test("withoutStore_featureIDsFrom64", () => {
        // without a store, the cache is the only place the values are kept: those of features
        // with an ID from 64 are kept too
        const f = getEcoreFactory()
        const eClass = f.createEClass()
        eClass.setName("Wide")
        const attributes: EAttribute[] = []
        for (let i = 0; i < 70; i++) {
            const attribute = f.createEAttribute()
            attribute.setName("a" + i)
            attribute.setEType(getEcorePackage().getEString())
            eClass.getEStructuralFeatures().add(attribute)
            attributes.push(attribute)
        }
        const pkg = f.createEPackage()
        pkg.getEClassifiers().add(eClass)
        const o = newObject(eClass, null)
        attributes.forEach((a, i) => o.eSet(a, "v" + i))
        attributes.forEach((a, i) => expect(o.eGet(a)).toBe("v" + i))
        expect(o.eIsSet(attributes[66])).toBeTruthy()
        o.eUnset(attributes[66])
        expect(o.eIsSet(attributes[66])).toBeFalsy()
        expect(o.eGet(attributes[69])).toBe("v69")
    })

    test("mapOfEStringToStringMapEntry", () => {
        // the entries of EStringToStringMapEntry, as in the XML namespace maps of a document root,
        // are not cache providers
        const f = getEcoreFactory()
        const eClass = f.createEClass()
        eClass.setName("DocumentRoot")
        const prefixes = f.createEReference()
        prefixes.setName("xMLNSPrefixMap")
        prefixes.setEType(getEcorePackage().getEStringToStringMapEntry())
        prefixes.setContainment(true)
        prefixes.setUpperBound(-1)
        eClass.getEStructuralFeatures().add(prefixes)
        const pkg = f.createEPackage()
        pkg.getEClassifiers().add(eClass)
        for (const store of [null, new MemoryStore()]) {
            const o = newObject(eClass, store)
            const map = o.eGet(prefixes) as EMap<string, string>
            map.put("xsi", "http://www.w3.org/2001/XMLSchema-instance")
            expect(map.getValue("xsi")).toBe("http://www.w3.org/2001/XMLSchema-instance")
            expect(o.eIsSet(prefixes), store ? "with a store" : "without a store").toBeTruthy()
        }
    })

    test("getSetThroughStore", () => {
        const m = createModel()
        const store = new MemoryStore()
        const o = newObject(m.parent, store)
        expect(o.eGet(m.name)).toBe("")
        o.eSet(m.name, "a")
        expect(store.get(o, m.name, -1)).toBe("a")
        expect(o.eGet(m.name)).toBe("a")
        expect(o.eIsSet(m.name)).toBeTruthy()
        o.eUnset(m.name)
        expect(o.eIsSet(m.name)).toBeFalsy()
        expect(store.calls).toContain("unSet")
    })

    test("falsyValueIsNotReplacedByDefault", () => {
        const m = createModel()
        const store = new MemoryStore()
        const o = newObject(m.parent, store)
        expect(o.eGet(m.count)).toBe(5)
        o.eSet(m.count, 0)
        expect(o.eGet(m.count)).toBe(0)
    })

    test("cache", () => {
        const m = createModel()
        const store = new MemoryStore()
        const o = newObject(m.parent, store)
        store.set(o, m.name, -1, "a", false)
        expect(o.eGet(m.name)).toBe("a")
        const id = m.parent.getFeatureID(m.name)
        expect(o.isCachedValue(id)).toBeTruthy()
        // a value changed in the store is read once the cache is cleared
        store.set(o, m.name, -1, "b", false)
        expect(o.eGet(m.name)).toBe("a")
        o.clearCache()
        expect(o.eGet(m.name)).toBe("b")
    })

    test("noCache", () => {
        const m = createModel()
        const store = new MemoryStore()
        const o = newObject(m.parent, store)
        o.setCache(false)
        expect(o.isCache()).toBeFalsy()
        store.set(o, m.name, -1, "a", false)
        expect(o.eGet(m.name)).toBe("a")
        store.set(o, m.name, -1, "b", false)
        expect(o.eGet(m.name)).toBe("b")
    })

    test("listThroughStore", () => {
        const m = createModel()
        const store = new MemoryStore()
        const o = newObject(m.parent, store)
        const tags = o.eGet(m.tags) as EList<string>
        expect(tags).toBeInstanceOf(EStoreList)
        tags.add("a")
        tags.add("b")
        tags.insert(0, "c")
        expect(store.toArray(o, m.tags)).toEqual(["c", "a", "b"])
        expect(tags.toArray()).toEqual(["c", "a", "b"])
        tags.moveTo(0, 2)
        expect(store.toArray(o, m.tags)).toEqual(["a", "b", "c"])
        tags.removeAt(1)
        expect(store.toArray(o, m.tags)).toEqual(["a", "c"])
        tags.set(0, "d")
        expect(store.toArray(o, m.tags)).toEqual(["d", "c"])
        tags.clear()
        expect(store.toArray(o, m.tags)).toEqual([])
        expect(tags.size()).toBe(0)
    })

    test("uncachedList", () => {
        const m = createModel()
        const store = new MemoryStore()
        const o = newObject(m.parent, store)
        const tags = new EStoreList<string>(o, m.tags, store)
        expect(tags.isCache()).toBeFalsy()
        store.add(o, m.tags, 0, "a")
        expect(tags.size()).toBe(1)
        expect(tags.get(0)).toBe("a")
        tags.add("b")
        expect(store.toArray(o, m.tags)).toEqual(["a", "b"])
        expect(tags.removeAt(0)).toBe("a")
        expect(tags.moveTo(0, 0)).toBe("b")
        expect(tags.set(0, "c")).toBe("b")
        expect(tags.toArray()).toEqual(["c"])
        tags.setEStore(null)
        expect(tags.toArray()).toEqual(["c"])
        tags.add("d")
        expect(store.toArray(o, m.tags)).toEqual(["c"])
    })

    // a list read before the object is added to a store writes to the store: setEStore did not
    // bind it, and its elements were lost (soft.go audit E03)
    test.each([true, false])("listBoundToStore cache=%s", (cache) => {
        const m = createModel()
        const o = newObject(m.parent, null)
        o.setCache(cache)
        const tags = o.eGet(m.tags) as EList<string>
        const store = new MemoryStore()
        o.setEStore(store)
        expect((tags as EStoreList<string>).getEStore()).toBe(store)
        tags.add("after")
        expect(store.toArray(o, m.tags)).toEqual(["after"])
        expect(tags.toArray()).toEqual(["after"])
    })

    // a list held across a change of the caching of its object stays the list of its feature: the
    // object dropped it, and the next read made a second list, which kept its own copy of the
    // elements (soft.go audit E06)
    test.each([true, false])("listKeptBySetCache cache=%s", (cache) => {
        const m = createModel()
        const store = new MemoryStore()
        const o = newObject(m.parent, store)
        o.setCache(cache)
        const tags = o.eGet(m.tags) as EList<string>
        tags.add("a")
        o.setCache(!cache)
        expect(o.eGet(m.tags)).toBe(tags)
        tags.add("b")
        expect((o.eGet(m.tags) as EList<string>).toArray()).toEqual(["a", "b"])
        expect(store.toArray(o, m.tags)).toEqual(["a", "b"])
    })

    // an object detached from its store keeps its lists, the ones it never read too: they were
    // created after the detach, empty and without store (soft.go audit E10)
    test.each([true, false])("detachedKeepsItsListsNeverRead cache=%s", (cache) => {
        const m = createModel()
        const store = new MemoryStore()
        const o = newObject(m.parent, store)
        o.setCache(cache)
        // in the store only, never read by the object
        store.add(o, m.tags, 0, "a")

        o.setEStore(null)
        const tags = o.eGet(m.tags) as EStoreList<string>
        expect(tags.getEStore()).toBeNull()
        expect(tags.toArray()).toEqual(["a"])
        tags.add("b")
        expect((o.eGet(m.tags) as EList<string>).toArray()).toEqual(["a", "b"])
        expect(store.toArray(o, m.tags), "the store is left").toEqual(["a"])
    })

    // the cache is the only place of the values of the transient features: clearCache, setCache
    // and setEStore dropped them with the values read from the store, and
    // setEStore gave its store to the list of a transient feature (soft.go audit E07)
    test.each<[string, boolean, boolean, (o: TestObject, store: EStore) => void]>([
        ["cache, clearCache", true, true, (o) => o.clearCache()],
        ["no cache, clearCache", false, true, (o) => o.clearCache()],
        ["cache, setEStore", true, false, (o, store) => o.setEStore(store)],
        ["no cache, setEStore", false, false, (o, store) => o.setEStore(store)],
        ["setCache(false)", true, true, (o) => o.setCache(false)],
        ["setCache(true)", false, true, (o) => o.setCache(true)]
    ])("transientValuesKept %s", (_, cache, withStore, change) => {
        const f = getEcoreFactory()
        const p = getEcorePackage()
        const eClass = f.createEClass()
        eClass.setName("TransientTest")
        const tr = f.createEAttribute()
        tr.setName("tr")
        tr.setEType(p.getEString())
        tr.setTransient(true)
        const trs = f.createEAttribute()
        trs.setName("trs")
        trs.setEType(p.getEString())
        trs.setUpperBound(-1)
        trs.setTransient(true)
        eClass.getEStructuralFeatures().addAll(new ImmutableEList<EStructuralFeature>([tr, trs]))
        f.createEPackage().getEClassifiers().add(eClass)

        const store = new MemoryStore()
        const o = new TestObject()
        o.setEClass(eClass)
        o.setCache(cache)
        if (withStore) {
            o.setEStore(store)
        }
        o.eSet(tr, "T")
        ;(o.eGet(trs) as EList<string>).add("x")
        change(o, store)
        expect(o.eGet(tr)).toBe("T")
        expect((o.eGet(trs) as EList<string>).toArray()).toEqual(["x"])
        expect(store.values.get(o)?.get(tr)).toBeUndefined()
        expect(store.values.get(o)?.get(trs)).toBeUndefined()
    })

    // an object not caching reads its single values from its new store: a value cached before
    // hid the values set after
    test("singleValueReadFromNewStore", () => {
        const m = createModel()
        const o = newObject(m.parent, null)
        o.setCache(false)
        o.eSet(m.name, "a")
        const store = new MemoryStore()
        store.set(o, m.name, -1, "a", false)
        o.setEStore(store)
        o.eSet(m.name, "b")
        expect(o.eGet(m.name)).toBe("b")
    })

    test("containment", () => {
        const m = createModel()
        const store = new MemoryStore()
        const p = newObject(m.parent, store)
        const c = newObject(m.child, store)
        const children = p.eGet(m.children) as EList<EObject>
        children.add(c)
        expect(c.eContainer()).toBe(p)
        expect(c.eGet(m.owner)).toBe(p)
        expect(store.getContainer(c)).toEqual([p, m.children])

        // a new object reads its container from the store
        const c2 = newObject(m.child, store)
        store.setContainer(c2, p, m.children)
        expect(c2.eContainer()).toBe(p)
        expect(c2.eContainingFeature()).toBe(m.children)

        children.remove(c)
        expect(c.eContainer()).toBeNull()
        expect(store.getContainer(c)).toEqual([null, null])
    })

    test("notifications", () => {
        const m = createModel()
        const store = new MemoryStore()
        const o = newObject(m.parent, store)
        const notifications: ENotification[] = []
        const adapter = new (class extends AbstractEAdapter {
            notifyChanged(n: ENotification): void {
                notifications.push(n)
            }
        })()
        o.eAdapters().add(adapter)
        o.eSet(m.name, "a")
        const tags = o.eGet(m.tags) as EList<string>
        tags.add("x")
        tags.add("y")
        tags.moveTo(0, 1)
        tags.clear()
        expect(notifications.map((n) => n.getEventType())).toEqual([
            EventType.SET,
            EventType.ADD,
            EventType.ADD,
            EventType.MOVE,
            EventType.REMOVE_MANY
        ])
    })
})

// The lists made with a shared state, as soft.go estorelist_shared_test.go: they share it until
// their first setEStore or setCache, and change their store as the other lists do.
// hasState reports whether list has the state state.
function hasState(list: EStoreList<any>, state: EStoreListSharedState): boolean {
    return (list as any)._s === state
}

describe("EStoreListSharedState", () => {
    test("needsAStore", () => {
        const m = createModel()
        expect(() => newEStoreListSharedState(null!, m.tags)).toThrow()
    })

    test("read", () => {
        const m = createModel()
        const store = new MemoryStore()
        const o = newObject(m.parent, store)
        store.add(o, m.tags, 0, "a")
        store.add(o, m.tags, 1, "b")
        store.calls = []
        const shared = newEStoreListSharedState(store, m.tags)
        const tags = new EStoreList<string>(o, shared)
        expect(store.calls, "nothing asked of the store when made").toEqual([])
        expect(hasState(tags, shared)).toBeTruthy()
        expect(tags.getEStore()).toBe(store)
        expect(tags.getFeature()).toBe(m.tags)
        expect(tags.isCache()).toBeFalsy()
        expect(tags.size()).toBe(2)
        expect(tags.isEmpty()).toBeFalsy()
        expect(tags.get(1)).toBe("b")
        expect(tags.toArray()).toEqual(["a", "b"])
        expect(tags.indexOf("b")).toBe(1)
    })

    test("changesKeepTheSharedState", () => {
        const m = createModel()
        const store = new MemoryStore()
        const o = newObject(m.parent, store)
        const other = newObject(m.parent, store)
        store.add(other, m.tags, 0, "x")
        const shared = newEStoreListSharedState(store, m.tags)
        const tags = new EStoreList<string>(o, shared)
        const otherTags = new EStoreList<string>(other, shared)

        // the elements and the changes of a list are its own, its state is not changed
        tags.add("a")
        tags.addAll(new ImmutableEList(["b", "c"]))
        tags.insert(0, "d")
        expect(tags.removeAt(1)).toBe("a")
        expect(tags.set(0, "e")).toBe("d")
        expect(tags.moveTo(0, 2)).toBe("e")
        expect(store.toArray(o, m.tags)).toEqual(["b", "c", "e"])
        expect(hasState(tags, shared)).toBeTruthy()
        expect(otherTags.toArray()).toEqual(["x"])
        tags.clear()
        expect(tags.size()).toBe(0)
        expect(tags.isEmpty()).toBeTruthy()
        expect(hasState(otherTags, shared)).toBeTruthy()
        expect(shared.store).toBe(store)
        expect(shared.cache).toBeFalsy()
    })

    test("setCache", () => {
        const m = createModel()
        const store = new MemoryStore()
        const o = newObject(m.parent, store)
        store.add(o, m.tags, 0, "a")
        store.add(o, m.tags, 1, "b")
        const shared = newEStoreListSharedState(store, m.tags)
        const tags = new EStoreList<string>(o, shared)
        const other = new EStoreList<string>(newObject(m.parent, store), shared)

        // no cache already: nothing to do
        tags.setCache(false)
        expect(hasState(tags, shared)).toBeTruthy()

        tags.setCache(true)
        expect(hasState(tags, shared), "a state of its own").toBeFalsy()
        expect(tags.isCache()).toBeTruthy()
        expect(tags.getEStore()).toBe(store)
        store.calls = []
        expect(tags.get(1)).toBe("b")
        expect(store.calls, "read from the cache").toEqual([])
        expect(other.isCache()).toBeFalsy()
        expect(hasState(other, shared)).toBeTruthy()
        expect(shared.cache).toBeFalsy()
    })

    test("setEStoreNull", () => {
        const m = createModel()
        const store = new MemoryStore()
        const o = newObject(m.parent, store)
        store.add(o, m.tags, 0, "a")
        const shared = newEStoreListSharedState(store, m.tags)
        const tags = new EStoreList<string>(o, shared)

        tags.setEStore(null)
        expect(hasState(tags, shared)).toBeFalsy()
        expect(tags.getEStore()).toBeNull()
        expect(tags.toArray(), "the elements of the former store").toEqual(["a"])
        tags.add("b")
        expect(store.toArray(o, m.tags)).toEqual(["a"])
        expect(shared.store).toBe(store)
    })

    test("containment", () => {
        const m = createModel()
        const store = new MemoryStore()
        const p = newObject(m.parent, store)
        const c = newObject(m.child, store)
        const shared = newEStoreListSharedState(store, m.children)
        const children = new EStoreList<EObject>(p, shared)
        children.add(c)
        expect(store.toArray(p, m.children)).toEqual([c])
        expect(c.eContainer(), "the inverse of a containment").toBe(p)
        expect(children.removeAt(0)).toBe(c)
        expect(c.eContainer()).toBeNull()
    })
})

describe("EStoreEObjectImpl without store", () => {
    test("setCache(false) keeps values", () => {
        const m = newMetaModel()
        const o = new EStoreEObjectImpl()
        o.setEClass(m.A)
        o.eSet(m.Aname, "hello")
        list(o, m.Arefs).add(m.newB())
        o.setCache(true)
        o.setCache(false)
        expect(o.eGet(m.Aname)).toBe("hello")
        expect(list(o, m.Arefs).size()).toBe(1)
        o.clearCache()
        expect(o.eGet(m.Aname)).toBe("hello")
        expect(list(o, m.Arefs).size()).toBe(1)
    })
})

// setEStore as soft.go SetEStoreLocked (soft.ts audit C05): a cached value answers eIsSet, the known
// container is written to the new store, and a detach keeps the single values of the previous store
describe("EStoreEObjectImpl setEStore", () => {
    test("a value set before the store is set", () => {
        const m = createModel()
        const o = newObject(m.parent, null)
        o.eSet(m.name, "a")
        o.setEStore(new MemoryStore())
        expect(o.eGet(m.name)).toBe("a")
        expect(o.eIsSet(m.name)).toBeTruthy()
    })

    test("reading an unsettable value does not set it", () => {
        const m = createModel()
        const level = getEcoreFactory().createEAttribute()
        level.setName("level")
        level.setEType(getEcorePackage().getEInt())
        level.setUnsettable(true)
        level.setDefaultValueLiteral("3")
        m.parent.getEStructuralFeatures().add(level)
        const o = newObject(m.parent, new MemoryStore())
        expect(o.eGet(level)).toBe(3)
        expect(o.eIsSet(level)).toBeFalsy()
    })

    test("the container is written to the new store", () => {
        const m = createModel()
        const parent = newObject(m.parent, null)
        const child = newObject(m.child, null)
        ;(parent.eGet(m.children) as EList<EObject>).add(child)
        const store = new MemoryStore()
        child.setEStore(store)
        expect(store.containers.get(child)).toEqual([parent, m.children])
    })

    test("an object without container writes none", () => {
        const m = createModel()
        const child = newObject(m.child, null)
        const store = new MemoryStore()
        child.setEStore(store)
        expect(store.containers.has(child)).toBeFalsy()
    })

    test("detached without cache, the single values are kept", () => {
        const m = createModel()
        const store = new MemoryStore()
        const o = newObject(m.parent, store)
        o.setCache(false)
        o.eSet(m.name, "a")
        o.eSet(m.count, 7)
        o.setEStore(null)
        expect(o.eGet(m.name)).toBe("a")
        expect(o.eGet(m.count)).toBe(7)
        expect(o.eIsSet(m.count)).toBeTruthy()
    })

    test("detached with cache, the single values not read yet are kept", () => {
        const m = createModel()
        const store = new MemoryStore()
        const o = newObject(m.parent, store)
        // written by another holder of the store, never read by o
        store.set(o, m.name, -1, "from store", false)
        o.setEStore(null)
        expect(o.eGet(m.name)).toBe("from store")
        expect(o.eIsSet(m.name)).toBeTruthy()
        // a feature the store does not hold stays unset
        expect(o.eIsSet(m.count)).toBeFalsy()
    })

    test("cachedValuesOfItsOwn", () => {
        // an object caching no value has no map of its own; the values an object caches are its
        // own, and every way of dropping values leaves the other objects theirs
        const m = createModel()
        const cachedValues = (o: TestObject): unknown => (o as unknown as { _cachedValues: unknown })._cachedValues
        const a = newObject(m.parent, null)
        const b = newObject(m.parent, null)
        const c = newObject(m.parent, new MemoryStore())
        expect(cachedValues(a)).toBe(cachedValues(b))
        expect(cachedValues(a)).toBe(cachedValues(c))

        // reading a value not set, unsetting and clearing make no map
        expect(a.eGet(m.name)).toBe("")
        expect(a.eIsSet(m.name)).toBeFalsy()
        a.eUnset(m.name)
        a.clearCache()
        a.setCache(false)
        a.setCache(true)
        expect(cachedValues(a)).toBe(cachedValues(b))

        a.eSet(m.name, "a")
        expect(cachedValues(a)).not.toBe(cachedValues(b))
        expect(a.isCachedValue(a.eClass().getFeatureID(m.name))).toBeTruthy()
        expect(b.isCachedValue(b.eClass().getFeatureID(m.name))).toBeFalsy()
        expect(b.eIsSet(m.name)).toBeFalsy()
        expect(b.eGet(m.name)).toBe("")
        expect(c.eIsSet(m.name)).toBeFalsy()

        // a list is cached at its first read
        const tags = b.eGet(m.tags) as EList<string>
        tags.add("x")
        expect(cachedValues(b)).not.toBe(cachedValues(c))
        expect((a.eGet(m.tags) as EList<string>).toArray()).toEqual([])
        expect((c.eGet(m.tags) as EList<string>).toArray()).toEqual([])

        // a value read from a store is cached by its object only
        const d = newObject(m.parent, new MemoryStore())
        c.eSet(m.count, 7)
        expect(c.eGet(m.count)).toBe(7)
        expect(d.eGet(m.count)).toBe(5)
        expect(d.eIsSet(m.count)).toBeFalsy()

        // an object detached from its store keeps the values of the store, in its own map
        const e = newObject(m.parent, new MemoryStore())
        const g = newObject(m.parent, null)
        e.setCache(false)
        e.eSet(m.name, "e")
        e.setEStore(null)
        expect(e.eGet(m.name)).toBe("e")
        expect(g.eGet(m.name)).toBe("")
        expect(g.eIsSet(m.name)).toBeFalsy()
    })
})
