// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import { BinaryDecoder } from "./BinaryDecoder.js"
import { BinaryEncoder } from "./BinaryEncoder.js"
import {
    BasicEList,
    DynamicEObjectImpl,
    EList,
    EObject,
    EResourceSetImpl,
    EStoreList,
    EcoreUtils,
    getEcoreFactory,
    getEcorePackage,
    ImmutableEList,
    URI
} from "./internal.js"
import { insertAll, pushAll } from "./utils/Array.js"

// above the about 125 000 arguments a spread into a call accepts
const SIZE = 200000

function range(n: number): number[] {
    return Array.from({ length: n }, (_, i) => i)
}

// a Node with many contained nodes
function newNodes() {
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("nodes")
    ePackage.setNsPrefix("nodes")
    ePackage.setNsURI("http://nodes")
    ePackage.setEFactoryInstance(f.createEFactory())
    const node = f.createEClass()
    node.setName("Node")
    ePackage.getEClassifiers().add(node)
    const children = f.createEReference()
    children.setName("children")
    children.setEType(node)
    children.setContainment(true)
    children.setUpperBound(-1)
    node.getEStructuralFeatures().add(children)
    const factory = ePackage.getEFactoryInstance()
    const root = factory.create(node)
    const list = root.eGet(children) as EList<EObject>
    list.addAll(new ImmutableEList(Array.from({ length: SIZE }, () => factory.create(node))))
    return { ePackage, root, list }
}

describe("arrays", () => {
    test("pushAll appends, itself too", () => {
        const a = [1, 2]
        pushAll(a, [3, 4])
        expect(a).toEqual([1, 2, 3, 4])
        pushAll(a, a)
        expect(a).toEqual([1, 2, 3, 4, 1, 2, 3, 4])
    })

    test("insertAll inserts in place, itself too", () => {
        const a = [1, 2, 3]
        insertAll(a, 1, [7, 8])
        expect(a).toEqual([1, 7, 8, 2, 3])
        insertAll(a, 5, [9])
        expect(a).toEqual([1, 7, 8, 2, 3, 9])
        insertAll(a, 0, [])
        expect(a).toEqual([1, 7, 8, 2, 3, 9])
        const b = [1, 2]
        insertAll(b, 1, b)
        expect(b).toEqual([1, 1, 2, 2])
    })
})

describe("a list of more elements than a call has arguments", () => {
    test("addAll and insertAll", () => {
        const l = new BasicEList<number>([-1, -2])
        l.addAll(new BasicEList(range(SIZE)))
        expect(l.size()).toBe(SIZE + 2)
        expect(l.get(SIZE + 1)).toBe(SIZE - 1)
        l.insertAll(1, new BasicEList(range(SIZE)))
        expect(l.size()).toBe(2 * SIZE + 2)
        expect(l.get(1)).toBe(0)
        expect(l.get(SIZE + 1)).toBe(-2)
    })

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

    test("contents, copy and binary round trip", () => {
        const { ePackage, root, list } = newNodes()
        expect(list.size()).toBe(SIZE)
        expect(root.eContents().size()).toBe(SIZE)
        expect(root.eContents().toArray().length).toBe(SIZE)
        expect((EcoreUtils.copy(root).eContents() as EList<EObject>).size()).toBe(SIZE)

        const rs = new EResourceSetImpl()
        rs.getPackageRegistry().registerPackage(ePackage)
        const r = rs.createResource(new URI("nodes.bin"))
        r.eContents().add(root)
        const bytes = new BinaryEncoder(r).encode(r)
        expect(bytes.isOk()).toBeTruthy()
        const r2 = rs.createResource(new URI("nodes2.bin"))
        const result = new BinaryDecoder(r2).decode(bytes.unwrap())
        expect(result.isOk()).toBeTruthy()
        expect(r2.eContents().get(0).eContents().size()).toBe(SIZE)
    })
})
