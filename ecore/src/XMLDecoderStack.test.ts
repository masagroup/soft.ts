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
    EAttribute,
    EClass,
    EList,
    EObject,
    EPackage,
    EReference,
    EResource,
    EResourceSetImpl,
    getEcoreFactory,
    getEcorePackage,
    UNBOUNDED_MULTIPLICITY,
    URI,
    XMLOptions
} from "./internal.js"

// a library of books and writers, a book having readers and a writer the books it read, opposite
// of each other
class Library {
    ePackage: EPackage
    library: EClass
    book: EClass
    writer: EClass
    name: EAttribute
    books: EReference
    writers: EReference
    author: EReference
    readers: EReference
    read: EReference

    constructor() {
        const f = getEcoreFactory()
        this.ePackage = f.createEPackage()
        this.ePackage.setName("lib")
        this.ePackage.setNsPrefix("lib")
        this.ePackage.setNsURI("http://lib")
        this.ePackage.setEFactoryInstance(f.createEFactory())
        const newClass = (name: string) => {
            const eClass = f.createEClass()
            eClass.setName(name)
            this.ePackage.getEClassifiers().add(eClass)
            return eClass
        }
        const newReference = (eClass: EClass, name: string, eType: EClass, many: boolean, containment: boolean) => {
            const eReference = f.createEReference()
            eReference.setName(name)
            eReference.setEType(eType)
            eReference.setContainment(containment)
            if (many) eReference.setUpperBound(UNBOUNDED_MULTIPLICITY)
            eClass.getEStructuralFeatures().add(eReference)
            return eReference
        }
        this.library = newClass("Library")
        this.book = newClass("Book")
        this.writer = newClass("Writer")
        this.name = f.createEAttribute()
        this.name.setName("name")
        this.name.setEType(getEcorePackage().getEString())
        this.library.getEStructuralFeatures().add(this.name)
        const bookName = f.createEAttribute()
        bookName.setName("name")
        bookName.setEType(getEcorePackage().getEString())
        this.book.getEStructuralFeatures().add(bookName)
        const writerName = f.createEAttribute()
        writerName.setName("name")
        writerName.setEType(getEcorePackage().getEString())
        this.writer.getEStructuralFeatures().add(writerName)
        this.books = newReference(this.library, "books", this.book, true, true)
        this.writers = newReference(this.library, "writers", this.writer, true, true)
        this.author = newReference(this.book, "author", this.writer, false, false)
        this.readers = newReference(this.book, "readers", this.writer, true, false)
        this.read = newReference(this.writer, "read", this.book, true, false)
        this.readers.setEOpposite(this.read)
        this.read.setEOpposite(this.readers)
    }

    newResource(): EResource {
        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getPackageRegistry().registerPackage(this.ePackage)
        return eResourceSet.createResource(new URI("file:///library.xml"))
    }

    decode(document: string, options?: Map<string, any>): EResource {
        const eResource = this.newResource()
        eResource.loadFromString(document, options)
        return eResource
    }

    create(eClass: EClass, name: string): EObject {
        const eObject = this.ePackage.getEFactoryInstance()!.create(eClass)
        eObject.eSet(eClass.getEStructuralFeatureFromName("name")!, name)
        return eObject
    }

    // the names of the objects of a list
    names(value: any): string[] {
        return (value as EList<EObject>).toArray().map((o) => o.eGet(o.eClass().getEStructuralFeatureFromName("name")!) as string)
    }
}

function messages(eResource: EResource): string[] {
    return eResource
        .getErrors()
        .toArray()
        .map((d) => d.message)
}

const modes: [string, Map<string, any> | undefined][] = [
    ["default", undefined],
    ["deferred", new Map([[XMLOptions.DEFERRED_REFERENCE_RESOLUTION, true]])]
]

