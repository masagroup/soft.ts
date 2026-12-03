// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { mock } from "ts-mockito"
import { describe, expect, test } from "vitest"
import {
    BinaryCodec,
    BinaryDecoder,
    BinaryEncoder,
    EAttribute,
    EClass,
    EcoreUtils,
    EList,
    EObject,
    EPackage,
    EResource,
    EResourceSetImpl,
    getEcoreFactory,
    ImmutableEList,
    URI,
    XMIProcessor
} from "./internal.js"
import fs from "fs"
import { SIZE } from "./testing/LargeLists.js"

describe("BinaryCodec", () => {
    test("newEncoder", () => {
        const c = new BinaryCodec()
        const resource = mock<EResource>()
        const d = c.newDecoder(resource, null!)
        expect(d).not.toBeNull()
    })

    test("newDecoder", () => {
        const c = new BinaryCodec()
        const resource = mock<EResource>()
        const d = c.newEncoder(resource, null!)
        expect(d).not.toBeNull()
    })
})

function loadPackage(filename: string): EPackage {
    const resource = new XMIProcessor().loadSync(new URI("testdata/" + filename))
    expect(resource.getErrors().isEmpty()).toBeTruthy()
    return resource.eContents().get(0) as EPackage
}

describe("Binary go compatibility", () => {
    const ePackage = loadPackage("alltypes.ecore")
    const eClass = ePackage.getEClassifier("Object") as EClass
    const feature = (name: string) => eClass.getEStructuralFeatureFromName(name) as EAttribute

    function decodeResource(bytes: Uint8Array) {
        const resourceSet = new EResourceSetImpl()
        resourceSet.getPackageRegistry().registerPackage(ePackage)
        const eResource = resourceSet.createResource(new URI("testdata/alltypes.bin"))
        const result = new BinaryDecoder(eResource).decode(bytes)
        expect(result.isOk(), result.isErr() ? result.error.message : "").toBeTruthy()
        return eResource.eContents().get(0)
    }

    test("decode go file", () => {
        const eObject = decodeResource(fs.readFileSync("testdata/alltypes.bin"))
        expect(eObject.eGet(feature("f32"))).toBe(3)
        expect(eObject.eGet(feature("f64"))).toBe(4)
        expect(eObject.eGet(feature("str"))).toBe("str")
        expect(eObject.eGet(feature("i8"))).toBe("b".charCodeAt(0))
        expect(eObject.eGet(feature("i16"))).toBe(2)
        expect(eObject.eGet(feature("i32"))).toBe(1)
        expect(eObject.eGet(feature("i64"))).toBe(0)
        expect(eObject.eGet(feature("i"))).toBe(-1)
        expect(new TextDecoder().decode(eObject.eGet(feature("bytes")) as Uint8Array)).toBe("bytes")
        expect(eObject.eGet(feature("b"))).toBe(true)
    })

    test("encode like go", () => {
        const resourceSet = new EResourceSetImpl()
        resourceSet.getPackageRegistry().registerPackage(ePackage)
        const eResource = resourceSet.createResource(new URI("testdata/alltypes.bin"))
        const eObject = ePackage.getEFactoryInstance().create(eClass)
        eObject.eSet(feature("f32"), 1.5)
        eObject.eSet(feature("i8"), 98)
        eObject.eSet(feature("i64"), 2 ** 60)
        eResource.eContents().add(eObject)
        const bytes = new BinaryEncoder(eResource).encode(eResource).unwrap()

        const after = (name: string) => bytes[Buffer.from(bytes).indexOf(name) + name.length]
        // go reads float32 features with DecodeFloat32, byte features with DecodeUint8 and int64 with DecodeInt64
        expect(after("f32")).toBe(0xca)
        expect(after("i8")).toBe(0xcc)
        expect(after("i64")).toBe(0xcf)

        const eDecoded = decodeResource(bytes)
        expect(eDecoded.eGet(feature("f32"))).toBe(1.5)
        expect(eDecoded.eGet(feature("i8"))).toBe(98)
        expect(eDecoded.eGet(feature("i64"))).toBe(2 ** 60)
    })

    test("decode byte encoded as string", () => {
        const bytes = new Uint8Array(fs.readFileSync("testdata/alltypes.bin"))
        // replace i8 value (uint8 'b') by the legacy string encoding "b"
        const ndx = Buffer.from(bytes).indexOf("i8") + 2
        expect(bytes[ndx]).toBe(0xcc)
        bytes[ndx] = 0xa1
        const eObject = decodeResource(bytes)
        expect(eObject.eGet(feature("i8"))).toBe("b".charCodeAt(0))
    })
})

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

describe("a list of more elements than a call has arguments", () => {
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
