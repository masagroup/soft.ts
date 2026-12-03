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
    EClass,
    EList,
    EObject,
    EOperation,
    EPackage,
    EResourceImpl,
    EResourceSetImpl,
    getEcoreFactory,
    getEcorePackage,
    UNBOUNDED_MULTIPLICITY,
    URI,
    XMICodec
} from "./internal.js"

// An xsi:nil element of an object feature, as the encoder writes an unsettable feature set to nil,
// creates no object, and the elements after it are read in the object holding it: it took that
// object off the stack of the decoder, so the next element was read in its parent.
describe("XMLDecoder xsi:nil", () => {
    test("the Ecore package round-trips in XMI", () => {
        const source = getEcorePackage()
        const codec = new XMICodec()
        const bytes = codec.newEncoder(source.eResource()!)!.encode(source.eResource()!).unwrapOr(null)
        expect(bytes).not.toBeNull()
        const document = new TextDecoder().decode(bytes!)
        expect(document).toContain('<eType xsi:nil="true"/>')

        const decoded = new EResourceImpl()
        decoded.setURI(new URI(source.getNsURI()))
        new EResourceSetImpl().getResources().add(decoded)
        const result = codec.newDecoder(decoded)!.decode(bytes!)
        expect(result.isOk()).toBe(true)
        expect(
            decoded
                .getErrors()
                .toArray()
                .map((e) => e.message)
        ).toEqual([])
        const pkg = decoded.eContents().get(0) as EPackage
        const eObject = pkg.getEClassifier("EObject") as EClass
        const sourceOperations = source.getEObject().getEOperations()
        expect(eObject.getEOperations().size()).toBe(sourceOperations.size())
        for (let i = 0; i < sourceOperations.size(); i++) {
            const want = sourceOperations.get(i) as EOperation
            const got = eObject.getEOperations().get(i) as EOperation
            expect(got.getName()).toBe(want.getName())
            expect(got.getEParameters().size()).toBe(want.getEParameters().size())
        }
    })
})

// xsi:nil is read as an xsd:boolean ("true" or "1"), as EMF's XMLHandler.isNull, and it is never a
// feature: xsi:nil="false" on an object element was reported as "Feature nil not found" (soft.go
// audit F08)
describe("XMLDecoder xsi:nil boolean", () => {
    test("1 is null and false is no feature", () => {
        const f = getEcoreFactory()
        const ePackage = f.createEPackage()
        ePackage.setName("lib")
        ePackage.setNsPrefix("lib")
        ePackage.setNsURI("urn:lib")
        const library = f.createEClass()
        library.setName("Library")
        const writer = f.createEClass()
        writer.setName("Writer")
        const name = f.createEAttribute()
        name.setName("name")
        name.setEType(getEcorePackage().getEString())
        writer.getEStructuralFeatures().add(name)
        const tags = f.createEAttribute()
        tags.setName("tags")
        tags.setEType(getEcorePackage().getEString())
        tags.setUpperBound(UNBOUNDED_MULTIPLICITY)
        library.getEStructuralFeatures().add(tags)
        const note = f.createEAttribute()
        note.setName("note")
        note.setEType(getEcorePackage().getEString())
        note.setUnsettable(true)
        library.getEStructuralFeatures().add(note)
        const optional = f.createEReference()
        optional.setName("optional")
        optional.setEType(writer)
        optional.setContainment(true)
        library.getEStructuralFeatures().add(optional)
        ePackage.getEClassifiers().add(library)
        ePackage.getEClassifiers().add(writer)

        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getPackageRegistry().registerPackage(ePackage)
        const eResource = eResourceSet.createResource(new URI("lib.xml"))
        eResource.loadFromString(
            '<?xml version="1.0" encoding="UTF-8"?>\n' +
                '<lib:Library xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:lib="urn:lib">' +
                '<note xsi:nil=" 1 "/><tags>a</tags><tags xsi:nil="1"/><optional xsi:nil="false" name="w"/>' +
                "</lib:Library>"
        )
        expect(
            eResource
                .getErrors()
                .toArray()
                .map((e) => e.message)
        ).toEqual([])
        const root = eResource.eContents().get(0)
        expect(root.eIsSet(note)).toBeTruthy()
        expect(root.eGet(note)).toBeNull()
        expect((root.eGet(tags) as EList<string | null>).toArray()).toEqual(["a", null])
        expect((root.eGet(optional) as EObject).eGet(name)).toBe("w")
    })
})
