// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import { EClass, EPackage, EReference, EResourceSetImpl, getEcoreFactory, URI, XMICodec, XMLOptions } from "./internal.js"

// encodeObject of an object in no resource writes the references to its own tree as if it were the
// root of the resource: they were written "#/-1", and the document did not load (soft.go #284,
// audit F06). soft.sync.go encodes a package outside of any resource that way.
describe("XMLEncoder encodeObject", () => {
    test("object in no resource", () => {
        const f = getEcoreFactory()
        const p = f.createEPackage()
        p.setName("p")
        p.setNsURI("urn:p")
        p.setNsPrefix("p")
        const a = f.createEClass()
        a.setName("A")
        const b = f.createEClass()
        b.setName("B")
        b.getESuperTypes().add(a)
        const ref = f.createEReference()
        ref.setName("a")
        ref.setEType(a)
        b.getEStructuralFeatures().add(ref)
        p.getEClassifiers().add(a)
        p.getEClassifiers().add(b)
        expect(p.eResource()).toBeNull()

        const r = new EResourceSetImpl().createResource(new URI("file:///p.ecore"))
        const result = new XMICodec().newEncoder(r).encodeObject(p)
        expect(result.isOk()).toBe(true)
        const document = new TextDecoder().decode(result.unwrap())
        expect(document).not.toContain("/-1")
        expect(document).toContain(`eSuperTypes="#//A"`)

        const decoded = new EResourceSetImpl().createResource(new URI("file:///decoded.ecore"))
        decoded.loadFromString(document)
        expect(
            decoded
                .getErrors()
                .toArray()
                .map((d) => d.message)
        ).toEqual([])
        const loaded = decoded.eContents().get(0) as EPackage
        const loadedA = loaded.getEClassifier("A") as EClass
        const loadedB = loaded.getEClassifier("B") as EClass
        expect(loadedB.getESuperTypes().toArray()).toEqual([loadedA])
        expect((loadedB.getEStructuralFeatures().get(0) as EReference).getEType()).toBe(loadedA)
    })

    // an object in a resource keeps the fragments of its resource
    test("object in a resource", () => {
        const f = getEcoreFactory()
        const p = f.createEPackage()
        p.setName("p")
        const a = f.createEClass()
        a.setName("A")
        const b = f.createEClass()
        b.setName("B")
        b.getESuperTypes().add(a)
        p.getEClassifiers().add(a)
        p.getEClassifiers().add(b)
        const r = new EResourceSetImpl().createResource(new URI("file:///p.ecore"))
        r.eContents().add(f.createEPackage())
        r.eContents().add(p)
        const result = new XMICodec().newEncoder(r).encodeObject(p)
        expect(new TextDecoder().decode(result.unwrap())).toContain(`eSuperTypes="#/1/A"`)
    })
})

// decodeObject returns the root with DEFERRED_ROOT_ATTACHMENT too, and resolves the fragment paths
// of the document in the tree of that root, which is in no resource: with the option the root was
// added to the resource, and every reference by fragment path was an unresolved reference, so the
// output of encodeObject of an object in no resource did not decode (soft.go audit F11).
describe("XMLDecoder decodeObject", () => {
    test.each([
        ["no option", undefined],
        ["deferred root attachment", new Map<string, any>([[XMLOptions.DEFERRED_ROOT_ATTACHMENT, true]])],
        ["deferred reference resolution", new Map<string, any>([[XMLOptions.DEFERRED_REFERENCE_RESOLUTION, true]])]
    ])("%s", (_, options) => {
        const f = getEcoreFactory()
        const p = f.createEPackage()
        p.setName("p")
        p.setNsURI("urn:p")
        p.setNsPrefix("p")
        const a = f.createEClass()
        a.setName("A")
        const b = f.createEClass()
        b.setName("B")
        b.getESuperTypes().add(a)
        p.getEClassifiers().add(a)
        p.getEClassifiers().add(b)

        const codec = new XMICodec()
        const result = codec.newEncoder(new EResourceSetImpl().createResource(new URI("file:///p.ecore"))).encodeObject(p)
        expect(result.isOk()).toBe(true)

        const eResource = new EResourceSetImpl().createResource(new URI("file:///p.ecore"))
        const decoded = codec.newDecoder(eResource, options).decodeObject(result.unwrap())
        expect(decoded.isOk() ? "" : decoded.error.message).toBe("")
        const decodedPackage = decoded.unwrap() as EPackage
        expect(decodedPackage).toBeDefined()
        expect(decodedPackage.eResource()).toBeNull()
        expect(eResource.eContents().isEmpty()).toBeTruthy()
        const decodedA = decodedPackage.getEClassifier("A")
        expect(decodedA).not.toBeNull()
        expect((decodedPackage.getEClassifier("B") as EClass).getESuperTypes().toArray()).toEqual([decodedA])
    })
})
