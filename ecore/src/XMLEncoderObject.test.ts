// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import { EClass, EPackage, EReference, EResourceSetImpl, getEcoreFactory, URI, XMICodec } from "./internal.js"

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
