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
    BasicEList,
    DynamicEObjectImpl,
    ENotification,
    EObject,
    EStore,
    EStoreList,
    EventType,
    getEcoreFactory,
    getEcorePackage,
    ImmutableEList,
    URI
} from "./internal.js"
import { UnsetTestModel } from "./testing/EObjectUnset.js"
import { model } from "./testing/GoParityEcore.js"
import { range, SIZE } from "./testing/LargeLists.js"

describe("unsettable lists", () => {
    test("EStoreList without store", () => {
        const m = new UnsetTestModel()
        const owner = new DynamicEObjectImpl()
        owner.setEClass(m.c)
        const l = new EStoreList<string>(owner, m.unsettableMany, null)
        expect(l.isSet()).toBeFalsy()
        l.clear()
        expect(l.isSet()).toBeTruthy()
        l.unset()
        expect(l.isSet()).toBeFalsy()
    })
})

describe("ecore go parity", () => {
    test("EStoreList addAll copies the collection", () => {
        const { p, c, x1 } = model()
        const owner = p.getEFactoryInstance().create(c)
        const many = getEcoreFactory().createEAttribute()
        many.setName("names")
        many.setUpperBound(-1)
        many.setUnique(false)
        many.setEType(getEcorePackage().getEString())
        c.getEStructuralFeatures().add(many)
        let received: any = null
        const store = {
            size: () => 0,
            addAll: (_o: any, _f: any, _i: number, col: any) => {
                received = col
            }
        } as any as EStore
        const l = new EStoreList<string>(owner, many, store)
        const source = new BasicEList<string>(["a", "b"])
        l.addAll(source)
        source.clear()
        expect(received.toArray()).toEqual(["a", "b"])
    })
})

describe("a list of more elements than a call has arguments", () => {
    test("insertAll in a cached store list", () => {
        const f = getEcoreFactory()
        const c = f.createEClass()
        const a = f.createEAttribute()
        a.setEType(getEcorePackage().getEInt())
        a.setUpperBound(-1)
        c.getEStructuralFeatures().add(a)
        const l = new EStoreList<number>(new DynamicEObjectImpl(), a, null, true)
        l.addAll(new ImmutableEList([-1, -2]))
        l.insertAll(1, new ImmutableEList(range(SIZE)))
        expect(l.size()).toBe(SIZE + 2)
        expect(l.get(SIZE + 1)).toBe(-2)
    })
})

describe("proxies", () => {
    // a cached list of one proxy, whose owner resolves it to resolved
    function proxyList(): { list: EStoreList<EObject>; proxy: EObject; resolved: EObject; events: ENotification[] } {
        const f = getEcoreFactory()
        const c = f.createEClass()
        const r = f.createEReference()
        r.setName("refs")
        r.setEType(c)
        r.setUpperBound(-1)
        c.getEStructuralFeatures().add(r)
        const owner = new DynamicEObjectImpl()
        owner.setEClass(c)
        const proxy = new DynamicEObjectImpl()
        proxy.setEClass(c)
        proxy.eSetProxyURI(new URI("test://proxy"))
        const resolved = new DynamicEObjectImpl()
        resolved.setEClass(c)
        owner.eResolveProxy = (o: EObject) => (o === proxy ? resolved : o)
        const list = new EStoreList<EObject>(owner, r, null, true)
        list.add(proxy)
        const events: ENotification[] = []
        owner.eAdapters().add(
            new (class extends AbstractEAdapter {
                notifyChanged(n: ENotification): void {
                    events.push(n)
                }
            })()
        )
        return { list, proxy, resolved, events }
    }

    // as the object lists, a scan of a cached list of proxies compares their resolutions without
    // resolving the list: no RESOLVE, the proxy stays (soft.go audit B08)
    test("a scan of a cached list does not resolve its proxies", () => {
        const { list, proxy, resolved, events } = proxyList()
        expect(list.indexOf(resolved)).toBe(0)
        expect(list.contains(new DynamicEObjectImpl())).toBeFalsy()
        expect(list.getUnResolvedList().get(0)).toBe(proxy)
        expect(events).toEqual([])
    })

    // remove resolves the proxy it removes: the removal is the one of the resolved object
    test("remove of a cached proxy removes its resolution", () => {
        const { list, resolved, events } = proxyList()
        expect(list.remove(resolved)).toBeTruthy()
        expect(list.size()).toBe(0)
        const removal = events.find((n) => n.getEventType() == EventType.REMOVE)!
        expect(removal.getOldValue()).toBe(resolved)
    })
})

describe("a scan of the proxies of a store", () => {
    // on a miss of the store, the values are read once to scan the resolutions of the proxies, and
    // not at all for an element which is not an object (soft.go c0d26bf)
    test("reads the values once", () => {
        const f = getEcoreFactory()
        const c = f.createEClass()
        const r = f.createEReference()
        r.setName("refs")
        r.setEType(c)
        r.setUpperBound(-1)
        c.getEStructuralFeatures().add(r)
        const owner = new DynamicEObjectImpl()
        owner.setEClass(c)
        const proxy = new DynamicEObjectImpl()
        proxy.eSetProxyURI(new URI("test://proxy"))
        const resolved = new DynamicEObjectImpl()
        owner.eResolveProxy = (o: EObject) => (o === proxy ? resolved : o)
        const calls: string[] = []
        const store = {
            indexOf: () => {
                calls.push("indexOf")
                return -1
            },
            size: () => {
                calls.push("size")
                return 1
            },
            get: () => {
                calls.push("get")
                return proxy
            },
            toArray: () => {
                calls.push("toArray")
                return [proxy]
            }
        } as any as EStore
        const list = new EStoreList<any>(owner, r, store)
        expect(list.indexOf(resolved)).toBe(0)
        expect(calls).toEqual(["indexOf", "toArray"])
        calls.length = 0
        expect(list.contains("a")).toBeFalsy()
        expect(calls).toEqual(["indexOf"])
    })
})
