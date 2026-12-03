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
    EList,
    EObject,
    EPackage,
    EResourceSetImpl,
    getEcoreFactory,
    getEcorePackage,
    ImmutableEList,
    UNBOUNDED_MULTIPLICITY,
    URI
} from "./internal.js"

describe("XMLDecoder errors", () => {
    // an unknown element, nested content included, must not cost the known siblings after it
    test("unknown element keeps later siblings", () => {
        const factory = getEcoreFactory()
        const ePackage = factory.createEPackage()
        ePackage.setName("lenient")
        ePackage.setNsPrefix("lenient")
        ePackage.setNsURI("urn:lenient")
        const rootClass = factory.createEClass()
        rootClass.setName("Root")
        const itemClass = factory.createEClass()
        itemClass.setName("Item")
        const name = factory.createEAttribute()
        name.setName("name")
        name.setEType(getEcorePackage().getEString())
        itemClass.getEStructuralFeatures().add(name)
        const items = factory.createEReference()
        items.setName("items")
        items.setEType(itemClass)
        items.setContainment(true)
        items.setUpperBound(UNBOUNDED_MULTIPLICITY)
        rootClass.getEStructuralFeatures().add(items)
        ePackage.getEClassifiers().add(rootClass)
        ePackage.getEClassifiers().add(itemClass)

        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getPackageRegistry().registerPackage(ePackage)
        const eResource = eResourceSet.createResource(new URI("lenient.xml"))
        eResource.loadFromString(`<?xml version="1.0" encoding="UTF-8"?>
<lenient:Root xmlns:lenient="urn:lenient">
  <items name="first"/>
  <unknown><nested><deeper/></nested></unknown>
  <items name="second"/>
</lenient:Root>`)

        expect(eResource.eContents().size()).toBe(1)
        const root = eResource.eContents().get(0)
        const list = root.eGet(items) as EList<EObject>
        expect(list.size()).toBe(2)
        expect(list.get(1).eGet(name)).toBe("second")
        expect(eResource.getErrors().isEmpty()).toBeFalsy()
    })

    // a data type contained by no package is reported as a load error instead of crashing the decode
    test("data type with no package is reported", () => {
        const factory = getEcoreFactory()

        // deliberately never added to the package's classifiers
        const detached = factory.createEDataType()
        detached.setName("Detached")
        detached.setInstanceTypeName("string")

        const single = factory.createEAttribute()
        single.setName("value")
        single.setEType(detached)

        const many = factory.createEAttribute()
        many.setName("values")
        many.setEType(detached)
        many.setUpperBound(UNBOUNDED_MULTIPLICITY)

        const eClass = factory.createEClass()
        eClass.setName("Root")
        eClass.getEStructuralFeatures().add(single)
        eClass.getEStructuralFeatures().add(many)

        const ePackage = factory.createEPackage()
        ePackage.setName("detachedtype")
        ePackage.setNsPrefix("d")
        ePackage.setNsURI("http://masa/test/detachedtype")
        ePackage.getEClassifiers().add(eClass)

        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getPackageRegistry().registerPackage(ePackage)
        const eResource = eResourceSet.createResource(new URI("detachedtype.xml"))
        expect(() =>
            eResource.loadFromString(`<?xml version="1.0" encoding="UTF-8"?>
<d:Root xmlns:d="http://masa/test/detachedtype" value="7" values="1 2 3"/>`)
        ).not.toThrow()

        const errors = eResource.getErrors()
        expect(errors.isEmpty()).toBeFalsy()
        const reported = errors
            .toArray()
            .map((d) => d.message)
            .join("\n")
        expect(reported).toContain("Detached")
        expect(reported).toContain("value")
    })
})

// An element of a feature of abstract type without xsi:type creates no object, and is reported as
// a class not found, as EMF's XMLHandler.createObjectFromFeatureType reports it
// (validateCreateObjectFromFactory): the element and its attributes were dropped silently. An href
// without type name to a reference of abstract type is reported the same way (soft.go audit F09).
describe("XMLDecoder abstract feature type", () => {
    function newModel() {
        const factory = getEcoreFactory()
        const ePackage = factory.createEPackage()
        ePackage.setName("lib")
        ePackage.setNsPrefix("lib")
        ePackage.setNsURI("http://lib")
        const named = factory.createEClass()
        named.setName("Named")
        named.setAbstract(true)
        const name = factory.createEAttribute()
        name.setName("name")
        name.setEType(getEcorePackage().getEString())
        named.getEStructuralFeatures().add(name)
        const book = factory.createEClass()
        book.setName("Book")
        book.getESuperTypes().add(named)
        const library = factory.createEClass()
        library.setName("Library")
        library.getESuperTypes().add(named)
        const items = factory.createEReference()
        items.setName("items")
        items.setEType(named)
        items.setContainment(true)
        items.setUpperBound(UNBOUNDED_MULTIPLICITY)
        library.getEStructuralFeatures().add(items)
        const books = factory.createEReference()
        books.setName("books")
        books.setEType(book)
        books.setContainment(true)
        books.setUpperBound(UNBOUNDED_MULTIPLICITY)
        library.getEStructuralFeatures().add(books)
        const any = factory.createEReference()
        any.setName("any")
        any.setEType(named)
        library.getEStructuralFeatures().add(any)
        ePackage.getEClassifiers().addAll(new ImmutableEList([named, book, library]))
        return { ePackage, name, items, books, any }
    }

    function decode(ePackage: EPackage, document: string) {
        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getPackageRegistry().registerPackage(ePackage)
        const eResource = eResourceSet.createResource(new URI("library.xml"))
        eResource.loadFromString('<?xml version="1.0" encoding="UTF-8"?>\n' + document)
        const messages = eResource
            .getErrors()
            .toArray()
            .map((e) => e.message)
        return { root: eResource.eContents().get(0), messages }
    }

    test("an element of abstract type is reported", () => {
        const { ePackage, name, items, books } = newModel()
        const { root, messages } = decode(
            ePackage,
            '<lib:Library xmlns:lib="http://lib" name="l"><items name="i0"/><books name="b0"/></lib:Library>'
        )
        expect(messages).toEqual(["Class {'http://lib':'Named'} not found"])
        expect((root.eGet(items) as EList<EObject>).size()).toBe(0)
        expect((root.eGet(books) as EList<EObject>).toArray().map((b) => b.eGet(name))).toEqual(["b0"])
    })

    test.each([
        ["href attribute", '<lib:Library xmlns:lib="http://lib" name="l" any="other.xml#//x"/>'],
        ["href element", '<lib:Library xmlns:lib="http://lib" name="l"><any href="other.xml#//x"/></lib:Library>']
    ])("an %s of abstract type is reported", (_, document) => {
        const { ePackage, any } = newModel()
        const { root, messages } = decode(ePackage, document)
        expect(messages).toEqual(["Class {'http://lib':'Named'} not found"])
        expect(root.eGet(any)).toBeNull()
    })
})