describe("XMLDecoder stack", () => {
    // an encoded href whose type has an unknown prefix is reported, and does not pop the object
    // holding the attribute
    test("unknown prefix in an href", () => {
        const m = new Library()
        let r = m.decode(`<lib:Library xmlns:lib="http://lib" name="l" author="unk:T other.xml#//x"/>`)
        expect(r.getErrors().size()).toBeGreaterThan(0)
        expect(r.eContents().size()).toBe(1)

        r = m.decode(`<lib:Library xmlns:lib="http://lib" name="l">
  <books name="b0" author="unk:T other.xml#//x"/>
  <books name="b1"/>
  <writers name="w"/>
</lib:Library>`)
        expect(r.getErrors().size()).toBeGreaterThan(0)
        expect(r.eContents().size()).toBe(1)
        const library = r.eContents().get(0)
        expect(m.names(library.eGet(m.books))).toEqual(["b0", "b1"])
        expect(m.names(library.eGet(m.writers))).toEqual(["w"])
    })

    // an element whose xsi:type has an unknown prefix is reported and skipped: the siblings after
    // it are read in their place
    test("unknown xsi:type keeps the siblings", () => {
        const m = new Library()
        const r = m.decode(`<lib:Library xmlns:lib="http://lib" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" name="l">
  <books name="b0"/>
  <books xsi:type="unk:Novel" name="b1"/>
  <books name="b2"/>
  <writers name="w"/>
</lib:Library>`)
        expect(messages(r).some((m) => m.includes("unk"))).toBe(true)
        expect(r.eContents().size()).toBe(1)
        const library = r.eContents().get(0)
        expect(m.names(library.eGet(m.books))).toEqual(["b0", "b2"])
        expect(m.names(library.eGet(m.writers))).toEqual(["w"])
    })

    // both sides of a many-to-many reference keep their order, with every reference resolved at the
    // end of the document too
    test.each(modes)("many-to-many, %s", (_, options) => {
        const m = new Library()
        const library = m.create(m.library, "l")
        const books = [0, 1, 2].map((i) => m.create(m.book, `b${i}`))
        const writers = [0, 1, 2].map((i) => m.create(m.writer, `w${i}`))
        const libraryBooks = library.eGet(m.books) as EList<EObject>
        const libraryWriters = library.eGet(m.writers) as EList<EObject>
        books.forEach((b) => libraryBooks.add(b))
        writers.forEach((w) => libraryWriters.add(w))
        const readers0 = books[0].eGet(m.readers) as EList<EObject>
        readers0.add(writers[2])
        readers0.add(writers[0])
        ;(books[1].eGet(m.readers) as EList<EObject>).add(writers[0])
        ;(books[2].eGet(m.readers) as EList<EObject>).add(writers[0])
        // w0.read is b0 b1 b2 now: reorder it, so that it is not the order of the books
        ;(writers[0].eGet(m.read) as EList<EObject>).moveTo(0, 2)
        expect(m.names(writers[0].eGet(m.read))).toEqual(["b1", "b2", "b0"])
        const eResource = m.newResource()
        eResource.eContents().add(library)
        const document = eResource.saveToString()

        const r = m.decode(document, options)
        expect(messages(r)).toEqual([])
        const decoded = r.eContents().get(0)
        const b = decoded.eGet(m.books) as EList<EObject>
        const w = decoded.eGet(m.writers) as EList<EObject>
        expect(m.names(b.get(0).eGet(m.readers))).toEqual(["w2", "w0"])
        expect(m.names(w.get(0).eGet(m.read))).toEqual(["b1", "b2", "b0"])
        expect(m.names(w.get(2).eGet(m.read))).toEqual(["b0"])
    })

    // a document naming one side of a many-to-many reference only is read: the other side is filled
    // by the opposite
    test.each(modes)("many-to-many, one side, %s", (_, options) => {
        const m = new Library()
        const r = m.decode(
            `<lib:Library xmlns:lib="http://lib" name="l">
  <books name="b0" readers="//@writers.1 //@writers.0"/>
  <writers name="w0"/>
  <writers name="w1"/>
</lib:Library>`,
            options
        )
        expect(messages(r)).toEqual([])
        const decoded = r.eContents().get(0)
        const b0 = (decoded.eGet(m.books) as EList<EObject>).get(0)
        const w0 = (decoded.eGet(m.writers) as EList<EObject>).get(0)
        expect(m.names(b0.eGet(m.readers))).toEqual(["w1", "w0"])
        expect(m.names(w0.eGet(m.read))).toEqual(["b0"])
    })

    // a side naming more objects than the list holds is reported, instead of thrown
    test("many-to-many, invalid position", () => {
        const m = new Library()
        const r = m.decode(`<lib:Library xmlns:lib="http://lib" name="l">
  <books name="b0" readers="//@writers.0 //@writers.0 //@writers.0"/>
  <writers name="w0" read="//@books.0"/>
</lib:Library>`)
        expect(messages(r).some((m) => m.includes("Invalid position"))).toBe(true)
        expect(r.eContents().size()).toBe(1)
    })
})
