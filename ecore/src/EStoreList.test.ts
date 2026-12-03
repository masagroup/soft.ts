// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import { BasicEList, DynamicEObjectImpl, EStore, EStoreList, getEcoreFactory, getEcorePackage, ImmutableEList } from "./internal.js"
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
